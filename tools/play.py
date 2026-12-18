# /// script
# requires-python = ">=3.10"
# dependencies = ["playwright==1.66.0"]
# ///
"""Play Ruin Isle in a browser that waits for each command.

  uv run tools/play.py start [--device pc|phone|phone-wide|webkit|pad]
                             [--at LEVEL[:STEP]] [--seed N] [--fresh]
                             [--calm] [--url-extra a=b] [--no-build]
  uv run tools/play.py look
  uv run tools/play.py do "forward 1.2, jump, left+strike 0.3" [--picture] [--live]
  uv run tools/play.py press KEY [times] | tap X,Y | tap "Button name"
  uv run tools/play.py hold KEY seconds | menu up|down|left|right|confirm|pause
  uv run tools/play.py state [path] | events [n] | sound | errors
  uv run tools/play.py run BOT [--until step=fight] [--for 20]
  uv run tools/play.py save-recording NAME [--force]
  node tools/replay.mjs FILE
  uv run tools/play.py stop

--fresh (ftue=1) starts the first-launch flow and leaves it to the agent.
Add --json to any command for structured output. With Playwright installed,
python tools/play.py works too. Only start needs Playwright. Pictures and the
background process log are in .local/play/.
"""

import argparse
from collections import Counter
from contextlib import contextmanager
import json
import math
import os
from pathlib import Path
import re
import secrets
import socket
import stat
import subprocess
import sys
import tempfile
import threading
import time
import traceback
from urllib.parse import urlencode

from site_server import site


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / '.local' / 'play'
SESSION = OUT / 'session.json'
LOG = OUT / 'serve.log'
WIN = os.name == 'nt'
NO_WINDOW = subprocess.CREATE_NO_WINDOW if WIN else 0
IDLE = 20 * 60
MAX_LINE = 16384
TIMEOUT = 180
DEVICES = ('pc', 'phone', 'phone-wide', 'webkit', 'pad')
MOVE = dict(forward='KeyW', back='KeyS', left='KeyA', right='KeyD')
TAP = dict(strike='KeyJ', dash='ShiftLeft', jump='Space')
MENU = dict(up='ArrowUp', down='ArrowDown', left='ArrowLeft', right='ArrowRight',
            confirm='Enter', pause='Escape')
PAD_BUTTONS = dict(strike=2, dash=1, jump=0, confirm=0, pause=9, up=12, down=13, left=14, right=15)
ALIASES = {'enter': 'confirm', 'escape': 'pause', 'space': 'jump', 'keyj': 'strike',
           'shift': 'dash', 'shiftleft': 'dash', 'shiftright': 'dash',
           **{f'arrow{name}': name for name in ('up', 'down', 'left', 'right')}}
GPU = """() => {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return null;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const card = ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return card || 'hidden';
}"""
REFUSE_LOCK = """Object.defineProperty(HTMLElement.prototype, 'requestPointerLock', {
  configurable: true, value: () => Promise.reject(new DOMException('Lab plays unlocked', 'NotAllowedError'))
});"""
TOUCH_ACK = """window.__playTouches = 0;
window.__playClicks = 0;
window.addEventListener('click', () => __playClicks++, true);
for (const name of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
  window.addEventListener(name, event => { if (event.pointerType === 'touch') __playTouches++; }, true);
}"""


class PlayError(Exception):
    pass


def wire(value):
    return (json.dumps(value, ensure_ascii=True, allow_nan=False) + '\n').encode()


def private_acl(path):
    sid = subprocess.check_output(['whoami', '/user', '/fo', 'csv', '/nh'],
                                  creationflags=NO_WINDOW, timeout=10)
    match = re.search(rb'S-1-(?:\d+-)+\d+', sid)
    if not match:
        raise PlayError('Could not find the current Windows user SID.')
    # Other users lose access; the system and administrators keep theirs, so the folder can always be cleaned up.
    rights = ':(OI)(CI)F' if path.is_dir() else ':F'
    grants = [f'*{sid}{rights}' for sid in (match[0].decode(), 'S-1-5-18', 'S-1-5-32-544')]
    # /reset first drops explicit grants to other accounts, which /grant:r would keep.
    subprocess.run(['icacls', str(path), '/reset'], capture_output=True, creationflags=NO_WINDOW, timeout=10)
    result = subprocess.run(['icacls', str(path), '/inheritance:r', '/grant:r', *grants, '/remove', '*S-1-3-4'],
                            capture_output=True, text=True, creationflags=NO_WINDOW, timeout=10)
    if result.returncode:
        raise PlayError(f'Could not make {path} private: {result.stderr or result.stdout}')


def check_folder():
    try:
        info = OUT.lstat()
    except FileNotFoundError:
        info = None
    # A link anywhere below the checkout would carry the private files somewhere else.
    for path, entry in ((OUT, info), (OUT.parent, OUT.parent.lstat() if OUT.parent.exists() else None)):
        if entry and (stat.S_ISLNK(entry.st_mode) or WIN and entry.st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT):
            raise PlayError(f'{path} is a symlink or junction. Use a real directory.')


def private_folder():
    check_folder()
    OUT.mkdir(mode=0o700, parents=True, exist_ok=True)
    check_folder()
    if WIN:
        private_acl(OUT)
    else:
        OUT.chmod(0o700)


