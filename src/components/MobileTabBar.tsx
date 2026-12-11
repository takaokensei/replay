import { motion } from 'motion/react';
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
  const labels = activeMediaType === 'anime' ? t.animeMobile : t.mobile;

  const activeIndex = Math.max(
    0,
    MOBILE_TABS.findIndex((tab) => tab.id === activeCollection)
  );
  const hasMatchingTab = MOBILE_TABS.some((tab) => tab.id === activeCollection);

  return (
    <nav
      aria-label={t.sidebar.navLabel}
      data-testid="mobile-tab-bar"
      className="replay-glass-tabbar fixed bottom-0 left-0 right-0 z-40 lg:hidden pb-[env(safe-area-inset-bottom,0px)]"
    >
      <div className="relative grid h-[58px] grid-cols-5 items-center px-1">
        {hasMatchingTab && (
          <div
            aria-hidden="true"
            style={{ transform: `translate3d(${activeIndex * 100}%, 0, 0)` }}
            className="pointer-events-none absolute top-0 left-1 flex w-[calc((100%-8px)/5)] justify-center transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]"
          >
            <span className="h-[2px] w-7 rounded-full bg-[var(--accent)]" />
          </div>
        )}
        {MOBILE_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeCollection === tab.id;
          return (
            <motion.button
              key={tab.id}
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={() => onSelectCollection(tab.id)}
              aria-current={isActive ? 'page' : undefined}
              className={cn(
                'relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-lg px-1 transition-colors cursor-pointer',
                isActive
                  ? 'text-[var(--accent)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              )}
            >
              <motion.span
                animate={{ scale: isActive ? 1.05 : 1 }}
                transition={APPLE_SPRING_SNAPPY}
                className="inline-flex"
              >
                <Icon
                  className={cn(
                    'h-[20px] w-[20px] transition-colors',
                    isActive && tab.fillWhenActive && 'fill-current'
                  )}
                  strokeWidth={isActive ? 2.1 : 1.75}
                />
              </motion.span>
              <span className="text-[10px] font-medium leading-none tracking-[-0.01em] whitespace-nowrap">
                {labels[tab.labelKey]}
              </span>
            </motion.button>
          );
        })}
      </div>
    </nav>
  );
}
