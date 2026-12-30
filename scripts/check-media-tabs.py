"""Check keyboard navigation in fresh Chromium profiles against running REPLAY URLs."""
import shutil
import sys

from playwright.sync_api import expect, sync_playwright


def check(page):
    test_id = page.get_by_test_id
    press = page.keyboard.press
    test_id("onboarding-skip-button").click()
    for width in (1440, 1024, 640):
        page.set_viewport_size({"width": width, "height": 900})
        tabs = page.get_by_role("tablist").get_by_role("tab")
        expect(tabs).to_have_count(2)
        tabs.first.focus()
        for key, index in [("ArrowRight", 1), ("ArrowRight", 0), ("ArrowLeft", 1),
                           ("Home", 0), ("End", 1), ("Home", 0)]:
            press(key)
            expect(tabs.nth(index)).to_be_focused()
            expect(tabs.nth(index)).to_have_attribute("aria-selected", "true")
            expect(tabs.nth(1 - index)).to_have_attribute("tabindex", "-1")
        press("Tab")
        expect(tabs.last).not_to_be_focused()
        press("Shift+Tab")
        expect(tabs.first).to_be_focused()


if __name__ == "__main__":
    if len(sys.argv) < 2:
        raise SystemExit(f"Usage: python3 {sys.argv[0]} URL [URL ...]")
    with sync_playwright() as runtime:
        browser = runtime.chromium.launch(executable_path=shutil.which("chromium"))
        for url in sys.argv[1:]:
            page = browser.new_page(reduced_motion="reduce")
            page.goto(url, wait_until="domcontentloaded")
            check(page)
            page.close()
            print(url, "passed")
        browser.close()
