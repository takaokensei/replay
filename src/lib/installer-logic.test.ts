import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_WINDOWS_INSTALL_DIR,
  detectInstallerLocale,
  formatBytes,
  getInstallSteps,
  getStepStatus,
  parseInstallerArgs,
  parseInstallerQuery,
  validateWindowsInstallPath,
} from './installer-logic.ts';

describe('parseInstallerArgs', () => {
  it('defaults to interactive install mode when no arguments are passed', () => {
    const parsed = parseInstallerArgs([]);
    assert.equal(parsed.mode, 'install');
    assert.equal(parsed.silent, false);
    assert.equal(parsed.passive, false);
    assert.equal(parsed.autoRelaunch, false);
    assert.equal(parsed.customDir, null);
    assert.equal(parsed.locale, null);
  });

  it('parses Tauri updater passive Windows flags (/P /UPDATE /R)', () => {
    const parsed = parseInstallerArgs(['/P', '/UPDATE', '/R']);
    assert.equal(parsed.mode, 'update');
    assert.equal(parsed.passive, true);
    assert.equal(parsed.silent, false);
    assert.equal(parsed.autoRelaunch, true);
  });

  it('parses silent update flags case-insensitively with custom install directory', () => {
    const parsed = parseInstallerArgs(['/s', '/update', '/D="D:\\Apps\\REPLAY"', '--lang=en']);
    assert.equal(parsed.mode, 'update');
    assert.equal(parsed.silent, true);
    assert.equal(parsed.customDir, 'D:\\Apps\\REPLAY');
    assert.equal(parsed.locale, 'en');
  });

  it('parses Windows Settings uninstall invocation (--uninstall)', () => {
    const parsed = parseInstallerArgs(['--uninstall', '--dir', 'C:\\Users\\Takao\\AppData\\Local\\Programs\\REPLAY']);
    assert.equal(parsed.mode, 'uninstall');
    assert.equal(parsed.customDir, 'C:\\Users\\Takao\\AppData\\Local\\Programs\\REPLAY');
  });
});

describe('parseInstallerQuery', () => {
  it('extracts mode, theme, and locale from preview URL query', () => {
    const parsed = parseInstallerQuery('?mode=uninstall&theme=light&lang=ja');
    assert.equal(parsed.mode, 'uninstall');
    assert.equal(parsed.theme, 'light');
    assert.equal(parsed.locale, 'ja');
  });

  it('returns nulls for unknown query parameters', () => {
    const parsed = parseInstallerQuery('?mode=unknown&theme=neon&lang=fr');
    assert.equal(parsed.mode, null);
    assert.equal(parsed.theme, null);
    assert.equal(parsed.locale, null);
  });
});

describe('validateWindowsInstallPath', () => {
  it('accepts default %LOCALAPPDATA% path and normalizes slashes', () => {
    const res = validateWindowsInstallPath(DEFAULT_WINDOWS_INSTALL_DIR);
    assert.equal(res.ok, true);
    assert.equal(res.normalized, '%LOCALAPPDATA%\\Programs\\REPLAY');
    assert.equal(res.errorCode, null);
  });

  it('accepts drive letter path and normalizes uppercase drive + backslashes', () => {
    const res = validateWindowsInstallPath('d:/Games/REPLAY/');
    assert.equal(res.ok, true);
    assert.equal(res.normalized, 'D:\\Games\\REPLAY');
  });

  it('rejects empty path, bare root drive, traversal, and illegal Windows characters', () => {
    assert.equal(validateWindowsInstallPath('   ').errorCode, 'empty');
    assert.equal(validateWindowsInstallPath('C:\\').errorCode, 'root_only');
    assert.equal(validateWindowsInstallPath('C:\\Apps\\..\\REPLAY').errorCode, 'traversal');
    assert.equal(validateWindowsInstallPath('C:\\Apps\\REPLAY*').errorCode, 'illegal_chars');
    assert.equal(validateWindowsInstallPath('/usr/local/replay').errorCode, 'invalid_drive');
  });
});

describe('installer phases & formatting', () => {
  it('tracks step statuses accurately across install, update, and uninstall modes', () => {
    assert.deepEqual(getInstallSteps('install'), ['preparing', 'extracting', 'shortcuts', 'registering']);
    assert.equal(getStepStatus('preparing', 'extracting', 'install'), 'done');
    assert.equal(getStepStatus('extracting', 'extracting', 'install'), 'active');
    assert.equal(getStepStatus('shortcuts', 'extracting', 'install'), 'pending');
    assert.equal(getStepStatus('registering', 'complete', 'install'), 'done');
    assert.equal(getStepStatus('removing_files', 'cleaning_data', 'uninstall'), 'done');
  });

  it('formats payload byte sizes cleanly and detects supported locales', () => {
    assert.equal(formatBytes(48 * 1024 * 1024, 'en'), '48 MB');
    assert.equal(formatBytes(1536 * 1024, 'en'), '1.5 MB');
    assert.equal(detectInstallerLocale('pt-BR'), 'pt-BR');
    assert.equal(detectInstallerLocale('en-US'), 'en');
    assert.equal(detectInstallerLocale('ja-JP'), 'ja');
    assert.equal(detectInstallerLocale('de-DE'), 'pt-BR');
  });
});
