"""Run a check without persisting its raw output. Exit nonzero on any failure."""
import argparse
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import time

STAGES = ("install", "types", "unit", "build", "startup", "browser", "media",
          "docker", "accessibility", "routes", "self-test")


def capture(report, destination):
    # Render only fixed labels and numbers, never application HTML, logs or URLs.
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
        page = browser.new_page(viewport={"width": 720, "height": 260})
        page.set_content("""<style>body{font:20px system-ui;margin:40px;color:#242428}
            small{color:#55555a}strong{font-size:30px}</style><small>REPLAY / CI</small>
            <p><strong id="stage"></strong></p><p id="result"></p><small id="sha"></small>""")
        page.evaluate("""r => {
            document.querySelector('#stage').textContent = r.stage;
            document.querySelector('#result').textContent = r.error + ' · ' + r.ms + ' ms';
            document.querySelector('#sha').textContent = r.sha;
        }""", report)
        page.screenshot(path=destination)
        browser.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("stage", choices=STAGES)
    parser.add_argument("command", nargs=argparse.REMAINDER)
    args = parser.parse_args()
    if not args.command:
        parser.error("missing command")
    sha = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    if not re.fullmatch("[0-9a-f]{40}", sha):
        raise SystemExit("invalid checkout")
    output = Path(os.environ["EVIDENCE"])
    output.mkdir(parents=True, exist_ok=True)
    start = time.monotonic()
    try:
        proc = subprocess.Popen(args.command, stdout=subprocess.DEVNULL,
                                stderr=subprocess.DEVNULL, start_new_session=True)
        try:
            code = proc.wait(timeout=900)
            error = f"exit {code}" if code else None
        except subprocess.TimeoutExpired:
            os.killpg(proc.pid, signal.SIGKILL)
            proc.wait()
            code, error = 124, "timeout"
    except OSError:
        code, error = 127, "cannot start check"
    report = dict(sha=sha, stage=args.stage, error=error,
                  ms=round((time.monotonic() - start) * 1000))
    print(json.dumps(report), flush=True)
    if error:
        (output / "report.json").write_text(json.dumps(report) + "\n")
        try:
            capture(report, output / "failure.png")
        except Exception:
            print("Diagnostic browser unavailable", flush=True)
        raise SystemExit(code if code > 0 else 1)


if __name__ == "__main__":
    main()
