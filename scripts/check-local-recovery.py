"""Run against one or more local REPLAY servers with disposable Chromium profiles."""
import subprocess
import tempfile
from pathlib import Path
import shutil
import sys

from playwright.sync_api import expect, sync_playwright


def check(page):
    test_id = page.get_by_test_id
    test_id("onboarding-skip-button").click()
    test_id("media-tab-anime").click()
    page.locator('[data-testid^="card-quick-ep-"]').first.wait_for(state="attached")
    page.locator('[data-testid^="game-card-"][data-tv-focusable]').first.click()
    test_id("anime-watch-button").click()
    picker = test_id("local-video-file-input")
    storage = "replay:player-resume:v1"
    title = page.locator("h1").first.inner_text()
    key = f"local:{title}:bad.mp4"
    saved = {"positionSeconds": 45, "durationSeconds": 300, "updatedAt": 123}
    page.evaluate("([k, v]) => localStorage.setItem(k, JSON.stringify(v))", [storage, {key: saved}])
    picker.set_input_files({"name": "bad.mp4", "mimeType": "video/mp4", "buffer": b"invalid"})
    error = test_id("cinema-error-overlay")
    expect(error).to_be_visible()
    for _ in range(2):
        page.keyboard.press("ArrowRight")
    page.evaluate("window.dispatchEvent(new Event('pagehide'))")
    assert page.evaluate("k => JSON.parse(localStorage[k])", storage) == {key: saved}
    with tempfile.TemporaryDirectory() as folder:
        clip = make_clip(folder, 300)
        picker.set_input_files({"name": "bad.mp4", "mimeType": "video/mp4", "buffer": clip.read_bytes()})
        expect(error).not_to_be_visible()
        page.wait_for_function("""() => {
            const v = document.querySelector('[data-cinema-player] video')
            return v?.duration === 300 && v.currentTime >= 45 && v.currentTime < 55 && v.readyState >= 2
        }""")


def make_clip(folder, duration):
    clip = Path(folder) / f"episode-1-{duration}.mp4"
    subprocess.run([
        "ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i",
        f"color=c=gray:s=160x90:r=2:d={duration}", "-c:v", "libx264", "-g", "4", str(clip)
    ], check=True)
    return clip


if __name__ == "__main__":
    if len(sys.argv) < 2:
        raise SystemExit(f"Usage: python3 {sys.argv[0]} URL [URL ...]")
    with sync_playwright() as runtime:
        browser = runtime.chromium.launch(executable_path=shutil.which("chromium"))
        for url in sys.argv[1:]:
            page = browser.new_page(reduced_motion="reduce", color_scheme="light")
            page.goto(url, wait_until="domcontentloaded")
            check(page)
            page.close()
            print(url, "passed")
        browser.close()
