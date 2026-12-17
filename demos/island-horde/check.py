"""Live check of the built game in headless Chrome, played with real keys, touches and a simulated gamepad.

uv run --no-project --with playwright python check.py [url] [outdir] [case name filter]
A server must be running (npm run serve). Prints PASS or FAIL per check, exits 1 on a failure. All cases take about 19 minutes.
"""
import json
import math
import pathlib
import sys
import time
from contextlib import contextmanager
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4190/'
OUT = pathlib.Path(sys.argv[2] if len(sys.argv) > 2 else 'check-shots')
ONLY = sys.argv[3] if len(sys.argv) > 3 else ''
FLAGS = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio']
UNCAPPED = ['--disable-frame-rate-limit', '--disable-gpu-vsync']
WIDE, TALL = (1440, 900), (390, 844)
CARDS = ['fire', 'hands', 'stars', 'heart', 'sparks', 'thunder']
REASONS = {'blob': 'A blob bumped into you.', 'boar': 'A boar ran you over.',
           'spitter': 'A spitter\u2019s ball burst on you.', 'boss-touch': 'King Blob ran into you.',
           'boss-slam': 'King Blob landed on you.', 'boss-charge': 'King Blob charged into you.'}
PLAN = r'''(g, last) => {
  // Looks 1.2 s ahead for every pair of headings (and a dash first) and takes the safest one that keeps a target in range.
  const h = g.hero, T = g.threat, blob = [3, 3.5, 3.9, 4, 4.1, 4][g.wave - 1], dt = 0.12, steps = 10;
  const speed = { blob, boar: 4.1, spitter: 0, boss: 7 }, still = new Set(['dizzy', 'recover', 'warn', 'charge', 'slam', 'lob']);
  const near = g.enemies.filter(e => Math.hypot(e.x - h.x, e.z - h.z) < 9);
  const dirs = [...Array(8)].map((_, i) => [Math.cos(i * Math.PI / 4), Math.sin(i * Math.PI / 4)]);
  dirs.push([0, 0]);
  const boss = g.enemies.find(e => e.type === 'boss'), orbit = g.cards.stars && !boss ? 2.9 : 4.5;
  const roll = (a, b, dash) => {
    let x = h.x, z = h.z, immune = h.immune, score = 0;
    const es = near.map(e => [e.x, e.z, e.radius + 0.45, still.has(e.state) ? 0 : speed[e.type], e]);
    for (let i = 0; i < steps; i++) {
      const t = (i + 1) * dt, [dx, dz] = i < 3 ? dirs[a] : dirs[b], burst = dash && i < 2;
      const go = burst ? 1.8 : 6 * dt;
      x += dx * go; z += dz * go;
      const r = Math.hypot(x, z);
      if (r > 16) { x *= 16 / r; z *= 16 / r; }
      immune -= dt;
      const w = (1 - 0.06 * i), safe = burst || immune > 0;
      score -= Math.max(0, r - 10.5) ** 2 * 0.05;
      let closest = 99;
      for (const e of es) {
        let ex = x - e[0], ez = z - e[1], d = Math.hypot(ex, ez) || 1;
        if (e[3]) { const s = Math.min(d, e[3] * dt) / d; e[0] += ex * s; e[1] += ez * s; d -= s * d; }
        const gap = d - e[2];
        closest = Math.min(closest, d);
        if (e[4].state === 'charge' || e[4].state === 'warn') continue;
        if (gap < 0.12) score -= (safe ? 4 : 60) * w; else if (gap < 1.5) score -= (1.5 - gap) ** 2 * 2.2 * w;
      }
      if (closest < 99) score -= Math.abs(closest - orbit) * (closest > orbit ? 0.5 : 0.25);
      if (T) {
        const left = T.duration - T.time;
        if (T.kind === 'line') {
          const u = Math.max(0, Math.min(T.length, (x - T.x) * T.dx + (z - T.z) * T.dz));
          const gap = Math.hypot(x - T.x - T.dx * u, z - T.z - T.dz * u) - T.width / 2 - 0.45;
          if (gap < 0.4 && (T.active || t > left - 0.15) && t < left + 0.75) score -= (safe ? 6 : 50) * w * (gap < 0.15 ? 1 : 0.4);
          else if (gap < 0.4) score -= 1.5;
        } else {
          const gap = Math.hypot(x - T.x, z - T.z) - T.radius - 0.45;
          if (gap < 0.35 && Math.abs(t - left) < 0.14) score -= (safe ? 10 : 90) * (gap < 0.12 ? 1 : 0.4);
          else if (gap < 0.35 && t < left) score -= 0.8;
        }
      }
    }
    return score;
  };
  let best = null;
  const dash = h.dashCooldown === 0 && near.length;
  for (let a = 0; a < 9; a++) for (let b = 0; b < 9; b++) {
    let s = roll(a, b, false) + (last === a ? 0.8 : 0);
    if (!best || s > best.s) best = { a, s, dash: false };
    if (dash && a < 8) {
      s = roll(a, b, true) - (g.cards.fire ? 0.5 : 9);
      if (s > best.s) best = { a, s, dash: true };
    }
  }
  const [x, z] = dirs[best.a];
  return { a: best.a, x: Math.round(x), z: Math.round(z), dash: best.dash };
}'''
# Watches every frame: ground around the hero, hits, dashes, kills and the ticks gained per frame.
WATCH = '''() => {
  const w = window.watch = { left: 99, right: 99, up: 99, down: 99, opening: 99, hits: [], dashes: [], kills: [], jump: 0 };
  let old = __game;
  const look = now => {
    const g = __game, at = performance.timeOrigin + now;
    if (g.state === 'playing') {
      // The camera flies in during the first second, before any enemy exists.
      for (const side of ['left', 'right', 'up', 'down']) {
        if (g.tick > 60) w[side] = Math.min(w[side], g.view.ground[side]); else w.opening = Math.min(w.opening, g.view.ground[side]);
      }
      if (g.tick >= old.tick) {
        w.jump = Math.max(w.jump, g.tick - old.tick);
        if (g.hearts < old.hearts) w.hits.push({ tick: g.tick, lost: old.hearts - g.hearts, immune: g.hero.immune, at });
        if (g.hero.dashing && !old.hero.dashing) w.dashes.push({ tick: g.tick, at });
        if (g.stats.kills > old.stats.kills) w.kills.push({ tick: g.tick, at });
      }
    }
    old = g;
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}'''
PAD = '''window.pads = [null, null];
  navigator.getGamepads = () => [...pads];
  window.setPad = (x, z, pressed, index = 0) => { pads[index] = { index, connected: true, id: 'check', mapping: 'standard',
    axes: [x, z, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), value: +pressed.includes(i) })) }; };'''
