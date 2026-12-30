"""Check keyboard navigation in fresh Chromium profiles against running REPLAY URLs."""
import shutil
import sys

from playwright.sync_api import expect, sync_playwright


def check(page):
    test_id = page.get_by_test_id
    press = page.keyboard.press
    test_id("onboarding-skip-button").click()
    test_id("account-menu-trigger").first.click()
    test_id("menu-open-settings").click()
    for width, prefix, forward, backward in [
        (1024, "settings-tab-", "ArrowDown", "ArrowUp"),
        (640, "settings-mobile-tab-", "ArrowRight", "ArrowLeft"),
    ]:
        page.set_viewport_size({"width": width, "height": 768})
        test_id(prefix + "general").focus()
        for key, name in [(forward, "appearance"), ("End", "shortcuts"),
                          (forward, "general"), (backward, "shortcuts"), ("Home", "general")]:
            press(key)
            tab = test_id(prefix + name)
            expect(tab).to_be_focused()
            expect(tab).to_have_attribute("aria-selected", "true")
            expect(page.get_by_role("tabpanel")).to_have_accessible_name(tab.inner_text())
        press("Tab")
        expect(page.get_by_role("tabpanel")).to_be_focused()
        press("Shift+Tab")
        expect(test_id(prefix + "general")).to_be_focused()
    press("Escape")
    expect(test_id("settings-detail-canvas")).not_to_be_visible()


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
