'use client';

import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { EndingsProgress } from '@/components/EndingsProgress';
import { Button } from '@/components/ui/button';
import { trapTabKey } from '@/lib/a11y/focus-trap';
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
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      trapTabKey(e, drawerRef.current);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
      if (previousFocus && document.contains(previousFocus)) {
        previousFocus.focus();
      }
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const box = transcriptBoxRef.current;
    if (box) {
      box.scrollTop = box.scrollHeight;
    }
  }, [open, transcript.length]);

  if (!open) return null;

  const normalizedGoal = (blueprint.goal ?? '').trim().replace(/\s+/g, ' ');
  const distinctThreads = worldState.activeThreads.filter((thread) => {
    const clean = thread.trim().replace(/\s+/g, ' ');
    if (!clean) return false;
    if (!normalizedGoal) return true;
    return (
      clean !== normalizedGoal &&
      !normalizedGoal.includes(clean) &&
      !clean.includes(normalizedGoal)
    );
  });

  const castStatuses = [
    {
      id: 'mint',
      name: blueprint.cast.mint.name,
      status: worldState.mintStatus?.trim(),
    },
    {
      id: 'knight',
      name: blueprint.cast.knight.name,
      status: worldState.knightStatus?.trim(),
    },
  ].filter((c) => Boolean(c.status));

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
        className="ivoice-backdrop-enter fixed inset-0 bg-black/75"
      />

      {/* Right Slide-Over Drawer on Desktop, Full-Height Sheet on Mobile */}
      <div
        ref={drawerRef}
        tabIndex={-1}
        className="ivoice-drawer-enter fixed inset-x-0 bottom-0 top-10 z-50 flex flex-col overflow-hidden rounded-t-xl border-t border-border bg-card pb-[env(safe-area-inset-bottom)] text-xs shadow-md focus:outline-none sm:inset-y-0 sm:left-auto sm:right-0 sm:top-0 sm:w-full sm:max-w-md sm:rounded-none sm:border-l sm:border-t-0 sm:pb-0"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-4 py-3 sm:px-5">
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
            ref={closeButtonRef}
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

        <div className="flex flex-1 flex-col gap-5 overflow-y-auto p-4 sm:p-5">
          {blueprint.goal && (
            <div className="border-l-2 border-red-800 pl-3">
              <div className="mb-1 font-medium text-zinc-200">เป้าหมายหลัก</div>
              <div className="leading-relaxed text-muted-foreground">
                {blueprint.goal}
              </div>
            </div>
          )}

          {worldState.inventory.length > 0 && (
            <div>
              <div className="mb-2 font-medium text-zinc-200">ของติดตัว</div>
              <div className="flex flex-wrap gap-2">
                {worldState.inventory.map((item, idx) => (
                  <span
                    key={`${item}-${idx}`}
                    className="rounded border border-border bg-zinc-950 px-2.5 py-1 text-xs text-zinc-200"
                  >
                    {item}
                  </span>
                ))}
              </div>
            </div>
          )}

          {castStatuses.length > 0 && (
            <div>
              <div className="mb-2 font-medium text-zinc-200">สถานะตัวละคร</div>
              <div className="flex flex-col gap-2">
                {castStatuses.map((member) => (
                  <div
                    key={member.id}
                    className="rounded border border-border bg-zinc-950/70 px-3 py-2"
                  >
                    <span className="font-medium text-zinc-200">
                      {member.name}:{' '}
                    </span>
                    <span className="text-muted-foreground">
                      {member.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {distinctThreads.length > 0 && (
            <div>
              <div className="mb-1.5 font-medium text-zinc-200">
                สถานการณ์ปัจจุบัน
              </div>
              <ul className="flex flex-col gap-1.5 text-muted-foreground">
                {distinctThreads.map((thread, idx) => (
                  <li key={idx} className="leading-relaxed">
                    • {thread}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {cluesFound.length > 0 && (
            <div>
              <div className="mb-1.5 font-medium text-zinc-200">
                เบาะแสที่พบ ({cluesFound.length})
              </div>
              <ul className="flex flex-col gap-1.5 text-muted-foreground">
                {cluesFound.map((clue, idx) => (
                  <li key={idx} className="leading-relaxed">
                    • {clue}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-1 flex-col">
            <div className="mb-1.5 font-medium text-zinc-200">บันทึกเสียง</div>
            <div className="relative flex-1">
              <div
                ref={transcriptBoxRef}
                className="rounded border border-border bg-background/60 p-3 sm:max-h-72 sm:overflow-y-auto sm:pb-6"
              >
                {transcript.length === 0 ? (
                  <p className="text-muted-foreground">ยังไม่มีบันทึกเสียง</p>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {transcript.map((item) => {
                      const isTapeSpeaker = item.speakerLabel.includes(
                        blueprint.cast.tape.name.split(' ')[0]
                      );
                      return (
                        <div key={item.id} className="leading-relaxed">
                          <span
                            className={
                              item.isPlayer
                                ? 'font-medium text-red-400'
                                : isTapeSpeaker
                                  ? 'font-medium text-red-300'
                                  : 'font-medium text-zinc-200'
                            }
                          >
                            {item.speakerLabel}:
                          </span>{' '}
                          <span className="text-muted-foreground">
                            {item.text}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-px bottom-px hidden h-6 rounded-b bg-gradient-to-t from-background/90 to-transparent sm:block"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