# Text that is cut, controls outside the screen and HUD parts that cover each other.
LAYOUT = '''() => {
  const faults = [], seen = e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
  const pick = q => [...document.querySelectorAll(q)].filter(seen), label = e => e.id || e.className || e.tagName;
  for (const e of pick('h1,h2,p,button,.card-name,.card-copy,.card-level,#wave,#lesson,#hearts,.token,.result-board')) {
    if (e.closest('.card-flight')) continue;
    const r = e.getBoundingClientRect();
    if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) faults.push('outside: ' + label(e));
    if (e.matches('.card,.card-name,.card-copy,#wave,#lesson') && (e.scrollWidth > e.clientWidth + 2 || e.scrollHeight > e.clientHeight + 8) && e.clientWidth)
      faults.push(`cut: ${label(e)} ${e.scrollWidth}x${e.scrollHeight} in ${e.clientWidth}x${e.clientHeight}`);
    const card = e.closest('.card');
    if (card && card !== e && r.bottom > card.getBoundingClientRect().bottom - 6) faults.push('touches the edge of its card: ' + label(e));
  }
  const parts = document.querySelector('#curtain').hidden ? pick('#hearts,.token,.wave-plaque,#pause,#sound,#dash,#lesson,#title,#play,#ready-hint,#ready-best,.ready-rule')
    : pick('.card,#pick-heading,#result-heading,#result-line,#result-cards,#result-best,#again,#pause-heading,#resume,#restart');
  parts.forEach((a, i) => parts.slice(i + 1).forEach(b => {
    const p = a.getBoundingClientRect(), q = b.getBoundingClientRect();
    const x = Math.min(p.right, q.right) - Math.max(p.left, q.left), y = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
    if (p.width && q.width && p.height && q.height && x > 1 && y > 1) faults.push(`overlap ${x.toFixed()}x${y.toFixed()}: ${label(a)} and ${label(b)}`);
  }));
  return faults;
}'''
FOCUS = '''() => { const e = document.activeElement, s = getComputedStyle(e);
  return { on: e.id || e.dataset.index || e.tagName, seen: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2 }; }'''
# Pixels of the hero's navy, also when it pulses lighter; nothing else near the middle of the screen has it.
DARK = '''frames => Promise.all(frames.map(async data => {
  const image = new Image(), side = 260, c = new OffscreenCanvas(side, side).getContext('2d');
  image.src = 'data:image/jpeg;base64,' + data;
  await image.decode();
  c.drawImage(image, (side - image.width) / 2, (side - image.height) / 2);
  const p = c.getImageData(0, 0, side, side).data;
  let dark = 0;
  for (let i = 0; i < p.length; i += 4) dark += p[i] < 115 && p[i + 1] > p[i] - 6 && p[i + 2] > p[i + 1] + 15 && p[i + 2] < 165;
  return dark;
}))'''
failures = 0


def check(case, name, ok, detail=''):
    global failures
    failures += not ok
    print(f"{'PASS' if ok else 'FAIL'}  {case}: {name}  {detail}", flush=True)


