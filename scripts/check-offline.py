"""Run against a local Vite dev server with Chromium and Playwright.

Mount the download controls with synthetic Drive responses. Keep OPFS, storage
estimates, file reads and network state real. No account or Tauri bridge needed.
"""
import re
import shutil
import sys
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


def mount_fixture(route):
    # Use the app's optimized React modules so the renderer shares its hooks.
    source = route.fetch().text()
    client = re.search(r'"([^"]*/react-dom_client\.js[^"]*)"', source)[1]
    react = client.replace("react-dom_client", "react")
    route.fulfill(content_type="application/javascript", body=f"""
import client from "{client}";
import React from "{react}";
import {{ OfflineEpisode }} from '/src/components/OfflineEpisode.tsx';
import {{ slotKey }} from '/src/lib/offline-episode.ts';
import '/src/index.css';
const root = client.createRoot(document.getElementById('root'));
const key = await slotKey(['account','profile','series']);
window.seed = async () => {{
  const dir = await navigator.storage.getDirectory();
  const writer = await (await dir.getFileHandle(key, {{create:true}})).createWritable();
  await writer.write(new Uint8Array(1048576));
  await writer.close();
  localStorage.setItem(key, JSON.stringify({{
    id:'one', name:'Episode 1.mp4', version:'1', size:1048576, bytes:1048576
  }}));
}};
window.show = (online = true, profile = 'profile') => {{
  const scope = JSON.stringify(['account',profile,'series']);
  root.render(React.createElement('main', {{
    style:{{margin:'auto',width:620,color:'var(--text-primary)',background:'var(--bg-surface)'}}
  }}, React.createElement(OfflineEpisode, {{
    key:scope, scope, token:online ? 'fixture' : null, locale:'pt-BR',
    video:online ? {{id:'two',name:'Episode 2.mp4',mimeType:'video/mp4'}} : null,
    play:async file => window.played = (await file.arrayBuffer()).byteLength
  }})));
}};
""")


def check(page, url, captures):
    ranges = []
    revoked = False

    def drive(route):
        if revoked:
            route.fulfill(status=403)
            return
        if "alt=media" not in route.request.url:
            route.fulfill(json={"version": "1", "capabilities": {"canDownload": True},
                                "size": 4194314, "mimeType": "video/mp4"})
            return
        part = route.request.headers["range"].split("=")[1]
        start, end = map(int, part.split("-"))
        ranges.append(start)
        if len(ranges) == 2:
            route.abort()
            return
        route.fulfill(status=206, body=bytes(end - start + 1), headers={
            "Access-Control-Expose-Headers": "Content-Range",
            "Content-Range": f"bytes {part}/4194314",
        })

    page.route("**/src/main.tsx*", mount_fixture)
    page.route("https://www.googleapis.com/**", drive)
    page.goto(url, wait_until="domcontentloaded")
    page.wait_for_function("!!window.show")
    page.evaluate("async () => { await seed(); show() }")
    play = page.get_by_text("Assistir offline")
    expect(play).to_be_visible()
    page.get_by_text("Baixar").click()
    resume = page.get_by_text("Retomar")
    resume.focus()
    resume.press("Enter")
    expect(play).to_have_count(2, timeout=20000)
    assert ranges == [0, 4194304, 4194304], ranges
    if captures:
        captures.mkdir(parents=True, exist_ok=True)
        for theme in ["light", "dark"]:
            page.evaluate("theme => document.documentElement.className = theme", theme)
            for w, h in [(1024, 768), (1440, 900)]:
                page.set_viewport_size({"width": w, "height": h})
                page.screenshot(path=captures / f"offline-{theme}-{w}.png")

    page.reload(wait_until="domcontentloaded")
    page.wait_for_function("!!window.show")
    page.context.set_offline(True)
    page.evaluate("show(false)")
    sizes = []
    for index in range(2):
        play.nth(index).click()
        page.wait_for_function("!!window.played")
        sizes.append(page.evaluate("window.played"))
        page.evaluate("window.played = 0")
    assert sorted(sizes) == [1048576, 4194314], sizes
    page.evaluate("show(false, 'other')")
    expect(play).to_have_count(0)
    page.evaluate("show(false)")
    # A denial observed online must survive re-entry without a connection.
    page.context.set_offline(False)
    revoked = True
    page.evaluate("show()")
    denied = page.get_by_role("alert")
    episode = page.get_by_role("group", name="Episode 2.mp4")
    episode.get_by_text("Assistir offline").click()
    expect(denied).to_contain_text("acesso negado")
    page.context.set_offline(True)
    page.evaluate("show(false, 'other')")
    expect(play).to_have_count(0)
    page.evaluate("show(false)")
    episode.get_by_text("Assistir offline").click()
    expect(denied).to_contain_text("acesso negado")
    assert page.evaluate("window.played") == 0
    episode.get_by_text("Remover").click()
    expect(play).to_have_count(1)
    print("Resume offsets", ranges, "offline bytes", sizes, "profile isolation, denial and removal passed")


if __name__ == "__main__":
    if len(sys.argv) not in (2, 3) or urlsplit(sys.argv[1]).hostname not in ("localhost", "127.0.0.1"):
        raise SystemExit("Usage: python3 scripts/check-offline.py LOCAL_VITE_URL [CAPTURE_DIR]")
    with sync_playwright() as runtime:
        browser = runtime.chromium.launch(executable_path=shutil.which("chromium"))
        check(browser.new_page(reduced_motion="reduce"), sys.argv[1],
              Path(sys.argv[2]) if len(sys.argv) == 3 else None)
        browser.close()
