"""Exercise the real UI against a synthetic Tauri IPC transport, without credentials."""
import shutil
import sys
from playwright.sync_api import sync_playwright, expect

fixture = """
window.calls = [];
window.__TAURI_INTERNALS__ = {
  metadata: {currentWindow:{label:'main'},currentWebview:{label:'main'}},
  transformCallback:()=>1,
  invoke:async(cmd,args)=>{
    window.calls.push(cmd);
    if (cmd === 'check_desktop_update') {
      if (window.emptyFeed) return null;
      return {rid:10,version:args.preview?'1.5.0-preview.1':'1.5.0',
        currentVersion:'1.4.1',body:'Playback improvements',rawJson:{}};
    }
    if (cmd === 'plugin:updater|download') {
      if (window.interrupt) throw new Error('connection interrupted');
      return 11;
    }
    return null;
  }
};
"""

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=shutil.which('chromium'))
    for url in sys.argv[1:]:
        page = browser.new_page(viewport=dict(width=1024, height=768))
        errors = []
        page.on('pageerror', lambda error: errors.append(error))
        page.add_init_script(fixture)
        page.goto(url)
        page.get_by_test_id('onboarding-skip-button').click()
        page.wait_for_function("calls.includes('plugin:updater|download')")
        assert not page.evaluate("calls.includes('plugin:updater|install')")
        page.keyboard.press('Control+,')
        settings = page.get_by_test_id('system-settings-dialog')
        expect(settings.get_by_text('Ready to restart', exact=False)).to_be_visible()
        settings.get_by_role('checkbox', name='Check automatically').uncheck()
        expect(settings.get_by_role('checkbox', name='Download in the background')).to_be_disabled()
        settings.get_by_role('combobox').select_option('preview')
        page.evaluate('window.interrupt = true')
        settings.get_by_role('button', name='Check now').click()
        expect(page.get_by_text('REPLAY 1.5.0-preview.1 is available')).to_be_visible()
        page.get_by_role('button', name='Download', exact=True).click()
        expect(page.get_by_text('Connection interrupted.', exact=False)).to_be_visible()
        page.evaluate('window.emptyFeed = true')
        page.get_by_role('button', name='Try Again').click()
        expect(page.get_by_text('REPLAY is up to date')).to_be_visible()
        page.keyboard.press('Escape')
        page.wait_for_timeout(500)
        page.evaluate('window.emptyFeed = window.interrupt = false')
        settings.get_by_role('button', name='Check now').click()
        page.get_by_role('button', name='Download', exact=True).click()
        page.get_by_role('button', name='Update & Restart').click()
        page.wait_for_function("calls.includes('plugin:process|restart')")
        assert page.evaluate("calls.filter(c=>c==='plugin:updater|install').length") == 1
        assert not errors, errors
        print(url, 'background, deferral, channel reset, interruption, retry, no update, install passed')
        page.close()
    browser.close()
