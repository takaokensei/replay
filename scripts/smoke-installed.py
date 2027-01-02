"""Exercise the executable from a desktop package on an isolated CI runner."""
import hashlib
import os
import pathlib
import platform
import subprocess
import sys
import tempfile
import time

package = pathlib.Path(sys.argv[1]).resolve(strict=True)
print(platform.platform(), platform.machine(), os.environ['GITHUB_SHA'], package.name,
      hashlib.sha256(package.read_bytes()).hexdigest(), flush=True)

with tempfile.TemporaryDirectory() as folder:
    root = pathlib.Path(folder)
    if sys.platform == 'darwin':
        mount = root / 'mounted'
        subprocess.run(['hdiutil', 'attach', str(package), '-readonly', '-nobrowse',
                        '-mountpoint', str(mount)], check=True)
        try:
            app, = mount.glob('*.app')
            dest = root / app.name
            subprocess.run(['ditto', str(app), str(dest)], check=True)
            binary = dest / 'Contents/MacOS/replay'
        finally:
            subprocess.run(['hdiutil', 'detach', str(mount)], check=True)
    elif sys.platform == 'win32':
        target = root / 'REPLAY'
        subprocess.run([str(package), '/S', '/D=' + str(target)], check=True, timeout=180)
        binary = target / 'replay.exe'
    else:
        binary = pathlib.Path('/usr/bin/replay')
        os.environ.update(XDG_DATA_HOME=str(root / 'data'), XDG_CONFIG_HOME=str(root / 'config'),
                          XDG_CACHE_HOME=str(root / 'cache'), WEBKIT_DISABLE_DMABUF_RENDERER='1')
    proc = subprocess.Popen([str(binary)])
    try:
        time.sleep(10)
        if proc.poll() is not None:
            raise RuntimeError(f'Early exit {proc.returncode}')
        if sys.platform == 'linux':
            subprocess.run(['xdotool', 'search', '--onlyvisible', '--pid', str(proc.pid),
                            '--name', 'REPLAY'], check=True)
        print('Installed launch passed. Interactive sign-in remains a separate acceptance test.')
    finally:
        proc.terminate()
        proc.wait(timeout=20)
