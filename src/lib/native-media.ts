import { shouldUseDesktopGoogleHandoff } from './desktop-auth';
import type { DriveStreamSession } from './google-drive';

export function nativeMediaEnabled() {
  return import.meta.env.VITE_NATIVE_MEDIA === '1' && shouldUseDesktopGoogleHandoff();
}

// One Cinema surface per app. Serialize setup so a slow response for a previous
// episode cannot replace the current listener. The signed ticket still supplies
// track metadata, subtitles, transcoding and a recovery source.
let setup = Promise.resolve();
export async function withNativeMedia(
  ticket: Promise<DriveStreamSession>,
  input: { id: string; token: string; account?: string; profile?: string; mime?: string },
  signal: AbortSignal
) {
  if (!nativeMediaEnabled() || !input.account || !input.profile || input.mime !== 'video/mp4') {
    return ticket;
  }
  let url: string | undefined;
  const open = setup.then(async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    if (signal.aborted) return;
    url = await invoke<string>('open_media', { ...input });
    const close = () => { void invoke('close_media', { url }).catch(() => undefined); };
    if (signal.aborted) close();
    else signal.addEventListener('abort', close, { once: true });
  }).catch(() => undefined);
  setup = open;
  const [session] = await Promise.all([ticket, open]);
  return url && !signal.aborted
    ? { ...session, streamUrl: url, recoveryUrl: session.streamUrl }
    : session;
}
