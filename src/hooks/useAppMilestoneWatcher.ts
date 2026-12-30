import { useEffect, useRef } from 'react';
import type { GameItem } from '@/src/lib/games-logic';
import type { AppLocale } from '@/src/lib/i18n';
import {
  computeLibraryMilestones,
  type LibraryMilestone,
  type LibraryMilestonesResult,
} from '@/src/lib/milestones';
import { diffNewlyUnlockedMilestones } from '@/src/lib/trophy-unlock';

export interface UseAppMilestoneWatcherOptions {
  profileId: string;
  games: GameItem[];
  loading: boolean;
  locale: AppLocale;
  onUnlockMilestone: (milestone: LibraryMilestone) => void;
}

/**
 * Watches profile-scoped library changes after hydration and notifies when a
 * new library milestone is unlocked without triggering false positives on initial load
 * or profile switches.
 */
export function useAppMilestoneWatcher({
  profileId,
  games,
  loading,
  locale,
  onUnlockMilestone,
}: UseAppMilestoneWatcherOptions): void {
  const snapshotRef = useRef<{
    profileId: string;
    hydrated: boolean;
    result: LibraryMilestonesResult | null;
  }>({ profileId, hydrated: false, result: null });

  const onUnlockRef = useRef(onUnlockMilestone);
  onUnlockRef.current = onUnlockMilestone;

  useEffect(() => {
    const snap = snapshotRef.current;
    if (snap.profileId !== profileId) {
      snapshotRef.current = {
        profileId,
        hydrated: false,
        result: null,
      };
    }
    if (loading) return;

    const currentMilestones = computeLibraryMilestones(games, locale);
    const prevSnap = snapshotRef.current;
    if (!prevSnap.hydrated || !prevSnap.result) {
      snapshotRef.current = {
        profileId,
        hydrated: true,
        result: currentMilestones,
      };
      return;
    }

    const newlyUnlocked = diffNewlyUnlockedMilestones(
      prevSnap.result,
      currentMilestones
    );
    snapshotRef.current = {
      profileId,
      hydrated: true,
      result: currentMilestones,
    };

    if (newlyUnlocked.length > 0) {
      onUnlockRef.current(newlyUnlocked[0]);
    }
  }, [profileId, games, loading, locale]);
}
