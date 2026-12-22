import type { AppLocale } from '@/src/lib/i18n';
import type { ReplayRecapData } from '@/src/lib/activity-recap';
import type { StoryHighlightMetrics } from '@/src/lib/recap-story';

export type RecapPersonaId =
  | 'binge_sprinter'
  | 'discerning_curator'
  | 'genre_explorer'
  | 'saga_devotee'
  | 'steady_chronicler'
  | 'collector_in_motion';

export interface RecapPersonaTrait {
  label: string;
  value: string;
}

export interface RecapPersonaProfile {
  id: RecapPersonaId;
  title: string;
  tagline: string;
  traits: RecapPersonaTrait[];
}

export interface RecapSeasonalEra {
  quarter: 1 | 2 | 3 | 4;
  label: string;
  monthRange: string;
  itemCount: number;
  dominantGenre: string | null;
  featured: StoryHighlightMetrics | null;
}

export interface RecapGenreShare {
  name: string;
  count: number;
  percent: number;
}

export interface RecapRankedHighlight {
  rank: number;
  highlight: StoryHighlightMetrics;
  metricLabel: string;
}

/**
 * Computes real genre distribution shares (top 4) from the user's period highlights.
 * Always derived strictly from actual library entries — never synthetic numbers.
 */
export function computeRecapGenreShare(
  highlights: readonly StoryHighlightMetrics[],
  translateGenre: (genre: string) => string = (g) => g
): RecapGenreShare[] {
  const counts = new Map<string, number>();
  let total = 0;

  for (const h of highlights) {
    const raw = h.genre?.trim();
    if (!raw) continue;
    const translated = translateGenre(raw);
    counts.set(translated, (counts.get(translated) ?? 0) + 1);
    total += 1;
  }

  if (total === 0) return [];

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 4)
    .map(([name, count]) => ({
      name,
      count,
      percent: Math.max(1, Math.round((count / total) * 100)),
    }));
}

/**
 * Groups dated period highlights into 4 seasonal eras (Q1..Q4 / Jan-Mar .. Oct-Dec)
 * inspired by YouTube Recap's seasonal eras & playback diaries.
 */
export function computeRecapSeasonalEras(
  highlights: readonly StoryHighlightMetrics[],
  locale: AppLocale,
  translateGenre: (genre: string) => string = (g) => g
): RecapSeasonalEra[] {
  const defs: Array<{
    quarter: 1 | 2 | 3 | 4;
    months: readonly number[];
    label: Record<AppLocale, string>;
    range: Record<AppLocale, string>;
  }> = [
    {
      quarter: 1,
      months: [0, 1, 2],
      label: { 'pt-BR': 'Início do ano', en: 'Early Year', ja: '冬・1–3月' },
      range: { 'pt-BR': 'Jan – Mar', en: 'Jan – Mar', ja: '1月 – 3月' },
    },
    {
      quarter: 2,
      months: [3, 4, 5],
      label: { 'pt-BR': 'Segundo ato', en: 'Mid-Year Rise', ja: '春・4–6月' },
      range: { 'pt-BR': 'Abr – Jun', en: 'Apr – Jun', ja: '4月 – 6月' },
    },
    {
      quarter: 3,
      months: [6, 7, 8],
      label: { 'pt-BR': 'Virada de estação', en: 'Late Summer', ja: '夏・7–9月' },
      range: { 'pt-BR': 'Jul – Set', en: 'Jul – Sep', ja: '7月 – 9月' },
    },
    {
      quarter: 4,
      months: [9, 10, 11],
      label: { 'pt-BR': 'Reta final', en: 'Year Finale', ja: '秋・10–12月' },
      range: { 'pt-BR': 'Out – Dez', en: 'Oct – Dec', ja: '10月 – 12月' },
    },
  ];

  return defs.map((def) => {
    const inQuarter = highlights.filter(
      (h) => h.monthIndex !== null && def.months.includes(h.monthIndex)
    );
    const ranked = [...inQuarter].sort(
      (a, b) =>
        b.passionScore - a.passionScore ||
        (b.rating ?? 0) - (a.rating ?? 0) ||
        a.title.localeCompare(b.title)
    );
    const genreCounts = new Map<string, number>();
    for (const item of inQuarter) {
      const g = item.genre?.trim();
      if (!g) continue;
      const name = translateGenre(g);
      genreCounts.set(name, (genreCounts.get(name) ?? 0) + 1);
    }
    const topGenre =
      Array.from(genreCounts.entries()).sort(
        (a, b) => b[1] - a[1] || a[0].localeCompare(b[0])
      )[0]?.[0] ?? null;

    return {
      quarter: def.quarter,
      label: def.label[locale],
      monthRange: def.range[locale],
      itemCount: inQuarter.length,
      dominantGenre: topGenre,
      featured: ranked[0] ?? null,
    };
  });
}

