'use client';

import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Briefcase,
  Map as MapIcon,
  Search,
  Target,
  User,
  X,
} from 'lucide-react';
import { EndingsProgress } from '@/components/EndingsProgress';
import { resolveInventoryIcon } from '@/components/stage/InventoryPanel';
import { MinimalMinimap } from '@/components/stage/MinimalMinimap';
import { Button } from '@/components/ui/button';
import {
  CornerBrackets,
  KeycapBar,
  KeycapHint,
} from '@/components/ui/game-frame';
import { trapTabKey } from '@/lib/a11y/focus-trap';
import type {
  SceneMapItem,
  SceneMapNode,
  SceneMapState,
  StoryBlueprint,
  WorldState,
} from '@/stories/types';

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
  // Optional Diegetic Pause Overlay props (Map + interactive Inventory)
  sceneMap?: SceneMapState | null;
  companionName?: string;
  actionsDisabled?: boolean;
  initialTab?: 'notes' | 'map';
  onSelectNode?: (node: SceneMapNode) => void;
  onSelectItem?: (item: SceneMapItem) => void;
  onUseInventoryItem?: (item: string) => void;
}

type OverlayTab = 'bag' | 'transcript' | 'map';

function resolveInitialOverlayTab(
  initialTab: 'notes' | 'map',
  hasMap: boolean
): OverlayTab {
  if (initialTab === 'map' && hasMap) return 'map';
  return 'bag';
}

