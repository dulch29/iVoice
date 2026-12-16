'use client';

import { Button } from '@/components/ui/button';
import {
  updateGameOptions,
  useGameOptions,
  type VisualMode,
} from '@/lib/storage/options';
import { cn } from '@/lib/utils';

export interface VisualModeToggleProps {
  label?: string;
  description?: string;
  variant?: 'default' | 'minimal';
  onSelect?: (mode: VisualMode) => void;
  className?: string;
}

export function VisualModeToggle({
  label,
  description,
  variant = 'default',
  onSelect,
  className,
}: VisualModeToggleProps) {
  const options = useGameOptions();

  const handleSelect = (mode: VisualMode) => {
    updateGameOptions({ visualMode: mode });
    onSelect?.(mode);
  };

  if (variant === 'minimal') {
    const isAudioOnly = options.visualMode === 'audio-only';
    const isVisual = options.visualMode === 'visual-minimap';

    return (
      <div className={cn('flex flex-col gap-2', className)}>
        {(label || description) && (
          <div>
            {label && (
              <p className="text-xs font-medium text-zinc-200">{label}</p>
            )}
            {description && (
              <p className="text-xs text-muted-foreground">{description}</p>
            )}
          </div>
        )}
        <div
          role="group"
          aria-label="โหมดการแสดงผล"
          className="inline-flex items-center gap-3 text-xs"
        >
          <button
            type="button"
            aria-pressed={isAudioOnly}
            onClick={() => handleSelect('audio-only')}
            className="inline-flex min-h-[44px] cursor-pointer items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            <span
              className={cn(
                'border-b-2 pb-0.5 transition-colors duration-150',
                isAudioOnly
                  ? 'border-accent font-medium text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              )}
            >
              เสียงล้วน
            </span>
          </button>
          <span aria-hidden="true" className="h-3 w-px bg-border/80" />
          <button
            type="button"
            aria-pressed={isVisual}
            onClick={() => handleSelect('visual-minimap')}
            className="inline-flex min-h-[44px] cursor-pointer items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            <span
              className={cn(
                'border-b-2 pb-0.5 transition-colors duration-150',
                isVisual
                  ? 'border-accent font-medium text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              )}
            >
              ภาพ + แผนที่
            </span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      {(label || description) && (
        <div>
          {label && (
            <p className="text-xs font-medium text-zinc-200">{label}</p>
          )}
          {description && (
            <p className="text-xs text-muted-foreground">{description}</p>
          )}
        </div>
      )}
      <div
        role="group"
        aria-label="โหมดการแสดงผล"
        className="grid grid-cols-2 gap-1 rounded-[2px] border border-border bg-[#0E0E10] p-1"
      >
        <Button
          type="button"
          variant={options.visualMode === 'audio-only' ? 'default' : 'ghost'}
          size="sm"
          aria-pressed={options.visualMode === 'audio-only'}
          onClick={() => handleSelect('audio-only')}
          className="min-h-[44px] text-xs"
        >
          เสียงล้วน
        </Button>
        <Button
          type="button"
          variant={
            options.visualMode === 'visual-minimap' ? 'default' : 'ghost'
          }
          size="sm"
          aria-pressed={options.visualMode === 'visual-minimap'}
          onClick={() => handleSelect('visual-minimap')}
          className="min-h-[44px] text-xs"
        >
          ภาพ + แผนที่
        </Button>
      </div>
    </div>
  );
}