/**
 * Ranks the top 5 standout titles of the Recap by passionScore & rating
 * for the YouTube Music Recap–style numbered countdown chapter.
 */
export function computeRecapTopRanked(
  highlights: readonly StoryHighlightMetrics[],
  locale: AppLocale,
  limit = 5
): RecapRankedHighlight[] {
  const sorted = [...highlights].sort(
    (a, b) =>
      b.passionScore - a.passionScore ||
      (b.rating ?? 0) - (a.rating ?? 0) ||
      b.episodesWatched - a.episodesWatched ||
      b.hoursInPeriod - a.hoursInPeriod ||
      a.title.localeCompare(b.title)
  );

  return sorted.slice(0, limit).map((highlight, idx) => {
    const parts: string[] = [];
    if (typeof highlight.rating === 'number' && highlight.rating > 0) {
      parts.push(`${highlight.rating.toFixed(1)}★`);
    }
    if (highlight.mediaType === 'anime' && highlight.episodesWatched > 0) {
      parts.push(
        locale === 'ja'
          ? `${highlight.episodesWatched}話`
          : `${highlight.episodesWatched} eps`
      );
    } else if (highlight.hoursInPeriod > 0) {
      parts.push(`${highlight.hoursInPeriod} h`);
    }
    if (highlight.developer) {
      parts.push(highlight.developer);
    }
    return {
      rank: idx + 1,
      highlight,
      metricLabel: parts.join(' · ') || highlight.genre,
    };
  });
}

/**
 * Derives a grounded, data-backed viewing/playing Persona ("Arquétipo do Ano")
 * directly from real binge velocity, rating selectivity, genre breadth, depth,
 * and calendar consistency. Zero fabricated scores or arbitrary personality claims.
 */
