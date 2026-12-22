const loadedImageUrls = new Set<string>();

export function isImageUrlLoaded(url: string | null | undefined): boolean {
  return Boolean(url && loadedImageUrls.has(url));
}

export function markImageUrlLoaded(url: string | null | undefined): void {
  if (url) {
    loadedImageUrls.add(url);
  }
}

export type ImageLoadingMode = 'priority' | 'eager' | 'lazy';

export interface LibraryImageHints {
  loading: 'eager' | 'lazy';
  fetchPriority?: 'high';
  loadingMode: ImageLoadingMode;
}

/**
 * Coordinates image loading and fetchPriority hints across the library viewport so
 * true above-the-fold LCP heroes (Continue Shelf cards 0–1, or Grid cards 0–1 when
 * the shelf is absent) receive exclusive fetchPriority="high", while offscreen and
 * below-the-fold images defer lazily without contending for HTTP/2 bandwidth.
 */
export function resolveLibraryImageHints(params: {
  surface: 'continue-shelf' | 'library-grid';
  index?: number;
  hasContinueShelf?: boolean;
}): LibraryImageHints {
  const idx = params.index;
  if (typeof idx !== 'number' || !Number.isFinite(idx) || idx < 0) {
    return { loading: 'lazy', loadingMode: 'lazy' };
  }

  if (params.surface === 'continue-shelf') {
    if (idx < 2) {
      return { loading: 'eager', fetchPriority: 'high', loadingMode: 'priority' };
    }
    if (idx < 4) {
      return { loading: 'eager', loadingMode: 'eager' };
    }
    return { loading: 'lazy', loadingMode: 'lazy' };
  }

  // Library grid surface (5 columns on desktop 1440px comfortable density)
  if (!params.hasContinueShelf && idx < 2) {
    return { loading: 'eager', fetchPriority: 'high', loadingMode: 'priority' };
  }
  if (idx < 5) {
    return { loading: 'eager', loadingMode: 'eager' };
  }
  return { loading: 'lazy', loadingMode: 'lazy' };
}

