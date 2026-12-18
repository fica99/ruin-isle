"""Measure the built game in the same speed page a player opens."""
import argparse
from contextlib import contextmanager
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import secrets
import shlex
import subprocess
import sys
import tarfile
import tempfile
import time

from site_server import site

HERE = Path(__file__).resolve().parents[1]
DEVICES = HERE / 'tools' / 'devices.json'
BASELINE = HERE / 'tools' / 'bench-baseline.json'
PIN = '1.66.0'
CHECK_WAIT = 600
ROUTE_SECONDS = 420  # speed.js route v3 is a whole first launch: about 200 s on a steady card, more on a slow one.
DEVICE_TIMEOUT = ROUTE_SECONDS + 180  # Load and card measurement before the route; slow on WebKit and slowed CPUs.
NOTES = ('emulated size, not a phone', 'Playwright WebKit is not Safari', 'no iPhone was measured')
PYTHON = re.compile(r'pythonw?(?:\d+(?:\.\d+)*)?', re.I)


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


def check_script(command):
    if not any(name in command.lower() for name in ('bench.py', 'check.py', 'smoke.py')):
        return None
    try:
        args = iter(shlex.split(command, posix=os.name != 'nt')[1:])
        for arg in args:
            if arg in ('-c', '-m', '-'):
                return None
            if arg == '--':
                arg = next(args, '')
            elif arg in ('-W', '-X'):
                next(args, None)
                continue
            elif arg.startswith('-'):
                continue
            name = Path(arg.strip('"')).name.lower()
            return name if name in ('bench.py', 'check.py', 'smoke.py') else None
    except ValueError:
        return None
    return None


def active_checks():
    processes = windows_processes() if os.name == 'nt' else unix_processes()

    # A Python launcher or venv redirector can carry the same command line as its child.
    own = set()
    pid = os.getpid()
    while pid in processes and pid not in own:
        own.add(pid)
        pid = processes[pid][0]
    # Any browser check on this machine counts, also of another checkout or project: they share the card.
    return {pid: f'{name} {script}' for pid, (_, name, args) in processes.items()
            if pid not in own and (name == 'py' or PYTHON.fullmatch(name)) and (script := check_script(args))}


