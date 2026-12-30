import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePostHydrationCloudBaseline,
  decideOnlineWorkspaceSyncAction,
  shouldCommitCloudWriteResult,
} from './workspace-sync-state.ts';
import {
  computeWorkspaceFingerprint,
  mergeCloudWorkspaceWithLocal,
  type CloudWorkspaceData,
} from './workspace-cloud-sync.ts';
import { sanitizeUserProfile } from './profiles.ts';

function makeWorkspace(
  overrides: Partial<CloudWorkspaceData> = {}
): CloudWorkspaceData {
  return {
    activeProfileId: 'profile-default',
    profiles: [sanitizeUserProfile({ id: 'profile-default', name: 'Principal' }, 0)!],
    favoriteCharactersByProfile: {},
    driveLinks: {},
    driveIndexByProfile: {},
    episodeResumes: {},
    curatorFeedbackByProfile: {},
    curatorHistoryByProfile: {},
    ...overrides,
  };
}

test('computePostHydrationCloudBaseline returns empty string when cloud doc does not exist yet', () => {
  assert.equal(computePostHydrationCloudBaseline(false, null), '');
  assert.equal(computePostHydrationCloudBaseline(false, makeWorkspace()), '');
  assert.equal(computePostHydrationCloudBaseline(true, null), '');
});

test('computePostHydrationCloudBaseline differs from merged snapshot when local offline Drive links exist', () => {
  const cloud = makeWorkspace();
  const local = makeWorkspace({
    driveLinks: {
      'anime-1': {
        id: 'folder_abc12345',
        name: 'Bakemonogatari',
        kind: 'folder',
        mimeType: 'application/vnd.google-apps.folder',
        linkedAt: '2026-12-20T12:00:00.000Z',
      },
    },
  });

  const merged = mergeCloudWorkspaceWithLocal(cloud, local);
  const cloudBaseline = computePostHydrationCloudBaseline(true, cloud);
  const mergedFingerprint = computeWorkspaceFingerprint(merged);

  assert.notEqual(
    mergedFingerprint,
    cloudBaseline,
    'offline local changes merged on sign-in must differ from cloud baseline so debounced sync uploads them'
  );
  assert.equal(
    computePostHydrationCloudBaseline(true, cloud),
    computeWorkspaceFingerprint(cloud)
  );
});

test('shouldCommitCloudWriteResult blocks stale writes after sign-out or account switch', () => {
  assert.equal(
    shouldCommitCloudWriteResult({
      activeReadyUid: 'user-a',
      writeUid: 'user-a',
      activeGeneration: 3,
      writeGeneration: 3,
    }),
    true
  );

  // User signed out while write was in flight
  assert.equal(
    shouldCommitCloudWriteResult({
      activeReadyUid: null,
      writeUid: 'user-a',
      activeGeneration: 4,
      writeGeneration: 3,
    }),
    false
  );

  // Switched to another user while write was in flight
  assert.equal(
    shouldCommitCloudWriteResult({
      activeReadyUid: 'user-b',
      writeUid: 'user-a',
      activeGeneration: 5,
      writeGeneration: 3,
    }),
    false
  );

  // Same user re-hydrated in a newer generation
  assert.equal(
    shouldCommitCloudWriteResult({
      activeReadyUid: 'user-a',
      writeUid: 'user-a',
      activeGeneration: 6,
      writeGeneration: 5,
    }),
    false
  );
});

test('decideOnlineWorkspaceSyncAction retries offline hydration and flushes dirty local edits on reconnect', () => {
  // Unauthenticated, loading, or unverified -> noop
  assert.equal(
    decideOnlineWorkspaceSyncAction({
      authLoading: true,
      userUid: 'user-a',
      userEmailVerified: true,
      readySyncUid: null,
      localFingerprint: null,
      lastCloudFingerprint: '',
    }),
    'noop'
  );
  assert.equal(
    decideOnlineWorkspaceSyncAction({
      authLoading: false,
      userUid: 'user-a',
      userEmailVerified: false,
      readySyncUid: null,
      localFingerprint: null,
      lastCloudFingerprint: '',
    }),
    'noop'
  );

  // Authenticated & verified, but initial hydration failed offline -> hydrate
  assert.equal(
    decideOnlineWorkspaceSyncAction({
      authLoading: false,
      userUid: 'user-a',
      userEmailVerified: true,
      readySyncUid: null,
      localFingerprint: null,
      lastCloudFingerprint: '',
    }),
    'hydrate'
  );

  // Already hydrated, local edits diverged while offline -> flush
  assert.equal(
    decideOnlineWorkspaceSyncAction({
      authLoading: false,
      userUid: 'user-a',
      userEmailVerified: true,
      readySyncUid: 'user-a',
      localFingerprint: 'fp-new',
      lastCloudFingerprint: 'fp-old',
    }),
    'flush'
  );

  // Already hydrated and cleanly in sync -> noop (zero redundant Firestore calls)
  assert.equal(
    decideOnlineWorkspaceSyncAction({
      authLoading: false,
      userUid: 'user-a',
      userEmailVerified: true,
      readySyncUid: 'user-a',
      localFingerprint: 'fp-same',
      lastCloudFingerprint: 'fp-same',
    }),
    'noop'
  );
});