@contextmanager
def lock(name, wait=0):
    deadline = time.monotonic() + wait
    with (OUT / name).open('a+b') as file:
        while True:
            try:
                if WIN:
                    import msvcrt
                    msvcrt.locking(file.fileno(), msvcrt.LK_NBLCK, 1)
                else:
                    import fcntl
                    fcntl.flock(file, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except OSError as error:
                left = deadline - time.monotonic()
                if left <= 0:
                    raise PlayError('Another play session is starting or still closing.') from error
                time.sleep(min(.1, left))
        yield


def save_session(session):
    temp = OUT / 'session.tmp'
    temp.unlink(missing_ok=True)
    try:
        with os.fdopen(os.open(temp, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), 'wb'):
            pass
        if WIN:
            private_acl(temp)
        temp.write_bytes(wire(session))
        temp.replace(SESSION)
    finally:
        temp.unlink(missing_ok=True)


def session_info():
    try:
        return json.loads(SESSION.read_text(encoding='utf-8'))
    except FileNotFoundError:
        return None


def last_log():
    if not LOG.exists():
        return f'No session. Run start. A failed start writes {LOG}.'
    with LOG.open('rb') as file:
        file.seek(max(0, file.seek(0, os.SEEK_END) - 1800))
        tail = file.read().decode(errors='replace').strip()
    return f'See {LOG}' + (f'\n{tail}' if tail else '')


def ask(session, cmd, args, timeout=TIMEOUT + 5):
    request = wire(dict(token=session['token'], command=cmd, args=args))
    if len(request) > MAX_LINE:
        raise PlayError('Command is too long.')
    with socket.create_connection(('127.0.0.1', session['port']), timeout=min(2, timeout)) as conn:
        conn.settimeout(timeout)
        conn.sendall(request)
        with conn.makefile('rb') as stream:
            result = stream.readline(4 * 1024 * 1024)
    if not result.endswith(b'\n'):
        raise PlayError('The session closed without a complete answer. ' + last_log())
    return json.loads(result)


def alive(pid):
    if WIN:
        import ctypes
        kernel = ctypes.WinDLL('kernel32', use_last_error=True)
        kernel.OpenProcess.restype = ctypes.c_void_p
        handle = kernel.OpenProcess(0x00100000, False, pid)  # SYNCHRONIZE
        if not handle:
            return False
        try:
            return kernel.WaitForSingleObject(ctypes.c_void_p(handle), 0) == 0x102  # WAIT_TIMEOUT: still running
        finally:
            kernel.CloseHandle(ctypes.c_void_p(handle))
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


def wait_closed(session):
    # Wait for the very process that took the stop: another one may already be starting.
    until = time.monotonic() + 30
    while time.monotonic() < until:
        if not session.get('pid') or not alive(session['pid']):
            return
        time.sleep(.1)
    raise PlayError('The session did not finish closing in 30 s. ' + last_log())


def ended():
    """Why the last session ended, when it was not a plain stop."""
    lines = LOG.read_text(encoding='utf-8', errors='replace').splitlines() if LOG.exists() else []
    # A traceback ends with indented lines; its first unindented line from the end says what went wrong.
    reason = next((line for line in reversed(lines) if line.strip() and not line[0].isspace()), '')
    return '' if reason in ('', 'Session stopped', 'Session ready') else reason


def query(options):
    pairs = dict(item.split('=', 1) for item in options['url_extra'])
    pairs.update(lab=1, seed=options['seed'])
    if options['at']:
        level, _, step = options['at'].partition(':')
        pairs['level'] = level
        if step:
            pairs['step'] = step
    return urlencode(pairs)


def frames(seconds):
    value = float(seconds)
    if not math.isfinite(value) or not 0 < value <= 60:
        raise PlayError('Use a time greater than 0 and at most 60 seconds.')
    return max(1, math.floor(value * 60 + .5))


def event_words(event):
    kind = event['type']
    name = event.get('enemyType', event.get('by', 'enemy'))
    enemy = f"{name} #{event.get('id', '?')}"
    what = {
        'windup': 'Readied a strike', 'swing': 'Swung sword', 'jump': 'Jumped', 'land': 'Landed',
        'dash': 'Dashed', 'hurt': f'Hit by {name}', 'kill': f'Defeated {enemy}',
        'tell': f"{enemy} warns of {event.get('move', 'an attack')}", 'strike': f'{enemy} attacked',
        'spawn': f'{enemy} appeared', 'step': f"Reached {event.get('name')}",
        'heal': f"Restored {event.get('amount')} hearts", 'down': 'Hero went down',
        'fell': 'Fell off the ground', 'back': 'Returned to safe ground', 'retry': 'Retry began',
        'mirror': f"Turned mirror {event.get('name')}", 'fed': f"Light reached {event.get('name')}",
        'solved': 'Solved the mirror puzzle', 'chest': f"Opened the {event.get('which')} chest",
        'offer': 'Choose a gift', 'card': f"Picked {event.get('id')}", 'won': 'Cleared the level',
        'gate': f"{event.get('name', 'Gate').capitalize()} gate {'opened' if event.get('open') else 'shut'}",
        'wave': f"Wave {event.get('index')} began", 'waveClear': f"Wave {event.get('index')} cleared",
        'out': f"Fire {event.get('index', 0) + 1} went out", 'crumble': 'Stairs crumbled',
        'broken': 'Sword broke', 'tired': 'Enemy is open to attack', 'wake': 'Warden woke',
        'hit': f"Struck enemy #{event.get('id', '?')}", 'burn': f"Burned enemy #{event.get('id', '?')}",
        'dashHit': f"Dash hit enemy #{event.get('id', '?')}", 'windHit': f"Wind hit enemy #{event.get('id', '?')}",
        'crash': 'Charge crashed', 'door': 'Door opened', 'rise': 'Shadow rose', 'sea': 'Reached the sea',
    }
    return what.get(kind)


class Hands:
    def __init__(self, page, device):
        self.page = page
        self.device = device
        self.size = page.viewport_size
        self.touch = device.startswith('phone')
        self.pad = device == 'pad'
        self.keys = set()
        self.fingers = {}
        self.mode = ''
        if self.touch:
            self.cdp = page.context.new_cdp_session(page)
            self.base = (self.size['width'] * .23, self.size['height'] * .65)
        if self.pad:
            self.page.evaluate('() => { __pad.connected = true; __lab.advance(0); }')

    def keyboard(self, keys):
        for key in sorted(self.keys - keys):
            self.page.keyboard.up(key)
            self.keys.remove(key)
        for key in sorted(keys - self.keys):
            self.page.keyboard.down(key)
            self.keys.add(key)

    def touch_event(self, kind, points):
        before = self.page.evaluate('() => __playTouches')
        self.cdp.send('Input.dispatchTouchEvent', {
            'type': kind, 'touchPoints': [dict(x=x, y=y, id=i) for i, (x, y) in points.items()]})
        self.page.wait_for_function('before => __playTouches > before', arg=before, timeout=2000)

    def finger(self, i, p):
        # CDP ends the named finger; the thumb can keep holding the stick.
        if p is None:
            if i in self.fingers:
                self.touch_event('touchEnd', {i: self.fingers[i]})
                del self.fingers[i]
        elif i not in self.fingers:
            self.fingers[i] = p
            self.touch_event('touchStart', {i: p})
        elif p != self.fingers[i]:
            self.touch_event('touchMove', {i: p})
            self.fingers[i] = p

    def button(self, name):
        locator = self.page.get_by_role('button', name=name, exact=True).filter(visible=True)
        if locator.count() != 1:
            raise PlayError(f'Expected one visible button named "{name}". Use look for its name.')
        box = locator.bounding_box(timeout=2000)
        if box is None:
            raise PlayError(f'Button "{name}" disappeared.')
        return box['x'] + box['width'] / 2, box['y'] + box['height'] / 2

    def pad_input(self, x=0, z=0, turn=0, taps=()):
        self.page.evaluate("""([x, z, turn, taps]) => {
            __pad.axes = [x, z, turn, 0];
            __pad.buttons = __pad.buttons.map((_, i) => ({ pressed: taps.includes(i), value: +taps.includes(i) }));
        }""", [x, z, turn, [PAD_BUTTONS[t] for t in taps]])

    def touch_mode(self):
        if not self.fingers and self.page.evaluate("() => __lab.state('device') !== 'touch'"):
            self.finger(0, self.base)
            self.finger(0, None)
            self.page.evaluate('() => __lab.advance(0)')

    def clear(self):
        self.keyboard(set())
        if self.fingers:
            try:
                self.cdp.send('Input.dispatchTouchEvent', {'type': 'touchCancel', 'touchPoints': []})
            finally:
                self.fingers.clear()
        if self.pad:
            self.pad_input()
            self.page.evaluate('() => __lab.advance(0)')

    def drag(self, turn):
        # Touch input applies .0052 * 1.15 radians per pixel on the right side.
        left, right = self.size['width'] * .50, self.size['width'] * .94
        y = self.size['height'] * .32
        pixels = turn / (.0052 * 1.15)
        while abs(pixels) > 1e-5:
            dx = math.copysign(min(abs(pixels), right - left), pixels)
            start = left if dx > 0 else right
            self.finger(1, (start, y))
            self.finger(1, (start + dx, y))
            self.finger(1, None)
            pixels -= dx

    def segment(self, order):
        hold, tap, turn = (order[k] for k in ('hold', 'tap', 'turn'))
        x = int('right' in hold) - int('left' in hold)
        z = int('back' in hold) - int('forward' in hold)
        if self.touch:
            if tap:
                self.touch_mode()
            if x or z:
                if 0 not in self.fingers:
                    self.finger(0, self.base)
                size = 46 / math.hypot(x, z)
                self.finger(0, (self.base[0] + x * size, self.base[1] + z * size))
            else:
                self.finger(0, None)
            if turn:
                self.drag(turn)
            # A full tap is buffered by input.js while the stick finger stays down.
            for name in tap:
                self.finger(1, self.button(name.capitalize()))
                self.finger(1, None)
        elif self.pad:
            # The right stick squares its gain. Match the Q/E rate over the segment.
            speed = min(1, abs(turn) * 60 / (3.3 * order['ticks']))
            axis = math.copysign(.18 + .78 * math.sqrt(speed), turn) if turn else 0
            self.pad_input(x, z, axis, tap)
        else:
            want = {MOVE[name] for name in hold}
            if turn:
                want.add('KeyE' if turn > 0 else 'KeyQ')
            self.keyboard(want)
            for name in tap:
                self.page.keyboard.press(TAP[name])

    def release_taps(self):
        if self.pad:
            self.page.evaluate("""() => {
              __pad.buttons = __pad.buttons.map(() => ({ pressed: false, value: 0 }));
              __lab.advance(0);
            }""")

    def tap_at(self, x, y):
        if self.touch:
            from playwright.sync_api import TimeoutError as InputTimeout

            click, before = self.page.evaluate("""([x, y]) => {
              const button = document.elementFromPoint(x, y)?.closest('button, [role="button"]');
              const click = !!button && !button.matches('.thumb, :disabled');
              return [click, __playClicks];
            }""", [x, y])
            self.finger(0, (x, y))
            self.finger(0, None)
            if click:
                try:
                    self.page.wait_for_function('n => __playClicks > n', arg=before, timeout=1000)
                except InputTimeout:
                    # Chromium can suppress the first click after a drag. Retry only if no click arrived.
                    if self.page.evaluate('() => __playClicks') == before:
                        self.finger(0, (x, y))
                        self.finger(0, None)
                        self.page.wait_for_function('n => __playClicks > n', arg=before, timeout=1000)
        else:
            self.page.mouse.click(x, y)
            self.mode = 'simulated mouse'

    def phone_menu(self, action):
        if action == 'pause':
            state, scene = self.page.evaluate("() => [__game.state, __game.scene]")
            name = 'Skip' if scene == 'ending' else {'playing': 'Pause', 'paused': 'Resume', 'prologue': 'Pause', 'shore': 'Skip'}.get(state)
            return self.button(name) if name else None
        if action == 'confirm':
            focus = self.page.locator('button:focus')
            if focus.count():
                box = focus.bounding_box(timeout=500)
                if box:
                    return box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
        return None

    def press(self, key, ticks):
        name = key.lower()
        action = ALIASES.get(name, name)
        target = self.phone_menu(action) if self.touch else None
        if self.pad and action in PAD_BUTTONS:
            self.pad_input(taps=[action])
        elif target:
            self.tap_at(*target)
        elif self.touch and action in TAP:
            self.touch_mode()
            self.finger(1, self.button(action.capitalize()))
        else:
            if self.touch or self.pad:
                self.mode = 'simulated keyboard'
            self.keyboard({MENU.get(name, TAP.get(name, MOVE.get(name, key)))})
        try:
            self.page.evaluate('n => __lab.advance(n)', ticks)
        finally:
            self.clear()

class Session:
    def __init__(self, browser, page, engine, device, errors):
        self.browser, self.page, self.device = browser, page, device
        self.errors, self.reported = errors, 0
        self.hands = Hands(page, device)
        card = self.page.evaluate(GPU)
        if not card:
            raise PlayError('WebGL2 is unavailable in this browser.')
        gpu = 'GPU hidden' if card == 'hidden' else f"GPU {card}"
        self.environment = f'{engine}, {gpu}'
        self.input = ('an emulated phone, not a phone' if self.hands.touch else
                      'simulated pad' if self.hands.pad else 'simulated keyboard')
        pics = self.pictures()
        self.serial = int(pics[-1].stem.split('-')[1]) if pics else 0

    def lab(self, method, *args):
        return self.page.evaluate('([method, args]) => __lab[method](...args)', [method, args])

    def pictures(self):
        return sorted((p for p in OUT.glob('look-*.png') if re.fullmatch(r'look-\d+\.png', p.name)),
                      key=lambda p: int(p.stem.split('-')[1]))

    def picture(self):
        self.lab('advance', 0)
        self.serial += 1
        path = OUT / f'look-{self.serial:03}.png'
        self.page.screenshot(path=str(path), scale='css', timeout=60000)  # a software card is slow
        for old in self.pictures()[:-200]:
            old.unlink()
        return str(path)

    def save_recording(self, name, force=False):
        if not isinstance(name, str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,60}', name):
            raise PlayError('Use a recording name of 1 to 60 letters, numbers, _ or -.')
        if re.fullmatch(r'CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9]', name, re.I):
            raise PlayError('Use a name that is not reserved on Windows.')
        folder = OUT / 'recordings'
        folder.mkdir(mode=0o700, exist_ok=True)
        info = folder.lstat()
        if stat.S_ISLNK(info.st_mode) or WIN and info.st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT:
            raise PlayError('Use a real recordings directory.')
        path = folder / f'{name}.json'
        recording = self.lab('recording')
        file = tempfile.NamedTemporaryFile(dir=folder, delete=False)
        temporary = Path(file.name)
        try:
            with file:
                file.write(wire(recording))
            if force:
                # Replace the file itself, even if a previous name is a link.
                temporary.replace(path)
            else:
                try:
                    os.link(temporary, path)
                except FileExistsError as error:
                    raise PlayError(f'{path} already exists. Use --force to overwrite.') from error
        finally:
            temporary.unlink(missing_ok=True)
        note = ' Exact replay is only promised for Chromium/Chrome and node.' if self.device == 'webkit' else ''
        return dict(message=f"Saved {path}: {recording['calls']} calls, {recording['seconds']:.2f} s.{note}",
                    recording=str(path), calls=recording['calls'], seconds=recording['seconds'])

    def act(self, orders, live):
        start = time.monotonic()
        spent = 0
        try:
            for i, order in enumerate(orders, 1):
                state = self.lab('state', 'state')
                status = self.lab('state', 'status')
                idle = not (order['hold'] or order['tap'] or order['turn'])
                playing = state in ('playing', 'prologue')
                # A wait may also watch what plays by itself: the dark water and the shore.
                waiting = status if playing and status in ('down', 'won') and idle else state if state in ('shore', 'water') and idle else None
                if (not playing or status != 'play') and not waiting:
                    return f'Stopped at segment {i}: {status if playing else state}.'
                ticks = order['ticks']
                if waiting == 'water':
                    # The next place is built in the page's own time: give it real time between small steps.
                    done = 0
                    while done < ticks:
                        step = min(15, ticks - done)
                        result = self.lab('advance', step, {'stop': True, 'waiting': waiting})
                        done += result['frames']
                        spent += result['frames']
                        if result['reason'] == 'shore':
                            waiting = 'shore'                     # the water became the shore: watch it on
                        elif result['reason'] and result['reason'] != waiting:
                            return f"Stopped at segment {i}: {result['reason']}."
                        time.sleep(step / 60 if live else .05)
                    continue
                self.hands.segment(order)
                for j in range(ticks if live else min(2, ticks)):
                    count = 1 if live or j == 0 else ticks - 1
                    if live:
                        time.sleep(max(0, start + (spent + 1) / 60 - time.monotonic()))
                    result = self.lab('advance', count, {'stop': True, 'waiting': waiting})
                    spent += result['frames']
                    if j == 0:
                        self.hands.release_taps()
                    if result['reason'] and result['reason'] != waiting:
                        return f"Stopped at segment {i}: {result['reason']}."
        finally:
            self.hands.clear()
        return f'Advanced {spent} frames ({spent / 60:.2f} s).'

    def action_key(self, key, times, ticks=1):
        before = self.lab('state', 'state')
        for _ in range(times):
            # A menu ignores input in its first 350 ms; wait that out in game time, then press once.
            self.lab('menuWait')
            self.hands.press(key, ticks)
        after = self.lab('state', 'state')
        return f'{key}: {before} -> {after}.' if before != after else f'{key}: sent {times} press(es).'

    def notes(self, since):
        events = self.lab('events', 500, since)
        counts = Counter(filter(None, map(event_words, events)))
        summary = [f'{label} x{n}' if n > 1 else label for label, n in counts.items()]
        if len(summary) > 12:
            summary = summary[:6] + [f'{len(summary) - 12} more kinds (see events)'] + summary[-6:]
        lost = events[0]['seq'] - since - 1 if events else 0
        if lost:
            summary.append(f'{lost} earlier events aged out of the 500-event log')
        return summary

    def command(self, command, args):
        if command == 'ping':
            return {'message': 'Alive.'}
        if command == 'stop':
            return {'message': 'Stopped.'}             # no browser call: a hung page must not hold a stop
        self.hands.mode = ''
        since = self.lab('eventId')
        reply = {}
        if command == 'look':
            reply['picture'] = self.picture()
        elif command == 'state':
            reply['state'] = self.lab('state', args.get('path'))
        elif command == 'events':
            reply['events'] = self.lab('events', bounded(args.get('n', 50), 0, 500, 'event count'))
        elif command == 'save-recording':
            reply = self.save_recording(args.get('name'), args.get('force', False))
        elif command == 'sound':
            # What an agent without ears can know: the audio state, the music's scene and every cue played so far.
            reply['sound'] = self.page.evaluate(
                "() => { const s = window.__sound; return s && { state: s.state, scene: s.scene, fires: s.fires, heard: s.heard }; }")
        elif command == 'errors':
            reply['errors'] = self.errors[:]
            self.errors.clear()
            self.reported = 0
        elif command == 'stop':
            reply['message'] = 'Stopped.'
        elif command == 'do':
            orders = self.lab('plan', args['orders'])
            reply['message'] = self.act(orders, args.get('live'))
            if args.get('picture'):
                reply['picture'] = self.picture()
        elif command == 'run':
            result = self.lab('bot', args['bot'], args.get('until'), frames(args.get('seconds', 20)))
            reply['message'] = f"{args['bot']}: {result['frames']} frames, {result['reason']}."
            self.hands.mode = 'bot using game orders'
        elif command in ('menu', 'press', 'hold'):
            key = args['key']
            if not isinstance(key, str) or not re.fullmatch(r'[A-Za-z0-9 _+\-]{1,50}', key):
                raise PlayError('Use a key name such as KeyW, Enter, or ShiftLeft.')
            count = bounded(args.get('times', 1), 1, 100, 'press count')
            if command == 'hold' and key.lower() in MOVE and self.device != 'pc' and self.device != 'webkit':
                done = self.act(self.lab('plan', f"{key} {float(args['seconds']):.9f}"), False)
                reply['message'] = f'Held {key}: {done}'
            else:
                ticks = frames(args['seconds']) if command == 'hold' else 1
                reply['message'] = self.action_key(key, count, ticks)
                if command == 'hold':
                    change = reply['message'].split(': ', 1)[1]
                    reply['message'] = f'Held {key} for {ticks / 60:.2f} s.' + (f' {change}' if '->' in change else '')
        elif command == 'tap':
            target = args['target']
            pair = re.fullmatch(r'\s*(\d+(?:\.\d*)?|\.\d+)\s*,\s*(\d+(?:\.\d*)?|\.\d+)\s*', target)
            self.lab('menuWait')
            if pair:
                x, y = map(float, pair.groups())
                if not 0 <= x <= 1 or not 0 <= y <= 1:
                    raise PlayError('Tap coordinates must be between 0 and 1.')
                x = min(x * self.hands.size['width'], self.hands.size['width'] - 1)
                y = min(y * self.hands.size['height'], self.hands.size['height'] - 1)
            else:
                x, y = self.hands.button(target)
            self.hands.tap_at(x, y)
            self.lab('advance', 1)
            reply['message'] = f'Tapped {target}.'
        else:
            raise PlayError('Unknown command.')
        if command in ('look', 'do', 'run', 'press', 'hold', 'menu', 'tap'):
            reply['look'] = self.lab('look')
        if command in ('do', 'run', 'press', 'hold', 'menu', 'tap'):
            reply['happened'] = self.notes(since)
        return self.decorate(reply)

    def decorate(self, reply):
        mode = f' ({self.hands.mode})' if self.hands.mode else ''
        reply['input'] = f'{self.input}{mode}, {self.environment}'
        new = len(self.errors) - self.reported
        if new > 0:
            reply['new_errors'] = new
            self.reported = len(self.errors)
        return reply


def bounded(value, low, high, name):
    if not isinstance(value, int) or isinstance(value, bool) or not low <= value <= high:
        raise PlayError(f'Use {low} to {high} for {name}.')
    return value


@contextmanager
def browser_session(url, options):
    from playwright.sync_api import Error, sync_playwright

    sys.path.insert(0, str(ROOT))
    from check import FLAGS, PAD

    device = options['device']
    touch = device.startswith('phone')
    width, height = {'phone': (390, 844), 'phone-wide': (844, 390)}.get(device, (1280, 720))
    with sync_playwright() as playwright:
        if device == 'webkit':
            browser = playwright.webkit.launch(headless=True, timeout=15000)
            engine = 'Playwright WebKit'
        else:
            browser = None
            # CI installs bundled Chromium and may have no GPU.
            ci = os.environ.get('CI') == 'true'
            if not ci:
                try:
                    browser = playwright.chromium.launch(channel='chrome', args=FLAGS, headless=True, timeout=15000)
                    engine = 'Chrome'
                except Error as error:
                    print(f'Chrome launch failed, trying bundled Chromium: {error}', flush=True)
            if browser is None:
                flags = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] if ci or not WIN else []
                browser = playwright.chromium.launch(headless=True, args=flags, timeout=15000)
                engine = 'bundled Chromium'
        try:
            context = browser.new_context(viewport={'width': width, 'height': height}, has_touch=touch,
                                          is_mobile=touch, device_scale_factor=2 if touch else 1,
                                          reduced_motion='reduce' if options['calm'] else 'no-preference')
            page = context.new_page()
            page.set_default_timeout(8000)
            errors = []
            page.on('console', lambda msg: errors.append('Console: ' + msg.text) if msg.type == 'error' else None)
            page.on('pageerror', lambda error: errors.append('Page: ' + str(error)))
            page.on('requestfailed', lambda req: errors.append(f'Request: {req.url} ({req.failure})'))
            page.add_init_script(REFUSE_LOCK)
            if touch:
                page.add_init_script(TOUCH_ACK)
            if device == 'pad':
                page.add_init_script(PAD)
            # --fresh leaves the first-launch flow in the agent's hands (ftue=1).
            suffix = query(options) + ('&ftue=1' if options['fresh'] else '')
            page.goto(url + '?' + suffix, wait_until='domcontentloaded', timeout=30000)
            page.bring_to_front()
            if not page.evaluate('() => document.hasFocus()'):
                raise PlayError('The browser page did not get focus.')
            try:
                page.wait_for_function("window.__lab && ['menu','prologue','playing','water','shore'].includes(__game.state)", timeout=45000)
                # Water must finish loading asynchronously; the shore then has its own nine-second scene,
                # which --fresh leaves to the agent with the rest of the first launch.
                for transitional, limit in [('water', 11)] + ([] if options['fresh'] else [('shore', 40)]):
                    for _ in range(limit):
                        if page.evaluate('() => __game.state') != transitional:
                            break
                        page.evaluate('() => __lab.advance(15, {draw: false})')
                    if transitional == 'water' and page.evaluate("() => __game.state === 'water'"):
                        page.wait_for_function("() => __game.state !== 'water'", timeout=45000)
                if page.evaluate("() => !['menu','prologue','playing','shore'].includes(__game.state)"):
                    raise PlayError('The lab did not reach the menu. ' + ' | '.join(errors[-8:]))
            except Error as error:
                raise PlayError('The lab did not reach the menu. ' + ' | '.join(errors[-8:])) from error
            session = Session(browser, page, engine, device, errors)
            if options['at']:
                level, _, step = options['at'].partition(':')
                actual_level, actual_step = session.lab('state', 'level'), session.lab('state', 'step')
                if actual_level != level or step and actual_step != step:
                    asked = f'{level}/{step}' if step else level
                    why = ": the requested level's stage is unavailable" if actual_level != level else ': unknown step for this level'
                    raise PlayError(f'The game started at {actual_level}/{actual_step}, not {asked}{why}.')
            session.lab('advance', 0)
            if not options['fresh'] and session.lab('state', 'state') == 'menu':
                session.action_key('Enter', 1)
                if session.lab('state', 'state') != 'playing':
                    raise PlayError('Enter did not start the game.')
                for _ in range(10):
                    if session.lab('state', 'scene') != 'opening':
                        break
                    session.lab('advance', 15, {'draw': False})
            if not options['fresh'] and session.hands.touch:
                session.hands.touch_mode()
            yield session
        finally:
            browser.close()


