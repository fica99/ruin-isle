"""Measures the built game in headless Chrome and Playwright WebKit.

npm run build, then:
uv run --no-project --with playwright python tools/bench.py [chrome] [webkit]
    [--size NAME] [--seconds N] [--route] [--slow 4] [--json FILE] [--shots DIR] [--query a=b]

Defaults: both browsers, desktop, 15 seconds of W. --route plays to the result.
Sizes: desktop 1440x900@2, phone 430x932@3, wide 932x430@3, big 3840x2160@1.
"""
import argparse
from contextlib import contextmanager
import json
import math
import os
from pathlib import Path
import re
import shlex
import socket
import subprocess
import sys
import time
from urllib.parse import urlencode

HERE = Path(__file__).resolve().parents[1]
NO_WINDOW = subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0
WEBKIT_NOTE = 'Playwright WebKit is not Safari, and no iPhone was measured.'
PYTHON = re.compile(r'pythonw?(?:\d+(?:\.\d+)*)?', re.I)

SIZES = {
    'desktop': (1440, 900, 2, False),
    'phone': (430, 932, 3, True),
    'wide': (932, 430, 3, True),
    'big': (3840, 2160, 1, False),
}

INIT = """(() => {
  const raf = window.requestAnimationFrame.bind(window);
  const wrappers = new WeakMap(), data = new Float64Array(2 * 250000);
  let size = 0, overflow = false, start = Infinity, end = Infinity, timer;
  const samples = [];
  function snapshot() {
    const g = window.__game;
    const h = g?.hero;
    return { state: g?.state, step: g?.step, level: g?.level,
      hero: h && { x: h.x, y: h.y, z: h.z }, frame: g?.frame };
  }
  function sample() {
    const at = performance.now();
    if (at > end) return;
    const f = snapshot().frame;
    samples.push({ seconds: (at - start) / 1000, scale: f?.scale });
  }
  window.requestAnimationFrame = function (callback) {
    if (typeof callback !== 'function') return raf(callback);
    let wrapped = wrappers.get(callback);
    if (!wrapped) {
      wrapped = function (stamp) {
        if (stamp < start || stamp > end) return callback.call(this, stamp);
        const cpu = performance.now();
        try {
          return callback.call(this, stamp);
        } finally {
          if (size < data.length) {
            data[size++] = stamp;
            data[size++] = performance.now() - cpu;
          } else overflow = true;
        }
      };
      wrappers.set(callback, wrapped);
    }
    return raf(wrapped);
  };
  window.__bench = {
    ready: 0,
    arm(seconds) {
      window.addEventListener('keydown', () => {
        start = performance.now();
        end = seconds === null ? Infinity : start + seconds * 1000;
        timer = setInterval(sample, 1000);
      }, { capture: true, once: true });
    },
    finish() {
      end = Math.min(end, performance.now());
      clearInterval(timer);
      const entries = [...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')];
      const bytes = until => entries.reduce((sum, e) => sum + (e.responseEnd <= until ? e.transferSize || 0 : 0), 0);
      return { start, seconds: (end - start) / 1000, data: Array.from(data.subarray(0, size)),
        overflow, samples, load_ms: Math.round(this.ready), bytes: bytes(end), ready_bytes: bytes(this.ready), ...snapshot() };
    }
  };
})()"""

RENDERER = """() => {
  const gl = document.getElementById('world')?.getContext('webgl2');
  if (!gl) return 'unavailable';
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  return (debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || 'unavailable';
}"""