class Player:
    """One device. hold() keeps an input until the next call; nothing but input reaches the game."""

    def __init__(self, page, device):
        self.page, self.device, self.keys, self.points, self.last = page, device, set(), {}, None
        self.cdp = page.context.new_cdp_session(page)

    def game(self):
        return self.page.evaluate('__game')

    def wait(self, milliseconds):
        self.page.wait_for_timeout(milliseconds)

    def until(self, state, seconds=10):
        self.page.wait_for_function('s => __game.state === s', arg=state, timeout=seconds * 1000)

    def fingers(self, **points):
        """Chrome takes the lifted fingers in touchEnd and every finger on the screen in the other two events."""
        before, self.points = self.points, {k: v for k, v in points.items() if v}
        lifted = {k: v for k, v in before.items() if k not in self.points}
        for kind, fingers in (('touchEnd', lifted), ('touchStart' if set(self.points) - set(before) else 'touchMove', self.points)):
            if fingers and (kind == 'touchEnd' or any(before.get(k) != v for k, v in fingers.items())):
                self.cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [
                    {'x': x, 'y': y, 'id': ('stick', 'dash').index(k)} for k, (x, y) in fingers.items()]})

    def hold(self, x=0, z=0, dash=False):
        size = max(1, (x * x + z * z) ** 0.5)
        if self.device == 'keys':
            want = {k for k, on in (('KeyA', x < 0), ('KeyD', x > 0), ('KeyW', z < 0), ('KeyS', z > 0), ('Space', dash)) if on}
            for key in self.keys - want:
                self.page.keyboard.up(key)
            for key in sorted(want - self.keys):
                self.page.keyboard.down(key)
            self.keys = want
        elif self.device == 'pad':
            self.page.evaluate('a => setPad(...a)', [x / size, z / size, [0] if dash else []])
        else:
            view, moving = self.page.viewport_size, x or z
            base = view['width'] * 0.25, view['height'] * 0.7
            if moving and 'stick' not in self.points:
                self.fingers(stick=base, dash=self.points.get('dash'))
            self.fingers(stick=moving and (base[0] + 41.9 * x / size, base[1] + 41.9 * z / size),
                         dash=dash and (view['width'] - 55, view['height'] - 60))

    def press(self, key, button=None, locator=None):
        """The same action on each device: a key, a pad button or a tap."""
        if self.device == 'keys':
            self.page.keyboard.press(key)
        elif self.device == 'pad':
            self.page.evaluate('b => setPad(0, 0, [b])', button)
            self.wait(60)
            self.page.evaluate('() => setPad(0, 0, [])')
            self.wait(40)
        else:
            self.page.locator(locator).tap()

    def start(self):
        if self.device == 'pad':
            self.hold()
            self.wait(80)
        self.press('Enter', 0, '#play')
        self.until('playing', 2)

    def drive(self):
        live = self.page.evaluate('last => { const g = __game; return { plan: g.state === "playing" ? (' + PLAN + ''')(g, last) : null,
          state: g.state, status: g.status, wave: g.wave, hearts: g.hearts, tick: g.tick, choices: g.choices,
          threat: g.threat?.kind, alive: g.enemies.length }; }''', self.last)
        move = live['plan']
        self.last = move and move['a']
        self.hold(move['x'], move['z'], move['dash']) if move else self.hold()
        return live

    def play(self, done, seconds=90, choose=False):
        """The autopilot, until done(snapshot). It stops at a menu unless it may choose cards."""
        end = time.time() + seconds
        while time.time() < end:
            live = self.drive()
            if done(live):
                break
            if live['state'] == 'choosing' and choose:
                self.wait(330)
                ids = [c['id'] for c in live['choices']]
                self.page.keyboard.press(str(1 + ids.index(next(c for c in CARDS if c in ids))))
            elif live['state'] != 'playing':
                break
            self.wait(15)
        return live


    def die(self, skip=False):
        """Stands still until the run is lost, with a card if a wave is won anyway. skip: Esc in the last slow motion."""
        end = time.time() + 150
        self.hold()
        while (state := self.game()['state']) != 'dead' and time.time() < end:
            if state == 'choosing':
                self.wait(330)
                self.press('Digit1', 0, '.card >> nth=0')
            if skip and self.page.evaluate("__game.state === 'playing' && __game.status === 'lost'"):
                self.page.keyboard.press('Escape')
                return self.game()['state']
            self.wait(50)
        self.until('dead', 1)


@contextmanager
def case(browser, name, size=WIDE, device='keys', query='?seed=7', calm=False, ratio=None):
    """A fresh context that records every page problem."""
    touch = device == 'touch'
    context = browser.new_context(viewport={'width': size[0], 'height': size[1]}, has_touch=touch, is_mobile=touch,
                                  device_scale_factor=ratio or (2 if touch else 1), reduced_motion='reduce' if calm else 'no-preference')
    page, problems = context.new_page(), []
    if device == 'pad':
        page.add_init_script(PAD)
    page.on('console', lambda m: m.type in ('error', 'warning') and problems.append(m.text))
    page.on('pageerror', lambda e: problems.append(str(e)))
    page.on('requestfailed', lambda r: problems.append(f'{r.url} {r.failure}'))
    page.on('response', lambda r: r.status >= 400 and problems.append(f'{r.url} {r.status}'))

    def shot(label):
        faults = page.evaluate(LAYOUT)
        page.screenshot(path=OUT / f'{name}-{label}.png')
        check(name, f'{label}: nothing cut, covered or outside', not faults, ascii(faults) if faults else '')
    try:
        page.goto(URL + query)
        page.wait_for_function('window.__game')
        page.evaluate('document.fonts.ready')
        page.wait_for_timeout(700)
        yield page, Player(page, device), shot
    finally:
        check(name, 'no console, page or request problems', not problems, ascii(problems[:5]) if problems else '')
        context.close()


def hits_are_fair(name, hits):
    gaps = [b['tick'] - a['tick'] for a, b in zip(hits, hits[1:])]
    check(name, 'a hit takes one heart, then 0.9 s immunity', bool(hits) and all(h['lost'] == 1 and h['immune'] > 0.7 for h in hits)
          and all(gap >= 53 for gap in gaps), f'{len(hits)} hits, ticks between them {gaps}')


def finish_wave(name, player, hold_dash=False):
    """Ends at the cards. With hold_dash the dash goes down in the breath before them and stays down."""
    player.play(lambda g: hold_dash and g['status'] == 'breath', 100)
    if hold_dash:
        player.hold(0, 0, True)
        player.until('choosing', 3)
        for _ in range(12):
            if player.device == 'keys':
                player.page.keyboard.down('Space')
            player.wait(60)
        held = player.game()['state']
        player.hold()
        player.wait(150)
        released = player.game()['state']
        check(name, 'a dash held since before the cards does not choose, nor does its release', held == released == 'choosing', f'{held}, {released}')


def choose(name, player, how, index):
    """Chooses card `index` and checks that it applies and that the confirm, still held, does not dash."""
    page, before = player.page, player.game()
    card = before['choices'][index]
    if how == 'tap':
        page.locator('.card').nth(index).tap()
    elif how == 'digit':
        page.keyboard.press(str(index + 1))
    else:
        for _ in range(index):
            if player.device == 'pad':
                player.hold(1, 0)
                player.wait(80)
                player.hold()
                player.wait(60)
            else:
                page.keyboard.press('ArrowRight')
        focus = page.evaluate(FOCUS)
        check(name, 'card focus moved and is visible', focus == {'on': str(index), 'seen': True}, focus)
        player.hold(0, 0, True) if player.device == 'pad' else page.keyboard.down(how)
    player.until('playing', 2)
    player.wait(350)
    after = player.game()
    player.hold() if player.device == 'pad' else how in ('Enter', 'Space') and page.keyboard.up(how)
    check(name, f'{how} chooses card {index + 1} and does not dash', after['wave'] == before['wave'] + 1
          and after['cards'][card['id']] == card['rank'] and after['hero']['dashCooldown'] <= before['hero']['dashCooldown']
          and not after['hero']['dashing'], f"{card['id']} {card['rank']}, dash cooldown "
          f"{before['hero']['dashCooldown']:.2f} -> {after['hero']['dashCooldown']:.2f}")


