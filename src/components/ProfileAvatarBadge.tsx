import { memo } from 'react';
import {
  getProfileInitials,
  PROFILE_AVATAR_PRESETS,
  type UserProfile,
} from '@/src/lib/profiles';
import { cn } from '@/src/lib/utils';

function getAvatarPreset(presetId: string) {
  return (
    PROFILE_AVATAR_PRESETS.find((p) => p.id === presetId) ??
    PROFILE_AVATAR_PRESETS[0]
  );
}

export interface ProfileAvatarBadgeProps {
  profile: UserProfile;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

export const ProfileAvatarBadge = memo(function ProfileAvatarBadge({
  profile,
  size = 'md',
  className,
}: ProfileAvatarBadgeProps) {
  const preset = getAvatarPreset(profile.avatarPreset);
  const sizeClass =
    size === 'xs'
      ? 'h-6 w-6 text-[10px]'
      : size === 'sm'
        ? 'h-8 w-8 text-[12px]'
        : size === 'md'
          ? 'h-11 w-11 text-[15px]'
          : size === 'lg'
            ? 'h-16 w-16 text-[20px]'
            : 'h-24 w-24 sm:h-28 sm:w-28 text-[28px]';

  if (profile.avatarUrl) {
    return (
      <span
        className={cn(
          'relative flex shrink-0 overflow-hidden rounded-full bg-[var(--bg-subtle)] ring-1 ring-inset ring-white/15',
          sizeClass,
          className
        )}
      >
        <img
          src={profile.avatarUrl}
          alt={profile.name}
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover object-top"
        />
      </span>
    );
  }

  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center rounded-full font-semibold tracking-tight select-none ring-1 ring-inset ring-white/15',
        sizeClass,
        className
      )}
      style={{ backgroundColor: preset.bg, color: preset.fg }}
    >
      {getProfileInitials(profile.name)}
    </span>
  );
});
