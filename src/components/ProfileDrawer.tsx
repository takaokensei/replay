import { useEffect, useMemo } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeftRight,
  Clock,
  Gamepad2,
  Heart,
  Moon,
  Star,
  Sun,
  Trophy,
  Tv,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { UserAvatar } from '@/src/components/UserAvatar';
import { GameCover } from '@/src/components/GameCover';
import {
  computeProfileStats,
  getItemMediaType,
  type GameItem,
  type MediaType,
} from '@/src/lib/games-logic';
import { useI18n } from '@/src/hooks/useI18n';
import type { ThemeMode, ThemeTransitionOrigin } from '@/src/hooks/useTheme';
import { APPLE_EASE } from '@/src/lib/motion';
import { cn } from '@/src/lib/utils';

interface ProfileDrawerProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
  allItems: GameItem[];
  reduceTransparency: boolean;
  theme: ThemeMode;
  onToggleTheme: (origin?: ThemeTransitionOrigin) => void;
  onSelectMediaType: (mediaType: MediaType) => void;
  onSelectItem: (item: GameItem) => void;
  onOpenImportExport: () => void;
}

export function ProfileDrawer({
  open,
  onClose,
  user,
  allItems,
  reduceTransparency,
  theme,
  onToggleTheme,
  onSelectMediaType,
  onSelectItem,
  onOpenImportExport,
}: ProfileDrawerProps) {
  const { t, translateGenre } = useI18n();
  const stats = useMemo(() => computeProfileStats(allItems), [allItems]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const displayName =
    user?.displayName || user?.email?.split('@')[0] || t.profile.localCollector;
  const subtitle = user?.email || t.toolbar.localDemoMode;

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label={t.profile.drawerAria}
          data-testid="profile-drawer"
        >
          {/* Functional backdrop blur over main library canvas (opaque fallback under Reduce Transparency) */}
          <motion.div
            key="profile-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: APPLE_EASE }}
            onClick={onClose}
            aria-hidden="true"
            className={cn(
              'fixed inset-0 transition-opacity',
              reduceTransparency
                ? 'bg-black/45'
                : 'bg-black/18 dark:bg-black/38 backdrop-blur-[6px]'
            )}
          />

          {/* Floating Inset Right-Side macOS Tahoe Liquid Glass Inspector Drawer */}
          <motion.aside
            key="profile-sheet"
            initial={{ x: '100%', opacity: 0.6 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: '100%', opacity: 0.6 }}
            transition={{ duration: 0.26, ease: APPLE_EASE }}
            className="relative z-10 h-full w-full max-w-[408px] p-2.5 sm:p-3.5"
          >
            <div className="replay-glass-sidebar-panel flex h-full w-full flex-col overflow-hidden rounded-[22px]">
              {/* Top Header */}
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-5 py-4">
                <h2 className="apple-display text-[17px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                  {t.profile.drawerTitle}
                </h2>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={t.profile.closeProfile}
                  data-testid="close-profile-drawer"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  <X className="h-4 w-4" strokeWidth={2.1} />
                </button>
              </div>

              {/* Scrollable Profile Inspector Body */}
              <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6">
                {/* Identity Header */}
                <div className="flex items-center gap-3.5">
                  <UserAvatar user={user} size="md" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[16px] font-semibold text-[var(--text-primary)]">
                      {displayName}
                    </p>
                    <p className="truncate text-[12.5px] text-[var(--text-secondary)]">
                      {subtitle}
                    </p>
                    <p className="mt-1 inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--accent)]">
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]"
                      />
                      <span>
                        {user
                          ? t.profile.syncedAccount
                          : t.toolbar.localDemoMode}
                      </span>
                    </p>
                  </div>
                </div>

                {/* 2x2 Library Overview Metrics */}
                <section aria-label={t.profile.overviewSection} className="space-y-2.5">
                  <h3 className="px-0.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-tertiary)]">
                    {t.profile.overviewSection}
                  </h3>

                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectMediaType('game');
                        onClose();
                      }}
                      className="flex flex-col justify-between rounded-2xl border border-[var(--border-hairline)] dark:border-white/[0.09] bg-[var(--bg-surface)]/85 dark:bg-white/[0.05] p-3.5 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface)] dark:hover:bg-white/[0.08] cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2 text-[var(--text-secondary)]">
                        <span className="min-w-0 truncate text-[12px] font-medium">
                          {t.profile.gamesStat}
                        </span>
                        <Gamepad2 className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                      </div>
                      <p className="mt-2 apple-display text-[24px] font-bold leading-none text-[var(--text-primary)] tabular-nums">
                        {stats.gamesCount}
                      </p>
                      <p className="mt-1 text-[11.5px] text-[var(--text-tertiary)] tabular-nums">
                        {stats.gamesCompleted} {t.profile.completedLabel.toLowerCase()}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        onSelectMediaType('anime');
                        onClose();
                      }}
                      className="flex flex-col justify-between rounded-2xl border border-[var(--border-hairline)] dark:border-white/[0.09] bg-[var(--bg-surface)]/85 dark:bg-white/[0.05] p-3.5 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface)] dark:hover:bg-white/[0.08] cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2 text-[var(--text-secondary)]">
                        <span className="min-w-0 truncate text-[12px] font-medium">
                          {t.profile.animeStat}
                        </span>
                        <Tv className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                      </div>
                      <p className="mt-2 apple-display text-[24px] font-bold leading-none text-[var(--text-primary)] tabular-nums">
                        {stats.animeCount}
                      </p>
                      <p className="mt-1 text-[11.5px] text-[var(--text-tertiary)] tabular-nums">
                        {stats.animeCompleted} {t.profile.completedLabel.toLowerCase()}
                      </p>
                    </button>

                    <div
                      data-testid="profile-hours-card"
                      className="flex flex-col justify-between rounded-2xl border border-[var(--border-hairline)] dark:border-white/[0.09] bg-[var(--bg-surface)]/85 dark:bg-white/[0.05] p-3.5"
                    >
                      <div className="flex items-center justify-between gap-1.5 text-[var(--text-secondary)]">
                        <span className="min-w-0 truncate text-[11.5px] font-medium">
                          {t.profile.hoursLogged}
                        </span>
                        <Clock className="h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)]" />
                      </div>
                      <p className="mt-2 apple-display text-[22px] font-bold leading-none text-[var(--text-primary)] tabular-nums">
                        {stats.totalHours}
                        <span className="ml-0.5 text-[13px] font-medium text-[var(--text-tertiary)]">
                          {t.sidebar.hoursShort}
                        </span>
                      </p>
                    </div>

                    <div
                      data-testid="profile-episodes-card"
                      className="flex flex-col justify-between rounded-2xl border border-[var(--border-hairline)] dark:border-white/[0.09] bg-[var(--bg-surface)]/85 dark:bg-white/[0.05] p-3.5"
                    >
                      <div className="flex items-center justify-between gap-1.5 text-[var(--text-secondary)]">
                        <span className="min-w-0 truncate text-[11.5px] font-medium">
                          {t.profile.episodesWatched}
                        </span>
                        <Tv className="h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)]" />
                      </div>
                      <p className="mt-2 apple-display text-[22px] font-bold leading-none text-[var(--text-primary)] tabular-nums">
                        {stats.totalEpisodesWatched}
                        <span className="ml-1 text-[13px] font-medium text-[var(--text-tertiary)]">
                          {t.media.episodesShort}
                        </span>
                      </p>
                    </div>
                  </div>
                </section>

                {/* Apple Grouped Inset Highlights */}
                <section aria-label={t.profile.highlightsSection} className="space-y-2.5">
                  <h3 className="px-0.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-tertiary)]">
                    {t.profile.highlightsSection}
                  </h3>

                  <div className="divide-y divide-[var(--border-hairline)] dark:divide-white/[0.07] rounded-2xl border border-[var(--border-hairline)] dark:border-white/[0.09] bg-[var(--bg-surface)]/85 dark:bg-white/[0.05]">
                    <div className="flex items-center justify-between px-3.5 py-2.5 text-[13px]">
                      <span className="inline-flex items-center gap-2 text-[var(--text-secondary)]">
                        <Star className="h-3.5 w-3.5 text-[var(--favorite)]" />
                        <span>{t.profile.averageRating}</span>
                      </span>
                      <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                        {stats.averageRating !== null
                          ? `${stats.averageRating} / 5`
                          : '—'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between px-3.5 py-2.5 text-[13px]">
                      <span className="inline-flex items-center gap-2 text-[var(--text-secondary)]">
                        <Heart className="h-3.5 w-3.5 text-[var(--danger)]" />
                        <span>{t.profile.favoritesLabel}</span>
                      </span>
                      <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                        {stats.favoritesCount}
                      </span>
                    </div>

                    {stats.totalAchievements > 0 && (
                      <div className="flex items-center justify-between px-3.5 py-2.5 text-[13px]">
                        <span className="inline-flex items-center gap-2 text-[var(--text-secondary)]">
                          <Trophy className="h-3.5 w-3.5 text-[var(--favorite)]" />
                          <span>{t.profile.trophiesUnlocked}</span>
                        </span>
                        <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                          {stats.totalAchievements}
                        </span>
                      </div>
                    )}

                    {stats.topPlatform && (
                      <div className="flex items-center justify-between px-3.5 py-2.5 text-[13px]">
                        <span className="text-[var(--text-secondary)]">
                          {t.profile.topPlatform}
                        </span>
                        <span className="font-medium text-[var(--text-primary)] truncate max-w-[160px]">
                          {stats.topPlatform}
                        </span>
                      </div>
                    )}

                    {stats.topGenre && (
                      <div className="flex items-center justify-between px-3.5 py-2.5 text-[13px]">
                        <span className="text-[var(--text-secondary)]">
                          {t.profile.topGenre}
                        </span>
                        <span className="font-medium text-[var(--text-primary)] truncate max-w-[160px]">
                          {translateGenre(stats.topGenre)}
                        </span>
                      </div>
                    )}
                  </div>
                </section>

                {/* Pinned Favorites Mini-Shelf */}
                <section aria-label={t.profile.recentFavorites} className="space-y-2.5">
                  <h3 className="px-0.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-tertiary)]">
                    {t.profile.recentFavorites}
                  </h3>

                  {stats.recentFavorites.length === 0 ? (
                    <p className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/55 px-3.5 py-4 text-[12.5px] text-[var(--text-tertiary)]">
                      {t.profile.noFavoritesYet}
                    </p>
                  ) : (
                    <div className="grid grid-cols-4 gap-2.5">
                      {stats.recentFavorites.map((fav) => (
                        <button
                          key={fav.id}
                          type="button"
                          onClick={() => {
                            onSelectMediaType(getItemMediaType(fav));
                            onSelectItem(fav);
                            onClose();
                          }}
                          title={fav.title}
                          aria-label={fav.title}
                          className="group text-left focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded-[10px] cursor-pointer"
                        >
                          <GameCover
                            title={fav.title}
                            developer={fav.developer}
                            releaseYear={fav.releaseYear}
                            coverUrl={fav.coverUrl}
                            accentTone={fav.accentTone}
                            compact
                            className="rounded-[10px] transition-transform duration-150 group-hover:-translate-y-0.5"
                          />
                        </button>
                      ))}
                    </div>
                  )}
                </section>
              </div>

              {/* Bottom Quick Actions Footer */}
              <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--border-hairline)] px-4 py-3">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenImportExport();
                  }}
                  className="inline-flex h-8.5 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)]/80 px-3 text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors cursor-pointer"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <span>{t.sidebar.importExport}</span>
                </button>

                <button
                  type="button"
                  onClick={(e) =>
                    onToggleTheme({
                      clientX: e.clientX,
                      clientY: e.clientY,
                      currentTarget: e.currentTarget,
                    })
                  }
                  className="inline-flex h-8.5 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)]/80 px-3 text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors cursor-pointer"
                >
                  {theme === 'dark' ? (
                    <Sun className="h-3.5 w-3.5" />
                  ) : (
                    <Moon className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {theme === 'dark' ? t.sidebar.lightMode : t.sidebar.darkMode}
                  </span>
                </button>
              </div>
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
