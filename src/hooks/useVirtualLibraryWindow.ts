import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import {
  computeVirtualWindow,
  estimateGridRowPitch,
  isSameVirtualWindowSlice,
  resolveGridColumns,
  VIRTUAL_LIST_ROW_HEIGHT_PX,
  VIRTUALIZATION_THRESHOLD,
  type VirtualWindowSlice,
} from '@/src/lib/library-virtualizer';
import type { GridDensity } from '@/src/lib/ui-prefs';

interface UseVirtualLibraryWindowOptions {
  totalItems: number;
  viewMode: 'grid' | 'list';
  gridDensity: GridDensity;
  sidebarCollapsed: boolean;
  scrollContainerRef: RefObject<HTMLElement | null>;
  enabled?: boolean;
}

interface ViewportMetrics {
  viewportWidth: number;
  viewportHeight: number;
  containerWidth: number;
  scrollTop: number;
  listTopOffset: number;
}

function deriveSlice(
  metrics: ViewportMetrics,
  params: {
    enabled: boolean;
    totalItems: number;
    viewMode: 'grid' | 'list';
    gridDensity: GridDensity;
    sidebarCollapsed: boolean;
  }
): VirtualWindowSlice {
  const columns =
    params.viewMode === 'list'
      ? 1
      : resolveGridColumns(
          metrics.viewportWidth,
          params.gridDensity,
          params.sidebarCollapsed
        );
  const rowPitchPx =
    params.viewMode === 'list'
      ? VIRTUAL_LIST_ROW_HEIGHT_PX
      : estimateGridRowPitch(
          metrics.containerWidth,
          metrics.viewportWidth,
          columns,
          params.gridDensity
        );

  return computeVirtualWindow({
    totalItems: params.enabled ? params.totalItems : 0,
    columns,
    rowPitchPx,
    scrollTop: metrics.scrollTop,
    viewportHeight: metrics.viewportHeight,
    listTopOffset: metrics.listTopOffset,
  });
}

/**
 * Tracks viewport dimensions, container width, and rAF-throttled scroll position
 * to compute a smooth virtualized window for large (500+) game/anime libraries.
 * Only attaches scroll/resize observers when the list exceeds VIRTUALIZATION_THRESHOLD
 * and only triggers a React re-render when the mounted item range or spacer height changes.
 */
export function useVirtualLibraryWindow({
  totalItems,
  viewMode,
  gridDensity,
  sidebarCollapsed,
  scrollContainerRef,
  enabled = true,
}: UseVirtualLibraryWindowOptions): {
  stageRef: RefObject<HTMLDivElement | null>;
  slice: VirtualWindowSlice;
} {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [metrics, setMetrics] = useState<ViewportMetrics>(() => ({
    viewportWidth: typeof window !== 'undefined' ? window.innerWidth : 1440,
    viewportHeight: typeof window !== 'undefined' ? window.innerHeight : 900,
    containerWidth: 1080,
    scrollTop: 0,
    listTopOffset: 0,
  }));

  const shouldVirtualize = enabled && totalItems > VIRTUALIZATION_THRESHOLD;
  const latestParamsRef = useRef({
    enabled,
    totalItems,
    viewMode,
    gridDensity,
    sidebarCollapsed,
  });
  latestParamsRef.current = {
    enabled,
    totalItems,
    viewMode,
    gridDensity,
    sidebarCollapsed,
  };

  useEffect(() => {
    if (!shouldVirtualize || typeof window === 'undefined') return;

    let rafId: number | null = null;

    const measure = () => {
      rafId = null;
      const scrollEl = scrollContainerRef.current;
      const stageEl = stageRef.current;

      const viewportWidth = window.innerWidth || 1440;
      const viewportHeight = scrollEl
        ? scrollEl.clientHeight || window.innerHeight || 900
        : window.innerHeight || 900;

      const scrollTop = scrollEl
        ? scrollEl.scrollTop
        : window.scrollY || document.documentElement.scrollTop || 0;

      const containerWidth = stageEl
        ? stageEl.clientWidth || viewportWidth
        : Math.max(320, viewportWidth - (sidebarCollapsed ? 72 : 280));

      let listTopOffset = 0;
      if (stageEl) {
        if (scrollEl) {
          const scrollRect = scrollEl.getBoundingClientRect();
          const stageRect = stageEl.getBoundingClientRect();
          listTopOffset = Math.max(
            0,
            stageRect.top - scrollRect.top + scrollEl.scrollTop
          );
        } else {
          const stageRect = stageEl.getBoundingClientRect();
          listTopOffset = Math.max(
            0,
            stageRect.top + (window.scrollY || document.documentElement.scrollTop || 0)
          );
        }
      }

      const next: ViewportMetrics = {
        viewportWidth,
        viewportHeight,
        containerWidth,
        scrollTop,
        listTopOffset,
      };

      setMetrics((prev) => {
        const prevSlice = deriveSlice(prev, latestParamsRef.current);
        const nextSlice = deriveSlice(next, latestParamsRef.current);
        if (isSameVirtualWindowSlice(prevSlice, nextSlice)) {
          return prev;
        }
        return next;
      });
    };

    const scheduleMeasure = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(measure);
    };

    measure();
    // Schedule one follow-up frame after layout settles (e.g. post-skeleton mount)
    const settleRafId = window.requestAnimationFrame(measure);

    const scrollEl = scrollContainerRef.current;
    scrollEl?.addEventListener('scroll', scheduleMeasure, { passive: true });
    window.addEventListener('scroll', scheduleMeasure, { passive: true });
    window.addEventListener('resize', scheduleMeasure, { passive: true });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && stageRef.current) {
      resizeObserver = new ResizeObserver(scheduleMeasure);
      resizeObserver.observe(stageRef.current);
    }

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.cancelAnimationFrame(settleRafId);
      scrollEl?.removeEventListener('scroll', scheduleMeasure);
      window.removeEventListener('scroll', scheduleMeasure);
      window.removeEventListener('resize', scheduleMeasure);
      resizeObserver?.disconnect();
    };
  }, [shouldVirtualize, scrollContainerRef, sidebarCollapsed, viewMode, gridDensity]);

  const slice = useMemo(
    () =>
      deriveSlice(metrics, {
        enabled,
        totalItems,
        viewMode,
        gridDensity,
        sidebarCollapsed,
      }),
    [
      enabled,
      totalItems,
      viewMode,
      gridDensity,
      sidebarCollapsed,
      metrics,
    ]
  );

  return { stageRef, slice };
}

