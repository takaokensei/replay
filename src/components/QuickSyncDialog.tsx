import { useState } from 'react';
import { Check, Copy, Loader2, LogOut, RefreshCw } from 'lucide-react';
import { useI18n } from '@/src/hooks/useI18n';
import type { useMalOAuth } from '@/src/hooks/useMalOAuth';
import type { QuickSyncProvider } from '@/src/hooks/useQuickSync';
import { Button } from '@/src/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/src/components/ui/dialog';

interface QuickSyncDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  provider: QuickSyncProvider;
  onProviderChange: (provider: QuickSyncProvider) => void;
  username: string;
  onUsernameChange: (username: string) => void;
  busy: boolean;
  error: string | null;
  onClearError: () => void;
  onSetError: (message: string) => void;
  malOAuth: ReturnType<typeof useMalOAuth>;
  onConnectMalOAuth: () => Promise<void> | void;
  onRunMalOAuthSync: () => Promise<void> | void;
  onRunQuickSync: () => Promise<void> | void;
}

export function QuickSyncDialog({
  open,
  onOpenChange,
  provider,
  onProviderChange,
  username,
  onUsernameChange,
  busy,
  error,
  onClearError,
  onSetError,
  malOAuth,
  onConnectMalOAuth,
  onRunMalOAuthSync,
  onRunQuickSync,
}: QuickSyncDialogProps) {
  const { locale, t, format } = useI18n();
  const [copiedMalRedirect, setCopiedMalRedirect] = useState(false);

  const handleCopyRedirect = () => {
    void navigator.clipboard
      ?.writeText(malOAuth.status.redirectUri)
      .then(() => {
        setCopiedMalRedirect(true);
        window.setTimeout(() => setCopiedMalRedirect(false), 1800);
      });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!busy) onOpenChange(nextOpen);
      }}
    >
      <DialogContent className="max-w-[448px]">
        <DialogHeader>
          <DialogTitle>{t.quickSync.title}</DialogTitle>
          <DialogDescription>{t.quickSync.subtitle}</DialogDescription>
        </DialogHeader>

        <div className="mt-4 space-y-4">
          <div className="grid grid-cols-2 gap-1.5 rounded-[10px] bg-[var(--bg-subtle)] p-1">
            {(['mal', 'anilist'] as const).map((prov) => (
              <button
                key={prov}
                type="button"
                onClick={() => {
                  onProviderChange(prov);
                  onClearError();
                  malOAuth.clearError();
                }}
                className={`h-8 rounded-[8px] text-[12.5px] font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                  provider === prov
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {prov === 'mal' ? 'MyAnimeList' : 'AniList'}
              </button>
            ))}
          </div>

          {/* Official MyAnimeList OAuth 2.0 (PKCE) section for real completion dates */}
          {provider === 'mal' && (
            <div
              data-testid="mal-oauth-panel"
              className="rounded-xl bg-[var(--bg-subtle)]/70 p-3.5 space-y-3"
            >
              {malOAuth.status.connected ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                        {format(t.quickSync.malConnectedAs, {
                          username: malOAuth.status.username || 'MyAnimeList',
                        })}
                      </p>
                      <p className="text-[11.5px] text-[var(--text-tertiary)] truncate">
                        {locale === 'en'
                          ? 'Two-way sync active · REPLAY ↔ MAL'
                          : locale === 'ja'
                            ? '双方向同期が有効 · REPLAY ↔ MAL'
                            : 'Sincronização bidirecional ativa · REPLAY ↔ MAL'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void malOAuth.disconnect()}
                      disabled={busy}
                      data-testid="mal-oauth-disconnect-button"
                      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--danger)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    >
                      <LogOut className="h-3 w-3" strokeWidth={2} />
                      <span>{t.quickSync.malDisconnect}</span>
                    </button>
                  </div>
                  <Button
                    type="button"
                    variant="primary"
                    disabled={busy}
                    data-testid="mal-oauth-sync-button"
                    onClick={() => void onRunMalOAuthSync()}
                    className="w-full justify-center"
                  >
                    {busy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {busy
                        ? t.quickSync.syncing
                        : t.quickSync.malSyncOAuthButton}
                    </span>
                  </Button>
                </>
              ) : (
                <>
                  <p className="text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                    {t.quickSync.malOAuthDescription}
                  </p>
                  {malOAuth.status.configured ? (
                    <div className="space-y-2.5">
                      <Button
                        type="button"
                        variant="primary"
                        disabled={malOAuth.connecting || busy}
                        data-testid="mal-oauth-connect-button"
                        onClick={() => {
                          if (malOAuth.pendingAuthUrl) {
                            malOAuth.openPendingAuthPopup({
                              popupBlockedMessage: t.quickSync.malPopupBlocked,
                              onConnected: () => {
                                void onRunMalOAuthSync();
                              },
                              onError: (msg) => {
                                onSetError(msg);
                              },
                            });
                          } else {
                            void onConnectMalOAuth();
                          }
                        }}
                        className="w-full justify-center"
                      >
                        {malOAuth.connecting && (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        )}
                        <span>
                          {malOAuth.connecting
                            ? t.quickSync.malConnecting
                            : malOAuth.pendingAuthUrl
                              ? locale === 'pt-BR'
                                ? 'Abrir janela do MyAnimeList'
                                : 'Open MyAnimeList Window'
                              : t.quickSync.malConnectButton}
                        </span>
                      </Button>
                      <div className="space-y-1">
                        <p className="text-[11px] text-[var(--text-tertiary)]">
                          {locale === 'pt-BR'
                            ? 'Callback URL cadastrada no app MyAnimeList'
                            : locale === 'ja'
                              ? 'MyAnimeList アプリのリダイレクト URL'
                              : 'MyAnimeList App Redirect URL'}
                        </p>
                        <div className="flex items-center gap-1.5 rounded-lg bg-[var(--bg-surface)] px-2.5 py-1.5 border border-[var(--border-hairline)]">
                          <code className="min-w-0 flex-1 truncate text-[11px] text-[var(--text-tertiary)]">
                            {malOAuth.status.redirectUri}
                          </code>
                          <button
                            type="button"
                            data-testid="mal-copy-redirect-button"
                            onClick={handleCopyRedirect}
                            aria-label="Copy callback URL"
                            className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--bg-subtle)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                          >
                            {copiedMalRedirect ? (
                              <Check className="h-3 w-3" strokeWidth={2.2} />
                            ) : (
                              <Copy className="h-3 w-3" strokeWidth={2} />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-[12px] leading-relaxed text-[var(--text-tertiary)]">
                        {t.quickSync.malSetupHint}
                      </p>
                      <div className="flex items-center gap-1.5 rounded-lg bg-[var(--bg-surface)] px-2.5 py-1.5 border border-[var(--border-hairline)]">
                        <code className="min-w-0 flex-1 truncate text-[11px] text-[var(--text-secondary)]">
                          {malOAuth.status.redirectUri}
                        </code>
                        <button
                          type="button"
                          data-testid="mal-copy-redirect-button"
                          onClick={handleCopyRedirect}
                          aria-label="Copy callback URL"
                          className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--bg-subtle)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                        >
                          {copiedMalRedirect ? (
                            <Check className="h-3 w-3" strokeWidth={2.2} />
                          ) : (
                            <Copy className="h-3 w-3" strokeWidth={2} />
                          )}
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Public username sync (always available for AniList, and fallback for MAL) */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void onRunQuickSync();
            }}
            className="space-y-3 pt-1 border-t border-[var(--border-hairline)]"
          >
            <input
              type="text"
              value={username}
              onChange={(e) => onUsernameChange(e.target.value)}
              placeholder={t.quickSync.usernamePlaceholder}
              data-testid="quick-sync-username-input"
              className="h-10 w-full rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/30"
            />

            {(error || malOAuth.error) && (
              <p role="alert" className="text-[12.5px] text-[var(--danger)]">
                {error || malOAuth.error}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => onOpenChange(false)}
              >
                {t.library.cancel}
              </Button>
              <Button
                type="submit"
                variant={
                  provider === 'mal' && malOAuth.status.configured
                    ? 'secondary'
                    : 'primary'
                }
                disabled={busy || !username.trim()}
                data-testid="quick-sync-submit-button"
              >
                {busy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                <span>
                  {busy ? t.quickSync.syncing : t.quickSync.syncNow}
                </span>
              </Button>
            </div>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
}
