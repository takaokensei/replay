import type {
  AchievementSource,
  AchievementTier,
  GameAchievement,
} from './games-logic.ts';
import type {
  LibraryMilestone,
  LibraryMilestonesResult,
  MilestoneIconKey,
  MilestoneShape,
} from './milestones.ts';

export interface TrophyUnlockEvent {
  id: string;
  kind: 'achievement' | 'milestone';
  title: string;
  subtitle?: string;
  tier?: AchievementTier;
  source?: AchievementSource;
  rarityPercent?: number;
  category?: string;
  tierLabel?: string;
  metricValue?: string;
  milestoneIcon?: MilestoneIconKey;
  milestoneShape?: MilestoneShape;
}

export interface ManualAchievementInput {
  title: string;
  description?: string;
  source?: AchievementSource;
  tier?: AchievementTier;
  unlockedAt?: string;
}

export function inferDefaultAchievementSource(
  platform?: string | null
): AchievementSource {
  const normalized = (platform || '').toLowerCase();
  if (
    normalized.includes('playstation') ||
    normalized.includes('ps5') ||
    normalized.includes('ps4') ||
    normalized.includes('ps3') ||
    normalized.includes('vita') ||
    normalized.includes('psn')
  ) {
    return 'psn';
  }
  if (normalized.includes('xbox')) {
    return 'xbox';
  }
  if (normalized.includes('gog')) {
    return 'gog';
  }
  if (
    normalized.includes('retro') ||
    normalized.includes('snes') ||
    normalized.includes('nes') ||
    normalized.includes('gba') ||
    normalized.includes('ps1') ||
    normalized.includes('ps2')
  ) {
    return 'retroachievements';
  }
  if (normalized.includes('playnite')) {
    return 'playnite';
  }
  return 'steam';
}

export function createManualGameAchievement(
  input: ManualAchievementInput
): GameAchievement | null {
  const title = input.title.trim().replace(/\s+/g, ' ').slice(0, 120);
  if (!title) return null;

  const description = input.description
    ? input.description.trim().replace(/\s+/g, ' ').slice(0, 240)
    : undefined;

  const now = input.unlockedAt || new Date().toISOString();
  const suffix = Math.random().toString(36).slice(2, 8);

  return {
    id: `ach-${Date.now()}-${suffix}`,
    title,
    ...(description ? { description } : {}),
    source: input.source ?? 'steam',
    tier: input.tier ?? 'standard',
    unlockedAt: now,
  };
}

/**
 * Pure diff helper that returns milestones present in `next.current`
 * whose tier ID had not previously been unlocked in `previous`.
 */
export function diffNewlyUnlockedMilestones(
  previous: LibraryMilestonesResult,
  next: LibraryMilestonesResult
): LibraryMilestone[] {
  const seen = new Set<string>();
  for (const item of previous.current) seen.add(item.id);
  for (const item of previous.previous) seen.add(item.id);

  return next.current.filter((item) => !seen.has(item.id));
}

export function createAchievementUnlockEvent(
  achievement: GameAchievement,
  gameTitle?: string
): TrophyUnlockEvent {
  return {
    id: `evt-ach-${achievement.id}-${Date.now()}`,
    kind: 'achievement',
    title: achievement.title,
    subtitle: gameTitle || achievement.description,
    tier: achievement.tier ?? 'standard',
    source: achievement.source,
    rarityPercent: achievement.rarityPercent,
  };
}

export function createMilestoneUnlockEvent(
  milestone: LibraryMilestone
): TrophyUnlockEvent {
  return {
    id: `evt-ms-${milestone.id}-${Date.now()}`,
    kind: 'milestone',
    title: milestone.title,
    subtitle: milestone.description,
    category: milestone.category,
    tierLabel: milestone.tierLabel,
    metricValue: milestone.metricValue,
    milestoneIcon: milestone.icon,
    milestoneShape: milestone.shape,
  };
}