def windows_processes():
    import ctypes as c
    from ctypes import wintypes as w

    class Entry(c.Structure):
        _fields_ = [('size', w.DWORD), ('usage', w.DWORD), ('pid', w.DWORD), ('heap', c.c_size_t),
                    ('module', w.DWORD), ('threads', w.DWORD), ('parent', w.DWORD),
                    ('priority', w.LONG), ('flags', w.DWORD), ('name', w.WCHAR * 260)]

    class CommandLine(c.Structure):
        _fields_ = [('length', w.USHORT), ('capacity', w.USHORT), ('text', c.c_void_p)]

    api = c.WinDLL('kernel32', use_last_error=True)
    api.CreateToolhelp32Snapshot.argtypes = (w.DWORD, w.DWORD)
    api.CreateToolhelp32Snapshot.restype = w.HANDLE
    for seek in (api.Process32FirstW, api.Process32NextW):
        seek.argtypes = (w.HANDLE, c.POINTER(Entry))
        seek.restype = w.BOOL
    api.CloseHandle.argtypes = (w.HANDLE,)
    api.OpenProcess.argtypes = (w.DWORD, w.BOOL, w.DWORD)
    api.OpenProcess.restype = w.HANDLE
    query = c.WinDLL('ntdll').NtQueryInformationProcess
    query.argtypes = (w.HANDLE, w.ULONG, c.c_void_p, w.ULONG, c.POINTER(w.ULONG))
    query.restype = w.LONG

    def command_line(pid):
        process = api.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
        if not process:
            return ''
        try:
            size = w.ULONG()
            query(process, 60, None, 0, c.byref(size))  # ProcessCommandLineInformation
            if not size.value:
                return ''
            data = c.create_string_buffer(size.value)
            if query(process, 60, data, size, None) != 0:
                return ''
            line = CommandLine.from_buffer(data)
            return c.wstring_at(line.text, line.length // 2) if line.length else ''
        finally:
            api.CloseHandle(process)

    snapshot = api.CreateToolhelp32Snapshot(2, 0)  # TH32CS_SNAPPROCESS
    if snapshot == c.c_void_p(-1).value:
        raise c.WinError(c.get_last_error())
    processes = {}
    try:
        entry = Entry(size=c.sizeof(Entry))
        available = api.Process32FirstW(snapshot, c.byref(entry))
        while available:
            name = entry.name.lower().removesuffix('.exe')
            args = command_line(entry.pid) if name == 'py' or PYTHON.fullmatch(name) else ''
            processes[entry.pid] = entry.parent, name, args
            available = api.Process32NextW(snapshot, c.byref(entry))
    finally:
        api.CloseHandle(snapshot)
    return processes


def unix_processes():
    command = ['ps', '-axww', '-o', 'pid=', '-o', 'ppid=', '-o', 'ucomm=', '-o', 'args=']
    output = subprocess.check_output(command, text=True, errors='replace')
    processes = {}
    for line in output.splitlines():
        fields = line.split(maxsplit=3)
        if len(fields) >= 3 and fields[0].isdigit() and fields[1].isdigit():
            pid, parent, name = fields[:3]
            processes[int(pid)] = int(parent), name, fields[3] if len(fields) == 4 else ''
    return processes


def is_check(command):
    if 'bench.py' not in command.lower() and 'check.py' not in command.lower():
        return False
    try:
        args = iter(shlex.split(command, posix=os.name != 'nt')[1:])
        for arg in args:
            if arg in ('-c', '-m', '-'):
                return False
            if arg == '--':
                arg = next(args, '')
            elif arg in ('-W', '-X'):
                next(args, None)
                continue
            elif arg.startswith('-'):
                continue
            return Path(arg.strip('"')).name.lower() in ('bench.py', 'check.py')
    except ValueError:
        return False
    return False


def active_checks():
    processes = windows_processes() if os.name == 'nt' else unix_processes()

    # A Python launcher or venv redirector can carry the same command line as its child.
    own = set()
    pid = os.getpid()
    while pid in processes and pid not in own:
        own.add(pid)
        pid = processes[pid][0]
    return [pid for pid, (_, name, args) in processes.items()
            if pid not in own and (name == 'py' or PYTHON.fullmatch(name)) and is_check(args)]


def wait_for_checks():
    end = time.monotonic() + 600
    waiting = False
    while active_checks():
        left = end - time.monotonic()
        if left <= 0:
            raise RuntimeError('Another bench.py or check.py is still running after 10 minutes.')
        if not waiting:
            print('Waiting for the running bench.py or check.py (up to 10 minutes).', flush=True)
            waiting = True
        time.sleep(min(2, left))


@contextmanager
def server():
    with socket.socket() as free:
        free.bind(('127.0.0.1', 0))
        port = free.getsockname()[1]
    env = {**os.environ, 'PORT': str(port), 'HOST': '127.0.0.1'}
    child = subprocess.Popen(['node', str(HERE / 'serve.mjs')], env=env, cwd=HERE,
                             stdout=subprocess.DEVNULL, creationflags=NO_WINDOW)
    try:
        until = time.monotonic() + 10
        while child.poll() is None and time.monotonic() < until:
            try:
                with socket.create_connection(('127.0.0.1', port), timeout=.25):
                    break
            except OSError:
                time.sleep(.05)
        else:
            raise RuntimeError('serve.mjs did not start.')
        yield f'http://127.0.0.1:{port}/'
    finally:
        child.terminate()
        try:
            child.wait(timeout=5)
        except subprocess.TimeoutExpired:
            child.kill()
            child.wait()


def percentiles(values, *points):
    values = sorted(values)
    return [round(values[math.ceil(len(values) * p) - 1], 2) if values else None for p in points]


def timings(run):
    start, data = run.pop('start'), run.pop('data')
    stamps, cpu = [], []
    for stamp, cost in zip(data[::2], data[1::2]):
        # Several callbacks can run on one browser frame and share its stamp.
        if stamps and stamp == stamps[-1]:
            cpu[-1] += cost
        else:
            stamps.append(stamp)
            cpu.append(cost)
    steps = [b - a for a, b in zip(stamps, stamps[1:])]
    p50, p95, p99 = percentiles(steps, .5, .95, .99)
    cpu50, cpu95 = percentiles(cpu, .5, .95)
    return dict(hz=round(1000 * len(steps) / (stamps[-1] - stamps[0]), 2) if steps else None,
                p50=p50, p95=p95, p99=p99, longest_ms=round(max(steps), 2) if steps else None,
                over_50_ms=sum(b - a > 50 and a >= start + 1000 for a, b in zip(stamps, stamps[1:])),
                cpu_p50=cpu50, cpu_p95=cpu95)


def play_route(page, player):
    class BenchPlayer(player):
        next_read = 0

        def game(self):
            left = self.next_read - time.monotonic()
            if left > 0:
                self.page.wait_for_timeout(left * 1000)
            self.next_read = time.monotonic() + .06
            return super().game()

        def note(self, _game):
            # The benchmark samples the frame counters separately, once a second.
            pass

    bot = BenchPlayer(page, 'keys')
    try:
        return bot.play()
    finally:
        bot.halt()


def run_browser(playwright, kind, url, args, flags, player, result):
    width, height, dpr, mobile = SIZES[args.size]
    result['cpu_throttle'] = args.slow if kind == 'chrome' else 1
    browser = (playwright.chromium.launch(channel='chrome', headless=True, args=flags)
               if kind == 'chrome' else playwright.webkit.launch(headless=True))
    try:
        context = browser.new_context(viewport={'width': width, 'height': height},
                                      device_scale_factor=dpr, has_touch=mobile, is_mobile=mobile)
        page = context.new_page()
        if result['cpu_throttle'] != 1:
            cdp = context.new_cdp_session(page)
            cdp.send('Emulation.setCPUThrottlingRate', {'rate': result['cpu_throttle']})
        page.add_init_script(INIT)
        page.goto(url, wait_until='commit')
        page.wait_for_function("""() => {
          if (window.__game?.state !== 'ready') return false;
          window.__bench.ready = performance.now();
          return true;
        }""", polling=25, timeout=90000)
        result['renderer'] = page.evaluate(RENDERER)
        # The ready screen ignores menu input for its first 350 ms.
        page.wait_for_timeout(400)
        page.evaluate('seconds => window.__bench.arm(seconds)', None if args.route else args.seconds)
        page.keyboard.press('Enter')
        page.wait_for_function("['playing', 'prologue'].includes(window.__game?.state)", polling=25, timeout=5000)
        if args.route:
            try:
                result['route'] = play_route(page, player)
            except AssertionError as error:
                result['error'] = str(error)
        else:
            page.keyboard.down('KeyW')
            try:
                page.wait_for_timeout(args.seconds * 1000)
            finally:
                page.keyboard.up('KeyW')
        facts = page.evaluate('window.__bench.finish()')
        result.update(timings(facts), **facts)
        if args.shots:
            page.screenshot(path=str(args.shots / f'{kind}-{args.size}.png'))
    finally:
        browser.close()


def print_table(results, browsers):
    print('browser | size | CPU throttle | renderer | rAF Hz | p50/p95/p99/max ms | >50 ms | CPU p50/p95 ms | load ms | bytes ready/total | scale by second | frame')
    for r in results:
        def show(*keys):
            return '/'.join(str(r[k]) if r.get(k) is not None else '-' for k in keys)

        samples = ' '.join(f"{s['seconds']:.1f}s={s['scale']}" for s in r.get('samples', []) if s.get('scale') is not None) or '-'
        frame = json.dumps(r['frame'], separators=(',', ':')) if r.get('frame') is not None else '-'
        if r.get('overflow'):
            frame += ' (rAF buffer full)'
        if r.get('error'):
            frame += ' ERROR ' + ' '.join(r['error'].splitlines())
        print(' | '.join((r['browser'], r['size'], show('cpu_throttle'), show('renderer'),
                          show('hz'), show('p50', 'p95', 'p99', 'longest_ms'), show('over_50_ms'),
                          show('cpu_p50', 'cpu_p95'), show('load_ms'), show('ready_bytes', 'bytes'), samples, frame)))
    if 'webkit' in browsers:
        print(WEBKIT_NOTE)


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('browsers', nargs='*', metavar='{chrome,webkit}')
    parser.add_argument('--size', choices=SIZES, default='desktop')
    parser.add_argument('--seconds', type=float, default=15)
    parser.add_argument('--route', action='store_true')
    parser.add_argument('--slow', type=float, default=1)
    parser.add_argument('--json', type=Path)
    parser.add_argument('--shots', type=Path)
    parser.add_argument('--query', action='append', default=[])
    args = parser.parse_args()
    browsers = list(dict.fromkeys(args.browsers or ['chrome', 'webkit']))
    if any(kind not in ('chrome', 'webkit') for kind in browsers):
        parser.error('browsers must be chrome or webkit')
    if not math.isfinite(args.seconds) or args.seconds <= 0:
        parser.error('--seconds must be positive and finite')
    if not math.isfinite(args.slow) or args.slow < 1:
        parser.error('--slow must be finite and at least 1')
    query = {'seed': '7'}
    for item in args.query:
        key, sep, value = item.partition('=')
        if not key or not sep:
            parser.error('--query takes name=value')
        query[key] = value
    if not (HERE / 'dist' / 'index.html').is_file():
        parser.error('dist/index.html is missing. Run npm run build first.')

    from playwright.sync_api import Error, sync_playwright

    sys.path.insert(0, str(HERE))
    sys.dont_write_bytecode = True
    from check import FLAGS, Player

    results = []
    try:
        wait_for_checks()
        if args.shots:
            args.shots.mkdir(parents=True, exist_ok=True)
        if args.route:
            print('Route uses check.py Player in keys mode, at most one state read per 60 ms.', flush=True)
        with server() as url, sync_playwright() as playwright:
            for kind in browsers:
                result = {'browser': kind, 'size': args.size, 'renderer': 'unavailable'}
                if kind == 'webkit':
                    result['note'] = WEBKIT_NOTE
                try:
                    run_browser(playwright, kind, f'{url}?{urlencode(query)}', args, FLAGS, Player, result)
                except (Error, OSError) as error:
                    result['error'] = str(error)
                results.append(result)
    except (Error, OSError, RuntimeError, subprocess.CalledProcessError) as error:
        print(error, file=sys.stderr)
        return 1
    if args.json:
        args.json.write_text(json.dumps(results, indent=2) + '\n', encoding='utf-8')
    print_table(results, browsers)
    return int(any(r.get('error') for r in results))


if __name__ == '__main__':
    sys.exit(main())
