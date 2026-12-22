import { useId } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import type {
  LibraryMilestone,
  MilestoneIconKey,
  MilestoneShape,
} from '@/src/lib/milestones';
import { APPLE_EASE, APPLE_SPRING_SNAPPY } from '@/src/lib/motion';
import { cn } from '@/src/lib/utils';

type MedallionFinish = 'titanium' | 'silver' | 'sapphire' | 'platinum';

function resolveFinish(milestone: LibraryMilestone): MedallionFinish {
  if (milestone.isMax || milestone.tierIndex >= milestone.maxTier) {
    return milestone.maxTier >= 3 || milestone.id === 'enthusiast-mean'
      ? 'platinum'
      : 'sapphire';
  }
  if (milestone.tierIndex >= 3) return 'sapphire';
  if (milestone.tierIndex === 2) return 'silver';
  return 'titanium';
}

const FINISH_PALETTES: Record<
  MedallionFinish,
  {
    rimStart: string;
    rimMid: string;
    rimEnd: string;
    faceTop: string;
    faceBottom: string;
    innerRing: string;
    iconPrimary: string;
    iconSecondary: string;
    arcColor: string;
    facetHighlight: string;
  }
> = {
  titanium: {
    rimStart: '#b8bcc6',
    rimMid: '#686d78',
    rimEnd: '#3b3f48',
    faceTop: '#3f444f',
    faceBottom: '#22252d',
    innerRing: 'rgba(255,255,255,0.22)',
    iconPrimary: '#eef1f6',
    iconSecondary: 'rgba(238,241,246,0.34)',
    arcColor: '#9ca3af',
    facetHighlight: 'rgba(255,255,255,0.16)',
  },
  silver: {
    rimStart: '#f4f6fa',
    rimMid: '#9ca3b0',
    rimEnd: '#525866',
    faceTop: '#4c5464',
    faceBottom: '#282d38',
    innerRing: 'rgba(255,255,255,0.38)',
    iconPrimary: '#ffffff',
    iconSecondary: 'rgba(255,255,255,0.38)',
    arcColor: '#cbd5e1',
    facetHighlight: 'rgba(255,255,255,0.24)',
  },
  sapphire: {
    rimStart: '#e5eefc',
    rimMid: '#5aa2ff',
    rimEnd: '#1d4f91',
    faceTop: '#163b6e',
    faceBottom: '#0c203d',
    innerRing: 'rgba(120,185,255,0.52)',
    iconPrimary: '#edf5ff',
    iconSecondary: 'rgba(147,197,253,0.42)',
    arcColor: '#389bff',
    facetHighlight: 'rgba(165,212,255,0.26)',
  },
  platinum: {
    rimStart: '#ffffff',
    rimMid: '#8cc2ff',
    rimEnd: '#0a84ff',
    faceTop: '#0a84ff',
    faceBottom: '#083a7a',
    innerRing: 'rgba(255,255,255,0.68)',
    iconPrimary: '#ffffff',
    iconSecondary: 'rgba(255,255,255,0.42)',
    arcColor: '#66b2ff',
    facetHighlight: 'rgba(255,255,255,0.34)',
  },
};

function getOuterShapePath(shape: MilestoneShape): string {
  switch (shape) {
    case 'hexagon':
      return 'M32 4 L56 18 L56 46 L32 60 L8 46 L8 18 Z';
    case 'octagon':
      return 'M21 5 L43 5 L59 21 L59 43 L43 59 L21 59 L5 43 L5 21 Z';
    case 'shield':
      return 'M32 5 L54 13 L54 33 C54 46.5 44.2 55.2 32 60 C19.8 55.2 10 46.5 10 33 L10 13 Z';
    case 'crest':
    default:
      return 'M32 4 L40 12 L52 12 L52 24 L60 32 L52 40 L52 52 L40 52 L32 60 L24 52 L12 52 L12 40 L4 32 L12 24 L12 12 L24 12 Z';
  }
}

