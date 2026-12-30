"""Run against one or more local REPLAY servers with disposable Chromium profiles."""
import json
import re
import shutil
import sys

from playwright.sync_api import expect, sync_playwright


def check(page):
    test_id = page.get_by_test_id
    test_id("onboarding-skip-button").click()
    test_id("account-menu-trigger").first.click()
    page.get_by_role("menuitem", name=re.compile("Import")).first.click()
    test_id("import-source-editor").click()
    editor = test_id("import-text-editor")
    editor.fill(json.dumps([
        {"title": "Elden Ring", "hoursPlayed": 1},
        {"title": "ELDEN RING", "hoursPlayed": 999},
        {"title": "Vinland Saga", "mediaType": "anime", "episodesWatched": 2},
        {"title": "Vinland Saga", "mediaType": "anime", "episodesWatched": 21},
    ]))
    update = page.get_by_role("dialog").get_by_role("checkbox").last
    update.check()
    save = test_id("import-editor-save-button")
    save.click()
    status = page.locator('[role="dialog"] [role="status"]').first
    expect(status).to_contain_text("2 titles updated")
    save.click()
    expect(status).to_contain_text("already in your library")
    page.reload(wait_until="domcontentloaded")
    test_id("media-tab-game").wait_for()
    items = page.evaluate("JSON.parse(localStorage.replay_personal_library_v1)")
    assert [g["hoursPlayed"] for g in items if g["title"] == "Elden Ring"] == [999]
    assert [g["episodesWatched"] for g in items if g["title"] == "Vinland Saga"] == [21]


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
