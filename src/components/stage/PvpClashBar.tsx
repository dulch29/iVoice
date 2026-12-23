'use client';

import { useEffect, useRef, useState } from 'react';
import { EyeOff, ShieldAlert, Swords } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { PvpClashState, PvpStance } from '@/stories/types';

export const PVP_ACTION_MAX_LENGTH = 120;

const STANCE_OPTIONS: ReadonlyArray<{
  id: PvpStance;
  label: string;
  hint: string;
  icon: typeof Swords;
}> = [
  { id: 'rush', label: 'บุกทะลวง', hint: 'ชนะลอบอ้อม', icon: Swords },
  { id: 'stealth', label: 'ลอบอ้อม', hint: 'ชนะวางกับดัก', icon: EyeOff },
  { id: 'trap', label: 'วางกับดัก', hint: 'ชนะบุกทะลวง', icon: ShieldAlert },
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
  const remainingSec = Math.max(0, Math.ceil((clash.deadlineAt - now) / 1000));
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
    }, 250);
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
    return (
      <section
        aria-label="ปะทะ PvP"
        data-testid="pvp-clash-bar"
        className="flex flex-col gap-2.5 rounded-[2px] border border-accent bg-zinc-950 p-4"
      >
        <div className="flex items-center justify-between gap-2">
          <Badge variant="crimson">ปะทะ PvP</Badge>
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            ส่งแล้ว {Object.keys(clash.submissions).length}/
            {clash.participants.length}
          </span>
        </div>
        <p className="text-sm text-foreground">
          ส่งท่าแล้ว · รออีกฝ่าย...
        </p>
        <p className="text-xs text-muted-foreground">
          ท่าที่เลือก:{' '}
          <span className="font-medium text-foreground">
            {STANCE_LABELS[selfSubmission.stance]}
          </span>
          {selfSubmission.usedItem ? ` · ใช้ ${selfSubmission.usedItem}` : ''}
        </p>
      </section>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      aria-label="ปะทะ PvP"
      data-testid="pvp-clash-bar"
      className="flex flex-col gap-3 rounded-[2px] border border-accent bg-zinc-950 p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Badge variant="crimson">ปะทะ PvP</Badge>
          <span className="text-xs text-muted-foreground">
            เลือกท่าพร้อมกันก่อนหมดเวลา
          </span>
        </div>
        <span
          data-testid="pvp-countdown"
          className={`font-mono text-sm font-semibold tabular-nums ${
            isUrgent ? 'animate-pulse text-red-400' : 'text-foreground'
          }`}
        >
          {remainingSec} วิ
        </span>
      </div>

      <div
        role="radiogroup"
        aria-label="เลือกท่าปะทะ PvP"
        className="grid grid-cols-1 gap-2 sm:grid-cols-3"
      >
        {STANCE_OPTIONS.map((option) => {
          const Icon = option.icon;
          const active = stance === option.id;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={controlsDisabled}
              onClick={() => setStance(option.id)}
              className={`flex min-h-[48px] flex-col items-start gap-0.5 rounded-[2px] border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                active
                  ? 'border-accent bg-accent/15 text-foreground'
                  : 'border-border bg-card text-muted-foreground hover:border-zinc-500 hover:text-foreground'
              }`}
            >
              <span className="inline-flex items-center gap-1.5 text-sm font-medium">
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                {option.label}
              </span>
              <span className="text-[11px] opacity-80">{option.hint}</span>
            </button>
          );
        })}
      </div>

      {inventory.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs text-muted-foreground">
            ไอเทม (ไม่บังคับ):
          </span>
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
                className={`min-h-[44px] rounded-[2px] border px-3 py-1.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  selected
                    ? 'border-accent bg-accent/20 text-foreground'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground'
                }`}
              >
                {item}
              </button>
            );
          })}
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Input
            value={actionText}
            maxLength={PVP_ACTION_MAX_LENGTH}
            disabled={controlsDisabled}
            onChange={(e) =>
              setActionText(e.target.value.slice(0, PVP_ACTION_MAX_LENGTH))
            }
            placeholder="ระบุความตั้งใจสั้นๆ (ไม่บังคับผลลัพธ์)"
            aria-label="ความตั้งใจในท่าปะทะ PvP"
            className="min-h-[44px] flex-1 text-sm"
          />
          <Button
            type="submit"
            disabled={controlsDisabled}
            className="min-h-[44px] shrink-0 sm:min-w-[120px]"
          >
            {isExpired ? 'หมดเวลา' : isSubmitting ? 'กำลังส่ง...' : 'ยืนยันท่า'}
          </Button>
        </div>
        <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <span
            role={isExpired ? 'status' : undefined}
            className={isExpired ? 'text-amber-300' : undefined}
          >
            {isExpired
              ? 'หมดเวลา — ระบบกำลังใช้ท่าเริ่มต้น'
              : 'ระบบตัดสินผลตามกฎ 3 ทางและของที่มีจริง'}
          </span>
          <span
            data-testid="pvp-char-count"
            className="shrink-0 font-mono tabular-nums"
          >
            {actionText.length}/{PVP_ACTION_MAX_LENGTH}
          </span>
        </div>
      </div>
    </form>
  );
}
