import { useEffect, useRef, useState } from 'react';
import { Button } from '@/src/components/ui/button';
import { downloadEpisode, slotKey, type Saved } from '@/src/lib/offline-episode';

export function OfflineEpisode({ scope, token, video, locale, play }: {
  scope: string; token: string | null; video: {id: string; name: string; mimeType?: string | null} | null;
  locale: string; play: (file: File) => void;
}) {
  const [key, setKey] = useState('');
  const [saved, setSaved] = useState<Saved | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const current = useRef<AbortController | null>(null);
  const label = (en: string, pt: string, ja: string) => locale === 'pt-BR' ? pt : locale === 'ja' ? ja : en;
  useEffect(() => {
    let disposed = false;
    void slotKey(JSON.parse(scope)).then(k => {
      if (disposed) return;
      setKey(k);
      setSaved(JSON.parse(localStorage.getItem(k) ?? 'null'));
    }).catch(() => setFailed(true));
    return () => { disposed = true; current.current?.abort(); };
  }, [scope, token]);

  const run = async (action: 'save' | 'remove' | 'play') => {
    if (current.current) return;
    const task = new AbortController();
    current.current = task;
    setBusy(true);
    setFailed(false);
    try {
      const root = await navigator.storage.getDirectory();
      if (action === 'remove') {
        await root.removeEntry(key).catch(e => { if (e.name !== 'NotFoundError') throw e; });
        localStorage.removeItem(key);
        setSaved(null);
      } else if (action === 'play' && saved) {
        const file = await (await root.getFileHandle(key)).getFile();
        if (file.size !== saved.size) throw Error('incomplete');
        if (!task.signal.aborted) play(new File([file], saved.name, { type: 'video/mp4' }));
      } else if (token && (saved || video)) {
        await downloadEpisode(key, (saved ?? video)!, token, saved, task.signal, setSaved);
      }
    } catch {
      if (!task.signal.aborted) setFailed(true);
    } finally {
      current.current = null;
      setBusy(false);
    }
  };
  if (!key || (!saved && (!token || video?.mimeType !== 'video/mp4'))) return null;
  const ready = saved && saved.bytes === saved.size;
  return <div className="flex flex-wrap items-center gap-2 text-xs">
    {saved && <span title={saved.name} className="max-w-32 truncate">{saved.name}</span>}
    {saved && <span>{Math.floor(saved.bytes / 1048576)} MiB · {Math.floor(100 * saved.bytes / saved.size)}%</span>}
    {busy ? <Button size="sm" variant="secondary" onClick={() => current.current?.abort()}>
      {label('Pause', 'Pausar', '一時停止')}</Button> :
      <Button size="sm" variant="secondary" disabled={!ready && !token} onClick={() => void run(ready ? 'play' : 'save')}>
        {ready ? label('Play offline','Assistir offline','オフライン再生') : saved ? label('Resume','Retomar','再開') : label('Download','Baixar','ダウンロード')}
      </Button>}
    {saved && !busy && <Button size="sm" variant="ghost" onClick={() => void run('remove')}>
      {label('Remove','Remover','削除')}</Button>}
    {failed && <span role="alert">{label('Check Drive and free space.','Verifique o Drive e o espaço livre.','ドライブと空き容量を確認してください。')}</span>}
  </div>;
}
