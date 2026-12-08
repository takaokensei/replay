import { initializeApp, getApps } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const GOOGLE_DRIVE_SCOPES = [
  'https://www.googleapis.com/auth/drive.readonly',
] as const;

const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
export const auth = getAuth(app);

let firestoreInstance: Firestore | null = null;
try {
  firestoreInstance = firebaseConfig.firestoreDatabaseId
    ? getFirestore(app, firebaseConfig.firestoreDatabaseId)
    : getFirestore(app);
} catch (error) {
  console.warn('Firestore initialization deferred:', error);
}

export function getFirestoreDb(): Firestore {
  if (!firestoreInstance) {
    firestoreInstance = firebaseConfig.firestoreDatabaseId
      ? getFirestore(app, firebaseConfig.firestoreDatabaseId)
      : getFirestore(app);
  }
  return firestoreInstance;
}

export const firestore = firestoreInstance;

// Validate Firestore connection on initial boot (ignores expected permission errors on probe doc)
if (typeof window !== 'undefined' && firestoreInstance) {
  void getDocFromServer(doc(firestoreInstance, 'test', 'connection')).catch(
    (error: unknown) => {
      if (
        error instanceof Error &&
        error.message.includes('the client is offline')
      ) {
        console.error('Please check your Firebase configuration.');
      }
    }
  );
}

export const googleAuthProvider = new GoogleAuthProvider();
for (const scope of GOOGLE_DRIVE_SCOPES) {
  googleAuthProvider.addScope(scope);
}
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

/**
 * Creates a provider configured to request the Google Drive read-only scope
 * when an already signed-in user needs a fresh in-memory Drive access token.
 */
export function createGoogleDriveAuthProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  for (const scope of GOOGLE_DRIVE_SCOPES) {
    provider.addScope(scope);
  }
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
}
