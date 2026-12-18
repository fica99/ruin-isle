"""Make public/poster.webp: the first picture of the prologue, shown with the first paint while the temple loads.

  uv run --no-project --with playwright --with pillow python tools/poster.py [--root DIR]

--root builds and serves another checkout (dist/ inside it). The file stays under 60 KB, so it does not slow the first paint.
"""
import argparse
import io
import os
import socket
import subprocess
import sys
import time
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parents[1]
LIMIT = 60 * 1024
HIDE = '#hud, #skip, #sound-hint, #loading-screen, .hint, #label { visibility: hidden !important; } canvas { opacity: 1 !important; transition: none !important; }'


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--root', type=Path, default=HERE)
    parser.add_argument('--out', type=Path, default=HERE / 'public' / 'poster.webp')
    args = parser.parse_args()
    root = args.root.resolve()
    subprocess.run(['node', 'build.mjs'], cwd=root, check=True, shell=os.name == 'nt')
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        port = s.getsockname()[1]
    server = subprocess.Popen(['node', str(root / 'serve.mjs')], env={**os.environ, 'PORT': str(port)}, stdout=subprocess.DEVNULL)
    try:
        time.sleep(.5)
        with sync_playwright() as p:
            browser = p.chromium.launch(channel='chrome', headless=True, args=['--use-angle=d3d11'] if os.name == 'nt' else [])
            page = browser.new_page(viewport={'width': 1600, 'height': 1000}, reduced_motion='reduce')
            page.goto(f'http://127.0.0.1:{port}/?level=temple&step=climb&seed=1&quality=3')
            page.wait_for_function("['ready', 'playing', 'prologue'].includes(window.__game?.state)", timeout=90000)
            if page.evaluate('() => __game.state') == 'ready':    # an older checkout still has a Play button
                page.wait_for_timeout(1000)
                page.get_by_role('button', name='Play', exact=True).click()
                page.wait_for_function("window.__game.state === 'playing'")
            page.add_style_tag(content=HIDE)
            page.wait_for_timeout(2500)          # the storm settles, the shaders are warm
            shot = Image.open(io.BytesIO(page.locator('#world').screenshot())).convert('RGB')
            browser.close()
    finally:
        server.terminate()
    # The poster is blurred by its small size on purpose: it only has to hold the colours until the canvas fades in.
    for width in (1280, 1120, 960, 800):
        image = shot.resize((width, round(shot.height * width / shot.width)), Image.LANCZOS)
        for quality in (72, 64, 56, 48, 40):
            data = io.BytesIO()
            image.save(data, 'WEBP', quality=quality, method=6)
            if data.tell() <= LIMIT:
                args.out.write_bytes(data.getvalue())
                print(f'{args.out} {width}px q{quality} {data.tell() // 1024} KB')
                return
    sys.exit('poster: could not get under 60 KB')


if __name__ == '__main__':
    main()
