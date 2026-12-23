'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import type { PvpClashState, PvpStance } from '@/stories/types';

export const PVP_ACTION_MAX_LENGTH = 120;
const PVP_DURATION_SEC = 15;

const STANCE_OPTIONS: ReadonlyArray<{
  id: PvpStance;
  label: string;
  hint: string;
}> = [
  { id: 'rush', label: 'บุกทะลวง', hint: 'ชนะลอบอ้อม' },
  { id: 'stealth', label: 'ลอบอ้อม', hint: 'ชนะวางกับดัก' },
  { id: 'trap', label: 'วางกับดัก', hint: 'ชนะบุกทะลวง' },
];

const STANCE_LABELS: Record<PvpStance, string> = {
  rush: 'บุกทะลวง',
  stealth: 'ลอบอ้อม',
  trap: 'วางกับดัก',
};

export interface PvpClashBarProps {
  clash: PvpClashState;
  selfCastId: string;
  inventory: string[];
  isSubmitting?: boolean;
  onSubmitClash: (payload: {
    clashId: string;
    stance: PvpStance;
    actionText: string;
    usedItem?: string;
  }) => void | Promise<void>;
  onTickUrgent?: (urgent: boolean) => void;
}

export function PvpClashBar({
  clash,
  selfCastId,
  inventory,
  isSubmitting = false,
  onSubmitClash,
  onTickUrgent,
}: PvpClashBarProps) {
  const [stance, setStance] = useState<PvpStance>('rush');
  const [actionText, setActionText] = useState('');
  const [usedItem, setUsedItem] = useState<string | undefined>(undefined);
  const [now, setNow] = useState(() => Date.now());
  const onTickUrgentRef = useRef(onTickUrgent);
  const lastTickSecRef = useRef<number | null>(null);

  useEffect(() => {
    onTickUrgentRef.current = onTickUrgent;
  }, [onTickUrgent]);

  const selfSubmission = clash.submissions[selfCastId];
  const remainingMs = Math.max(0, clash.deadlineAt - now);
  const remainingSec = Math.ceil(remainingMs / 1000);
  const progressPct = Math.max(
    0,
    Math.min(100, (remainingMs / (PVP_DURATION_SEC * 1000)) * 100)
  );
  const isUrgent = remainingSec > 0 && remainingSec <= 3;
  const isExpired = !selfSubmission && remainingSec === 0;
  const controlsDisabled = isSubmitting || isExpired;

  useEffect(() => {
    if (selfSubmission) return;
    lastTickSecRef.current = null;
    const id = window.setInterval(() => {
      const ts = Date.now();
      setNow(ts);
      const sec = Math.max(0, Math.ceil((clash.deadlineAt - ts) / 1000));
      if (sec > 0 && sec !== lastTickSecRef.current) {
        lastTickSecRef.current = sec;
        onTickUrgentRef.current?.(sec <= 3);
      }
      if (sec <= 0) {
        window.clearInterval(id);
      }
    }, 100);
    return () => window.clearInterval(id);
  }, [clash.clashId, clash.deadlineAt, selfSubmission]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (selfSubmission || isSubmitting || isExpired) return;
    const trimmed = actionText.trim().slice(0, PVP_ACTION_MAX_LENGTH);
    void onSubmitClash({
      clashId: clash.clashId,
      stance,
      actionText: trimmed || STANCE_LABELS[stance],
      usedItem,
    });
  };

  if (selfSubmission) {
    const selectedLabel = STANCE_LABELS[selfSubmission.stance];
    const note = selfSubmission.actionText.trim();
    const hasCustomNote = note.length > 0 && note !== selectedLabel;
    const opponents = clash.participants.filter((pid) => pid !== selfCastId);
    const orderedParticipants = clash.participants.includes(selfCastId)
      ? [selfCastId, ...opponents]
      : clash.participants;

    return (
      <section
        aria-label="ปะทะ PvP"
        data-testid="pvp-clash-bar"
        className="flex flex-col gap-4"
      >
        <div className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between gap-4">
            <h3 className="font-serif text-xl font-semibold text-foreground">
              ปะทะ PvP
            </h3>
            <span className="font-mono text-sm text-muted-foreground tabular-nums">
              ส่งแล้ว {Object.keys(clash.submissions).length}/
              {clash.participants.length}
            </span>
          </div>
          <div aria-hidden="true" className="h-[2px] w-full bg-accent/80" />
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {STANCE_OPTIONS.map((option) => {
            const chosen = option.id === selfSubmission.stance;
            return (
              <div
                key={option.id}
                className={
                  chosen
                    ? 'flex min-h-[68px] items-center justify-between gap-2 border border-accent/45 border-l-2 border-l-accent bg-accent/12 px-4 py-3.5 text-foreground'
                    : 'flex min-h-[68px] items-center border border-border/30 border-l-2 border-l-border/40 bg-zinc-950/35 px-4 py-3.5 text-zinc-600'
                }
              >
                <span
                  className={
                    chosen
                      ? 'flex items-center gap-1.5 text-base font-semibold'
                      : 'text-base font-medium'
                  }
                >
                  {chosen && (
                    <span aria-hidden="true" className="text-xs text-accent">
                      ▸
                    </span>
                  )}
                  {option.label}
                </span>
                {chosen && (
                  <span aria-hidden="true" className="text-xs text-accent">
                    ✓
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {(selfSubmission.usedItem || hasCustomNote) && (
          <div className="flex flex-wrap items-center gap-3 border border-border/50 bg-zinc-950/60 px-4 py-3 text-sm">
            {selfSubmission.usedItem && (
              <span className="inline-flex items-center rounded-[2px] border border-accent/60 bg-accent/15 px-2.5 py-0.5 text-xs font-medium text-accent">
                ใช้ {selfSubmission.usedItem}
              </span>
            )}
            {hasCustomNote && <p className="text-zinc-200">“{note}”</p>}
          </div>
        )}

        <div className="flex flex-col gap-3 border border-border/50 bg-zinc-950/60 p-4">
          <p role="status" className="text-sm font-medium text-foreground">
            ส่งท่าแล้ว · รออีกฝ่าย...
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {orderedParticipants.map((pid) => {
              const isSelf = pid === selfCastId;
              const isReady = Boolean(clash.submissions[pid]);
              const label = isSelf
                ? 'คุณ'
                : opponents.length > 1
                  ? `อีกฝ่าย ${opponents.indexOf(pid) + 1}`
                  : 'อีกฝ่าย';

              return (
                <div
                  key={pid}
                  className={
                    isReady
                      ? 'flex items-center justify-between border border-accent/35 border-l-2 border-l-accent bg-accent/10 px-3.5 py-2.5 text-xs text-foreground'
                      : 'flex items-center justify-between border border-border/40 border-l-2 border-l-border bg-zinc-950/50 px-3.5 py-2.5 text-xs text-muted-foreground'
                  }
                >
                  <span>{label}</span>
                  <span className={isReady ? 'text-accent' : 'text-zinc-500'}>
                    {isReady ? 'พร้อมแล้ว' : 'กำลังเลือก...'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </section>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      aria-label="ปะทะ PvP"
      data-testid="pvp-clash-bar"
      className="flex flex-col gap-4"
    >
      {/* Clear Editorial Header */}
      <div className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between gap-4">
          <h3 className="font-serif text-xl font-semibold text-foreground">
            ปะทะ PvP
          </h3>
          <span
            data-testid="pvp-countdown"
            className={`font-mono text-2xl font-semibold leading-none tabular-nums ${
              isUrgent || isExpired ? 'text-red-400' : 'text-foreground'
            }`}
          >
            {remainingSec} วิ
          </span>
        </div>

        {/* Subtle 2px Progress Line */}
        <div
          aria-hidden="true"
          className="h-[2px] w-full overflow-hidden bg-border/40"
        >
          <div
            className={`h-full transition-[width] duration-100 ease-linear ${
              isUrgent || isExpired ? 'bg-red-500' : 'bg-accent'
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* iVoice Signature Menu-Rail 3-Way Stance Picker */}
      <div
        role="radiogroup"
        aria-label="เลือกท่าปะทะ PvP"
        onKeyDown={(e) => {
          if (controlsDisabled) return;
          if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
          e.preventDefault();
          const idx = STANCE_OPTIONS.findIndex((o) => o.id === stance);
          const delta = e.key === 'ArrowRight' ? 1 : -1;
          const nextIdx =
            (idx + delta + STANCE_OPTIONS.length) % STANCE_OPTIONS.length;
          setStance(STANCE_OPTIONS[nextIdx].id);
        }}
        className="grid grid-cols-1 gap-2 sm:grid-cols-3"
      >
        {STANCE_OPTIONS.map((option) => {
          const active = stance === option.id;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={controlsDisabled}
              onClick={() => setStance(option.id)}
              className={`flex min-h-[68px] flex-col items-start justify-center gap-0.5 border border-l-2 px-4 py-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-45 ${
                active
                  ? 'border-accent/40 border-l-accent bg-accent/12 text-foreground'
                  : 'border-border/50 border-l-border bg-zinc-950/65 text-muted-foreground hover:border-zinc-500 hover:bg-zinc-900/75 hover:text-foreground'
              }`}
            >
              <span className="flex items-center gap-1.5 text-base font-semibold">
                {active && (
                  <span aria-hidden="true" className="text-xs text-accent">
                    ▸
                  </span>
                )}
                {option.label}
              </span>
              <span
                className={`text-xs ${
                  active ? 'text-zinc-300' : 'text-zinc-500'
                }`}
              >
                {option.hint}
              </span>
            </button>
          );
        })}
      </div>

      {/* Equipment Selector (flush left) */}
      {inventory.length > 0 && (
        <div className="flex flex-col gap-2 pt-1">
          <span className="text-xs text-muted-foreground">อุปกรณ์</span>
          <div className="flex flex-wrap items-center gap-2">
            {inventory.map((item) => {
              const selected = usedItem === item;
              return (
                <button
                  key={item}
                  type="button"
                  aria-pressed={selected}
                  disabled={controlsDisabled}
                  onClick={() =>
                    setUsedItem((prev) => (prev === item ? undefined : item))
                  }
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[2px] border px-3 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-45 ${
                    selected
                      ? 'border-accent/70 bg-accent/15 font-medium text-accent'
                      : 'border-border/60 bg-zinc-950/60 text-zinc-300 hover:border-zinc-400 hover:text-foreground'
                  }`}
                >
                  {selected && <span aria-hidden="true">✓</span>}
                  {item}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Optional Note Input + Submit CTA (flush left/right) */}
      <div className="flex flex-col gap-1.5 pt-1">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            type="text"
            value={actionText}
            maxLength={PVP_ACTION_MAX_LENGTH}
            disabled={controlsDisabled}
            onChange={(e) =>
              setActionText(e.target.value.slice(0, PVP_ACTION_MAX_LENGTH))
            }
            placeholder="พิมพ์แผนเสริม..."
            aria-label="ความตั้งใจในท่าปะทะ PvP"
            className="min-h-[44px] flex-1 rounded-[2px] border border-border/60 bg-zinc-950/60 px-3 text-sm text-foreground placeholder:text-zinc-500 transition-colors focus:border-accent focus:outline-none disabled:cursor-not-allowed disabled:opacity-45"
          />
          <Button
            type="submit"
            variant="default"
            disabled={controlsDisabled}
            className="min-h-[44px] min-w-[132px] shrink-0"
          >
            {isExpired ? 'หมดเวลา' : isSubmitting ? 'กำลังส่ง...' : 'ยืนยันท่า'}
          </Button>
        </div>
        {actionText.length > 0 && (
          <span
            data-testid="pvp-char-count"
            className="self-end font-mono text-[11px] text-muted-foreground tabular-nums"
          >
            {actionText.length}/{PVP_ACTION_MAX_LENGTH}
          </span>
        )}
      </div>

      {isExpired && (
        <p role="status" className="text-xs text-red-400">
          หมดเวลา — ระบบกำลังใช้ท่าเริ่มต้น
        </p>
      )}
    </form>
  );
}
