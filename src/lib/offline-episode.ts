// One explicitly selected episode per series. The origin-private file never
// contains a credential. Revalidate Drive version and permissions on resume.
export type Saved = { id: string; name: string; version: string; size: number; bytes: number };

export async function slotKey(scope: string[]) {
  if (scope.some(part => !part)) throw Error('scope');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(scope)));
  return 'episode-' + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

export function verifyRange(response: Response, start: number, end: number, size: number) {
  if (response.status !== 206 ||
      response.headers.get('Content-Range') !== `bytes ${start}-${end}/${size}`) throw Error('range');
}

export async function downloadEpisode(key: string, item: Pick<Saved, 'id' | 'name'>, token: string,
  previous: Saved | null, signal: AbortSignal, update: (item: Saved) => void) {
  if (!/^[a-zA-Z0-9_-]+$/.test(item.id)) throw Error('id');
  const url = 'https://www.googleapis.com/drive/v3/files/' + item.id + '?supportsAllDrives=true';
  const headers = { Authorization: 'Bearer ' + token };
  const metadata = async () => {
    const res = await fetch(url + '&fields=size,version,mimeType,trashed,capabilities(canDownload)', {
      headers, signal, cache: 'no-store', redirect: 'error',
    });
    if (!res.ok) throw Error('permission');
    const meta = await res.json();
    const size = Number(meta.size);
    if (!meta.capabilities?.canDownload || meta.trashed || meta.mimeType !== 'video/mp4' ||
        !meta.version || !Number.isSafeInteger(size) || size < 1) throw Error('unavailable');
    return { size, version: String(meta.version) };
  };
  const { size, version } = await metadata();
  if (previous && (previous.id !== item.id || previous.version !== version || previous.size !== size)) throw Error('changed');
  const root = await navigator.storage.getDirectory();
  const file = await root.getFileHandle(key, { create: true });
  let bytes = previous?.bytes ?? 0;
  if ((await file.getFile()).size !== bytes) bytes = 0;
  const { quota, usage } = await navigator.storage.estimate();
  if (quota && quota - (usage ?? 0) < size) throw Error('space');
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
    if ((await metadata()).version !== version) throw Error('changed');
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
