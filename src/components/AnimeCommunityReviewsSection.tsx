import { useMemo, useState } from 'react';
import {
  Gift,
  MessageSquare,
  Send,
  Star,
  Trash2,
} from 'lucide-react';
import { useI18n } from '@/src/hooks/useI18n';
import {
  validateAnimeReviewDraft,
  type AnimeReview,
} from '@/src/lib/community';
import { CommunitySpoilerNotice } from '@/src/components/CommunitySpoilerNotice';
import { cn } from '@/src/lib/utils';

interface AnimeCommunityReviewsSectionProps {
  animeKey: string;
  animeTitle: string;
  animeCoverUrl: string;
  currentUserUid: string;
  reviews: AnimeReview[];
  loading: boolean;
  isLiveCloud: boolean;
  canGiftDrive: boolean;
  onPublishReview: (draft: {
    animeKey: string;
    animeTitle: string;
    animeCoverUrl: string;
    rating: number;
    body: string;
    spoiler: boolean;
    episodeNumber: number;
  }) => Promise<boolean>;
  onDeleteReview: (reviewId: string) => Promise<void>;
  onOpenGiftDialog?: () => void;
}

export function AnimeCommunityReviewsSection({
  animeKey,
  animeTitle,
  animeCoverUrl,
  currentUserUid,
  reviews,
  loading,
  isLiveCloud,
  canGiftDrive,
  onPublishReview,
  onDeleteReview,
  onOpenGiftDialog,
}: AnimeCommunityReviewsSectionProps) {
  const { locale } = useI18n();
  const isPt = locale === 'pt-BR';
  const isJa = locale === 'ja';

  const [rating, setRating] = useState<number>(9);
  const [episodeInput, setEpisodeInput] = useState('');
  const [spoiler, setSpoiler] = useState(false);
  const [body, setBody] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [revealedSpoilers, setRevealedSpoilers] = useState<Record<string, boolean>>({});

  const animeReviews = useMemo(
    () => reviews.filter((r) => r.animeKey === animeKey),
    [reviews, animeKey]
  );

  const avgRating = useMemo(() => {
    const scored = animeReviews.filter((r) => r.rating > 0);
    if (scored.length === 0) return null;
    const sum = scored.reduce((acc, r) => acc + r.rating, 0);
    return (sum / scored.length).toFixed(1);
  }, [animeReviews]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const parsedEp = Math.max(0, Math.min(5000, Number.parseInt(episodeInput, 10) || 0));
    const check = validateAnimeReviewDraft({
      animeKey,
      animeTitle,
      body,
      rating,
      episodeNumber: parsedEp,
      spoiler,
    });
    if (!check.ok) {
      setFormError(
        check.reason === 'empty_body'
          ? isPt
            ? 'Escreva um comentário ou review antes de publicar.'
            : 'Write a review or comment before posting.'
          : isPt
            ? 'O texto excede o limite de 1500 caracteres.'
            : 'Review exceeds the 1500-character limit.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const ok = await onPublishReview({
        animeKey,
        animeTitle,
        animeCoverUrl,
        rating,
        body: body.trim(),
        spoiler,
        episodeNumber: parsedEp,
      });
      if (ok) {
        setBody('');
        setEpisodeInput('');
        setSpoiler(false);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const scoreSummaryLabel = (() => {
    if (avgRating) {
      const noun = animeReviews.length === 1 ? 'review' : 'reviews';
      return `${avgRating}/10 · ${animeReviews.length} ${noun}`;
    }
    return isPt ? 'Nenhuma nota da comunidade ainda' : 'No community scores yet';
  })();

  const syncStatusLabel = (() => {
    if (isLiveCloud) {
      return isPt ? 'Sincronizado na nuvem' : 'Cloud synced';
    }
    return isPt
      ? 'Modo prévia local (entre com Google para publicar online)'
      : 'Local preview (sign in with Google to publish live)';
  })();

  const giftButtonLabel = (() => {
    if (!canGiftDrive) {
      return isPt ? 'Presentear anime' : 'Gift anime';
    }
    if (isPt) return 'Presentear este anime (Drive)';
    if (isJa) return 'このアニメを Drive から贈る';
    return 'Gift this anime (Drive)';
  })();

  const submitButtonLabel = (() => {
    if (submitting) {
      return isPt ? 'Publicando…' : 'Posting…';
    }
    if (isPt) return 'Publicar review';
    if (isJa) return '投稿する';
    return 'Post review';
  })();

  return (
    <section
      data-testid="anime-community-reviews-section"
      className="mt-8 border-t border-[var(--border-hairline)] pt-7 space-y-5"
    >
      {/* Clean Editorial Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-[17px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
            <MessageSquare className="h-4 w-4 text-[var(--accent)]" strokeWidth={2} />
            <span>
              {isPt
                ? 'Reviews e comentários da Comunidade'
                : isJa
                  ? 'コミュニティのレビュー・感想'
                  : 'Community Reviews & Comments'}
            </span>
          </h3>
          <p className="mt-0.5 text-[12.5px] text-[var(--text-secondary)] tabular-nums">
            {scoreSummaryLabel}
            {' · '}
            {syncStatusLabel}
          </p>
        </div>

        {onOpenGiftDialog && (
          <button
            type="button"
            onClick={onOpenGiftDialog}
            data-testid="detail-gift-anime-button"
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3.5 text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
          >
            <Gift className="h-3.5 w-3.5 text-[var(--accent)]" strokeWidth={2} />
            <span>{giftButtonLabel}</span>
          </button>
        )}
      </div>

      {/* Review Composer */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="rounded-[18px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center gap-3 text-[12.5px]">
          <label className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
            <Star className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
            <span>{isPt ? 'Nota' : isJa ? '評価' : 'Score'}</span>
            <select
              value={rating}
              onChange={(e) => setRating(Number(e.target.value))}
              data-testid="community-review-rating-select"
              className="h-8 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 text-[12.5px] font-medium text-[var(--text-primary)] tabular-nums focus:border-[var(--accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/35 cursor-pointer"
            >
              <option value={0}>
                {isPt ? 'Apenas comentário' : isJa ? 'コメントのみ' : 'Comment only'}
              </option>
              {[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => (
                <option key={n} value={n}>
                  {n} / 10
                </option>
              ))}
            </select>
          </label>

          <label className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
            <span>{isPt ? 'Episódio' : isJa ? '話数' : 'Episode'}</span>
            <input
              type="number"
              min={0}
              max={5000}
              value={episodeInput}
              onChange={(e) => setEpisodeInput(e.target.value)}
              placeholder={isPt ? 'Geral' : 'All'}
              data-testid="community-review-episode-input"
              className="h-8 w-[76px] rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 text-[12.5px] text-[var(--text-primary)] tabular-nums focus:border-[var(--accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/35"
            />
          </label>

          <label className="inline-flex min-h-[28px] items-center gap-1.5 text-[12.5px] text-[var(--text-secondary)] cursor-pointer select-none ml-auto">
            <input
              type="checkbox"
              checked={spoiler}
              onChange={(e) => setSpoiler(e.target.checked)}
              data-testid="community-review-spoiler-checkbox"
              className="h-4 w-4 rounded accent-[var(--accent-solid)]"
            />
            <span>{isPt ? 'Contém spoilers' : isJa ? 'ネタバレあり' : 'Contains spoilers'}</span>
          </label>
        </div>

        <textarea
          rows={3}
          maxLength={1500}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          data-testid="community-review-body-input"
          aria-label={
            isPt
              ? `Escrever review ou comentário sobre ${animeTitle}`
              : isJa
                ? `${animeTitle} のレビューを入力`
                : `Write a review or comment for ${animeTitle}`
          }
          placeholder={
            isPt
              ? `Compartilhe sua impressão sobre ${animeTitle}…`
              : isJa
                ? `${animeTitle} の感想やレビューを書く…`
                : `Share your thoughts on ${animeTitle}…`
          }
          className="w-full resize-none rounded-[12px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-[13.5px] leading-[1.5] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/35"
        />

        <div className="flex items-center justify-between gap-3">
          {formError ? (
            <p role="alert" className="text-[12px] font-medium text-[var(--danger)]">
              {formError}
            </p>
          ) : (
            <span className="text-[11.5px] tabular-nums text-[var(--text-tertiary)]">
              {body.length}/1500
            </span>
          )}

          <button
            type="submit"
            disabled={submitting || !body.trim()}
            data-testid="community-review-submit-button"
            className="replay-primary-pill inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-[12.5px] font-semibold cursor-pointer disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            <span>{submitButtonLabel}</span>
          </button>
        </div>
      </form>

      {/* Reviews List */}
      {loading ? (
        <div className="space-y-3" aria-busy="true">
          <div className="replay-skeleton-shimmer h-20 w-full rounded-[14px]" />
          <div className="replay-skeleton-shimmer h-20 w-full rounded-[14px]" />
        </div>
      ) : animeReviews.length === 0 ? (
        <p className="py-4 text-[13px] text-[var(--text-secondary)]">
          {isPt
            ? 'Seja o primeiro a registrar um comentário ou nota para este anime.'
            : isJa
              ? 'この作品の最初のレビューを投稿してみましょう。'
              : 'Be the first member to post a review or episode comment for this anime.'}
        </p>
      ) : (
        <div className="divide-y divide-[var(--border-hairline)] rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
          {animeReviews.map((review) => {
            const isOwn = review.authorUid === currentUserUid;
            const isSpoilerHidden = review.spoiler && !revealedSpoilers[review.id];

            return (
              <article
                key={review.id}
                data-testid={`community-review-item-${review.id}`}
                className="p-4 space-y-2"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px]">
                    <span className="font-semibold text-[var(--text-primary)]">
                      {review.authorName}
                    </span>
                    <span className="text-[var(--text-tertiary)]">
                      @{review.authorHandle}
                    </span>
                    {review.rating > 0 && (
                      <>
                        <span aria-hidden="true" className="text-[var(--text-tertiary)]">
                          ·
                        </span>
                        <span className="font-semibold text-[var(--accent)] tabular-nums">
                          {review.rating}/10
                        </span>
                      </>
                    )}
                    {review.episodeNumber > 0 && (
                      <>
                        <span aria-hidden="true" className="text-[var(--text-tertiary)]">
                          ·
                        </span>
                        <span className="text-[var(--text-secondary)] tabular-nums">
                          Ep {review.episodeNumber}
                        </span>
                      </>
                    )}
                  </div>

                  {isOwn && (
                    <button
                      type="button"
                      onClick={() => void onDeleteReview(review.id)}
                      aria-label={isPt ? 'Excluir review' : 'Delete review'}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--danger)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>

                {isSpoilerHidden ? (
                  <CommunitySpoilerNotice
                    message={
                      isPt
                        ? 'Review marcada como spoiler'
                        : isJa
                          ? 'ネタバレを含むレビュー'
                          : 'Marked as spoiler'
                    }
                    revealLabel={isPt ? 'Mostrar' : isJa ? '表示' : 'Reveal'}
                    onReveal={() =>
                      setRevealedSpoilers((prev) => ({ ...prev, [review.id]: true }))
                    }
                  />
                ) : (
                  <p
                    className={cn(
                      'text-[13.5px] leading-[1.55] text-[var(--text-primary)] whitespace-pre-wrap'
                    )}
                  >
                    {review.body}
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
