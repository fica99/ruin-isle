"""Check the public build and the Chromium play lab."""
import argparse
from contextlib import suppress
import json
import math
import os
from pathlib import Path
import subprocess
import sys
from urllib.parse import urlencode, urlsplit

from playwright.sync_api import Error, sync_playwright

from site_server import site
from play import PlayError, alive, ask, session_info

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from check import Player, SECOND_LAUNCH

FLAGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
NO_GL = 'no WebGL2 here: nothing was proven'
PROBE = """() => {
  const gl = document.createElement('canvas').getContext('webgl2');
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return !!gl;
}"""


def wait(page, expression, arg=None, timeout=15000):
    page.wait_for_function(expression, arg=arg, timeout=timeout)


def state(page, value, timeout=15000):
    wait(page, 'value => window.__game?.state === value', value, timeout)


def load(page, url, second=True, timeout=60000, **options):
    if second:
        page.add_init_script(SECOND_LAUNCH)
    page.goto(url + '?' + urlencode(dict(quality=0, seed=7, **options)), wait_until='commit')
    wait(page, '() => ["menu", "playing"].includes(window.__game?.state)', timeout=timeout)


def start(page):
    if page.evaluate('() => __game.state') == 'menu':
        # The menu guard runs on game time, which advances slowly on software GL.
        page.wait_for_timeout(2500)
        page.keyboard.press('Enter')
    state(page, 'playing')


def boot(page, url, _extra_context):
    requests = []
    page.on('request', lambda request: requests.append(Path(urlsplit(request.url).path).name))
    load(page, url)
    assert not {'control.js', 'speed.js'}.intersection(requests), 'normal visit requested a lab file'


def ftue(page, url, _extra_context):
    """A fresh first launch opens the prologue; holding Enter one second skips it to the menu."""
    # The lowest tier keeps a software card quick; ?quality alone still writes the save (it does not change the run).
    page.goto(url + '?quality=0', wait_until='commit')
    state(page, 'prologue', 90000)
    page.keyboard.down('Enter')
    wait(page, '() => __game.state !== "prologue"', timeout=30000)   # the hold runs on game time; a software card is slow
    page.keyboard.up('Enter')
    state(page, 'menu', 90000)
    assert page.evaluate("() => JSON.parse(localStorage.getItem('ruin-isle.save')).ftue") == 'seen'


def keys(page, url, _extra_context):
    load(page, url)
    start(page)
    player = Player(page)
    x, z = (player.game()['hero'][axis] for axis in ('x', 'z'))
    page.keyboard.down('KeyW')
    try:
        wait(page, '([x, z]) => Math.hypot(__game.hero.x - x, __game.hero.z - z) > 1', [x, z])
    finally:
        page.keyboard.up('KeyW')
    player.press('jump')
    wait(page, '() => __game.hero.air > 0')
    wait(page, '() => __game.hero.air === 0')
    player.press('strike')
    wait(page, "() => __game.hero.state === 'strike'")


def sound(page, url, extra_context):
    notices = []

    def watch(tab):
        tab.on('pageerror', lambda error: notices.append(str(error)))
        tab.on('console', lambda msg: notices.append(msg.text)
               if msg.type == 'error' or msg.type == 'warning' and 'audiocontext' in msg.text.lower() else None)

    def waiting(tab):
        tab.add_init_script("""(() => {
          window.audioContextsCreated = 0;
          for (const name of ['AudioContext', 'webkitAudioContext']) {
            const Audio = window[name];
            if (!Audio) continue;
            window[name] = new Proxy(Audio, {
              construct(target, args, newTarget) {
                window.audioContextsCreated++;
                return Reflect.construct(target, args, newTarget);
              }
            });
          }
        })()""")
        load(tab, url)
        assert tab.evaluate("() => audioContextsCreated === 0 && __sound.state === 'waiting'")

    def audible(tab):
        wait(tab, "() => __sound.state === 'running' && __sound.level() > -60", timeout=20000)
    watch(page)
    waiting(page)
    has_audio = page.evaluate("() => !!(window.AudioContext || window.webkitAudioContext)")
    page.keyboard.press('Escape')
    page.keyboard.press('Control+KeyA')
    assert page.evaluate("() => audioContextsCreated === 0 && __sound.state === 'waiting'")
    page.keyboard.press('KeyW')
    if not has_audio:
        assert not notices, '\n'.join(notices)
        print(f'{page.context.browser.browser_type.name}-sound: no Web Audio in this browser, only silence was proven', flush=True)
        return
    assert page.evaluate("() => __sound.state !== 'none'")
    audible(page)
    assert page.evaluate("() => Number.isFinite(__sound.call) && __sound.call >= 0")
    # One game at a time: a software card in CI cannot load the next tab while this one still renders and plays.
    page.goto('about:blank')

    tab = extra_context().new_page()
    watch(tab)
    waiting(tab)
    start(tab)
    audible(tab)
    tab.goto('about:blank')
    if page.context.browser.browser_type.name == 'chromium':
        tab = extra_context(has_touch=True).new_page()
        watch(tab)
        waiting(tab)
        tab.wait_for_timeout(2500)          # the menu's guard runs on game time
        tab.get_by_role('button', name='Continue', exact=True).tap()
        audible(tab)
        tab.goto('about:blank')
    assert not notices, '\n'.join(notices)