function getInnerShapePath(shape: MilestoneShape): string {
  switch (shape) {
    case 'hexagon':
      return 'M32 10 L50.5 20.8 L50.5 43.2 L32 54 L13.5 43.2 L13.5 20.8 Z';
    case 'octagon':
      return 'M23.2 10.5 L40.8 10.5 L53.5 23.2 L53.5 40.8 L40.8 53.5 L23.2 53.5 L10.5 40.8 L10.5 23.2 Z';
    case 'shield':
      return 'M32 10.5 L49 16.8 L49 32.8 C49 43.2 41.4 50.2 32 54.2 C22.6 50.2 15 43.2 15 32.8 L15 16.8 Z';
    case 'crest':
    default:
      return 'M32 10 L38.5 16.5 L47.5 16.5 L47.5 25.5 L54 32 L47.5 38.5 L47.5 47.5 L38.5 47.5 L32 54 L25.5 47.5 L16.5 47.5 L16.5 38.5 L10 32 L16.5 25.5 L16.5 16.5 L25.5 16.5 Z';
  }
}

/**
 * Bespoke sculpted SVG emblems — every milestone category has its own
 * unmistakable symbolic silhouette (no generic repeated medals).
 */
function renderSculptedEmblem(
  icon: MilestoneIconKey,
  primary: string,
  secondary: string
) {
  switch (icon) {
    case 'library':
      // Archival bookshelf monolith: 2 standing volumes + 1 leaning monograph on shelf
      return (
        <g transform="translate(19 19) scale(1.08)">
          <rect x="2" y="4" width="4.4" height="14.5" rx="1.1" fill={primary} />
          <rect x="7.8" y="2.2" width="4.4" height="16.3" rx="1.1" fill={secondary} stroke={primary} strokeWidth="1.2" />
          <path
            d="M14.2 5.4 L18.3 4.3 L21.4 17.5 L17.3 18.6 Z"
            fill={primary}
          />
          <line x1="1.5" y1="20.6" x2="22.5" y2="20.6" stroke={primary} strokeWidth="1.6" strokeLinecap="round" />
        </g>
      );

    case 'episodes':
      // Cinema filmstrip frame with sprocket perforations & solid play prism
      return (
        <g transform="translate(19 19) scale(1.08)">
          <rect
            x="2"
            y="4"
            width="20"
            height="16"
            rx="2.6"
            fill={secondary}
            stroke={primary}
            strokeWidth="1.5"
          />
          <rect x="4.3" y="6.4" width="1.8" height="2" rx="0.5" fill={primary} />
          <rect x="4.3" y="11" width="1.8" height="2" rx="0.5" fill={primary} />
          <rect x="4.3" y="15.6" width="1.8" height="2" rx="0.5" fill={primary} />
          <rect x="17.9" y="6.4" width="1.8" height="2" rx="0.5" fill={primary} />
          <rect x="17.9" y="11" width="1.8" height="2" rx="0.5" fill={primary} />
          <rect x="17.9" y="15.6" width="1.8" height="2" rx="0.5" fill={primary} />
          <path d="M10.2 8.7 L15.8 12 L10.2 15.3 Z" fill={primary} />
        </g>
      );

    case 'clock':
      // Precision chronometer with top crown, bezel ticks & watch hands
      return (
        <g transform="translate(19 19) scale(1.08)">
          <rect x="9.6" y="1.4" width="4.8" height="2.2" rx="1" fill={primary} />
          <circle
            cx="12"
            cy="13"
            r="8.3"
            fill={secondary}
            stroke={primary}
            strokeWidth="1.6"
          />
          <line x1="12" y1="7" x2="12" y2="8.4" stroke={primary} strokeWidth="1.3" strokeLinecap="round" />
          <line x1="18" y1="13" x2="16.6" y2="13" stroke={primary} strokeWidth="1.3" strokeLinecap="round" />
          <line x1="12" y1="19" x2="12" y2="17.6" stroke={primary} strokeWidth="1.3" strokeLinecap="round" />
          <line x1="6" y1="13" x2="7.4" y2="13" stroke={primary} strokeWidth="1.3" strokeLinecap="round" />
          <path
            d="M12 8.8 L12 13 L15.4 14.8"
            fill="none"
            stroke={primary}
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="13" r="1.3" fill={primary} />
        </g>
      );

    case 'completed':
      // Archival completion ribbon bookmark with engraved checkmark seal (Memória de Catálogo)
      return (
        <g transform="translate(19 19) scale(1.08)">
          <path
            d="M6.2 3.2 C6.2 2.4 6.9 1.8 7.7 1.8 H16.3 C17.1 1.8 17.8 2.4 17.8 3.2 V21.4 L12 17.6 L6.2 21.4 Z"
            fill={secondary}
            stroke={primary}
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path
            d="M9.1 10.6 L11.1 12.6 L15.1 8.4"
            fill="none"
            stroke={primary}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      );

    case 'enthusiast':
      // Faceted diamond-star prism crest (Entusiasta de Carteirinha)
      return (
        <g transform="translate(19 19) scale(1.08)">
          <path
            d="M12 2.2 L14.9 8.2 L21.5 9.1 L16.7 13.7 L17.9 20.3 L12 17.1 L6.1 20.3 L7.3 13.7 L2.5 9.1 L9.1 8.2 Z"
            fill={secondary}
            stroke={primary}
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <path
            d="M12 2.2 L12 12 L16.7 13.7 M12 12 L7.3 13.7"
            fill="none"
            stroke={primary}
            strokeWidth="1.15"
            strokeOpacity="0.85"
          />
          <circle cx="12" cy="11.6" r="2.1" fill={primary} />
        </g>
      );

    case 'mystery':
      // Detective magnifying lens with glint & keyhole deduction core
      return (
        <g transform="translate(19 19) scale(1.08)">
          <circle
            cx="10.5"
            cy="10.5"
            r="6.6"
            fill={secondary}
            stroke={primary}
            strokeWidth="1.7"
          />
          <circle cx="10.5" cy="9.4" r="1.7" fill={primary} />
          <path d="M9.7 10.9 L11.3 10.9 L11.7 13.7 L9.3 13.7 Z" fill={primary} />
          <line
            x1="15.5"
            y1="15.5"
            x2="21.2"
            y2="21.2"
            stroke={primary}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </g>
      );

    case 'romance':
      // Sculpted twin-ribbon folded heart
      return (
        <g transform="translate(19 19) scale(1.08)">
          <path
            d="M12 20.4 C12 20.4 3.5 14.9 3.5 8.8 C3.5 5.8 5.8 3.6 8.6 3.6 C10.3 3.6 11.4 4.5 12 5.6 C12.6 4.5 13.7 3.6 15.4 3.6 C18.2 3.6 20.5 5.8 20.5 8.8 C20.5 14.9 12 20.4 12 20.4 Z"
            fill={secondary}
            stroke={primary}
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path
            d="M7.2 7.8 C7.7 6.5 8.9 5.9 10.1 6.3"
            fill="none"
            stroke={primary}
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <path
            d="M12 6.6 L12 19.6"
            stroke={primary}
            strokeWidth="1.1"
            strokeOpacity="0.6"
          />
        </g>
      );

    case 'action':
      // Rising twin mountain summit with forged katana spire (Espírito de Jornada)
      return (
        <g transform="translate(19 19) scale(1.08)">
          <path
            d="M2.2 18.8 L9.4 7.2 L13.4 13.4 L16.2 9.8 L21.8 18.8 Z"
            fill={secondary}
            stroke={primary}
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path
            d="M9.4 7.2 L11.4 10.4 L9.4 11.4 L7.6 10.1 Z"
            fill={primary}
          />
          <path
            d="M12 2.4 L13.1 4.6 L12 6.2 L10.9 4.6 Z"
            fill={primary}
          />
        </g>
      );

    case 'fantasy':
      // Open grimoire / atlas with hovering celestial four-point compass star (Cartógrafo de Mundos)
      return (
        <g transform="translate(19 19) scale(1.08)">
          <path
            d="M12 10.5 C9.6 8.9 5.8 8.7 2.8 9.7 V19.5 C5.8 18.5 9.6 18.7 12 20.3 C14.4 18.7 18.2 18.5 21.2 19.5 V9.7 C18.2 8.7 14.4 8.9 12 10.5 Z"
            fill={secondary}
            stroke={primary}
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <line x1="12" y1="10.5" x2="12" y2="20.1" stroke={primary} strokeWidth="1.4" />
          <path
            d="M12 1.8 L13.2 4.7 L16.1 5.9 L13.2 7.1 L12 10 L10.8 7.1 L7.9 5.9 L10.8 4.7 Z"
            fill={primary}
          />
        </g>
      );

    case 'scifi':
      // Orbital ringed planet with telemetry satellite node (Além do Horizonte)
      return (
        <g transform="translate(19 19) scale(1.08)">
          <circle
            cx="12"
            cy="12"
            r="5.1"
            fill={secondary}
            stroke={primary}
            strokeWidth="1.6"
          />
          <ellipse
            cx="12"
            cy="12"
            rx="10.2"
            ry="3.6"
            transform="rotate(-24 12 12)"
            fill="none"
            stroke={primary}
            strokeWidth="1.5"
          />
          <circle cx="19.6" cy="8.4" r="1.6" fill={primary} />
        </g>
      );

    case 'drama':
    default:
      // Sculpted 5-petal Japanese cherry blossom (sakura) with notched petals (Beleza do Cotidiano)
      return (
        <g transform="translate(19 19) scale(1.08)">
          {[0, 72, 144, 216, 288].map((deg) => (
            <path
              key={deg}
              d="M12 10.4 C9.6 7.4 9.5 3.6 11.2 2.4 L12 3.8 L12.8 2.4 C14.5 3.6 14.4 7.4 12 10.4 Z"
              transform={`rotate(${deg} 12 12)`}
              fill={secondary}
              stroke={primary}
              strokeWidth="1.25"
              strokeLinejoin="round"
            />
          ))}
          <circle cx="12" cy="12" r="2.2" fill={primary} />
        </g>
      );
  }
}

