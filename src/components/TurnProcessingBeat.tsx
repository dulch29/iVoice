'use client';

import { useEffect, useState } from 'react';

export interface TurnProcessingAction {
  playerName: string;
  text: string;
}

export interface TurnProcessingBeatProps {
  actions?: TurnProcessingAction[];
}

const ATMOSPHERIC_LINES = [
  'ความเงียบเริ่มกดทับเข้ามา...',
  'บางอย่างกำลังตอบสนองต่อสิ่งที่คุณเพิ่งทำ...',
  'รอฟังสิ่งที่กำลังจะเกิดขึ้น...',
] as const;

function formatElapsed(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function TurnProcessingBeat({ actions }: TurnProcessingBeatProps) {
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [lineIndex, setLineIndex] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const rotator = window.setInterval(() => {
      setLineIndex((prev) => (prev + 1) % ATMOSPHERIC_LINES.length);
    }, 2400);
    return () => window.clearInterval(rotator);
  }, []);

  return (
    <div className="w-full space-y-3 py-2" role="status" aria-live="polite">
      <div className="relative h-0.5 w-full overflow-hidden bg-zinc-900">
        <div className="ivoice-signal-sweep h-full w-1/3 bg-red-700" />
      </div>

      <div className="flex items-center justify-between font-mono text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-2 text-zinc-300">
          <span
            className="h-2 w-2 rounded-full bg-red-600 animate-pulse motion-reduce:animate-none"
            aria-hidden="true"
          />
          กำลังดำเนินเหตุการณ์
        </span>
        <span className="tabular-nums text-zinc-400">
          {formatElapsed(elapsedSeconds)}
        </span>
      </div>

      <p className="text-sm text-muted-foreground transition-opacity duration-150 ease-out">
        {ATMOSPHERIC_LINES[lineIndex]}
      </p>

      {actions && actions.length > 0 && (
        <div className="border-t border-border pt-3">
          <ul className="space-y-1 text-xs text-muted-foreground">
            {actions.map((action, idx) => (
              <li
                key={`${action.playerName}-${idx}`}
                className="flex items-baseline gap-2"
              >
                <span className="shrink-0 font-medium text-zinc-300">
                  {action.playerName}:
                </span>
                <span className="text-zinc-400">{action.text}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