def full_run(browser, name, size, device):
    """Start, move, dash, wave 1, cards, hits, death, a new run and the saved best on one device."""
    with case(browser, name, size, device) as (page, player, shot):
        check(name, 'ready screen is shown', page.locator('#play').is_visible() and player.game()['state'] == 'ready')
        shot('ready')
        player.start()
        page.evaluate(WATCH)
        player.hold(1, 0)
        player.wait(120)
        a = player.game()
        check(name, 'starts', a['state'] == 'playing' and a['device'] == device, a['device'])
        player.wait(500)
        b = player.game()
        speed = (b['hero']['x'] - a['hero']['x']) * 60 / (b['tick'] - a['tick'])
        check(name, 'moves at 6 units a second', 5.7 < speed < 6.05 and abs(b['hero']['z'] - a['hero']['z']) < 0.01, f'{speed:.2f}')
        player.hold(-1, 0)
        player.wait(60)
        a = player.game()
        player.hold(-1, 0, True)
        player.wait(330)
        player.hold(-1, 0)
        b = player.game()
        gain = a['hero']['x'] - b['hero']['x'] - (b['tick'] - a['tick']) * 0.1
        check(name, 'dashes 3.6 units in 0.18 s', 2.2 < gain < 2.8 and b['hero']['dashCooldown'] > 0.9, f'{gain:.2f} over walking, 2.52 expected')
        player.play(lambda g: g['tick'] > 480, 10)
        shot('wave1')
        finish_wave(name, player, True)
        end = player.game()
        check(name, 'wave 1 is finished by real input', end['state'] == 'choosing' and end['wave'] == 1, f"tick {end['tick']}, hearts {end['hearts']}")
        shot('cards')
        choose(name, player, {'touch': 'tap', 'keys': 'Enter', 'pad': 'stick + A'}[device], 1)
        if device == 'keys':
            finish_wave(name, player)
            player.wait(350)
            choose(name, player, 'Space', 2)
        page.evaluate('watch.hits = []')
        shown = player.die(skip=device == 'keys')
        if device == 'keys':
            check(name, 'Esc in the last slow motion shows the result at once', shown == 'dead', shown)
        dead = player.game()
        wave = dead['wave']
        hits_are_fair(name, page.evaluate('watch.hits'))
        line, best = page.locator('#result-line').inner_text(), page.locator('#ready-best')
        check(name, 'dies with the cause on the result screen', dead['hearts'] == 0 and line == REASONS[dead['lastHit']]
              and page.locator('#result-heading').inner_text() == f'Down on wave {wave}', ascii(line))
        page.wait_for_timeout(420)
        shot('lost')
        if device == 'keys':
            focus = page.evaluate(FOCUS)
            page.mouse.click(60, 600)
            clicked = page.evaluate(FOCUS)['on']
            check(name, 'result focus is visible and a click beside it keeps it', focus == {'on': 'again', 'seen': True} and clicked == 'again', f'{focus}, {clicked}')
        begun = time.time()
        player.press('Enter', 0, '#again')
        player.until('playing', 3)
        took, new = time.time() - begun, player.game()
        check(name, 'plays again in under 1 s with 5 hearts and no cards', took < 1 and new['hearts'] == new['maxHearts'] == 5
              and not any(new['cards'].values()) and new['wave'] == 1 and new['tick'] < 60 and new['seed'] != dead['seed']
              and not page.locator('#cards-taken .token').count(), f"{took * 1000:.0f} ms, hearts {new['hearts']}, tick {new['tick']}")
        page.reload()
        page.wait_for_function('window.__game')
        page.wait_for_timeout(700)
        check(name, 'the best result survives a reload', player.game()['best'] == dead['best'] and dead['best']['wave'] == wave
              and best.inner_text() == f'Best run reached wave {wave}', best.inner_text())
        shot('ready-best')


def frozen(name, player, cause):
    """Expects a pause in which the tick stands still."""
    first = player.game()
    player.wait(1500)
    second = player.game()
    check(name, f'{cause} pauses and the tick stands still', first['state'] == second['state'] == 'paused'
          and first['tick'] == second['tick'], f"{first['state']}, tick {first['tick']} -> {second['tick']} in 1.5 s")
    return second


def resumed(name, player, before, how):
    """Expects only the ticks of the time that passed since the resume."""
    begun = player.page.evaluate('performance.now()')
    how()
    player.until('playing', 2)
    player.wait(600)
    after = player.page.evaluate('({ now: performance.now(), tick: __game.tick, hero: __game.hero })')
    gained, room = after['tick'] - before['tick'], (after['now'] - begun) * 0.06
    check(name, 'resumes with no catch-up jump', room * 0.6 < gained <= room + 4, f'{gained} ticks in {room / 0.06:.0f} ms')
    return after


