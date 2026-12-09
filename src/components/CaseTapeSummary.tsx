'use client';

import { EndingsProgress } from '@/components/EndingsProgress';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export interface CaseTapePlayer {
  name: string;
  isHost?: boolean;
}

export interface CaseTapeSummaryProps {
  storyId?: string;
  endingIds?: string[];
  storyTitle: string;
  clockTime: string;
  endingTitle?: string;
  endingSummary?: string;
  cluesCount: number;
  peakTension: number;
  players?: CaseTapePlayer[];
  shareCopied: boolean;
  onCopyShare: () => void;
  onOpenNotes?: () => void;
  primaryActionLabel?: string;
  primaryActionDisabled?: boolean;
  onPrimaryAction?: () => void;
  secondaryActionLabel: string;
  onSecondaryAction: () => void;
}

export function CaseTapeSummary({
  storyId,
  endingIds,
  storyTitle,
  clockTime,
  endingTitle,
  endingSummary,
  cluesCount,
  peakTension,
  players,
  shareCopied,
  onCopyShare,
  onOpenNotes,
  primaryActionLabel,
  primaryActionDisabled = false,
  onPrimaryAction,
  secondaryActionLabel,
  onSecondaryAction,
}: CaseTapeSummaryProps) {
  return (
    <section
      className="w-full space-y-4 rounded-md border border-border bg-card p-4 text-left sm:p-6"
      aria-label="สรุปเหตุการณ์"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs text-red-400">
            สิ้นสุดเทป · {clockTime} น.
          </span>
          {storyId && endingIds && endingIds.length > 0 && (
            <span className="text-xs text-muted-foreground">
              · <EndingsProgress storyId={storyId} endingIds={endingIds} />
            </span>
          )}
        </div>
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
        <div className="flex min-w-0 flex-col justify-between">
          <dt className="text-xs leading-snug text-muted-foreground">เวลาจบ</dt>
          <dd className="mt-2 font-mono text-sm font-medium text-foreground tabular-nums">
            {clockTime} น.
          </dd>
        </div>
        <div className="flex min-w-0 flex-col justify-between">
          <dt className="text-xs leading-snug text-muted-foreground">เบาะแสที่พบ</dt>
          <dd className="mt-2 font-mono text-sm font-medium text-foreground tabular-nums">
            {cluesCount} ชิ้น
          </dd>
        </div>
        <div className="flex min-w-0 flex-col justify-between">
          <dt className="text-xs leading-snug text-muted-foreground">ความตึงเครียด</dt>
          <dd className="mt-2 font-mono text-sm font-medium text-foreground tabular-nums">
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
        <p className="font-mono text-xs tracking-wider text-muted-foreground">
          iVoice · Hamster Hub
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {onOpenNotes && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-[44px]"
              onClick={onOpenNotes}
            >
              ดูบันทึกเสียงย้อนหลัง
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="min-h-[44px]"
            onClick={onCopyShare}
          >
            {shareCopied ? 'คัดลอกผลแล้ว' : 'แชร์ผลลัพธ์'}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-[44px]"
            onClick={onSecondaryAction}
          >
            {secondaryActionLabel}
          </Button>
          {primaryActionLabel && onPrimaryAction && (
            <Button
              type="button"
              variant="default"
              size="sm"
              className="min-h-[44px]"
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
