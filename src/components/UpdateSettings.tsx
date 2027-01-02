import type { useAppUpdater } from '@/src/hooks/useAppUpdater';
import { useI18n } from '@/src/hooks/useI18n';
import { Button } from './ui/button';

export function UpdateSettings({ updater }: { updater: ReturnType<typeof useAppUpdater> }) {
  const { t: { updater: copy }, locale } = useI18n();
  const { preferences, changePreferences, lastCheck, status, availableUpdate } = updater;
  const busy = ['checking', 'downloading', 'installing'].includes(status);
  return (
    <fieldset className="space-y-3 px-4 py-3 text-[13px]">
      <label className="flex items-center justify-between gap-3">
        {copy.channel}
        <select className="rounded-lg bg-[var(--bg-subtle)] px-2 py-1" disabled={busy}
          value={preferences.preview ? 'preview' : 'stable'}
          onChange={e => changePreferences({ preview: e.target.value === 'preview' })}>
          <option value="stable">{copy.stable}</option>
          <option value="preview">{copy.preview}</option>
        </select>
      </label>
      {(['automatic', 'background'] as const).map(key =>
        <label key={key} className="flex items-center justify-between gap-3">
          {copy[key]}
          <input type="checkbox" className="size-4 accent-[var(--accent)]"
            disabled={busy || (key === 'background' && !preferences.automatic)}
            checked={preferences[key]} onChange={e => changePreferences({ [key]: e.target.checked })} />
        </label>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[12px] text-[var(--text-secondary)]" role="status">
          {copy.last} · {lastCheck ? new Date(lastCheck).toLocaleString(locale) : copy.never}
          {status === 'downloading' && ' · ' + updater.downloadProgress.percent + '%'}
          {status === 'ready' && ' · ' + copy.titleReady}
        </span>
        <Button type="button" size="sm" variant="secondary" disabled={status === 'checking' || status === 'installing'}
          onClick={() => availableUpdate ? updater.setDialogOpen(true) : void updater.checkForUpdates({manual:true})}>
          {availableUpdate ? copy.details : copy.check}
        </Button>
      </div>
    </fieldset>
  );
}
