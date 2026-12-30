"""Run the form interaction check against one or more REPLAY servers."""
import argparse
import shutil

from playwright.sync_api import sync_playwright, expect


def check(page, url, reduced):
    page.goto(url.rstrip("/") + "/?autostart=1", wait_until="domcontentloaded")
    page.get_by_test_id("media-tab-game").wait_for()
    page.get_by_role("button", name="New Game", exact=True).click()
    dialog = page.get_by_role("dialog")
    tabs = dialog.get_by_role("tab")
    tabs.first.press("ArrowRight")
    expect(tabs.last).to_be_focused()
    expect(tabs.last).to_have_attribute("aria-selected", "true")
    expect(tabs.first).to_have_attribute("tabindex", "-1")
    expect(dialog.locator("#replay-game-form")).to_be_visible()
    for key in ("Home", "End", "ArrowLeft", "ArrowRight", "ArrowRight"):
        page.keyboard.press(key)
    expect(tabs.first).to_be_focused()
    expect(dialog.get_by_role("tabpanel")).to_have_count(1)
    expect(dialog.locator("#catalog-search-input")).to_be_visible()
    page.keyboard.press("Tab")
    expect(dialog.locator("#catalog-search-input")).to_be_focused()
    page.keyboard.press("Escape")
    expect(dialog).to_have_count(0)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("urls", nargs="+")
    args = parser.parse_args()
    with sync_playwright() as runtime:
        browser = runtime.chromium.launch(executable_path=shutil.which("chromium"))
        for url in args.urls:
            for reduced in (False, True):
                page = browser.new_page(
                    reduced_motion="reduce" if reduced else "no-preference",
                    color_scheme="dark" if reduced else "light",
                )
                check(page, url, reduced)
                page.close()
                print(url, "reduced" if reduced else "normal", "passed")
        browser.close()