@contextmanager
def bench_slot():
    if sys.platform != 'darwin':
        yield
        return
    # All Mac checkouts of this account share the card and the lock.
    import fcntl
    with (Path.home() / '.ruin-isle-bench.lock').open('a+b') as file:
        try:
            fcntl.flock(file, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as error:
            raise RuntimeError('Another benchmark already owns this Mac.') from error
        yield


def wait_for_checks():
    end = time.monotonic() + CHECK_WAIT
    waiting = False
    while others := active_checks():
        left = end - time.monotonic()
        busy = '\n'.join(f'  pid {pid}: {program}' for pid, program in others.items())
        if left <= 0:
            raise RuntimeError(f'Other browser checks still run after 10 minutes:\n{busy}')
        if not waiting:
            # Say which ones, so a wait for a job of another project is not taken for a hang.
            print(f'Waiting up to 10 minutes for other browser checks on this machine:\n{busy}', file=sys.stderr, flush=True)
            waiting = True
        time.sleep(min(2, left))


def run_browser(playwright, url, device, flags, result):
    kind = device['browser']
    browser = (playwright.chromium.launch(channel='chrome', headless=True, args=flags)
               if kind == 'chrome' else playwright.webkit.launch(headless=True))
    try:
        result['browser_version'] = browser.version
        width, height = device['width'], device['height']
        context = browser.new_context(viewport=dict(width=width, height=height), screen=dict(width=width, height=height),
                                      device_scale_factor=device['ratio'], has_touch=device['touch'], is_mobile=device['touch'])
        page = context.new_page()
        if kind == 'chrome' and device['slow'] != 1:
            cdp = context.new_cdp_session(page)
            cdp.send('Emulation.setCPUThrottlingRate', {'rate': device['slow']})
        label = 'Chrome' if kind == 'chrome' else 'Playwright WebKit'
        info = dict(emulated=True, webkit=kind == 'webkit', browser=f'{label} {browser.version}')
        page.add_init_script(f'window.__speedDevice = {json.dumps(info)};')
        page.goto(url + '?lab=bench', wait_until='commit')
        page.wait_for_function("window.__speed?.state === 'ready'", timeout=60000)
        page.get_by_role('button', name='Measure speed', exact=True).click()
        page.wait_for_function("window.__speed?.state === 'done'", polling=500, timeout=DEVICE_TIMEOUT * 1000)
        result.update(page.evaluate('window.__speed.result'))
        result['browser'] = kind
    finally:
        browser.close()


def device_report(device):
    return dict(device=device['name'], browser=device['browser'], browser_version=None, card='hidden',
                width=device['width'], height=device['height'], ratio=device['ratio'], cpu_throttle=device['slow'],
                notes=NOTES)


def local_runs(devices):
    from playwright.sync_api import Error, sync_playwright

    sys.path.insert(0, str(HERE))
    from check import FLAGS

    results = []
    with bench_slot(), site(HERE / 'dist') as url, sync_playwright() as playwright:
        wait_for_checks()
        for device in devices:
            result = device_report(device)
            try:
                run_browser(playwright, url, device, FLAGS, result)
            except (Error, OSError) as error:
                result.update(valid=False, error=str(error))
            results.append(result)
    return results


def mac_runs(devices):
    host = os.environ.get('RUIN_MAC_HOST')
    if not host:
        return [dict(device_report(d), valid=False, error='Set RUIN_MAC_HOST to run Mac devices.') for d in devices]
    directory = os.environ.get('RUIN_MAC_DIR') or '~/src/ruin-isle-bench/lab'
    if directory.startswith('~/'):
        directory = '"$HOME"/' + shlex.quote(directory[2:])
    else:
        directory = shlex.quote(directory)
    run_dir = f'{directory}/run-{int(time.time())}-{secrets.token_hex(8)}'
    names = ','.join(d['name'] for d in devices)
    remote = (f'cd {run_dir} && tar -xzf - && '
              f'RUIN_BENCH_REMOTE=1 uv run --no-project --with playwright=={PIN} '
              f'python tools/bench.py --device {shlex.quote(names)} --json -')
    with tempfile.TemporaryFile() as stream:
        with tarfile.open(fileobj=stream, mode='w:gz') as archive:
            for item in ('dist', 'check.py', 'tools'):
                archive.add(HERE / item, arcname=item, filter=archive_file)
        stream.seek(0)
        subprocess.run(['ssh', '--', host, f'mkdir -p -- {directory} && mkdir -- {run_dir}'],
                       stdin=subprocess.DEVNULL, check=True, timeout=15)
        try:
            timeout = CHECK_WAIT + len(devices) * (DEVICE_TIMEOUT + 60) + 60
            response = subprocess.run(['ssh', '--', host, remote], stdin=stream, stdout=subprocess.PIPE, timeout=timeout)
        finally:
            # A failed extraction or timed-out SSH must not leave this run's files behind.
            try:
                subprocess.run(['ssh', '--', host, f'rm -rf -- {run_dir}'], stdin=subprocess.DEVNULL,
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True, timeout=15)
            except (OSError, subprocess.SubprocessError) as error:
                print(f'Warning: could not clean up Mac benchmark folder {run_dir}: {error}', file=sys.stderr)
    if response.returncode not in (0, 1) or not response.stdout:
        raise RuntimeError(f'Mac benchmark returned exit code {response.returncode} without a usable report.')
    results = json.loads(response.stdout)
    if [r['device'] for r in results] != [d['name'] for d in devices]:
        raise RuntimeError('Mac benchmark returned different device names.')
    return results


def archive_file(info):
    # Caches and local baselines are not inputs to the Mac run.
    if '__pycache__' in Path(info.name).parts or Path(info.name).name == BASELINE.name:
        return None
    return info


def compare(result, previous):
    if not result.get('valid'):
        return False, ''
    match = (previous and result['card'] != 'hidden' and result['card'] == previous['card']
             and result['browser'] == previous['browser'])
    if not match:
        return False, 'no baseline for this card'
    if previous['routeVersion'] != result['routeVersion']:
        return False, 'route version changed'
    p95 = result['p95'] - previous['p95']
    share = result['missedShare'] - previous['missedShare']
    longest = result['longest'] - previous['longest']
    bad = ((result['p95'] > previous['p95'] + 2 and result['p95'] > previous['p95'] * 1.2)
           or result['missedShare'] > previous['missedShare'] + .02
           or (result['longest'] > 100 >= previous['longest']))
    delta = f'p95 {p95:+.2f} ms, misses {share * 100:+.2f} pp, pause {longest:+.2f} ms'
    return bad, ('REGRESSION: ' if bad else '') + delta


def keep(results, previous):
    head = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=HERE, text=True).strip()
    fields = ('browser', 'browser_version', 'card', 'routeVersion', 'fps', 'p50', 'p95', 'p99', 'missedShare',
              'longest', 'screenHz', 'coldMs', 'picture', 'slow')
    date = datetime.now(timezone.utc).date().isoformat()
    for result in results:
        previous[result['device']] = dict(date=date, head=head, **{name: result[name] for name in fields})
    temporary = BASELINE.with_suffix('.tmp')
    temporary.write_text(json.dumps(previous, indent=2) + '\n', encoding='utf-8')
    temporary.replace(BASELINE)