def pauses(browser, name, size, device):
    with case(browser, name, size, device) as (page, player, shot):
        player.start()
        player.hold(1, 0)
        player.wait(300)
        page.evaluate("dispatchEvent(new Event('blur'))")
        player.wait(50)
        before = frozen(name, player, 'losing the focus')
        shot('pause')
        player.hold()
        player.wait(60)
        if device == 'keys':
            page.mouse.click(60, 600)
            focus = page.evaluate(FOCUS)['on']
            check(name, 'a click beside the menu leaves the focus on Resume', focus == 'resume', focus)
        after = resumed(name, player, before, lambda: player.press('Enter', 0, '#resume'))
        moved = abs(after['hero']['x'] - before['hero']['x'])
        check(name, 'nothing stays pressed after it', moved < 0.01 and not after['hero']['dashCooldown'], f'moved {moved:.2f}')
        player.press('Escape', 9, '#pause')
        player.wait(50)
        before = frozen(name, player, {'keys': 'Esc', 'pad': 'Start', 'touch': 'the pause button'}[device])
        if device != 'touch':
            resumed(name, player, before, lambda: player.press('Escape', 9))
        if device == 'pad':
            player.hold(1, 0)
            player.wait(150)
            seen = []
            for _ in range(2):
                page.evaluate('() => setPad(1, 0, [9])')
                player.wait(700)
                seen += [player.game()['state'], page.evaluate(FOCUS)['on']]
                player.hold(1, 0)
                player.wait(60)
            check(name, 'with the stick held, Start pauses on Resume and Start resumes', seen[:3] == ['paused', 'resume', 'playing'], seen[:3])
            page.evaluate("() => { const gone = pads[0]; pads[0] = null; dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: gone })) }")
            player.wait(60)
            before = frozen(name, player, 'a lost gamepad')
            player.hold()
            player.wait(100)
            page.locator('#sound').focus()
            resumed(name, player, before, lambda: player.press('', 0))
            page.locator('#sound').focus()
            player.press('', 0)
            check(name, 'A with Sound focused resumes a pause and dashes in play, and never mutes', player.game()['hero']['dashCooldown'] > 0
                  and page.locator('#sound').get_attribute('aria-pressed') == 'true')
            page.evaluate('() => { pads[0].connected = false }')
            player.wait(80)
            check(name, 'a pad that reports itself gone pauses too', player.game()['state'] == 'paused')
            player.press('', 9)
            seen = []
            # A and Start together with the second stick held; the first stick down too; both at rest; the first stick down; at rest; A on the second.
            for first, second in (((0, 0, [0]), (1, 0, [9])), ((0, 1, []), (1, 0, [])), ((0, 0, []), (0, 0, [])), ((0, 1, []), (0, 0, [])),
                                  ((0, 0, []), (0, 0, [])), ((0, -1, []), (0, 0, [])), ((0, 0, []), (0, 0, [0]))):
                page.evaluate('([a, b]) => { setPad(...a); setPad(...b, 1) }', [first, second])
                player.wait(100)
                seen.append(page.evaluate(FOCUS)['on'] if player.game()['state'] == 'paused' else player.game()['state'])
            check(name, 'two pads: Start wins over A, the menu waits until both rest, each can confirm',
                  seen == ['resume'] * 3 + ['restart'] * 2 + ['resume', 'playing'], seen)
        if device == 'keys':
            page.keyboard.press('Escape')
            walk, sound = [page.evaluate(FOCUS)], []
            for key in ('1', '2', '3', 'Tab', 'ArrowDown', 'ArrowUp', 'Tab', 'Enter', 'Space', 'Shift+Tab'):
                page.keyboard.press(key)
                walk.append(page.evaluate(FOCUS))
                sound.append(page.locator('#sound').get_attribute('aria-pressed'))
            spots = [w['on'] for w in walk]
            check(name, 'in the pause 1-3 do nothing, Tab and arrows move a visible focus, Enter and Space toggle Sound', player.game()['state'] == 'paused'
                  and spots == ['resume'] * 4 + ['restart', 'resume', 'restart', 'sound', 'sound', 'sound', 'restart'] and all(w['seen'] for w in walk)
                  and sound == ['true'] * 7 + ['false', 'true', 'true'], f'{spots}, {sound[-3:]}')
            page.locator('#restart').focus()
            page.keyboard.press('Enter')
            player.until('playing', 2)
            check(name, 'Restart starts a new run', player.game()['tick'] < 60, f"tick {player.game()['tick']}")


def keyboard_only(browser, name):
    """Tab through the ready screen and the cards; the sound choice is kept."""
    with case(browser, name) as (page, player, shot):
        walk = [page.evaluate(FOCUS)]
        for _ in range(3):
            page.keyboard.press('Tab')
            walk.append(page.evaluate(FOCUS))
        check(name, 'Tab reaches Play and Sound with visible focus', {'play', 'sound'} <= {w['on'] for w in walk}
              and all(w['seen'] for w in walk if w['on'] in ('play', 'sound')), [(w['on'], w['seen']) for w in walk])
        sound = page.locator('#sound')
        sound.focus()
        page.keyboard.press('Enter')
        off = sound.get_attribute('aria-pressed')
        check(name, 'Enter on Sound mutes and does not start', off == 'false' and player.game()['state'] == 'ready', off)
        page.reload()
        page.wait_for_function('window.__game')
        kept = sound.get_attribute('aria-pressed')
        sound.click()
        page.reload()
        page.wait_for_function('window.__game')
        check(name, 'the sound choice survives a reload', (kept, sound.get_attribute('aria-pressed')) == ('false', 'true'), kept)
        page.locator('#play').focus()
        player.start()
        finish_wave(name, player)
        player.wait(350)
        walk = [page.evaluate(FOCUS)]
        for key in ('Tab', 'Tab', 'Tab', 'Shift+Tab', 'ArrowLeft'):
            page.keyboard.press(key)
            walk.append(page.evaluate(FOCUS))
        page.mouse.click(60, 600)
        walk.append(page.evaluate(FOCUS))
        check(name, 'Tab and arrows walk the cards with visible focus, a click beside them keeps it', [w['on'] for w in walk] == ['0', '1', '2', '0', '2', '1', '1']
              and all(w['seen'] for w in walk), [w['on'] for w in walk])
        choose(name, player, 'digit', 2)


