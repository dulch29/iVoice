'use client';

import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Map as MapIcon,
  ScrollText,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CornerBrackets } from '@/components/ui/game-frame';
import type { RoomPublicPlayer } from '@/lib/multiplayer/types';

export function formatCompactLocation(
  episodeTitle: string,
  locationLabel: string
): string {
  const cleanLoc = locationLabel.trim();
  if (!cleanLoc) return '';
  const parts = cleanLoc
    .split(/\s*[·•—–-]\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length > 1) {
    const first = parts[0];
    if (episodeTitle.includes(first) || first.includes(episodeTitle)) {
      return parts.slice(1).join(' · ');
    }
  }
  if (cleanLoc === episodeTitle.trim()) return '';
  return cleanLoc;
}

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
  // Cinema Pause Overlay triggers (optional for Solo Stage)
  hasMap?: boolean;
  showMap?: boolean;
  onToggleMap?: () => void;
  notesLabel?: string;
  // Deadline / Tension & Quick Volume
  minutesLeft?: number;
  maxMinutes?: number;
  tension?: number;
  narrativeFrame?: 'storyline' | 'diverged';
  escapeProgress?: number;
  threatStatus?: string;
  masterVolume?: number;
  onVolumeChange?: (volume: number) => void;
  // Co-op optional props
  roomCode?: string;
  players?: RoomPublicPlayer[];
  readyCount?: number;
  totalPlayers?: number;
  isResolving?: boolean;
  ended?: boolean;
  playerHp?: number;
  maxHp?: number;
  isInnerVoice?: boolean;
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
  hasMap = false,
  showMap = false,
  onToggleMap,
  notesLabel,
  minutesLeft,
  tension = 25,
  narrativeFrame = 'storyline',
  escapeProgress,
  threatStatus,
  masterVolume,
  onVolumeChange,
  roomCode,
  players,
  readyCount,
  totalPlayers,
  isResolving = false,
  ended = false,
  playerHp,
  maxHp = 100,
  isInnerVoice = false,
}: StageHeaderProps) {
  const [showVolumePopover, setShowVolumePopover] = useState(false);
  const volumePopoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!showVolumePopover) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowVolumePopover(false);
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (
        volumePopoverRef.current &&
        !volumePopoverRef.current.contains(e.target as Node)
      ) {
        setShowVolumePopover(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [showVolumePopover]);

  const compactLocation = formatCompactLocation(episodeTitle, locationLabel);
  const isUrgent =
    (typeof minutesLeft === 'number' && minutesLeft <= 3) || tension >= 75;
  const effectiveVolume =
    typeof masterVolume === 'number' ? masterVolume : 0.88;

  return (
    <header
      className={`sticky top-0 z-30 -mx-4 flex flex-col gap-2 border-b bg-[#09090B]/95 px-4 pt-2 pb-3 transition-colors duration-300 sm:-mx-6 sm:px-6 ${
        isUrgent ? 'border-red-900/70' : 'border-border'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onBack}
            aria-label={backAriaLabel}
            className="min-h-[44px] min-w-[44px] shrink-0 touch-manipulation px-2 text-xs text-muted-foreground"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">{backLabel}</span>
          </Button>
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 shrink-0 rounded-full transition-colors duration-150 ${
              isLiveIndicatorActive ? 'bg-accent' : 'bg-zinc-700'
            }`}
          />
          <span className="shrink-0 font-mono text-sm text-zinc-200 tabular-nums">
            {clockTime}
          </span>
          {roomCode && (
            <span className="shrink-0 border-l border-border pl-2 font-mono text-xs text-muted-foreground">
              {roomCode}
            </span>
          )}
          {isInnerVoice && (
            <span className="hidden shrink-0 rounded-[2px] border border-border bg-[#111114] px-2 py-0.5 font-mono text-xs text-muted-foreground sm:inline-flex">
              เสียงในหัว
            </span>
          )}
          {typeof playerHp === 'number' && (
            <span
              data-testid="player-hp-badge"
              className={`shrink-0 rounded-[2px] border bg-[#111114] px-2 py-0.5 font-mono text-xs tabular-nums ${
                playerHp <= 30
                  ? 'border-red-700 text-red-300'
                  : 'border-border text-zinc-200'
              }`}
            >
              HP {playerHp}/{maxHp}
            </span>
          )}
          {narrativeFrame === 'diverged' && (
            <span
              title={threatStatus || 'กำลังอยู่ในเส้นทางนอกกรอบ'}
              className="shrink-0 border-l-2 border-accent pl-2 font-mono text-xs text-red-400"
            >
              นอกกรอบ · หนี {Math.max(0, Math.min(100, escapeProgress ?? 0))}%
            </span>
          )}
          <div className="flex min-w-0 items-center gap-2">
            <span className="hidden min-w-0 truncate text-xs font-medium text-zinc-200 sm:inline">
              {episodeTitle}
            </span>
            {compactLocation ? (
              <span className="min-w-0 truncate text-xs text-muted-foreground">
                <span className="hidden sm:inline">· </span>
                {compactLocation}
              </span>
            ) : (
              <span className="min-w-0 truncate text-xs font-medium text-zinc-200 sm:hidden">
                {episodeTitle}
              </span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {hasMap && onToggleMap && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onToggleMap}
              aria-expanded={showMap}
              aria-label="เปิดหรือปิดแผนที่"
              className={`min-h-[44px] min-w-[44px] touch-manipulation px-2 text-xs transition-colors duration-150 ${
                showMap ? 'text-accent' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <MapIcon className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">แผนที่</span>
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onToggleNotes}
            aria-expanded={showNotes}
            aria-label="เปิดหรือปิดบันทึกและเบาะแส"
            className={`min-h-[44px] min-w-[44px] touch-manipulation px-2 text-xs transition-colors duration-150 ${
              clueFlash
                ? 'text-red-400'
                : showNotes
                  ? 'text-accent'
                  : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <ScrollText className="h-4 w-4" aria-hidden="true" />
            {notesLabel && (
              <span className="hidden sm:inline">{notesLabel}</span>
            )}
            {cluesCount > 0 && (
              <span className="font-mono">{cluesCount}</span>
            )}
            {clueFlash && (
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full bg-red-500"
              />
            )}
            <span className="sr-only" role="status">
              {clueFlash ? 'พบเบาะแสใหม่' : ''}
            </span>
          </Button>

          {onVolumeChange ? (
            <div ref={volumePopoverRef} className="relative">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setShowVolumePopover((v) => !v)}
                aria-expanded={showVolumePopover}
                aria-label="ปรับระดับเสียง"
                className={`min-h-[44px] min-w-[44px] ${
                  showVolumePopover ? 'text-zinc-100' : 'text-muted-foreground'
                }`}
              >
                {isMuted ? (
                  <VolumeX
                    className="h-4 w-4 text-red-400"
                    aria-hidden="true"
                  />
                ) : (
                  <Volume2 className="h-4 w-4" aria-hidden="true" />
                )}
              </Button>
              {showVolumePopover && (
                <div
                  role="dialog"
                  aria-label="ปรับระดับเสียงหลัก"
                  className="ivoice-popover-enter absolute right-0 top-12 z-40 flex w-56 flex-col gap-3 rounded-[2px] border border-border bg-card p-3 shadow-md"
                >
                  <CornerBrackets size="sm" />
                  <div>
                    <div className="mb-2 flex items-center justify-between text-xs">
                      <span className="text-zinc-200">ระดับเสียง</span>
                      <span className="font-mono text-muted-foreground tabular-nums">
                        {Math.round(effectiveVolume * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(effectiveVolume * 100)}
                      onChange={(e) =>
                        onVolumeChange(
                          Math.max(0, Math.min(1, Number(e.target.value) / 100))
                        )
                      }
                      aria-label="ระดับเสียงหลัก"
                      className="ivoice-range w-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
                    />
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={onToggleMute}
                    aria-pressed={isMuted}
                    aria-label={isMuted ? 'เปิดเสียง' : 'ปิดเสียง'}
                    className={`min-h-[44px] w-full justify-start text-xs ${
                      isMuted ? 'border-red-900/60 text-red-400' : ''
                    }`}
                  >
                    {isMuted ? (
                      <>
                        <VolumeX className="h-4 w-4" aria-hidden="true" />
                        <span>เปิดเสียงอีกครั้ง</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="h-4 w-4" aria-hidden="true" />
                        <span>ปิดเสียงทั้งหมด</span>
                      </>
                    )}
                  </Button>
                </div>
              )}
            </div>
          ) : (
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
          )}
        </div>
      </div>

      {players && players.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            {players.map((p) => (
              <span
                key={p.publicId}
                className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 ${
                  p.hasSubmitted
                    ? 'border-accent/60 bg-accent/15 text-foreground'
                    : 'border-border bg-card text-muted-foreground'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${
                    p.hasSubmitted ? 'bg-accent' : 'bg-zinc-600'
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
