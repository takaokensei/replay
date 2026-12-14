import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import {
  computeVirtualWindow,
  estimateGridRowPitch,
  resolveGridColumns,
  VIRTUAL_LIST_ROW_HEIGHT_PX,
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

/**
 * Tracks viewport dimensions, container width, and rAF-throttled scroll position
 * to compute a smooth virtualized window for large (500+) game/anime libraries.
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
  const [metrics, setMetrics] = useState(() => ({
    viewportWidth: typeof window !== 'undefined' ? window.innerWidth : 1440,
    viewportHeight: typeof window !== 'undefined' ? window.innerHeight : 900,
    containerWidth: 1080,
    scrollTop: 0,
    listTopOffset: 0,
  }));

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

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

      setMetrics((prev) => {
        if (
          Math.abs(prev.scrollTop - scrollTop) < 16 &&
          Math.abs(prev.containerWidth - containerWidth) < 8 &&
          prev.viewportWidth === viewportWidth &&
          Math.abs(prev.viewportHeight - viewportHeight) < 8 &&
          Math.abs(prev.listTopOffset - listTopOffset) < 16
        ) {
          return prev;
        }
        return {
          viewportWidth,
          viewportHeight,
          containerWidth,
          scrollTop,
          listTopOffset,
        };
      });
    };

    const scheduleMeasure = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(measure);
    };

    measure();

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
      scrollEl?.removeEventListener('scroll', scheduleMeasure);
      window.removeEventListener('scroll', scheduleMeasure);
      window.removeEventListener('resize', scheduleMeasure);
      resizeObserver?.disconnect();
    };
  }, [enabled, scrollContainerRef, sidebarCollapsed, viewMode, gridDensity]);

  const slice = useMemo(() => {
    const columns =
      viewMode === 'list'
        ? 1
        : resolveGridColumns(
            metrics.viewportWidth,
            gridDensity,
            sidebarCollapsed
          );
    const rowPitchPx =
      viewMode === 'list'
        ? VIRTUAL_LIST_ROW_HEIGHT_PX
        : estimateGridRowPitch(
            metrics.containerWidth,
            metrics.viewportWidth,
            columns,
            gridDensity
          );

    return computeVirtualWindow({
      totalItems: enabled ? totalItems : 0,
      columns,
      rowPitchPx,
      scrollTop: metrics.scrollTop,
      viewportHeight: metrics.viewportHeight,
      listTopOffset: metrics.listTopOffset,
    });
  }, [
    enabled,
    totalItems,
    viewMode,
    gridDensity,
    sidebarCollapsed,
    metrics.viewportWidth,
    metrics.viewportHeight,
    metrics.containerWidth,
    metrics.scrollTop,
    metrics.listTopOffset,
  ]);

  return { stageRef, slice };
}
