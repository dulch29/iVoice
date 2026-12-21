'use client';

import { useEffect, useRef, useState } from 'react';
import { EndingsProgress } from '@/components/EndingsProgress';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { StoryRecap } from '@/lib/ai/recap-generator';
import { getApiHeaders } from '@/lib/security/client-auth';
import type {
  ActionTimelineEntry,
  RevealedPlayerRole,
  VoteVerdict,
} from '@/lib/multiplayer/types';

export interface CaseTapePlayer {
  name: string;
  isHost?: boolean;
}

export interface CaseTapeTrustItem {
  name: string;
  value: number;
}

const normalizeClue = (text: string) => text.replace(/\s+/g, ' ').trim();

// AI clues are free text, so a key clue counts as found when the texts match or one contains the other
export function countKeyCluesFound(
  cluesFound: string[],
  keyClues?: string[]
): number | undefined {
  // Co-op rooms blank out key clue text mid-game; without text there is nothing to match
  if (!keyClues || !keyClues.some((k) => normalizeClue(k))) return undefined;
  const found = cluesFound.map(normalizeClue).filter(Boolean);
  return keyClues.filter((key) => {
    const k = normalizeClue(key);
    return found.some(
      (c) => c === k || (c.length >= 12 && k.includes(c)) || (k.length >= 12 && c.includes(k))
    );
  }).length;
}

export function resolveEndingTier(
  endingId?: string,
  endingTitle?: string
): { label: string; variant: 'crimson' | 'default' | 'muted' } {
  const combined = `${endingId ?? ''} ${endingTitle ?? ''}`;
  if (
    /secret|เทปม้วนเดิม|ตีสองรอบที่สอง|ผู้ชมคนที่สอง/i.test(combined)
  ) {
    return { label: 'Secret Ending', variant: 'crimson' };
  }
  if (
    /true|release|last_listener|clean|ปลดปล่อย|หน้ากากที่หลุดออก|ผู้ฟังคนสุดท้าย/i.test(
      combined
    )
  ) {
    return { label: 'True Ending', variant: 'crimson' };
  }
  if (
    /dark|no_shadow|empty_seat|accomplice|ไม่มีเงา|ว่างเปล่า|กินรวบ|ที่นั่งข้างคนขับ|ผู้สมรู้ร่วมคิด|เพื่อนที่หวังดีที่สุด/i.test(
      combined
    )
  ) {
    return { label: 'Dark Twist', variant: 'crimson' };
  }
  if (/neutral|trapped_until_dawn|รอดถึงเช้า|ติดแหง็กจนสาง/i.test(combined)) {
    return { label: 'Neutral Ending', variant: 'default' };
  }
  if (/escape|survive|รอด|หนี/i.test(combined)) {
    return { label: 'Survival Ending', variant: 'default' };
  }
  return { label: 'Bad Ending', variant: 'muted' };
}