export function StageNotesDrawer({
  open,
  onClose,
  blueprint,
  worldState,
  cluesFound,
  transcript,
  sceneMap = null,
  companionName,
  actionsDisabled = false,
  initialTab = 'notes',
  onSelectNode,
  onSelectItem,
  onUseInventoryItem,
}: StageNotesDrawerProps) {
  const hasMap = Boolean(sceneMap);
  const transcriptBoxRef = useRef<HTMLDivElement | null>(null);
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const [activeTab, setActiveTab] = useState<OverlayTab>(() =>
    resolveInitialOverlayTab(initialTab, hasMap)
  );
  const [prevOpen, setPrevOpen] = useState(open);
  const [prevInitialTab, setPrevInitialTab] = useState(initialTab);
  const [prevHasMap, setPrevHasMap] = useState(hasMap);

  if (
    open !== prevOpen ||
    initialTab !== prevInitialTab ||
    hasMap !== prevHasMap
  ) {
    setPrevOpen(open);
    setPrevInitialTab(initialTab);
    setPrevHasMap(hasMap);
    if (open) {
      setActiveTab(resolveInitialOverlayTab(initialTab, hasMap));
    }
  }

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

      const target = e.target as HTMLElement | null;
      const isTyping =
        Boolean(target) &&
        (target?.tagName === 'INPUT' ||
          target?.tagName === 'TEXTAREA' ||
          target?.isContentEditable);

      if (!isTyping && (e.key === 'q' || e.key === 'Q' || e.key === 'e' || e.key === 'E')) {
        e.preventDefault();
        const tabs: OverlayTab[] = hasMap
          ? ['bag', 'transcript', 'map']
          : ['bag', 'transcript'];
        const delta = e.key === 'q' || e.key === 'Q' ? -1 : 1;
        setActiveTab((prev) => {
          const idx = tabs.indexOf(prev);
          const next = tabs[(idx + delta + tabs.length) % tabs.length];
          return next ?? prev;
        });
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
  }, [open, onClose, hasMap]);

  useEffect(() => {
    if (!open || activeTab !== 'transcript') return;
    const box = transcriptBoxRef.current;
    if (box) {
      box.scrollTop = box.scrollHeight;
    }
  }, [open, activeTab, transcript.length]);

  if (!open) return null;

  const normalizedGoal = (blueprint.goal ?? '').trim().replace(/\s+/g, ' ');
  const distinctThreads = worldState.activeThreads.filter((thread) => {
    const clean = thread.trim().replace(/\s+/g, ' ');
    if (!clean) return false;
    if (normalizedGoal && /^เป้าหมาย\s*:/.test(clean)) return false;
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
      className="ivoice-backdrop-enter fixed inset-0 z-40 flex flex-col bg-[#09090b]/94"
      role="dialog"
      aria-modal="true"
      aria-label="บันทึก เบาะแส และสถานการณ์"
    >
      <div
        ref={drawerRef}
        tabIndex={-1}
        className="ivoice-panel-enter mx-auto flex h-full w-full max-w-6xl flex-col px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] focus:outline-none sm:px-8 sm:py-6"
      >
        {/* Top Overlay Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border/70 pb-3">
          <div className="relative flex min-w-0 flex-col gap-0.5 border border-border/60 bg-card/70 px-3 py-1.5">
            <CornerBrackets size="sm" />
            <h2 className="truncate font-serif text-xl font-semibold tracking-wide text-foreground sm:text-2xl">
              {blueprint.title}
            </h2>
            <div className="text-xs text-muted-foreground">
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
            className="min-h-[44px] min-w-[44px] shrink-0 text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>

        {/* Clean Underline Tab Switcher with [Q]/[E] hints */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/60 pt-1">
          <div
            role="tablist"
            aria-label="หมวดหมู่แฟ้มสถานการณ์"
            className="flex items-center gap-5 overflow-x-auto sm:gap-7"
          >
            <kbd className="hidden rounded-[2px] border border-border bg-[#09090b] px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground sm:inline-block">
              Q
            </kbd>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'bag'}
            onClick={() => setActiveTab('bag')}
            className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span
              className={`inline-flex items-center gap-1.5 border-b-2 pb-1.5 transition-colors ${
                activeTab === 'bag'
                  ? 'border-accent font-medium text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              <Briefcase className="h-3.5 w-3.5" aria-hidden="true" />
              <span>กระเป๋าและเป้าหมาย</span>
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'transcript'}
            onClick={() => setActiveTab('transcript')}
            className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span
              className={`inline-flex items-center gap-1.5 border-b-2 pb-1.5 transition-colors ${
                activeTab === 'transcript'
                  ? 'border-accent font-medium text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
              <span>บันทึกเสียง</span>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                ({transcript.length})
              </span>
            </span>
          </button>

          {hasMap && sceneMap && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'map'}
              onClick={() => setActiveTab('map')}
              className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span
                className={`inline-flex items-center gap-1.5 border-b-2 pb-1.5 transition-colors ${
                  activeTab === 'map'
                    ? 'border-accent font-medium text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}
              >
                <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>แผนที่พื้นที่</span>
              </span>
            </button>
          )}
            <kbd className="hidden rounded-[2px] border border-border bg-[#09090b] px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground sm:inline-block">
              E
            </kbd>
          </div>
        </div>

        {/* Tab Content */}
        <div className="flex-1 overflow-y-auto pt-5 sm:pt-6">
          {activeTab === 'bag' && (
            <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 pb-4">
              {/* Hero Objective Card */}
              {blueprint.goal && (
                <div className="rounded-[2px] border border-border/70 border-l-2 border-l-accent bg-[#0E0E10] px-4 py-3.5">
                  <div className="mb-1.5 flex items-center gap-2 text-xs font-medium text-foreground">
                    <Target
                      className="h-3.5 w-3.5 text-red-400"
                      aria-hidden="true"
                    />
                    <span>เป้าหมายหลัก</span>
                  </div>
                  <p className="text-sm leading-relaxed text-foreground/95">
                    {blueprint.goal}
                  </p>
                </div>
              )}

              {/* Interactive Inventory Grid with Real Icons */}
              <div role="region" aria-label="ของติดตัว" className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-foreground">
                    ของติดตัว ({worldState.inventory.length})
                  </span>
                  {worldState.inventory.length > 0 && onUseInventoryItem && !actionsDisabled && (
                    <span className="text-muted-foreground">แตะไอเทมเพื่อใช้</span>
                  )}
                </div>

                {worldState.inventory.length === 0 ? (
                  <p className="rounded-[2px] border border-border/70 bg-[#0E0E10] px-3.5 py-3 text-xs text-muted-foreground">
                    ยังไม่มีของติดตัว — สำรวจฉากหรือเก็บของเพิ่มเติม
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    {worldState.inventory.map((item, idx) => {
                      const ItemIcon = resolveInventoryIcon(item);
                      return onUseInventoryItem ? (
                        <button
                          key={`${item}-${idx}`}
                          type="button"
                          disabled={actionsDisabled}
                          onClick={() => onUseInventoryItem(item)}
                          aria-label={`ใช้${item}`}
                          className="group flex min-h-[52px] cursor-pointer items-center gap-3 rounded-[2px] border border-border bg-[#0E0E10] px-3 py-2.5 text-left transition-colors duration-150 hover:border-accent/80 hover:bg-[#141418] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
                        >
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[2px] border border-border/70 bg-[#060607] text-muted-foreground transition-colors group-hover:border-accent/60 group-hover:text-foreground">
                            <ItemIcon className="h-4 w-4" aria-hidden="true" />
                          </span>
                          <span className="min-w-0 flex-1 text-xs leading-snug text-foreground">
                            {item}
                          </span>
                          <span className="shrink-0 text-[11px] text-muted-foreground opacity-75 group-hover:text-red-400 group-hover:opacity-100">
                            ใช้
                          </span>
                        </button>
                      ) : (
                        <div
                          key={`${item}-${idx}`}
                          className="flex min-h-[52px] items-center gap-3 rounded-[2px] border border-border bg-[#0E0E10] px-3 py-2.5"
                        >
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[2px] border border-border/70 bg-[#060607] text-muted-foreground">
                            <ItemIcon className="h-4 w-4" aria-hidden="true" />
                          </span>
                          <span className="min-w-0 flex-1 text-xs leading-snug text-foreground/90">
                            {item}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Cast Status + Clues/Situation 2-Column Summary */}
              {(castStatuses.length > 0 ||
                cluesFound.length > 0 ||
                distinctThreads.length > 0) && (
                <div className="grid grid-cols-1 gap-5 border-t border-border/60 pt-5 sm:grid-cols-2">
                  {castStatuses.length > 0 && (
                    <div className="flex flex-col gap-2.5">
                      <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                        <User
                          className="h-3.5 w-3.5 text-muted-foreground"
                          aria-hidden="true"
                        />
                        <span>สถานะตัวละคร</span>
                      </div>
                      <div className="flex flex-col gap-2">
                        {castStatuses.map((member) => (
                          <div
                            key={member.id}
                            className="rounded-[2px] border border-border/80 bg-[#0E0E10]/85 px-3 py-2.5 text-xs"
                          >
                            <div className="mb-0.5 font-medium text-foreground">
                              {member.name}
                            </div>
                            <div className="leading-relaxed text-muted-foreground">
                              {member.status}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {(cluesFound.length > 0 || distinctThreads.length > 0) && (
                    <div className="flex flex-col gap-3">
                      {cluesFound.length > 0 && (
                        <div>
                          <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-foreground">
                            <Search
                              className="h-3.5 w-3.5 text-red-400"
                              aria-hidden="true"
                            />
                            <span>เบาะแสที่พบ ({cluesFound.length})</span>
                          </div>
                          <ul className="flex flex-col gap-1.5 text-xs text-foreground/90">
                            {cluesFound.map((clue, idx) => (
                              <li
                                key={idx}
                                className="border-l border-accent/60 pl-2.5 leading-relaxed"
                              >
                                {clue}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {distinctThreads.length > 0 && (
                        <div>
                          <div className="mb-2 text-xs font-medium text-foreground">
                            สถานการณ์ตอนนี้
                          </div>
                          <ul className="flex flex-col gap-1.5 text-xs text-muted-foreground">
                            {distinctThreads.map((thread, idx) => (
                              <li key={idx} className="leading-relaxed">
                                • {thread}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {activeTab === 'transcript' && (
            <div
              ref={transcriptBoxRef}
              className="mx-auto flex w-full max-w-3xl flex-col gap-3 pb-4"
            >
              {transcript.length === 0 ? (
                <p className="rounded-[2px] border border-border bg-[#0E0E10] px-4 py-3 text-sm text-muted-foreground">
                  ยังไม่มีบันทึกเสียง
                </p>
              ) : (
                transcript.map((item) => {
                  const isTapeSpeaker = item.speakerLabel.includes(
                    blueprint.cast.tape.name.split(' ')[0]
                  );
                  return (
                    <div
                      key={item.id}
                      className="rounded-[2px] border border-border/60 bg-[#0E0E10]/85 px-4 py-3 text-sm leading-relaxed"
                    >
                      <span
                        className={
                          item.isPlayer
                            ? 'font-medium text-red-400'
                            : isTapeSpeaker
                              ? 'font-medium text-red-300'
                              : 'font-medium text-foreground'
                        }
                      >
                        {item.speakerLabel}:
                      </span>{' '}
                      <span className="text-muted-foreground">{item.text}</span>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {activeTab === 'map' && hasMap && sceneMap && (
            <div className="w-full pb-4">
              <MinimalMinimap
                embeddedInOverlay
                sceneMap={sceneMap}
                theme={blueprint.theme}
                questText={blueprint.goal}
                minutesLeft={worldState.minutesLeft}
                companionName={companionName}
                disabled={actionsDisabled}
                onSelectNode={onSelectNode}
                onSelectItem={onSelectItem}
              />
            </div>
          )}
        </div>

        <KeycapBar className="hidden shrink-0 border-t border-border/60 pt-2.5 sm:flex">
          <KeycapHint keys="Q / E" label="สลับแท็บ" />
          <KeycapHint keys="ESC" label="กลับเข้าเกม" />
        </KeycapBar>
      </div>
    </div>
  );
}
