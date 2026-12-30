// Standalone loopback page. Never persist the Google session in the browser.
import { initializeApp } from '@firebase/app';
import {
  initializeAuth, inMemoryPersistence, browserPopupRedirectResolver,
  GoogleAuthProvider, signInWithPopup,
} from '@firebase/auth';

const cfg = JSON.parse(document.getElementById('replay-auth-cfg')!.textContent!);
const button = document.querySelector<HTMLButtonElement>('#signin-btn')!;
const cancel = document.querySelector<HTMLButtonElement>('#cancel-btn')!;
const status = document.getElementById('status')!;
const lang = document.documentElement.lang;
const copy = (en: string, pt: string, ja: string) =>
  lang.startsWith('pt') ? pt : lang.startsWith('ja') ? ja : en;
let closed = false;

function showError(message: string) {
  status.className = 'status error';
  status.textContent = message;
}

async function finish(payload: { error: string } | { idToken?: string; accessToken?: string }) {
  if (closed) return;
  closed = true;
  button.disabled = cancel.disabled = true;
  try {
    const response = await fetch('/callback', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ state: cfg.state, ...payload }),
    });
    if (!response.ok) throw new Error();
    document.getElementById('actions')!.style.display = 'none';
    document.getElementById('title')!.textContent = 'error' in payload
      ? copy('Sign-in cancelled', 'Login cancelado', 'ログインをキャンセルしました')
      : copy('Return to REPLAY', 'Volte ao REPLAY', 'REPLAY に戻る');
    document.getElementById('subtitle')!.textContent =
      copy('You can close this tab.', 'Você já pode fechar esta aba.', 'このタブを閉じてください。');
    status.textContent = '';
  } catch {
    showError(copy('Return to REPLAY and start sign-in again.', 'Volte ao REPLAY e inicie o login novamente.', 'REPLAY に戻って再度ログインしてください。'));
  }
}

cancel.onclick = () => void finish({ error: 'cancelled' });
// Closing the tab must release the desktop sign-in attempt before its timeout.
window.addEventListener('pagehide', () => {
  if (closed) return;
  closed = true;
  navigator.sendBeacon('/callback', new Blob([
    JSON.stringify({ state: cfg.state, error: 'cancelled' }),
  ], { type: 'application/json' }));
});
const auth = initializeAuth(initializeApp(cfg.firebaseConfig), {
  persistence: inMemoryPersistence, popupRedirectResolver: browserPopupRedirectResolver,
});
const provider = new GoogleAuthProvider();
if (cfg.includeDrive) provider.addScope('https://www.googleapis.com/auth/drive.readonly');
provider.setCustomParameters({ prompt: 'select_account' });
button.disabled = false;
button.onclick = async () => {
  if (closed) return;
  button.disabled = true;
  status.className = 'status';
  status.textContent = cfg.copy.signing;
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.idToken && !credential?.accessToken) throw new Error();
    await finish({ idToken: credential.idToken, accessToken: credential.accessToken });
  } catch (error) {
    if (closed) return;
    button.disabled = false;
    const code = (error as { code?: string })?.code;
    if (code === 'auth/popup-closed-by-user') status.textContent = '';
    else if (code === 'auth/popup-blocked') showError(copy('Allow pop-ups and try again.', 'Permita pop-ups e tente novamente.', 'ポップアップを許可して再試行してください。'));
    else showError(copy('Could not connect to Google. Check your connection and try again.', 'Não foi possível conectar ao Google. Confira a conexão e tente novamente.', 'Google に接続できません。接続を確認して再試行してください。'));
  }
};