def calm_run(browser, name, size, device):
    with case(browser, name, size, device, calm=True) as (page, player, shot):
        player.start()
        page.evaluate(WATCH)
        finish_wave(name, player)
        player.wait(350)
        choose(name, player, 'tap' if device == 'touch' else 'digit', 0)
        page.evaluate('watch.hits = []')
        player.die()
        hits_are_fair(name, page.evaluate('watch.hits'))
        check(name, 'reduced motion plays to the result', page.locator('#again').is_visible())


def ground(browser, name, size, device):
    """Walks and dashes to the rim in eight directions; every frame must show 8 units of ground each way."""
    with case(browser, name, size, device) as (page, player, shot):
        player.start()
        page.evaluate(WATCH)
        reached = 0
        for way in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)):
            end = time.time() + 9
            while time.time() < end:
                live = player.game()
                hero = live['hero']
                if live['state'] == 'dead':
                    player.hold()
                    player.wait(450)
                    player.press('Enter', 0, '#again')
                elif live['state'] == 'choosing':
                    player.hold()
                    player.wait(330)
                    page.locator('.card').first.tap() if device == 'touch' else page.keyboard.press('1')
                elif live['state'] == 'playing':
                    out = (hero['x'] * way[0] + hero['z'] * way[1]) / (way[0] ** 2 + way[1] ** 2) ** 0.5
                    if out > 15 and not hero['dashing']:
                        reached += 1
                        player.wait(250)
                        break
                    # The last dash waits until it can end on the rim.
                    player.hold(*way, dash=not hero['dashCooldown'] and (out > 12.2 or out < 0))
                player.wait(20)
        seen = page.evaluate('watch')
        sides = {side: round(seen[side], 2) for side in ('left', 'right', 'up', 'down')}
        check(name, 'at least 8 units of ground on every side, dashes to the rim included', min(sides.values()) >= 8
              and reached == 8 and len(seen['dashes']) >= 8, f"{sides}, rim reached {reached} of 8, {len(seen['dashes'])} dashes, "
              f"{seen['opening']:.1f} at the least while the camera flies in")


def small_screen(browser, name, size):
    """This seed has 7 hearts and offers the longest card name."""
    with case(browser, name, size, 'touch', '?seed=56&wave=4') as (page, player, shot):
        shot('ready')
        player.start()
        player.play(lambda g: g['tick'] > 900, 20)
        shot('hud')
        finish_wave(name, player)
        player.wait(400)
        shot('cards')
        choose(name, player, 'tap', 2)
        player.die()
        player.wait(500)
        shot('lost')


def late_waves(browser, name, size, device, wave, ready):
    with case(browser, name, size, device, f'?seed=7&wave={wave}') as (page, player, shot):
        player.start()
        live = player.play(ready, 45)
        shot('play')
        check(name, 'is in play', live['state'] == 'playing' and ready(live), f"tick {live['tick']}, {live['alive']} alive, hearts {live['hearts']}")
        player.die()
        player.wait(500)
        shot('lost')
        check(name, 'a run from a later wave leaves the best alone', page.evaluate("localStorage.getItem('island-horde.best')") is None)


def rim_runner(browser, name, size, device):
    """Running along the rim without a dash and without reading the marks must lose to the boss."""
    with case(browser, name, size, device, '?seed=7&wave=6') as (page, player, shot):
        player.start()
        page.evaluate(WATCH)
        threats, end = {}, time.time() + 75
        while time.time() < end and (live := player.game())['state'] == 'playing':
            hero, threat = live['hero'], live['threat']
            turn = math.atan2(hero['z'], hero['x']) + 0.35
            x, z = 15.8 * math.cos(turn) - hero['x'], 15.8 * math.sin(turn) - hero['z']
            player.hold(*(0 if abs(v) < 0.38 * math.hypot(x, z) else math.copysign(1, v) for v in (x, z)))
            if threat:
                threats[threat['id']] = threat['kind']
                if list(threats.values()).count('line') == 2 and threat['time'] > 0.3 and 'line' not in threats:
                    threats['line'] = 'shot'
                    shot('line')
            player.wait(25)
        hits = page.evaluate('watch.hits')
        check(name, 'a blind runner along the rim who never dashes is hit and loses to the boss', live['state'] == 'dead' and len(hits) == live['maxHearts'],
              f"{live['state']} after {live['tick'] / 60:.0f} s, {len(hits)} hits, {live['lastHit']}, {len(threats) - ('line' in threats)} attacks")


def victory(browser, name):
    """One uninterrupted run from the normal start to a beaten boss, by keys only, at the game's own clock."""
    with case(browser, name) as (page, player, shot):
        player.start()
        page.evaluate(WATCH)
        begun = time.time()
        live = player.play(lambda g: g['state'] in ('won', 'dead'), 480, choose=True)
        wall, end, stats = time.time() - begun, player.game(), player.game()['stats']
        page.wait_for_timeout(600)
        shot('won')
        check(name, 'beats the boss', live['state'] == 'won' and page.locator('#result-heading').inner_text() == 'Island saved',
              f"{live['state']} on wave {end['wave']}, game {stats['seconds']:.1f} s, wall {wall:.1f} s, hearts {end['hearts']} of {end['maxHearts']}, "
              f"hits {stats['hits']}, kills {stats['kills']}, cards {end['cards']}, wave seconds {[round(s) for s in stats['waveSeconds']]}, "
              f"at most {page.evaluate('watch.jump')} ticks a frame")
        check(name, 'the best time is saved', end['best']['seconds'] == stats['seconds'], page.locator('#result-best').inner_text())


