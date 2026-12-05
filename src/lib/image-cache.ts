const loadedImageUrls = new Set<string>();

export function isImageUrlLoaded(url: string | null | undefined): boolean {
  return Boolean(url && loadedImageUrls.has(url));
}

export function markImageUrlLoaded(url: string | null | undefined): void {
  if (url) {
    loadedImageUrls.add(url);
  }
}
