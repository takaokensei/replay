import { useCallback, useEffect, useRef, useState } from 'react';
import {
  loadAllLinkedDriveSourcesMap,
  loadDriveIndexSnapshot,
  saveDriveIndexSnapshot,
  type DriveIndexSnapshot,
} from '@/src/lib/drive-indexer';
import { saveLinkedDriveSource } from '@/src/lib/google-drive';
import {
  loadFavoriteCharacters,
  saveFavoriteCharacters,
  type FavoriteCharacterItem,
} from '@/src/lib/mal-favorites';
import {
  EPISODE_RESUME_CHANGE_EVENT,
  loadAllEpisodeResumes,
  replaceAllEpisodeResumes,
} from '@/src/lib/player-prefs';
import {
  saveActiveProfileId,
  saveProfiles,
  type UserProfile,
} from '@/src/lib/profiles';
import {
  CURATOR_SYNC_CHANGE_EVENT,
  loadConciergeFeedback,
  loadCuratorHistory,
  notifyCuratorCloudHydrated,
  saveConciergeFeedback,
  saveCuratorHistory,
  type ConciergeFeedbackItem,
  type CuratorHistoryEntry,
} from '@/src/lib/curator-storage';
import type { CloudWorkspaceData } from '@/src/lib/workspace-cloud-sync';
import {
  computePostHydrationCloudBaseline,
  decideOnlineWorkspaceSyncAction,
  shouldCommitCloudWriteResult,
} from '@/src/lib/workspace-sync-state';

export interface UseCloudWorkspaceSyncParams {
  userUid: string | null | undefined;
  userEmailVerified: boolean;
  authLoading: boolean;
  profiles: UserProfile[];
  activeProfileId: string;
  favoriteCharacters: FavoriteCharacterItem[];
  driveIndexSnapshot: DriveIndexSnapshot | null;
  driveLinkVersion: number;
  setProfiles: (profiles: UserProfile[]) => void;
  setActiveProfileId: (id: string) => void;
  setFavoriteCharacters: (chars: FavoriteCharacterItem[]) => void;
  setDriveIndexSnapshot: (snap: DriveIndexSnapshot | null) => void;
  bumpDriveLinkVersion: () => void;
}

/**
 * Manages bidirectional Firestore synchronization for REPLAY workspace metadata:
 * profiles, favorite characters, Drive folder links/index, episode playback resumes,
 * and per-profile AI Curator feedback + consultation history.
 */
