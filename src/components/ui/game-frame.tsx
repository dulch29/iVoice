'use client';

import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface CornerBracketsProps {
  variant?: 'accent' | 'danger' | 'muted';
  size?: 'sm' | 'md';
  className?: string;
}

const BRACKET_COLORS: Record<NonNullable<CornerBracketsProps['variant']>, string> = {
  accent: 'border-accent/80',
  danger: 'border-red-500/80',
  muted: 'border-border',
};

const BRACKET_SIZES: Record<NonNullable<CornerBracketsProps['size']>, string> = {
  sm: 'h-2 w-2',
  md: 'h-2.5 w-2.5',
};

/** Renders 4 crisp 1px L-shaped crosshair brackets framing a game surface. */
export function CornerBrackets({
  variant = 'accent',
  size = 'md',
  className,
}: CornerBracketsProps) {
  const color = BRACKET_COLORS[variant];
  const dims = BRACKET_SIZES[size];

  return (
    <span
      aria-hidden="true"
      className={cn('pointer-events-none absolute inset-0', className)}
    >
      <span
        className={cn(
          'absolute -left-px -top-px border-l border-t',
          dims,
          color
        )}
      />
      <span
        className={cn(
          'absolute -right-px -top-px border-r border-t',
          dims,
          color
        )}
      />
      <span
        className={cn(
          'absolute -bottom-px -left-px border-b border-l',
          dims,
          color
        )}
      />
      <span
        className={cn(
          'absolute -bottom-px -right-px border-b border-r',
          dims,
          color
        )}
      />
    </span>
  );
}

export interface KeycapHintProps {
  keys: string;
  label?: string;
  className?: string;
}

/** Tactile keycap legend item for game overlays and navigation bars. */
export function KeycapHint({ keys, label, className }: KeycapHintProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 text-xs text-muted-foreground',
        className
      )}
    >
      <kbd className="rounded-[2px] border border-border bg-[#09090b] px-1.5 py-0.5 font-mono text-[11px] leading-none text-foreground">
        {keys}
      </kbd>
      {label && <span>{label}</span>}
    </span>
  );
}

export function KeycapBar({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-end gap-x-4 gap-y-1.5',
        className
      )}
    >
      {children}
    </div>
  );
}

export interface FocusBracketsProps {
  active: boolean;
  className?: string;
}

/** Symmetrical Hollow Knight-style directional focus indicators (transform/opacity only). */
export function FocusBrackets({ active, className }: FocusBracketsProps) {
  return (
    <span
      aria-hidden="true"
      className={cn('inline-flex items-center gap-1.5', className)}
    >
      <span
        className={cn(
          'font-mono text-xs text-accent transition-[transform,opacity] duration-150 [transition-timing-function:var(--ease-out)]',
          active ? 'translate-x-0 opacity-100' : '-translate-x-1 opacity-0'
        )}
      >
        ▸
      </span>
    </span>
  );
}
