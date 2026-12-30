"""Production route measurements. Use a local server with disposable data only."""
import argparse
import json
import re
import shutil
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

METRICS = """
window.sample = {longTasks: []};
new PerformanceObserver(list => {
  for (const item of list.getEntries()) sample.longTasks.push(Math.round(item.duration));
}).observe({type:'longtask', buffered:true});
for (const name of ['LCP', 'CLS', 'INP']) {
  webVitals['on' + name](metric => sample[name] = metric.value, {reportAllChanges:true});
}
"""
TIMING = """
() => performance.getEntriesByType('resource').map(e => ({
  asset: new URL(e.name).pathname, start: Math.round(e.startTime),
  end: Math.round(e.responseEnd), wire: e.transferSize, decoded: e.decodedBodySize
}))
"""


def executed_bytes(cdp, origin):
    # Apply narrow V8 block counts after parent counts, including untaken branches.
    total = 0
    for script in cdp.send("Profiler.takePreciseCoverage")["result"]:
        if not script["url"].startswith(origin + "/assets/"):
            continue
        ranges = [r for f in script["functions"] for r in f["ranges"]]
        source = cdp.send("Debugger.getScriptSource", {"scriptId": script["scriptId"]})["scriptSource"]
        raw = source.encode("utf-16-le")
        used = bytearray(len(raw) // 2)
        for block in sorted(ranges, key=lambda r: (r["startOffset"], -r["endOffset"])):
            start, stop = block["startOffset"], block["endOffset"]
            used[start:stop] = bytes([int(block["count"] > 0)]) * (stop - start)
        for match in re.finditer(b"\x01+", used):
            total += len(raw[match.start()*2:match.end()*2].decode("utf-16-le").encode())
    return total


def measure(page, origin, route):
    hls = []
    def watch(request):
        if re.search(r"/hls(?:\.js@|(?:\.light)?(?:\.min)?\.js)", request.url, re.I):
            hls.append(True)

    page.on("request", watch)
    cdp = page.context.new_cdp_session(page)
    cdp.send("Debugger.enable")
    cdp.send("Profiler.enable")
    cdp.send("Profiler.startPreciseCoverage", {"callCount": True, "detailed": True})
    page.goto(origin + "/?autostart=1" + ("&cinemaPreview=1" if route == "cinema" else ""))
    page.get_by_test_id("media-tab-game").wait_for()
    if route == "cinema":
        target = page.get_by_test_id("cinema-mute-button")
    elif route == "profile":
        target = page.get_by_test_id("account-menu-trigger")
    else:
        target = page.get_by_test_id("media-tab-anime")
    target.wait_for()
    page.wait_for_timeout(500)
    target.click()
    if route == "profile":
        page.get_by_test_id("menu-switch-profile").click()
        page.get_by_test_id("profile-switcher-view").wait_for()
    page.wait_for_timeout(900)
    metrics = page.evaluate("sample")
    entries = page.evaluate(TIMING)
    for e in entries:
        if not re.fullmatch(r"/assets/[\w.-]+\.(js|css)", e["asset"]):
            e["asset"] = "other"
    js = [e for e in entries if e["asset"].endswith(".js")]
    result = dict(metrics, waterfall=entries, jsWire=sum(e["wire"] for e in js),
                  jsDecoded=sum(e["decoded"] for e in js), jsUsed=executed_bytes(cdp, origin),
                  hlsRequests=len(hls))
    cdp.detach()
    page.remove_listener("request", watch)
    if not js or not result["jsUsed"] or not all(k in metrics for k in ("LCP", "CLS", "INP")):
        raise RuntimeError(f"Incomplete {route} sample: {list(metrics)}")
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("origin")
    parser.add_argument("vitals", type=Path)
    parser.add_argument("--rounds", type=int, default=3)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--measure-only", action="store_true")
    args = parser.parse_args()
    if args.rounds < 1 or urlsplit(args.origin).hostname not in ("localhost", "127.0.0.1"):
        parser.error("Expected positive rounds and a local origin")
    budgets = {} if args.measure_only else json.loads(Path(__file__).with_name("route-budgets.json").read_text())
    failures = set()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"),
            args=["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"])
        report = {"browser": browser.version, "runs": []}
        for route in ("library", "profile", "cinema"):
            for _ in range(args.rounds):
                context = browser.new_context(service_workers="block", viewport={"width":1440, "height":900})
                context.add_init_script(args.vitals.read_text() + "\n;" + METRICS)
                for cache in ("cold", "warm"):
                    page = context.new_page()
                    row = measure(page, args.origin.rstrip("/"), route)
                    page.close()
                    report["runs"].append(dict(route=route, cache=cache, **row))
                    print(route, cache, {k:v for k,v in row.items() if k != "waterfall"}, flush=True)
                    if row["hlsRequests"]:
                        failures.add((route, "premature HLS"))
                    if not args.measure_only:
                        for metric, ceiling in budgets[route][cache].items():
                            if row[metric] > ceiling:
                                failures.add((route, cache, metric))
                context.close()
        browser.close()
    args.output.write_text(json.dumps(report, indent=2) + "\n")
    if failures:
        raise SystemExit(f"Route regressions: {sorted(failures)}")


if __name__ == "__main__":
    main()
