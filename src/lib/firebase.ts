import type { Auth, GoogleAuthProvider as GoogleAuthProviderType } from '@firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const GOOGLE_DRIVE_SCOPES = [
  'https://www.googleapis.com/auth/drive.readonly',
] as const;

export interface LoadedFirebaseAuthModule {
  auth: Auth;
  googleAuthProvider: GoogleAuthProviderType;
  createGoogleDriveAuthProvider: () => GoogleAuthProviderType;
  GoogleAuthProvider: typeof import('@firebase/auth').GoogleAuthProvider;
  getRedirectResult: typeof import('@firebase/auth').getRedirectResult;
  onAuthStateChanged: typeof import('@firebase/auth').onAuthStateChanged;
  reauthenticateWithPopup: typeof import('@firebase/auth').reauthenticateWithPopup;
  reauthenticateWithRedirect: typeof import('@firebase/auth').reauthenticateWithRedirect;
  reauthenticateWithCredential: typeof import('@firebase/auth').reauthenticateWithCredential;
  signInWithCredential: typeof import('@firebase/auth').signInWithCredential;
  signInWithPopup: typeof import('@firebase/auth').signInWithPopup;
  signInWithRedirect: typeof import('@firebase/auth').signInWithRedirect;
  firebaseSignOut: typeof import('@firebase/auth').signOut;
}

/**
 * Creates a deduplicated, retry-safe lazy loader so concurrent callers share
 * a single dynamic import promise while transient failures can recover on retry.
 */
export function createRetryableLazyLoader<T>(loader: () => Promise<T>) {
  let cachedValue: T | null = null;
  let pendingPromise: Promise<T> | null = null;

  return {
    getLoaded(): T | null {
      return cachedValue;
    },
    load(): Promise<T> {
      if (cachedValue !== null) {
        return Promise.resolve(cachedValue);
      }
      if (!pendingPromise) {
        pendingPromise = loader().then(
          (value) => {
            cachedValue = value;
            return value;
          },
          (error) => {
            pendingPromise = null;
            throw error;
          }
        );
      }
      return pendingPromise;
    },
  };
}

const firebaseAuthLoader = createRetryableLazyLoader<LoadedFirebaseAuthModule>(
  async () => {
    const [appModule, authModule] = await Promise.all([
      import('@firebase/app'),
      import('@firebase/auth'),
    ]);

    const { getApps, initializeApp } = appModule;
    const {
      getAuth,
      GoogleAuthProvider,
      getRedirectResult,
      onAuthStateChanged,
      signInWithCredential,
      reauthenticateWithPopup,
      reauthenticateWithRedirect,
      reauthenticateWithCredential,
      signInWithPopup,
      signInWithRedirect,
      signOut: firebaseSignOut,
    } = authModule;

    const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
    const auth = getAuth(app);

    const createGoogleDriveAuthProvider = (): GoogleAuthProviderType => {
      const provider = new GoogleAuthProvider();
      for (const scope of GOOGLE_DRIVE_SCOPES) {
        provider.addScope(scope);
      }
      provider.setCustomParameters({ prompt: 'select_account' });
      return provider;
    };

    const googleAuthProvider = new GoogleAuthProvider();
    googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

    return {
      auth,
      googleAuthProvider,
      createGoogleDriveAuthProvider,
      GoogleAuthProvider,
      getRedirectResult,
      onAuthStateChanged,
      signInWithCredential,
      reauthenticateWithPopup,
      reauthenticateWithRedirect,
      reauthenticateWithCredential,
      signInWithPopup,
      signInWithRedirect,
      firebaseSignOut,
    };
  }
);

/**
 * Dynamically loads and initializes Firebase Auth on demand so the Firebase SDK
 * does not block initial paint or appear in eager HTML modulepreload hints.
 */
export function loadFirebaseAuth(): Promise<LoadedFirebaseAuthModule> {
  return firebaseAuthLoader.load();
}

/**
 * Returns the initialized Firebase Auth instance if already loaded, or null
 * without triggering a network download.
 */
export function getLoadedFirebaseAuth(): Auth | null {
  return firebaseAuthLoader.getLoaded()?.auth ?? null;
}