def pause(page, url, _extra_context):
    load(page, url)
    start(page)
    page.keyboard.press('Escape')
    state(page, 'paused')
    page.wait_for_timeout(2500)
    page.get_by_role('button', name='Resume', exact=True).click()
    state(page, 'playing')


def walk(player, x, z, radius=.65):
    # Re-aim on simulation ticks so a slow software frame never counts as a step.
    initial = player.game()['tick']
    try:
        while True:
            g = player.game()
            dx, dz = x - g['hero']['x'], z - g['hero']['z']
            if math.hypot(dx, dz) <= radius or g['state'] == 'choosing':
                return
            assert g['tick'] - initial < 400, f'could not walk to {x}, {z}: {g["hero"]}'
            player.go(g, dx, dz)
            wait(player.page, 'n => __game.tick >= n || __game.state === "choosing"', g['tick'] + 4)
    finally:
        player.halt()


def chest(page, url, _extra_context):
    load(page, url, step='puzzle')
    start(page)
    player = Player(page)
    assert player.game()['step'] == 'puzzle'
    for name, x, target in [('A', 8, 7), ('B', 0, 3)]:
        walk(player, x, 14)
        walk(player, x, 12.7, .45)
        # Returning players get a seeded puzzle rather than the first-visit layout.
        turns = (target - player.game()['mirrors'][name]) % 8
        for _ in range(turns):
            # A strike moves the hero. Face the mirror again before the next one.
            game = player.game()
            hero = game['hero']
            player.go(game, x - hero['x'], 11.5 - hero['z'])
            try:
                wait(page, 'n => __game.tick >= n', game['tick'] + 4)
            finally:
                player.halt()
            before = player.game()['mirrors'][name]
            player.press('strike')
            wait(page, '([key, before]) => __game.mirrors[key] !== before', [name, before])
            wait(page, "() => __game.hero.state === 'move'")
    wait(page, '() => __game.gates.front === "open"')
    walk(player, 0, 4.2)
    walk(player, 0, -3.8)
    state(page, 'choosing')
    game = player.game()
    assert game['chests']['small'] == 'open'
    wait(page, '() => __game.canPick')
    page.locator('#choices button').first.click()
    state(page, 'playing')
    assert player.game()['cards'] == [game['offer'][0]]


def speed(page, url, _extra_context):
    # The fixed lowest tier skips measuring the card, which takes minutes on a software one; speed is not judged here.
    page.goto(url + '?lab=bench&short&quality=0', wait_until='commit')
    wait(page, '() => ["ready", "done"].includes(window.__speed?.state)', timeout=60000)
    if page.evaluate('() => __speed.state') == 'ready':
        page.get_by_role('button', name='Measure speed', exact=True).press('Enter')
    wait(page, '() => __speed.state === "done"', timeout=120000)
    result = page.evaluate('() => __speed.result')
    assert result, 'speed test ended without a result'
    report = page.locator('#speed-report')
    assert report.is_visible(), 'speed result is hidden'
    # An invalid result proves only the error screen: the measurement must really run here.
    assert result['valid'], result
    assert result['parts'] and result['verdict'] and math.isfinite(result['fps']), result
    # Exercise the settings handler even though the report covers the game screens.
    page.locator('#settings input[name=music]').evaluate("""input => {
      input.value = '0'; input.dispatchEvent(new Event('input', {bubbles: true}));
    }""")
    assert page.evaluate('() => localStorage.length === 0 && sessionStorage.length === 0'), 'speed page wrote storage'


def lab():
    def run(command, timeout):
        result = subprocess.run(command, cwd=ROOT, capture_output=True, text=True, encoding='utf-8',
                                errors='replace', timeout=timeout)
        assert not result.returncode, result.stdout + result.stderr
        return result.stdout

    def play(*args, timeout=90):
        reply = json.loads(run([sys.executable, 'tools/play.py', *args, '--json'], timeout))
        assert not reply.get('new_errors'), reply
        return reply

    session = session_info()
    if session is not None and not os.environ.get('CI'):
        pid = session.get('pid')
        if isinstance(pid, int) and pid > 0 and alive(pid):
            # A reused pid cannot answer with the saved session token. A busy session may answer late:
            # a timeout counts as live, only a refused or wrong answer as stale.
            try:
                reply = ask(session, 'ping', {}, timeout=10)
            except TimeoutError:
                return 'SKIPPED: a play.py session is running in this checkout (busy)'
            except (OSError, PlayError, ValueError, KeyError, TypeError, AttributeError):
                reply = {}
            # An already running lab from before ping also authenticates before replying.
            if reply.get('message') == 'Alive.' or reply.get('error') == 'Unknown command.':
                return 'SKIPPED: a play.py session is running in this checkout'
    run(['node', 'build.mjs', '--lab'], 90)
    started = False
    try:
        # Use the same fixed picture tier as the public smoke checks on software GL.
        run([sys.executable, 'tools/play.py', 'start', '--no-build', '--url-extra', 'quality=0', '--json'], 120)
        started = True
        look = play('look')
        assert look['look'].startswith('meadow / grass') and Path(look['picture']).stat().st_size > 0, look
        before = play('state', 'hero.y')['state']
        moved = play('do', 'forward 0.5, jump, strike', timeout=120)
        assert moved['message'] == 'Advanced 42 frames (0.70 s).' and 'Jumped' in moved['happened'], moved
        after = play('state', 'hero.y')['state']
        assert math.isfinite(after) and after > before, (before, after)
        assert play('errors')['errors'] == []
    finally:
        if started:
            # Stop quietly: a failed stop must not hide the first error.
            with suppress(subprocess.SubprocessError):
                subprocess.run([sys.executable, 'tools/play.py', 'stop'], cwd=ROOT, capture_output=True, timeout=60)


