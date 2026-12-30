"""Run against one or more local REPLAY servers with disposable Chromium profiles."""
import re
import shutil
import sys

from playwright.sync_api import expect, sync_playwright


def check(page):
    test_id = page.get_by_test_id
    test_id("onboarding-skip-button").click()
    root = page.locator("html")
    page.emulate_media(color_scheme="dark")
    expect(root).to_have_class(re.compile(r"\bdark\b"))
    assert page.evaluate("localStorage.getItem('replay_theme_mode')") is None
    assert page.evaluate("localStorage.getItem('replay_reduce_transparency')") is None
    session = page.context.new_cdp_session(page)
    session.send("Emulation.setEmulatedMedia", {"features": [
        {"name": "prefers-reduced-transparency", "value": "reduce"},
        {"name": "prefers-color-scheme", "value": "dark"},
    ]})
    expect(root).to_have_attribute("data-reduce-transparency", "true")
    test_id("account-menu-trigger").first.click()
    test_id("menu-open-settings").click()
    test_id("settings-tab-appearance").click()
    test_id("settings-theme-light").click()
    test_id("settings-reduce-transparency-switch").click()
    expect(root).to_have_attribute("data-reduce-transparency", "false")
    page.reload(wait_until="domcontentloaded")
    test_id("media-tab-game").wait_for()
    expect(root).not_to_have_class(re.compile(r"\bdark\b"))
    expect(root).to_have_attribute("data-reduce-transparency", "false")
    assert page.evaluate("localStorage.replay_theme_mode") == "light"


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
