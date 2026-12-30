import type { CSSProperties, ReactNode } from 'react';
import { motion } from 'motion/react';
import { cn } from '@/src/lib/utils';

export interface PreferencesSwitchRowProps {
  labelId: string;
  label: ReactNode;
  description?: ReactNode;
  checked: boolean;
  onToggle: () => void;
  variant?: 'compact' | 'macos-spring';
  density?: 'sm' | 'md';
  prefersReducedMotion?: boolean;
  testId?: string;
  className?: string;
}

/**
 * Accessible-by-construction settings switch row that enforces `role="switch"`,
 * `aria-labelledby`, `aria-checked`, and keyboard focus-visible rings consistently.
 */
export function PreferencesSwitchRow({
  labelId,
  label,
  description,
  checked,
  onToggle,
  variant = 'compact',
  density = 'sm',
  prefersReducedMotion = false,
  testId,
  className,
}: PreferencesSwitchRowProps) {
  const isSpring = variant === 'macos-spring';

  const switchButton = (
    <button
      type="button"
      role="switch"
      aria-labelledby={labelId}
      aria-checked={checked}
      onClick={onToggle}
      data-testid={testId}
      className={cn(
        'relative inline-flex shrink-0 items-center rounded-full transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)]',
        isSpring
          ? cn(
              'h-[30px] w-[50px] p-[2px] duration-200',
              checked
                ? 'bg-[var(--accent)]'
                : 'bg-[var(--separator)] dark:bg-white/18'
            )
          : cn(
              'h-6 w-11',
              checked ? 'bg-[var(--accent)]' : 'bg-[var(--separator)]'
            )
      )}
    >
      {isSpring ? (
        <motion.span
          layout
          transition={
            prefersReducedMotion
              ? { duration: 0.01 }
              : {
                  type: 'spring',
                  stiffness: 520,
                  damping: 32,
                  mass: 0.7,
                }
          }
          className={cn(
            'block h-[26px] w-[26px] rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.22),0_0.5px_1px_rgba(0,0,0,0.12)]',
            checked ? 'ml-auto' : 'ml-0'
          )}
        />
      ) : (
        <span
          className={cn(
            'inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform',
            checked ? 'translate-x-5.5' : 'translate-x-0.5'
          )}
        />
      )}
    </button>
  );

  if (isSpring) {
    return (
      <section
        className={cn(
          'overflow-hidden rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45',
          className
        )}
      >
        <div className="flex min-h-[56px] items-center justify-between gap-4 px-4 py-3.5">
          <div className="space-y-0.5 min-w-0">
            <p
              id={labelId}
              className="text-[13.5px] font-medium text-[var(--text-primary)]"
            >
              {label}
            </p>
            {description && (
              <p className="text-[12px] leading-[1.45] text-[var(--text-secondary)]">
                {description}
              </p>
            )}
          </div>
          {switchButton}
        </div>
      </section>
    );
  }

  return (
    <div
      className={cn(
        'flex items-center justify-between rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 px-4',
        density === 'md' ? 'gap-4 py-3.5' : 'gap-3 py-3',
        className
      )}
    >
      <div className="space-y-0.5 min-w-0">
        <p
          id={labelId}
          className={cn(
            'font-medium text-[var(--text-primary)]',
            density === 'md' ? 'text-[13.5px]' : 'text-[13px]'
          )}
        >
          {label}
        </p>
        {description && (
          <p
            className={cn(
              density === 'md'
                ? 'text-[12px] leading-[1.5] text-[var(--text-secondary)]'
                : 'text-[11.5px] text-[var(--text-tertiary)]'
            )}
          >
            {description}
          </p>
        )}
      </div>
      {switchButton}
    </div>
  );
}

export interface PreferencesOptionGroupProps<T extends string | number> {
  options: readonly T[];
  value: T extends string ? string : number;
  onChange: (value: T) => void;
  renderLabel: (option: T, active: boolean) => ReactNode;
  containerClassName: string;
  variant?: 'outlined' | 'pill';
  buttonClassName?: string;
  getTestId?: (option: T) => string;
  getButtonStyle?: (option: T) => CSSProperties | undefined;
}

/**
 * Mutually-exclusive preference button group that enforces `aria-pressed` and
 * suppresses redundant UI audio (`data-ui-sound="none"`) when clicking the active option.
 */
export function PreferencesOptionGroup<T extends string | number>({
  options,
  value,
  onChange,
  renderLabel,
  containerClassName,
  variant = 'outlined',
  buttonClassName,
  getTestId,
  getButtonStyle,
}: PreferencesOptionGroupProps<T>) {
  return (
    <div className={containerClassName}>
      {options.map((option) => {
        const active = value === option;
        return (
          <button
            key={String(option)}
            type="button"
            aria-pressed={active}
            data-ui-sound={active ? 'none' : 'select'}
            onClick={() => onChange(option)}
            data-testid={getTestId?.(option)}
            style={getButtonStyle?.(option)}
            className={cn(
              'font-medium transition-colors cursor-pointer',
              variant === 'pill'
                ? cn(
                    'rounded-lg px-2.5 py-1 text-[12px] tabular-nums',
                    active
                      ? 'bg-[var(--accent)] text-white'
                      : 'bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                  )
                : cn(
                    'rounded-xl border',
                    active
                      ? 'border-[var(--accent)] bg-[var(--bg-active)] text-[var(--accent)]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 text-[var(--text-primary)]'
                  ),
              buttonClassName
            )}
          >
            {renderLabel(option, active)}
          </button>
        );
      })}
    </div>
  );
}
