"""Check the public build with the bundled Chromium and WebKit."""
import argparse
from contextlib import suppress
import math
from pathlib import Path
import sys
from urllib.parse import urlencode, urlsplit

from playwright.sync_api import Error, sync_playwright

from site_server import site

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from check import Player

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


def load(page, url, **options):
    page.goto(url + '?' + urlencode(dict(quality=0, seed=7, **options)), wait_until='commit')
    state(page, 'ready', 60000)


def start(page):
    page.get_by_role('button', name='Play', exact=True).click()
    state(page, 'playing')


def boot(page, url):
    requests = []
    page.on('request', lambda request: requests.append(Path(urlsplit(request.url).path).name))
    load(page, url)
    assert not {'control.js', 'speed.js'}.intersection(requests), 'normal visit requested a lab file'


def keys(page, url):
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


def pause(page, url):
    load(page, url)
    start(page)
    page.keyboard.press('Escape')
    state(page, 'paused')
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


def chest(page, url):
    load(page, url, step='puzzle')
    start(page)
    player = Player(page)
    assert player.game()['step'] == 'puzzle'
    for name, x, turns in [('A', 8, 1), ('B', 0, 2)]:
        walk(player, x, 14)
        walk(player, x, 12.7, .45)
        for _ in range(turns):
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


def speed(page, url):
    load(page, url, lab='bench')
    wait(page, '() => window.__speed?.state === "ready"')
    button = page.get_by_role('button', name='Measure speed', exact=True)
    button.wait_for(state='visible')
    button.press('Enter')
    wait(page, '() => window.__speed.state === "running"')


def run_case(browser, url, kind, case, out):
    name = f'{kind}-{case.__name__}'
    context = browser.new_context(viewport={'width': 640, 'height': 360}, reduced_motion='reduce')
    context.tracing.start(screenshots=True, snapshots=True, sources=True)
    page = context.new_page()
    lines, errors = [], []

    def console(message):
        lines.append(f'{message.type}: {message.text}')
        if message.type == 'error':
            errors.append(message.text)

    def page_error(error):
        errors.append(str(error))
        lines.append(f'pageerror: {error}')

    page.on('console', console)
    page.on('pageerror', page_error)
    try:
        case(page, url)
        assert not errors, '\n'.join(errors)
        print(f'{name}: OK', flush=True)
    except (AssertionError, Error) as error:
        out.mkdir(parents=True, exist_ok=True)
        with suppress(Error):
            page.screenshot(path=out / f'{name}.png', timeout=5000)
        with suppress(Error):
            context.tracing.stop(path=out / f'{name}.zip')
        (out / f'{name}.log').write_text('\n'.join([str(error), *lines]) + '\n', encoding='utf-8')
        print(f'{name}: {error}', file=sys.stderr, flush=True)
        return 3 if str(error) == NO_GL else 1
    finally:
        context.close()
    return 0


def probe(page, _url):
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
                cases = [boot, keys, pause, speed]
                if kind == 'chromium':
                    cases.append(chest)
                for case in cases:
                    code = max(code, run_case(browser, url, kind, case, args.out))
            finally:
                browser.close()
    return code


if __name__ == '__main__':
    sys.exit(main())