def handle(conn, token, session):
    try:
        deadline = time.monotonic() + 2
        data = bytearray()
        while len(data) < MAX_LINE:
            left = deadline - time.monotonic()
            if left <= 0:
                return False, False
            conn.settimeout(left)
            chunk = conn.recv(min(4096, MAX_LINE - len(data)))
            if not chunk:
                return False, False
            line, end, _ = chunk.partition(b'\n')
            data.extend(line)
            if end:
                break
        else:
            return False, False
        request = json.loads(data)
        key = request.get('token')
        if not isinstance(key, str) or not secrets.compare_digest(key.encode(), token.encode()):
            return False, False
        cmd, args = request['command'], request['args']
        if not isinstance(args, dict):
            raise ValueError('Expected a command and arguments.')
    except (OSError, ValueError, AttributeError, KeyError, RecursionError):
        return False, False

    def hung():
        print(f'Command {cmd!r} timed out in the browser.', flush=True)
        os._exit(1)

    watchdog = threading.Timer(TIMEOUT, hung)
    watchdog.daemon = True
    watchdog.start()
    try:
        conn.settimeout(2)
        try:
            reply = session.command(cmd, args)
        except Exception as error:
            # A page error comes as "Page.evaluate: Error: <text>" and a stack: only the text helps.
            text = re.sub(r'^Page\.evaluate: (?:\w*Error: )?', '', str(error)).split('\n    at ')[0]
            reply = session.decorate({'error': text})
        conn.sendall(wire(reply))
    except (OSError, ValueError):
        pass
    finally:
        watchdog.cancel()
    return True, cmd == 'stop'