def print_table(results, stream):
    print('Device | Browser version | Size @ DPR | CPU | Graphics card | Hz | Pictures/s | Missed | p95 | Pause | Ready | Result / baseline', file=stream)
    for r in results:
        measured = r.get('valid')
        numbers = (f"{r['screenHz']} | {r['fps']} | {r['missedShare']:.2%} | {r['p95']} ms | "
                   f"{r['longest']} ms | {r['coldMs']} ms" if measured else '- | - | - | - | - | -')
        result = r['verdict'] + ' / ' + r['baseline'] if measured else ' '.join(r['error'].splitlines())
        print(f"{r['device']} | {r['browser']} {r['browser_version'] or 'unknown'} | "
              f"{r['width']}x{r['height']} @{r['ratio']} | {r['cpu_throttle']}x | {r['card']} | {numbers} | {result}", file=stream)
    print('; '.join(NOTES) + '.', file=stream)


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--device', help='Comma-separated device names from tools/devices.json')
    parser.add_argument('--json', type=Path, metavar='FILE', help='Write JSON to FILE, or use - for stdout')
    parser.add_argument('--keep', action='store_true', help='Save the measured devices as a local baseline')
    args = parser.parse_args()
    remote = os.environ.get('RUIN_BENCH_REMOTE') == '1'
    devices = json.loads(DEVICES.read_text(encoding='utf-8'))
    by_name = {d['name']: d for d in devices}
    names = list(dict.fromkeys(args.device.split(','))) if args.device else [d['name'] for d in devices if d['where'] == 'here']
    if any(name not in by_name for name in names):
        parser.error('Choose from ' + ', '.join(by_name))
    if not (HERE / 'dist' / 'index.html').is_file():
        parser.error('dist/index.html is missing. Run npm run build first.')
    here = [by_name[name] for name in names if remote or by_name[name]['where'] == 'here']
    mac = [by_name[name] for name in names if not remote and by_name[name]['where'] == 'mac']
    rows = {}
    for run, group in ((local_runs, here), (mac_runs, mac)):
        if not group:
            continue
        try:
            rows.update((row['device'], row) for row in run(group))
        except (OSError, RuntimeError, ValueError, subprocess.SubprocessError) as error:
            rows.update((d['name'], dict(device_report(d), valid=False, error=str(error))) for d in group)
    results = [rows[name] for name in names]
    failed = any(not result.get('valid') for result in results)
    try:
        if not remote:
            previous = json.loads(BASELINE.read_text(encoding='utf-8')) if BASELINE.exists() else {}
            for result in results:
                bad, result['baseline'] = compare(result, previous.get(result['device']))
                failed |= bad
            if args.keep and all(result.get('valid') for result in results):
                keep(results, previous)
                print(f'Saved {BASELINE}', file=sys.stderr)
        stdout_json = args.json == Path('-')
        if not remote:
            print_table(results, sys.stderr if stdout_json else sys.stdout)
        if args.json is not None:
            data = json.dumps(results, indent=2, ensure_ascii=True, allow_nan=False) + '\n'
            if stdout_json:
                print(data, end='')
            else:
                args.json.write_text(data, encoding='utf-8')
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        print(error, file=sys.stderr)
        return 1
    return int(failed)


if __name__ == '__main__':
    sys.exit(main())

