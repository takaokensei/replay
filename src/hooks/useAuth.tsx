import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  GoogleAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  signInWithRedirect,
  signOut as firebaseSignOut,
  type User,
} from '@firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  auth,
  createGoogleDriveAuthProvider,
  googleAuthProvider,
} from '@/src/lib/firebase';
import { isTauriRuntime } from '@/src/lib/api';
import {
  buildDesktopGoogleAuthRequest,
  invokeDesktopGoogleAuthHandoff,
  isDesktopAuthCancelledError,
  shouldUseDesktopGoogleHandoff,
} from '@/src/lib/desktop-auth';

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
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [driveAccessToken, setDriveAccessToken] = useState<string | null>(null);
  const isSigningInRef = useRef(false);

  useEffect(() => {
    void getRedirectResult(auth)
      .then((result) => {
        if (!result) return;
        const credential = GoogleAuthProvider.credentialFromResult(result);
        if (credential?.accessToken) {
          setDriveAccessToken(credential.accessToken);
        }
      })
      .catch(() => {
        // Ignore empty or cancelled redirect state on initial load
      });

    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthLoading(false);
      if (!nextUser && !isSigningInRef.current) {
        setDriveAccessToken(null);
      }
    });
    return () => unsubscribe();
  }, []);

  const runDesktopSignIn = useCallback(
    async (includeDrive: boolean): Promise<string | null> => {
      const locale =
        typeof document !== 'undefined' && document.documentElement.lang
          ? document.documentElement.lang
          : typeof navigator !== 'undefined' && navigator.language
            ? navigator.language
            : 'pt-BR';
      const request = buildDesktopGoogleAuthRequest(
        {
          apiKey: firebaseConfig.apiKey,
          authDomain: firebaseConfig.authDomain,
          projectId: firebaseConfig.projectId,
          appId: firebaseConfig.appId,
        },
        { includeDrive, locale }
      );
      const tokens = await invokeDesktopGoogleAuthHandoff(request);
      const idToken = tokens.idToken?.trim() || null;
      const accessToken = tokens.accessToken?.trim() || null;
      if (!idToken && !accessToken) {
        throw new Error('Não foi possível obter as credenciais do Google.');
      }
      const credential = GoogleAuthProvider.credential(idToken, accessToken);
      await signInWithCredential(auth, credential);
      if (accessToken) {
        setDriveAccessToken(accessToken);
      }
      return accessToken;
    },
    []
  );

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    isSigningInRef.current = true;
    try {
      if (shouldUseDesktopGoogleHandoff()) {
        await runDesktopSignIn(true);
        return;
      }
      if (isTauriRuntime()) {
        await signInWithRedirect(auth, googleAuthProvider);
        return;
      }
      const result = await signInWithPopup(auth, googleAuthProvider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (credential?.accessToken) {
        setDriveAccessToken(credential.accessToken);
      }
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
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        try {
          await signInWithRedirect(auth, googleAuthProvider);
          return;
        } catch {
          // Fall through to localized error message
        }
      }
      const rawMsg =
        typeof error === 'string'
          ? error
          : error instanceof Error
            ? error.message
            : '';
      if (rawMsg.toLowerCase().includes('timeout')) {
        setAuthError(
          'O tempo limite de login no navegador expirou. Tente novamente.'
        );
        return;
      }
      setAuthError(
        shouldUseDesktopGoogleHandoff()
          ? 'Não foi possível concluir o login Google pelo navegador do sistema. Tente novamente.'
          : isTauriRuntime()
            ? 'No app mobile nativo, configure o login Google nativo (consulte TAURI_MOBILE_GUIDE.md) ou use a biblioteca local offline.'
            : 'Não foi possível entrar com sua conta Google agora.'
      );
    } finally {
      isSigningInRef.current = false;
    }
  }, [runDesktopSignIn]);

  const connectGoogleDrive = useCallback(async (): Promise<string | null> => {
    setAuthError(null);
    isSigningInRef.current = true;
    try {
      if (shouldUseDesktopGoogleHandoff()) {
        return await runDesktopSignIn(true);
      }
      const provider = createGoogleDriveAuthProvider();
      if (isTauriRuntime()) {
        await signInWithRedirect(auth, provider);
        return null;
      }
      const result = await signInWithPopup(auth, provider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const token = credential?.accessToken ?? null;
      if (token) {
        setDriveAccessToken(token);
      }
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
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        try {
          await signInWithRedirect(auth, createGoogleDriveAuthProvider());
          return null;
        } catch {
          // Fall through
        }
      }
      throw error;
    } finally {
      isSigningInRef.current = false;
    }
  }, [runDesktopSignIn]);

  const clearDriveAccessToken = useCallback(() => {
    setDriveAccessToken(null);
  }, []);

  const signOut = useCallback(async () => {
    setAuthError(null);
    try {
      await firebaseSignOut(auth);
      setDriveAccessToken(null);
    } catch {
      setAuthError('Não foi possível encerrar a sessão.');
    }
  }, []);

  const getIdToken = useCallback(async () => {
    if (!auth.currentUser) return null;
    try {
      return await auth.currentUser.getIdToken();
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
