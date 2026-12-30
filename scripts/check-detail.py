"""Run the detail interaction check against one or more REPLAY servers."""
import argparse
import shutil

from playwright.sync_api import sync_playwright, expect


def check(page, url, reduced):
    page.goto(url.rstrip("/") + "/?autostart=1", wait_until="domcontentloaded")
    page.get_by_test_id("media-tab-game").wait_for()
    card = page.locator('button[data-tv-focusable][data-testid^="game-card-"]').first
    card.press("Enter")
    inspector = page.get_by_test_id("detail-inspector-card")
    inspector.wait_for()
    inspector.evaluate("""node => {
        window.interactiveExit = false;
        const detail = node.closest('.relative.w-full.pb-28');
        window.watchExit = () => {
            if (!detail.isConnected) return;
            if (!node.closest('[inert]') && Number(getComputedStyle(detail).opacity) < 0.99)
                window.interactiveExit = true;
            requestAnimationFrame(window.watchExit);
        };
    }""")
    back = page.get_by_role("button", name="Library", exact=True)
    back.evaluate("button => { button.click(); requestAnimationFrame(window.watchExit); }")
    expect(inspector).to_have_count(0)
    expect(card).to_be_focused()
    assert not page.evaluate("window.interactiveExit")
    card.press("Enter")
    expect(inspector).to_be_visible()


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
