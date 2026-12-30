"""Exercise two REPLAY instances against synthetic media, without Google credentials.

Run from the repository root with Node 24 and ffmpeg on PATH. Configure a disposable
PostgreSQL database via SQL_HOST, SQL_USER, SQL_PASSWORD and SQL_DB_NAME first.
"""
import concurrent.futures
import json
import os
import secrets
import subprocess
import tempfile
import time
import urllib.request
from contextlib import contextmanager
from pathlib import Path


def request(port, resource, data=None, headers=None):
    req = urllib.request.Request(f'http://127.0.0.1:{port}/api/{resource}',
                                 data=data, headers=headers or {})
    return urllib.request.urlopen(req, timeout=35)


@contextmanager
def instance(port, directory, mode):
    env = dict(os.environ, PORT=str(port), NODE_ENV=mode, FIXTURE_DIR=directory)
    process = subprocess.Popen(['node', '--import', './scripts/media-origin.mjs', 'server.ts'], env=env)
    try:
        for _ in range(300):
            if process.poll() is not None:
                raise RuntimeError('server exited')
            try:
                request(port, 'health').close()
                break
            except OSError:
                time.sleep(.1)
        else:
            raise TimeoutError('server not ready')
        yield
    finally:
        process.terminate()
        process.wait(timeout=10)


def ticket():
    with request(3141, 'drive/stream-ticket', json.dumps({
        'fileId': 'fixture01', 'fileName': 'fixture.mp4',
    }).encode(), {'Content-Type': 'application/json', 'Authorization': 'Bearer synthetic'}) as response:
        return json.load(response)['ticket']


def segment(token):
    with request(3141, f'drive/hls/{token}/seg_1.ts') as response:
        return response.status == 200 and response.read(1) == b'G'


if __name__ == '__main__':
    if not os.environ.get('SQL_HOST'):
        raise SystemExit('Set SQL_HOST for a disposable test database')
    os.environ['REPLAY_MEDIA_KEY'] = secrets.token_hex(32)
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / 'fixture.mp4'
        subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i',
                        'testsrc2=size=480x270:rate=24', '-t', '12', '-c:v', 'libx264',
                        '-preset', 'ultrafast', '-movflags', 'faststart', str(path)], check=True)
        for mode in ['development', 'production']:
            with instance(3141, directory, mode):
                token = ticket()
                for _ in range(2):
                    with instance(3142, directory, mode):
                        with request(3142, f'drive/stream/{token}', headers={'Range': 'bytes=17-127'}) as r:
                            assert r.status == 206 and r.read() == path.read_bytes()[17:128]
                        with request(3142, f'drive/probe/{token}') as r:
                            assert json.load(r)['videoCodec'] == 'h264'
                print(mode, 'replica and restart passed')
                for count in [4, 8, 16]:
                    tokens = [ticket() for _ in range(count)]
                    with concurrent.futures.ThreadPoolExecutor(count) as executor:
                        assert all(executor.map(segment, tokens))
                    print(mode, count, 'cold segments passed')
