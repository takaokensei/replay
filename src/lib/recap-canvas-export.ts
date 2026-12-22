import { buildApiUrl } from '@/src/lib/api';
import type { AppLocale } from '@/src/lib/i18n';
import {
  getRecapExportDimensions,
  type RecapCardFormat,
  type RecapCardTheme,
  type ReplayRecapData,
} from '@/src/lib/activity-recap';

import type { RecapGenreShare } from '@/src/lib/recap-insights';

export interface RenderRecapPngOptions {
  recap: ReplayRecapData;
  profileName: string;
  format: RecapCardFormat;
  cardTheme: RecapCardTheme;
  locale: AppLocale;
  personaTitle?: string;
  genreShares?: readonly RecapGenreShare[];
}

const FONT_STACK =
  '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Helvetica Neue", system-ui, sans-serif';

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function truncateCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let clipped = text;
  while (clipped.length > 1 && ctx.measureText(`${clipped}…`).width > maxWidth) {
    clipped = clipped.slice(0, -1);
  }
  return `${clipped.trimEnd()}…`;
}

function wrapCanvasLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(truncateCanvasText(ctx, current, maxWidth));
  }
  return lines;
}

function loadRawImage(src: string, timeoutMs = 2600): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    const timer = window.setTimeout(() => resolve(null), timeoutMs);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

async function loadImageSafe(url: string | null): Promise<HTMLImageElement | null> {
  if (!url || typeof window === 'undefined') return null;
  if (/^https:\/\//i.test(url)) {
    const proxied = buildApiUrl(`/api/recap/media-proxy?url=${encodeURIComponent(url)}`);
    const viaProxy = await loadRawImage(proxied, 3600);
    if (viaProxy) return viaProxy;
  }
  return loadRawImage(url, 2200);
}

