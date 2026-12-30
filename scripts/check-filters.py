"""Run the filters interaction check against one or more REPLAY servers."""
import argparse
import shutil

from playwright.sync_api import sync_playwright, expect


def check(page, url, reduced):
    page.goto(url.rstrip("/") + "/?autostart=1", wait_until="domcontentloaded")
    page.get_by_test_id("media-tab-game").wait_for()
    trigger = page.locator('button[role="combobox"]').first
    trigger.press("ArrowDown")
    choices = page.get_by_role("menuitemradio")
    expect(choices.first).to_be_focused()
    page.keyboard.press("ArrowDown")
    expect(choices.nth(1)).to_be_focused()
    expect(choices.nth(1)).to_have_attribute("data-highlighted", "")
    assert choices.nth(1).evaluate("""el => {
        const css = getComputedStyle(el);
        const sample = document.createElement('span');
        sample.style.backgroundColor = 'var(--accent-solid)';
        el.appendChild(sample);
        const expected = getComputedStyle(sample).backgroundColor;
        sample.remove();
        return css.backgroundColor === expected &&
            !el.getAnimations().some(a => a.transitionProperty === 'background-color');
    }""")
    choices.first.hover()
    expect(choices.first).to_be_focused()
    page.keyboard.press("Escape")
    expect(trigger).to_be_focused()
    expect(choices).to_have_count(0)
    trigger.click()
    choices.nth(1).click()
    expect(trigger).to_have_attribute("aria-expanded", "false")
    expect(choices).to_have_count(0)
    trigger.click()
    expect(choices.nth(1)).to_have_attribute("aria-checked", "true")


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
