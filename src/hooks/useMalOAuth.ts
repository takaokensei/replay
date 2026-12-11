import { useCallback, useEffect, useRef, useState } from 'react';
import { buildApiUrl } from '@/src/lib/api';
import type { GameFormInput } from '@/src/lib/games-logic';

export interface MalOAuthStatus {
  configured: boolean;
  connected: boolean;
  username: string | null;
  picture: string | null;
  redirectUri: string;
}

export interface MalOAuthSyncResult {
  games: GameFormInput[];
  completionDates: Record<string, string>;
  totalFound: number;
  datedCount: number;
  username: string;
}

export function isTrustedOAuthOrigin(origin: string): boolean {
  return origin === window.location.origin;
}

export function useMalOAuth() {
  const [status, setStatus] = useState<MalOAuthStatus>({
    configured: false,
    connected: false,
    username: null,
    picture: null,
    redirectUri:
      typeof window !== 'undefined'
        ? `${window.location.origin}/auth/mal/callback`
        : '/auth/mal/callback',
  });
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const onConnectedCallbackRef = useRef<(() => void) | null>(null);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const refreshStatus = useCallback(async (): Promise<MalOAuthStatus | null> => {
    try {
      const res = await fetch(buildApiUrl('/api/auth/mal/status'), {
        credentials: 'include',
      });
      if (!res.ok) return null;
      const data = (await res.json()) as Partial<MalOAuthStatus>;
      const next: MalOAuthStatus = {
        configured: Boolean(data.configured),
        connected: Boolean(data.connected),
        username: typeof data.username === 'string' ? data.username : null,
        picture: typeof data.picture === 'string' ? data.picture : null,
        redirectUri:
          typeof data.redirectUri === 'string' && data.redirectUri
            ? data.redirectUri
            : `${window.location.origin}/auth/mal/callback`,
      };
      setStatus(next);
      return next;
    } catch {
      return null;
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      if (!popupRef.current || event.source !== popupRef.current) return;

      if (event.data?.type === 'MAL_OAUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setError(null);
        void refreshStatus().then((fresh) => {
          if (fresh?.connected) {
            onConnectedCallbackRef.current?.();
          }
          onConnectedCallbackRef.current = null;
        });
      } else if (event.data?.type === 'MAL_OAUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setError(
          typeof event.data.error === 'string'
            ? event.data.error
            : 'MyAnimeList authentication failed.'
        );
        onConnectedCallbackRef.current = null;
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, [refreshStatus, stopPolling]);

  const connect = useCallback(
    async (options?: { onConnected?: () => void; popupBlockedMessage?: string }) => {
      setError(null);
      setConnecting(true);
      onConnectedCallbackRef.current = options?.onConnected ?? null;

      try {
        const res = await fetch(buildApiUrl('/api/auth/mal/url'), {
          credentials: 'include',
        });
        const data = (await res.json().catch(() => ({}))) as {
          url?: string;
          error?: string;
        };
        if (!res.ok || !data.url) {
          throw new Error(data.error || 'Unable to start MyAnimeList sign-in.');
        }

        const popup = window.open(
          data.url,
          'replay_mal_oauth',
          'width=600,height=720,resizable=yes,scrollbars=yes'
        );
        if (!popup) {
          setConnecting(false);
          onConnectedCallbackRef.current = null;
          setError(
            options?.popupBlockedMessage ||
              'Please allow popups for this site to connect MyAnimeList.'
          );
          return false;
        }

        popupRef.current = popup;
        stopPolling();
        pollTimerRef.current = window.setInterval(async () => {
          if (!popup.closed) return;
          stopPolling();
          popupRef.current = null;
          setConnecting(false);
          const fresh = await refreshStatus();
          if (fresh?.connected) {
            onConnectedCallbackRef.current?.();
          }
          onConnectedCallbackRef.current = null;
        }, 500);

        return true;
      } catch (err) {
        setConnecting(false);
        onConnectedCallbackRef.current = null;
        setError(err instanceof Error ? err.message : 'OAuth error');
        return false;
      }
    },
    [refreshStatus, stopPolling]
  );

  const disconnect = useCallback(async () => {
    try {
      await fetch(buildApiUrl('/api/auth/mal/logout'), {
        method: 'POST',
        credentials: 'include',
      });
    } finally {
      await refreshStatus();
    }
  }, [refreshStatus]);

  const syncAuthenticatedList = useCallback(async (): Promise<MalOAuthSyncResult> => {
    const res = await fetch(buildApiUrl('/api/auth/mal/sync'), {
      method: 'POST',
      credentials: 'include',
    });
    const data = (await res.json().catch(() => ({}))) as Partial<MalOAuthSyncResult> & {
      error?: string;
    };
    if (!res.ok) {
      if (res.status === 401) {
        await refreshStatus();
      }
      throw new Error(data.error || 'Failed to sync MyAnimeList.');
    }
    return {
      games: Array.isArray(data.games) ? data.games : [],
      completionDates:
        data.completionDates && typeof data.completionDates === 'object'
          ? data.completionDates
          : {},
      totalFound: typeof data.totalFound === 'number' ? data.totalFound : 0,
      datedCount: typeof data.datedCount === 'number' ? data.datedCount : 0,
      username: typeof data.username === 'string' ? data.username : status.username || '',
    };
  }, [refreshStatus, status.username]);

  return {
    status,
    loadingStatus,
    connecting,
    error,
    clearError: () => setError(null),
    refreshStatus,
    connect,
    disconnect,
    syncAuthenticatedList,
  };
}
