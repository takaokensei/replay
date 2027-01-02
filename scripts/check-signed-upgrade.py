"""Disposable Windows CI only. No publish, GitHub release, or permanent signing key."""
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import shutil
import ssl
import subprocess
import sys
import tempfile
import threading
import time

if sys.platform != 'win32' or os.getenv('GITHUB_ACTIONS') != 'true' or os.getenv('RUNNER_ENVIRONMENT') != 'github-hosted':
    raise SystemExit('Disposable Windows runners only')

from pywinauto import Desktop
from pywinauto.keyboard import send_keys

def run(*args, **kwargs):
    kwargs.setdefault('timeout', 900 if args[0] in ('cargo', 'tauri') and args[1] == 'build' else 120)
    subprocess.run([shutil.which(args[0]) or args[0], *args[1:]], check=True, **kwargs)

def change(path, old, new):
    file = Path(path)
    data = file.read_text(encoding='utf8')
    assert old in data
    file.write_text(data.replace(old, new, 1), encoding='utf8')

def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def wait_for(check, timeout=60):
    start = time.monotonic()
    while time.monotonic() - start < timeout:
        value = check()
        if value:
            return value
        time.sleep(1)
    raise TimeoutError(check.__name__)

def build(version, revision):
    print('Building', version, revision[:8], flush=True)
    root = Path('src-tauri/target/release')
    env = dict(os.environ, GITHUB_SHA=revision)
    run('tauri', 'build', '--bundles', 'nsis', '--config', '.github/tauri.native-build.conf.json', env=env)
    run('node', 'scripts/stage-windows-payload.mjs')
    run('cargo', 'build', '--release', '--manifest-path', 'src-installer/Cargo.toml', env=env)
    custom = Path('REPLAY_' + version + '_x64-installer.exe').resolve()
    shutil.copyfile('src-installer/target/release/replay-installer.exe', custom)
    nsis, = (root / 'bundle/nsis').glob('*' + version + '*-setup.exe')
    # tauri-bundler patches the first bundle marker before makensis, then
    # restores the original executable that stage-windows-payload embeds.
    raw = (root / 'replay.exe').read_bytes()
    marker = b'__TAURI_BUNDLE_TYPE_VAR_UNK'
    assert marker in raw, 'Review the Tauri bundle marker before checking NSIS'
    patched = raw.replace(marker, b'__TAURI_BUNDLE_TYPE_VAR_NSS', 1)
    return custom, nsis.resolve(), hashlib.sha256(raw).hexdigest(), hashlib.sha256(patched).hexdigest()

def exercise(package, exe, initial, expected, first):
    print('Installing A', package.name, flush=True)
    args = [] if first else ['/D=' + str(exe.parent)]
    run(str(package), '/S', *args, timeout=120)
    assert digest(exe) == initial
    app = subprocess.Popen([exe], cwd=exe.parent)
    def window(pid):
        w = Desktop(backend='uia').window(title='REPLAY', process=pid)
        w.wait('ready', timeout=30)
        w.set_focus()
        time.sleep(4)
        send_keys('{TAB}')
        return w.wrapper_object()
    root = window(app.pid)
    def button(name):
        return next((b for b in root.descendants(control_type='Button') if b.window_text() == name), None)
    if first:
        wait_for(lambda: button('Skip')).invoke()
    def verify_settings(version, sha):
        def shows_build():
            settings = ' '.join(text.window_text() for text in root.descendants(control_type='Text'))
            return sha in settings and version in settings
        send_keys('^,')
        wait_for(shows_build, 20)
        print('Installed settings', version, sha, flush=True)

    def ready():
        return button('View update')

    def restart_action():
        return button('Update & Restart')

    try:
        wait_for(ready, 90)
        print('B downloaded and verified before consent', flush=True)
        # Use the stable Settings control, independent of the moving notification.
        verify_settings('1.4.1', 'aaaaaaaa')
        time.sleep(1)
        wait_for(ready, 15).invoke()
        action = wait_for(restart_action, 15)
        assert action.is_enabled(), 'Restart unexpectedly blocked'
        assert digest(exe) == initial, 'Applied without consent'
        action.invoke()
        app.wait(timeout=30)
    except (TimeoutError, subprocess.TimeoutExpired):
        print('Synthetic controls:', [b.window_text() for b in root.descendants(control_type='Button')][:30], flush=True)
        raise

    def installed():
        try:
            return digest(exe) == expected
        except (FileNotFoundError, PermissionError):
            return False

    wait_for(installed)
    print('B installed', expected, flush=True)
    import psutil
    def restarted():
        return next((p for p in psutil.process_iter(['exe']) if p.info['exe'] and Path(p.info['exe']) == exe), None)
    proc = wait_for(restarted)
    root = window(proc.pid)
    time.sleep(6)
    assert not button('Skip'), 'Lost onboarding preference'
    verify_settings('1.4.2', revision[:8])
    print('Signed upgrade passed', package.name, initial, expected, flush=True)
    proc.terminate()
    proc.wait(timeout=15)
    time.sleep(3)

