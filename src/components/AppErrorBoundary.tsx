import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RefreshCw, RotateCcw } from 'lucide-react';
import {
  getSafeSessionStorage,
  isDynamicImportError,
  shouldAttemptChunkReload,
} from '@/src/lib/lazy-retry';

interface AppErrorBoundaryProps {
  children: ReactNode;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  isChunkError: boolean;
}

function getRecoveryCopy(isChunkError: boolean) {
  const lang =
    typeof navigator !== 'undefined' ? navigator.language.toLowerCase() : 'pt-br';
  if (lang.startsWith('ja')) {
    return isChunkError
      ? {
          title: 'アプリが更新されました',
          description:
            '新しいバージョンが読み込まれたため、画面の再読み込みが必要です。ライブラリデータはそのまま保持されます。',
          reload: '今すぐ再読み込み',
          reset: '表示設定をリセット',
        }
      : {
          title: '問題が発生しました',
          description:
            'REPLAY の表示中に予期しないエラーが発生しました。アプリを再読み込みしても解決しない場合は、ローカル設定をリセットできます。',
          reload: '再読み込み',
          reset: '表示設定をリセット',
        };
  }
  if (lang.startsWith('en')) {
    return isChunkError
      ? {
          title: 'REPLAY was updated',
          description:
            'A newer version of the app was loaded while this tab was open. Reload to continue — your library data remains safely stored.',
          reload: 'Reload REPLAY',
          reset: 'Reset local view cache',
        }
      : {
          title: 'Something went wrong',
          description:
            'REPLAY ran into an unexpected display error. Reload the app to continue — your library data remains safely stored.',
          reload: 'Reload REPLAY',
          reset: 'Reset local view cache',
        };
  }
  return isChunkError
    ? {
        title: 'O REPLAY foi atualizado',
        description:
          'Uma versão mais recente foi aplicada enquanto esta aba estava aberta. Recarregue para continuar — seus dados permanecem salvos.',
        reload: 'Recarregar REPLAY',
        reset: 'Limpar cache de visualização',
      }
    : {
        title: 'Algo inesperado aconteceu',
        description:
          'O REPLAY encontrou um erro ao renderizar esta tela. Recarregue o aplicativo para continuar — seus dados permanecem salvos.',
        reload: 'Recarregar REPLAY',
        reset: 'Limpar cache de visualização',
      };
}

export class AppErrorBoundary extends Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  state: AppErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
    isChunkError: false,
  };

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected rendering error',
      isChunkError: isDynamicImportError(error),
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    if (
      isDynamicImportError(error) &&
      typeof window !== 'undefined' &&
      shouldAttemptChunkReload(getSafeSessionStorage())
    ) {
      window.location.reload();
      return;
    }
    console.error('[REPLAY] Render boundary caught an error:', error, info.componentStack);
  }

  handleReload = (): void => {
    window.location.reload();
  };

  handleResetViewCache = (): void => {
    try {
      const keysToClear = [
        'replay_sidebar_collapsed',
        'replay_view_mode',
        'replay_media_type',
        'replay_reduce_transparency',
        'replay:game-details-cache:v1',
      ];
      for (const key of keysToClear) {
        window.localStorage.removeItem(key);
      }
      for (let i = window.localStorage.length - 1; i >= 0; i -= 1) {
        const key = window.localStorage.key(i);
        if (key && key.startsWith('replay:cloud-library-cache:')) {
          window.localStorage.removeItem(key);
        }
      }
    } catch {
      // Ignore storage access errors
    }
    const cleanupTasks: Promise<unknown>[] = [];
    if ('serviceWorker' in navigator) {
      cleanupTasks.push(
        navigator.serviceWorker
          .getRegistrations()
          .then((regs) => Promise.all(regs.map((reg) => reg.unregister())))
          .catch(() => undefined)
      );
    }
    if ('caches' in window) {
      cleanupTasks.push(
        window.caches
          .keys()
          .then((keys) =>
            Promise.all(
              keys
                .filter((k) => k.startsWith('replay-shell'))
                .map((k) => window.caches.delete(k))
            )
          )
          .catch(() => undefined)
      );
    }
    void Promise.all(cleanupTasks).finally(() => {
      window.location.reload();
    });
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const copy = getRecoveryCopy(this.state.isChunkError);

    return (
      <div
        role="alert"
        className="flex min-h-dvh w-full items-center justify-center bg-[var(--bg-canvas)] px-6 py-12 text-[var(--text-primary)]"
      >
        <div className="w-full max-w-[440px] rounded-[24px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-7 shadow-[0_24px_60px_rgba(0,0,0,0.16)] space-y-5">
          <div className="space-y-2">
            <h1 className="apple-display text-[22px] font-semibold leading-tight text-[var(--text-primary)]">
              {copy.title}
            </h1>
            <p className="text-[14px] leading-[1.55] text-[var(--text-secondary)]">
              {copy.description}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={this.handleReload}
              className="replay-primary-pill inline-flex h-10 items-center gap-2 rounded-full px-5 text-[13.5px] font-medium cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" strokeWidth={2} />
              <span>{copy.reload}</span>
            </button>
            <button
              type="button"
              onClick={this.handleResetViewCache}
              className="inline-flex h-10 items-center gap-2 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-4 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={2} />
              <span>{copy.reset}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