def motion(browser, name, size, device):
    """Contact sheets of consecutive frames around a dash, a kill and a hit."""
    frames, events = [], {}
    with case(browser, name, size, device) as (page, player, shot):
        def keep(frame):
            frames.append((frame['metadata']['timestamp'] * 1000, frame['data']))
            player.cdp.send('Page.screencastFrameAck', {'sessionId': frame['sessionId']})
        player.cdp.on('Page.screencastFrame', keep)
        player.start()
        page.evaluate(WATCH)
        player.play(lambda g: g['tick'] > 420, 10)
        player.hold()
        player.cdp.send('Page.startScreencast', {'format': 'jpeg', 'quality': 85, 'everyNthFrame': 1})
        player.wait(300)
        player.hold(1, 0, True)
        player.wait(500)
        player.play(lambda g: g['tick'] > 700, 8)
        player.hold()
        page.wait_for_function('watch.hits.length > 0', timeout=30000)
        player.play(lambda g: False, 1)
        player.cdp.send('Page.stopScreencast')
        seen, first = page.evaluate('watch'), frames[0][0] + 100
        events = {kind: [e['at'] for e in seen[kind] if e['at'] > first] for kind in ('dashes', 'kills', 'hits')}
    for kind, times in events.items():
        near = [f for f in frames if times and times[0] - 60 <= f[0] <= times[0] + 520]
        picked = near[::max(1, len(near) // 12)][:12]
        check(name, f'frames around the first of the {kind}', len(picked) >= 6, f'{len(near)} frames')
        sheet = browser.new_page(viewport={'width': 1920, 'height': 1000})
        sheet.set_content(f'<body style="margin:0;display:grid;gap:3px;background:#222;grid-template-columns:repeat({4 if size[0] > size[1] else 6},1fr)">'
                          + ''.join(f'<div style="position:relative"><img style="width:100%;display:block" src="data:image/jpeg;base64,{data}">'
                                    f'<b style="position:absolute;bottom:2px;left:4px;font:14px sans-serif">{at - times[0]:+.0f} ms</b></div>' for at, data in picked))
        sheet.screenshot(path=OUT / f'{name}-{kind}.png', full_page=True)
        if kind == 'hits':
            dark = sheet.evaluate(DARK, [data for at, data in frames if 0 < at - times[0] < 900])
            check(name, 'the hero is drawn in every frame of the immunity', len(dark) > 30 and min(dark) > 0.3 * max(dark), f'{min(dark)} to {max(dark)} dark pixels')
        sheet.close()


def performance(browser, name, size, device, query, ratio, capped):
    """Frame times over 12 s of play. Uncapped, a frame lasts as long as its work."""
    with case(browser, name, size, device, query, ratio=ratio) as (page, player, shot):
        gpu = page.evaluate("() => { const gl = document.createElement('canvas').getContext('webgl'); const x = gl.getExtension('WEBGL_debug_renderer_info');"
                            " return gl.getParameter(x.UNMASKED_RENDERER_WEBGL) }")
        if 'fixture' not in query:
            player.start()
            player.play(lambda g: g['tick'] > 900, 25)
        player.cdp.send('Performance.enable')

        def spent():
            return {m['name']: m['value'] for m in player.cdp.send('Performance.getMetrics')['metrics']}['TaskDuration']
        page.evaluate('''() => { const f = window.times = []; let then = 0;
          requestAnimationFrame(function look(now) { if (then) f.push(now - then); then = now; requestAnimationFrame(look); }) }''')
        before = spent()
        player.wait(12000) if 'fixture' in query else player.play(lambda g: False, 12)
        work, times, live = spent() - before, sorted(page.evaluate('times')), player.game()
        at = {part: times[min(len(times) - 1, len(times) * part // 100)] for part in (50, 95, 99)}
        check(name, 'p95 is one 60 Hz frame' if capped else 'p95 of the work is under 16.7 ms', at[95] < (17.2 if capped else 16.7) and live['state'] == 'playing',
              f"p50 {at[50]:.2f}, p95 {at[95]:.2f}, p99 {at[99]:.2f}, max {times[-1]:.1f} ms, {1000 * len(times) / sum(times):.0f} fps, "
              f"main thread {work * 1000 / len(times):.2f} ms a frame, {len(times)} frames, {len(live['enemies'])} alive, {size[0]}x{size[1]} at "
              f"{page.evaluate('devicePixelRatio')}x, canvas {page.evaluate('world.width + `x` + world.height')}, {gpu}")


class RawPage:
    """A tab Playwright does not attach to: its focus emulation keeps every own tab 'visible' forever."""

    def __init__(self, browser, size, touch):
        self.clock, self.root = browser.new_page(), browser.new_browser_cdp_session()
        self.replies, self.problems, self.last = {}, [], 0
        self.root.on('Target.receivedMessageFromTarget', lambda e: self.receive(json.loads(e['message'])))
        self.context = self.root.send('Target.createBrowserContext')['browserContextId']
        self.target = self.open('about:blank')
        self.session = self.root.send('Target.attachToTarget', {'targetId': self.target, 'flatten': False})['sessionId']
        for domain in ('Runtime', 'Log', 'Network', 'Page'):
            self.send(domain + '.enable')
        self.send('Emulation.setDeviceMetricsOverride', width=size[0], height=size[1], deviceScaleFactor=1, mobile=touch)
        self.send('Emulation.setTouchEmulationEnabled', enabled=touch)
        self.send('Page.navigate', url=URL + '?seed=7')
        self.clock.wait_for_timeout(1800)

    def open(self, url):
        return self.root.send('Target.createTarget', {'url': url, 'browserContextId': self.context})['targetId']

    def show(self, target):
        self.root.send('Target.activateTarget', {'targetId': target})

    def receive(self, message):
        self.replies[message.get('id')] = message
        method, params = message.get('method'), message.get('params', {})
        level = params.get('type') if method == 'Runtime.consoleAPICalled' else params.get('entry', {}).get('level')
        if method in ('Runtime.exceptionThrown', 'Network.loadingFailed') or level in ('error', 'warning'):
            entry = params.get('entry', params)
            self.problems.append(f"{entry.get('url', '')} {entry.get('text', entry)}")

    def send(self, method, **params):
        self.last += 1
        message = json.dumps({'id': self.last, 'method': method, 'params': params})
        self.root.send('Target.sendMessageToTarget', {'sessionId': self.session, 'message': message})
        end = time.time() + 5
        while self.last not in self.replies:
            if time.time() > end:
                raise TimeoutError(method)
            self.clock.wait_for_timeout(5)
        return self.replies[self.last].get('result', {})

    def eval(self, code):
        return self.send('Runtime.evaluate', expression=code, returnByValue=True)['result'].get('value')

    def touch(self, kind, *points):
        self.send('Input.dispatchTouchEvent', type=kind, touchPoints=[{'x': x, 'y': y} for x, y in points])

    def key(self, kind, code, number, key):
        self.send('Input.dispatchKeyEvent', type=kind, key=key, code=code, windowsVirtualKeyCode=number)


def hidden_tab(browser, name, size, touch):
    page = RawPage(browser, size, touch)
    look = '({ view: document.visibilityState, now: performance.now(), tick: __game.tick, state: __game.state, x: __game.hero.x })'

    def press(button):
        if touch:
            page.touch('touchStart', page.eval(f"(r => [r.x + r.width / 2, r.y + r.height / 2])(document.querySelector('{button}').getBoundingClientRect())"))
            page.touch('touchEnd')
        else:
            page.key('rawKeyDown', 'Enter', 13, 'Enter')
            page.key('keyUp', 'Enter', 13, 'Enter')
    try:
        press('#play')
        page.clock.wait_for_timeout(700)
        if touch:
            page.touch('touchStart', (100, 600))
            page.touch('touchMove', (141, 600))
        else:
            page.key('rawKeyDown', 'KeyD', 68, 'd')
        page.clock.wait_for_timeout(300)
        before = page.eval(look)
        page.show(page.open('about:blank'))
        page.clock.wait_for_timeout(400)
        first = page.eval(look)
        page.clock.wait_for_timeout(2500)
        second = page.eval(look)
        check(name, 'the tab is really hidden while moving', before['view'] == 'visible' and before['state'] == 'playing' and before['x'] > 1
              and first['view'] == second['view'] == 'hidden', f"{before['view']} -> {second['view']}, x {before['x']:.2f}")
        check(name, 'a hidden tab pauses and freezes the ticks', first['state'] == second['state'] == 'paused'
              and first['tick'] == second['tick'], f"{first['tick']} -> {second['tick']} in {second['now'] - first['now']:.0f} ms")
        page.show(page.target)
        if touch:
            page.touch('touchCancel')
        page.clock.wait_for_timeout(700)
        back = page.eval(look)
        check(name, 'stays paused on return', back['view'] == 'visible' and back['state'] == 'paused' and back['tick'] == second['tick'], back['state'])
        begun = page.eval('performance.now()')
        press('#resume')
        page.clock.wait_for_timeout(700)
        after = page.eval(look)
        gained, room, moved = after['tick'] - back['tick'], (after['now'] - begun) * 0.06, abs(after['x'] - back['x'])
        check(name, 'resumes with no catch-up jump or stuck movement', room * 0.6 < gained <= room + 4 and moved < 0.01,
              f'{gained} ticks in {room / 0.06:.0f} ms, moved {moved:.2f}')
    finally:
        check(name, 'no console, page or request problems', not page.problems, ascii(page.problems) if page.problems else '')
        page.root.send('Target.disposeBrowserContext', {'browserContextId': page.context})
        page.clock.close()


OUT.mkdir(parents=True, exist_ok=True)
BOTH = (('desktop', WIDE, 'keys'), ('phone', TALL, 'touch'))
ALL = (*BOTH, ('pad', WIDE, 'pad'))
CASES = [(f'{label}-run', full_run, (size, device)) for label, size, device in ALL]
CASES += [(f'{label}-pause', pauses, (size, device)) for label, size, device in ALL]
CASES += [(f'{label}-hidden', hidden_tab, (size, device == 'touch')) for label, size, device in BOTH]
CASES += [('keyboard-only', keyboard_only, ())]
CASES += [(f'{label}-{kind}', run, (size, device)) for kind, run in (('calm', calm_run), ('ground', ground), ('motion', motion)) for label, size, device in BOTH]
for label, size, device in BOTH:
    CASES += [(f'{label}-wave5', late_waves, (size, device, 5, lambda g: g['tick'] > 600 and g['alive'] > 18)),
              (f'{label}-rim-runner-no-dash', rim_runner, (size, device)),
              (f'{label}-boss', late_waves, (size, device, 6, lambda g: g['threat'] == 'slam'))]
CASES += [('360x740', small_screen, ((360, 740),)), ('844x390', small_screen, ((844, 390),)), ('victory', victory, ())]
SPEED = [(f'{label}-{scene}', (size, device, query, ratio)) for label, size, device, ratio in (('desktop', WIDE, 'keys', 1), ('phone', TALL, 'touch', 3))
         for scene, query in (('wave5', '?seed=7&wave=5'), ('120', '?seed=7&fixture=120'))]
with sync_playwright() as playwright:
    for flags, cases in ((FLAGS, CASES + [(f'speed-{n}', performance, (*a, True)) for n, a in SPEED]),
                         (FLAGS + UNCAPPED, [(f'uncapped-{n}', performance, (*a, False)) for n, a in SPEED])):
        cases = [c for c in cases if ONLY in c[0]]
        if cases:
            chrome = playwright.chromium.launch(channel='chrome', args=flags)
            for name, run, args in cases:
                try:
                    run(chrome, name, *args)
                except Exception as error:
                    check(name, 'runs to the end', False, ascii(error)[:500])
            chrome.close()
print(f'{failures} failed' if failures else 'all passed')
sys.exit(bool(failures))
