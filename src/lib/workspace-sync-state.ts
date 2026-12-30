import {
  computeWorkspaceFingerprint,
  type CloudWorkspaceData,
} from './workspace-cloud-sync.ts';

/**
 * Computes the baseline fingerprint representing what is currently stored in Firestore
 * right after hydration completes.
 *
 * Uses the raw cloud snapshot (NOT the local+cloud merged snapshot) so that:
 * - First-time accounts (`exists === false`) return `''` and trigger an initial upload.
 * - Offline/pre-login local changes merged into local state still differ from the
 *   cloud baseline and get flushed to Firestore on the next debounced sync tick.
 */
export function computePostHydrationCloudBaseline(
  exists: boolean,
  cloudData: CloudWorkspaceData | null
): string {
  if (!exists || !cloudData) return '';
  return computeWorkspaceFingerprint(cloudData);
}

export interface CommitCloudWriteCheckParams {
  activeReadyUid: string | null;
  writeUid: string;
  activeGeneration: number;
  writeGeneration: number;
}

/**
 * Guards async Firestore write completions against cross-account / post-sign-out races.
 * Returns true only when the authenticated user and sync generation still match the
 * session that initiated the write.
 */
export function shouldCommitCloudWriteResult({
  activeReadyUid,
  writeUid,
  activeGeneration,
  writeGeneration,
}: CommitCloudWriteCheckParams): boolean {
  if (!activeReadyUid || !writeUid) return false;
  return activeReadyUid === writeUid && activeGeneration === writeGeneration;
}

export type OnlineWorkspaceSyncAction = 'hydrate' | 'flush' | 'noop';

export interface OnlineWorkspaceSyncParams {
  authLoading: boolean;
  userUid: string | null | undefined;
  userEmailVerified: boolean;
  readySyncUid: string | null;
  localFingerprint: string | null;
  lastCloudFingerprint: string;
}

/**
 * Decides how cloud workspace sync should self-heal when network connectivity returns:
 * - `'hydrate'`: authenticated & verified, but initial cloud hydration never completed (e.g. cold offline boot).
 * - `'flush'`: already hydrated, and local workspace state still differs from the last committed cloud snapshot.
 * - `'noop'`: unauthenticated, unverified, or already in sync (avoids redundant Firestore reads/writes).
 */
export function decideOnlineWorkspaceSyncAction({
  authLoading,
  userUid,
  userEmailVerified,
  readySyncUid,
  localFingerprint,
  lastCloudFingerprint,
}: OnlineWorkspaceSyncParams): OnlineWorkspaceSyncAction {
  if (authLoading || !userUid || !userEmailVerified) {
    return 'noop';
  }
  if (readySyncUid !== userUid) {
    return 'hydrate';
  }
  if (localFingerprint && localFingerprint !== lastCloudFingerprint) {
    return 'flush';
  }
  return 'noop';
}

