export type InstallerMode = 'install' | 'update' | 'uninstall';

export type InstallerLocale = 'pt-BR' | 'en' | 'ja';

export type InstallerPhase =
  | 'idle'
  | 'preparing'
  | 'closing_app'
  | 'extracting'
  | 'shortcuts'
  | 'registering'
  | 'removing_files'
  | 'cleaning_data'
  | 'complete'
  | 'error';

export interface ParsedInstallerArgs {
  mode: InstallerMode;
  silent: boolean;
  passive: boolean;
  autoRelaunch: boolean;
  customDir: string | null;
  locale: InstallerLocale | null;
}

export interface InstallerContext {
  version: string;
  arch: string;
  mode: InstallerMode;
  silent: boolean;
  passive: boolean;
  autoRelaunch: boolean;
  defaultInstallDir: string;
  installedVersion: string | null;
  payloadBytes: number;
  isTauriNative: boolean;
}

export interface InstallerProgressEvent {
  phase: InstallerPhase;
  percent: number;
  detail?: string;
}

export type PathValidationErrorCode =
  | 'empty'
  | 'invalid_drive'
  | 'root_only'
  | 'traversal'
  | 'illegal_chars'
  | 'too_long';

export interface PathValidationResult {
  ok: boolean;
  normalized: string;
  errorCode: PathValidationErrorCode | null;
}

export const DEFAULT_WINDOWS_INSTALL_DIR = '%LOCALAPPDATA%\\Programs\\REPLAY';

export function normalizeInstallerLocale(raw: string | null | undefined): InstallerLocale | null {
  if (!raw) return null;
  const lower = raw.trim().toLowerCase();
  if (lower === 'pt' || lower === 'pt-br' || lower === 'pt_br') return 'pt-BR';
  if (lower === 'en' || lower.startsWith('en-') || lower.startsWith('en_')) return 'en';
  if (lower === 'ja' || lower === 'jp' || lower.startsWith('ja-') || lower.startsWith('ja_')) return 'ja';
  return null;
}

export function detectInstallerLocale(browserLang?: string | null): InstallerLocale {
  return normalizeInstallerLocale(browserLang) ?? 'pt-BR';
}

/**
 * Parses Windows installer CLI arguments, including Tauri v2 updater flags
 * (`/P /UPDATE /R` for passive updates and `/S` for silent updates) and
 * `--uninstall` (invoked by Windows Settings -> Installed Apps).
 */
export function parseInstallerArgs(args: readonly string[]): ParsedInstallerArgs {
  let mode: InstallerMode = 'install';
  let silent = false;
  let passive = false;
  let autoRelaunch = false;
  let customDir: string | null = null;
  let locale: InstallerLocale | null = null;

  for (let i = 0; i < args.length; i += 1) {
    const raw = (args[i] ?? '').trim();
    if (!raw) continue;
    const upper = raw.toUpperCase();

    if (upper === '/S' || upper === '--SILENT' || upper === '-S') {
      silent = true;
      continue;
    }
    if (upper === '/P' || upper === '--PASSIVE' || upper === '-P') {
      passive = true;
      continue;
    }
    if (upper === '/UPDATE' || upper === '--UPDATE') {
      mode = 'update';
      continue;
    }
    if (upper === '/R' || upper === '--RELAUNCH') {
      autoRelaunch = true;
      continue;
    }
    if (upper === '--UNINSTALL' || upper === '/UNINSTALL' || upper === '/U') {
      mode = 'uninstall';
      continue;
    }
    if (upper.startsWith('/D=')) {
      const value = raw.slice(3).trim().replace(/^"(.*)"$/, '$1');
      if (value) customDir = value;
      continue;
    }
    if (upper === '--DIR' && i + 1 < args.length) {
      const next = (args[i + 1] ?? '').trim().replace(/^"(.*)"$/, '$1');
      if (next) customDir = next;
      i += 1;
      continue;
    }
    if (upper.startsWith('--DIR=')) {
      const value = raw.slice(6).trim().replace(/^"(.*)"$/, '$1');
      if (value) customDir = value;
      continue;
    }
    if (upper === '--LANG' && i + 1 < args.length) {
      locale = normalizeInstallerLocale(args[i + 1]);
      i += 1;
      continue;
    }
    if (upper.startsWith('--LANG=')) {
      locale = normalizeInstallerLocale(raw.slice(7));
      continue;
    }
  }

  return {
    mode,
    silent,
    passive,
    autoRelaunch,
    customDir,
    locale,
  };
}

