"""Check Space activation with a local synthetic clip. Requires FFmpeg and Chromium."""
import shutil
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright


def check(page, clip):
    test_id = page.get_by_test_id
    test_id("onboarding-skip-button").click()
    test_id("media-tab-anime").click()
    page.locator('[data-testid^="card-quick-ep-"]').first.wait_for(state="attached")
    page.locator('[data-testid^="game-card-"][data-tv-focusable]').first.click()
    test_id("anime-watch-button").click()
    test_id("local-video-file-input").set_input_files(clip)
    settings = test_id("cinema-settings-button")
    settings.focus()
    expect(settings).to_be_focused()
    settings.press("Space")
    expect(settings).to_have_attribute("aria-expanded", "true")
    page.keyboard.press("Escape")
    expect(settings).to_have_attribute("aria-expanded", "false")
    expect(test_id("anime-cinema-player")).to_be_visible()
    page.keyboard.press("Escape")
    expect(test_id("anime-watch-drive-modal")).to_be_visible()


if __name__ == "__main__":
    if len(sys.argv) < 2:
        raise SystemExit(f"Usage: python3 {sys.argv[0]} URL [URL ...]")
    with TemporaryDirectory() as folder, sync_playwright() as runtime:
        clip = Path(folder) / "episode-1.mp4"
        subprocess.run([
            "ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i",
            "color=c=gray:s=320x180:r=10:d=30", "-c:v", "libx264", str(clip),
        ], check=True)
        browser = runtime.chromium.launch(executable_path=shutil.which("chromium"))
        for url in sys.argv[1:]:
            page = browser.new_page(reduced_motion="reduce")
            page.goto(url, wait_until="domcontentloaded")
            check(page, clip)
            page.close()
            print(url, "passed")
        browser.close()
