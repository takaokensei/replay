import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Eye,
  EyeOff,
  Heart,
  Maximize2,
  Mic,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/src/components/ui/dialog';
import { Button } from '@/src/components/ui/button';
import { isTauriRuntime, openExternalUrl } from '@/src/lib/api';
import {
  parseAniListDescription,
  type AnimeCharacterItem,
} from '@/src/lib/games-logic';
import {
  isCharacterFavorited,
  MAX_MAL_FAVORITE_CHARACTERS,
  type FavoriteCharacterItem,
} from '@/src/lib/mal-favorites';
import { getLocaleDescriptor, interpolate } from '@/src/lib/i18n';
import { useI18n } from '@/src/hooks/useI18n';
import { APPLE_EASE } from '@/src/lib/motion';
import { cn } from '@/src/lib/utils';

interface AnimeCharacterModalProps {
  characters: AnimeCharacterItem[];
  selectedIndex: number | null;
  animeTitle: string;
  onSelectIndex: (nextIndex: number | null) => void;
  favoriteCharacters?: FavoriteCharacterItem[];
  onToggleFavoriteCharacter?: (character: FavoriteCharacterItem) => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatBirthday(
  month: number | null | undefined,
  day: number | null | undefined,
  bcp47: string
): string | null {
  if (!month && !day) return null;
  if (month && day) {
    try {
      return new Intl.DateTimeFormat(bcp47, {
        month: 'long',
        day: 'numeric',
      }).format(new Date(2000, month - 1, day));
    } catch {
      return `${month}/${day}`;
    }
  }
  if (month) {
    try {
      return new Intl.DateTimeFormat(bcp47, { month: 'long' }).format(
        new Date(2000, month - 1, 1)
      );
    } catch {
      return String(month);
    }
  }
  return null;
}

export function AnimeCharacterModal({
  characters,
  selectedIndex,
  animeTitle,
  onSelectIndex,
  favoriteCharacters = [],
  onToggleFavoriteCharacter,
}: AnimeCharacterModalProps) {
  const { locale, t } = useI18n();
  const isPt = locale === 'pt-BR';
  const [portraitFailed, setPortraitFailed] = useState(false);
  const [vaImageFailed, setVaImageFailed] = useState(false);
  const [showSpoilers, setShowSpoilers] = useState(false);
  const [portraitZoomOpen, setPortraitZoomOpen] = useState(false);

  const character =
    selectedIndex !== null &&
    selectedIndex >= 0 &&
    selectedIndex < characters.length
      ? characters[selectedIndex]
      : null;

  useEffect(() => {
    setPortraitFailed(false);
    setVaImageFailed(false);
    setShowSpoilers(false);
  }, [character?.id]);

  useEffect(() => {
    if (selectedIndex === null) {
      setPortraitZoomOpen(false);
    }
  }, [selectedIndex]);

  // Preload all cast high-res portraits when modal opens so sideways stepping is 0ms instant
  useEffect(() => {
    if (selectedIndex === null || characters.length === 0) return;
    const preloaded: HTMLImageElement[] = [];
    for (const member of characters) {
      const url = member.largeImageUrl ?? member.imageUrl;
      if (!url) continue;
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.decoding = 'async';
      img.src = url;
      preloaded.push(img);
    }
    return () => {
      preloaded.length = 0;
    };
  }, [selectedIndex !== null, characters]);

  // Left / Right keyboard navigation across the cast (works in both sheet & zoomed portrait lightbox)
  useEffect(() => {
    if (selectedIndex === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && portraitZoomOpen) {
        event.preventDefault();
        event.stopPropagation();
        setPortraitZoomOpen(false);
        return;
      }
      if (characters.length <= 1) return;
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        onSelectIndex((selectedIndex + 1) % characters.length);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        onSelectIndex(
          (selectedIndex - 1 + characters.length) % characters.length
        );
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [selectedIndex, characters.length, onSelectIndex, portraitZoomOpen]);

  const parsedBio = useMemo(
    () => parseAniListDescription(character?.description),
    [character?.description]
  );

  const bcp47 = getLocaleDescriptor(locale).bcp47;

  // Keep character facts personal & editorial (never show raw popularity/favorites counts)
  const facts = useMemo(() => {
    if (!character) return [];
    const list: Array<{ label: string; value: string; tabular?: boolean }> = [];
    if (character.age) {
      list.push({
        label: t.animeInsights.characterAgeLabel,
        value: character.age,
        tabular: true,
      });
    }
    if (character.gender) {
      list.push({
        label: t.animeInsights.characterGenderLabel,
        value: character.gender,
      });
    }
    const birthday = formatBirthday(
      character.birthMonth,
      character.birthDay,
      bcp47
    );
    if (birthday) {
      list.push({
        label: t.animeInsights.characterBirthdayLabel,
        value: birthday,
      });
    }
    if (character.bloodType) {
      list.push({
        label: t.animeInsights.characterBloodTypeLabel,
        value: character.bloodType,
      });
    }
    return list;
  }, [character, bcp47, t]);

  const portraitUrl = character?.largeImageUrl ?? character?.imageUrl ?? null;
  const roleLabel =
    character?.role === 'MAIN'
      ? t.animeInsights.roleMain
      : t.animeInsights.roleSupporting;

  const handleOpenExternal = (e: React.MouseEvent, url: string) => {
    if (isTauriRuntime()) {
      e.preventDefault();
      void openExternalUrl(url);
    }
  };

  const handleStep = (delta: number) => {
    if (selectedIndex === null || characters.length <= 1) return;
    onSelectIndex(
      (selectedIndex + delta + characters.length) % characters.length
    );
  };

  return (
    <>
      <Dialog
        open={character !== null}
        onOpenChange={(open) => {
          if (!open) {
            if (portraitZoomOpen) {
              setPortraitZoomOpen(false);
              return;
            }
            onSelectIndex(null);
          }
        }}
      >
        <DialogContent
          flush
          onEscapeKeyDown={(e) => {
            if (portraitZoomOpen) {
              e.preventDefault();
              setPortraitZoomOpen(false);
            }
          }}
          onPointerDownOutside={(e) => {
            if (portraitZoomOpen) {
              e.preventDefault();
            }
          }}
          onInteractOutside={(e) => {
            if (portraitZoomOpen) {
              e.preventDefault();
            }
          }}
          className="sm:max-w-[620px]"
          data-testid="anime-character-modal"
        >
          {character && (
            <>
              {/* Top Sheet Header: Interactive Zoomable Portrait + Identity */}
              <div className="shrink-0 border-b border-[var(--border-hairline)] px-5 pt-4 pb-5 sm:px-6 sm:pt-6">
                <div className="flex flex-col sm:flex-row items-start gap-4 sm:gap-5 pr-8">
                  <button
                    type="button"
                    onClick={() => {
                      if (portraitUrl && !portraitFailed) {
                        setPortraitZoomOpen(true);
                      }
                    }}
                    disabled={!portraitUrl || portraitFailed}
                    aria-label={interpolate(
                      t.animeInsights.characterZoomPortraitAria,
                      { name: character.name }
                    )}
                    className={cn(
                      'group relative h-[132px] w-[96px] sm:h-[148px] sm:w-[108px] shrink-0 overflow-hidden rounded-[14px] bg-[var(--bg-subtle)] ring-1 ring-inset ring-[var(--cover-ring)] shadow-[0_10px_24px_rgba(0,0,0,0.14)] dark:shadow-[0_12px_28px_rgba(0,0,0,0.45)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                      portraitUrl && !portraitFailed
                        ? 'cursor-zoom-in'
                        : 'cursor-default'
                    )}
                  >
                    {portraitUrl && !portraitFailed ? (
                      <>
                        <img
                          src={portraitUrl}
                          alt={character.name}
                          referrerPolicy="no-referrer"
                          onError={() => setPortraitFailed(true)}
                          className="h-full w-full object-cover object-top transition-transform duration-200 ease-out group-hover:scale-[1.05]"
                        />
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute right-1.5 bottom-1.5 inline-flex h-6 w-6 items-center justify-center rounded-full bg-black/55 text-white opacity-0 backdrop-blur-xs transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
                        >
                          <Maximize2 className="h-3 w-3" />
                        </span>
                      </>
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-[20px] font-semibold tracking-tight text-[var(--text-tertiary)]">
                        {getInitials(character.name)}
                      </div>
                    )}
                  </button>

                  <DialogHeader className="min-w-0 flex-1 pr-0 space-y-1.5 pt-0.5">
                    <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                      <span className="text-[var(--accent)]">{roleLabel}</span>
                      <span
                        aria-hidden="true"
                        className="mx-1.5 text-[var(--text-tertiary)]"
                      >
                        ·
                      </span>
                      <span className="truncate">{animeTitle}</span>
                    </p>

                    <DialogTitle className="text-[22px] sm:text-[24px] leading-[1.18] tracking-tight">
                      {character.name}
                    </DialogTitle>

                    {character.nativeName &&
                      character.nativeName !== character.name && (
                        <DialogDescription className="text-[13.5px] text-[var(--text-tertiary)]">
                          {character.nativeName}
                        </DialogDescription>
                      )}

                    {character.alternativeNames &&
                      character.alternativeNames.length > 0 && (
                        <p className="pt-1 text-[12px] leading-[1.45] text-[var(--text-tertiary)]">
                          <span className="text-[var(--text-secondary)]">
                            {t.animeInsights.characterAlsoKnownAs}:{' '}
                          </span>
                          {character.alternativeNames.join(' · ')}
                        </p>
                      )}

                    {onToggleFavoriteCharacter && (() => {
                      const favActive = isCharacterFavorited(favoriteCharacters, {
                        id: String(character.id),
                        name: character.name,
                      });
                      const atLimit =
                        !favActive &&
                        favoriteCharacters.length >= MAX_MAL_FAVORITE_CHARACTERS;
                      return (
                        <div className="pt-2">
                          <button
                            type="button"
                            disabled={atLimit}
                            onClick={() =>
                              onToggleFavoriteCharacter({
                                id: String(character.id),
                                name: character.name,
                                nativeName: character.nativeName ?? null,
                                imageUrl:
                                  character.imageUrl ??
                                  character.largeImageUrl ??
                                  null,
                                animeTitle,
                              })
                            }
                            data-testid="toggle-favorite-character"
                            aria-pressed={favActive}
                            className={cn(
                              'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed',
                              favActive
                                ? 'border-[var(--danger)]/40 bg-[var(--danger)]/12 text-[var(--danger)]'
                                : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                            )}
                          >
                            <Heart
                              className={cn(
                                'h-3.5 w-3.5',
                                favActive && 'fill-current'
                              )}
                            />
                            <span>
                              {favActive
                                ? isPt
                                  ? `Favorito (${favoriteCharacters.length}/${MAX_MAL_FAVORITE_CHARACTERS})`
                                  : `Favorited (${favoriteCharacters.length}/${MAX_MAL_FAVORITE_CHARACTERS})`
                                : atLimit
                                  ? isPt
                                    ? `Limite de ${MAX_MAL_FAVORITE_CHARACTERS} favoritos`
                                    : `${MAX_MAL_FAVORITE_CHARACTERS} favorites limit`
                                  : isPt
                                    ? `Favoritar (${favoriteCharacters.length}/${MAX_MAL_FAVORITE_CHARACTERS})`
                                    : `Favorite (${favoriteCharacters.length}/${MAX_MAL_FAVORITE_CHARACTERS})`}
                            </span>
                          </button>
                        </div>
                      );
                    })()}
                  </DialogHeader>
                </div>
              </div>

              {/* Scrollable Body: Facts, Bio, Spoilers & Voice Actor */}
              <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6 space-y-6">
                {/* Unboxed Editorial Facts Strip */}
                {facts.length > 0 && (
                  <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-5 gap-y-3 pb-5 border-b border-[var(--border-hairline)]">
                    {facts.map((fact) => (
                      <div key={fact.label} className="space-y-0.5">
                        <dt className="text-[11.5px] text-[var(--text-tertiary)]">
                          {fact.label}
                        </dt>
                        <dd
                          className={`text-[13.5px] font-medium text-[var(--text-primary)] ${
                            fact.tabular ? 'tabular-nums' : ''
                          }`}
                        >
                          {fact.value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}

                {/* Biography */}
                <section className="space-y-2.5">
                  <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
                    {t.animeInsights.characterBioTitle}
                  </h3>

                  {parsedBio.paragraphs.length > 0 ? (
                    <div className="space-y-3 text-[14px] leading-[1.65] text-[var(--text-secondary)]">
                      {parsedBio.paragraphs.map((paragraph, idx) => (
                        <p key={idx}>{paragraph}</p>
                      ))}
                    </div>
                  ) : parsedBio.spoilers.length === 0 ? (
                    <p className="text-[13.5px] text-[var(--text-tertiary)]">
                      {t.animeInsights.characterNoBio}
                    </p>
                  ) : null}

                  {/* Spoiler-safe disclosure block */}
                  {parsedBio.spoilers.length > 0 && (
                    <div className="pt-2 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[12px] text-[var(--text-tertiary)]">
                          {t.animeInsights.characterSpoilerNotice}
                        </span>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => setShowSpoilers((prev) => !prev)}
                          aria-expanded={showSpoilers}
                          className="h-7.5 px-2.5 text-[12px]"
                        >
                          {showSpoilers ? (
                            <EyeOff className="h-3.5 w-3.5" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {showSpoilers
                              ? t.animeInsights.characterHideSpoilers
                              : interpolate(
                                  t.animeInsights.characterShowSpoilers,
                                  { count: parsedBio.spoilers.length }
                                )}
                          </span>
                        </Button>
                      </div>

                      {showSpoilers && (
                        <div
                          data-testid="character-spoilers"
                          className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/60 p-3.5 space-y-2.5 text-[13.5px] leading-[1.6] text-[var(--text-secondary)]"
                        >
                          {parsedBio.spoilers.map((block, idx) => (
                            <p key={idx}>{block}</p>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </section>

                {/* Original Japanese Voice Actor (Seiyuu) */}
                {character.voiceActor && (
                  <section className="space-y-2.5 pt-1 border-t border-[var(--border-hairline)]">
                    <div className="flex items-center gap-1.5 pt-3">
                      <Mic
                        className="h-3.5 w-3.5 text-[var(--text-tertiary)]"
                        strokeWidth={1.85}
                      />
                      <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
                        {t.animeInsights.characterVoiceActorTitle}
                      </h3>
                    </div>

                    <div className="flex items-center gap-3.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 p-3">
                      <div className="h-11 w-11 shrink-0 overflow-hidden rounded-full bg-[var(--bg-subtle)] ring-1 ring-inset ring-[var(--cover-ring)]">
                        {character.voiceActor.imageUrl && !vaImageFailed ? (
                          <img
                            src={character.voiceActor.imageUrl}
                            alt={character.voiceActor.name}
                            referrerPolicy="no-referrer"
                            onError={() => setVaImageFailed(true)}
                            className="h-full w-full object-cover object-top"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-[12px] font-semibold text-[var(--text-tertiary)]">
                            {getInitials(character.voiceActor.name)}
                          </div>
                        )}
                      </div>

                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="truncate text-[14px] font-medium text-[var(--text-primary)]">
                          {character.voiceActor.name}
                        </p>
                        <p className="truncate text-[12px] text-[var(--text-tertiary)]">
                          {character.voiceActor.nativeName
                            ? `${character.voiceActor.nativeName} · ${t.animeInsights.characterJapaneseVoice}`
                            : t.animeInsights.characterJapaneseVoice}
                        </p>
                      </div>
                    </div>
                  </section>
                )}
              </div>

              {/* Sticky Footer: Cast Navigation + AniList Link */}
              <div className="shrink-0 flex items-center justify-between gap-3 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:px-6">
                {character.siteUrl ? (
                  <a
                    href={character.siteUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) =>
                      character.siteUrl &&
                      handleOpenExternal(e, character.siteUrl)
                    }
                    className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--accent)] hover:underline whitespace-nowrap shrink-0"
                  >
                    <span>{t.animeInsights.characterViewOnAniList}</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                ) : (
                  <span />
                )}

                {characters.length > 1 && selectedIndex !== null && (
                  <div className="flex items-center gap-1.5">
                    <span className="mr-1.5 text-[12px] text-[var(--text-tertiary)] tabular-nums">
                      {selectedIndex + 1} / {characters.length}
                    </span>
                    <Button
                      type="button"
                      variant="secondary"
                      size="icon"
                      onClick={() => handleStep(-1)}
                      aria-label={t.animeInsights.characterPrev}
                      className="h-8 w-8"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="icon"
                      onClick={() => handleStep(1)}
                      aria-label={t.animeInsights.characterNext}
                      className="h-8 w-8"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                  </div>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Fullscreen Main Cast Portrait Lightbox with Sideways Navigation & Thumbnail Strip */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {portraitZoomOpen && character && selectedIndex !== null && (
              <motion.div
                role="dialog"
                aria-modal="true"
                aria-label={character.name}
                data-testid="character-portrait-lightbox"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18, ease: APPLE_EASE }}
                onClick={() => setPortraitZoomOpen(false)}
                className="pointer-events-auto fixed inset-0 z-[70] flex flex-col items-center justify-center bg-black/85 backdrop-blur-md p-4 sm:p-8 select-none"
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setPortraitZoomOpen(false);
                  }}
                  aria-label={t.animeInsights.characterClosePortraitAria}
                  className="absolute right-5 top-5 inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 transition-colors cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>

                {characters.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleStep(-1);
                      }}
                      aria-label={t.animeInsights.characterPrev}
                      className="absolute left-4 sm:left-6 top-1/2 -translate-y-1/2 inline-flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 transition-colors cursor-pointer"
                    >
                      <ChevronLeft className="h-5 w-5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleStep(1);
                      }}
                      aria-label={t.animeInsights.characterNext}
                      className="absolute right-4 sm:right-6 top-1/2 -translate-y-1/2 inline-flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 transition-colors cursor-pointer"
                    >
                      <ChevronRight className="h-5 w-5" />
                    </button>
                  </>
                )}

                <div
                  onClick={(e) => e.stopPropagation()}
                  className="flex flex-col items-center gap-4 max-w-[92vw]"
                >
                  {/* Locked-geometry portrait stage prevents 0px collapse & caption jump during transitions */}
                  <div
                    data-testid="character-lightbox-stage"
                    className="relative h-[min(62dvh,480px)] w-[min(80vw,356px)] shrink-0"
                  >
                    <AnimatePresence initial={false}>
                      <motion.div
                        key={character.id}
                        initial={{ opacity: 0, scale: 0.985 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.99 }}
                        transition={{ duration: 0.16, ease: APPLE_EASE }}
                        className="absolute inset-0 flex items-center justify-center"
                      >
                        {portraitUrl && !portraitFailed ? (
                          <img
                            src={portraitUrl}
                            alt={character.name}
                            referrerPolicy="no-referrer"
                            decoding="sync"
                            onError={() => setPortraitFailed(true)}
                            className="h-full w-full rounded-[20px] object-cover object-top shadow-[0_28px_70px_rgba(0,0,0,0.65)] ring-1 ring-white/15 bg-white/5"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center rounded-[20px] bg-white/10 text-[36px] font-semibold text-white/70 ring-1 ring-white/15">
                            {getInitials(character.name)}
                          </div>
                        )}
                      </motion.div>
                    </AnimatePresence>
                  </div>

                  {/* Quiet Identity Caption (anchored cleanly below fixed stage) */}
                  <div className="text-center space-y-0.5">
                    <p className="text-[16px] font-semibold text-white">
                      {character.name}
                    </p>
                    <p className="text-[12.5px] text-white/70 tabular-nums">
                      {[
                        character.nativeName &&
                        character.nativeName !== character.name
                          ? character.nativeName
                          : null,
                        roleLabel,
                        `${selectedIndex + 1} / ${characters.length}`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>

                  {/* Horizontal Main Cast Thumbnail Rail */}
                  {characters.length > 1 && (
                    <div
                      role="group"
                      aria-label={t.animeInsights.castTitle}
                      className="flex items-center gap-2 overflow-x-auto max-w-[90vw] px-2 py-1"
                    >
                      {characters.map((member, idx) => {
                        const active = idx === selectedIndex;
                        const thumbUrl =
                          member.imageUrl ?? member.largeImageUrl ?? null;
                        return (
                          <button
                            key={member.id}
                            type="button"
                            onClick={() => onSelectIndex(idx)}
                            aria-label={member.name}
                            aria-current={active ? 'true' : undefined}
                            className={cn(
                              'h-14 w-10.5 shrink-0 overflow-hidden rounded-[8px] bg-white/10 transition-[opacity,transform,box-shadow] duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                              active
                                ? 'ring-2 ring-[var(--accent)] opacity-100 scale-105'
                                : 'ring-1 ring-white/15 opacity-55 hover:opacity-90'
                            )}
                          >
                            {thumbUrl ? (
                              <img
                                src={thumbUrl}
                                alt={member.name}
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover object-top"
                              />
                            ) : (
                              <span className="flex h-full w-full items-center justify-center text-[11px] font-semibold text-white/70">
                                {getInitials(member.name)}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
}
