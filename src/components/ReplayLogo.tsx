import { useId } from 'react';
import { cn } from '@/src/lib/utils';

interface ReplayLogoProps {
  size?: number;
  className?: string;
}

/**
 * Bespoke Apple HIG-aligned squircle vector icon for REPLAY.
 * Uses continuous superellipse geometry, layered cobalt-to-sapphire depth,
 * and a translucent frosted-glass Replay + Play focal emblem.
 */
export function ReplayLogo({ size = 28, className }: ReplayLogoProps) {
  const uid = useId().replace(/:/g, '');
  const bgId = `rp-bg-${uid}`;
  const glowId = `rp-glow-${uid}`;
  const rimId = `rp-rim-${uid}`;
  const arcId = `rp-arc-${uid}`;
  const glassId = `rp-glass-${uid}`;
  const shadowId = `rp-shadow-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={cn(
        'shrink-0 select-none drop-shadow-[0_2px_6px_rgba(0,102,229,0.26)] dark:drop-shadow-[0_3px_8px_rgba(0,0,0,0.45)]',
        className
      )}
    >
      <defs>
        {/* Layered Cobalt -> Sapphire Apple Blue Base */}
        <linearGradient id={bgId} x1="8" y1="4" x2="56" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#42A5FF" />
          <stop offset="48%" stopColor="#0071E3" />
          <stop offset="100%" stopColor="#003EB8" />
        </linearGradient>

        {/* Soft Liquid Glass Ambient Upper Highlight */}
        <radialGradient
          id={glowId}
          cx="0"
          cy="0"
          r="1"
          gradientUnits="userSpaceOnUse"
          gradientTransform="translate(22 12) rotate(52) scale(44 38)"
        >
          <stop offset="0%" stopColor="#D8ECFF" stopOpacity="0.55" />
          <stop offset="55%" stopColor="#7CC2FF" stopOpacity="0.14" />
          <stop offset="100%" stopColor="#003EB8" stopOpacity="0" />
        </radialGradient>

        {/* Inner Specular Rim */}
        <linearGradient id={rimId} x1="32" y1="1" x2="32" y2="63" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.62" />
          <stop offset="40%" stopColor="#FFFFFF" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.06" />
        </linearGradient>

        {/* Frosted Glass Replay Ring Gradient */}
        <linearGradient id={arcId} x1="16" y1="14" x2="48" y2="50" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.96" />
          <stop offset="65%" stopColor="#CFE7FF" stopOpacity="0.65" />
          <stop offset="100%" stopColor="#A6D4FF" stopOpacity="0.28" />
        </linearGradient>

        {/* Tactile Frosted Acrylic Foreground Play Jewel */}
        <linearGradient id={glassId} x1="25" y1="20" x2="43" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.98" />
          <stop offset="100%" stopColor="#D6ECFF" stopOpacity="0.88" />
        </linearGradient>

        <filter id={shadowId} x="16" y="16" width="36" height="36" filterUnits="userSpaceOnUse">
          <feDropShadow dx="0" dy="2" stdDeviation="2.2" floodColor="#001D66" floodOpacity="0.32" />
        </filter>
      </defs>

      {/* Continuous Apple Squircle Silhouette */}
      <rect x="2" y="2" width="60" height="60" rx="14.5" fill={`url(#${bgId})`} />
      <rect x="2" y="2" width="60" height="60" rx="14.5" fill={`url(#${glowId})`} />

      {/* Translucent Layered Glass Disc behind focal play mark */}
      <circle
        cx="32"
        cy="32"
        r="20.5"
        fill="#FFFFFF"
        fillOpacity="0.11"
      />

      {/* Sculpted Replay Orbit Arc */}
      <path
        d="M46.8 21.8C43.5 16.9 38.1 13.8 31.8 13.8C21.8 13.8 13.8 21.9 13.8 32C13.8 42.1 21.8 50.2 31.8 50.2C41.1 50.2 48.7 43.2 49.7 34.1"
        stroke={`url(#${arcId})`}
        strokeWidth="3.6"
        strokeLinecap="round"
      />
      {/* Replay Directional Arrowhead */}
      <path
        d="M48.4 15.8L48.7 23.1L41.4 22.8"
        stroke="#FFFFFF"
        strokeOpacity="0.94"
        strokeWidth="3.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Optically Centered Frosted-Glass Play Emblem */}
      <g filter={`url(#${shadowId})`}>
        <path
          d="M27.6 23.8C27.6 22.1 29.4 21.05 30.88 21.9L42.85 28.88C44.32 29.74 44.32 31.86 42.85 32.72L30.88 39.7C29.4 40.55 27.6 39.5 27.6 37.8V23.8Z"
          fill={`url(#${glassId})`}
        />
        {/* Crisp Specular Top Edge on Play Emblem */}
        <path
          d="M28.2 23.8C28.2 22.55 29.55 21.78 30.63 22.41L42.5 29.33C43.58 29.96 43.58 31.52 42.5 32.15L30.63 39.07C29.55 39.7 28.2 38.93 28.2 37.68V23.8Z"
          stroke="#FFFFFF"
          strokeOpacity="0.7"
          strokeWidth="0.8"
        />
      </g>

      {/* Outer Inner-Edge Specular Glass Rim */}
      <rect
        x="2.5"
        y="2.5"
        width="59"
        height="59"
        rx="14"
        stroke={`url(#${rimId})`}
        strokeWidth="1"
      />
    </svg>
  );
}

/**
 * Authentic macOS / iPadOS SF-Symbols style `sidebar.left` icon.
 */
export function SidebarToggleIcon({
  collapsed = false,
  className,
}: {
  collapsed?: boolean;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={cn('h-[18px] w-[18px]', className)}
    >
      <rect
        x="2.25"
        y="3.5"
        width="15.5"
        height="13"
        rx="2.75"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path
        d="M7.5 3.75V16.25"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      {!collapsed && (
        <>
          <path
            d="M4.25 6.75H5.5"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
          <path
            d="M4.25 9.5H5.5"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
          <path
            d="M4.25 12.25H5.5"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </>
      )}
    </svg>
  );
}