function drawCoverFallback(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  title: string,
  isDark: boolean
) {
  ctx.fillStyle = isDark ? '#242428' : '#E8E8ED';
  ctx.fillRect(x, y, w, h);

  ctx.fillStyle = isDark ? 'rgba(255,255,255,0.72)' : 'rgba(29,29,31,0.72)';
  ctx.font = `700 ${Math.round(w * 0.24)}px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const initials = title
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
  ctx.fillText(initials || 'R', x + w / 2, y + h / 2);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

function drawCoverThumb(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  title: string,
  isDark: boolean,
  ringColor: string
) {
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.clip();

  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
    const drawW = img.naturalWidth * scale;
    const drawH = img.naturalHeight * scale;
    const dx = x + (w - drawW) / 2;
    const dy = y + (h - drawH) / 2;
    try {
      ctx.drawImage(img, dx, dy, drawW, drawH);
    } catch {
      drawCoverFallback(ctx, x, y, w, h, title, isDark);
    }
  } else {
    drawCoverFallback(ctx, x, y, w, h, title, isDark);
  }
  ctx.restore();

  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.strokeStyle = ringColor;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

/**
 * Renders a razor-sharp HD PNG (2160×2700 Poster 4:5 or 2560×1440 Widescreen 16:9)
 * strictly adhering to REPLAY's neutral Apple palette + Apple Blue accent.
 */
export async function renderReplayRecapPngBlob(
  options: RenderRecapPngOptions
): Promise<Blob> {
  const { recap, profileName, format, cardTheme, locale, personaTitle, genreShares } = options;
  const { width, height } = getRecapExportDimensions(format);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }

  const isDark = cardTheme === 'dark';
  const palette = isDark
    ? {
        bg: '#111113',
        surface: '#1C1C1F',
        surfaceSoft: '#252529',
        border: 'rgba(255, 255, 255, 0.11)',
        textPrimary: '#F5F5F7',
        textSecondary: '#A1A1A6',
        textTertiary: '#6E6E73',
        accent: '#0A84FF',
        accentSoft: 'rgba(10, 132, 255, 0.16)',
        barIdle: 'rgba(255, 255, 255, 0.12)',
      }
    : {
        bg: '#F5F5F7',
        surface: '#FFFFFF',
        surfaceSoft: '#EFEFF4',
        border: 'rgba(0, 0, 0, 0.09)',
        textPrimary: '#1D1D1F',
        textSecondary: '#6E6E73',
        textTertiary: '#86868B',
        accent: '#007AFF',
        accentSoft: 'rgba(0, 122, 255, 0.12)',
        barIdle: 'rgba(0, 0, 0, 0.09)',
      };

  const labels =
    locale === 'en'
      ? {
          hoursLogged: recap.period === 'all' ? 'Total hours' : 'Hours logged',
          completed: 'Completed',
          episodes: 'Episodes',
          activeDays: 'Active days',
          avgRating: 'Average rating',
          topTitles: 'Standout titles',
          monthlyRhythm: 'Monthly rhythm',
          topGenre: 'Top genre',
          topStudio: 'Top studio',
          topPlatform: 'Top platform',
          persona: 'Your persona',
          genreDna: 'Genre balance',
          footerNote: 'Personal Library Archive',
        }
      : locale === 'ja'
        ? {
            hoursLogged: recap.period === 'all' ? '総プレイ時間' : '記録時間',
            completed: '完了作品',
            episodes: '視聴話数',
            activeDays: 'アクティブ日数',
            avgRating: '平均評価',
            topTitles: 'ベスト作品',
            monthlyRhythm: '月間リズム',
            topGenre: '最多ジャンル',
            topStudio: '最多スタジオ',
            topPlatform: '主要プラットフォーム',
            persona: 'あなたのペルソナ',
            genreDna: 'ジャンル構成',
            footerNote: 'パーソナルライブラリ',
          }
        : {
            hoursLogged: recap.period === 'all' ? 'Horas totais' : 'Horas registradas',
            completed: 'Concluídos',
            episodes: 'Episódios',
            activeDays: 'Dias ativos',
            avgRating: 'Nota média',
            topTitles: 'Títulos em destaque',
            monthlyRhythm: 'Ritmo mensal',
            topGenre: 'Gênero principal',
            topStudio: 'Estúdio destaque',
            topPlatform: 'Plataforma principal',
            persona: 'Sua persona',
            genreDna: 'DNA de gêneros',
            footerNote: 'Acervo Pessoal',
          };

  // Preload up to 5 top title covers (gracefully falls back if CORS blocks)
  const coverImages = await Promise.all(
    recap.topTitles.slice(0, 5).map((item) => loadImageSafe(item.coverUrl))
  );

  // Canvas base fill (calm neutral studio tone, zero decorative gradients)
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle single-plane architectural sheet inset
  const outerMargin = format === 'poster' ? 96 : 84;
  const sheetX = outerMargin;
  const sheetY = outerMargin;
  const sheetW = width - outerMargin * 2;
  const sheetH = height - outerMargin * 2;

  ctx.save();
  drawRoundedRect(ctx, sheetX, sheetY, sheetW, sheetH, 52);
  ctx.fillStyle = palette.surface;
  ctx.fill();
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.restore();

  const pad = format === 'poster' ? 108 : 96;
  const innerX = sheetX + pad;
  const innerY = sheetY + pad;
  const innerW = sheetW - pad * 2;

  // Brand + Period Header Row
  // Minimal REPLAY rounded-square emblem
  const emblemSize = 54;
  ctx.save();
  drawRoundedRect(ctx, innerX, innerY - 4, emblemSize, emblemSize, 14);
  ctx.fillStyle = palette.accent;
  ctx.fill();
  // Clean geometric play triangle inside emblem
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.moveTo(innerX + 20, innerY + 11);
  ctx.lineTo(innerX + 40, innerY + 23);
  ctx.lineTo(innerX + 20, innerY + 35);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = palette.textPrimary;
  ctx.font = `700 34px ${FONT_STACK}`;
  ctx.fillText('REPLAY', innerX + emblemSize + 20, innerY + 35);

  ctx.fillStyle = palette.textSecondary;
  ctx.font = `500 30px ${FONT_STACK}`;
  ctx.textAlign = 'right';
  ctx.fillText(
    truncateCanvasText(ctx, `${profileName} · ${recap.periodLabel}`, innerW * 0.55),
    innerX + innerW,
    innerY + 34
  );
  ctx.textAlign = 'left';

  // Hairline rule under header
  const headerBottomY = innerY + 86;
  ctx.fillStyle = palette.border;
  ctx.fillRect(innerX, headerBottomY, innerW, 2);

  // Metrics to showcase
  const primaryMetricValue =
    recap.totalHours > 0
      ? `${recap.totalHours.toLocaleString(locale)} h`
      : recap.episodesWatched > 0
        ? `${recap.episodesWatched.toLocaleString(locale)} ep`
        : `${recap.totalTitles.toLocaleString(locale)}`;

  const kpiCards = [
    {
      label: labels.completed,
      value: recap.completedCount.toLocaleString(locale),
    },
    {
      label: recap.episodesWatched > 0 ? labels.episodes : labels.activeDays,
      value:
        recap.episodesWatched > 0
          ? recap.episodesWatched.toLocaleString(locale)
          : recap.activeDaysCount.toLocaleString(locale),
    },
    {
      label: labels.activeDays,
      value: recap.activeDaysCount.toLocaleString(locale),
    },
    {
      label: labels.avgRating,
      value: recap.averageRating ? `${recap.averageRating} / 5` : '—',
    },
  ];
  // Deduplicate 2nd & 3rd KPI if both would show activeDays
  if (recap.episodesWatched <= 0) {
    kpiCards[1] = {
      label: labels.hoursLogged,
      value: `${recap.sessionHours.toLocaleString(locale)} h`,
    };
  }

  const monthFmt = new Intl.DateTimeFormat(locale, {
    month: 'narrow',
    timeZone: 'UTC',
  });
  const monthInitials = Array.from({ length: 12 }, (_, idx) =>
    monthFmt.format(new Date(Date.UTC(2026, idx, 15)))
  );

  if (format === 'poster') {
    // ── POSTER 4:5 (2160 × 2700) VERTICAL EDITORIAL LAYOUT ──
    const heroY = headerBottomY + 122;
    ctx.fillStyle = palette.accent;
    ctx.font = `600 32px ${FONT_STACK}`;
    ctx.fillText(recap.periodLabel, innerX, heroY - 26);

    ctx.fillStyle = palette.textPrimary;
    ctx.font = `700 156px ${FONT_STACK}`;
    ctx.fillText(primaryMetricValue, innerX, heroY + 126);

    ctx.fillStyle = palette.textSecondary;
    ctx.font = `500 36px ${FONT_STACK}`;
    const sigLines = wrapCanvasLines(ctx, recap.signatureLine, innerW, 2);
    sigLines.forEach((line, idx) => {
      ctx.fillText(line, innerX, heroY + 196 + idx * 50);
    });

    // 4-Column KPI Strip
    const kpiY = heroY + 318;
    const kpiH = 176;
    ctx.save();
    drawRoundedRect(ctx, innerX, kpiY, innerW, kpiH, 28);
    ctx.fillStyle = palette.surfaceSoft;
    ctx.fill();
    ctx.restore();

    const colW = innerW / 4;
    kpiCards.forEach((kpi, idx) => {
      const cx = innerX + idx * colW;
      if (idx > 0) {
        ctx.fillStyle = palette.border;
        ctx.fillRect(cx, kpiY + 32, 2, kpiH - 64);
      }
      ctx.fillStyle = palette.textSecondary;
      ctx.font = `500 24px ${FONT_STACK}`;
      ctx.fillText(kpi.label, cx + 34, kpiY + 62);

      ctx.fillStyle = palette.textPrimary;
      ctx.font = `700 50px ${FONT_STACK}`;
      ctx.fillText(kpi.value, cx + 34, kpiY + 132);
    });

    // Standout Titles Showcase (up to 4 vertical posters)
    const titlesY = kpiY + kpiH + 92;
    ctx.fillStyle = palette.textSecondary;
    ctx.font = `600 28px ${FONT_STACK}`;
    ctx.fillText(labels.topTitles, innerX, titlesY);

    const visibleTitles = recap.topTitles.slice(0, 4);
    const gap = 36;
    const cardW = (innerW - gap * 3) / 4;
    const coverH = Math.round(cardW * 1.48);
    const rowY = titlesY + 38;

    visibleTitles.forEach((item, idx) => {
      const tx = innerX + idx * (cardW + gap);
      drawCoverThumb(
        ctx,
        coverImages[idx] ?? null,
        tx,
        rowY,
        cardW,
        coverH,
        24,
        item.title,
        isDark,
        palette.border
      );

      ctx.fillStyle = palette.textPrimary;
      ctx.font = `600 28px ${FONT_STACK}`;
      ctx.fillText(
        truncateCanvasText(ctx, item.title, cardW),
        tx,
        rowY + coverH + 44
      );

      ctx.fillStyle = palette.textSecondary;
      ctx.font = `500 24px ${FONT_STACK}`;
      ctx.fillText(
        truncateCanvasText(ctx, item.metricLabel, cardW),
        tx,
        rowY + coverH + 80
      );
    });

    // 12-Month Rhythm Bars
    const chartTopY = rowY + coverH + 178;
    ctx.fillStyle = palette.textSecondary;
    ctx.font = `600 28px ${FONT_STACK}`;
    ctx.fillText(labels.monthlyRhythm, innerX, chartTopY);

    const barAreaY = chartTopY + 42;
    const barAreaH = 220;
    const barSlotW = innerW / 12;
    const barW = Math.min(54, barSlotW * 0.42);
    const maxScore = Math.max(1, recap.maxMonthlyScore);

    recap.monthlyActivity.forEach((bucket, idx) => {
      const bx = innerX + idx * barSlotW + (barSlotW - barW) / 2;
      const ratio = bucket.score > 0 ? Math.max(0.12, bucket.score / maxScore) : 0.06;
      const bh = Math.round(barAreaH * ratio);
      const by = barAreaY + (barAreaH - bh);

      ctx.save();
      drawRoundedRect(ctx, bx, by, barW, bh, barW / 2);
      ctx.fillStyle = bucket.score > 0 ? palette.accent : palette.barIdle;
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = palette.textTertiary;
      ctx.font = `500 24px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText(monthInitials[idx] ?? '', bx + barW / 2, barAreaY + barAreaH + 42);
    });
    ctx.textAlign = 'left';

    // Persona & Genre DNA Strip (below monthly rhythm)
    const shares = (genreShares ?? []).slice(0, 4);
    if (personaTitle || shares.length > 0) {
      const dnaTopY = barAreaY + barAreaH + 114;
      ctx.fillStyle = palette.border;
      ctx.fillRect(innerX, dnaTopY - 28, innerW, 2);

      if (personaTitle) {
        ctx.fillStyle = palette.textSecondary;
        ctx.font = `600 24px ${FONT_STACK}`;
        ctx.fillText(labels.persona, innerX, dnaTopY + 12);

        ctx.fillStyle = palette.accent;
        ctx.font = `700 40px ${FONT_STACK}`;
        ctx.fillText(truncateCanvasText(ctx, personaTitle, innerW), innerX, dnaTopY + 62);
      }

      if (shares.length > 0) {
        const barTop = dnaTopY + (personaTitle ? 94 : 18);
        const sumPct = shares.reduce((s, g) => s + g.percent, 0) || 100;
        const segColors = isDark
          ? ['#0A84FF', 'rgba(10, 132, 255, 0.56)', 'rgba(245, 245, 247, 0.36)', 'rgba(245, 245, 247, 0.18)']
          : ['#007AFF', 'rgba(0, 122, 255, 0.52)', 'rgba(29, 29, 31, 0.34)', 'rgba(29, 29, 31, 0.16)'];
        const segGap = 8;
        const usableW = innerW - segGap * Math.max(0, shares.length - 1);
        let bx = innerX;
        shares.forEach((g, idx) => {
          const sw = Math.max(18, Math.round((g.percent / sumPct) * usableW));
          drawRoundedRect(ctx, bx, barTop, sw, 18, 9);
          ctx.fillStyle = segColors[idx] ?? segColors[3];
          ctx.fill();
          bx += sw + segGap;
        });

        const legend = shares.map((g) => `${g.name} ${g.percent}%`).join('  ·  ');
        ctx.fillStyle = palette.textSecondary;
        ctx.font = `500 24px ${FONT_STACK}`;
        ctx.fillText(truncateCanvasText(ctx, legend, innerW), innerX, barTop + 52);
      }
    }
  } else {
    // ── WIDESCREEN 16:9 (2560 × 1440) TWO-COLUMN EDITORIAL LAYOUT ──
    const contentTop = headerBottomY + 68;
    const leftW = Math.round(innerW * 0.48);
    const rightX = innerX + leftW + 84;
    const rightW = innerW - leftW - 84;

    // Left Column: Hero Stat + Signature + 2x2 KPI Grid
    ctx.fillStyle = palette.accent;
    ctx.font = `600 28px ${FONT_STACK}`;
    ctx.fillText(recap.periodLabel, innerX, contentTop + 26);

    ctx.fillStyle = palette.textPrimary;
    ctx.font = `700 132px ${FONT_STACK}`;
    ctx.fillText(primaryMetricValue, innerX, contentTop + 158);

    ctx.fillStyle = palette.textSecondary;
    ctx.font = `500 30px ${FONT_STACK}`;
    const sigLines = wrapCanvasLines(ctx, recap.signatureLine, leftW, 2);
    sigLines.forEach((line, idx) => {
      ctx.fillText(line, innerX, contentTop + 220 + idx * 42);
    });

    const gridY = contentTop + 340;
    const cellW = (leftW - 24) / 2;
    const cellH = 148;
    kpiCards.forEach((kpi, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const cx = innerX + col * (cellW + 24);
      const cy = gridY + row * (cellH + 24);
      ctx.save();
      drawRoundedRect(ctx, cx, cy, cellW, cellH, 24);
      ctx.fillStyle = palette.surfaceSoft;
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = palette.textSecondary;
      ctx.font = `500 22px ${FONT_STACK}`;
      ctx.fillText(kpi.label, cx + 30, cy + 50);

      ctx.fillStyle = palette.textPrimary;
      ctx.font = `700 46px ${FONT_STACK}`;
      ctx.fillText(kpi.value, cx + 30, cy + 112);
    });

    // Persona & Genre DNA Strip below 2x2 KPI Grid
    const shares = (genreShares ?? []).slice(0, 4);
    if (personaTitle || shares.length > 0) {
      const dnaTopY = gridY + cellH * 2 + 24 + 54;
      ctx.fillStyle = palette.border;
      ctx.fillRect(innerX, dnaTopY - 22, leftW, 2);

      if (personaTitle) {
        ctx.fillStyle = palette.textSecondary;
        ctx.font = `600 21px ${FONT_STACK}`;
        ctx.fillText(labels.persona, innerX, dnaTopY + 10);

        ctx.fillStyle = palette.accent;
        ctx.font = `700 32px ${FONT_STACK}`;
        ctx.fillText(truncateCanvasText(ctx, personaTitle, leftW), innerX, dnaTopY + 50);
      }

      if (shares.length > 0) {
        const barTop = dnaTopY + (personaTitle ? 72 : 12);
        const sumPct = shares.reduce((s, g) => s + g.percent, 0) || 100;
        const segColors = isDark
          ? ['#0A84FF', 'rgba(10, 132, 255, 0.56)', 'rgba(245, 245, 247, 0.36)', 'rgba(245, 245, 247, 0.18)']
          : ['#007AFF', 'rgba(0, 122, 255, 0.52)', 'rgba(29, 29, 31, 0.34)', 'rgba(29, 29, 31, 0.16)'];
        const segGap = 6;
        const usableW = leftW - segGap * Math.max(0, shares.length - 1);
        let bx = innerX;
        shares.forEach((g, idx) => {
          const sw = Math.max(14, Math.round((g.percent / sumPct) * usableW));
          drawRoundedRect(ctx, bx, barTop, sw, 14, 7);
          ctx.fillStyle = segColors[idx] ?? segColors[3];
          ctx.fill();
          bx += sw + segGap;
        });

        const legend = shares.map((g) => `${g.name} ${g.percent}%`).join('  ·  ');
        ctx.fillStyle = palette.textSecondary;
        ctx.font = `500 20px ${FONT_STACK}`;
        ctx.fillText(truncateCanvasText(ctx, legend, leftW), innerX, barTop + 42);
      }
    }

    // Right Column: Top 3 Posters + 12-Month Rhythm Strip
    ctx.fillStyle = palette.textSecondary;
    ctx.font = `600 24px ${FONT_STACK}`;
    ctx.fillText(labels.topTitles, rightX, contentTop + 26);

    const visibleTitles = recap.topTitles.slice(0, 3);
    const gap = 30;
    const cardW = (rightW - gap * 2) / 3;
    const coverH = Math.round(cardW * 1.42);
    const postersY = contentTop + 54;

    visibleTitles.forEach((item, idx) => {
      const tx = rightX + idx * (cardW + gap);
      drawCoverThumb(
        ctx,
        coverImages[idx] ?? null,
        tx,
        postersY,
        cardW,
        coverH,
        20,
        item.title,
        isDark,
        palette.border
      );

      ctx.fillStyle = palette.textPrimary;
      ctx.font = `600 24px ${FONT_STACK}`;
      ctx.fillText(
        truncateCanvasText(ctx, item.title, cardW),
        tx,
        postersY + coverH + 36
      );

      ctx.fillStyle = palette.textSecondary;
      ctx.font = `500 20px ${FONT_STACK}`;
      ctx.fillText(
        truncateCanvasText(ctx, item.metricLabel, cardW),
        tx,
        postersY + coverH + 66
      );
    });

    // Monthly rhythm strip below posters
    const rhythmY = postersY + coverH + 126;
    ctx.fillStyle = palette.textSecondary;
    ctx.font = `600 22px ${FONT_STACK}`;
    ctx.fillText(labels.monthlyRhythm, rightX, rhythmY);

    const barAreaY = rhythmY + 26;
    const barAreaH = 128;
    const slotW = rightW / 12;
    const barW = Math.min(34, slotW * 0.44);
    const maxScore = Math.max(1, recap.maxMonthlyScore);

    recap.monthlyActivity.forEach((bucket, idx) => {
      const bx = rightX + idx * slotW + (slotW - barW) / 2;
      const ratio = bucket.score > 0 ? Math.max(0.14, bucket.score / maxScore) : 0.08;
      const bh = Math.round(barAreaH * ratio);
      const by = barAreaY + (barAreaH - bh);

      ctx.save();
      drawRoundedRect(ctx, bx, by, barW, bh, barW / 2);
      ctx.fillStyle = bucket.score > 0 ? palette.accent : palette.barIdle;
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = palette.textTertiary;
      ctx.font = `500 19px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText(monthInitials[idx] ?? '', bx + barW / 2, barAreaY + barAreaH + 30);
    });
    ctx.textAlign = 'left';
  }

  // Footer Identity Metadata (clean unboxed text separated by ·)
  const footerY = sheetY + sheetH - pad + 18;
  ctx.fillStyle = palette.border;
  ctx.fillRect(innerX, footerY - 56, innerW, 2);

  const metaBits: string[] = [];
  if (recap.topGenre) metaBits.push(`${labels.topGenre}: ${recap.topGenre.name}`);
  if (recap.topStudio) metaBits.push(`${labels.topStudio}: ${recap.topStudio.name}`);
  if (recap.topPlatform) {
    metaBits.push(`${labels.topPlatform}: ${recap.topPlatform.name}`);
  }
  const footerLeft = metaBits.length > 0 ? metaBits.join('  ·  ') : labels.footerNote;

  ctx.fillStyle = palette.textSecondary;
  ctx.font = `500 25px ${FONT_STACK}`;
  ctx.fillText(truncateCanvasText(ctx, footerLeft, innerW * 0.78), innerX, footerY);

  ctx.fillStyle = palette.textTertiary;
  ctx.font = `600 24px ${FONT_STACK}`;
  ctx.textAlign = 'right';
  ctx.fillText('REPLAY', innerX + innerW, footerY);
  ctx.textAlign = 'left';

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to encode REPLAY Recap PNG'));
    }, 'image/png');
  });
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}
