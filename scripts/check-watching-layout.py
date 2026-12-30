"""Run against one or more local REPLAY servers with disposable Chromium profiles."""
import shutil
import sys

from playwright.sync_api import expect, sync_playwright


def check(page):
    test_id = page.get_by_test_id
    test_id("onboarding-skip-button").click()
    test_id("media-tab-anime").click()
    page.locator('[data-testid^="card-quick-ep-"]').first.wait_for(state="attached")
    cards = page.locator('[data-testid^="continue-watching-card-"]')
    expect(cards).to_have_count(3)
    for width in [1440, 1024, 1100, 1280, 1024]:
        page.set_viewport_size({"width": width, "height": 768})
        expect(cards.last).to_be_in_viewport(ratio=0.99)
        assert cards.first.evaluate("el => el.parentElement.scrollWidth <= el.parentElement.clientWidth + 1")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        action = cards.last.locator('[data-testid^="continue-ep-popover-trigger-"]')
        action.focus()
        expect(action).to_be_in_viewport(ratio=0.99)
        action.press("Enter")
        expect(test_id("episode-progress-popover")).to_be_visible()
        page.keyboard.press("Escape")
        expect(action).to_be_focused()


if __name__ == "__main__":
    if len(sys.argv) < 2:
        raise SystemExit(f"Usage: python3 {sys.argv[0]} URL [URL ...]")
    with sync_playwright() as runtime:
        browser = runtime.chromium.launch(executable_path=shutil.which("chromium"))
        for url in sys.argv[1:]:
            page = browser.new_page(reduced_motion="reduce", color_scheme="light")
            page.add_init_script("""localStorage.replay_personal_library_v1 = JSON.stringify(
                [1, 2, 3].map(id => ({id, title: 'Series '.repeat(16) + id, mediaType: 'anime',
                    status: 'playing', episodesWatched: id, totalEpisodes: 24, platform: 'TV',
                    developer: 'Studio', genre: 'Drama', releaseYear: 2022, hoursPlayed: 1})))""")
            page.goto(url, wait_until="domcontentloaded")
            check(page)
            page.close()
            print(url, "passed")
        browser.close()
