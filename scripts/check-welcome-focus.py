"""Check keyboard navigation in fresh Chromium profiles against running REPLAY URLs."""
import shutil
import sys

from playwright.sync_api import expect, sync_playwright


def check(page):
    test_id = page.get_by_test_id
    press = page.keyboard.press
    skip = test_id("onboarding-skip-button")
    trigger = test_id("account-menu-trigger").first
    for opening in ("first", "menu"):
        if opening == "menu":
            trigger.click()
            test_id("menu-open-onboarding").click()
        expect(skip).to_be_focused()
        press("Shift+Tab")
        expect(test_id("onboarding-next-button")).to_be_focused()
        press("Tab")
        expect(skip).to_be_focused()
        # Programmatic focus must not move behind the modal either.
        trigger.evaluate("(button) => button.focus()")
        expect(skip).to_be_focused()
        press("Escape")
        expect(skip).not_to_be_visible()
        expect(trigger).to_be_focused()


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
