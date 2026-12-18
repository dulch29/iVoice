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
  Download,
  Headphones,
  Minus,
  Plus,
  SlidersHorizontal,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { CustomEpisodeStudio } from '@/components/CustomEpisodeStudio';
import { EndingsProgress } from '@/components/EndingsProgress';
import { PasscodePrompt } from '@/components/PasscodePrompt';
import { VisualModeToggle } from '@/components/stage/VisualModeToggle';
import { StorySelector } from '@/components/StorySelector';
import { isVoiceInputSupported } from '@/components/stage/useVoiceInput';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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

function OptionSwitch({
  checked,
  disabled = false,
  ariaLabel,
  onToggle,
}: {
  checked: boolean;
  disabled?: boolean;
  ariaLabel: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onToggle}
      className={`inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-end disabled:pointer-events-none disabled:opacity-40 ${
        disabled ? 'cursor-not-allowed' : 'cursor-pointer'
      } ${FOCUS_RING} rounded-md`}
    >
      <span
        className={`relative inline-flex h-6 w-11 items-center rounded-full border transition-colors duration-150 ${
          checked
            ? 'border-red-800 bg-accent'
            : 'border-zinc-700 bg-zinc-900'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 rounded-full bg-zinc-100 transition-transform duration-150 ease-out ${
            checked ? 'translate-x-5' : 'translate-x-1'
          }`}
        />
      </span>
    </button>
  );
}

