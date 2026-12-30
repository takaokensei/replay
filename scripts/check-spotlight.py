"""Run against REPLAY dev and production URLs with Python Playwright."""
import argparse
import shutil

from playwright.sync_api import expect, sync_playwright


def check_selection(page, url):
    page.goto(f"{url.rstrip('/')}/?autostart=1")
    page.get_by_test_id("media-tab-game").wait_for()
    page.keyboard.press("Control+k")
    search = page.get_by_test_id("spotlight-input")
    expect(search).to_be_focused()
    results = page.get_by_role("listbox")
    options = results.get_by_role("option")

    def selected(index):
        expect(results.get_by_role("option", selected=True)).to_have_id(f"spotlight-opt-{index}")
        expect(search).to_have_attribute("aria-activedescendant", f"spotlight-opt-{index}")
        expect(search).to_be_focused()

    selected(0)
    # Jump directly from outside the list, without crossing another row.
    options.nth(2).hover()
    selected(2)
    search.press("ArrowDown")
    selected(3)
    # A small movement within the same row returns control to the pointer.
    options.nth(2).hover(position={"x": 12, "y": 12})
    selected(2)

    # Force overflow even when the fixture has only a few quick actions.
    results.evaluate("list => list.style.maxHeight = '190px'")
    for _ in range(options.count() - 3):
        search.press("ArrowDown")
    last = options.count() - 1
    expect(options.last).to_be_in_viewport(ratio=0.99)
    selected(last)
    search.press("ArrowDown")
    expect(options.first).to_be_in_viewport(ratio=0.99)
    selected(0)
    search.press("Tab")
    page.keyboard.press("Tab")
    expect(search).to_be_focused()
    search.press("Escape")
    expect(results).to_have_count(0)

    page.mouse.move(0, 0)
    page.keyboard.press("Control+k")
    expect(search).to_be_focused()
    favorites = page.get_by_test_id("spotlight-cmd-favorites")
    favorites.hover()
    expect(favorites).to_have_attribute("aria-selected", "true")
    search.press("Enter")
    expect(page.get_by_test_id("sidebar-collection-favorites")).to_have_attribute(
        "aria-current", "page"
    )
    expect(results).to_have_count(0)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("urls", nargs="+")
    with sync_playwright() as runtime:
        browser = runtime.chromium.launch(executable_path=shutil.which("chromium"))
        for url in parser.parse_args().urls:
            for motion in ("no-preference", "reduce"):
                page = browser.new_page(reduced_motion=motion)
                check_selection(page, url)
                page.close()
                print(url, motion, "passed")
        browser.close()
