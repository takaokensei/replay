import { useEffect, useRef, useState } from 'react';
import { Button } from '@/src/components/ui/button';
import {
  downloadEpisode, episodeKey, listDownloads, slotKey, verifyDriveCopy, type Connection, type Saved,
} from '@/src/lib/offline-episode';

type Entry = Saved & { key: string };
const formatSize = (bytes: number) => bytes >= 1073741824
  ? (bytes / 1073741824).toFixed(1) + ' GiB'
  : (bytes / 1048576).toFixed(1) + ' MiB';

export function OfflineEpisode({ scope, token, video, locale, play }: {
  scope: string; token: string | null; video: {id: string; name: string; mimeType?: string | null} | null;
  locale: string; play: (file: File) => void;
}) {
  const [prefix, setPrefix] = useState('');
  const [items, setItems] = useState<Entry[]>([]);
  const [free, setFree] = useState<number>();
  const [busy, setBusy] = useState('');
  const [failure, setFailure] = useState('');
  const current = useRef<AbortController | null>(null);
  const label = (en: string, pt: string, ja: string) => locale === 'pt-BR' ? pt : locale === 'ja' ? ja : en;

  useEffect(() => {
    let disposed = false;
    void slotKey(JSON.parse(scope)).then(key => {
      if (disposed) return;
      setPrefix(key);
      setItems(listDownloads(key, localStorage));
    }).catch(() => setFailure('storage'));
    return () => { disposed = true; current.current?.abort(); };
  }, [scope, token]);

  useEffect(() => {
    if (busy) return;
    let disposed = false;
    void navigator.storage.estimate?.().then(({ quota, usage }) => {
      if (!disposed && quota && usage !== undefined) setFree(Math.max(0, quota - usage));
    }).catch(() => {});
    return () => { disposed = true; };
  }, [busy]);

  const run = async (action: 'save' | 'remove' | 'play', saved?: Entry) => {
    const selected = saved ?? video;
    if (!selected || current.current) return;
    const task = new AbortController();
    current.current = task;
    // Respect a data-saver switch during an explicit download.
    const connection = (navigator as Navigator & { connection?: Connection & EventTarget }).connection;
    const pauseOnMetered = () => {
      if (connection?.saveData || connection?.effectiveType?.includes('2g')) task.abort();
    };
    const pauseOffline = () => task.abort();
    if (action === 'save') {
      connection?.addEventListener('change', pauseOnMetered);
      window.addEventListener('offline', pauseOffline);
    }
    setFailure('');
    try {
      const key = saved?.key ?? episodeKey(prefix, selected.id);
      setBusy(selected.id);
      const root = await navigator.storage.getDirectory();
      task.signal.throwIfAborted();
      if (action === 'remove') {
        await root.removeEntry(key).catch(e => { if (e.name !== 'NotFoundError') throw e; });
        localStorage.removeItem(key);
      } else if (action === 'play' && saved) {
        if (navigator.onLine) {
          if (!token) throw Error('permission');
          await verifyDriveCopy(saved, token, task.signal);
          if (saved.blocked) localStorage.setItem(key, JSON.stringify({ ...saved, blocked: false }));
        } else if (saved.blocked) throw Error('unavailable');
        const file = await (await root.getFileHandle(key)).getFile();
        if (file.size !== saved.size) throw Error('incomplete');
        if (!task.signal.aborted) play(new File([file], saved.name, { type: 'video/mp4' }));
      } else if (token) {
        await downloadEpisode(key, selected, token, saved ?? null, task.signal, state => {
          setItems(prev => [{ ...state, key }, ...prev.filter(item => item.key !== key)]);
        });
      }
    } catch (e) {
      if (!task.signal.aborted) {
        const reason = e instanceof Error ? e.message : 'storage';
        setFailure(reason);
        if (saved && ['changed', 'unavailable', 'denied'].includes(reason)) {
          localStorage.setItem(saved.key, JSON.stringify({ ...saved, blocked: true }));
        }
      }
    } finally {
      connection?.removeEventListener('change', pauseOnMetered);
      window.removeEventListener('offline', pauseOffline);
      current.current = null;
      setBusy('');
      setItems(listDownloads(prefix, localStorage));
    }
  };

  const offer = token && video?.mimeType === 'video/mp4' && !items.some(item => item.id === video.id);
  if (failure === 'storage') return <p role="alert" className="px-5 py-3 text-xs">
    {label('Storage unavailable.', 'Armazenamento indisponível.', 'ストレージを利用できません。')}
  </p>;
  if (!prefix || (!items.length && !offer)) return null;
  const pause = <Button size="sm" onClick={() => current.current?.abort()}>
    {label('Pause', 'Pausar', '一時停止')}</Button>;
  return <section className="w-full min-w-0 shrink-0 px-5 sm:px-6 py-3 max-h-44 overflow-y-auto space-y-2 text-xs" aria-label={label('Downloads','Downloads','ダウンロード')}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span>{label('Downloads','Downloads','ダウンロード')} · {formatSize(items.reduce((sum, item) => sum + item.bytes, 0))}
        {free !== undefined && <> · {formatSize(free)} {label('available','disponíveis','利用可能')}</>}</span>
      {offer && (busy === video.id ? pause :
        <Button size="sm" title={video.name} disabled={!!busy} onClick={() => void run('save')}>
          {label('Download','Baixar','ダウンロード')} <span className="max-w-36 truncate">{video.name}</span>
        </Button>)}
    </div>
    {failure && <p role="alert">{failure === 'permission'
      ? label('Reconnect Drive to continue.', 'Reconecte o Drive para continuar.', 'ドライブを再接続してください。')
      : ['changed','unavailable','denied'].includes(failure)
        ? label('File changed or access denied.', 'Arquivo alterado ou acesso negado.', 'ファイルが変更されたか、アクセスが拒否されました。')
        : label('Check Drive and free space.','Verifique o Drive e o espaço livre.','ドライブと空き容量を確認してください。')}</p>}
    {items.map(item => {
      const ready = item.bytes === item.size;
      return <div key={item.key} className="flex flex-wrap items-center gap-2" role="group" aria-label={item.name}>
        <span className="flex-1 min-w-24 truncate" title={item.name}>{item.name}</span>
        <span className="tabular-nums">{formatSize(item.bytes)} · {Math.floor(100 * item.bytes / item.size)}%</span>
        {busy === item.id && !ready ? pause :
          <Button size="sm" disabled={!!busy || (!ready && !token)} onClick={() => void run(ready ? 'play' : 'save', item)}>
            {ready ? label('Play offline','Assistir offline','オフライン再生') : label('Resume','Retomar','再開')}
          </Button>}
        <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => void run('remove', item)}>
          {ready ? label('Remove','Remover','削除') : label('Cancel','Cancelar','キャンセル')}
        </Button>
      </div>;
    })}
  </section>;
}