export interface ParsedInstallerQuery {
  mode: InstallerMode | null;
  theme: 'light' | 'dark' | null;
  locale: InstallerLocale | null;
}

export function parseInstallerQuery(search: string): ParsedInstallerQuery {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const rawMode = (params.get('mode') ?? '').trim().toLowerCase();
  const mode: InstallerMode | null =
    rawMode === 'install' || rawMode === 'update' || rawMode === 'uninstall'
      ? rawMode
      : null;

  const rawTheme = (params.get('theme') ?? '').trim().toLowerCase();
  const theme: 'light' | 'dark' | null =
    rawTheme === 'light' || rawTheme === 'dark' ? rawTheme : null;

  const locale = normalizeInstallerLocale(params.get('lang'));

  return { mode, theme, locale };
}

/**
 * Validates and normalizes a Windows installation folder path.
 * Accepts either an absolute Windows drive path (`C:\Users\...\REPLAY`)
 * or an environment-prefixed user path (`%LOCALAPPDATA%\Programs\REPLAY`).
 */
export function validateWindowsInstallPath(rawPath: string): PathValidationResult {
  const trimmed = rawPath.trim().replace(/\//g, '\\').replace(/\\+$/, '');
  if (!trimmed) {
    return { ok: false, normalized: '', errorCode: 'empty' };
  }
  if (trimmed.length > 220) {
    return { ok: false, normalized: trimmed, errorCode: 'too_long' };
  }

  const isDrivePath = /^[A-Za-z]:(?:\\|$)/.test(trimmed);
  const isEnvPath = /^%[A-Za-z_][A-Za-z0-9_]*%\\/.test(trimmed);

  if (!isDrivePath && !isEnvPath) {
    return { ok: false, normalized: trimmed, errorCode: 'invalid_drive' };
  }

  // Reject bare drive root like "C:" or "C:\"
  if (isDrivePath && /^[A-Za-z]:\\?$/.test(trimmed)) {
    return { ok: false, normalized: trimmed, errorCode: 'root_only' };
  }

  const tail = isDrivePath ? trimmed.slice(2) : trimmed.replace(/^%[A-Za-z_][A-Za-z0-9_]*%/, '');
  const segments = tail.split('\\').filter((segment) => segment.length > 0);
  if (segments.length === 0) {
    return { ok: false, normalized: trimmed, errorCode: 'root_only' };
  }

  for (const segment of segments) {
    if (segment === '.' || segment === '..') {
      return { ok: false, normalized: trimmed, errorCode: 'traversal' };
    }
    // Windows forbids < > : " / \ | ? * and ASCII control characters
    if (/[<>:"|?*\x00-\x1f]/.test(segment)) {
      return { ok: false, normalized: trimmed, errorCode: 'illegal_chars' };
    }
  }

  const prefix = isDrivePath ? `${trimmed[0].toUpperCase()}:` : trimmed.slice(0, trimmed.indexOf('\\'));
  const normalized = `${prefix}\\${segments.join('\\')}`;

  return { ok: true, normalized, errorCode: null };
}

export function getInstallSteps(mode: InstallerMode): InstallerPhase[] {
  if (mode === 'update') {
    return ['closing_app', 'extracting', 'registering'];
  }
  if (mode === 'uninstall') {
    return ['closing_app', 'removing_files', 'cleaning_data'];
  }
  return ['preparing', 'extracting', 'shortcuts', 'registering'];
}

export function getStepStatus(
  stepPhase: InstallerPhase,
  currentPhase: InstallerPhase,
  mode: InstallerMode
): 'done' | 'active' | 'pending' {
  if (currentPhase === 'complete') return 'done';
  if (currentPhase === 'idle' || currentPhase === 'error') return 'pending';

  const steps = getInstallSteps(mode);
  const stepIndex = steps.indexOf(stepPhase);
  const currentIndex = steps.indexOf(currentPhase);

  if (stepIndex === -1 || currentIndex === -1) return 'pending';
  if (stepIndex < currentIndex) return 'done';
  if (stepIndex === currentIndex) return 'active';
  return 'pending';
}

export function formatBytes(bytes: number, locale: InstallerLocale = 'pt-BR'): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return locale === 'pt-BR' ? '0 MB' : '0 MB';
  }
  const units = ['B', 'KB', 'MB', 'GB'] as const;
  let value = bytes;
  let unitIdx = 0;
  while (value >= 1024 && unitIdx < units.length - 1) {
    value /= 1024;
    unitIdx += 1;
  }
  const formatted =
    unitIdx === 0
      ? String(Math.round(value))
      : value.toLocaleString(locale, {
          minimumFractionDigits: value < 10 ? 1 : 0,
          maximumFractionDigits: 1,
        });
  return `${formatted} ${units[unitIdx]}`;
}

