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

if sys.platform != 'win32' or os.getenv('GITHUB_ACTIONS') != 'true' or os.getenv('RUNNER_ENVIRONMENT') != 'github-hosted':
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


def inspect(pw, revision=None):
    from pywinauto import Desktop
    from pywinauto.keyboard import send_keys
    env = dict(os.environ, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--force-renderer-accessibility --remote-debugging-port=39487')
    app = subprocess.Popen([str(exe)], cwd=base, env=env)
    try:
        window = Desktop(backend='uia').window(title='REPLAY', process=app.pid)
        window.wait('ready', timeout=25)
        window.set_focus()
        time.sleep(6)
        root = window.wrapper_object()
        root.set_focus()
        send_keys('{TAB}')
        for _ in range(10):
            time.sleep(1)
            buttons = root.descendants(control_type='Button')
            if len(buttons) > 4:
                break

        skip = next((b for b in buttons if b.window_text() == 'Skip'), None)
        if skip:
            skip.invoke()
            time.sleep(1)
        if not revision:
            assert skip, 'Expected welcome screen on first launch'
            return
        assert not skip, 'Upgrade lost the onboarding preference'
        send_keys('^,')
        time.sleep(2)
        text = [n.window_text() for n in root.descendants(control_type='Text')]
        print('Settings:', [v for v in text if 'REPLAY' in v or revision in v or '1.4.' in v][:8], flush=True)
        for doc in root.descendants(control_type='Document'):
            print('Revision in document path:', revision in str(doc.element_info.name), flush=True)
        try:
            browser = pw.chromium.connect_over_cdp('http://127.0.0.1:39487', timeout=4000)
            page = browser.contexts[0].pages[0]
            print('Shell diagnostics:', page.evaluate('''revision => ({
                versionedPath: location.pathname.includes(revision),
                controlled: !!navigator.serviceWorker?.controller,
                settings: document.body.innerText.includes("Customize REPLAY"),
                revision: document.body.innerText.includes(revision),
                entry: document.querySelector('script[type=module][src]')?.getAttribute('src')
            })''', revision), flush=True)
        except Exception as error:
            print('WebView diagnostics unavailable:', str(error).splitlines()[0][:135], flush=True)
        if not any(revision in value for value in text):
            # Only this synthetic, signed-out settings window. Never capture the auth browser.
            root.capture_as_image().save("settings.png")
            print('Revision in any UIA role:', any(revision in v.window_text() for v in root.descendants()), flush=True)
        if revision == '0cdc38ec' and not any(revision in value for value in text):
            print('Revision missing on initial launch. Checking a forced reload.', flush=True)
            send_keys('^+r')
            time.sleep(5)
            send_keys('{ESC}')
            time.sleep(.5)
            send_keys('^,')
            time.sleep(2)
            text = [n.window_text() for n in root.descendants(control_type='Text')]
            print('After reload:', [v for v in text if 'REPLAY' in v or revision in v or '1.4.' in v][:8], flush=True)
        version_found = any(revision in value for value in text)
        send_keys('{ESC}')
        time.sleep(1)
        next(b for b in root.descendants(control_type='Button') if 'Account & Preferences menu' in b.window_text()).click_input()
        time.sleep(1)
        next(b for b in root.descendants(control_type='MenuItem') if 'Sign in with Google' in b.window_text()).click_input()
        time.sleep(1)
        legacy = any('TAURI_MOBILE_GUIDE' in v.window_text() for v in root.descendants(control_type='Text'))
        print('Legacy error:', legacy, 'Account menu still open:', bool(root.descendants(control_type='MenuItem')), flush=True)
        assert not legacy, 'Legacy Google error after upgrade'
        client = pw.request.new_context()
        for _ in range(12):
            ports = subprocess.check_output(['powershell','-NoProfile','-Command',
                f'(Get-NetTCPConnection -OwningProcess {app.pid} -State Listen -ErrorAction SilentlyContinue).LocalPort;exit 0'],text=True)
            for value in set(ports.split()):
                if not value.isdecimal():
                    continue
                origin = 'http://localhost:' + value
                res = client.get(origin+'/auth', timeout=3500)
                match = re.search(r'id="replay-auth-cfg">([^<]+)',res.text())
                if not match:
                    continue
                state = json.loads(match[1])['state']
                def cancel(value):
                    return client.post(origin+'/callback', headers={'Origin':origin},
                        data={'state':value,'error':'cancelled'}).status
                assert cancel('invalid') == 403
                assert cancel(state) == 200
                assert version_found, 'Revision missing after upgrade'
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
    inspect(pw)
    profile = Path(os.environ['LOCALAPPDATA']) / 'com.replay.library' / 'EBWebView' / 'Default'
    print('Synthetic profile exists:', profile.exists(), flush=True)
    for name in ['Cache', 'Code Cache']:
        cache = profile / name
        if cache.exists():
            print('Isolating', name, flush=True)
            cache.rename(profile / ('old-' + name))
    current, = Path(sys.argv[1]).rglob('*_x64-installer.exe')
    install(current)
    if len(sys.argv) > 3:
        assert digest(exe) == digest(Path(sys.argv[3])), 'Installed bytes differ from the compiled app'
    inspect(pw, sys.argv[2][:8])
