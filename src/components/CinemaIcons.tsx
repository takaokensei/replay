interface SeekIconProps {
  seconds: number;
  className?: string;
}

/**
 * Hand-crafted SF-Symbol-inspired `gobackward.{5,10,15}` glyph with optical
 * centering so the numeral never collides with the circular arrow stroke.
 */
export function SeekBackwardIcon({ seconds, className }: SeekIconProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M12.2 6.8L8.4 9.7L12.1 12.7"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M9.6 9.8C11.3 8.1 13.6 7.1 16.2 7.1C21.4 7.1 25.6 11.3 25.6 16.5C25.6 21.7 21.4 25.9 16.2 25.9C11.3 25.9 7.3 22.2 6.8 17.5"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <text
        x="16.1"
        y="20.4"
        textAnchor="middle"
        fill="currentColor"
        fontSize="9.8"
        fontWeight="700"
        fontFamily="-apple-system, BlinkMacSystemFont, 'SF Pro Text', system-ui, sans-serif"
        style={{ fontVariantNumeric: 'tabular-nums' }}
      >
        {seconds}
      </text>
    </svg>
  );
}

/**
 * Hand-crafted SF-Symbol-inspired `goforward.{5,10,15}` glyph with optical
 * centering so the numeral never collides with the circular arrow stroke.
 */
export function SeekForwardIcon({ seconds, className }: SeekIconProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M19.8 6.8L23.6 9.7L19.9 12.7"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M22.4 9.8C20.7 8.1 18.4 7.1 15.8 7.1C10.6 7.1 6.4 11.3 6.4 16.5C6.4 21.7 10.6 25.9 15.8 25.9C20.7 25.9 24.7 22.2 25.2 17.5"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <text
        x="15.9"
        y="20.4"
        textAnchor="middle"
        fill="currentColor"
        fontSize="9.8"
        fontWeight="700"
        fontFamily="-apple-system, BlinkMacSystemFont, 'SF Pro Text', system-ui, sans-serif"
        style={{ fontVariantNumeric: 'tabular-nums' }}
      >
        {seconds}
      </text>
    </svg>
  );
}

export function ApplePlayGlyph({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 28 28"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M9.4 5.75C8.35 5.13 7 5.89 7 7.12V20.88C7 22.11 8.35 22.87 9.4 22.25L21.05 15.37C22.08 14.76 22.08 13.24 21.05 12.63L9.4 5.75Z" />
    </svg>
  );
}

export function ApplePauseGlyph({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 28 28"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <rect x="7" y="5.5" width="5" height="17" rx="2" />
      <rect x="16" y="5.5" width="5" height="17" rx="2" />
    </svg>
  );
}

/**
 * Distinct 16:9 aspect-ratio Fill icon (avoids confusion with Fullscreen arrows).
 */
export function AspectFillIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect
        x="2.75"
        y="5.25"
        width="18.5"
        height="13.5"
        rx="2.6"
        stroke="currentColor"
        strokeWidth="1.9"
      />
      <rect
        x="5.75"
        y="8.25"
        width="12.5"
        height="7.5"
        rx="1.2"
        fill="currentColor"
        fillOpacity="0.92"
      />
    </svg>
  );
}

/**
 * Distinct 16:9 aspect-ratio Original Fit (letterbox) icon.
 */
export function AspectFitIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect
        x="2.75"
        y="5.25"
        width="18.5"
        height="13.5"
        rx="2.6"
        stroke="currentColor"
        strokeWidth="1.9"
      />
      <path
        d="M7.5 10L5.5 12L7.5 14M16.5 10L18.5 12L16.5 14"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

