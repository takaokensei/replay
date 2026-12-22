import type { GridDensity } from './ui-prefs.ts';

export const VIRTUALIZATION_THRESHOLD = 28;
export const DEFAULT_OVERSCAN_ROWS = 2;
export const VIRTUAL_LIST_ROW_HEIGHT_PX = 76;

/**
 * Resolves exact column count matching Tailwind responsive classes in getLibraryGridClass.
 */
export function resolveGridColumns(
  viewportWidth: number,
  density: GridDensity,
  sidebarCollapsed: boolean
): number {
  const w = Math.max(320, viewportWidth);
  if (density === 'compact') {
    if (w >= 1280) return sidebarCollapsed ? 7 : 6;
    if (w >= 1024) return sidebarCollapsed ? 6 : 5;
    if (w >= 768) return 5;
    if (w >= 640) return 4;
    return 2;
  }
  if (density === 'spacious') {
    if (w >= 1280) return sidebarCollapsed ? 5 : 4;
    if (w >= 1024) return sidebarCollapsed ? 4 : 3;
    if (w >= 768) return 3;
    return 2;
  }
  // comfortable (default)
  if (w >= 1280) return sidebarCollapsed ? 6 : 5;
  if (w >= 1024) return sidebarCollapsed ? 5 : 4;
  if (w >= 768) return 4;
  if (w >= 640) return 3;
  return 2;
}

/**
 * Resolves horizontal and vertical grid gap in pixels matching getLibraryGridClass.
 */
export function resolveGridGaps(
  viewportWidth: number,
  density: GridDensity
): { gapX: number; gapY: number } {
  const isSm = viewportWidth >= 640;
  if (density === 'compact') {
    return { gapX: isSm ? 16 : 14, gapY: isSm ? 28 : 20 };
  }
  if (density === 'spacious') {
    return { gapX: isSm ? 28 : 20, gapY: isSm ? 40 : 32 };
  }
  return { gapX: isSm ? 24 : 16, gapY: isSm ? 36 : 28 };
}

/**
 * Estimates total vertical pitch (card height + vertical gap) for one poster grid row
 * based on exact 2:3 cover aspect ratio plus card caption footer.
 */
export function estimateGridRowPitch(
  containerWidth: number,
  viewportWidth: number,
  columns: number,
  density: GridDensity
): number {
  const safeCols = Math.max(1, columns);
  const { gapX, gapY } = resolveGridGaps(viewportWidth, density);
  const safeWidth = Math.max(240, containerWidth);
  const cardWidth = Math.max(96, (safeWidth - gapX * (safeCols - 1)) / safeCols);
  const posterHeight = cardWidth * 1.5; // aspect-[2/3]
  const footerHeight = 62; // title + meta line + margin
  return Math.round(posterHeight + footerHeight + gapY);
}

export interface VirtualWindowInput {
  totalItems: number;
  columns: number;
  rowPitchPx: number;
  scrollTop: number;
  viewportHeight: number;
  listTopOffset?: number;
  overscanRows?: number;
  threshold?: number;
}

export interface VirtualWindowSlice {
  isVirtualized: boolean;
  columns: number;
  totalRows: number;
  startRow: number;
  endRow: number;
  startIndex: number;
  endIndex: number;
  topSpacerPx: number;
  bottomSpacerPx: number;
  totalHeightPx: number;
}

/**
 * Computes the visible item slice and top/bottom spacer heights for windowed rendering.
 * Keeps mounted DOM nodes constant even for 500–2,000+ item collections.
 */
export function computeVirtualWindow(
  input: VirtualWindowInput
): VirtualWindowSlice {
  const totalItems = Math.max(0, Math.floor(input.totalItems));
  const columns = Math.max(1, Math.floor(input.columns));
  const rowPitchPx = Math.max(24, Math.round(input.rowPitchPx));
  const overscanRows = Math.max(
    1,
    Math.floor(input.overscanRows ?? DEFAULT_OVERSCAN_ROWS)
  );
  const threshold = Math.max(
    1,
    Math.floor(input.threshold ?? VIRTUALIZATION_THRESHOLD)
  );
  const totalRows = Math.ceil(totalItems / columns);

  if (totalItems === 0) {
    return {
      isVirtualized: false,
      columns,
      totalRows: 0,
      startRow: 0,
      endRow: 0,
      startIndex: 0,
      endIndex: 0,
      topSpacerPx: 0,
      bottomSpacerPx: 0,
      totalHeightPx: 0,
    };
  }

  if (totalItems <= threshold) {
    return {
      isVirtualized: false,
      columns,
      totalRows,
      startRow: 0,
      endRow: totalRows,
      startIndex: 0,
      endIndex: totalItems,
      topSpacerPx: 0,
      bottomSpacerPx: 0,
      totalHeightPx: totalRows * rowPitchPx,
    };
  }

  const listTopOffset = Math.max(0, input.listTopOffset ?? 0);
  const viewportHeight = Math.max(320, input.viewportHeight);
  const relativeScrollTop = Math.max(0, input.scrollTop - listTopOffset);

  const visibleStartRow = Math.floor(relativeScrollTop / rowPitchPx);
  const visibleRowCount = Math.ceil(viewportHeight / rowPitchPx) + 1;

  const startRow = Math.max(0, visibleStartRow - overscanRows);
  const endRow = Math.min(
    totalRows,
    visibleStartRow + visibleRowCount + overscanRows
  );

  const startIndex = Math.min(totalItems, startRow * columns);
  const endIndex = Math.min(totalItems, endRow * columns);

  const topSpacerPx = startRow * rowPitchPx;
  const bottomSpacerPx = Math.max(0, (totalRows - endRow) * rowPitchPx);

  return {
    isVirtualized: true,
    columns,
    totalRows,
    startRow,
    endRow,
    startIndex,
    endIndex,
    topSpacerPx,
    bottomSpacerPx,
    totalHeightPx: totalRows * rowPitchPx,
  };
}

/**
 * Shallow-compares two virtual window slices so scroll handlers only trigger
 * a React re-render when the mounted item range or spacer geometry actually changes.
 */
export function isSameVirtualWindowSlice(
  a: VirtualWindowSlice,
  b: VirtualWindowSlice
): boolean {
  return (
    a.isVirtualized === b.isVirtualized &&
    a.columns === b.columns &&
    a.totalRows === b.totalRows &&
    a.startRow === b.startRow &&
    a.endRow === b.endRow &&
    a.startIndex === b.startIndex &&
    a.endIndex === b.endIndex &&
    a.topSpacerPx === b.topSpacerPx &&
    a.bottomSpacerPx === b.bottomSpacerPx
  );
}