def serve(options):
    owner = False
    try:
        check_folder()
        with lock('serve.lock', wait=10):
            try:
                with site(ROOT / 'dist-lab') as url, browser_session(url, options) as session, socket.socket() as listener:
                    listener.bind(('127.0.0.1', 0))
                    listener.listen(8)
                    listener.settimeout(1)
                    token = secrets.token_urlsafe(32)
                    save_session(dict(port=listener.getsockname()[1], token=token, pid=os.getpid(),
                                      launch=options['launch']))
                    owner = True
                    print('Session ready', flush=True)
                    idle_until = time.monotonic() + IDLE
                    while time.monotonic() < idle_until:
                        if not session.browser.is_connected() or session.page.is_closed():
                            raise PlayError('The browser closed during the session.')
                        try:
                            conn, _ = listener.accept()
                        except socket.timeout:
                            # Playwright dispatches error and crash notifications while it is called.
                            session.page.wait_for_timeout(1)
                            continue
                        with conn:
                            used, stop = handle(conn, token, session)
                        if stop:
                            # Gone for every client at once; the browser closes after this.
                            SESSION.unlink(missing_ok=True)
                            print('Session stopped', flush=True)
                            break
                        if used:
                            idle_until = time.monotonic() + IDLE
                    else:
                        print('Session expired after 20 idle minutes', flush=True)
            finally:
                if owner:
                    SESSION.unlink(missing_ok=True)
    except PlayError as error:
        print(error, flush=True)
        return 1
    except Exception:
        traceback.print_exc()
        return 1
    return 0


