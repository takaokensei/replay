import { shouldUseDesktopGoogleHandoff } from './desktop-auth';
import { GoogleDriveAuthExpiredError, type DriveStreamSession } from './google-drive';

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
  signal: AbortSignal,
  onDirect: (session: DriveStreamSession) => void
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
  return startDirect(ticket, open.then(() => url), signal, onDirect);
}

export function resumeAfterNativeError(pending: number | null, element: number, last: number) {
  return pending ?? (Number.isFinite(element) && element > 0 ? element : last);
}

export async function startDirect(
  ticket: Promise<DriveStreamSession>,
  open: Promise<string | undefined>,
  signal: AbortSignal,
  onDirect: (session: DriveStreamSession) => void
): Promise<DriveStreamSession & { recoveryUrl?: string }> {
  // Observe rejection immediately while the Rust reader verifies Drive metadata.
  const result = ticket.then(session => ({ session }), error => ({ error }));
  const url = await open;
  signal.throwIfAborted();
  if (!url) return ticket;
  const direct = { streamUrl: url, probeUrl: '', subtitleBaseUrl: '', thumbBaseUrl: '' };
  const first = await Promise.race([result, Promise.resolve(null)]);
  if (!first) onDirect(direct);
  const settled = first ?? await result;
  signal.throwIfAborted();
  if ('error' in settled) {
    if (settled.error instanceof GoogleDriveAuthExpiredError) throw settled.error;
    return direct;
  }
  return { ...settled.session, streamUrl: url, recoveryUrl: settled.session.streamUrl };
}
