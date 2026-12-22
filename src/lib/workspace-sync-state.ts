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
