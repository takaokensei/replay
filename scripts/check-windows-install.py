"""Test Windows upgrades on GitHub-hosted disposable runners with synthetic state."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time

from playwright.sync_api import sync_playwright

if sys.platform != 'win32' or os.getenv('GITHUB_ACTIONS') != 'true':
    raise SystemExit('Run only on disposable Windows CI.')

base = Path(os.environ['LOCALAPPDATA']) / 'Programs' / 'REPLAY'
exe = base / 'REPLAY.exe'


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def install(package):
    print('Installing', package.name, digest(package), flush=True)
    subprocess.run([str(package.resolve()), '/S'], check=True, timeout=90)
    shortcut = subprocess.check_output(['powershell', '-NoProfile', '-Command',
        r"""(New-Object -ComObject WScript.Shell).CreateShortcut("$env:APPDATA\Microsoft\Windows\Start Menu\Programs\REPLAY.lnk").TargetPath"""], text=True).strip()
    assert Path(shortcut).samefile(exe), shortcut
    print('Shortcut OK. Installed SHA-256', digest(exe), flush=True)


def inspect(pw, port, revision=None):
    env = dict(os.environ, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=f'--remote-debugging-port={port}')
    app = subprocess.Popen([str(exe)], env=env, cwd=base)
    try:
        for _ in range(40):
            if app.poll() is not None:
                raise RuntimeError('Early app exit')
            try:
                browser = pw.chromium.connect_over_cdp(f'http://127.0.0.1:{port}', timeout=2000)
                break
            except Exception as err:
                if _ in (5, 30):
                    print(str(err)[:380], flush=True)
                    subprocess.run(['powershell','-NoProfile','-Command',
                        f'Get-Process -Id {app.pid} | Select-Object MainWindowTitle,Responding; (Get-Process msedgewebview2 -ErrorAction SilentlyContinue).Count'])
                time.sleep(.5)
        else:
            raise RuntimeError('Could not attach to test WebView')
        ctx = browser.contexts[0]
        page = ctx.pages[0] if ctx.pages else ctx.wait_for_event('page')
        page.get_by_test_id('media-tab-game').wait_for(state='attached', timeout=35000)
        page.wait_for_timeout(1800)
        skip = page.get_by_test_id('onboarding-skip-button')
        if skip.is_visible():
            skip.click()
        page.wait_for_timeout(700)
        if not revision:
            page.evaluate("localStorage.setItem('upgrade-test', 'preserved')")
            return
        if not baseline_failed:
            assert page.evaluate("localStorage.getItem('upgrade-test')") == 'preserved'
        page.keyboard.press('Control+,')
        settings = page.get_by_test_id('system-settings-dialog')
        settings.wait_for(timeout=8000)
        print('Revision visible:', revision in settings.inner_text(), flush=True)
        assert revision in settings.inner_text(), 'The old UI survived the upgrade'
        page.keyboard.press('Escape')
        page.get_by_test_id('account-menu-trigger').click(timeout=8000)
        page.get_by_text('Sign in with Google', exact=True).last.click(timeout=8000)
        for _ in range(12):
            ports = subprocess.check_output(['powershell','-NoProfile','-Command',
                f'(Get-NetTCPConnection -OwningProcess {app.pid} -State Listen -ErrorAction SilentlyContinue).LocalPort;exit 0'],text=True)
            for value in set(ports.split()):
                if not value.isdecimal() or int(value)==port:
                    continue
                origin = 'http://localhost:' + value
                res = ctx.request.get(origin+'/auth', timeout=3500)
                match = re.search(r'id="replay-auth-cfg">([^<]+)',res.text())
                if not match:
                    continue
                state = json.loads(match[1])['state']
                def cancel(value):
                    return ctx.request.post(origin+'/callback', headers={'Origin':origin},
                        data={'state':value,'error':'cancelled'}).status
                assert cancel('invalid') == 403
                assert cancel(state) == 200
                print('Installed sign-in handoff and cancellation passed. No real identity used.')
                return
            time.sleep(.5)
        raise RuntimeError('No desktop auth listener')
    finally:
        if app.poll() is None:
            app.terminate()
            app.wait(timeout=10)
        time.sleep(2)


with sync_playwright() as pw:
    previous = Path('REPLAY_1.4.0_x64-installer.exe')
    assert digest(previous) == '862f007236e99c9b8a29b4410c6f188d7e932d8912709d7d527c237cfab2e140'
    install(previous)
    try:
        inspect(pw, 9471)
    except Exception as err:
        print('Release UI failed:', str(err)[:180], flush=True)
        baseline_failed = True
    else:
        baseline_failed = False
    current, = Path(sys.argv[1]).rglob('*_x64-installer.exe')
    install(current)
    if len(sys.argv) > 3:
        assert digest(exe) == digest(Path(sys.argv[3])), 'Installed bytes differ from the compiled app'
    inspect(pw, 9472, sys.argv[2])
    assert not baseline_failed
