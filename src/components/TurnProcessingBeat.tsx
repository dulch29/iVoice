'use client';

import { useEffect, useMemo, useState } from 'react';

export const DEAD_AIR_WARNING_DELAY_MS = 10_000;
export const IDLE_NUDGE_DELAY_MS = 14_000;

export function buildIdleNudgeLine(
  companionName?: string,
  locationLabel?: string,
  seed = 0
): string {
  const companion = companionName?.trim();
  const location = locationLabel?.trim();

  if (companion) {
    const lines = [
      `${companion}สะกิดเบาๆ — เงียบแบบนี้ใจคอไม่ดีเลย ลองเช็กของหรือเดินต่อดีไหม?`,
      location
        ? `${companion}กระซิบ — แถว${location}เงียบผิดปกติ ลองพูดหรือเลือกสักทางกันเถอะ`
        : `${companion}กระซิบ — เงียบผิดปกติเลย ลองพูดหรือเลือกสักทางกันเถอะ`,
      `${companion}ชะโงกหน้ามาดู — ยังคิดอยู่เหรอ? จะลองสำรวจรอบตัวหรือถามใครสักคนก็ได้นะ`,
    ];
    return lines[Math.abs(seed) % lines.length];
  }

  const envLines = [
    location
      ? `ความเงียบใน${location}เริ่มทอดยาว — ลองพูดโต้ตอบ พิมพ์คำสั่ง หรือเลือกตัวเลือกด้านล่าง`
      : 'ความเงียบเริ่มทอดยาว — ลองพูดโต้ตอบ พิมพ์คำสั่ง หรือเลือกตัวเลือกด้านล่าง',
    'เวลาเดินต่อไปเรื่อยๆ — ลองเช็กของที่มี หรือขยับสำรวจรอบตัวก่อนจะสายเกินไป',
  ];
  return envLines[Math.abs(seed) % envLines.length];
}

export interface TurnProcessingAction {
  playerName: string;
  text: string;
}

export interface TurnProcessingBeatProps {
  actions?: TurnProcessingAction[];
  companionName?: string;
  locationLabel?: string;
  reactionLine?: string | null;
}

function formatElapsed(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function buildMicroLines(
  companionName?: string,
  locationLabel?: string
): string[] {
  const companion = companionName?.trim();
  const location = locationLabel?.trim();

  if (companion) {
    return [
      location
        ? `${companion}กำลังสอดส่องรอบๆ ${location}...`
        : `${companion}กำลังชะโงกหน้าดูสถานการณ์ข้างหน้า...`,
      `${companion}เงี่ยหูฟังความเคลื่อนไหวรอบตัวอยู่...`,
      location
        ? `กำลังจับสัญญาณเสียงตอบกลับจาก${location}...`
        : 'กำลังจับสัญญาณเสียงตอบกลับจากด้านหน้า...',
    ];
  }

  return [
    location
      ? `ความเงียบรอบ${location}เริ่มกดทับเข้ามา...`
      : 'ความเงียบเริ่มกดทับเข้ามา...',
    'บางอย่างกำลังตอบสนองต่อสิ่งที่คุณเพิ่งทำ...',
    'กำลังจับสัญญาณเสียงจากปลายสาย...',
  ];
}

export function TurnProcessingBeat({
  actions,
  companionName,
  locationLabel,
  reactionLine,
}: TurnProcessingBeatProps) {
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [lineIndex, setLineIndex] = useState(0);

  const trimmedCompanion = companionName?.trim() || undefined;
  const trimmedLocation = locationLabel?.trim() || undefined;

  const microLines = useMemo(
    () => buildMicroLines(trimmedCompanion, trimmedLocation),
    [trimmedCompanion, trimmedLocation]
  );

  useEffect(() => {
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const rotator = window.setInterval(() => {
      setLineIndex((prev) => (prev + 1) % microLines.length);
    }, 2400);
    return () => window.clearInterval(rotator);
  }, [microLines.length]);

  const stageIndex = elapsedSeconds < 2 ? 0 : elapsedSeconds < 5 ? 1 : 2;
  const stageLabels = [
    'รับคำสั่งแล้ว',
    trimmedCompanion
      ? `${trimmedCompanion}กำลังดูสถานการณ์...`
      : 'กำลังประมวลผลเหตุการณ์...',
    'กำลังสร้างเสียงตอบกลับ...',
  ] as const;

  const activeStageLabel = stageLabels[stageIndex];
  const activeMicroLine =
    reactionLine && elapsedSeconds < 2
      ? reactionLine
      : microLines[lineIndex % microLines.length];

  return (
    <div
      className="w-full space-y-3 rounded-md border border-border bg-card p-3 text-left sm:p-4"
      role="status"
      aria-live="polite"
    >
      <div className="relative h-0.5 w-full overflow-hidden bg-zinc-900">
        <div className="ivoice-signal-sweep h-full w-1/3 bg-red-700" />
      </div>

      <div className="flex items-center justify-between gap-2 font-mono text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-2 text-zinc-200">
          <span
            className="h-2 w-2 shrink-0 rounded-full bg-red-600 animate-pulse motion-reduce:animate-none"
            aria-hidden="true"
          />
          <span>{activeStageLabel}</span>
        </span>
        <div className="flex shrink-0 items-center gap-2">
          <span className="inline-flex items-center gap-1" aria-hidden="true">
            {[0, 1, 2].map((step) => (
              <span
                key={step}
                className={`h-1 w-3 transition-colors duration-150 ease-out ${
                  step <= stageIndex ? 'bg-red-700' : 'bg-zinc-800'
                }`}
              />
            ))}
          </span>
          <span className="tabular-nums text-zinc-400">
            {formatElapsed(elapsedSeconds)}
          </span>
        </div>
      </div>

      {actions && actions.length > 0 && (
        <div className="border-l-2 border-red-700 bg-background px-3 py-2">
          <ul className="space-y-1 text-xs">
            {actions.map((action, idx) => (
              <li
                key={`${action.playerName}-${idx}`}
                className="flex items-baseline gap-2"
              >
                <span className="shrink-0 font-medium text-zinc-200">
                  {action.playerName}:
                </span>
                <span className="min-w-0 break-words text-zinc-300">
                  {action.text}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="text-sm text-muted-foreground transition-opacity duration-150 ease-out">
        {activeMicroLine}
      </p>
    </div>
  );
}
