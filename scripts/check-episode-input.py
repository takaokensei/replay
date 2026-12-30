"""Run against one or more local REPLAY servers with disposable Chromium profiles."""
import shutil
import sys

from playwright.sync_api import expect, sync_playwright


def check(page):
    test_id = page.get_by_test_id
    test_id("onboarding-skip-button").click()
    test_id("media-tab-anime").click()
    page.locator('[data-testid^="card-quick-ep-"]').first.wait_for(state="attached")
    trigger = page.locator('[data-testid^="continue-ep-popover-trigger-"]').first
    trigger.press("Enter")
    field = test_id("episode-popover-input")
    expect(field).to_be_focused()
    field.fill("13")
    field.press("Enter")
    expect(trigger).to_be_focused()
    trigger.press("Space")
    expect(field).to_have_value("13")
    field.press("Shift+Tab")
    slider = test_id("episode-popover-slider")
    expect(slider).to_be_focused()
    slider.press("ArrowUp")
    expect(field).to_have_value("14")
    page.wait_for_function("""JSON.parse(localStorage.replay_personal_library_v1 || '[]')
        .some(item => item.episodesWatched === 14)""")
    slider.press("Escape")
    expect(trigger).to_be_focused()
    page.reload(wait_until="domcontentloaded")
    test_id("media-tab-anime").click()
    trigger.press("Enter")
    expect(field).to_have_value("14")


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