export interface CaseTapeSummaryProps {
  storyId?: string;
  endingIds?: string[];
  endingId?: string;
  storyTitle: string;
  clockTime: string;
  endingTitle?: string;
  endingSummary?: string;
  cluesCount: number;
  totalKeyClues?: number;
  /** How many of the blueprint's key clues were found; defaults to cluesCount. */
  keyCluesFound?: number;
  peakTension: number;
  castTrust?: CaseTapeTrustItem[];
  players?: CaseTapePlayer[];
  revealedRoles?: RevealedPlayerRole[] | null;
  voteVerdict?: VoteVerdict | null;
  actionTimeline?: ActionTimelineEntry[] | null;
  recapHistory?: Array<{ role: 'user' | 'director'; summary: string }>;
  recapLocationLabels?: string[];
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
  endingId,
  storyTitle,
  clockTime,
  endingTitle,
  endingSummary,
  cluesCount,
  totalKeyClues,
  keyCluesFound,
  peakTension,
  castTrust,
  players,
  revealedRoles,
  voteVerdict,
  actionTimeline,
  recapHistory,
  recapLocationLabels,
  shareCopied,
  onCopyShare,
  onOpenNotes,
  primaryActionLabel,
  primaryActionDisabled = false,
  onPrimaryAction,
  secondaryActionLabel,
  onSecondaryAction,
}: CaseTapeSummaryProps) {
  const tier = resolveEndingTier(endingId, endingTitle);
  const hasKeyClues = typeof totalKeyClues === 'number' && totalKeyClues > 0;
  const keyFound = keyCluesFound ?? cluesCount;
  // Never show an impossible ratio like "7 / 4"
  const showRatio = hasKeyClues && keyFound <= (totalKeyClues ?? 0);
  const saboteurNames = new Set(
    (revealedRoles ?? [])
      .filter((r) => r.roleId === 'saboteur')
      .map((r) => r.name)
  );

  const [recap, setRecap] = useState<StoryRecap | null>(null);
  const [recapExpanded, setRecapExpanded] = useState(false);
  const [recapLoading, setRecapLoading] = useState(false);
  const [recapError, setRecapError] = useState<string | null>(null);
  const [recapCopied, setRecapCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  async function handleGenerateRecap() {
    if (recap) {
      setRecapExpanded((prev) => !prev);
      return;
    }
    setRecapLoading(true);
    setRecapError(null);
    try {
      const res = await fetch('/api/story/recap', {
        method: 'POST',
        headers: getApiHeaders(),
        body: JSON.stringify({
          storyId,
          storyTitle,
          clockTime,
          endingId,
          endingTitle,
          endingSummary,
          cluesCount,
          peakTension,
          players,
          revealedRoles: revealedRoles?.map((r) => ({
            name: r.name,
            roleId: r.roleId,
            roleTitle: r.roleTitle,
          })),
          voteVerdict: voteVerdict
            ? {
                caughtSaboteur: voteVerdict.caughtSaboteur,
                summary: voteVerdict.summary,
              }
            : null,
          actionTimeline: actionTimeline ?? undefined,
          history: recapHistory,
          locationLabels: recapLocationLabels,
        }),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errBody?.error || `HTTP ${res.status}`);
      }
      const data = (await res.json()) as StoryRecap;
      setRecap(data);
      setRecapExpanded(true);
    } catch (err) {
      setRecapError(
        err instanceof Error && err.message
          ? `ไม่สามารถสร้างบทสรุปได้ (${err.message})`
          : 'ไม่สามารถสร้างบทสรุปได้ในขณะนี้'
      );
    } finally {
      setRecapLoading(false);
    }
  }

  async function handleCopyRecap() {
    if (!recap) return;
    try {
      await navigator.clipboard.writeText(recap.shareText);
      setRecapCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setRecapCopied(false), 2000);
    } catch {
      setRecapError('คัดลอกข้อความไม่สำเร็จ ลองเลือกข้อความด้วยตนเอง');
    }
  }

  return (
    <section
      className="ivoice-panel-enter w-full space-y-4 rounded-[2px] border border-border bg-[#0E0E10] p-4 text-left sm:p-6"
      aria-label="สรุปเหตุการณ์"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={tier.variant}>{tier.label}</Badge>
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
        <h2 className="font-serif text-2xl font-semibold tracking-wide text-foreground sm:text-3xl">
          {endingTitle || 'สิ้นสุดเหตุการณ์'}
        </h2>
        {endingSummary && (
          <p className="text-sm leading-relaxed text-zinc-400">
            {endingSummary}
          </p>
        )}
      </div>

      <dl className="grid grid-cols-1 gap-3 border-y border-border/70 py-3 sm:grid-cols-3">
        <div className="flex min-w-0 flex-col justify-between">
          <dt className="text-xs leading-snug text-muted-foreground">เวลาจบ</dt>
          <dd className="mt-2 font-mono text-sm font-medium text-foreground tabular-nums">
            {clockTime} น.
          </dd>
        </div>
        <div className="flex min-w-0 flex-col justify-between">
          <dt className="text-xs leading-snug text-muted-foreground">
            {showRatio ? 'เบาะแสหลักที่พบ' : 'เบาะแสที่พบ'}
          </dt>
          <dd className="mt-2 font-mono text-sm font-medium text-foreground tabular-nums">
            {showRatio ? `${keyFound} / ${totalKeyClues} ชิ้น` : `${cluesCount} ชิ้น`}
            {showRatio && cluesCount > keyFound && (
              <span className="mt-0.5 block font-sans text-xs font-normal text-muted-foreground">
                รวมที่พบทั้งหมด {cluesCount} ชิ้น
              </span>
            )}
          </dd>
        </div>
        <div className="flex min-w-0 flex-col justify-between">
          <dt className="text-xs leading-snug text-muted-foreground">ความตึงเครียด</dt>
          <dd className="mt-2 font-mono text-sm font-medium text-foreground tabular-nums">
            {Math.round(peakTension)}%
          </dd>
        </div>
      </dl>

      {castTrust && castTrust.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-muted-foreground">ความไว้ใจท้ายเรื่อง</span>
          <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
            {castTrust.map((c) => (
              <span key={c.name} className="text-zinc-200">
                {c.name}{' '}
                <span className="text-muted-foreground">
                  {Math.round(c.value)}%
                </span>
              </span>
            ))}
          </div>
        </div>
      )}

      {endingIds && endingIds.length > 1 && (
        <p className="border-l-2 border-zinc-700 pl-3 text-xs leading-relaxed text-muted-foreground">
          ยังมีฉากจบอื่นซ่อนอยู่ — ลองเก็บเบาะแสให้ครบหรือเลือกเส้นทางตรงข้ามในรอบถัดไป
        </p>
      )}

      {voteVerdict && (
        <div
          className={`space-y-1.5 rounded-[2px] border p-3 text-xs ${
            voteVerdict.caughtSaboteur
              ? 'border-zinc-600 bg-[#060607]/85'
              : 'border-red-900/70 bg-red-950/20'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-zinc-200">
              ผลโหวตจับหนอน (Group Verdict)
            </span>
            <Badge variant={voteVerdict.caughtSaboteur ? 'default' : 'crimson'}>
              {voteVerdict.caughtSaboteur ? 'จับหนอนสำเร็จ' : 'หนอนลอยนวล'}
            </Badge>
          </div>
          <p className="leading-relaxed text-zinc-300">{voteVerdict.summary}</p>
        </div>
      )}

      {revealedRoles && revealedRoles.length > 0 && (
        <div className="space-y-2 rounded-[2px] border border-border bg-[#060607]/85 p-3">
          <p className="text-xs font-medium text-zinc-200">
            เฉลยบทบาทลับ (Role Reveal)
          </p>
          <ul className="flex flex-col gap-1.5 text-xs">
            {revealedRoles.map((r) => (
              <li
                key={r.publicId}
                className="flex flex-wrap items-center justify-between gap-2"
              >
                <span className="font-medium text-foreground">{r.name}</span>
                <Badge variant={r.roleId === 'saboteur' ? 'crimson' : 'muted'}>
                  {r.roleTitle}
                </Badge>
              </li>
            ))}
          </ul>
        </div>
      )}

      {actionTimeline && actionTimeline.length > 0 && (
        <details className="rounded-[2px] border border-border bg-[#060607]/85 p-3 text-xs">
          <summary className="cursor-pointer select-none rounded-[2px] font-medium text-zinc-200 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            ไทม์ไลน์การกระทำลับหลังเพื่อน ({actionTimeline.length} เทิร์น)
          </summary>
          <ol className="mt-2.5 max-h-56 space-y-2.5 overflow-y-auto pr-1">
            {actionTimeline.map((entry) => (
              <li
                key={entry.turnVersion}
                className="space-y-1 border-l border-zinc-800 pl-2.5"
              >
                <p className="font-mono text-muted-foreground tabular-nums">
                  {entry.clockTime} น.
                </p>
                <ul className="space-y-1">
                  {entry.actions.map((item, idx) => {
                    const isSaboteur = saboteurNames.has(item.playerName);
                    return (
                      <li
                        key={`${entry.turnVersion}-${item.playerName}-${idx}`}
                        className="leading-relaxed text-zinc-300"
                      >
                        <span
                          className={
                            isSaboteur
                              ? 'font-medium text-red-300'
                              : 'font-medium text-zinc-100'
                          }
                        >
                          {item.playerName}:
                        </span>{' '}
                        {item.text}
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ol>
        </details>
      )}

      {players && players.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">ผู้ร่วมเหตุการณ์</p>
          <div className="flex flex-wrap gap-2">
            {players.map((player, idx) => (
              <Badge
                key={`${player.name}-${idx}`}
                variant={player.isHost ? 'spotlight' : 'muted'}
              >
                {player.name}
                {player.isHost ? ' · Host' : ''}
              </Badge>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-3 border-t border-border/70 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <p className="text-xs font-medium text-foreground">
              บทสรุปสไตล์หนังสำหรับแชร์ต่อ
            </p>
            <p className="text-xs text-muted-foreground">
              เรียบเรียงไฮไลต์รอบนี้พร้อมข้อความสำหรับวางใน Discord หรือ LINE
            </p>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-[44px] border border-border"
            disabled={recapLoading}
            aria-expanded={recapExpanded}
            onClick={handleGenerateRecap}
          >
            {recapLoading
              ? 'กำลังเรียบเรียงบทหนัง...'
              : recap
                ? recapExpanded
                  ? 'ซ่อนบทหนังรอบนี้'
                  : 'แสดงบทหนังรอบนี้'
                : 'สร้างบทหนัง / สรุปเรื่องรอบนี้'}
          </Button>
        </div>

        {recapError && (
          <div
            role="alert"
            className="rounded-[2px] border border-red-900/60 bg-red-950/40 px-3 py-2 text-xs text-red-300"
          >
            {recapError}
          </div>
        )}

        {recap && recapExpanded && (
          <article
            aria-label="บทหนังสรุปเรื่องรอบนี้"
            className="space-y-3 rounded-[2px] border border-border bg-[#060607]/85 p-4 transition-colors duration-150 ease-out"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="spotlight">บทหนังรอบนี้</Badge>
                <Badge variant="default">{recap.mvpTag}</Badge>
              </div>
              {recap.mode === 'demo' && (
                <span className="font-mono text-xs text-muted-foreground">
                  สรุปอัตโนมัติ
                </span>
              )}
            </div>

            <div className="space-y-1">
              <h3 className="text-base font-semibold tracking-tight text-foreground">
                {recap.headline}
              </h3>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {recap.logline}
              </p>
            </div>

            <p className="text-sm leading-relaxed text-zinc-300">
              {recap.narrativeRecap}
            </p>

            {recap.highlights.length > 0 && (
              <div className="space-y-1.5 border-t border-zinc-800 pt-3">
                <p className="text-xs font-medium text-muted-foreground">
                  ฉากพีคประจำรอบ
                </p>
                <ul className="space-y-1.5 text-xs text-zinc-300">
                  {recap.highlights.map((item, idx) => (
                    <li
                      key={`${item.moment.slice(0, 24)}-${idx}`}
                      className="border-l border-zinc-700 pl-2.5 leading-relaxed"
                    >
                      {item.actor && (
                        <span className="font-medium text-foreground">
                          {item.actor}:{' '}
                        </span>
                      )}
                      {item.moment}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-zinc-800 pt-3">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="min-h-[44px] border border-border"
                onClick={handleCopyRecap}
              >
                {recapCopied ? 'คัดลอกสำหรับ Discord / LINE แล้ว' : 'คัดลอกสำหรับ Discord / LINE'}
              </Button>
            </div>
          </article>
        )}
      </div>

      <div className="flex flex-col gap-3 border-t border-zinc-800 pt-4">
        <div className="flex flex-wrap items-center justify-end gap-2">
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
        <p className="text-right font-mono text-xs tracking-wider text-muted-foreground">
          iVoice · Hamster Hub
        </p>
      </div>
    </section>
  );
}