def start(options):
    if options['at'] and not re.fullmatch(r'[\w-]+(?::[\w-]+)?', options['at']):
        raise PlayError('Use --at LEVEL or --at LEVEL:STEP.')
    if any(not re.fullmatch(r'[^=&\s]+=.*', item) for item in options['url_extra']):
        raise PlayError('Use --url-extra a=b.')
    if not 0 <= options['seed'] <= 0xffffffff:
        raise PlayError('Seed must be between 0 and 4294967295.')
    private_folder()
    with lock('start.lock'):
        try:
            old = session_info()
            if old:
                ask(old, 'stop', {}, timeout=2)
        except (OSError, PlayError, ValueError, KeyError, TypeError, RecursionError):
            pass
        # A live daemon owns this lock until it finishes browser cleanup.
        with lock('serve.lock', wait=30):
            SESSION.unlink(missing_ok=True)
        if not options['no_build']:
            result = subprocess.run(['node', 'build.mjs', '--lab'], cwd=ROOT, capture_output=True,
                                    text=True, timeout=90, creationflags=NO_WINDOW)
            if result.returncode:
                raise PlayError(result.stderr or result.stdout or 'Lab build failed.')
        if not (ROOT / 'dist-lab' / 'control.js').is_file():
            raise PlayError('Missing dist-lab/control.js. Run start without --no-build.')
        options['launch'] = secrets.token_hex(8)       # tells this start's session from any other
        command = [sys.executable, str(Path(__file__).resolve()), '_serve', json.dumps(options)]
        kwargs = dict(cwd=ROOT, stdin=subprocess.DEVNULL)
        with LOG.open('wb') as log:
            kwargs.update(stdout=log, stderr=subprocess.STDOUT)
            if WIN:
                # Detach from the console and from a launcher job when it allows breakaway.
                flags = subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP
                try:
                    child = subprocess.Popen(command, **kwargs, creationflags=flags | subprocess.CREATE_BREAKAWAY_FROM_JOB)
                except PermissionError:
                    child = subprocess.Popen(command, **kwargs, creationflags=flags)
            else:
                child = subprocess.Popen(command, **kwargs, start_new_session=True)
        until = time.monotonic() + 100
        while time.monotonic() < until and child.poll() is None:
            current = session_info()
            if current and current.get('launch') == options['launch']:
                return ask(current, 'look', {}, timeout=90)  # the first picture is slow on a software card
            time.sleep(.15)
        if child.poll() is None:
            child.terminate()
            raise PlayError('The background session did not start in 100 s. ' + last_log())
        raise PlayError(f"{ended() or 'The background session ended at once.'} (log: {LOG})")


