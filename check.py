"""Plays the built game in a real browser with real inputs only.

npm run build, then: uv run --no-project --with playwright python check.py [--out DIR] [part ...]
Parts: keys pad touch camera focus. Without a part all of them run. Starts and stops its own server.
"""
import argparse
import json
import math
import os
import pathlib
import socket
import subprocess
import sys
import time

from playwright.sync_api import sync_playwright

HERE = pathlib.Path(__file__).resolve().parent
FLAGS = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] if os.name == 'nt' else ['--enable-gpu', '--mute-audio']
PATH = [(-12, 86), (-8, 74), (2, 63), (7, 52), (3, 41), (-2.6, 29)]
KEYS = {'up': 'KeyW', 'down': 'KeyS', 'left': 'KeyA', 'right': 'KeyD'}

PAD = """(() => {
  const pad = { id: 'Simulated', index: 0, connected: false, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  window.__pad = pad;
  navigator.getGamepads = () => pad.connected ? [pad] : [];
})()"""


class Player:
    """Reads `window.__game`, acts only through keys, a pad or fingers."""

    def __init__(self, page, how='keys', out=None):
        self.page, self.how, self.out, self.held = page, how, out, set()
        self.worst = {}
        self.shots = set()
        if how == 'touch':
            self.cdp = page.context.new_cdp_session(page)
            self.finger = False

    def game(self):
        return self.page.evaluate('() => window.__game')

    def shot(self, name):
        if self.out and name not in self.shots:
            self.shots.add(name)
            self.page.screenshot(path=str(self.out / f'{self.how}-{name}.png'))

    # ---- inputs
    def go(self, g, x, z):
        """Walk along the world direction (x, z)."""
        l = math.hypot(x, z)
        if l < 1e-3:
            return self.halt()
        x, z, yaw = x / l, z / l, g['camera']['yaw']
        fx, fz = math.sin(yaw), math.cos(yaw)
        ahead, right = x * fx + z * fz, -x * fz + z * fx
        if self.how == 'keys':
            want = {k for k, on in (('up', ahead > .38), ('down', ahead < -.38), ('left', right < -.38), ('right', right > .38)) if on}
            for k in self.held - want:
                self.page.keyboard.up(KEYS[k])
            for k in want - self.held:
                self.page.keyboard.down(KEYS[k])
            self.held = want
        elif self.how == 'pad':
            self.page.evaluate('([x, y]) => { __pad.axes[0] = x; __pad.axes[1] = y; }', [right, -ahead])
        else:
            if not self.finger:
                self.touch('touchStart', [(90, 640)])
                self.finger = True
            self.touch('touchMove', [(90 + right * 44, 640 - ahead * 44)])

    def halt(self):
        if self.how == 'keys':
            for k in self.held:
                self.page.keyboard.up(KEYS[k])
            self.held = set()
        elif self.how == 'pad':
            self.page.evaluate('() => { __pad.axes[0] = __pad.axes[1] = 0; }')
        elif self.finger:
            self.touch('touchEnd', [])
            self.finger = False

    def touch(self, kind, points):
        self.cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [{'x': x, 'y': y, 'id': i} for i, (x, y) in enumerate(points)]})

    def press(self, name):
        if self.how == 'keys':
            self.page.keyboard.press({'strike': 'KeyJ', 'dash': 'ShiftLeft', 'jump': 'Space', 'confirm': 'Enter', 'right': 'KeyD', 'left': 'KeyA'}[name])
        elif self.how == 'pad':
            i = {'strike': 2, 'dash': 1, 'jump': 0, 'confirm': 0, 'right': 15, 'left': 14}[name]
            self.page.evaluate('i => { __pad.buttons[i] = { pressed: true, value: 1 }; }', i)
            self.page.wait_for_timeout(45)
            self.page.evaluate('i => { __pad.buttons[i] = { pressed: false, value: 0 }; }', i)
            self.page.wait_for_timeout(25)
        elif name in ('strike', 'dash', 'jump'):
            # A second finger while the first one stays on the stick.
            self.page.evaluate("""n => { const b = document.getElementById(n), r = b.getBoundingClientRect(), o = { bubbles: true, pointerType: 'touch', pointerId: 77, clientX: r.x + 20, clientY: r.y + 20, button: 0 };
              b.dispatchEvent(new PointerEvent('pointerdown', o)); b.dispatchEvent(new PointerEvent('pointerup', o)); }""", name)

    # ---- what a careful player does
    def note(self, g):
        f = g.get('frame')
        if f:
            w = self.worst.setdefault(g['step'], {'p95': 0, 'p99': 0, 'calls': 0, 'triangles': 0, 'level': 9})
            for k in ('p95', 'p99', 'calls', 'triangles'):
                w[k] = max(w[k], f[k])
            w['level'] = min(w['level'], f['level'])

    def choose(self):
        """A held strike must not pick a card; then pick the second one."""
        before = self.game()
        self.page.wait_for_timeout(500)
        self.shot(f"cards-{len(before['cards']) + 1}")
        assert len(set(before['offer']) & set(before['cards'])) == 0, 'an owned card is offered'
        if self.how == 'touch':
            box = self.page.locator('.card').nth(1).bounding_box()
            self.page.touchscreen.tap(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
        else:
            self.press('right')
            self.page.wait_for_timeout(120)
            assert self.game()['focus'] == 1, 'the right card has no focus'
            self.press('confirm')
        self.page.wait_for_function("window.__game.state === 'playing'", timeout=3000)
        got = self.game()['cards']
        assert len(got) == len(before['cards']) + 1, 'no card was added'

    def fight(self, g):
        h, foes = g['hero'], [e for e in g['enemies'] if e['state'] not in ('dead', 'wake', 'spawn')]
        danger = None
        for m in g['marks']:
            left = m['total'] - m['t']
            dx, dz = h['x'] - m['x'], h['z'] - m['z']
            d = math.hypot(dx, dz)
            if m['kind'] == 'line':
                along, side = dx * m['fx'] + dz * m['fz'], dx * -m['fz'] + dz * m['fx']
                if -1 < along < m['length'] + 1 and abs(side) < m['width'] + .7:
                    s = 1 if side >= 0 else -1
                    danger = (left, -m['fz'] * s, m['fx'] * s)
            elif d < m['r'] + .6 and not (m['kind'] == 'sector' and dx * m['fx'] + dz * m['fz'] < -.3):
                danger = (left, dx or .1, dz or .1)
            if danger:
                break
        if danger:
            left, x, z = danger
            # Near the wall run along it instead of into it.
            cx, cz = h['x'], h['z'] + 23
            if g['step'] in ('court', 'warden') and math.hypot(cx, cz) > 10.5 and x * cx + z * cz > 0:
                x, z = (-cz, cx) if -cz * x + cx * z > 0 else (cz, -cx)
            self.go(g, x, z)
            if left < 17 and h['dashCooldown'] == 0:
                self.press('dash')
            return
        if not foes:
            return self.halt()
        e = min(foes, key=lambda e: math.hypot(e['x'] - h['x'], e['z'] - h['z']) - (2 if e['state'] in ('tired', 'recover', 'dizzy') else 0))
        dx, dz = e['x'] - h['x'], e['z'] - h['z']
        d = math.hypot(dx, dz)
        if d > e['radius'] + 1.45:
            self.go(g, dx, dz)
        else:
            self.halt()
            self.press('strike')

    def play(self, limit=420, die=False):
        """From the first step to the result. Returns the time line."""
        line, at, spot, start, died = [], '', 0, time.time(), False
        jumped = False
        while time.time() - start < limit:
            g = self.game()
            self.note(g)
            if g['step'] != at:
                at = g['step']
                line.append((at, round(time.time() - start, 1)))
                print(f'  {self.how}: {at} at {line[-1][1]} s, hearts {g["hearts"]}', flush=True)
            if g['state'] == 'result':
                self.halt()
                self.page.wait_for_timeout(900)
                self.shot('result')
                return {'line': line, 'seconds': round(time.time() - start), 'stats': g['stats'], 'cards': g['cards'], 'frames': self.worst, 'solved': g['solved']}
            if g['state'] == 'choosing':
                self.halt()
                self.choose()
                continue
            if g['scene'] == 'ending':
                self.halt()
                self.page.wait_for_timeout(400)
                continue
            h = g['hero']
            if g['status'] == 'down':
                died = True
                self.halt()
                self.page.wait_for_timeout(200)
                continue
            if die and not died and g['step'] == 'court' and g['wave']:
                self.halt()                                  # stand still and fall once
                self.page.wait_for_timeout(100)
                continue
            near = [e for e in g['enemies'] if e['state'] != 'dead' and math.hypot(e['x'] - h['x'], e['z'] - h['z']) < 9]
            if near or g['marks']:
                self.fight(g)
                if len(near) > 2:
                    self.shot(f"fight-{g['step']}")
            elif g['step'] == 'grass':
                while spot < len(PATH) and math.hypot(PATH[spot][0] - h['x'], PATH[spot][1] - h['z']) < 2:
                    spot += 1
                x, z = PATH[min(spot, len(PATH) - 1)]
                self.go(g, x - h['x'], z - h['z'] - (3 if spot >= len(PATH) else 0))
                if spot == 2 and not jumped:
                    self.halt()
                    self.shot('grass')
                    self.press('jump')
                    self.page.wait_for_function("window.__game.hero.air > 0", timeout=500)
                    self.page.wait_for_function("window.__game.hero.air === 0", timeout=1500)
                    jumped = True
                    self.press('strike')
            elif g['step'] == 'puzzle' and not g['solved']:
                self.puzzle(g)
            elif g['step'] == 'puzzle':
                self.shot('solved')
                if g['chests']['small'] == 'shut':
                    self.walk(g, [(0, 4.2), (0, -3)])
                else:
                    self.walk(g, [(2.4, -4.6), (0, -9), (0, -16)] if h['z'] > -5 else [(0, -16)])
            elif g['chests']['big'] == 'shut':
                self.shot('bigchest')
                self.walk(g, [(0, -20.6)])
            else:
                self.halt()
            self.page.wait_for_timeout(30)
        raise AssertionError(f'stuck: {json.dumps({k: g[k] for k in ("state", "step", "hero", "wave", "gates", "chests", "mirrors")})}')

    def walk(self, g, spots):
        h = g['hero']
        for x, z in spots:
            if z < h['z'] - .6 or abs(x - h['x']) > .7 and z < h['z'] + .4:
                return self.go(g, x - h['x'], z - h['z'])
        self.go(g, spots[-1][0] - h['x'], spots[-1][1] - h['z'])

    def puzzle(self, g):
        h = g['hero']
        fed = g['beam']['fed']
        # The first mirror until its light reaches the second, then the second until it reaches the eye.
        x, z = (8, 11.5) if not fed.get('B') else (0, 11.5)
        dx, dz = x - h['x'], z - h['z']
        if math.hypot(dx, dz) > 1.75:
            return self.go(g, dx, dz)
        self.go(g, dx, dz)
        self.page.wait_for_timeout(60)
        self.halt()
        self.shot('mirror')
        self.press('strike')
        self.page.wait_for_timeout(650)


def open_page(browser, url, size=(1440, 900), touch=False, pad=False, **more):
    context = browser.new_context(viewport={'width': size[0], 'height': size[1]}, has_touch=touch, is_mobile=touch, device_scale_factor=2 if touch else 1, **more)
    page = context.new_page()
    page.problems = []
    page.on('console', lambda m: page.problems.append(m.text) if m.type in ('error', 'warning') else None)
    page.on('pageerror', lambda e: page.problems.append(str(e)))
    if pad:
        page.add_init_script(PAD)
    page.goto(url)
    page.wait_for_function("window.__game?.state === 'ready'", timeout=40000)
    page.wait_for_timeout(1000)
    return page


def done(page, name, **facts):
    assert not page.problems, f'{name}: console {page.problems[:5]}'
    page.context.close()
    print(f'PASS {name} {json.dumps(facts)}', flush=True)


def check_keys(browser, url, out):
    """Whole slice by keyboard alone, with one fall; Play again."""
    page = open_page(browser, url + '?seed=7')
    page.keyboard.press('Enter')
    player = Player(page, 'keys', out)
    facts = player.play(die=True)
    assert facts['stats']['deaths'] >= 1, 'the fall did not count'
    page.keyboard.press('Enter')
    page.wait_for_function("window.__game.state === 'playing' && window.__game.step === 'grass' && window.__game.cards.length === 0", timeout=3000)
    done(page, 'keys', **facts)


def check_pad(browser, url, out):
    page = open_page(browser, url + '?seed=11', pad=True)
    page.evaluate('() => { __pad.connected = true; }')
    player = Player(page, 'pad', out)
    page.wait_for_timeout(400)
    player.press('confirm')
    page.wait_for_function("window.__game.state === 'playing'", timeout=3000)
    facts = player.play()
    done(page, 'pad', **facts)


def check_touch(browser, url, out):
    page = open_page(browser, url + '?seed=5', size=(390, 844), touch=True)
    player = Player(page, 'touch', out)
    player.shot('title')
    box = page.locator('#play').bounding_box()
    page.touchscreen.tap(box['x'] + 30, box['y'] + 20)
    page.wait_for_function("window.__game.state === 'playing'", timeout=3000)
    facts = player.play()
    done(page, 'touch', **facts)


def check_camera(browser, url, out):
    """Mouse with and without pointer lock, Q and E, the right stick, a finger; a drag never strikes, a click does."""
    page = open_page(browser, url)
    game = lambda: page.evaluate('() => window.__game')
    page.locator('#play').click()
    page.wait_for_timeout(2600)
    assert game()['state'] == 'playing'
    locked, before = game()['locked'], game()['camera']['yaw']
    page.mouse.move(700, 400)
    page.mouse.move(900, 400, steps=8)
    page.wait_for_timeout(200)
    if locked:
        assert abs(game()['camera']['yaw'] - before) > .1, 'the locked mouse does not turn'
        page.evaluate('() => document.exitPointerLock()')
        page.wait_for_function("window.__game.state === 'paused'", timeout=3000)
        page.evaluate("() => { HTMLCanvasElement.prototype.requestPointerLock = () => Promise.reject(new Error('denied')); }")
        page.locator('#resume').click()
        page.wait_for_timeout(400)
    g = game()
    assert g['state'] == 'playing' and not g['locked'], 'denied lock must still play'
    swings = lambda: page.evaluate("() => window.__game.hero.state")
    page.mouse.move(700, 500)
    page.mouse.down()
    page.mouse.move(860, 500, steps=10)
    page.mouse.up()
    page.wait_for_timeout(50)
    assert abs(game()['camera']['yaw'] - g['camera']['yaw']) > .1, 'a drag does not turn'
    assert swings() != 'strike', 'a drag fired a strike'
    page.mouse.down()
    page.mouse.up()
    page.wait_for_function("window.__game.hero.state === 'strike'", timeout=1000)
    page.wait_for_timeout(600)
    yaw = game()['camera']['yaw']
    page.keyboard.down('KeyE')
    page.wait_for_timeout(300)
    page.keyboard.up('KeyE')
    assert abs(game()['camera']['yaw'] - yaw) > .2, 'E does not turn'
    done(page, 'camera mouse', pointerLockGranted=locked)

    page = open_page(browser, url, pad=True)
    page.evaluate('() => { __pad.connected = true; __pad.buttons[0] = { pressed: false, value: 0 }; }')
    player = Player(page, 'pad')
    page.wait_for_timeout(300)
    player.press('confirm')
    page.wait_for_timeout(2500)
    yaw = player.game()['camera']['yaw']
    page.evaluate('() => { __pad.axes[2] = 1; }')
    page.wait_for_timeout(300)
    page.evaluate('() => { __pad.axes[2] = 0; __pad.axes[1] = -1; }')
    assert abs(player.game()['camera']['yaw'] - yaw) > .2, 'the right stick does not turn'
    page.wait_for_timeout(200)
    page.evaluate("() => { __pad.connected = false; const e = new Event('gamepaddisconnected'); e.gamepad = __pad; dispatchEvent(e); }")
    page.wait_for_timeout(200)
    assert player.game()['state'] == 'paused', 'a lost controller must pause'
    done(page, 'camera pad and lost controller')

    page = open_page(browser, url, size=(390, 844), touch=True)
    player = Player(page, 'touch')
    box = page.locator('#play').bounding_box()
    page.touchscreen.tap(box['x'] + 30, box['y'] + 20)
    page.wait_for_timeout(2500)
    yaw = player.game()['camera']['yaw']
    player.touch('touchStart', [(300, 400)])
    for i in range(8):
        player.touch('touchMove', [(300 - i * 14, 400)])
        page.wait_for_timeout(16)
    player.touch('touchEnd', [])
    page.wait_for_timeout(100)
    assert abs(player.game()['camera']['yaw'] - yaw) > .15, 'a finger does not turn'
    done(page, 'camera touch')


def check_focus(browser, url, out):
    """Blur, hidden tab, held keys across pause and cards."""
    page = open_page(browser, url)
    game = lambda: page.evaluate('() => window.__game')
    page.keyboard.press('Enter')
    page.wait_for_timeout(2500)
    page.keyboard.down('KeyW')
    page.wait_for_timeout(300)
    page.evaluate("() => dispatchEvent(new Event('blur'))")
    page.wait_for_timeout(100)
    assert game()['state'] == 'paused', 'blur must pause'
    tick = game()['tick']
    page.wait_for_timeout(600)
    assert game()['tick'] == tick, 'time runs while paused'
    page.keyboard.press('Enter')
    page.wait_for_timeout(500)
    g = game()
    assert g['state'] == 'playing' and g['tick'] - tick < 45, 'time was made up after the pause'
    assert math.hypot(g['hero']['vx'], g['hero']['vz']) < .05, 'an old key still moves the hero'
    page.keyboard.up('KeyW')
    # A hidden tab: the page is told so, as the browser does it.
    page.evaluate("() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); }")
    page.wait_for_timeout(100)
    assert game()['state'] == 'paused', 'a hidden tab must pause'
    done(page, 'focus and hidden tab')

    # Walk into the small chest with strike and jump held down.
    page = open_page(browser, url + '?seed=3&step=puzzle')
    page.keyboard.press('Enter')
    player = Player(page, 'keys')
    end = time.time() + 90
    while time.time() < end:
        g = player.game()
        if g['state'] == 'choosing':
            break
        if not g['solved']:
            player.puzzle(g)
        else:
            page.keyboard.down('Space')
            page.keyboard.down('KeyJ')
            player.walk(g, [(0, 4.2), (0, -3)])
        page.wait_for_timeout(30)
    assert player.game()['state'] == 'choosing', 'the chest did not open'
    page.wait_for_timeout(1200)
    assert player.game()['state'] == 'choosing', 'a held key picked a card'
    page.keyboard.up('Space')
    page.keyboard.up('KeyJ')
    player.halt()
    page.keyboard.press('Space')
    page.wait_for_timeout(300)
    g = player.game()
    assert g['state'] == 'playing' and len(g['cards']) == 1, 'a fresh press must pick'
    assert g['hero']['state'] != 'dash', 'the press that picked a card also dashed'
    assert g['hero']['air'] == 0, 'the press that picked a card also jumped'
    done(page, 'held keys and cards')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', type=pathlib.Path)
    parser.add_argument('parts', nargs='*')
    args = parser.parse_args()
    if args.out:
        args.out.mkdir(parents=True, exist_ok=True)
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        port = s.getsockname()[1]
    server = subprocess.Popen(['node', str(HERE / 'serve.mjs')], env={**os.environ, 'PORT': str(port), 'HOST': '127.0.0.1'}, stdout=subprocess.DEVNULL)
    failed = 0
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(channel='chrome', headless=True, args=FLAGS)
            for name in args.parts or ['keys', 'pad', 'touch', 'camera', 'focus']:
                try:
                    globals()[f'check_{name}'](browser, f'http://127.0.0.1:{port}/', args.out)
                except Exception as error:  # noqa: BLE001 - every part reports, the exit code tells
                    failed += 1
                    print(f'FAIL {name}: {error}', flush=True)
            browser.close()
    finally:
        server.terminate()
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    main()
