'use client';

import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { EndingsProgress } from '@/components/EndingsProgress';
import { Button } from '@/components/ui/button';
import type { StoryBlueprint, WorldState } from '@/stories/types';

export interface StageTranscriptEntry {
  id: string;
  speakerLabel: string;
  text: string;
  isPlayer?: boolean;
}

export interface StageNotesDrawerProps {
  open: boolean;
  onClose: () => void;
  blueprint: StoryBlueprint;
  worldState: WorldState;
  cluesFound: string[];
  transcript: StageTranscriptEntry[];
}

export function StageNotesDrawer({
  open,
  onClose,
  blueprint,
  worldState,
  cluesFound,
  transcript,
}: StageNotesDrawerProps) {
  const transcriptBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const box = transcriptBoxRef.current;
    if (box) {
      box.scrollTop = box.scrollHeight;
    }
  }, [open, transcript.length]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-40"
      role="dialog"
      aria-modal="true"
      aria-label="บันทึก เบาะแส และสถานการณ์"
    >
      {/* Backdrop */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 bg-black/70"
      />

      {/* Overlay Sheet Panel */}
      <div className="fixed inset-x-4 top-14 z-50 mx-auto max-h-[calc(100dvh-5rem)] max-w-2xl overflow-y-auto rounded-md border border-border bg-card p-4 text-xs shadow-md">
        <div className="mb-3 flex items-center justify-between gap-2 border-b border-border pb-2">
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2 className="truncate text-sm font-medium tracking-tight text-zinc-100">
              บันทึกเหตุการณ์ · {blueprint.title}
            </h2>
            <div className="text-muted-foreground">
              <EndingsProgress
                storyId={blueprint.id}
                endingIds={blueprint.endings.map((ending) => ending.id)}
              />
            </div>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="ปิดหน้าต่างบันทึก"
            className="min-h-[44px] min-w-[44px] shrink-0"
          >
            <X className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          </Button>
        </div>

        <div className="flex flex-col gap-4">
          {blueprint.goal && (
            <div className="border-l-2 border-red-800 pl-3">
              <div className="mb-1 font-medium text-zinc-200">เป้าหมายหลัก</div>
              <div className="text-muted-foreground">{blueprint.goal}</div>
            </div>
          )}

          {worldState.inventory.length > 0 && (
            <div>
              <div className="mb-1 font-medium text-zinc-200">ของติดตัว</div>
              <div className="text-muted-foreground">
                {worldState.inventory.join(' · ')}
              </div>
            </div>
          )}

          {worldState.activeThreads.length > 0 && (
            <div>
              <div className="mb-1.5 font-medium text-zinc-200">
                สถานการณ์ปัจจุบัน
              </div>
              <ul className="flex flex-col gap-1 text-muted-foreground">
                {worldState.activeThreads.map((thread, idx) => (
                  <li key={idx}>• {thread}</li>
                ))}
              </ul>
            </div>
          )}

          {cluesFound.length > 0 && (
            <div>
              <div className="mb-1.5 font-medium text-zinc-200">
                เบาะแสที่พบ ({cluesFound.length})
              </div>
              <ul className="flex flex-col gap-1 text-muted-foreground">
                {cluesFound.map((clue, idx) => (
                  <li key={idx}>• {clue}</li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <div className="mb-1.5 font-medium text-zinc-200">บันทึกเสียง</div>
            <div
              ref={transcriptBoxRef}
              className="max-h-48 overflow-y-auto rounded border border-border bg-background/60 p-3"
            >
              {transcript.length === 0 ? (
                <p className="text-muted-foreground">ยังไม่มีบันทึกเสียง</p>
              ) : (
                <div className="flex flex-col gap-2">
                  {transcript.map((item) => (
                    <div key={item.id} className="leading-relaxed">
                      <span
                        className={
                          item.isPlayer
                            ? 'font-medium text-red-400'
                            : 'font-medium text-zinc-200'
                        }
                      >
                        {item.speakerLabel}:{' '}
                      </span>
                      <span className="text-muted-foreground">{item.text}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
