"""Render the game audio to WAV and check the mix."""
import base64
import math
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = 'http://listen.local'
OUT = ROOT / '.local' / 'listen'
LOUD_SCENES = {'storm', 'fight', 'shadow', 'shore'}


def render_all():
    def serve(route):
        path = urlsplit(route.request.url).path
        if path == '/':
            route.fulfill(content_type='text/html', body='<!doctype html><title>Ruin Isle audio</title>')
            return
        file = (ROOT / path.lstrip('/')).resolve()
        if file.is_relative_to(ROOT / 'src') and file.is_file():
            route.fulfill(path=file, content_type='text/javascript')
        elif path.startswith('/sound/'):
            asset = (ROOT / 'public' / path.lstrip('/')).resolve()
            if asset.is_relative_to(ROOT / 'public' / 'sound') and asset.is_file():
                route.fulfill(path=asset)
            else:
                route.fulfill(status=404)
        else:
            route.fulfill(status=404)

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page()
        page.route(f'{ORIGIN}/**', serve)
        page.goto(ORIGIN)
        rows = page.evaluate("async () => (await import('/src/sound/listen.js')).renderAll()")
        browser.close()
        return rows


def main():
    rows = render_all()
    OUT.mkdir(parents=True, exist_ok=True)
    errors = []
    print(f'{"Sound":<18} {"Peak dBFS":>10} {"LUFS":>8} {"Clips":>6} {"Silence s":>10} {"Lead ms":>9}')
    for row in rows:
        name = row['name']
        peak, lufs, clips, silence, lead = (row[key] for key in ('peak', 'lufs', 'clipped', 'silence', 'lead'))
        (OUT / f'{name}.wav').write_bytes(base64.b64decode(row['wav']))
        print(f'{name:<18} {peak:10.2f} {lufs:8.2f} {clips:6d} {silence:10.2f} {lead * 1000:9.2f}')
        if peak > -1 or clips:
            errors.append(f'{name}: peak or clipping limit exceeded')
        if name in LOUD_SCENES | {'meadow'} and silence >= 1:
            errors.append(f'{name}: at least 1 s of silence')
        if name == 'silence':
            if not peak < -60:
                errors.append('silence: peak must be below -60 dBFS')
        elif not peak > -40:
            errors.append(f'{name}: peak must be above -40 dBFS')
        if row['kind'] == 'effect':
            if peak <= -30:
                errors.append(f'{name}: peak at or below -30 dBFS')
            if not name.startswith('thunder') and lead >= .015:
                errors.append(f'{name}: lead at or above 15 ms')
    loudness = [row['lufs'] for row in rows if row['name'] in LOUD_SCENES]
    if len(loudness) != len(LOUD_SCENES) or not all(map(math.isfinite, loudness)):
        errors.append('storm/fight/shadow/shore: missing or non-finite loudness')
    elif max(loudness) - min(loudness) > 3:
        errors.append('storm/fight/shadow/shore: loudness range exceeds 3 LU')
    if errors:
        print('\n'.join(errors))
    return bool(errors)


if __name__ == '__main__':
    raise SystemExit(main())
