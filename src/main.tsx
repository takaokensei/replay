import { isTauriRuntime } from './lib/api';
import { createRoot } from 'react-dom/client';
import { AppErrorBoundary } from './components/AppErrorBoundary.tsx';
import {
  getSafeSessionStorage,
  shouldAttemptChunkReload,
} from './lib/lazy-retry.ts';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    if (shouldAttemptChunkReload(getSafeSessionStorage())) {
      event.preventDefault();
      window.location.reload();
    }
  });
}

declare global {
  interface Window {
    __REPLAY_MOUNTED__?: boolean;
    __REPLAY_MARK_MOUNTED__?: () => void;
  }
}

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>
);

if (typeof window !== 'undefined') {
  window.__REPLAY_MARK_MOUNTED__?.();
}

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  if (import.meta.env.PROD && !isTauriRuntime()) {
    window.addEventListener('load', () => {
      void navigator.serviceWorker.register('/sw.js').catch(() => {
        // Service worker registration is optional in embedded/private contexts
      });
    });
  } else {
    // Native apps ship their shell. Remove only REPLAY shell caches and registrations on this origin.
    void navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((reg) => reg.unregister())))
      .catch(() => undefined);
    if ('caches' in window) {
      void window.caches
        .keys()
        .then((keys) =>
          Promise.all(
            keys
              .filter((key) => key.startsWith('replay-shell'))
              .map((key) => window.caches.delete(key))
          )
        )
        .catch(() => undefined);
    }
  }
}
