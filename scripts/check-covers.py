"""Run the covers interaction check against one or more REPLAY servers."""
import argparse
import shutil

from playwright.sync_api import sync_playwright, expect


def check(page, url, reduced):
    pending = []
    cover = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600"/>'

    def hold_images(route):
        if route.request.resource_type == "image" and not released:
            pending.append(route)
        elif route.request.resource_type == "image":
            route.fulfill(content_type="image/svg+xml", body=cover)
        else:
            route.continue_()

    released = False
    page.route("**/*", hold_images)
    page.goto(url.rstrip("/") + "/?autostart=1", wait_until="domcontentloaded")
    page.get_by_test_id("media-tab-game").wait_for()
    image = page.locator(".replay-cover-img-zoom").first
    image.wait_for(state="attached")
    frame = image.locator("..")
    expect(frame.locator(".replay-skeleton-shimmer")).to_be_visible()
    if not reduced:
        assert image.evaluate("""el => {
            const css = getComputedStyle(el);
            const durations = css.transitionDuration.split(',').map(parseFloat);
            return durations[0] < durations[1];
        }""")
    bounds = frame.bounding_box()
    released = True
    for request in pending:
        request.fulfill(content_type="image/svg+xml", body=cover)
    expect(image).to_have_css("opacity", "1")
    expect(frame.locator(".replay-skeleton-shimmer")).to_have_count(0)
    assert image.evaluate("img => img.complete && img.naturalWidth > 0")
    assert frame.bounding_box()["height"] == bounds["height"]
    # Only the transform should run when returning to a cached cover.
    page.get_by_test_id("media-tab-anime").click()
    page.get_by_test_id("media-tab-game").click()
    expect(image).to_have_css("opacity", "1")
    assert not image.evaluate(
        "img => img.getAnimations().some(a => a.transitionProperty === 'opacity')"
    )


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
