'use client';

import {
  ArrowLeft,
  Car,
  ScrollText,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { RoomPublicPlayer } from '@/lib/multiplayer/types';

export interface StageHeaderProps {
  episodeTitle: string;
  clockTime: string;
  locationLabel: string;
  isLiveIndicatorActive: boolean;
  cluesCount: number;
  clueFlash: boolean;
  showNotes: boolean;
  isMuted: boolean;
  onBack: () => void;
  backLabel: string;
  backAriaLabel: string;
  onToggleNotes: () => void;
  onToggleMute: () => void;
  // Solo-only optional props
  showDrivingMode?: boolean;
  drivingMode?: boolean;
  onToggleDrivingMode?: () => void;
  // Co-op optional props
  roomCode?: string;
  players?: RoomPublicPlayer[];
  readyCount?: number;
  totalPlayers?: number;
  isResolving?: boolean;
  ended?: boolean;
}

export function StageHeader({
  episodeTitle,
  clockTime,
  locationLabel,
  isLiveIndicatorActive,
  cluesCount,
  clueFlash,
  showNotes,
  isMuted,
  onBack,
  backLabel,
  backAriaLabel,
  onToggleNotes,
  onToggleMute,
  showDrivingMode = false,
  drivingMode = false,
  onToggleDrivingMode,
  roomCode,
  players,
  readyCount,
  totalPlayers,
  isResolving = false,
  ended = false,
}: StageHeaderProps) {
  return (
    <header className="relative z-20 flex flex-col gap-2 border-b border-border pb-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 shrink-0 rounded-full transition-colors duration-150 ${
              isLiveIndicatorActive ? 'bg-red-600' : 'bg-zinc-700'
            }`}
          />
          <span className="shrink-0 font-mono text-sm text-zinc-200">
            {clockTime}
          </span>
          {roomCode && (
            <Badge variant="muted" className="shrink-0 font-mono">
              {roomCode}
            </Badge>
          )}
          <div className="flex min-w-0 flex-col sm:flex-row sm:items-center sm:gap-2">
            <span className="min-w-0 truncate text-xs font-medium text-zinc-200">
              {episodeTitle}
            </span>
            {locationLabel && (
              <span className="hidden min-w-0 truncate text-xs text-muted-foreground sm:inline">
                · {locationLabel}
              </span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onBack}
            aria-label={backAriaLabel}
            className="min-h-[44px] min-w-[44px] px-2 text-xs text-muted-foreground"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">{backLabel}</span>
          </Button>

          {showDrivingMode && onToggleDrivingMode && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onToggleDrivingMode}
              aria-pressed={drivingMode}
              aria-label={
                drivingMode
                  ? 'ปิดโหมดขับรถแบบแฮนด์ฟรี'
                  : 'เปิดโหมดขับรถแบบแฮนด์ฟรี'
              }
              className={`min-h-[44px] min-w-[44px] px-2 text-xs ${
                drivingMode ? 'text-red-400' : 'text-muted-foreground'
              }`}
            >
              <Car className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">โหมดขับรถ</span>
            </Button>
          )}

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onToggleNotes}
            aria-expanded={showNotes}
            aria-label="เปิดหรือปิดบันทึกและเบาะแส"
            className={`min-h-[44px] min-w-[44px] px-2 text-xs transition-colors duration-150 ${
              clueFlash || showNotes ? 'text-red-400' : 'text-muted-foreground'
            }`}
          >
            <ScrollText className="h-4 w-4" aria-hidden="true" />
            {cluesCount > 0 && (
              <span className={`font-mono ${clueFlash ? 'animate-pulse' : ''}`}>
                {cluesCount}
              </span>
            )}
            {clueFlash && (
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-500"
              />
            )}
            <span className="sr-only" role="status">
              {clueFlash ? 'พบเบาะแสใหม่' : ''}
            </span>
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onToggleMute}
            aria-pressed={isMuted}
            aria-label={isMuted ? 'เปิดเสียง' : 'ปิดเสียง'}
            className="min-h-[44px] min-w-[44px]"
          >
            {isMuted ? (
              <VolumeX className="h-4 w-4 text-red-400" aria-hidden="true" />
            ) : (
              <Volume2
                className="h-4 w-4 text-muted-foreground"
                aria-hidden="true"
              />
            )}
          </Button>
        </div>
      </div>

      {locationLabel && (
        <p className="truncate text-xs text-muted-foreground sm:hidden">
          {locationLabel}
        </p>
      )}

      {players && players.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            {players.map((p) => (
              <span
                key={p.publicId}
                className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 ${
                  p.hasSubmitted
                    ? 'border-red-900/60 bg-red-950/30 text-zinc-200'
                    : 'border-border bg-card text-muted-foreground'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${
                    p.hasSubmitted ? 'bg-red-500' : 'bg-zinc-600'
                  }`}
                />
                <span>
                  {p.name}
                  {p.isSelf ? ' (คุณ)' : ''}
                </span>
              </span>
            ))}
          </div>
          {!ended &&
            typeof readyCount === 'number' &&
            typeof totalPlayers === 'number' && (
              <span className="font-mono text-muted-foreground">
                {isResolving
                  ? 'กำลังดำเนินเหตุการณ์...'
                  : `พร้อมแล้ว ${readyCount}/${totalPlayers} คน`}
              </span>
            )}
        </div>
      )}
    </header>
  );
}
