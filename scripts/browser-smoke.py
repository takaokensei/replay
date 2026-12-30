"""Run with Python Playwright against running development and production servers."""
import argparse
import shutil
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("urls", nargs="+")
parser.add_argument("--rounds", type=int, default=1)
args = parser.parse_args()
with sync_playwright() as runtime:
    browser = runtime.chromium.launch(executable_path=shutil.which("chromium"))
    for url in args.urls:
        for iteration in range(args.rounds):
            for width, height in [(1440, 900), (1024, 768)]:
                for scheme in ["light", "dark"]:
                    page = browser.new_page(viewport={"width": width, "height": height},
                                            color_scheme=scheme)
                    errors = []
                    page.on("pageerror", lambda error: errors.append(error.stack))
                    page.add_init_script(f"localStorage.setItem('replay_theme_mode','{scheme}')")
                    try:
                        page.goto(url)
                        page.get_by_test_id("media-tab-game").wait_for(timeout=20000)
                        page.get_by_test_id("media-tab-anime").wait_for()
                        assert not errors, errors
                        assert not page.get_by_test_id("boot-recovery-screen").count()
                        print(url, iteration + 1, width, scheme, "mounted", flush=True)
                    finally:
                        if errors:
                            print(errors)
                        page.close()
    browser.close()
