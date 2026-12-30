import { useEffect, useRef } from 'react';
import type { MediaType, SidebarCollection } from '@/src/lib/games-logic';
import {
  buildAppUrlSearch,
  decideHistoryWriteMode,
  getPrimaryViewSignature,
  parseAppUrlState,
  type AppUrlNavigationState,
} from '@/src/lib/url-state';

export interface UseAppUrlHistorySyncOptions {
  initialProfileOpen: boolean;
  initialItemId: number | null;
  activeMediaType: MediaType;
  activeCollection: SidebarCollection;
  selectedGameId: number | null;
  profileOpen: boolean;
  onPopStateNavigate: (parsed: AppUrlNavigationState) => void;
}

/**
 * Keeps URL query parameters and browser Back/Forward history (`popstate`)
 * cleanly synchronized with REPLAY's primary navigation state.
 */
export function useAppUrlHistorySync({
  initialProfileOpen,
  initialItemId,
  activeMediaType,
  activeCollection,
  selectedGameId,
  profileOpen,
  onPopStateNavigate,
}: UseAppUrlHistorySyncOptions): void {
  const isPopstateSyncRef = useRef(false);
  const hasMountedUrlSyncRef = useRef(false);
  const prevPrimaryViewRef = useRef<string>(
    getPrimaryViewSignature({
      profileOpen: initialProfileOpen,
      itemId: initialItemId,
    })
  );
  const onPopStateNavigateRef = useRef(onPopStateNavigate);
  onPopStateNavigateRef.current = onPopStateNavigate;

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const nextSearch = buildAppUrlSearch(
      {
        media: activeMediaType,
        collection: activeCollection,
        itemId: selectedGameId,
        profileOpen,
      },
      window.location.search
    );
    const nextViewSig = getPrimaryViewSignature({
      profileOpen,
      itemId: selectedGameId,
    });

    if (isPopstateSyncRef.current) {
      isPopstateSyncRef.current = false;
      prevPrimaryViewRef.current = nextViewSig;
      hasMountedUrlSyncRef.current = true;
      return;
    }

    const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    const mode = decideHistoryWriteMode({
      nextUrl,
      currentUrl,
      hasMounted: hasMountedUrlSyncRef.current,
      prevViewSig: prevPrimaryViewRef.current,
      nextViewSig,
    });

    if (mode !== 'none') {
      try {
        if (mode === 'push') {
          window.history.pushState(null, '', nextUrl);
        } else {
          window.history.replaceState(null, '', nextUrl);
        }
      } catch {
        // Ignore restricted history API contexts
      }
    }

    prevPrimaryViewRef.current = nextViewSig;
    hasMountedUrlSyncRef.current = true;
  }, [activeMediaType, activeCollection, selectedGameId, profileOpen]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      const parsed = parseAppUrlState(window.location.search);
      isPopstateSyncRef.current = true;
      onPopStateNavigateRef.current(parsed);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);
}
