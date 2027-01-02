import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { User } from '@firebase/auth';
import { describeGoogleError, verifyDriveAccess } from '@/src/lib/google-auth-errors';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  getLoadedFirebaseAuth,
  loadFirebaseAuth,
} from '@/src/lib/firebase';
import { useI18n } from '@/src/hooks/useI18n';
import { isTauriRuntime } from '@/src/lib/api';
import {
  buildDesktopGoogleAuthRequest,
  describeSignInError,
  invokeDesktopGoogleAuthHandoff,
  isDesktopAuthCancelledError,
  shouldUseDesktopGoogleHandoff,
} from '@/src/lib/desktop-auth';

const driveRedirect = 'replay:drive-redirect';

async function redirectToDrive(fb: Awaited<ReturnType<typeof loadFirebaseAuth>>) {
  const provider = fb.createGoogleDriveAuthProvider();
  sessionStorage.setItem(driveRedirect, '1');
  if (fb.auth.currentUser) return fb.reauthenticateWithRedirect(fb.auth.currentUser, provider);
  return fb.signInWithRedirect(fb.auth, provider);
}

interface AuthContextValue {
  user: User | null;
  authLoading: boolean;
  authError: string | null;
  /** In-memory Google Drive OAuth access token (never persisted to storage) */
  driveAccessToken: string | null;
  signInWithGoogle: () => Promise<void>;
  connectGoogleDrive: () => Promise<string | null>;
  clearDriveAccessToken: () => void;
  signOut: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { locale } = useI18n();
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [driveAccessToken, setDriveAccessToken] = useState<string | null>(null);
  const isSigningInRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | null = null;

    void loadFirebaseAuth()
      .then((fb) => {
        if (cancelled) return;
        let drive = false;
        try {
          drive = sessionStorage.getItem(driveRedirect) === '1';
          sessionStorage.removeItem(driveRedirect);
        } catch {
          // Storage restrictions must not disable the Firebase session observer.
        }
        void fb
          .getRedirectResult(fb.auth)
          .then(async (result) => {
            if (cancelled || !result) return;
            if (!drive) return;
            const credential = fb.GoogleAuthProvider.credentialFromResult(result);
            const token = credential?.accessToken ?? null;
            await verifyDriveAccess(token);
            if (!cancelled && fb.auth.currentUser?.uid === result.user.uid) setDriveAccessToken(token);
          })
          .catch((error) => {
            if (cancelled) return;
            setAuthError(describeGoogleError(locale, error, drive, false));
          });

        unsubscribe = fb.onAuthStateChanged(fb.auth, (nextUser) => {
          if (cancelled) return;
          setUser(nextUser);
          setAuthLoading(false);
          if (!nextUser && !isSigningInRef.current) {
            setDriveAccessToken(null);
          }
        });
      })
      .catch(() => {
        if (!cancelled) {
          setAuthLoading(false);
        }
      });

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  const runDesktopSignIn = useCallback(
    async (includeDrive: boolean): Promise<string | null> => {
      const request = buildDesktopGoogleAuthRequest(
        {
          apiKey: firebaseConfig.apiKey,
          authDomain: firebaseConfig.authDomain,
          projectId: firebaseConfig.projectId,
          appId: firebaseConfig.appId,
        },
        { includeDrive, locale }
      );
      const fb = await loadFirebaseAuth();
      const account = fb.auth.currentUser;
      const tokens = await invokeDesktopGoogleAuthHandoff(request);
      const idToken = tokens.idToken?.trim() || null;
      const accessToken = tokens.accessToken?.trim() || null;
      if (!idToken && !accessToken) {
        throw { code: 'auth/invalid-credential' };
      }
      const credential = fb.GoogleAuthProvider.credential(idToken, accessToken);
      if (includeDrive && account) {
        // Connecting Drive must never switch an existing REPLAY session.
        if (fb.auth.currentUser !== account) return null;
        await fb.reauthenticateWithCredential(account, credential);
        if (fb.auth.currentUser !== account) return null;
      } else {
        await fb.signInWithCredential(fb.auth, credential);
      }
      if (includeDrive) setDriveAccessToken(accessToken);
      else setDriveAccessToken(null);
      return includeDrive ? accessToken : null;
    },
    [locale]
  );

