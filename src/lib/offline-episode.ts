export type Saved = { id: string; name: string; version: string; size: number; bytes: number; blocked?: boolean };

export async function slotKey(scope: string[]) {
  if (scope.length !== 3 || scope.some(part => !part)) throw Error('scope');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(scope)));
  return 'episode-' + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

export function verifyRange(response: Response, start: number, end: number, size: number) {
  if (response.status !== 206 ||
      response.headers.get('Content-Range') !== `bytes ${start}-${end}/${size}`) throw Error('range');
}

export function episodeKey(scope: string, id: string) {
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw Error('id');
  return scope + '.' + id;
}

// The original single download stays in its existing slot, even when partial.
// Never take a file path from the JSON payload.
export function listDownloads(scope: string, storage: Record<string, string>) {
  const items: (Saved & { key: string })[] = [];
  for (const key of Object.keys(storage)) {
    if (key !== scope && !key.startsWith(scope + '.')) continue;
    try {
      const item: Saved = JSON.parse(storage[key]);
      if (typeof item.id !== 'string' || typeof item.version !== 'string' ||
          typeof item.name !== 'string' || !Number.isSafeInteger(item.bytes) ||
          !Number.isSafeInteger(item.size) || item.size < 1 || item.bytes < 0 || item.bytes > item.size) continue;
      const expected = episodeKey(scope, item.id);
      if (key === scope || key === expected) items.push({ ...item, key });
    } catch { /* One invalid record must not hide other downloads. */ }
  }
  return items;
}

export type Connection = { saveData?: boolean; effectiveType?: string; downlink?: number };

export function canPrepareNext(bufferSeconds: number, online: boolean, connection?: Connection) {
  return online && bufferSeconds >= 20 && !connection?.saveData &&
    (!connection?.effectiveType || connection.effectiveType === '4g') &&
    (connection?.downlink === undefined || connection.downlink >= 5);
}

function driveSource(id: string, token: string, signal: AbortSignal) {
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw Error('id');
  const url = 'https://www.googleapis.com/drive/v3/files/' + id + '?supportsAllDrives=true';
  const headers = { Authorization: 'Bearer ' + token };
  const metadata = async () => {
    const res = await fetch(url + '&fields=size,version,mimeType,trashed,capabilities(canDownload)', {
      headers, signal, cache: 'no-store', redirect: 'error',
    });
    if (res.status === 403 || res.status === 404) throw Error('denied');
    if (!res.ok) throw Error(res.status === 401 ? 'permission' : 'network');
    const meta = await res.json();
    const size = Number(meta.size);
    if (!meta.capabilities?.canDownload || meta.trashed || meta.mimeType !== 'video/mp4' ||
        !meta.version || !Number.isSafeInteger(size) || size < 1) throw Error('unavailable');
    return { size, version: String(meta.version) };
  };
  return { url, headers, metadata };
}

export async function verifyDriveCopy(item: Saved, token: string, signal: AbortSignal) {
  const meta = await driveSource(item.id, token, signal).metadata();
  if (meta.version !== item.version || meta.size !== item.size) throw Error('changed');
}

export async function downloadEpisode(key: string, item: Pick<Saved, 'id' | 'name'>, token: string,
  previous: Saved | null, signal: AbortSignal, update: (item: Saved) => void) {
  const { url, headers, metadata } = driveSource(item.id, token, signal);
  const { size, version } = await metadata();
  if (previous && (previous.id !== item.id || previous.version !== version || previous.size !== size)) throw Error('changed');
  const root = await navigator.storage.getDirectory();
  const { quota, usage } = await navigator.storage.estimate?.() ?? {};
  // OPFS stages a second copy until close(), also when resuming.
  if (quota && quota - (usage ?? 0) < size) throw Error('space');
  const file = await root.getFileHandle(key, { create: true });
  let bytes = previous?.bytes ?? 0;
  if ((await file.getFile()).size !== bytes) bytes = 0;
  const persist = () => {
    const state = { id: item.id, name: item.name, size, version, bytes };
    localStorage.setItem(key, JSON.stringify(state));
    update(state);
  };
  persist();
  const writer = await file.createWritable({ keepExistingData: bytes > 0 });
  let committed = bytes;
  try {
    await writer.seek(bytes);
    while (bytes < size) {
      const end = Math.min(size, bytes + 4 * 1024 * 1024) - 1;
      const res = await fetch(url + '&alt=media', {
        signal, headers: { ...headers, Range: `bytes=${bytes}-${end}` }, redirect: 'error', cache: 'no-store',
      });
      verifyRange(res, bytes, end, size);
      const body = await res.arrayBuffer();
      if (body.byteLength !== end - bytes + 1) throw Error('incomplete');
      await writer.write(body);
      bytes = end + 1;
      if (bytes < size) update({ id: item.id, name: item.name, size, version, bytes });
    }
    await verifyDriveCopy({ id:item.id, name:item.name, version, size, bytes }, token, signal);
    await writer.close();
    committed = bytes;
  } catch (error) {
    if (bytes < size && bytes > committed) {
      await writer.close();
      committed = bytes;
    } else await writer.abort().catch(() => {});
    throw error;
  } finally {
    bytes = committed;
    persist();
  }
}
