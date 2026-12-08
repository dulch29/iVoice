'use client';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export interface CaseTapePlayer {
  name: string;
  isHost?: boolean;
}

export interface CaseTapeSummaryProps {
  storyTitle: string;
  clockTime: string;
  endingTitle?: string;
  endingSummary?: string;
  cluesCount: number;
  peakTension: number;
  players?: CaseTapePlayer[];
  shareCopied: boolean;
  onCopyShare: () => void;
  primaryActionLabel?: string;
  primaryActionDisabled?: boolean;
  onPrimaryAction?: () => void;
  secondaryActionLabel: string;
  onSecondaryAction: () => void;
}

export function CaseTapeSummary({
  storyTitle,
  clockTime,
  endingTitle,
  endingSummary,
  cluesCount,
  peakTension,
  players,
  shareCopied,
  onCopyShare,
  primaryActionLabel,
  primaryActionDisabled = false,
  onPrimaryAction,
  secondaryActionLabel,
  onSecondaryAction,
}: CaseTapeSummaryProps) {
  return (
    <section
      className="w-full space-y-4 rounded-md border border-border bg-card p-5 text-left"
      aria-label="สรุปเหตุการณ์"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2 font-mono text-xs text-red-400">
          <span
            className="h-1.5 w-1.5 rounded-full bg-red-600"
            aria-hidden="true"
          />
          REC END · {clockTime} น.
        </span>
        <Badge variant="default">{storyTitle}</Badge>
      </div>

      <div className="space-y-1.5">
        <h2 className="text-xl font-semibold tracking-tight text-foreground">
          {endingTitle || 'สิ้นสุดเหตุการณ์'}
        </h2>
        {endingSummary && (
          <p className="text-sm leading-relaxed text-zinc-400">
            {endingSummary}
          </p>
        )}
      </div>

      <dl className="grid grid-cols-3 gap-3 border-y border-zinc-800 py-3">
        <div>
          <dt className="text-xs text-muted-foreground">เวลาจบ</dt>
          <dd className="mt-1 font-mono text-sm font-medium text-foreground tabular-nums">
            {clockTime} น.
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">เบาะแสที่พบ</dt>
          <dd className="mt-1 font-mono text-sm font-medium text-foreground tabular-nums">
            {cluesCount} ชิ้น
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">ความตึงเครียดสูงสุด</dt>
          <dd className="mt-1 font-mono text-sm font-medium text-foreground tabular-nums">
            {Math.round(peakTension)}%
          </dd>
        </div>
      </dl>

      {players && players.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">ผู้ร่วมเหตุการณ์</p>
          <div className="flex flex-wrap gap-2">
            {players.map((player, idx) => (
              <Badge
                key={`${player.name}-${idx}`}
                variant={player.isHost ? 'crimson' : 'muted'}
              >
                {player.name}
                {player.isHost ? ' · Host' : ''}
              </Badge>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-col gap-3 border-t border-zinc-800 pt-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="font-mono text-xs tracking-wider text-zinc-500">
          PROJECT IVOICE · HAMSTER HUB
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onCopyShare}
          >
            {shareCopied ? 'คัดลอกผลแล้ว' : 'แชร์ผลลัพธ์'}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={onSecondaryAction}
          >
            {secondaryActionLabel}
          </Button>
          {primaryActionLabel && onPrimaryAction && (
            <Button
              type="button"
              variant="default"
              size="sm"
              disabled={primaryActionDisabled}
              onClick={onPrimaryAction}
            >
              {primaryActionLabel}
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}
