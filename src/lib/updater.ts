export interface ParsedReleaseNotes {
  summary: string | null;
  highlights: string[];
}

export function normalizeSemver(raw: string): [number, number, number] | null {
  const cleaned = raw.trim().replace(/^v/i, '').split(/[-+]/)[0];
  const parts = cleaned.split('.');
  if (parts.length < 2 || parts.length > 3) return null;
  const nums = [
    Number(parts[0]),
    Number(parts[1]),
    parts.length === 3 ? Number(parts[2]) : 0,
  ];
  if (nums.some((n) => !Number.isInteger(n) || n < 0)) return null;
  return [nums[0], nums[1], nums[2]];
}

/**
 * Returns 1 if target > current, -1 if target < current, 0 if equal or invalid.
 */
export function compareSemver(current: string, target: string): -1 | 0 | 1 {
  const a = normalizeSemver(current);
  const b = normalizeSemver(target);
  if (!a || !b) return 0;
  for (let i = 0; i < 3; i += 1) {
    if (b[i] > a[i]) return 1;
    if (b[i] < a[i]) return -1;
  }
  return 0;
}

export function computeDownloadPercent(
  downloadedBytes: number,
  totalBytes: number | null | undefined
): number {
  if (!totalBytes || totalBytes <= 0 || !Number.isFinite(totalBytes)) {
    return 0;
  }
  if (!Number.isFinite(downloadedBytes) || downloadedBytes <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round((downloadedBytes / totalBytes) * 100)));
}

export function formatBytesPt(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    const kb = Math.max(1, Math.round(bytes / 1024));
    return `${kb} KB`;
  }
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1).replace('.', ',')} MB`;
}

/**
 * Parses GitHub Release markdown notes into plain-text summary and bullet points
 * for safe React rendering without raw HTML injection.
 */
export function parseReleaseNotes(rawBody?: string | null): ParsedReleaseNotes {
  if (!rawBody || !rawBody.trim()) {
    return { summary: null, highlights: [] };
  }

  const lines = rawBody
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const highlights: string[] = [];
  let summary: string | null = null;

  for (const line of lines) {
    if (/^#{1,6}\s+/.test(line)) continue;
    const bulletMatch = line.match(/^[-*•]\s+(.+)$/);
    if (bulletMatch) {
      const clean = bulletMatch[1]
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .trim();
      if (clean) highlights.push(clean);
      continue;
    }

    if (!summary) {
      const clean = line
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .trim();
      if (clean) summary = clean;
    }
  }

  return {
    summary,
    highlights: highlights.slice(0, 8),
  };
}

export function formatReleaseDatePt(rawDate?: string | null): string | null {
  if (!rawDate) return null;
  const parsed = new Date(rawDate);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString('pt-BR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function mapUpdaterErrorToPt(error: unknown): string {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : '';
  const lower = message.toLowerCase();

  if (lower.includes('pubkey') || lower.includes('signature') || lower.includes('base64')) {
    return 'A chave pública de assinatura ainda não foi configurada no tauri.conf.json.';
  }
  if (lower.includes('404') || lower.includes('not found') || lower.includes('valid release json')) {
    return 'Nenhuma release publicada com latest.json foi encontrada no repositório GitHub ainda.';
  }
  if (lower.includes('network') || lower.includes('dns') || lower.includes('timed out')) {
    return 'Sem conexão com o GitHub no momento. Tente novamente em instantes.';
  }
  return 'Não foi possível verificar atualizações agora.';
}

export type UpdaterStatus =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'installing'
  | 'error';

export type UpdaterAction = 'check' | 'install';

/**
 * Prevents overlapping updater checks or duplicate binary downloads across
 * rapid clicks and startup background checks.
 */
export function canStartUpdaterAction(
  status: UpdaterStatus,
  action: UpdaterAction,
  hasPendingUpdate = false
): boolean {
  if (action === 'check') {
    return status !== 'checking' && status !== 'downloading' && status !== 'ready';
  }
  return hasPendingUpdate && (status === 'available' || status === 'error');
}


export function updatePreferences(value: unknown) {
  const prefs = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  return {
    preview: prefs.preview === true,
    automatic: prefs.automatic !== false,
    background: prefs.background !== false,
  };
}

export type Connection = { saveData?: boolean; type?: string; effectiveType?: string; metered?: boolean };
export function mayDownload(connection?: Connection) {
  return !connection?.saveData && !connection?.metered && connection?.type !== 'cellular'
    && !['slow-2g', '2g', '3g'].includes(connection?.effectiveType ?? '');
}

export function updaterIssue(error: unknown) {
  const text = String(error).toLowerCase();
  if (/pubkey|installation/.test(text)) return 'unsupported';
  if (/signature|signed version|minisign|base64/.test(text)) return 'signature';
  if (/space|disk full|os error (112|28)/.test(text)) return 'disk';
  if (/manifest|json|404|release|target/.test(text)) return 'manifest';
  if (/network|request|connect|timeout|timed out|dns|offline|body|stream/.test(text)) return 'network';
  return 'installFailed';
}
