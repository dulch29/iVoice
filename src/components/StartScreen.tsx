'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Code2,
  Headphones,
  Minus,
  Plus,
  Download,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { CustomEpisodeStudio } from '@/components/CustomEpisodeStudio';
import { EndingsProgress } from '@/components/EndingsProgress';
import { GameOptionsPanel } from '@/components/GameOptionsPanel';
import { PasscodePrompt } from '@/components/PasscodePrompt';
import { StorySelector } from '@/components/StorySelector';
import { VisualModeToggle } from '@/components/stage/VisualModeToggle';
import { isVoiceInputSupported } from '@/components/stage/useVoiceInput';
import { Badge } from '@/components/ui/badge';
import { BrandMark } from '@/components/ui/brand-logo';
import { Button } from '@/components/ui/button';
import {
  CornerBrackets,
  KeycapBar,
  KeycapHint,
} from '@/components/ui/game-frame';
import {
  parseCartridgeJson,
  serializeCartridgeJson,
} from '@/lib/sdk/protocol';
import { updateGameOptions, useGameOptions } from '@/lib/storage/options';
import {
  deleteCustomStory,
  saveCustomStory,
  useCustomStories,
  useSavedRun,
  useSavedStoryIds,
  type SavedRun,
} from '@/lib/storage/progress';
import {
  DEFAULT_CUSTOM_BACKGROUND,
  DEFAULT_MENU_BACKGROUND,
  getStoryBackgroundImage,
  getStoryById,
  listStorySummaries,
  STORIES,
  STORY_THEME_LABELS,
  type StorySummary,
} from '@/stories/registry';
import type { StoryBlueprint } from '@/stories/types';

const BUILTIN_SUMMARIES = listStorySummaries();
const SELECTED_STORY_KEY = 'ivoice_selected_story_id';

const selectedStoryListeners = new Set<() => void>();

function notifySelectedStoryListeners() {
  for (const listener of selectedStoryListeners) {
    listener();
  }
}

function subscribeSelectedStory(callback: () => void): () => void {
  selectedStoryListeners.add(callback);
  const onStorage = (e: StorageEvent) => {
    if (e.key === SELECTED_STORY_KEY) callback();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }
  return () => {
    selectedStoryListeners.delete(callback);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}

function getSelectedStorySnapshot(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage.getItem(SELECTED_STORY_KEY);
  } catch {
    return null;
  }
}

function getSelectedStoryServerSnapshot(): string | null {
  return null;
}

function setStoredSelectedStory(storyId: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(SELECTED_STORY_KEY, storyId);
    notifySelectedStoryListeners();
  } catch {
    // ignore storage errors
  }
}

type MenuPanel = null | 'create' | 'episodes' | 'howto' | 'options' | 'credits';

const PANEL_TITLES: Record<Exclude<MenuPanel, null>, string> = {
  create: 'สร้างเรื่องราวของคุณ',
  episodes: 'ตอนตัวอย่าง (Episodes)',
  howto: 'วิธีเล่น (How to Play)',
  options: 'ตั้งค่า (Options)',
  credits: 'เครดิต (Credits)',
};

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background';

// Fixed GPU-composited drifting ember motes for Clair Obscur atmosphere
const TITLE_EMBERS = [
  { left: '14%', bottom: '18%', size: 3, color: 'bg-accent/70', duration: '9.5s', delay: '0s' },
  { left: '28%', bottom: '12%', size: 2, color: 'bg-amber-200/60', duration: '11s', delay: '1.8s' },
  { left: '44%', bottom: '22%', size: 2, color: 'bg-accent/60', duration: '8.5s', delay: '3.2s' },
  { left: '58%', bottom: '14%', size: 3, color: 'bg-orange-300/60', duration: '10.5s', delay: '0.9s' },
  { left: '72%', bottom: '26%', size: 2, color: 'bg-amber-100/50', duration: '12s', delay: '2.5s' },
  { left: '84%', bottom: '16%', size: 3, color: 'bg-accent/70', duration: '9s', delay: '4.1s' },
  { left: '66%', bottom: '34%', size: 2, color: 'bg-orange-200/50', duration: '10s', delay: '5.3s' },
  { left: '36%', bottom: '38%', size: 2, color: 'bg-accent/50', duration: '11.5s', delay: '2.1s' },
] as const;

export interface StartScreenProps {
  initialStoryId: string;
  onNewGame: (
    blueprint: StoryBlueprint,
    opts?: { drivingMode?: boolean; runningMode?: boolean }
  ) => void;
  onResume: (
    run: SavedRun,
    blueprint: StoryBlueprint,
    opts?: { drivingMode?: boolean; runningMode?: boolean }
  ) => void;
  onMultiplayer?: (storyId?: string) => void;
  onOpenMultiplayer?: (storyId?: string) => void;
  onVolumeChange?: (volume: number) => void;
  onUiClick?: (type: 'hover' | 'select' | 'back') => void;
  onMenuAmbienceToggle?: (enabled: boolean) => void;
}