export interface InstallerCopy {
  windowTitle: string;
  installHeading: string;
  updateHeading: string;
  uninstallHeading: string;
  installingHeading: string;
  updatingHeading: string;
  uninstallingHeading: string;
  installDoneHeading: string;
  updateDoneHeading: string;
  uninstallDoneHeading: string;
  errorHeading: string;
  metaLocalInstall: string;
  metaArch: string;
  desktopShortcutLabel: string;
  desktopShortcutHint: string;
  launchAfterLabel: string;
  launchAfterHint: string;
  installFolderLabel: string;
  chooseFolder: string;
  installCta: string;
  noAdminFootnote: string;
  uninstallIntro: string;
  removeDataLabel: string;
  removeDataHint: string;
  cancel: string;
  uninstallCta: string;
  launchAppCta: string;
  closeCta: string;
  retryCta: string;
  installDoneBody: string;
  updateDoneBody: string;
  uninstallDoneBody: string;
  updatePassiveSubtitle: string;
  previewBarLabel: string;
  previewModeInstall: string;
  previewModeUpdate: string;
  previewModeUninstall: string;
  previewReplay: string;
  minimizeAria: string;
  closeAria: string;
  themeLightAria: string;
  themeDarkAria: string;
  summaryAppLabel: string;
  summaryShortcutLabel: string;
  summaryShortcutAdded: string;
  summaryRegistryLabel: string;
  summaryRegistryAdded: string;
  phases: Record<InstallerPhase, string>;
  pathErrors: Record<PathValidationErrorCode, string>;
}