def parser():
    cli = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = cli.add_subparsers(dest='command', required=True)
    p = commands.add_parser('start')
    p.add_argument('--device', choices=DEVICES, default='pc')
    p.add_argument('--at')
    p.add_argument('--seed', type=int, default=7)
    for flag in ('fresh', 'calm', 'no-build'):
        p.add_argument('--' + flag, action='store_true')
    p.add_argument('--url-extra', action='append', default=[])
    p = commands.add_parser('do')
    p.add_argument('orders')
    p.add_argument('--picture', action='store_true')
    p.add_argument('--live', action='store_true')
    p = commands.add_parser('press')
    p.add_argument('key')
    p.add_argument('times', type=int, nargs='?', default=1)
    p = commands.add_parser('hold')
    p.add_argument('key')
    p.add_argument('seconds', type=float)
    commands.add_parser('menu').add_argument('key', choices=MENU)
    commands.add_parser('tap').add_argument('target')
    commands.add_parser('state').add_argument('path', nargs='?')
    commands.add_parser('events').add_argument('n', type=int, nargs='?', default=50)
    p = commands.add_parser('save-recording')
    p.add_argument('name')
    p.add_argument('--force', action='store_true')
    p = commands.add_parser('run')
    p.add_argument('bot')
    p.add_argument('--until')
    p.add_argument('--for', dest='seconds', type=float, default=20)
    for name in ('look', 'sound', 'errors', 'stop'):
        commands.add_parser(name)
    cli.add_argument('--json', action='store_true', help='print structured JSON (before or after the command)')
    return cli


