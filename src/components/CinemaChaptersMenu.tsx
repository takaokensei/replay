import { memo, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bookmark,
  BookmarkPlus,
  FastForward,
  Film,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useI18n } from '@/src/hooks/useI18n';
import { APPLE_EASE } from '@/src/lib/motion';
import type { CinemaChapter } from '@/src/lib/cinema-pro';
import { formatVideoTime } from '@/src/lib/player-utils';
import { getVisibleFocusableElements } from '@/src/lib/focus-trap';
import { cn } from '@/src/lib/utils';

interface CinemaChaptersMenuProps {
  open: boolean;
  onClose: () => void;
  chapters: readonly CinemaChapter[];
  activeChapterId: string | null;
  currentTime: number;
  duration: number;
  onSelectChapter: (chapter: CinemaChapter) => void;
  onBookmarkCurrentMoment: (customTitle?: string) => void;
  onDeleteCustomChapter: (chapterId: string) => void;
  prefersReducedMotion: boolean;
}

export const CinemaChaptersMenu = memo(function CinemaChaptersMenu({
  open,
  onClose,
  chapters,
  activeChapterId,
  currentTime,
  duration,
  onSelectChapter,
  onBookmarkCurrentMoment,
  onDeleteCustomChapter,
  prefersReducedMotion,
}: CinemaChaptersMenuProps) {
  const { locale } = useI18n();
  const isPt = locale === 'pt-BR';
  const isJa = locale === 'ja';

  const [addingBookmark, setAddingBookmark] = useState(false);
  const [bookmarkTitle, setBookmarkTitle] = useState('');
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(() => {
      const container = popoverRef.current;
      if (!container) return;
      const activeBtn = container.querySelector<HTMLElement>('[aria-current="true"]');
      if (activeBtn) {
        activeBtn.focus({ preventScroll: true });
        return;
      }
      const focusables = getVisibleFocusableElements(container);
      focusables[0]?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open]);

  const copy = isPt
    ? {
        title: 'Capítulos',
        markScene: 'Marcar cena',
        markPlaceholder: 'Nome da cena (opcional)',
        save: 'Salvar',
        cancel: 'Cancelar',
        empty: 'Nenhum capítulo detectado para este vídeo.',
        emptyHint: 'Você pode salvar marcadores de cena a qualquer momento.',
        deleteAria: 'Remover marcador',
        closeAria: 'Fechar capítulos',
        shortcutHint: 'Shift + ← / → alterna capítulos · Shift + B marca cena',
        opBadge: 'OP',
        edBadge: 'ED',
        recapBadge: 'Resumo',
        customBadge: 'Marcado',
        sourceMkv: 'MKV',
        sourceAniSkip: 'AniSkip',
        sourceEstimated: 'Estimado',
      }
    : isJa
      ? {
          title: 'チャプター',
          markScene: 'シーンを保存',
          markPlaceholder: 'シーン名（任意）',
          save: '保存',
          cancel: 'キャンセル',
          empty: 'この動画のチャプターはありません。',
          emptyHint: '好きな場面にカスタムマーカーを保存できます。',
          deleteAria: 'マーカーを削除',
          closeAria: 'チャプターを閉じる',
          shortcutHint: 'Shift + ← / → チャプター移動 · Shift + B シーン保存',
          opBadge: 'OP',
          edBadge: 'ED',
          recapBadge: 'あらすじ',
          customBadge: '保存済み',
          sourceMkv: 'MKV',
          sourceAniSkip: 'AniSkip',
          sourceEstimated: '推定',
        }
      : {
          title: 'Chapters',
          markScene: 'Mark scene',
          markPlaceholder: 'Scene title (optional)',
          save: 'Save',
          cancel: 'Cancel',
          empty: 'No automatic chapters for this video.',
          emptyHint: 'Bookmark any moment to jump back instantly.',
          deleteAria: 'Remove bookmark',
          closeAria: 'Close chapters',
          shortcutHint: 'Shift + ← / → jump chapters · Shift + B mark scene',
          opBadge: 'OP',
          edBadge: 'ED',
          recapBadge: 'Recap',
          customBadge: 'Saved',
          sourceMkv: 'MKV',
          sourceAniSkip: 'AniSkip',
          sourceEstimated: 'Estimated',
        };

  const primarySource = chapters.find((c) => !c.isCustom)?.source ?? null;
  const sourceCaption =
    primarySource === 'container'
      ? copy.sourceMkv
      : primarySource === 'aniskip'
        ? copy.sourceAniSkip
        : primarySource === 'estimated'
          ? copy.sourceEstimated
          : null;

  const handleConfirmBookmark = () => {
    onBookmarkCurrentMoment(bookmarkTitle.trim() || undefined);
    setBookmarkTitle('');
    setAddingBookmark(false);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={popoverRef}
          role="dialog"
          aria-label={copy.title}
          data-cinema-control="true"
          data-testid="cinema-chapters-popover"
          initial={
            prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.97 }
          }
          animate={
            prefersReducedMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }
          }
          exit={
            prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.97 }
          }
          transition={
            prefersReducedMotion
              ? { duration: 0.01 }
              : { duration: 0.16, ease: APPLE_EASE }
          }
          className="replay-cinema-popover origin-bottom-right fixed inset-x-3 bottom-3 z-40 max-h-[72dvh] flex flex-col overflow-hidden rounded-2xl text-white sm:absolute sm:inset-auto sm:right-0 sm:bottom-[54px] sm:z-30 sm:w-[340px] sm:max-h-[460px]"
        >
          {/* Mobile sheet grab handle */}
          <div className="mx-auto mt-2 h-1 w-9 rounded-full bg-white/25 sm:hidden" />

          {/* Header */}
          <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3.5 py-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <p className="text-[13px] font-semibold text-white tracking-[-0.01em]">
                {copy.title}
              </p>
              <span className="text-[11.5px] font-medium text-white/50 tabular-nums">
                {chapters.length}
              </span>
              {sourceCaption && (
                <span
                  data-testid="cinema-chapters-source"
                  className="text-[11px] font-medium text-white/55"
                >
                  · {sourceCaption}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {duration > 0 && !addingBookmark && (
                <button
                  type="button"
                  onClick={() => setAddingBookmark(true)}
                  data-testid="cinema-bookmark-scene-button"
                  className="inline-flex h-7 items-center gap-1 rounded-full bg-white/14 px-2.5 text-[11.5px] font-medium text-white hover:bg-white/22 transition-colors cursor-pointer"
                >
                  <BookmarkPlus className="h-3.5 w-3.5 text-[#409CFF]" strokeWidth={2} />
                  <span>{copy.markScene}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label={copy.closeAria}
                className="inline-flex h-7 w-7 items-center justify-center rounded-full text-white/65 hover:bg-white/12 hover:text-white transition-colors cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Inline Add Scene Bookmark Form */}
          {addingBookmark && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleConfirmBookmark();
              }}
              className="border-b border-white/10 bg-white/[0.04] px-3 py-2.5 space-y-2"
            >
              <div className="flex items-center gap-2">
                <span className="rounded-md bg-[#0A84FF]/25 px-1.5 py-0.5 text-[11px] font-semibold text-[#64B5FF] tabular-nums">
                  {formatVideoTime(currentTime)}
                </span>
                <input
                  type="text"
                  autoFocus
                  maxLength={64}
                  value={bookmarkTitle}
                  onChange={(e) => setBookmarkTitle(e.target.value)}
                  placeholder={copy.markPlaceholder}
                  data-testid="cinema-bookmark-title-input"
                  className="h-7 min-w-0 flex-1 rounded-lg border border-white/16 bg-black/35 px-2.5 text-[12px] text-white placeholder:text-white/40 focus:border-[#0A84FF] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0A84FF]/50"
                />
              </div>
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setAddingBookmark(false);
                    setBookmarkTitle('');
                  }}
                  className="h-7 rounded-lg px-2.5 text-[11.5px] font-medium text-white/70 hover:bg-white/10 hover:text-white cursor-pointer"
                >
                  {copy.cancel}
                </button>
                <button
                  type="submit"
                  data-testid="cinema-bookmark-save-button"
                  className="h-7 rounded-lg bg-[#0070E0] px-3 text-[11.5px] font-semibold text-white hover:bg-[#005EC4] cursor-pointer"
                >
                  {copy.save}
                </button>
              </div>
            </form>
          )}

          {/* Chapters List */}
          <div className="replay-popover-scroll overscroll-contain flex-1 overflow-y-auto p-1.5 space-y-0.5">
            {chapters.length === 0 ? (
              <div className="px-3 py-6 text-center space-y-1">
                <p className="text-[12.5px] font-medium text-white/80">
                  {copy.empty}
                </p>
                <p className="text-[11.5px] text-white/50">{copy.emptyHint}</p>
              </div>
            ) : (
              chapters.map((chapter) => {
                const isActive = chapter.id === activeChapterId;
                const chapterLen = Math.max(
                  1,
                  chapter.endSeconds - chapter.startSeconds
                );
                const chapterPct = isActive
                  ? Math.max(
                      0,
                      Math.min(
                        100,
                        ((currentTime - chapter.startSeconds) / chapterLen) * 100
                      )
                    )
                  : 0;

                const Icon = chapter.isCustom
                  ? Bookmark
                  : chapter.skippable
                    ? FastForward
                    : chapter.kind === 'preview'
                      ? Sparkles
                      : Film;

                const tagLabel =
                  chapter.kind === 'intro'
                    ? copy.opBadge
                    : chapter.kind === 'outro'
                      ? copy.edBadge
                      : chapter.kind === 'recap'
                        ? copy.recapBadge
                        : chapter.isCustom
                          ? copy.customBadge
                          : null;

                return (
                  <div
                    key={chapter.id}
                    className={cn(
                      'group relative flex items-center gap-1 rounded-xl transition-colors',
                      isActive ? 'bg-[#0070E0] text-white' : 'hover:bg-white/10'
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectChapter(chapter);
                        onClose();
                      }}
                      data-testid={`cinema-chapter-item-${chapter.id}`}
                      aria-current={isActive ? 'true' : undefined}
                      className="flex min-h-[42px] sm:min-h-[38px] min-w-0 flex-1 items-center justify-between gap-2.5 px-2.5 py-2 text-left cursor-pointer"
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon
                          className={cn(
                            'h-3.5 w-3.5 shrink-0',
                            isActive
                              ? 'text-white'
                              : chapter.isCustom
                                ? 'text-[#409CFF]'
                                : 'text-white/60'
                          )}
                          strokeWidth={2}
                        />
                        <span className="min-w-0">
                          <span className="flex items-center gap-1.5">
                            <span
                              className={cn(
                                'truncate text-[12.5px]',
                                isActive ? 'font-semibold text-white' : 'font-medium text-white/90'
                              )}
                            >
                              {chapter.title}
                            </span>
                            {tagLabel && (
                              <span
                                className={cn(
                                  'shrink-0 rounded px-1.5 py-[1px] text-[10px] font-semibold',
                                  isActive
                                    ? 'bg-white/22 text-white'
                                    : 'bg-white/10 text-white/65'
                                )}
                              >
                                {tagLabel}
                              </span>
                            )}
                          </span>
                          {isActive && (
                            <span
                              aria-hidden="true"
                              className="mt-1 block h-[2.5px] w-24 overflow-hidden rounded-full bg-white/25"
                            >
                              <span
                                style={{ width: `${chapterPct}%` }}
                                className="block h-full rounded-full bg-white"
                              />
                            </span>
                          )}
                        </span>
                      </span>

                      <span
                        className={cn(
                          'shrink-0 text-[11.5px] font-medium tabular-nums',
                          isActive ? 'text-white/95' : 'text-white/55'
                        )}
                      >
                        {formatVideoTime(chapter.startSeconds)}
                      </span>
                    </button>

                    {chapter.isCustom && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteCustomChapter(chapter.id);
                        }}
                        aria-label={`${copy.deleteAria}: ${chapter.title}`}
                        data-testid={`cinema-delete-chapter-${chapter.id}`}
                        className={cn(
                          'mr-1.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer',
                          isActive
                            ? 'text-white/80 hover:bg-white/20 hover:text-white'
                            : 'text-white/45 hover:bg-white/14 hover:text-white'
                        )}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Subtle desktop keyboard hint */}
          <div className="hidden sm:block border-t border-white/10 px-3.5 py-2 text-center text-[11px] text-white/65">
            {copy.shortcutHint}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
});
