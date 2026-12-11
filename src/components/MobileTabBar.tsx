import { motion, useReducedMotion } from 'motion/react';
import {
  Bookmark,
  CheckCircle2,
  CirclePlay,
  Heart,
  LayoutGrid,
} from 'lucide-react';
import type { MediaType, SidebarCollection } from '@/src/lib/games-logic';
import { useI18n } from '@/src/hooks/useI18n';
import { APPLE_SPRING_SNAPPY } from '@/src/lib/motion';
import { cn } from '@/src/lib/utils';

interface MobileTabBarProps {
  activeMediaType: MediaType;
  activeCollection: SidebarCollection;
  onSelectCollection: (collection: SidebarCollection) => void;
}

const MOBILE_TABS: Array<{
  id: SidebarCollection;
  labelKey: 'tabLibrary' | 'tabPlaying' | 'tabCompleted' | 'tabFavorites' | 'tabWishlist';
  icon: typeof LayoutGrid;
  fillWhenActive?: boolean;
}> = [
  { id: 'all', labelKey: 'tabLibrary', icon: LayoutGrid },
  { id: 'playing', labelKey: 'tabPlaying', icon: CirclePlay },
  { id: 'completed', labelKey: 'tabCompleted', icon: CheckCircle2 },
  { id: 'favorites', labelKey: 'tabFavorites', icon: Heart, fillWhenActive: true },
  { id: 'wishlist', labelKey: 'tabWishlist', icon: Bookmark, fillWhenActive: true },
];

export function MobileTabBar({
  activeMediaType,
  activeCollection,
  onSelectCollection,
}: MobileTabBarProps) {
  const { t } = useI18n();
  const prefersReducedMotion = useReducedMotion();
  const labels = activeMediaType === 'anime' ? t.animeMobile : t.mobile;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 lg:hidden">
      {/* Soft scroll edge dissolve beneath floating iOS 26 Liquid Glass capsule */}
      <div
        aria-hidden="true"
        className="replay-ios-bottom-fade pointer-events-none absolute inset-x-0 bottom-0 h-[92px]"
      />

      <div className="relative mx-auto w-full max-w-[428px] px-3.5 pb-[max(10px,env(safe-area-inset-bottom,0px))]">
        <nav
          aria-label={t.sidebar.navLabel}
          data-testid="mobile-tab-bar"
          className="replay-ios-tabbar pointer-events-auto rounded-full p-1"
        >
          <div className="grid grid-cols-5 items-center gap-0.5">
            {MOBILE_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeCollection === tab.id;
              return (
                <motion.button
                  key={tab.id}
                  type="button"
                  whileTap={prefersReducedMotion ? undefined : { scale: 0.94 }}
                  onClick={() => onSelectCollection(tab.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={cn(
                    'relative flex min-h-[48px] flex-col items-center justify-center gap-[3px] rounded-full px-1 py-1.5 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                    isActive
                      ? 'text-[var(--accent)]'
                      : 'text-[var(--text-secondary)]'
                  )}
                >
                  {isActive && (
                    <motion.span
                      layoutId="replay-ios-tabbar-active-pill"
                      aria-hidden="true"
                      transition={
                        prefersReducedMotion
                          ? { duration: 0.01 }
                          : {
                              type: 'spring',
                              stiffness: 480,
                              damping: 34,
                              mass: 0.72,
                            }
                      }
                      className="pointer-events-none absolute inset-0 rounded-full bg-black/[0.065] dark:bg-white/[0.12] shadow-[inset_0_1px_0_rgba(255,255,255,0.65)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]"
                    />
                  )}
                  <motion.span
                    animate={
                      prefersReducedMotion
                        ? undefined
                        : { scale: isActive ? 1.05 : 1 }
                    }
                    transition={APPLE_SPRING_SNAPPY}
                    className="relative z-10 inline-flex"
                  >
                    <Icon
                      className={cn(
                        'h-[20px] w-[20px] transition-colors',
                        isActive && tab.fillWhenActive && 'fill-current'
                      )}
                      strokeWidth={isActive ? 2.15 : 1.75}
                    />
                  </motion.span>
                  <span
                    className={cn(
                      'relative z-10 text-[10px] leading-none tracking-[-0.01em] whitespace-nowrap',
                      isActive ? 'font-semibold' : 'font-medium'
                    )}
                  >
                    {labels[tab.labelKey]}
                  </span>
                </motion.button>
              );
            })}
          </div>
        </nav>
      </div>
    </div>
  );
}
