"""Run the volume interaction check against one or more REPLAY servers."""
import argparse
import shutil

from playwright.sync_api import sync_playwright, expect


def check(page, url, reduced):
    page.goto(url.rstrip("/") + "/?autostart=1&cinemaPreview=1", wait_until="domcontentloaded")
    page.get_by_test_id("media-tab-game").wait_for()
    slider = page.get_by_test_id("cinema-volume-slider")
    slider.hover()
    slider.evaluate("""el => el.addEventListener('pointerdown', event => {
        el.dataset.testPointer = event.pointerId;
    })""")
    page.mouse.down()
    slider.evaluate("el => el.releasePointerCapture(Number(el.dataset.testPointer))")
    page.mouse.move(250, 320)
    value = slider.get_attribute("aria-valuenow")
    slider.hover(position={"x": 6, "y": 10})
    page.mouse.up()
    expect(slider).to_have_attribute("aria-valuenow", value)
    slider.press("Home")
    expect(slider).to_have_attribute("aria-valuenow", "0")
    slider.press("End")
    expect(slider).to_have_attribute("aria-valuenow", "100")
    slider.click(button="right", position={"x": 20, "y": 12})
    expect(slider).to_have_attribute("aria-valuenow", "100")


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