export function computeRecapPersona(
  recap: ReplayRecapData,
  highlights: readonly StoryHighlightMetrics[],
  locale: AppLocale,
  translateGenre: (genre: string) => string = (g) => g
): RecapPersonaProfile {
  const total = highlights.length;
  const fastBingeCount = highlights.filter((h) => h.isFastBinge).length;
  const bingeRatio = total > 0 ? fastBingeCount / total : 0;

  const uniqueGenres = new Set(
    highlights
      .map((h) => h.genre?.trim())
      .filter((g): g is string => Boolean(g))
  );
  const genreShares = computeRecapGenreShare(highlights, translateGenre);
  const topGenreShare = genreShares[0] ?? null;

  const avgEps =
    total > 0
      ? highlights.reduce((sum, h) => sum + h.episodesWatched, 0) / total
      : 0;
  const avgHours =
    total > 0
      ? highlights.reduce((sum, h) => sum + h.hoursInPeriod, 0) / total
      : 0;

  const activeMonthsCount = recap.monthlyActivity.filter((m) => m.score > 0).length;

  let id: RecapPersonaId = 'collector_in_motion';

  if (fastBingeCount >= 2 || (fastBingeCount >= 1 && bingeRatio >= 0.35)) {
    id = 'binge_sprinter';
  } else if (
    recap.fiveStarCount >= 3 &&
    recap.averageRating !== null &&
    recap.averageRating >= 4.4
  ) {
    id = 'discerning_curator';
  } else if (uniqueGenres.size >= 4 && total >= 5 && (topGenreShare?.percent ?? 100) <= 45) {
    id = 'genre_explorer';
  } else if (avgEps >= 32 || avgHours >= 35) {
    id = 'saga_devotee';
  } else if (recap.longestStreakDays >= 4 || activeMonthsCount >= 5) {
    id = 'steady_chronicler';
  } else if (recap.fiveStarCount >= 2) {
    id = 'discerning_curator';
  }

  const copyById: Record<
    RecapPersonaId,
    Record<AppLocale, { title: string; tagline: string }>
  > = {
    binge_sprinter: {
      'pt-BR': {
        title: 'Maratonista de Ritmo Forte',
        tagline: `Quando uma obra prende, você mergulha até o último crédito — foram ${fastBingeCount} maratonas aceleradas neste período.`,
      },
      en: {
        title: 'High-Velocity Sprinter',
        tagline: `When a story clicks, you see it through fast — ${fastBingeCount} rapid binges defined your momentum.`,
      },
      ja: {
        title: '一気に駆け抜ける没入派',
        tagline: `心を掴まれた作品は最後まで一気に完走。${fastBingeCount}本の一気見がこの期間を彩りました。`,
      },
    },
    discerning_curator: {
      'pt-BR': {
        title: 'Curador de Obras-Primas',
        tagline: `Seleção afiada com ${recap.fiveStarCount} obras nota 5★ e média de ${recap.averageRating ?? '5.0'}★ nas escolhas do período.`,
      },
      en: {
        title: 'Discerning Curator',
        tagline: `Intentional taste backed by ${recap.fiveStarCount} five-star standouts and a ${recap.averageRating ?? '5.0'}★ average.`,
      },
      ja: {
        title: '名作を見極めるキュレーター',
        tagline: `★5評価が${recap.fiveStarCount}本、平均${recap.averageRating ?? '5.0'}★という確かな選美眼が光ります。`,
      },
    },
    genre_explorer: {
      'pt-BR': {
        title: 'Explorador de Universos',
        tagline: `Curiosidade sem fronteiras: você atravessou ${uniqueGenres.size} gêneros distintos ao longo do período.`,
      },
      en: {
        title: 'Genre Explorer',
        tagline: `Restless curiosity carried you across ${uniqueGenres.size} distinct genres throughout the period.`,
      },
      ja: {
        title: '多ジャンルを渡る探検家',
        tagline: `ひとつの枠にとらわれず、${uniqueGenres.size}つの異なるジャンルを横断しました。`,
      },
    },
    saga_devotee: {
      'pt-BR': {
        title: 'Guardião de Grandes Sagas',
        tagline: `Preferência por jornadas longas e densas, dedicando tempo real para viver cada arco por completo.`,
      },
      en: {
        title: 'Long-Form Saga Devotee',
        tagline: `Drawn to sprawling worlds and deep arcs, investing real hours to see major journeys through.`,
      },
      ja: {
        title: '長編サーガの旅人',
        tagline: `じっくりと世界観に浸るスタイルで、重厚な長編ストーリーを丁寧に追いかけました。`,
      },
    },
    steady_chronicler: {
      'pt-BR': {
        title: 'Ritmo Constante',
        tagline: `Presença firme em ${activeMonthsCount} meses e sequência de ${recap.longestStreakDays} dias mantendo a coleção viva.`,
      },
      en: {
        title: 'Steady Chronicler',
        tagline: `Consistent rhythm across ${activeMonthsCount} active months with a ${recap.longestStreakDays}-day peak streak.`,
      },
      ja: {
        title: '着実に刻む記録者',
        tagline: `${activeMonthsCount}か月にわたり継続して楽しみ、最長${recap.longestStreakDays}日連続の記録を残しました。`,
      },
    },
    collector_in_motion: {
      'pt-BR': {
        title: 'Coleção em Movimento',
        tagline: topGenreShare
          ? `Uma curadoria pessoal guiada por ${topGenreShare.name}, construída no seu próprio ritmo.`
          : 'Uma biblioteca pessoal construída título a título, no seu próprio ritmo.',
      },
      en: {
        title: 'Library in Motion',
        tagline: topGenreShare
          ? `A personal archive anchored by ${topGenreShare.name}, growing at your own pace.`
          : 'A personal archive growing title by title, at your own deliberate pace.',
      },
      ja: {
        title: '広がり続けるライブラリ',
        tagline: topGenreShare
          ? `${topGenreShare.name}を軸に、自分のペースで積み重ねたコレクションです。`
          : '自分のペースで一作ずつ紡がれるパーソナルコレクションです。',
      },
    },
  };

  const traitLabels =
    locale === 'en'
      ? {
          dominantGenre: 'Signature genre',
          pace: 'Binge highlights',
          breadth: 'Genres explored',
          rating: 'Average rating',
          studio: 'Top studio',
          completed: 'Completed',
        }
      : locale === 'ja'
        ? {
            dominantGenre: '代表ジャンル',
            pace: '一気見作品',
            breadth: '体験ジャンル数',
            rating: '平均評価',
            studio: '最多スタジオ',
            completed: '完了数',
          }
        : {
            dominantGenre: 'Gênero dominante',
            pace: 'Maratonas rápidas',
            breadth: 'Gêneros explorados',
            rating: 'Nota média',
            studio: 'Estúdio destaque',
            completed: 'Concluídos',
          };

  const traits: RecapPersonaTrait[] = [];
  if (topGenreShare) {
    traits.push({
      label: traitLabels.dominantGenre,
      value: `${topGenreShare.name} · ${topGenreShare.percent}%`,
    });
  } else if (recap.topStudio) {
    traits.push({
      label: traitLabels.studio,
      value: recap.topStudio.name,
    });
  }

  if (fastBingeCount > 0) {
    traits.push({
      label: traitLabels.pace,
      value: String(fastBingeCount),
    });
  } else if (recap.averageRating) {
    traits.push({
      label: traitLabels.rating,
      value: `${recap.averageRating} / 5`,
    });
  } else {
    traits.push({
      label: traitLabels.completed,
      value: String(recap.completedCount),
    });
  }

  if (uniqueGenres.size > 0) {
    traits.push({
      label: traitLabels.breadth,
      value: String(uniqueGenres.size),
    });
  } else {
    traits.push({
      label: traitLabels.completed,
      value: String(recap.completedCount),
    });
  }

  const chosenCopy = copyById[id][locale];
  return {
    id,
    title: chosenCopy.title,
    tagline: chosenCopy.tagline,
    traits: traits.slice(0, 3),
  };
}