export function StartScreen({
  initialStoryId,
  onNewGame,
  onResume,
  onMultiplayer,
  onOpenMultiplayer,
  onVolumeChange,
  onUiClick,
  onMenuAmbienceToggle,
}: StartScreenProps) {
  const customStories = useCustomStories();
  const options = useGameOptions();
  const storedStoryId = useSyncExternalStore(
    subscribeSelectedStory,
    getSelectedStorySnapshot,
    getSelectedStoryServerSnapshot
  );
  const [localStoryId, setLocalStoryId] = useState<string | null>(null);
  const [prevInitialStoryId, setPrevInitialStoryId] = useState(initialStoryId);
  if (prevInitialStoryId !== initialStoryId) {
    setPrevInitialStoryId(initialStoryId);
    setLocalStoryId(initialStoryId);
  }

  const selectedId = useMemo(() => {
    const candidate = localStoryId ?? storedStoryId ?? initialStoryId;
    if (
      getStoryById(candidate) ||
      customStories.some((s) => s.id === candidate)
    ) {
      return candidate;
    }
    return initialStoryId;
  }, [localStoryId, storedStoryId, initialStoryId, customStories]);

  const [activePanel, setActivePanel] = useState<MenuPanel>(null);
  const [activeCommandIndex, setActiveCommandIndex] = useState(0);
  const [showGenerator, setShowGenerator] = useState(false);
  const [cartridgeNotice, setCartridgeNotice] = useState<{
    tone: 'ok' | 'error';
    text: string;
  } | null>(null);
  const [needsPasscode, setNeedsPasscode] = useState(false);
  const [loadedBackgrounds, setLoadedBackgrounds] = useState<string[]>([
    DEFAULT_MENU_BACKGROUND,
  ]);
  const generatorContainerRef = useRef<HTMLDivElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const menuNavRef = useRef<HTMLElement | null>(null);
  const ambienceStartedRef = useRef(false);

  useEffect(() => {
    if (showGenerator) {
      generatorContainerRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    }
  }, [showGenerator]);

  const openMultiplayer = useCallback(
    (storyId: string) => {
      onUiClick?.('select');
      (onOpenMultiplayer ?? onMultiplayer)?.(storyId);
    },
    [onOpenMultiplayer, onMultiplayer, onUiClick]
  );

  // Unlock subtle menu ambience on first user interaction when enabled
  useEffect(() => {
    if (!options.menuAmbience) {
      ambienceStartedRef.current = false;
      onMenuAmbienceToggle?.(false);
      return;
    }
    const unlockOnce = () => {
      if (ambienceStartedRef.current) return;
      ambienceStartedRef.current = true;
      onMenuAmbienceToggle?.(true);
    };
    window.addEventListener('pointerdown', unlockOnce, { once: true });
    window.addEventListener('keydown', unlockOnce, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
    };
  }, [options.menuAmbience, onMenuAmbienceToggle]);

  // Press Escape to return to main menu
  useEffect(() => {
    if (!activePanel) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !needsPasscode) {
        onUiClick?.('back');
        setActivePanel(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePanel, needsPasscode, onUiClick]);

  const micSupported = useSyncExternalStore(
    () => () => {},
    () => isVoiceInputSupported(),
    () => false
  );

  const allSummaries = useMemo<StorySummary[]>(() => {
    const customSummaries: StorySummary[] = customStories.map((story) => ({
      id: story.id,
      title: story.title,
      subtitle: story.subtitle,
      theme: story.theme,
      backgroundImage: getStoryBackgroundImage(story),
      endingIds: story.endings.map((e) => e.id),
    }));
    return [...BUILTIN_SUMMARIES, ...customSummaries];
  }, [customStories]);

  const customStoryIds = useMemo(
    () => new Set(customStories.map((story) => story.id)),
    [customStories]
  );

  const blueprint = useMemo(() => {
    return (
      getStoryById(selectedId) ??
      customStories.find((s) => s.id === selectedId) ??
      Object.values(STORIES)[0]
    );
  }, [selectedId, customStories]);

  const savedRun = useSavedRun(blueprint.id);
  const allStoryIds = useMemo(
    () => allSummaries.map((s) => s.id),
    [allSummaries]
  );
  const savedStoryIds = useSavedStoryIds(allStoryIds);
  const hasAnySavedRun = savedStoryIds.size > 0;

  const activeBackground =
    activePanel === 'create'
      ? DEFAULT_CUSTOM_BACKGROUND
      : getStoryBackgroundImage(blueprint) || DEFAULT_MENU_BACKGROUND;

  const ensureBackgroundLoaded = useCallback((bgUrl: string) => {
    if (!bgUrl) return;
    setLoadedBackgrounds((prev) =>
      prev.includes(bgUrl) ? prev : [...prev, bgUrl]
    );
  }, []);

  const visibleBackgrounds = useMemo(() => {
    if (loadedBackgrounds.includes(activeBackground)) {
      return loadedBackgrounds;
    }
    return [...loadedBackgrounds, activeBackground];
  }, [loadedBackgrounds, activeBackground]);

  const handleStoryHover = useCallback(
    (storyId: string) => {
      onUiClick?.('hover');
      const story =
        getStoryById(storyId) ?? customStories.find((s) => s.id === storyId);
      if (story) {
        ensureBackgroundLoaded(getStoryBackgroundImage(story));
      }
    },
    [customStories, ensureBackgroundLoaded, onUiClick]
  );

  const handleStorySelect = useCallback(
    (storyId: string) => {
      onUiClick?.('select');
      setLocalStoryId(storyId);
      setStoredSelectedStory(storyId);
      const story =
        getStoryById(storyId) ?? customStories.find((s) => s.id === storyId);
      if (story) {
        ensureBackgroundLoaded(getStoryBackgroundImage(story));
      }
    },
    [customStories, ensureBackgroundLoaded, onUiClick]
  );

  const activeEpisodeIndex = Math.max(
    0,
    allSummaries.findIndex((s) => s.id === blueprint.id)
  );

  const handleStepStory = useCallback(
    (delta: -1 | 1) => {
      if (allSummaries.length <= 1) return;
      const nextIdx =
        (activeEpisodeIndex + delta + allSummaries.length) %
        allSummaries.length;
      const nextStory = allSummaries[nextIdx];
      if (nextStory) {
        handleStorySelect(nextStory.id);
      }
    },
    [activeEpisodeIndex, allSummaries, handleStorySelect]
  );

  const handleDeleteCustomStory = useCallback(
    (storyId: string) => {
      onUiClick?.('back');
      deleteCustomStory(storyId);
      if (selectedId === storyId) {
        const fallbackId =
          BUILTIN_SUMMARIES[0]?.id ?? Object.values(STORIES)[0].id;
        setLocalStoryId(fallbackId);
        setStoredSelectedStory(fallbackId);
      }
    },
    [selectedId, onUiClick]
  );

  const handleExportCartridge = () => {
    onUiClick?.('select');
    const isBuiltIn = Boolean(getStoryById(blueprint.id));
    const exportable: StoryBlueprint = isBuiltIn
      ? {
          ...blueprint,
          truthSheet: '(ซ่อนเฉลยของตอนในเกม — Spoiler-free export)',
          specialRules: [],
          keyClues: [],
          endings: blueprint.endings.map((ending) => ({
            ...ending,
            conditionSummary: '(ซ่อนเงื่อนไขฉากจบ)',
          })),
        }
      : blueprint;
    const json = serializeCartridgeJson(exportable);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${blueprint.id}.ivoice.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setCartridgeNotice({
      tone: 'ok',
      text: isBuiltIn
        ? `ส่งออกตลับ “${blueprint.title}” (.json) แล้ว · ตอนในเกมจะซ่อนเฉลยไว้`
        : `ส่งออกตลับ “${blueprint.title}” (.json) แล้ว`,
    });
  };

  const handleImportCartridgeFile = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 256 * 1024) {
      setCartridgeNotice({
        tone: 'error',
        text: 'ไฟล์ตลับใหญ่เกินไป (สูงสุด 256 KB)',
      });
      return;
    }
    try {
      const text = await file.text();
      const parsed = parseCartridgeJson(text);
      if (!parsed.ok) {
        setCartridgeNotice({ tone: 'error', text: parsed.error });
        return;
      }
      const existing = [...Object.values(STORIES), ...customStories].find(
        (story) =>
          story.title === parsed.blueprint.title &&
          story.premise === parsed.blueprint.premise
      );
      if (existing) {
        setLocalStoryId(existing.id);
        setStoredSelectedStory(existing.id);
        setCartridgeNotice({
          tone: 'ok',
          text: `ตลับ “${existing.title}” มีอยู่แล้ว เลือกให้แล้ว (ไม่ได้นำเข้าซ้ำ)`,
        });
        return;
      }
      saveCustomStory(parsed.blueprint);
      setLocalStoryId(parsed.blueprint.id);
      setStoredSelectedStory(parsed.blueprint.id);
      ensureBackgroundLoaded(getStoryBackgroundImage(parsed.blueprint));
      setCartridgeNotice({
        tone: 'ok',
        text: `นำเข้าตลับ “${parsed.blueprint.title}” เรียบร้อยแล้ว`,
      });
    } catch {
      setCartridgeNotice({
        tone: 'error',
        text: 'ไม่สามารถอ่านไฟล์ตลับได้ กรุณาลองใหม่',
      });
    }
  };

  const handleVolumeSlider = (val: number) => {
    const clamped = Math.max(0, Math.min(1, val));
    updateGameOptions({ masterVolume: clamped });
    onVolumeChange?.(clamped);
  };

  const handleOpenPanel = (panel: Exclude<MenuPanel, null>) => {
    onUiClick?.('select');
    if (panel === 'episodes') {
      ensureBackgroundLoaded(getStoryBackgroundImage(blueprint));
    }
    setActivePanel(panel);
  };

  const handleClosePanel = () => {
    onUiClick?.('back');
    setActivePanel(null);
  };

  const handleMenuKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const nav = menuNavRef.current;
    if (!nav) return;
    const items = Array.from(
      nav.querySelectorAll<HTMLElement>(
        'button:not(:disabled), a[href]'
      )
    );
    if (items.length === 0) return;
    e.preventDefault();
    const currentIdx = items.indexOf(document.activeElement as HTMLElement);
    const delta = e.key === 'ArrowDown' ? 1 : -1;
    const nextIdx =
      currentIdx === -1
        ? 0
        : (currentIdx + delta + items.length) % items.length;
    const target = items[nextIdx];
    if (target) {
      target.focus();
      onUiClick?.('hover');
    }
  };

  const commandRowClass = (idx: number, emphasized = false) => {
    const isActive = activeCommandIndex === idx;
    return `group relative flex min-h-[46px] w-full max-w-sm cursor-pointer items-center justify-between gap-3 border-l-2 px-3 py-2 text-left transition-[transform,color,border-color] duration-150 [transition-timing-function:var(--ease-out)] hover:translate-x-1.5 focus-visible:translate-x-1.5 ${FOCUS_RING} ${
      isActive
        ? 'ivoice-menu-sweep border-accent text-foreground'
        : emphasized
          ? 'border-transparent text-foreground hover:border-accent/80'
          : 'border-transparent text-zinc-300 hover:border-accent/70 hover:text-foreground'
    }`;
  };

  return (
    <main className="relative flex min-h-dvh flex-col justify-between overflow-x-hidden bg-background text-foreground">
      {/* Full-Bleed Atmospheric Key Art — always visible on Home & Panels */}
      {visibleBackgrounds.map((bgUrl) => {
        const isActive = bgUrl === activeBackground;
        return (
          <div
            key={bgUrl}
            aria-hidden="true"
            className={`pointer-events-none fixed inset-0 bg-cover bg-center bg-no-repeat transition-opacity duration-500 [transition-timing-function:var(--ease-out)] motion-reduce:transition-none ${
              isActive
                ? activePanel === 'create'
                  ? 'opacity-25'
                  : 'opacity-100'
                : 'opacity-0'
            }`}
            style={{ backgroundImage: `url('${bgUrl}')` }}
          />
        );
      })}

      {/* Directional Cinema Scrim: key art visible upper-center & right, crisp text ground left & bottom */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 transition-opacity duration-500 ${
          activePanel === null
            ? 'bg-gradient-to-t from-[#09090B]/92 via-[#09090B]/30 to-[#09090B]/15 md:bg-[linear-gradient(90deg,rgba(9,9,11,0.86)_0%,rgba(9,9,11,0.34)_42%,rgba(9,9,11,0.08)_76%,rgba(9,9,11,0.42)_100%)]'
            : activePanel === 'episodes'
              ? 'bg-gradient-to-t from-[#09090B]/96 via-[#09090B]/50 to-[#09090B]/55 md:bg-[linear-gradient(90deg,rgba(9,9,11,0.92)_0%,rgba(9,9,11,0.48)_48%,rgba(9,9,11,0.18)_100%)]'
              : 'bg-[#09090B]/90'
        }`}
      />
      {activePanel === null && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 bg-gradient-to-t from-[#09090B]/94 via-[#09090B]/28 via-35% to-transparent"
        />
      )}

      {/* Subtle Clair Obscur Ember Particles on Title Home (GPU transform/opacity only) */}
      {activePanel === null && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-[5] overflow-hidden"
        >
          {TITLE_EMBERS.map((ember, idx) => (
            <span
              key={idx}
              className={`ivoice-ember ${ember.color}`}
              style={
                {
                  left: ember.left,
                  bottom: ember.bottom,
                  width: `${ember.size}px`,
                  height: `${ember.size}px`,
                  '--ember-duration': ember.duration,
                  '--ember-delay': ember.delay,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
      )}

      {/* Optional VHS CRT scanlines & top tracking strip */}
      {options.vhsEffects && activeBackground !== DEFAULT_CUSTOM_BACKGROUND && (
        <>
          <div
            aria-hidden="true"
            className="ivoice-vhs-scanlines pointer-events-none fixed inset-0 z-10 opacity-30"
          />
          <div
            aria-hidden="true"
            className="ivoice-vhs-tracking pointer-events-none fixed inset-x-0 top-0 z-20"
          />
        </>
      )}

      {needsPasscode && (
        <PasscodePrompt
          onSubmit={() => {
            setNeedsPasscode(false);
          }}
          onCancel={() => setNeedsPasscode(false)}
        />
      )}

      {/* Minimal Top Studio Chrome */}
      <header className="relative z-20 mx-auto flex w-full max-w-6xl items-center justify-between px-5 pt-5 sm:px-10 sm:pt-7">
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-2 font-mono tracking-[0.12em] text-zinc-300 uppercase">
            <BrandMark className="h-4 w-4 text-foreground" />
            <span>iVoice Studio</span>
          </span>
          <span className="hidden items-center gap-1.5 border-l border-border pl-3 sm:inline-flex">
            <Headphones className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
            <span>แนะนำใส่หูฟัง</span>
          </span>
        </div>

        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-pressed={options.menuAmbience}
          onClick={() => {
            onUiClick?.('select');
            const next = !options.menuAmbience;
            updateGameOptions({ menuAmbience: next });
            ambienceStartedRef.current = next;
            onMenuAmbienceToggle?.(next);
          }}
          aria-label={
            options.menuAmbience
              ? 'ปิดเสียงบรรยากาศหน้าเมนู'
              : 'เปิดเสียงบรรยากาศหน้าเมนู'
          }
          className={`min-h-[44px] min-w-[44px] text-muted-foreground hover:bg-white/5 hover:text-foreground ${FOCUS_RING}`}
        >
          {options.menuAmbience ? (
            <Volume2 className="h-4 w-4 text-foreground" aria-hidden="true" />
          ) : (
            <VolumeX className="h-4 w-4" aria-hidden="true" />
          )}
        </Button>
      </header>

      {/* Main Content Area: Classic Lower-Left Editorial Cinema OR Framed Overlay */}
      <section
        className={`relative z-20 mx-auto flex w-full max-w-6xl flex-1 flex-col px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-10 ${
          activePanel === null
            ? 'justify-end pt-8 sm:pb-10'
            : activePanel === 'episodes'
              ? 'justify-between pt-2 sm:pt-4 sm:pb-7'
              : 'justify-between pt-4 sm:pt-8 sm:pb-7'
        }`}
      >
        {activePanel === null ? (
          <div
            key="menu-home"
            className="ivoice-panel-enter flex w-full flex-col gap-4 md:gap-6"
          >
            {/* Editorial Split: Brand + Command Stack Lower-Left, Boxless Story Dossier Lower-Right */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-12 md:items-end md:gap-x-10 md:gap-y-5">
              {/* Lower-Left: Clair Obscur Title + Alan Wake II Unboxed Command Stack */}
              <div className="flex flex-col gap-4 md:col-span-6">
                <div className="flex flex-col gap-2">
                  <h1 className="ivoice-title-bronze flex items-center gap-3 font-serif text-5xl font-bold leading-none tracking-[0.06em] text-foreground sm:gap-4 sm:text-6xl md:text-7xl">
                    <BrandMark className="h-10 w-10 text-foreground sm:h-12 sm:w-12 md:h-14 md:w-14" />
                    <span>iVoice</span>
                  </h1>
                  <div className="h-px w-16 bg-accent/80" aria-hidden="true" />
                  <p className="max-w-md text-xs leading-relaxed text-zinc-300 sm:text-sm">
                    สตูดิโอพากย์สดและเกมเล่าเรื่องโต้ตอบ 1–12 คน
                  </p>
                </div>

                <nav
                  ref={menuNavRef}
                  aria-label="เมนูหลัก"
                  onKeyDown={handleMenuKeyDown}
                  className="flex flex-col items-start gap-0.5"
                >
                  {savedRun ? (
                    <div className="flex w-full max-w-sm flex-wrap items-center gap-3">
                      <button
                        type="button"
                        aria-label="เล่นต่อ"
                        onMouseEnter={() => {
                          setActiveCommandIndex(0);
                          onUiClick?.('hover');
                        }}
                        onFocus={() => setActiveCommandIndex(0)}
                        onClick={() => {
                          onUiClick?.('select');
                          onResume(savedRun, blueprint);
                        }}
                        className={`group relative flex min-h-[46px] flex-1 cursor-pointer items-center justify-between gap-3 border-l-2 px-3 py-2 text-left transition-[transform,color,border-color] duration-150 [transition-timing-function:var(--ease-out)] hover:translate-x-1.5 focus-visible:translate-x-1.5 ${FOCUS_RING} ${
                          activeCommandIndex === 0
                            ? 'ivoice-menu-sweep border-accent text-foreground'
                            : 'border-accent/80 text-foreground'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 text-base font-semibold sm:text-lg">
                          <span
                            aria-hidden="true"
                            className={`font-mono text-xs text-accent transition-opacity duration-150 ${
                              activeCommandIndex === 0 ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                            }`}
                          >
                            ▸
                          </span>
                          <span>เล่นต่อ</span>
                        </span>
                        <span className="font-mono text-xs text-accent tabular-nums">
                          {savedRun.gameState.clockTime}
                        </span>
                      </button>

                      <button
                        type="button"
                        onMouseEnter={() => {
                          setActiveCommandIndex(1);
                          onUiClick?.('hover');
                        }}
                        onFocus={() => setActiveCommandIndex(1)}
                        onClick={() => {
                          onUiClick?.('select');
                          onNewGame(blueprint);
                        }}
                        className={`min-h-[44px] cursor-pointer px-2 text-xs text-muted-foreground transition-colors hover:text-foreground ${FOCUS_RING}`}
                      >
                        เริ่มเรื่องใหม่
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onMouseEnter={() => {
                        setActiveCommandIndex(0);
                        onUiClick?.('hover');
                      }}
                      onFocus={() => setActiveCommandIndex(0)}
                      onClick={() => {
                        onUiClick?.('select');
                        onNewGame(blueprint);
                      }}
                      className={commandRowClass(0, true)}
                    >
                      <span className="flex items-center gap-2.5 text-base font-semibold sm:text-lg">
                        <span
                          aria-hidden="true"
                          className={`font-mono text-xs text-accent transition-opacity duration-150 ${
                            activeCommandIndex === 0 ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                          }`}
                        >
                          ▸
                        </span>
                        <span>เริ่มเล่น</span>
                      </span>
                    </button>
                  )}

                  {micSupported && (
                    <button
                      type="button"
                      aria-label="โหมดวิ่ง (Hands-Free)"
                      onClick={() => {
                        onUiClick?.('select');
                        if (savedRun) {
                          onResume(savedRun, blueprint, { runningMode: true });
                        } else {
                          onNewGame(blueprint, { runningMode: true });
                        }
                      }}
                      className={`flex min-h-[44px] w-full max-w-sm cursor-pointer items-center justify-between gap-2 rounded-[2px] border border-border bg-card/85 px-3 py-2 text-left text-xs font-medium text-foreground transition-colors duration-150 hover:border-accent/80 hover:bg-card ${FOCUS_RING}`}
                    >
                      <span>โหมดวิ่ง (Hands-Free)</span>
                      <Badge variant="spotlight" className="font-mono text-[11px]">
                        RUN
                      </Badge>
                    </button>
                  )}

                  <button
                    type="button"
                    aria-label="สร้างเรื่องราวของคุณ (Custom Story)"
                    onMouseEnter={() => {
                      setActiveCommandIndex(2);
                      onUiClick?.('hover');
                    }}
                    onFocus={() => setActiveCommandIndex(2)}
                    onClick={() => handleOpenPanel('create')}
                    className={commandRowClass(2)}
                  >
                    <span className="flex items-center gap-2.5 text-sm font-medium sm:text-base">
                      <span
                        aria-hidden="true"
                        className={`font-mono text-xs text-accent transition-opacity duration-150 ${
                          activeCommandIndex === 2 ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        ▸
                      </span>
                      <span>สร้างเรื่องราวของคุณ</span>
                    </span>
                  </button>

                  <button
                    type="button"
                    aria-label="เล่นกับเพื่อน (Co-op)"
                    onMouseEnter={() => {
                      setActiveCommandIndex(3);
                      onUiClick?.('hover');
                    }}
                    onFocus={() => setActiveCommandIndex(3)}
                    onClick={() => openMultiplayer(blueprint.id)}
                    className={commandRowClass(3)}
                  >
                    <span className="flex items-center gap-2.5 text-sm font-medium sm:text-base">
                      <span
                        aria-hidden="true"
                        className={`font-mono text-xs text-accent transition-opacity duration-150 ${
                          activeCommandIndex === 3 ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        ▸
                      </span>
                      <span>เล่นกับเพื่อน</span>
                    </span>
                    <Badge variant="spotlight" className="font-mono">
                      2–12 คน
                    </Badge>
                  </button>

                  <button
                    type="button"
                    aria-label="ตอนตัวอย่าง (Episodes)"
                    onMouseEnter={() => {
                      setActiveCommandIndex(4);
                      onUiClick?.('hover');
                    }}
                    onFocus={() => setActiveCommandIndex(4)}
                    onClick={() => handleOpenPanel('episodes')}
                    className={commandRowClass(4)}
                  >
                    <span className="flex items-center gap-2.5 text-sm font-medium sm:text-base">
                      <span
                        aria-hidden="true"
                        className={`font-mono text-xs text-accent transition-opacity duration-150 ${
                          activeCommandIndex === 4 ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        ▸
                      </span>
                      <span>เรื่องทั้งหมด</span>
                    </span>
                    {hasAnySavedRun && !savedRun && (
                      <Badge variant="spotlight">มีเซฟค้าง</Badge>
                    )}
                  </button>

                  <button
                    type="button"
                    aria-label="ตั้งค่า (Options)"
                    onMouseEnter={() => {
                      setActiveCommandIndex(5);
                      onUiClick?.('hover');
                    }}
                    onFocus={() => setActiveCommandIndex(5)}
                    onClick={() => handleOpenPanel('options')}
                    className={commandRowClass(5)}
                  >
                    <span className="flex items-center gap-2.5 text-sm font-medium sm:text-base">
                      <span
                        aria-hidden="true"
                        className={`font-mono text-xs text-accent transition-opacity duration-150 ${
                          activeCommandIndex === 5 ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        ▸
                      </span>
                      <span>ตั้งค่า</span>
                    </span>
                  </button>
                </nav>
              </div>

              {/* Lower-Right: Boxless Editorial Story Dossier (3edb0a5 style) */}
              <div className="md:col-span-5 md:col-start-8 md:self-end">
                <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-1.5">
                  <span className="font-mono text-xs tracking-[0.14em] text-muted-foreground tabular-nums">
                    เรื่องที่เลือก {String(activeEpisodeIndex + 1).padStart(2, '0')} /{' '}
                    {String(allSummaries.length).padStart(2, '0')}
                  </span>
                  {allSummaries.length > 1 && (
                    <div className="flex items-center">
                      <button
                        type="button"
                        aria-label="ตลับก่อนหน้า"
                        onMouseEnter={() => onUiClick?.('hover')}
                        onClick={() => handleStepStory(-1)}
                        className={`inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center text-muted-foreground transition-colors hover:text-foreground ${FOCUS_RING}`}
                      >
                        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label="ตลับถัดไป"
                        onMouseEnter={() => onUiClick?.('hover')}
                        onClick={() => handleStepStory(1)}
                        className={`inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center text-muted-foreground transition-colors hover:text-foreground ${FOCUS_RING}`}
                      >
                        <ChevronRight className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>

                <div
                  key={`ep-${blueprint.id}`}
                  className="ivoice-fade-in flex flex-col gap-1.5 pt-2.5"
                >
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2 className="text-base font-medium text-foreground sm:text-lg">
                      {blueprint.title}
                    </h2>
                    {blueprint.theme && (
                      <Badge
                        variant={
                          blueprint.id.startsWith('custom-')
                            ? 'spotlight'
                            : 'muted'
                        }
                      >
                        {STORY_THEME_LABELS[blueprint.theme]}
                      </Badge>
                    )}
                  </div>
                  <p className="hidden text-sm leading-relaxed text-[#c6c0b4] md:line-clamp-3 md:block">
                    {blueprint.premise}
                  </p>
                </div>
              </div>
            </div>

            {/* Full-Width Footer Bar: Auxiliary Links Left, Visual Mode Toggle Right */}
            <div className="flex flex-col-reverse gap-1 border-t border-border/60 pt-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted-foreground">
                <button
                  type="button"
                  disabled={!micSupported}
                  aria-disabled={!micSupported}
                  aria-label="Driving Mode · โหมดขับรถ"
                  onMouseEnter={() => {
                    if (micSupported) onUiClick?.('hover');
                  }}
                  onClick={() => {
                    if (!micSupported) return;
                    onUiClick?.('select');
                    if (savedRun) {
                      onResume(savedRun, blueprint, { drivingMode: true });
                    } else {
                      onNewGame(blueprint, { drivingMode: true });
                    }
                  }}
                  className={`min-h-[44px] transition-colors ${
                    micSupported
                      ? 'cursor-pointer hover:text-foreground'
                      : 'cursor-not-allowed opacity-45'
                  } ${FOCUS_RING}`}
                >
                  โหมดขับรถ
                </button>
                <button
                  type="button"
                  aria-label="วิธีเล่น (How to Play)"
                  onClick={() => handleOpenPanel('howto')}
                  className={`min-h-[44px] cursor-pointer transition-colors hover:text-foreground ${FOCUS_RING}`}
                >
                  วิธีเล่น
                </button>
                <button
                  type="button"
                  aria-label="เครดิต (Credits)"
                  onClick={() => handleOpenPanel('credits')}
                  className={`min-h-[44px] cursor-pointer transition-colors hover:text-foreground ${FOCUS_RING}`}
                >
                  เครดิต
                </button>
                <Link
                  href="/sdk"
                  className={`inline-flex min-h-[44px] items-center gap-1.5 transition-colors hover:text-foreground ${FOCUS_RING}`}
                >
                  <Code2 className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                  <span>SDK</span>
                </Link>
              </div>

              <VisualModeToggle
                variant="minimal"
                onSelect={() => onUiClick?.('select')}
              />
            </div>
          </div>
        ) : (
          /* Framed Game Overlay Panels */
          <div
            key={activePanel}
            role="region"
            aria-label={PANEL_TITLES[activePanel]}
            className={`ivoice-panel-enter relative flex w-full flex-col ${
              activePanel === 'episodes'
                ? 'flex-1 justify-between gap-4 py-1 sm:gap-6 sm:py-2'
                : activePanel === 'create' || activePanel === 'options'
                  ? 'my-auto mx-auto max-w-4xl gap-5 rounded-[2px] border border-border bg-card/96 p-5 sm:p-7'
                  : 'my-auto mx-auto max-w-xl gap-5 rounded-[2px] border border-border bg-card/96 p-5 sm:p-7'
            }`}
          >
            {activePanel !== 'episodes' && <CornerBrackets />}

            {activePanel === 'episodes' ? (
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/50 pb-3">
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleClosePanel}
                    className="min-h-[44px] px-2 text-xs text-muted-foreground hover:text-foreground"
                  >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    กลับ
                  </Button>
                  <h2 className="font-serif text-lg font-semibold tracking-tight text-foreground sm:text-xl">
                    เรื่องทั้งหมดและตัวอย่าง
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-1 sm:gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-expanded={showGenerator}
                    onClick={() => {
                      onUiClick?.('select');
                      setShowGenerator((v) => !v);
                    }}
                    className="min-h-[44px] text-xs text-foreground hover:text-white"
                  >
                    {showGenerator ? (
                      <Minus className="h-4 w-4 text-accent" aria-hidden="true" />
                    ) : (
                      <Plus className="h-4 w-4 text-accent" aria-hidden="true" />
                    )}
                    สร้างตอนใหม่ตามใจคุณ
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label="ส่งออกตลับ (.json)"
                    onClick={handleExportCartridge}
                    className="min-h-[44px] text-xs text-muted-foreground hover:text-foreground"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    ส่งออก
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label="นำเข้าตลับ (.json)"
                    onClick={() => importInputRef.current?.click()}
                    className="min-h-[44px] text-xs text-muted-foreground hover:text-foreground"
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    นำเข้า
                  </Button>
                  <input
                    ref={importInputRef}
                    type="file"
                    accept=".json,application/json"
                    onChange={(e) => void handleImportCartridgeFile(e)}
                    className="hidden"
                    aria-label="นำเข้าไฟล์ตลับเรื่อง JSON"
                  />
                </div>
              </div>
            ) : activePanel !== 'options' ? (
              <div className="flex items-center justify-between border-b border-border/70 pb-3">
                <h2 className="font-serif text-xl font-semibold tracking-wide text-foreground sm:text-2xl">
                  {PANEL_TITLES[activePanel]}
                </h2>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleClosePanel}
                  className="min-h-[44px] text-xs text-muted-foreground hover:text-foreground"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  กลับ
                </Button>
              </div>
            ) : null}

            {/* EPISODES / TAPE ARCHIVE PANEL */}
            {activePanel === 'episodes' && (
              <div className="flex flex-col gap-5 sm:gap-6">
                <div className="flex max-w-xl flex-col gap-3">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs text-muted-foreground tabular-nums">
                    <span>{blueprint.openingTurn.clockTime}</span>
                    {blueprint.theme && (
                      <span>{STORY_THEME_LABELS[blueprint.theme]}</span>
                    )}
                    <EndingsProgress
                      storyId={blueprint.id}
                      endingIds={blueprint.endings.map((e) => e.id)}
                    />
                  </div>

                  <h3 className="font-serif text-3xl font-semibold leading-tight tracking-wide text-foreground sm:text-5xl">
                    {blueprint.title}
                  </h3>

                  <p className="line-clamp-2 max-w-lg text-sm leading-relaxed text-[#d0cabf] sm:text-base">
                    {blueprint.premise}
                  </p>

                  <div className="flex flex-col gap-2.5 pt-1 sm:flex-row">
                    {savedRun ? (
                      <>
                        <Button
                          type="button"
                          variant="default"
                          className="h-12 min-h-[48px] flex-1 sm:max-w-[220px]"
                          onClick={() => {
                            onUiClick?.('select');
                            onResume(savedRun, blueprint);
                          }}
                        >
                          เล่นต่อ ({savedRun.gameState.clockTime})
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          className="h-12 min-h-[48px] flex-1 sm:max-w-[200px]"
                          onClick={() => {
                            onUiClick?.('select');
                            onNewGame(blueprint);
                          }}
                        >
                          เริ่มเรื่องใหม่
                        </Button>
                      </>
                    ) : (
                      <Button
                        type="button"
                        variant="default"
                        className="h-12 min-h-[48px] w-full sm:w-auto sm:min-w-[220px]"
                        onClick={() => {
                          onUiClick?.('select');
                          onNewGame(blueprint);
                        }}
                      >
                        เริ่มเล่นเรื่องนี้
                      </Button>
                    )}
                  </div>

                  {cartridgeNotice && (
                    <p
                      role="status"
                      className={`text-xs ${
                        cartridgeNotice.tone === 'error'
                          ? 'text-red-400'
                          : 'text-foreground'
                      }`}
                    >
                      {cartridgeNotice.text}
                    </p>
                  )}
                </div>

                <StorySelector
                  hideHeading
                  layout="strip"
                  stories={allSummaries}
                  selectedId={blueprint.id}
                  savedStoryIds={savedStoryIds}
                  customStoryIds={customStoryIds}
                  onSelect={handleStorySelect}
                  onHover={handleStoryHover}
                  onDeleteCustomStory={handleDeleteCustomStory}
                />

                {showGenerator && (
                  <div
                    ref={generatorContainerRef}
                    className="rounded-[2px] border border-border/80 bg-[#060607]/95 p-5"
                  >
                    <CustomEpisodeStudio
                      onGenerated={(bp) => {
                        setLocalStoryId(bp.id);
                        setStoredSelectedStory(bp.id);
                        ensureBackgroundLoaded(getStoryBackgroundImage(bp));
                      }}
                      onPlaySolo={(bp) => {
                        setLocalStoryId(bp.id);
                        setStoredSelectedStory(bp.id);
                        onNewGame(bp);
                      }}
                      onPlayCoop={
                        onOpenMultiplayer || onMultiplayer
                          ? (bp) => {
                              setLocalStoryId(bp.id);
                              setStoredSelectedStory(bp.id);
                              openMultiplayer(bp.id);
                            }
                          : undefined
                      }
                      onUnauthorized={() => setNeedsPasscode(true)}
                      onUiClick={onUiClick}
                    />
                  </div>
                )}

                <KeycapBar className="hidden border-t border-border/40 pt-3 sm:flex">
                  <KeycapHint keys="ESC" label="กลับหน้าหลัก" />
                </KeycapBar>
              </div>
            )}

            {/* CREATE CUSTOM STORY PANEL */}
            {activePanel === 'create' && (
              <>
                <CustomEpisodeStudio
                  onGenerated={(bp) => {
                    setLocalStoryId(bp.id);
                    setStoredSelectedStory(bp.id);
                    ensureBackgroundLoaded(getStoryBackgroundImage(bp));
                  }}
                  onPlaySolo={(bp) => {
                    setLocalStoryId(bp.id);
                    setStoredSelectedStory(bp.id);
                    onNewGame(bp);
                  }}
                  onPlayCoop={
                    onOpenMultiplayer || onMultiplayer
                      ? (bp) => {
                          setLocalStoryId(bp.id);
                          setStoredSelectedStory(bp.id);
                          openMultiplayer(bp.id);
                        }
                      : undefined
                  }
                  onUnauthorized={() => setNeedsPasscode(true)}
                  onUiClick={onUiClick}
                />
                <KeycapBar className="hidden border-t border-border/60 pt-3 sm:flex">
                  <KeycapHint keys="ESC" label="กลับหน้าหลัก" />
                </KeycapBar>
              </>
            )}

            {/* HOW TO PLAY PANEL */}
            {activePanel === 'howto' && (
              <div className="flex flex-col gap-4 text-xs">
                <ol className="flex flex-col gap-3">
                  <li className="border-l-2 border-border pl-3">
                    <p className="font-medium text-foreground">
                      1. ใส่หูฟังแล้วฟังเบาะแสจากเสียง
                    </p>
                    <p className="mt-1 leading-relaxed text-muted-foreground">
                      เกมออกแบบให้ฟังเสียงรอบทิศทางและโทนเสียงตัวละครเป็นหลัก
                      คำพูดขัดกันและเสียงพื้นหลังคือเบาะแสจริง
                    </p>
                  </li>
                  <li className="border-l-2 border-border pl-3">
                    <p className="font-medium text-foreground">
                      2. โต้ตอบได้อิสระ — ไม่บังคับตามตัวเลือก
                    </p>
                    <p className="mt-1 leading-relaxed text-muted-foreground">
                      กดเลือกแนวทางที่แนะนำ หรือกดไมค์พูด/พิมพ์ทำอะไรนอกกรอบก็ได้
                      AI จะจำลองผลลัพธ์จริงพร้อมราคา
                    </p>
                  </li>
                  <li className="border-l-2 border-border pl-3">
                    <p className="font-medium text-foreground">
                      3. แข่งกับเวลา 15 นาที เพื่อปลดล็อกฉากจบ
                    </p>
                    <p className="mt-1 leading-relaxed text-muted-foreground">
                      แต่ละตอนมีหลายฉากจบ เปิดดูเป้าหมาย ของติดตัว
                      และเบาะแสที่พบได้ตลอดระหว่างเล่น
                    </p>
                  </li>
                </ol>

                <div className="border-t border-border pt-3">
                  <p className="mb-2 font-medium text-foreground">
                    ปุ่มลัดบนคอมพิวเตอร์
                  </p>
                  <div className="grid grid-cols-2 gap-2 text-muted-foreground">
                    <KeycapHint keys="1–3" label="เลือกตัวเลือก" />
                    <KeycapHint keys="Space" label="กดค้างพูด" />
                    <KeycapHint keys="N" label="เปิด/ปิดบันทึก" />
                    <KeycapHint keys="M" label="ปิด/เปิดเสียง" />
                  </div>
                </div>

                <KeycapBar className="hidden border-t border-border/60 pt-3 sm:flex">
                  <KeycapHint keys="ESC" label="กลับหน้าหลัก" />
                </KeycapBar>
              </div>
            )}

            {/* OPTIONS PANEL (Alan Wake II + Hollow Knight Split-Pane) */}
            {activePanel === 'options' && (
              <GameOptionsPanel
                options={options}
                micSupported={micSupported}
                onVolumeSlider={handleVolumeSlider}
                onToggleMenuAmbience={(next) => {
                  onUiClick?.('select');
                  updateGameOptions({ menuAmbience: next });
                  ambienceStartedRef.current = next;
                  onMenuAmbienceToggle?.(next);
                }}
                onToggleVhs={(next) => {
                  onUiClick?.('select');
                  updateGameOptions({ vhsEffects: next });
                }}
                onToggleDriving={(next) => {
                  onUiClick?.('select');
                  updateGameOptions({ defaultDrivingMode: next });
                }}
                onToggleVoiceOnly={(next) => {
                  onUiClick?.('select');
                  updateGameOptions({ voiceOnlyMode: next });
                }}
                onClose={handleClosePanel}
                onUiClick={onUiClick}
              />
            )}

            {/* CREDITS PANEL */}
            {activePanel === 'credits' && (
              <div className="flex flex-col gap-4 py-1">
                <div className="border-l-2 border-accent pl-3">
                  <span className="font-mono text-xs tracking-wider text-muted-foreground uppercase">
                    Created By
                  </span>
                  <p className="mt-1 font-serif text-xl font-semibold text-foreground">
                    Hamster Hub
                  </p>
                </div>

                <div className="flex flex-col gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
                  <p className="font-medium text-foreground">
                    iVoice · เกมระทึกขวัญเชิงเสียงภาษาไทย
                  </p>
                  <p>
                    Voice-First Interactive Horror · 1st-Person Co-op &amp;
                    Hands-Free Driving Experience
                  </p>
                </div>

                <KeycapBar className="hidden border-t border-border/60 pt-3 sm:flex">
                  <KeycapHint keys="ESC" label="กลับหน้าหลัก" />
                </KeycapBar>
              </div>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