def run_lab(out):
    try:
        print(f'chromium-lab: {lab() or "OK"}', flush=True)
        return 0
    except Exception as error:  # noqa: BLE001 - any failure of the case is reported, with its log
        out.mkdir(parents=True, exist_ok=True)
        # The background process's own log says what the browser did.
        serve = ROOT / '.local' / 'play' / 'serve.log'
        tail = ''
        with suppress(OSError):
            tail = serve.read_text(encoding='utf-8', errors='replace')[-4000:]
        (out / 'chromium-lab.log').write_text(f'{error}\n--- serve.log\n{tail}\n', encoding='utf-8')
        print(f'chromium-lab: {error}', file=sys.stderr, flush=True)
        return 1


def run_case(browser, url, kind, case, out):
    name = f'{kind}-{case.__name__}'
    contexts, lines, errors = [], [], []

    def console(message):
        lines.append(f'{message.type}: {message.text}')
        if message.type == 'error':
            errors.append(message.text)

    def page_error(error):
        errors.append(str(error))
        lines.append(f'pageerror: {error}')

    def watch(page):
        page.on('console', console)
        page.on('pageerror', page_error)

    def extra_context(**options):
        # Keep every context open until the case has passed or its artifacts are saved.
        defaults = dict(viewport={'width': 640, 'height': 360}, reduced_motion='reduce')
        context = browser.new_context(**(defaults | options))
        contexts.append(context)
        context.tracing.start(screenshots=True, snapshots=True, sources=True)
        context.on('page', watch)
        return context

    try:
        case(extra_context().new_page(), url, extra_context)
        assert not errors, '\n'.join(errors)
        print(f'{name}: OK', flush=True)
    except Exception as error:  # noqa: BLE001 - any failure keeps the evidence of every context
        out.mkdir(parents=True, exist_ok=True)
        for i, context in enumerate(contexts):
            label = name if i == 0 else f'{name}-context-{i + 1}'
            for j, page in enumerate(context.pages):
                with suppress(Error):
                    picture = label if j == 0 else f'{label}-page-{j + 1}'
                    page.screenshot(path=out / f'{picture}.png', timeout=5000)
            with suppress(Error):
                context.tracing.stop(path=out / f'{label}.zip')
        (out / f'{name}.log').write_text('\n'.join([str(error), *lines]) + '\n', encoding='utf-8')
        print(f'{name}: {error}', file=sys.stderr, flush=True)
        return 3 if str(error) == NO_GL else 1
    finally:
        for context in reversed(contexts):
            context.close()
    return 0


def probe(page, _url, _extra_context):
    assert page.evaluate(PROBE), NO_GL


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--browser', choices=('chromium', 'webkit'))
    parser.add_argument('--out', type=Path, default=ROOT / '.local' / 'smoke')
    args = parser.parse_args()
    if not (ROOT / 'dist' / 'index.html').is_file():
        parser.error('dist/index.html is missing. Run npm run build first.')
    code = 0
    with site(ROOT / 'dist') as url, sync_playwright() as p:
        for kind in (args.browser,) if args.browser else ('chromium', 'webkit'):
            try:
                browser = getattr(p, kind).launch(headless=True, args=FLAGS if kind == 'chromium' else None)
            except Error as error:
                args.out.mkdir(parents=True, exist_ok=True)
                (args.out / f'{kind}-launch.log').write_text(str(error), encoding='utf-8')
                print(f'{kind}: {error}', file=sys.stderr)
                code = max(code, 1)
                continue
            try:
                first = run_case(browser, url, kind, probe, args.out)
                code = max(code, first)
                if first:
                    continue
                cases = [boot, ftue, keys, sound, pause, speed]
                if kind == 'chromium':
                    cases.append(chest)
                for case in cases:
                    code = max(code, run_case(browser, url, kind, case, args.out))
            finally:
                browser.close()
            if kind == 'chromium':
                code = max(code, run_lab(args.out))
    return code


if __name__ == '__main__':
    sys.exit(main())
