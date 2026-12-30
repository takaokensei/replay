"""Run the stage interaction check against one or more REPLAY servers."""
import argparse
import shutil

from playwright.sync_api import sync_playwright, expect


def check(page, url, reduced):
    page.goto(url.rstrip("/") + "/?autostart=1", wait_until="domcontentloaded")
    page.get_by_test_id("media-tab-game").wait_for()
    stage = page.locator(".replay-media-stage-enter")
    stage.wait_for()
    page.evaluate("""() => {
        window.entrances = [];
        document.addEventListener('animationstart', event => {
            if (event.animationName !== 'replay-media-stage-enter') return;
            const animation = event.target.getAnimations().find(
                a => a.animationName === event.animationName
            );
            if (animation) window.entrances.push(animation.effect.getKeyframes()[0].opacity);
        });
    }""")
    for target in ("anime", "game", "anime", "game"):
        previous = stage.element_handle()
        page.get_by_test_id(f"media-tab-{target}").click()
        previous.wait_for_element_state("hidden")
        expect(stage).to_have_count(1)
    expect(page.get_by_test_id("game-grid")).to_be_visible()
    expect(stage).to_have_css("opacity", "1")
    expect(stage).to_have_css("transform", "none")
    starts = page.evaluate("window.entrances")
    if reduced:
        assert not starts, starts
    else:
        assert starts and all(float(alpha) > 0 for alpha in starts), starts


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