export const INSTALLER_COPY: Record<InstallerLocale, InstallerCopy> = {
  'pt-BR': {
    windowTitle: 'Instalador do REPLAY',
    installHeading: 'Instalar o REPLAY',
    updateHeading: 'Atualizar o REPLAY',
    uninstallHeading: 'Desinstalar o REPLAY',
    installingHeading: 'Instalando o REPLAY',
    updatingHeading: 'Atualizando o REPLAY',
    uninstallingHeading: 'Desinstalando o REPLAY',
    installDoneHeading: 'REPLAY pronto para uso',
    updateDoneHeading: 'REPLAY atualizado',
    uninstallDoneHeading: 'REPLAY desinstalado',
    errorHeading: 'Não foi possível concluir',
    metaLocalInstall: 'Instalação local',
    metaArch: 'Windows 64-bit',
    desktopShortcutLabel: 'Atalho na Área de Trabalho',
    desktopShortcutHint: 'Acesso rápido além do Menu Iniciar',
    launchAfterLabel: 'Abrir o REPLAY ao concluir',
    launchAfterHint: 'Inicia sua biblioteca automaticamente',
    installFolderLabel: 'Pasta de instalação',
    chooseFolder: 'Escolher',
    installCta: 'Instalar REPLAY',
    noAdminFootnote: 'Sem permissões de administrador',
    uninstallIntro:
      'O aplicativo REPLAY e seus atalhos do Windows serão removidos deste computador.',
    removeDataLabel: 'Remover biblioteca local e preferências',
    removeDataHint: 'Mantenha desativado para preservar seus dados se reinstalar depois.',
    cancel: 'Cancelar',
    uninstallCta: 'Desinstalar',
    launchAppCta: 'Abrir o REPLAY',
    closeCta: 'Fechar',
    retryCta: 'Tentar novamente',
    installDoneBody: 'Instalado em',
    updateDoneBody: 'Sua biblioteca e preferências foram mantidas intactas.',
    uninstallDoneBody: 'O REPLAY foi removido com segurança deste computador.',
    updatePassiveSubtitle: 'Aplicando atualização em segundo plano…',
    previewBarLabel: 'Prévia do instalador',
    previewModeInstall: 'Instalar',
    previewModeUpdate: 'Atualização',
    previewModeUninstall: 'Desinstalar',
    previewReplay: 'Testar novamente',
    minimizeAria: 'Minimizar janela',
    closeAria: 'Fechar instalador',
    themeLightAria: 'Alternar para tema claro',
    themeDarkAria: 'Alternar para tema escuro',
    summaryAppLabel: 'Versão instalada',
    summaryShortcutLabel: 'Atalhos do Windows',
    summaryShortcutAdded: 'Menu Iniciar e Área de Trabalho',
    summaryRegistryLabel: 'Aplicativos do Windows',
    summaryRegistryAdded: 'Desinstalador nativo registrado',
    phases: {
      idle: 'Pronto',
      preparing: 'Verificando integridade do pacote',
      closing_app: 'Encerrando instâncias abertas do REPLAY',
      extracting: 'Extraindo aplicativo para a pasta escolhida',
      shortcuts: 'Criando atalhos no Menu Iniciar e Área de Trabalho',
      registering: 'Registrando aplicativo nos Aplicativos do Windows',
      removing_files: 'Removendo arquivos do aplicativo e atalhos',
      cleaning_data: 'Atualizando registro do Windows',
      complete: 'Concluído',
      error: 'Erro na operação',
    },
    pathErrors: {
      empty: 'Informe uma pasta de destino para instalar o REPLAY.',
      invalid_drive: 'Use um caminho do Windows como C:\\Users\\... ou %LOCALAPPDATA%\\Programs\\REPLAY.',
      root_only: 'Escolha uma subpasta dentro da unidade, não a raiz do disco.',
      traversal: 'O caminho não pode conter referências relativas (..).',
      illegal_chars: 'O caminho contém caracteres não permitidos pelo Windows.',
      too_long: 'O caminho escolhido é longo demais para o Windows.',
    },
  },
  en: {
    windowTitle: 'REPLAY Installer',
    installHeading: 'Install REPLAY',
    updateHeading: 'Update REPLAY',
    uninstallHeading: 'Uninstall REPLAY',
    installingHeading: 'Installing REPLAY',
    updatingHeading: 'Updating REPLAY',
    uninstallingHeading: 'Uninstalling REPLAY',
    installDoneHeading: 'REPLAY is ready',
    updateDoneHeading: 'REPLAY updated',
    uninstallDoneHeading: 'REPLAY uninstalled',
    errorHeading: 'Could not complete setup',
    metaLocalInstall: 'Per-user install',
    metaArch: 'Windows 64-bit',
    desktopShortcutLabel: 'Desktop shortcut',
    desktopShortcutHint: 'Quick access alongside Start Menu',
    launchAfterLabel: 'Launch REPLAY when finished',
    launchAfterHint: 'Opens your library automatically',
    installFolderLabel: 'Install location',
    chooseFolder: 'Browse',
    installCta: 'Install REPLAY',
    noAdminFootnote: 'No administrator prompt required',
    uninstallIntro:
      'The REPLAY application and its Windows shortcuts will be removed from this PC.',
    removeDataLabel: 'Also remove local library and preferences',
    removeDataHint: 'Leave off to keep your saved library if you reinstall later.',
    cancel: 'Cancel',
    uninstallCta: 'Uninstall',
    launchAppCta: 'Open REPLAY',
    closeCta: 'Close',
    retryCta: 'Try again',
    installDoneBody: 'Installed to',
    updateDoneBody: 'Your library and preferences were preserved.',
    uninstallDoneBody: 'REPLAY has been cleanly removed from this PC.',
    updatePassiveSubtitle: 'Applying update seamlessly…',
    previewBarLabel: 'Installer preview',
    previewModeInstall: 'Install',
    previewModeUpdate: 'Update',
    previewModeUninstall: 'Uninstall',
    previewReplay: 'Replay flow',
    minimizeAria: 'Minimize window',
    closeAria: 'Close installer',
    themeLightAria: 'Switch to light appearance',
    themeDarkAria: 'Switch to dark appearance',
    summaryAppLabel: 'Installed version',
    summaryShortcutLabel: 'Windows shortcuts',
    summaryShortcutAdded: 'Start Menu & Desktop',
    summaryRegistryLabel: 'Windows Installed Apps',
    summaryRegistryAdded: 'Native uninstaller registered',
    phases: {
      idle: 'Ready',
      preparing: 'Verifying package integrity',
      closing_app: 'Closing running REPLAY instances',
      extracting: 'Extracting application files',
      shortcuts: 'Creating Start Menu and Desktop shortcuts',
      registering: 'Registering in Windows Installed Apps',
      removing_files: 'Removing application files and shortcuts',
      cleaning_data: 'Updating Windows uninstall registry',
      complete: 'Complete',
      error: 'Setup error',
    },
    pathErrors: {
      empty: 'Enter a destination folder to install REPLAY.',
      invalid_drive: 'Use a Windows path like C:\\Users\\... or %LOCALAPPDATA%\\Programs\\REPLAY.',
      root_only: 'Choose a subfolder inside the drive rather than the drive root.',
      traversal: 'Install path cannot contain relative (..) segments.',
      illegal_chars: 'Install path contains characters not allowed on Windows.',
      too_long: 'Install path is too long for Windows.',
    },
  },
  ja: {
    windowTitle: 'REPLAY インストーラー',
    installHeading: 'REPLAY をインストール',
    updateHeading: 'REPLAY をアップデート',
    uninstallHeading: 'REPLAY をアンインストール',
    installingHeading: 'REPLAY をインストール中',
    updatingHeading: 'REPLAY をアップデート中',
    uninstallingHeading: 'REPLAY をアンインストール中',
    installDoneHeading: 'REPLAY の準備が整いました',
    updateDoneHeading: 'REPLAY をアップデートしました',
    uninstallDoneHeading: 'REPLAY をアンインストールしました',
    errorHeading: 'セットアップを完了できませんでした',
    metaLocalInstall: 'ユーザー専用インストール',
    metaArch: 'Windows 64-bit',
    desktopShortcutLabel: 'デスクトップにショートカットを作成',
    desktopShortcutHint: 'スタートメニューに加えて素早く起動',
    launchAfterLabel: '完了後に REPLAY を起動',
    launchAfterHint: 'ライブラリを自動的に開きます',
    installFolderLabel: 'インストール先フォルダ',
    chooseFolder: '参照',
    installCta: 'REPLAY をインストール',
    noAdminFootnote: '管理者権限は不要です',
    uninstallIntro:
      'REPLAY 本体および Windows のショートカットをこの PC から削除します。',
    removeDataLabel: 'ローカルライブラリと設定も削除する',
    removeDataHint: 'オフのままにすると、再インストール時にデータを引き継げます。',
    cancel: 'キャンセル',
    uninstallCta: 'アンインストール',
    launchAppCta: 'REPLAY を開く',
    closeCta: '閉じる',
    retryCta: '再試行',
    installDoneBody: 'インストール先',
    updateDoneBody: 'ライブラリと設定はそのまま保持されました。',
    uninstallDoneBody: 'REPLAY はこの PC から安全に削除されました。',
    updatePassiveSubtitle: 'アップデートを適用しています…',
    previewBarLabel: 'インストーラープレビュー',
    previewModeInstall: 'インストール',
    previewModeUpdate: 'アップデート',
    previewModeUninstall: 'アンインストール',
    previewReplay: 'もう一度試す',
    minimizeAria: 'ウィンドウを最小化',
    closeAria: 'インストーラーを閉じる',
    themeLightAria: 'ライト外観に切り替え',
    themeDarkAria: 'ダーク外観に切り替え',
    summaryAppLabel: 'バージョン',
    summaryShortcutLabel: 'ショートカット',
    summaryShortcutAdded: 'スタートメニュー・デスクトップ',
    summaryRegistryLabel: 'Windows アプリ一覧',
    summaryRegistryAdded: 'アンインストーラー登録済み',
    phases: {
      idle: '準備完了',
      preparing: 'パッケージの整合性を確認中',
      closing_app: '実行中の REPLAY を終了中',
      extracting: 'アプリケーションファイルを展開中',
      shortcuts: 'スタートメニューとデスクトップのショートカットを作成中',
      registering: 'Windows アプリ一覧へ登録中',
      removing_files: 'アプリケーションとショートカットを削除中',
      cleaning_data: 'Windows 登録情報をクリーンアップ中',
      complete: '完了',
      error: 'エラー',
    },
    pathErrors: {
      empty: 'インストール先フォルダを入力してください。',
      invalid_drive: 'C:\\Users\\... または %LOCALAPPDATA%\\Programs\\REPLAY 形式で指定してください。',
      root_only: 'ドライブのルートではなくサブフォルダを指定してください。',
      traversal: '相対パス（..）は使用できません。',
      illegal_chars: 'Windows で使用できない文字が含まれています。',
      too_long: 'パスが長すぎます。',
    },
  },
};
