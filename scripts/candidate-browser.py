"""Exercise a fresh, offline REPLAY workspace. Never accept a remote origin."""
import argparse
import io
from pathlib import Path
import shutil
from urllib.parse import urlsplit

from PIL import Image, ImageChops
from playwright.sync_api import expect, sync_playwright

REFERENCE = Path(__file__).with_name("visual-baselines")
COVER = """<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600">
<rect width="400" height="600" fill="#55555a"/><circle cx="200" cy="240" r="120" fill="#aaa"/>
</svg>"""


def fixture(route):
    req = route.request
    if req.resource_type == "image":
        route.fulfill(content_type="image/svg+xml", body=COVER)
    elif urlsplit(req.url).hostname in ("localhost", "127.0.0.1"):
        route.continue_()
    else:
        route.abort()


def compare(capture, name, enabled):
    # Approval is external to the PR. Missing files must not disable a required gate.
    if enabled:
        with Image.open(REFERENCE / name) as expected, Image.open(io.BytesIO(capture)) as actual:
            if expected.size != actual.size:
                raise RuntimeError("viewport changed: " + name)
            delta = ImageChops.difference(expected.convert("RGB"), actual.convert("RGB"))
            # Ignore sparse, low-amplitude variation in antialiased edges only.
            red, green, blue = delta.split()
            histogram = ImageChops.lighter(ImageChops.lighter(red, green), blue).histogram()
            if sum(histogram[17:]) or sum(histogram[1:]) > actual.width * actual.height * 0.0002:
                raise RuntimeError("visual regression: " + name)


def exercise(page, args, name):
    errors = []
    page.on("pageerror", lambda _: errors.append("pageerror"))
    page.route("**/*", fixture)
    page.goto(args.origin.rstrip("/") + "/?autostart=1", wait_until="domcontentloaded")
    test = page.get_by_test_id
    test("media-tab-game").wait_for()
    test("media-tab-anime").wait_for()
    test("game-grid").wait_for()
    page.evaluate("document.fonts.ready")
    page.evaluate("Promise.all([...document.images].filter(i => i.loading !== 'lazy').map(i => i.decode()))")
    capture = page.screenshot(animations="disabled", caret="hide")
    if args.capture:
        args.capture.mkdir(exist_ok=True, parents=True)
        (args.capture / name).write_bytes(capture)
    compare(capture, name, args.approved)
    page.add_script_tag(path=str(args.axe))
    issues = page.evaluate("""async () => (await axe.run(document, {
        runOnly: {type:'tag', values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}
    })).violations.map(v => [v.id, v.impact, v.nodes.length])""")
    print(name, issues, flush=True)
    if any(impact in ("critical", "serious") for _, impact, _ in issues):
        raise RuntimeError("serious accessibility violation")
    page.keyboard.press("Control+k")
    expect(test("spotlight-input")).to_be_focused()
    page.keyboard.press("Escape")
    expect(test("spotlight-palette")).to_have_count(0)
    test("account-menu-trigger").click()
    test("menu-switch-profile").click()
    original = page.locator('[data-testid^="switcher-profile-"]').first.get_attribute("data-testid")
    test("add-profile-button").click()
    test("profile-editor-name-input").fill("Synthetic")
    test("profile-editor-save").click()
    other = page.locator(f'[data-testid^="switcher-profile-"]:not([data-testid="{original}"])')
    other.wait_for()
    profile_id = other.get_attribute("data-testid").removeprefix("switcher-profile-")
    page.get_by_test_id(original).click()
    expect(test("profile-hub-modal")).to_have_count(0)
    page.reload(wait_until="domcontentloaded")
    test("media-tab-anime").wait_for()
    saved = page.evaluate("localStorage.getItem('replay:active-profile:v1')")
    if not saved or saved == profile_id or "switcher-profile-" + saved != original:
        raise RuntimeError("profile switch did not persist")
    expect(test("boot-recovery-screen")).to_have_count(0)
    if errors:
        raise RuntimeError("uncaught browser error")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("origin")
    parser.add_argument("axe", type=Path)
    parser.add_argument("--capture", type=Path)
    parser.add_argument("--approved", action="store_true")
    args = parser.parse_args()
    if urlsplit(args.origin).hostname not in ("127.0.0.1", "localhost"):
        parser.error("A local server is required")
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
        for width, height in [(1440, 900), (1024, 768)]:
            for theme in ("light", "dark"):
                page = browser.new_page(viewport=dict(width=width, height=height),
                    service_workers="block", color_scheme=theme, reduced_motion="reduce")
                page.set_default_timeout(10000)
                page.add_init_script(f"localStorage.setItem('replay_theme_mode','{theme}')")
                exercise(page, args, f"{width}-{theme}.png")
                page.close()
        browser.close()


if __name__ == "__main__":
    main()
