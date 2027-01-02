// Shared by the bundled loopback page and React. Never echo provider details.
export function describeGoogleError(locale: string, error: unknown, drive: boolean, desktop: boolean): string {
  const copy = (en: string, pt: string, ja: string) =>
    locale.startsWith('pt') ? pt : locale.startsWith('ja') ? ja : en;
  const code = typeof error === 'object' && error && 'code' in error ? error.code : error;
  switch (code) {
    case 'auth/unauthorized-domain':
      return desktop
        ? copy('Google sign-in is not configured for localhost. Contact REPLAY support.',
            'O login com Google não está configurado para localhost. Contate o suporte do REPLAY.',
            'localhost での Google ログインが設定されていません。REPLAY サポートにお問い合わせください。')
        : copy('Google sign-in is not enabled for this site.', 'O login com Google não está autorizado neste site.', 'このサイトでは Google ログインが許可されていません。');
    case 'auth/operation-not-allowed':
      return copy('Google sign-in is disabled for REPLAY.', 'O login com Google está desativado no REPLAY.', 'REPLAY での Google ログインが無効になっています。');
    case 'auth/popup-blocked':
      return copy('Allow pop-ups and try again.', 'Permita pop-ups e tente novamente.', 'ポップアップを許可して再試行してください。');
    case 'auth/network-request-failed':
      return copy('Could not reach Google. Check your connection and try again.', 'Não foi possível acessar o Google. Confira a conexão e tente novamente.', 'Google に接続できません。接続を確認して再試行してください。');
    case 'auth/user-cancelled':
    case 'auth/drive-denied':
    case 'access_denied':
      if (drive) return copy('Drive read access was not granted. Reconnect and allow read access.', 'A leitura do Drive não foi autorizada. Reconecte e permita a leitura.', 'Google ドライブの読み取りが許可されていません。再接続して読み取りを許可してください。');
      // Without a Drive request, declining consent cancels sign-in.
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
    case 'cancelled':
      return copy('Sign-in cancelled. You can try again.', 'Login cancelado. Você pode tentar novamente.', 'ログインをキャンセルしました。もう一度お試しいただけます。');
    case 'timeout':
    case 'auth/timeout':
      return copy('Sign-in timed out. Start again from REPLAY.', 'O login expirou. Inicie novamente pelo REPLAY.', 'ログインがタイムアウトしました。REPLAY で再度お試しください。');
    case 'auth/user-mismatch':
      return copy('Choose the Google account signed in to REPLAY.', 'Escolha a conta Google conectada ao REPLAY.', 'REPLAY にログイン中の Google アカウントを選択してください。');
    case 'auth/invalid-credential':
    case 'auth/invalid-user-token':
    case 'auth/user-token-expired':
    case 'auth/credential-expired':
      return copy('Your credentials expired or are invalid. Sign in again.', 'Suas credenciais expiraram ou são inválidas. Entre novamente.', '認証情報が無効か期限切れです。再度ログインしてください。');
    case 'auth/drive-unavailable':
      return copy('Drive is unavailable. Try again later.', 'O Drive está indisponível. Tente mais tarde.', 'Google ドライブを利用できません。後でもう一度お試しください。');
    default:
      return copy('Google sign-in failed. Please try again.', 'Falha ao entrar com o Google. Tente novamente.', 'Google ログインに失敗しました。再試行してください。');
  }
}

// Google can return an access token even when granular Drive consent was declined.
// Request just the resource kind, without account details or any files.
export async function verifyDriveAccess(token: string | null, request = fetch): Promise<void> {
  if (!token) throw { code: 'auth/drive-denied' };
  let response: Response;
  try {
    response = await request('https://www.googleapis.com/drive/v3/about?fields=kind', {
      headers: { Authorization: 'Bearer ' + token },
      redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw { code: 'auth/network-request-failed' };
  }
  if (response.ok) return;
  if (response.status === 401) throw { code: 'auth/user-token-expired' };
  if (response.status === 403) {
    const body = await response.json().catch(() => null);
    if (body?.error?.errors?.some?.((e: { reason: string }) => e.reason === 'insufficientPermissions') ||
        body?.error?.details?.some?.((e: { reason: string }) => e.reason === 'ACCESS_TOKEN_SCOPE_INSUFFICIENT')) {
      throw { code: 'auth/drive-denied' };
    }
  }
  throw { code: 'auth/drive-unavailable' };
}
