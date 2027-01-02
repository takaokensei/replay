import { detectAppPlatform, isTauriRuntime, type AppPlatform } from './api';

export interface DesktopGoogleAuthFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
}

export interface DesktopGoogleAuthRequest {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  state: string;
  includeDrive: boolean;
  locale: string;
}

export interface DesktopGoogleAuthTokens {
  idToken?: string | null;
  accessToken?: string | null;
}

export function shouldUseDesktopGoogleHandoff(opts?: {
  isTauri?: boolean;
  platform?: AppPlatform;
}): boolean {
  const runningTauri = opts?.isTauri ?? isTauriRuntime();
  if (!runningTauri) return false;
  const platform = opts?.platform ?? detectAppPlatform({ isTauri: runningTauri });
  return (
    platform === 'tauri-windows' ||
    platform === 'tauri-macos' ||
    platform === 'tauri-linux'
  );
}

export function generateDesktopAuthNonce(byteLength = 24): string {
  const bytes = new Uint8Array(byteLength);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function buildDesktopGoogleAuthRequest(
  config: DesktopGoogleAuthFirebaseConfig,
  opts: {
    includeDrive: boolean;
    locale?: string;
    state?: string;
  }
): DesktopGoogleAuthRequest {
  const apiKey = config.apiKey.trim();
  const authDomain = config.authDomain.trim();
  const projectId = config.projectId.trim();
  const appId = config.appId.trim();

  if (!apiKey || !authDomain || !projectId || !appId) {
    throw new Error('Configuração do Firebase incompleta para login desktop.');
  }

  return {
    apiKey,
    authDomain,
    projectId,
    appId,
    state: opts.state?.trim() || generateDesktopAuthNonce(),
    includeDrive: Boolean(opts.includeDrive),
    locale: opts.locale?.trim() || 'pt-BR',
  };
}

export function isDesktopAuthCancelledError(error: unknown): boolean {
  const raw =
    typeof error === 'string'
      ? error
      : error instanceof Error
        ? error.message
        : '';
  const normalized = raw.trim().toLowerCase();
  return normalized === 'cancelled' || normalized.includes('cancelled');
}

export async function invokeDesktopGoogleAuthHandoff(
  request: DesktopGoogleAuthRequest
): Promise<DesktopGoogleAuthTokens> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<DesktopGoogleAuthTokens>('desktop_google_auth_handoff', {
    request,
  });
}

export function describeSignInError(locale: string, expired: boolean, mobile: boolean): string {
  const messages = mobile
    ? ['Use REPLAY in your browser to sign in with Google, or continue offline.',
       'Para entrar com o Google, abra o REPLAY no navegador ou continue offline.',
       'ブラウザで REPLAY にログインするか、オフラインで続けてください。']
    : expired
      ? ['Sign-in timed out. Start again and finish in your browser.',
         'O login expirou. Tente novamente e conclua no navegador.',
         'ログインがタイムアウトしました。ブラウザで再度お試しください。']
      : ['Google sign-in failed. Check your connection and try again.',
         'Não foi possível entrar com o Google. Confira a conexão e tente novamente.',
         'Google にログインできませんでした。接続を確認して再試行してください。'];
  return messages[locale.startsWith('pt') ? 1 : locale.startsWith('ja') ? 2 : 0];
}