class Feed(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == '/latest.json':
            body = json.dumps(manifest).encode()
        elif self.path in assets:
            body = assets[self.path].read_bytes()
        else:
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

with tempfile.TemporaryDirectory() as tmp:
    key = Path(tmp) / 'test.key'
    print('Generating a disposable signing key', flush=True)
    run('tauri', 'signer', 'generate', '--ci', '-w', key, stdout=subprocess.DEVNULL)
    cert, priv = Path(tmp)/'test.crt', Path(tmp)/'test.pem'
    run('openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost',
        '-addext','basicConstraints=critical,CA:FALSE',
        '-addext','subjectAltName=IP:127.0.0.1','-keyout',priv,'-out',cert,stderr=subprocess.DEVNULL)
    # Scope trust to the two disposable binaries. The Windows user root store
    # requires interactive confirmation and must not be modified by this test.
    change('src-tauri/src/updates.rs', '.updater_builder()', """
        .updater_builder()
        .configure_client(|client| client.no_proxy().tls_certs_only([
            reqwest::Certificate::from_pem(include_bytes!(env!("REPLAY_LAB_CERT"))).unwrap()
        ]))""")
    os.environ['REPLAY_LAB_CERT'] = str(cert)
    origin = 'https://127.0.0.1:39489'
    config = Path('src-tauri/tauri.conf.json')
    data = json.loads(config.read_text(encoding='utf8'))
    data['plugins']['updater'].update(pubkey=Path(str(key)+'.pub').read_text().strip(), endpoints=[origin+'/latest.json'])
    config.write_text(json.dumps(data), encoding='utf8')
    change('src-tauri/src/updates.rs', 'https://github.com/takaokensei/replay/releases/download/', origin+'/')
    os.environ.update(WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--force-renderer-accessibility',
                      CARGO_PROFILE_RELEASE_LTO='false', CARGO_PROFILE_RELEASE_CODEGEN_UNITS='16',
                      CARGO_PROFILE_RELEASE_OPT_LEVEL='1')
    run('npm', 'run', 'build:installer')
    revision = os.environ['GITHUB_SHA']
    a = build('1.4.1', 'aaaaaaaa' + revision[8:])
    for path in ['package.json', config, 'src-tauri/Cargo.toml', 'src-installer/Cargo.toml', 'src-installer/tauri.conf.json']:
        change(path, '1.4.1', '1.4.2')
    b = build('1.4.2', revision)
    assert a[2] != b[2] and a[3] != b[3]
    assets = {}
    manifest = dict(channel='stable', version='1.4.2', platforms={})
    for target, package in zip(['windows-x86_64-custom', 'windows-x86_64'], b[:2], strict=True):
        run('tauri','signer','sign',package,'--app-version','1.4.2',
            env=dict(os.environ, TAURI_SIGNING_PRIVATE_KEY_PATH=str(key), TAURI_SIGNING_PRIVATE_KEY_PASSWORD=''),
            stdout=subprocess.DEVNULL)
        path = '/v1.4.2/' + package.name
        assets[path] = package
        manifest['platforms'][target] = dict(url=origin+path, signature=Path(str(package)+'.sig').read_text().strip())
    print('Starting loopback feed', flush=True)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(cert, priv)
    with ThreadingHTTPServer(('127.0.0.1',39489),Feed) as server:
        server.socket = context.wrap_socket(server.socket,server_side=True)
        threading.Thread(target=server.serve_forever,daemon=True).start()
        local = Path(os.environ['LOCALAPPDATA'])
        try:
            exercise(a[0],local/'Programs/REPLAY/REPLAY.exe',a[2],b[2],True)
            exercise(a[1],local/'REPLAY/replay.exe',a[3],b[3],False)
        finally:
            server.shutdown()