export function useCloudWorkspaceSync({
  userUid,
  userEmailVerified,
  authLoading,
  profiles,
  activeProfileId,
  favoriteCharacters,
  driveIndexSnapshot,
  driveLinkVersion,
  setProfiles,
  setActiveProfileId,
  setFavoriteCharacters,
  setDriveIndexSnapshot,
  bumpDriveLinkVersion,
}: UseCloudWorkspaceSyncParams): void {
  const cloudWorkspaceReadyRef = useRef<string | null>(null);
  const cloudWorkspaceDocExistsRef = useRef<boolean>(false);
  const lastCloudFingerprintRef = useRef<string>('');
  const syncGenerationRef = useRef<number>(0);
  const cloudSyncModRef = useRef<
    typeof import('@/src/lib/workspace-cloud-sync') | null
  >(null);

  const [readySyncUid, setReadySyncUid] = useState<string | null>(null);
  const [resumeSyncVersion, setResumeSyncVersion] = useState(0);
  const [curatorSyncVersion, setCuratorSyncVersion] = useState(0);
  const [hydrationRetryTick, setHydrationRetryTick] = useState(0);
  const [onlineFlushTick, setOnlineFlushTick] = useState(0);

  const buildLocalCloudWorkspaceSnapshot = useCallback((): CloudWorkspaceData => {
    const favoriteCharactersByProfile: Record<string, FavoriteCharacterItem[]> = {};
    const driveIndexByProfile: Record<string, DriveIndexSnapshot> = {};
    const curatorFeedbackByProfile: Record<string, ConciergeFeedbackItem[]> = {};
    const curatorHistoryByProfile: Record<string, CuratorHistoryEntry[]> = {};

    for (const profile of profiles) {
      const chars =
        profile.id === activeProfileId
          ? favoriteCharacters
          : loadFavoriteCharacters(profile.id);
      if (chars.length > 0) {
        favoriteCharactersByProfile[profile.id] = chars;
      }

      const idx =
        profile.id === activeProfileId
          ? driveIndexSnapshot
          : loadDriveIndexSnapshot(profile.id);
      if (idx) {
        driveIndexByProfile[profile.id] = idx;
      }

      const fb = loadConciergeFeedback(profile.id);
      if (fb.length > 0) {
        curatorFeedbackByProfile[profile.id] = fb;
      }

      const hist = loadCuratorHistory(profile.id);
      if (hist.length > 0) {
        curatorHistoryByProfile[profile.id] = hist;
      }
    }

    const driveLinks = Object.fromEntries(
      loadAllLinkedDriveSourcesMap().entries()
    );
    const episodeResumes = loadAllEpisodeResumes();

    return {
      activeProfileId,
      profiles,
      favoriteCharactersByProfile,
      driveLinks,
      driveIndexByProfile,
      episodeResumes,
      curatorFeedbackByProfile,
      curatorHistoryByProfile,
    };
  }, [profiles, activeProfileId, favoriteCharacters, driveIndexSnapshot]);

  const buildSnapshotRef = useRef(buildLocalCloudWorkspaceSnapshot);
  buildSnapshotRef.current = buildLocalCloudWorkspaceSnapshot;

  const authIdentityRef = useRef({
    authLoading,
    userUid,
    userEmailVerified,
  });
  authIdentityRef.current = { authLoading, userUid, userEmailVerified };

  // Subscribe to cross-component local mutations & browser connectivity recovery
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResumeChange = () => setResumeSyncVersion((v) => v + 1);
    const onCuratorChange = () => setCuratorSyncVersion((v) => v + 1);
    const onOnline = () => {
      const {
        authLoading: isAuthLoading,
        userUid: currentUid,
        userEmailVerified: isVerified,
      } = authIdentityRef.current;
      const readyUid = cloudWorkspaceReadyRef.current;
      const cloudSync = cloudSyncModRef.current;
      const localFingerprint =
        readyUid && currentUid && readyUid === currentUid && cloudSync
          ? cloudSync.computeWorkspaceFingerprint(buildSnapshotRef.current())
          : null;

      const action = decideOnlineWorkspaceSyncAction({
        authLoading: isAuthLoading,
        userUid: currentUid,
        userEmailVerified: isVerified,
        readySyncUid: readyUid,
        localFingerprint,
        lastCloudFingerprint: lastCloudFingerprintRef.current,
      });

      if (action === 'hydrate') {
        setHydrationRetryTick((t) => t + 1);
      } else if (action === 'flush') {
        setOnlineFlushTick((t) => t + 1);
      }
    };

    window.addEventListener(EPISODE_RESUME_CHANGE_EVENT, onResumeChange);
    window.addEventListener(CURATOR_SYNC_CHANGE_EVENT, onCuratorChange);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener(EPISODE_RESUME_CHANGE_EVENT, onResumeChange);
      window.removeEventListener(CURATOR_SYNC_CHANGE_EVENT, onCuratorChange);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  // Hydrate workspace metadata from Firestore on verified sign-in (and retry on reconnect if offline at boot)
  useEffect(() => {
    if (authLoading) return;
    if (userUid && userEmailVerified && cloudWorkspaceReadyRef.current === userUid) {
      return;
    }
    syncGenerationRef.current += 1;
    const generation = syncGenerationRef.current;

    if (!userUid || !userEmailVerified) {
      cloudWorkspaceReadyRef.current = null;
      cloudWorkspaceDocExistsRef.current = false;
      lastCloudFingerprintRef.current = '';
      setReadySyncUid(null);
      return;
    }

    let cancelled = false;
    const uid = userUid;
    cloudWorkspaceReadyRef.current = null;
    setReadySyncUid(null);

    void import('@/src/lib/workspace-cloud-sync')
      .then(async (cloudSync) => {
        cloudSyncModRef.current = cloudSync;
        if (cancelled || syncGenerationRef.current !== generation) return;
        const res = await cloudSync.loadUserWorkspaceFromCloud(uid);
        if (cancelled || syncGenerationRef.current !== generation) return;
        if (res.offline) {
          return;
        }
        cloudWorkspaceDocExistsRef.current = res.exists;
        lastCloudFingerprintRef.current = computePostHydrationCloudBaseline(
          res.exists,
          res.data
        );

        if (res.exists && res.data) {
          const localSnap = buildSnapshotRef.current();
          const merged = cloudSync.mergeCloudWorkspaceWithLocal(res.data, localSnap);
          const savedProfiles = saveProfiles(merged.profiles);
          setProfiles(savedProfiles);
          saveActiveProfileId(merged.activeProfileId);
          setActiveProfileId(merged.activeProfileId);

          for (const [pid, chars] of Object.entries(
            merged.favoriteCharactersByProfile
          )) {
            saveFavoriteCharacters(chars, pid);
          }
          for (const [pid, snap] of Object.entries(merged.driveIndexByProfile)) {
            saveDriveIndexSnapshot(snap, pid);
          }
          for (const [animeKey, src] of Object.entries(merged.driveLinks)) {
            saveLinkedDriveSource(animeKey, src);
          }
          if (merged.episodeResumes) {
            replaceAllEpisodeResumes(merged.episodeResumes);
          }
          if (merged.curatorFeedbackByProfile) {
            for (const [pid, items] of Object.entries(
              merged.curatorFeedbackByProfile
            )) {
              saveConciergeFeedback(pid, items, undefined, { silent: true });
            }
          }
          if (merged.curatorHistoryByProfile) {
            for (const [pid, entries] of Object.entries(
              merged.curatorHistoryByProfile
            )) {
              saveCuratorHistory(pid, entries, undefined, { silent: true });
            }
          }

          setFavoriteCharacters(
            merged.favoriteCharactersByProfile[merged.activeProfileId] ?? []
          );
          setDriveIndexSnapshot(
            merged.driveIndexByProfile[merged.activeProfileId] ?? null
          );
          bumpDriveLinkVersion();
          notifyCuratorCloudHydrated(merged.activeProfileId);
        }

        cloudWorkspaceReadyRef.current = uid;
        setReadySyncUid(uid);
      })
      .catch(() => {
        // Keep offline-first local state if Firestore is unreachable
      });

    return () => {
      cancelled = true;
    };
    // Intentionally scoped to authentication identity and offline-recovery retry ticks only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userUid, userEmailVerified, authLoading, hydrationRetryTick]);

  // Debounced cloud write when any synchronized workspace field changes while authenticated
  useEffect(() => {
    if (authLoading || !userUid || !userEmailVerified) return;
    if (readySyncUid !== userUid || cloudWorkspaceReadyRef.current !== userUid) {
      return;
    }

    const cloudSync = cloudSyncModRef.current;
    if (!cloudSync) return;

    const uid = userUid;
    const writeGeneration = syncGenerationRef.current;
    const snapshot = buildLocalCloudWorkspaceSnapshot();
    const fingerprint = cloudSync.computeWorkspaceFingerprint(snapshot);
    if (fingerprint === lastCloudFingerprintRef.current) return;

    const timer = window.setTimeout(() => {
      void cloudSync
        .saveUserWorkspaceToCloud(
          uid,
          snapshot,
          cloudWorkspaceDocExistsRef.current
        )
        .then((saved) => {
          if (!saved) return;
          if (
            !shouldCommitCloudWriteResult({
              activeReadyUid: cloudWorkspaceReadyRef.current,
              writeUid: uid,
              activeGeneration: syncGenerationRef.current,
              writeGeneration,
            })
          ) {
            return;
          }
          cloudWorkspaceDocExistsRef.current = true;
          lastCloudFingerprintRef.current = fingerprint;
        })
        .catch(() => {
          // Graceful offline fallback; next change will retry
        });
    }, 1500);

    return () => window.clearTimeout(timer);
  }, [
    authLoading,
    userUid,
    userEmailVerified,
    readySyncUid,
    profiles,
    activeProfileId,
    favoriteCharacters,
    driveIndexSnapshot,
    driveLinkVersion,
    resumeSyncVersion,
    curatorSyncVersion,
    onlineFlushTick,
    buildLocalCloudWorkspaceSnapshot,
  ]);
}
