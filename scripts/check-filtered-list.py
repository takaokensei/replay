"""Verify recovery from an empty search without leaving a custom list."""
import shutil
import sys

from playwright.sync_api import expect, sync_playwright


def check(page):
    test_id = page.get_by_test_id
    test_id("onboarding-skip-button").click()
    state = test_id("library-empty-state")
    test_id("sidebar-custom-list-empty").click()
    expect(test_id("custom-list-empty-pick-button")).to_be_visible()
    for media, item in [("game", 1), ("anime", 11)]:
        test_id(f"media-tab-{media}").click()
        if media == "anime":
            expect(test_id("library-heading")).to_have_text("All Anime")
        test_id(f"sidebar-custom-list-{media}").click()
        name = "Games list" if media == "game" else "Anime list"
        expect(test_id("library-heading")).to_have_text(name)
        card = test_id(f"game-card-{item}")
        expect(card).to_be_visible()
        search = page.locator("input[type=search]").first
        search.fill("zz")
        search.blur()
        expect(state).to_contain_text("No titles match")
        expect(test_id("custom-list-empty-pick-button")).not_to_be_visible()
        state.get_by_role("button", name="Clear active filters").press("Enter")
        expect(search).to_have_value("")
        expect(card).to_be_visible()
        expect(page.locator("#main-content")).to_be_focused()
        expect(test_id("library-heading")).to_have_text(name)
        expect(page.locator('[data-testid^="game-card-"][data-tv-focusable]')).to_have_count(1)


if __name__ == "__main__":
    if len(sys.argv) < 2:
        raise SystemExit(f"Usage: python3 {sys.argv[0]} URL [URL ...]")
    with sync_playwright() as runtime:
        browser = runtime.chromium.launch(executable_path=shutil.which("chromium"))
        for url in sys.argv[1:]:
            page = browser.new_page(reduced_motion="reduce", locale="en-US")
            page.add_init_script("""localStorage['replay:custom-collections:v1:profile-default'] =
                JSON.stringify([
                    {id: 'empty', name: 'Empty', mediaType: 'game', itemIds: []},
                    {id: 'game', name: 'Games list', mediaType: 'game', itemIds: [1]},
                    {id: 'anime', name: 'Anime list', mediaType: 'anime', itemIds: [11]},
                ])""")
            page.goto(url, wait_until="domcontentloaded")
            check(page)
            page.close()
            print(url, "passed")
        browser.close()
