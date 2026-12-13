'use client';

import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Car,
  Headphones,
  Map,
  ScrollText,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { RoomPublicPlayer } from '@/lib/multiplayer/types';
import type { VisualMode } from '@/lib/storage/options';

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
  // Deadline / Tension & Quick Volume
  minutesLeft?: number;
  maxMinutes?: number;
  tension?: number;
  narrativeFrame?: 'storyline' | 'diverged';
  escapeProgress?: number;
  threatStatus?: string;
  masterVolume?: number;
  onVolumeChange?: (volume: number) => void;
  // Solo-only optional props
  showDrivingMode?: boolean;
  drivingMode?: boolean;
  onToggleDrivingMode?: () => void;
  visualMode?: VisualMode;
  onToggleVisualMode?: () => void;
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
  minutesLeft,
  maxMinutes = 15,
  tension = 25,
  narrativeFrame = 'storyline',
  escapeProgress,
  threatStatus,
  masterVolume,
  onVolumeChange,
  showDrivingMode = false,
  drivingMode = false,
  onToggleDrivingMode,
  visualMode,
  onToggleVisualMode,
  roomCode,
  players,
  readyCount,
  totalPlayers,
  isResolving = false,
  ended = false,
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
    const onPointerDown = (e: MouseEvent) => {
      if (
        volumePopoverRef.current &&
        !volumePopoverRef.current.contains(e.target as Node)
      ) {
        setShowVolumePopover(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onPointerDown);
    };
  }, [showVolumePopover]);

  const compactLocation = formatCompactLocation(episodeTitle, locationLabel);
  const elapsedProgress =
    typeof minutesLeft === 'number' && maxMinutes > 0
      ? Math.max(0, Math.min(100, ((maxMinutes - minutesLeft) / maxMinutes) * 100))
      : Math.max(0, Math.min(100, tension));
  const isUrgent =
    (typeof minutesLeft === 'number' && minutesLeft <= 3) || tension >= 75;

  return (
    <header className="relative z-20 flex flex-col gap-2 pb-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 shrink-0 rounded-full transition-colors duration-150 ${
              isLiveIndicatorActive ? 'bg-red-600' : 'bg-zinc-700'
            }`}
          />
          <span className="shrink-0 font-mono text-sm text-zinc-200 tabular-nums">
            {clockTime}
          </span>
          {roomCode && (
            <Badge variant="muted" className="shrink-0 font-mono">
              {roomCode}
            </Badge>
          )}
          {narrativeFrame === 'diverged' && (
            <Badge
              variant="crimson"
              title={threatStatus || 'กำลังอยู่ในเส้นทางนอกกรอบ'}
              className="shrink-0 font-mono"
            >
              นอกกรอบ · หนี {Math.max(0, Math.min(100, escapeProgress ?? 0))}%
            </Badge>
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

          {visualMode && onToggleVisualMode && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onToggleVisualMode}
              aria-pressed={visualMode === 'visual-minimap'}
              aria-label={
                visualMode === 'visual-minimap'
                  ? 'โหมดแสดงผล: ภาพ+แมพ (แตะเพื่อสลับเป็นเสียงล้วน)'
                  : 'โหมดแสดงผล: เสียงล้วน (แตะเพื่อสลับเป็นภาพ+แมพ)'
              }
              className={`min-h-[44px] min-w-[44px] px-2 text-xs ${
                visualMode === 'visual-minimap'
                  ? 'text-zinc-200'
                  : 'text-muted-foreground'
              }`}
            >
              {visualMode === 'audio-only' ? (
                <>
                  <Headphones className="h-4 w-4" aria-hidden="true" />
                  <span className="hidden sm:inline">เสียงล้วน</span>
                </>
              ) : (
                <>
                  <Map className="h-4 w-4" aria-hidden="true" />
                  <span className="hidden sm:inline">ภาพ+แมพ</span>
                </>
              )}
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

          {typeof masterVolume === 'number' && onVolumeChange && (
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
                <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              </Button>
              {showVolumePopover && (
                <div
                  role="dialog"
                  aria-label="ปรับระดับเสียงหลัก"
                  className="ivoice-popover-enter absolute right-0 top-12 z-40 w-48 rounded-md border border-border bg-card p-3 shadow-md"
                >
                  <div className="mb-2 flex items-center justify-between text-xs">
                    <span className="text-zinc-200">ระดับเสียง</span>
                    <span className="font-mono text-muted-foreground tabular-nums">
                      {Math.round(masterVolume * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(masterVolume * 100)}
                    onChange={(e) =>
                      onVolumeChange(
                        Math.max(0, Math.min(1, Number(e.target.value) / 100))
                      )
                    }
                    aria-label="ระดับเสียงหลัก"
                    className="ivoice-range w-full cursor-pointer"
                  />
                </div>
              )}
            </div>
          )}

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
      {/* Diverged Escape Progress Track */}
      {narrativeFrame === 'diverged' && (
        <div
          role="progressbar"
          aria-label="ความคืบหน้าการหลบหนีนอกกรอบ"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.max(0, Math.min(100, escapeProgress ?? 0))}
          className="relative h-1 w-full overflow-hidden rounded-full bg-zinc-900"
        >
          <div
            className="h-full bg-red-600 transition-[width] duration-300 ease-out"
            style={{
              width: `${Math.max(4, Math.min(100, escapeProgress ?? 0))}%`,
            }}
          />
        </div>
      )}

      {/* 1px Hairline Deadline / Tension Progress Track */}
      <div
        role="progressbar"
        aria-label="ความคืบหน้าเข้าใกล้เส้นตาย"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(elapsedProgress)}
        className="relative h-0.5 w-full overflow-hidden bg-zinc-900"
      >
        <div
          className={`h-full transition-[width,background-color] duration-300 ease-out ${
            isUrgent ? 'bg-red-600' : 'bg-zinc-600'
          }`}
          style={{ width: `${Math.max(4, elapsedProgress)}%` }}
        />
      </div>
    </header>
  );
}