def show(reply, as_json):
    if as_json:
        print(json.dumps(reply, ensure_ascii=True))
        return
    for key in ('input', 'error', 'message', 'picture'):
        if key in reply:
            print(f"input: {reply[key]}" if key == 'input' else reply[key])
    if 'happened' in reply:
        print('Events: ' + ('; '.join(reply['happened']) or 'none'))
    if 'look' in reply:
        print(reply['look'])
    if 'state' in reply:
        print(json.dumps(reply['state'], ensure_ascii=False, indent=2))
    if 'events' in reply:
        for event in reply['events']:
            words = event_words(event) or event['type']
            print(f"tick {event['tick']}: {words}  {json.dumps(event, ensure_ascii=False)}")
        if not reply['events']:
            print('No events.')
    if 'sound' in reply:
        s = reply['sound']
        if not s:
            print('No sound in this page.')
        else:
            heard = ', '.join(f'{name} x{n}' for name, n in sorted(s['heard'].items())) or 'nothing yet'
            print(f"Sound {s['state']}, music scene {s['scene'] or 'none'}, fires lit {s['fires']}.\nHeard: {heard}")
    if 'errors' in reply:
        print('\n'.join(reply['errors']) or 'No browser errors.')
    if reply.get('new_errors'):
        print(f"{reply['new_errors']} new browser error(s). Run errors for details.")


def main():
    if len(sys.argv) == 3 and sys.argv[1] == '_serve':
        return serve(json.loads(sys.argv[2]))
    args = sys.argv[1:]
    as_json = '--json' in args
    if as_json:
        args = [arg for arg in args if arg != '--json']
    options = vars(parser().parse_args(args))
    command = options.pop('command')
    options.pop('json')
    try:
        check_folder()
        if command == 'start':
            reply = start(options)
        else:
            current = session_info()
            if current is None or 'pid' in current and not alive(current['pid']):
                reason = ended()
                raise PlayError('No session. Run start.' + (f' The last one ended: {reason} (log: {LOG})' if reason else ''))
            try:
                reply = ask(current, command, options)
            except OSError as error:
                raise PlayError(f'Session did not answer ({error}). {last_log()}') from error
            if command == 'stop' and 'error' not in reply:
                wait_closed(current)
    except (PlayError, OSError, ValueError, subprocess.TimeoutExpired) as error:
        reply = {'error': str(error), 'input': 'simulated input, no browser response'}
    show(reply, as_json)
    return int('error' in reply)


if __name__ == '__main__':
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(errors='backslashreplace')
    raise SystemExit(main())