interface MilestoneMedallionProps {
  milestone: LibraryMilestone;
  active?: boolean;
  celebrating?: boolean;
  className?: string;
}

/**
 * Apple Fitness / Game Center-inspired sculptural metallic award medallion.
 * Uses faceted bevel gradients, distinct silhouettes per category, an animated
 * Framer Motion perimeter progression arc, bespoke symbolic SVG artwork per
 * achievement, and spring unlock micro-interactions while respecting REPLAY's
 * neutral metal + Apple Blue palette.
 */
export function MilestoneMedallion({
  milestone,
  active = false,
  celebrating = false,
  className,
}: MilestoneMedallionProps) {
  const uid = useId().replace(/:/g, '');
  const prefersReducedMotion = useReducedMotion() ?? false;
  const finish = resolveFinish(milestone);
  const palette = FINISH_PALETTES[finish];
  const outerPath = getOuterShapePath(milestone.shape);
  const innerPath = getInnerShapePath(milestone.shape);

  // Subtle circular progress track hugging the medallion perimeter
  const ringRadius = 30.2;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const progressOffset =
    ringCircumference *
    (1 - Math.max(0, Math.min(100, milestone.progressPercent)) / 100);

  return (
    <motion.div
      animate={
        celebrating && !prefersReducedMotion
          ? { scale: [1, 1.14, 0.97, 1.04], rotate: [0, -6, 4, 0] }
          : active && !prefersReducedMotion
            ? { scale: 1.07, y: -2, rotate: 0 }
            : { scale: 1, y: 0, rotate: 0 }
      }
      whileHover={prefersReducedMotion ? undefined : { scale: 1.07, y: -2 }}
      whileTap={prefersReducedMotion ? undefined : { scale: 0.94 }}
      transition={
        celebrating && !prefersReducedMotion
          ? { duration: 0.52, ease: APPLE_EASE }
          : APPLE_SPRING_SNAPPY
      }
      className={cn(
        'relative inline-flex h-[58px] w-[58px] shrink-0 items-center justify-center select-none',
        className
      )}
      aria-hidden="true"
    >
      {/* Concentric Apple Blue optical unlock ring burst */}
      {celebrating && !prefersReducedMotion && (
        <motion.span
          aria-hidden="true"
          initial={{ scale: 0.72, opacity: 0.78 }}
          animate={{ scale: 1.52, opacity: 0 }}
          transition={{ duration: 0.65, ease: APPLE_EASE }}
          className="pointer-events-none absolute inset-0 rounded-full border-2 border-[var(--accent)]"
        />
      )}

      <svg
        viewBox="0 0 64 64"
        className={cn(
          'h-full w-full overflow-visible transition-[filter] duration-250',
          finish === 'platinum'
            ? 'drop-shadow-[0_6px_14px_rgba(10,132,255,0.28)]'
            : finish === 'sapphire'
              ? 'drop-shadow-[0_5px_12px_rgba(10,132,255,0.2)]'
              : 'drop-shadow-[0_4px_10px_rgba(0,0,0,0.22)]'
        )}
      >
        <defs>
          <linearGradient id={`${uid}-rim`} x1="12%" y1="6%" x2="88%" y2="94%">
            <stop offset="0%" stopColor={palette.rimStart} />
            <stop offset="48%" stopColor={palette.rimMid} />
            <stop offset="100%" stopColor={palette.rimEnd} />
          </linearGradient>
          <linearGradient id={`${uid}-face`} x1="18%" y1="8%" x2="82%" y2="92%">
            <stop offset="0%" stopColor={palette.faceTop} />
            <stop offset="100%" stopColor={palette.faceBottom} />
          </linearGradient>
          <linearGradient id={`${uid}-sheen`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.48" />
            <stop offset="42%" stopColor="#ffffff" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
          </linearGradient>
          <clipPath id={`${uid}-clip`}>
            <path d={outerPath} />
          </clipPath>
        </defs>

        {/* Precision outer progression ring */}
        <circle
          cx="32"
          cy="32"
          r={ringRadius}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          className="text-[var(--border-hairline)] opacity-75"
        />
        <motion.circle
          cx="32"
          cy="32"
          r={ringRadius}
          fill="none"
          stroke={palette.arcColor}
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeDasharray={ringCircumference}
          initial={
            prefersReducedMotion
              ? { strokeDashoffset: progressOffset }
              : { strokeDashoffset: ringCircumference }
          }
          animate={{ strokeDashoffset: progressOffset }}
          transition={
            prefersReducedMotion
              ? { duration: 0 }
              : { duration: 0.72, ease: APPLE_EASE }
          }
          transform="rotate(-90 32 32)"
        />

        {/* Metallic outer bevel */}
        <path
          d={outerPath}
          fill={`url(#${uid}-rim)`}
          stroke="rgba(255,255,255,0.25)"
          strokeWidth="0.7"
        />

        {/* Sculptural inset core */}
        <path
          d={innerPath}
          fill={`url(#${uid}-face)`}
          stroke={palette.innerRing}
          strokeWidth="0.9"
        />

        {/* Diagonal optical facet plane + hover/celebration gleam */}
        <g clipPath={`url(#${uid}-clip)`}>
          <path d="M0 0 L64 0 L28 64 L0 64 Z" fill={`url(#${uid}-sheen)`} />
          <path
            d="M32 6 L56 32 L32 58 L8 32 Z"
            fill="none"
            stroke={palette.facetHighlight}
            strokeWidth="0.6"
          />
          <rect
            x="-26"
            y="-12"
            width="16"
            height="88"
            transform="rotate(24 32 32)"
            fill="rgba(255,255,255,0.34)"
            className={cn(
              'transition-transform duration-300 ease-[cubic-bezier(0.23,1,0.32,1)]',
              active || celebrating
                ? 'translate-x-[96px]'
                : '-translate-x-[16px] group-hover/award:translate-x-[96px] group-focus-visible/award:translate-x-[96px]'
            )}
          />
        </g>

        {/* Mastery top crown pip for max-tier badges */}
        {milestone.isMax && (
          <circle
            cx="32"
            cy="7.2"
            r="2.1"
            fill="#ffffff"
            stroke={palette.rimEnd}
            strokeWidth="0.75"
          />
        )}

        {/* Bespoke center sculpted symbolic emblem */}
        <g
          className="drop-shadow-[0_1.5px_2.5px_rgba(0,0,0,0.45)]"
          data-emblem={milestone.icon}
        >
          {renderSculptedEmblem(
            milestone.icon,
            palette.iconPrimary,
            palette.iconSecondary
          )}
        </g>
      </svg>
    </motion.div>
  );
}
