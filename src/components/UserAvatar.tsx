import { useLayoutEffect, useRef, useState } from 'react';
import { UserRound } from 'lucide-react';
import type { User } from '@firebase/auth';
import { isImageUrlLoaded, markImageUrlLoaded } from '@/src/lib/image-cache';
import { cn } from '@/src/lib/utils';

interface UserAvatarProps {
  user: User | null;
  size?: 'sm' | 'md';
  className?: string;
}

function getInitials(user: User): string {
  const source = (user.displayName || user.email || 'U').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return source.slice(0, 1).toUpperCase();
}

export function UserAvatar({ user, size = 'sm', className }: UserAvatarProps) {
  const photoUrl =
    user?.photoURL && user.photoURL.startsWith('https://')
      ? user.photoURL
      : null;

  const [imgFailed, setImgFailed] = useState(false);
  const [imgLoaded, setImgLoaded] = useState<boolean>(() =>
    isImageUrlLoaded(photoUrl)
  );
  const prevPhotoRef = useRef<string | null>(photoUrl);
  const imgRef = useRef<HTMLImageElement | null>(null);

  if (prevPhotoRef.current !== photoUrl) {
    prevPhotoRef.current = photoUrl;
    setImgFailed(false);
    setImgLoaded(isImageUrlLoaded(photoUrl));
  }

  useLayoutEffect(() => {
    const img = imgRef.current;
    if (!img || !photoUrl || imgFailed) return;
    if (img.complete) {
      if (img.naturalWidth > 0) {
        markImageUrlLoaded(photoUrl);
        setImgLoaded(true);
      } else {
        setImgFailed(true);
      }
    }
  }, [photoUrl, imgFailed]);

  const dims = size === 'md' ? 'h-8 w-8 text-[12px]' : 'h-7 w-7 text-[11px]';

  if (!user) {
    return (
      <span
        aria-hidden="true"
        className={cn(
          'inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-[var(--text-secondary)] ring-1 ring-inset ring-[var(--border-hairline)]',
          dims,
          className
        )}
      >
        <UserRound className={size === 'md' ? 'h-4 w-4' : 'h-3.5 w-3.5'} strokeWidth={1.85} />
      </span>
    );
  }

  const initials = getInitials(user);

  return (
    <span
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--accent)]/12 text-[var(--accent)] font-semibold select-none ring-1 ring-inset ring-black/10 dark:ring-white/15',
        dims,
        className
      )}
    >
      {photoUrl && !imgFailed ? (
        <>
          {!imgLoaded && (
            <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center">
              {initials}
            </span>
          )}
          <img
            ref={imgRef}
            src={photoUrl}
            alt={user.displayName ? `Foto de ${user.displayName}` : 'Foto da conta'}
            referrerPolicy="no-referrer"
            onLoad={() => {
              markImageUrlLoaded(photoUrl);
              setImgLoaded(true);
            }}
            onError={() => setImgFailed(true)}
            className={cn(
              'h-full w-full object-cover transition-opacity duration-200',
              imgLoaded ? 'opacity-100' : 'opacity-0'
            )}
          />
        </>
      ) : (
        <span aria-hidden="true">{initials}</span>
      )}
    </span>
  );
}
