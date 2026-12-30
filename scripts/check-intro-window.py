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
    video = page.locator('[data-cinema-player] video').first
    with tempfile.TemporaryDirectory() as folder:
        for duration in [300, 30, 126, 299, 1440]:
            clip = make_clip(folder, duration)
            for verified in [False, True]:
                segments = [{"skipType": "op", "startSeconds": 5, "endSeconds": 15}] if verified else []
                page.route("**/api/anime/skip-times?*", lambda route: route.fulfill(json={"segments": segments}))
                picker.set_input_files({"name": f"Episode 1 - {duration}-{verified}.mp4",
                                        "mimeType": "video/mp4", "buffer": clip.read_bytes()})
                page.wait_for_function("d => document.querySelector('[data-cinema-player] video')?.duration === d", arg=duration)
                video.evaluate("v => v.pause()")
                def skip(position, target):
                    video.evaluate("(v, t) => { v.currentTime = t }", position)
                    page.wait_for_function("!document.querySelector('[data-cinema-player] video').seeking")
                    page.wait_for_timeout(300)
                    page.keyboard.press("s")
                    page.wait_for_timeout(250)
                    actual = video.evaluate("v => v.currentTime")
                    assert abs(actual - target) < 0.1, (duration, verified, position, target, actual)

                if verified:
                    skip(7, 15)
                    skip(20, 20)
                elif duration < 300:
                    skip(10, 10)
                else:
                    skip(46, 46)
                    skip(45, 85)
                page.unroute("**/api/anime/skip-times?*")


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