  const signInWithGoogle = useCallback(async () => {
    if (isSigningInRef.current) return;
    setAuthError(null);
    isSigningInRef.current = true;
    try {
      if (shouldUseDesktopGoogleHandoff()) {
        await runDesktopSignIn(false);
        return;
      }
      const fb = await loadFirebaseAuth();
      if (isTauriRuntime()) {
        sessionStorage.removeItem(driveRedirect);
        await fb.signInWithRedirect(fb.auth, fb.googleAuthProvider);
        return;
      }
      await fb.signInWithPopup(fb.auth, fb.googleAuthProvider);
      setDriveAccessToken(null);
    } catch (error: unknown) {
      if (isDesktopAuthCancelledError(error)) {
        return;
      }
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: string }).code)
          : '';
      if (code === 'auth/popup-closed-by-user') {
        return;
      }
      if (
        !shouldUseDesktopGoogleHandoff() &&
        (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment')
      ) {
        try {
          const fb = await loadFirebaseAuth();
          sessionStorage.removeItem(driveRedirect);
          await fb.signInWithRedirect(fb.auth, fb.googleAuthProvider);
          return;
        } catch (redirectError) {
          error = redirectError;
        }
      }
      const desktop = shouldUseDesktopGoogleHandoff();
      setAuthError(isTauriRuntime() && !desktop
        ? describeSignInError(locale, false, true)
        : describeGoogleError(locale, error, false, desktop));
    } finally {
      isSigningInRef.current = false;
    }
  }, [runDesktopSignIn, locale]);

  const connectGoogleDrive = useCallback(async (): Promise<string | null> => {
    if (isSigningInRef.current) return null;
    setAuthError(null);
    isSigningInRef.current = true;
    try {
      if (shouldUseDesktopGoogleHandoff()) {
        return await runDesktopSignIn(true);
      }
      const fb = await loadFirebaseAuth();
      const provider = fb.createGoogleDriveAuthProvider();
      if (isTauriRuntime()) {
        await redirectToDrive(fb);
        return null;
      }
      const result = fb.auth.currentUser
        ? await fb.reauthenticateWithPopup(fb.auth.currentUser, provider)
        : await fb.signInWithPopup(fb.auth, provider);
      const credential = fb.GoogleAuthProvider.credentialFromResult(result);
      const token = credential?.accessToken ?? null;
      await verifyDriveAccess(token);
      if (fb.auth.currentUser?.uid !== result.user.uid) return null;
      setDriveAccessToken(token);
      return token;
    } catch (error: unknown) {
      if (isDesktopAuthCancelledError(error)) {
        return null;
      }
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: string }).code)
          : '';
      if (code === 'auth/popup-closed-by-user') {
        return null;
      }
      if (
        !shouldUseDesktopGoogleHandoff() &&
        (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment')
      ) {
        try {
          const fb = await loadFirebaseAuth();
          await redirectToDrive(fb);
          return null;
        } catch (redirectError) {
          error = redirectError;
        }
      }
      const safeError = new Error(describeGoogleError(locale, error, true, shouldUseDesktopGoogleHandoff()));
      safeError.name = 'GoogleAuthError';
      throw safeError;
    } finally {
      isSigningInRef.current = false;
    }
  }, [runDesktopSignIn, locale]);

  const clearDriveAccessToken = useCallback(() => {
    setDriveAccessToken(null);
  }, []);

  const signOut = useCallback(async () => {
    setAuthError(null);
    try {
      const fb = await loadFirebaseAuth();
      await fb.firebaseSignOut(fb.auth);
      setDriveAccessToken(null);
    } catch {
      setAuthError(locale.startsWith('pt') ? 'Não foi possível encerrar a sessão.'
        : locale.startsWith('ja') ? 'ログアウトできませんでした。' : 'Could not sign out.');
    }
  }, [locale]);

  const getIdToken = useCallback(async () => {
    const currentAuth = getLoadedFirebaseAuth();
    if (!currentAuth?.currentUser) return null;
    try {
      return await currentAuth.currentUser.getIdToken();
    } catch {
      return null;
    }
  }, []);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  return (
    <AuthContext.Provider
      value={{
        user,
        authLoading,
        authError,
        driveAccessToken,
        signInWithGoogle,
        connectGoogleDrive,
        clearDriveAccessToken,
        signOut,
        getIdToken,
        clearAuthError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