export interface StartScreenProps {
  initialStoryId: string;
  onNewGame: (blueprint: StoryBlueprint, opts?: { drivingMode?: boolean }) => void;
  onResume: (
    run: SavedRun,
    blueprint: StoryBlueprint,
    opts?: { drivingMode?: boolean }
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
  const [selectedId, setSelectedId] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = window.sessionStorage.getItem('ivoice_selected_story_id');
        if (saved && getStoryById(saved)) return saved;
      } catch {
        // ignore storage errors
      }
    }
    return initialStoryId;
  });
  const [activePanel, setActivePanel] = useState<MenuPanel>(null);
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
  const ambienceStartedRef = useRef(false);

  const [prevInitialStoryId, setPrevInitialStoryId] = useState(initialStoryId);
  if (prevInitialStoryId !== initialStoryId) {
    setPrevInitialStoryId(initialStoryId);
    setSelectedId(initialStoryId);
  }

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
      setSelectedId(storyId);
      if (typeof window !== 'undefined') {
        try {
          window.sessionStorage.setItem('ivoice_selected_story_id', storyId);
        } catch {
          // ignore storage errors
        }
      }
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
        setSelectedId(BUILTIN_SUMMARIES[0]?.id ?? Object.values(STORIES)[0].id);
      }
    },
    [selectedId, onUiClick]
  );

  const handleExportCartridge = () => {
    onUiClick?.('select');
    // Built-in episodes ship without their twists; player-made tapes export in full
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
        setSelectedId(existing.id);
        setCartridgeNotice({
          tone: 'ok',
          text: `ตลับ “${existing.title}” มีอยู่แล้ว เลือกให้แล้ว (ไม่ได้นำเข้าซ้ำ)`,
        });
        return;
      }
      saveCustomStory(parsed.blueprint);
      setSelectedId(parsed.blueprint.id);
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

  return (
    <main className="relative flex min-h-dvh flex-col justify-between overflow-hidden bg-background text-foreground">
      {/* Atmospheric key art shown in Episodes showcase or Create Story backdrop; Home stays clean Obsidian Studio */}
      {activePanel !== null &&
        visibleBackgrounds.map((bgUrl) => {
          const isActive = bgUrl === activeBackground;
          return (
            <div
              key={bgUrl}
              aria-hidden="true"
              className={`pointer-events-none fixed inset-0 bg-cover bg-center bg-no-repeat transition-opacity duration-500 [transition-timing-function:var(--ease-out)] motion-reduce:transition-none ${
                isActive
                  ? activePanel === 'create'
                    ? 'opacity-30'
                    : 'opacity-100'
                  : 'opacity-0'
              }`}
              style={{ backgroundImage: `url('${bgUrl}')` }}
            />
          );
        })}
      {activePanel === null ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(255,255,255,0.025) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.025) 1px, transparent 1px)',
            backgroundSize: '36px 36px',
          }}
        />
      ) : (
        <div
          aria-hidden="true"
          className={`pointer-events-none fixed inset-0 transition-opacity duration-500 ${
            activePanel === 'episodes'
              ? 'bg-gradient-to-t from-[#09090B]/96 via-[#09090B]/50 to-[#09090B]/55 md:bg-[linear-gradient(90deg,rgba(9,9,11,0.90)_0%,rgba(9,9,11,0.48)_48%,rgba(9,9,11,0.16)_100%)]'
              : 'bg-[#09090B]/82'
          }`}
        />
      )}

      {/* Optional VHS CRT scanlines & top tracking strip (disabled on Custom Story art to keep it crisp) */}
      {options.vhsEffects && activeBackground !== DEFAULT_CUSTOM_BACKGROUND && (
        <>
          <div
            aria-hidden="true"
            className="ivoice-vhs-scanlines pointer-events-none fixed inset-0 z-10 opacity-35"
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

      {/* Studio Top Chrome */}
      <header className="relative z-20 mx-auto flex w-full max-w-7xl items-center justify-between px-5 pt-5 sm:px-10 sm:pt-7">
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <span
            aria-hidden="true"
            className="h-2 w-2 shrink-0 rounded-full bg-accent"
          />
          <span className="font-semibold tracking-tight text-foreground">
            iVoice Studio
          </span>
          <span className="hidden items-center gap-1.5 border-l border-border pl-3 sm:inline-flex">
            <Headphones className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
            <span>แนะนำใส่หูฟัง</span>
          </span>
        </div>

        <div className="flex items-center gap-1">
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
            className="min-h-[44px] min-w-[44px] text-muted-foreground hover:bg-white/5 hover:text-foreground"
          >
            {options.menuAmbience ? (
              <Volume2 className="h-4 w-4 text-foreground" aria-hidden="true" />
            ) : (
              <VolumeX className="h-4 w-4" aria-hidden="true" />
            )}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => handleOpenPanel('options')}
            aria-label="ตั้งค่า (Options)"
            className="min-h-[44px] min-w-[44px] text-muted-foreground hover:bg-white/5 hover:text-foreground"
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </header>

      {/* Main Content Area: Creative Story Hub OR Overlay */}
      <section
        className={`relative z-20 mx-auto flex w-full max-w-7xl flex-1 flex-col justify-between px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-10 sm:pb-8 ${
          activePanel === 'episodes' ? 'pt-2 sm:pt-4' : 'pt-6 sm:pt-10'
        }`}
      >
        {activePanel === null ? (
          <div
            key="menu-home"
            className="ivoice-panel-enter my-auto flex w-full flex-col gap-8"
          >
            {/* Hollywood Creative Story Hub: 12-Col Full-Width Split */}
            <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-center lg:gap-12">
              <div className="flex flex-col gap-6 lg:col-span-7">
                <div className="flex flex-col gap-3">
                  <h1 className="font-serif text-4xl font-bold leading-[1.08] tracking-tight text-foreground sm:text-5xl lg:text-6xl">
                    สร้างเรื่องราวของคุณ
                  </h1>
                  <p className="max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
                    พิมพ์พล็อตที่อยากเล่นได้ทุกแนว — แฟนตาซี รักวุ่น ดราม่า หรือกาวสุดขีด
                    แล้วพากย์สดไปด้วยกัน 1–6 คน
                  </p>
                </div>

                {/* Primary Studio Actions */}
                <nav
                  aria-label="เมนูหลัก"
                  className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center"
                >
                  <Button
                    type="button"
                    variant="default"
                    aria-label="สร้างเรื่องราวของคุณ (Custom Story)"
                    onMouseEnter={() => onUiClick?.('hover')}
                    onClick={() => handleOpenPanel('create')}
                    className="h-12 min-h-[48px] px-6 text-base"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>สร้างเรื่องราวของคุณ</span>
                  </Button>

                  <Button
                    type="button"
                    variant="secondary"
                    aria-label="เล่นกับเพื่อน (Co-op)"
                    onMouseEnter={() => onUiClick?.('hover')}
                    onClick={() => openMultiplayer(blueprint.id)}
                    className="h-12 min-h-[48px] px-5 text-base"
                  >
                    <span>เล่นกับเพื่อน</span>
                    <Badge variant="spotlight" className="font-mono">
                      2–6 คน
                    </Badge>
                  </Button>

                  <Button
                    type="button"
                    variant="ghost"
                    aria-label="ตอนตัวอย่าง (Episodes)"
                    onMouseEnter={() => onUiClick?.('hover')}
                    onClick={() => handleOpenPanel('episodes')}
                    className="h-12 min-h-[48px] px-4 text-sm text-muted-foreground hover:text-foreground"
                  >
                    <span>เรื่องทั้งหมด</span>
                    {hasAnySavedRun && !savedRun && (
                      <Badge variant="spotlight" className="ml-1">
                        มีเซฟค้าง
                      </Badge>
                    )}
                  </Button>
                </nav>
              </div>

              {/* Right-Side Active Story Premiere Card */}
              <div className="lg:col-span-5">
                <div className="overflow-hidden rounded-[2px] border border-border bg-card">
                  <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2">
                    <span className="font-mono text-xs tracking-[0.12em] text-muted-foreground tabular-nums">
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
                    className="ivoice-fade-in flex flex-col"
                  >
                    <div
                      aria-hidden="true"
                      className="aspect-[16/9] w-full border-b border-border bg-[#09090B] bg-cover bg-center"
                      style={{
                        backgroundImage: `url('${getStoryBackgroundImage(blueprint) || DEFAULT_MENU_BACKGROUND}')`,
                      }}
                    />

                    <div className="flex flex-col gap-3 p-4 sm:p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-base font-semibold text-foreground sm:text-lg">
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
                      <p className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">
                        {blueprint.premise}
                      </p>
                      <div className="flex flex-wrap items-center gap-2.5 pt-1">
                        {savedRun ? (
                          <>
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              aria-label="เล่นต่อ"
                              onMouseEnter={() => onUiClick?.('hover')}
                              onClick={() => {
                                onUiClick?.('select');
                                onResume(savedRun, blueprint);
                              }}
                              className="min-h-[44px] px-4"
                            >
                              <span>เล่นต่อ</span>
                              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                                {savedRun.gameState.clockTime}
                              </span>
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onMouseEnter={() => onUiClick?.('hover')}
                              onClick={() => {
                                onUiClick?.('select');
                                onNewGame(blueprint);
                              }}
                              className="min-h-[44px] px-3 text-xs text-muted-foreground hover:text-foreground"
                            >
                              เริ่มเรื่องใหม่
                            </Button>
                          </>
                        ) : (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onMouseEnter={() => onUiClick?.('hover')}
                            onClick={() => {
                              onUiClick?.('select');
                              onNewGame(blueprint);
                            }}
                            className="min-h-[44px] px-4"
                          >
                            เริ่มเล่น
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Full-Width Footer Bar */}
            <div className="flex flex-col-reverse gap-1 border-t border-border pt-3 sm:flex-row sm:items-center sm:justify-between">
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
          /* Noir Overlay Panels (Open Full-Bleed Cinema Showcase for Episodes, Centered Modals for Others) */
          <div
            key={activePanel}
            role="region"
            aria-label={PANEL_TITLES[activePanel]}
            className={`ivoice-panel-enter flex w-full flex-col ${
              activePanel === 'episodes'
                ? 'flex-1 justify-between gap-4 py-1 sm:gap-6 sm:py-2'
                : activePanel === 'create'
                  ? 'my-auto mx-auto max-w-4xl gap-5 rounded-[2px] border border-border bg-card/95 p-5 sm:p-7'
                  : 'my-auto mx-auto max-w-xl gap-5 rounded-[2px] border border-border bg-card/95 p-5 sm:p-7'
            }`}
          >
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
            ) : (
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
            )}

            {/* EPISODES / TAPE ARCHIVE PANEL — Full-Bleed Hero + Horizontal Poster Strip */}
            {activePanel === 'episodes' && (
              <div className="flex flex-col gap-5 sm:gap-6">
                {/* Selected Episode Hero (Left-Aligned above Poster Strip) */}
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

                {/* Bottom Horizontal 16:9 Poster Strip */}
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
                        setSelectedId(bp.id);
                        ensureBackgroundLoaded(getStoryBackgroundImage(bp));
                      }}
                      onPlaySolo={(bp) => {
                        setSelectedId(bp.id);
                        onNewGame(bp);
                      }}
                      onPlayCoop={
                        onOpenMultiplayer || onMultiplayer
                          ? (bp) => {
                              setSelectedId(bp.id);
                              openMultiplayer(bp.id);
                            }
                          : undefined
                      }
                      onUnauthorized={() => setNeedsPasscode(true)}
                      onUiClick={onUiClick}
                    />
                  </div>
                )}
              </div>
            )}

            {/* CREATE CUSTOM STORY PANEL */}
            {activePanel === 'create' && (
              <CustomEpisodeStudio
                onGenerated={(bp) => {
                  setSelectedId(bp.id);
                  ensureBackgroundLoaded(getStoryBackgroundImage(bp));
                }}
                onPlaySolo={(bp) => {
                  setSelectedId(bp.id);
                  onNewGame(bp);
                }}
                onPlayCoop={
                  onOpenMultiplayer || onMultiplayer
                    ? (bp) => {
                        setSelectedId(bp.id);
                        openMultiplayer(bp.id);
                      }
                    : undefined
                }
                onUnauthorized={() => setNeedsPasscode(true)}
                onUiClick={onUiClick}
              />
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
                    <span>
                      <kbd className="rounded-[2px] border border-border bg-card px-1.5 py-0.5 font-mono text-foreground">
                        1–3
                      </kbd>{' '}
                      เลือกตัวเลือก
                    </span>
                    <span>
                      <kbd className="rounded-[2px] border border-border bg-card px-1.5 py-0.5 font-mono text-foreground">
                        Space
                      </kbd>{' '}
                      กดค้างพูด
                    </span>
                    <span>
                      <kbd className="rounded-[2px] border border-border bg-card px-1.5 py-0.5 font-mono text-foreground">
                        N
                      </kbd>{' '}
                      เปิด/ปิดบันทึก
                    </span>
                    <span>
                      <kbd className="rounded-[2px] border border-border bg-card px-1.5 py-0.5 font-mono text-foreground">
                        M
                      </kbd>{' '}
                      ปิด/เปิดเสียง
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* OPTIONS PANEL */}
            {activePanel === 'options' && (
              <div className="flex flex-col gap-4 text-sm">
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="opt-volume"
                      className="flex items-center gap-2 text-xs font-medium text-foreground"
                    >
                      <Volume2
                        className="h-4 w-4 text-muted-foreground"
                        aria-hidden="true"
                      />
                      ระดับเสียงหลัก (Master Volume)
                    </label>
                    <span className="font-mono text-xs text-muted-foreground">
                      {Math.round(options.masterVolume * 100)}%
                    </span>
                  </div>
                  <input
                    id="opt-volume"
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(options.masterVolume * 100)}
                    onChange={(e) =>
                      handleVolumeSlider(Number(e.target.value) / 100)
                    }
                    aria-label="ระดับเสียงหลัก"
                    className={`ivoice-range w-full cursor-pointer ${FOCUS_RING}`}
                  />
                </div>

                <VisualModeToggle
                  label="โหมดการแสดงผล"
                  description="เลือกฟังเสียงล้วนแบบมืดสนิท หรือเปิดภาพฉากพร้อมแผนที่ย่อ"
                  onSelect={() => onUiClick?.('select')}
                  className="border-t border-border pt-3"
                />

                <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
                  <div>
                    <p className="text-xs font-medium text-foreground">
                      เสียงบรรยากาศหน้าเมนู
                    </p>
                    <p className="text-xs text-muted-foreground">
                      เสียงฝนคลอเบาๆ และเสียงคลิกเทป
                    </p>
                  </div>
                  <OptionSwitch
                    checked={options.menuAmbience}
                    ariaLabel="สลับเสียงบรรยากาศหน้าเมนู"
                    onToggle={() => {
                      onUiClick?.('select');
                      const next = !options.menuAmbience;
                      updateGameOptions({ menuAmbience: next });
                      ambienceStartedRef.current = next;
                      onMenuAmbienceToggle?.(next);
                    }}
                  />
                </div>

                <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
                  <div>
                    <p className="text-xs font-medium text-foreground">
                      เอฟเฟกต์ภาพ VHS / Scanlines
                    </p>
                    <p className="text-xs text-muted-foreground">
                      เส้นสแกนไลน์และแถบเทปด้านบน
                    </p>
                  </div>
                  <OptionSwitch
                    checked={options.vhsEffects}
                    ariaLabel="สลับเอฟเฟกต์ภาพ VHS"
                    onToggle={() => {
                      onUiClick?.('select');
                      updateGameOptions({ vhsEffects: !options.vhsEffects });
                    }}
                  />
                </div>

                <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
                  <div>
                    <p className="text-xs font-medium text-foreground">
                      เปิดโหมดขับรถอัตโนมัติ
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {micSupported
                        ? 'เริ่มเล่นแบบแฮนด์ฟรีทุกครั้งในโหมด Solo'
                        : 'ต้องใช้เบราว์เซอร์ที่รองรับไมโครโฟน (Web Speech)'}
                    </p>
                  </div>
                  <OptionSwitch
                    checked={options.defaultDrivingMode}
                    disabled={!micSupported}
                    ariaLabel="สลับเปิดโหมดขับรถอัตโนมัติ"
                    onToggle={() => {
                      onUiClick?.('select');
                      updateGameOptions({
                        defaultDrivingMode: !options.defaultDrivingMode,
                      });
                    }}
                  />
                </div>

                <div className="flex items-center justify-between border-t border-border pt-3 text-xs">
                  <span className="text-foreground">สถานะไมโครโฟน</span>
                  <span className="inline-flex items-center gap-2 text-muted-foreground">
                    <span
                      aria-hidden="true"
                      className={`h-2 w-2 rounded-full ${
                        micSupported ? 'bg-foreground' : 'bg-zinc-600'
                      }`}
                    />
                    {micSupported
                      ? 'พร้อมใช้งาน (Web Speech)'
                      : 'ไม่รองรับ (ใช้พิมพ์ได้)'}
                  </span>
                </div>
              </div>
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
              </div>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
