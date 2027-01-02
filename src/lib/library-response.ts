type LibraryResult = 'games' | 'game' | 'updatedCount' | 'deleted' | 'deletedCount' | 'export';

function isGame(value: unknown): boolean {
  return Boolean(value && typeof value === 'object' && 'id' in value &&
    Number.isSafeInteger(value.id) && Number(value.id) > 0 &&
    'title' in value && typeof value.title === 'string' && value.title.trim());
}

export function libraryServiceError(locale: string): string {
  return locale.startsWith('pt')
    ? 'Não foi possível confirmar a resposta do serviço da biblioteca. Tente novamente.'
    : locale.startsWith('ja')
      ? 'ライブラリサービスからの応答を確認できませんでした。再試行してください。'
      : 'Could not verify the library service response. Please try again.';
}

// An installed WebView can return index.html with 200 for an unresolved API path.
// Validate before changing saved data, acknowledging a queued write or exporting.
export async function readLibraryResponse(response: Response, key: LibraryResult, locale: string) {
  const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  const body = type === 'application/json' ? await response.json().catch(() => null) : null;
  if (!response.ok) {
    if (typeof body?.error === 'string') return body;
    // Preserve transient HTTP status handling for proxies returning a non-JSON error page.
    if (response.status >= 502 || response.status === 408 || response.status === 429) {
      return { error: libraryServiceError(locale) };
    }
  } else if (body && typeof body === 'object' && !body.error) {
    switch (key) {
      case 'games':
        if (Array.isArray(body.games) && body.games.every(isGame)) return body;
        break;
      case 'game':
        if (isGame(body.game)) return body;
        break;
      case 'deleted':
        if (body.deleted === true) return body;
        break;
      case 'export':
        if (body.app === 'REPLAY' && Array.isArray(body.games)) return body;
        break;
      default:
        if (Number.isSafeInteger(body[key]) && body[key] >= 0) return body;
    }
  }
  throw new Error(libraryServiceError(locale));
}
