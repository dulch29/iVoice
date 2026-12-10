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
  Car,
  Code2,
  Download,
  Headphones,
  Mic,
  MicOff,
  Minus,
  Play,
  Plus,
  Upload,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { PasscodePrompt } from '@/components/PasscodePrompt';
import { StorySelector } from '@/components/StorySelector';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  parseCartridgeJson,
  serializeCartridgeJson,
} from '@/lib/sdk/protocol';
import { clearStoredPasscode, getApiHeaders } from '@/lib/security/client-auth';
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

type MenuPanel = null | 'episodes' | 'mode' | 'howto' | 'options' | 'credits';

const PANEL_TITLES: Record<Exclude<MenuPanel, null>, string> = {
  episodes: 'เลือกตอน (Episodes)',
  mode: 'โหมดการเล่น (Mode)',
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

interface SpeechRecLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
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
  const [customPrompt, setCustomPrompt] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [isListeningPrompt, setIsListeningPrompt] = useState(false);
  const [genError, setGenError] = useState('');
  const [cartridgeNotice, setCartridgeNotice] = useState<{
    tone: 'ok' | 'error';
    text: string;
  } | null>(null);
  const [needsPasscode, setNeedsPasscode] = useState(false);
  const [loadedBackgrounds, setLoadedBackgrounds] = useState<string[]>([
    DEFAULT_MENU_BACKGROUND,
  ]);
  const recognitionRef = useRef<SpeechRecLike | null>(null);
  const generateAbortRef = useRef<AbortController | null>(null);
  const generatorFormRef = useRef<HTMLFormElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const ambienceStartedRef = useRef(false);

  const [prevInitialStoryId, setPrevInitialStoryId] = useState(initialStoryId);
  if (prevInitialStoryId !== initialStoryId) {
    setPrevInitialStoryId(initialStoryId);
    setSelectedId(initialStoryId);
  }

  useEffect(() => {
    if (showGenerator) {
      generatorFormRef.current?.scrollIntoView({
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

  const cancelInFlightGeneration = useCallback(() => {
    if (generateAbortRef.current) {
      generateAbortRef.current.abort();
      generateAbortRef.current = null;
    }
    setIsGenerating(false);
  }, []);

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

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
      generateAbortRef.current?.abort();
    };
  }, []);

  // Press Escape to return to main menu
  useEffect(() => {
    if (!activePanel) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !needsPasscode) {
        onUiClick?.('back');
        cancelInFlightGeneration();
        setActivePanel(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePanel, needsPasscode, onUiClick, cancelInFlightGeneration]);

  const micSupported = useSyncExternalStore(
    () => () => {},
    () => 'SpeechRecognition' in window || 'webkitSpeechRecognition' in window,
    () => false
  );

  const allSummaries = useMemo<StorySummary[]>(() => {
    const customSummaries: StorySummary[] = customStories.map((story) => ({
      id: story.id,
      title: story.title,
      subtitle: story.subtitle,
      theme: story.theme,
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
    activePanel === 'episodes' || activePanel === 'mode'
      ? getStoryBackgroundImage(blueprint)
      : getStoryBackgroundImage(blueprint) || DEFAULT_MENU_BACKGROUND;

  const ensureBackgroundLoaded = useCallback((bgUrl: string) => {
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

  const handleToggleVoicePrompt = () => {
    onUiClick?.('select');
    if (isListeningPrompt) {
      recognitionRef.current?.stop();
      setIsListeningPrompt(false);
      return;
    }

    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecLike })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecLike })
        .webkitSpeechRecognition;
    if (!SpeechRec) return;

    const rec = new SpeechRec();
    rec.lang = 'th-TH';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event) => {
      const spoken = event.results?.[0]?.[0]?.transcript;
      if (spoken) {
        setCustomPrompt(spoken);
      }
      setIsListeningPrompt(false);
    };
    rec.onerror = () => setIsListeningPrompt(false);
    rec.onend = () => setIsListeningPrompt(false);

    recognitionRef.current = rec;
    setIsListeningPrompt(true);
    try {
      rec.start();
    } catch {
      setIsListeningPrompt(false);
    }
  };

  const handleGenerateEpisode = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = customPrompt.trim();
    if (trimmed.length < 2 || isGenerating) return;

    generateAbortRef.current?.abort();
    const controller = new AbortController();
    generateAbortRef.current = controller;

    setGenError('');
    setIsGenerating(true);

    try {
      const res = await fetch('/api/story/generate', {
        method: 'POST',
        headers: getApiHeaders(),
        body: JSON.stringify({ prompt: trimmed }),
        signal: controller.signal,
      });

      if (controller.signal.aborted) return;

      if (res.status === 401) {
        clearStoredPasscode();
        setNeedsPasscode(true);
        setIsGenerating(false);
        return;
      }

      const data = (await res.json()) as {
        blueprint?: StoryBlueprint;
        mode?: 'gemini' | 'demo';
        error?: string;
      };

      if (controller.signal.aborted) return;

      if (!res.ok || !data.blueprint) {
        setGenError(data.error || 'ไม่สามารถสร้างเรื่องใหม่ได้');
        setIsGenerating(false);
        return;
      }

      saveCustomStory(data.blueprint);
      setSelectedId(data.blueprint.id);
      setIsGenerating(false);
      if (data.mode === 'demo') {
        // AI was unavailable: let the player decide before starting a bland template tape
        setCartridgeNotice({
          tone: 'error',
          text: 'ตอนนี้ AI ไม่พร้อม เลยได้ตอนจากแม่แบบพื้นฐานแทน (เนื้อเรื่องจะเรียบกว่าปกติ) · กด “เริ่มฟังเทป” เพื่อเล่น หรือลองสร้างใหม่ภายหลัง',
        });
        return;
      }
      onNewGame(data.blueprint);
    } catch (err) {
      if (
        controller.signal.aborted ||
        (err instanceof Error && err.name === 'AbortError')
      ) {
        return;
      }
      setGenError('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ');
      setIsGenerating(false);
    } finally {
      if (generateAbortRef.current === controller) {
        generateAbortRef.current = null;
      }
    }
  };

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

  const menuItems: {
    id: Exclude<MenuPanel, null>;
    label: string;
    hint: string;
  }[] = [
    {
      id: 'episodes',
      label: 'Episodes',
      hint: `${allSummaries.length} ตลับเทป · สร้างตอนใหม่`,
    },
    {
      id: 'mode',
      label: 'Mode',
      hint: options.defaultDrivingMode
        ? 'ค่าเริ่มต้น: โหมดขับรถ · Solo / Co-op'
        : 'ค่าเริ่มต้น: Solo · Co-op / ขับรถ',
    },
    {
      id: 'howto',
      label: 'How to Play',
      hint: 'วิธีเล่น · ปุ่มลัด · ใส่หูฟัง',
    },
    {
      id: 'options',
      label: 'Options',
      hint: `ระดับเสียง ${Math.round(options.masterVolume * 100)}% · ภาพ VHS`,
    },
    {
      id: 'credits',
      label: 'Credits',
      hint: 'Hamster Hub',
    },
  ];

  const handleOpenPanel = (panel: Exclude<MenuPanel, null>) => {
    onUiClick?.('select');
    if (panel === 'episodes') {
      ensureBackgroundLoaded(getStoryBackgroundImage(blueprint));
    }
    setActivePanel(panel);
  };

  const handleClosePanel = () => {
    onUiClick?.('back');
    cancelInFlightGeneration();
    setActivePanel(null);
  };

  return (
    <main className="relative flex min-h-dvh flex-col justify-start gap-4 overflow-hidden bg-zinc-950 text-foreground md:justify-between md:gap-0">
      {/* Full-bleed dark VHS midnight backdrops — lazy-mounted for active/hovered episodes */}
      {visibleBackgrounds.map((bgUrl) => {
        const isActive = bgUrl === activeBackground;
        return (
          <div
            key={bgUrl}
            aria-hidden="true"
            className={`pointer-events-none fixed inset-0 bg-cover bg-center bg-no-repeat transition-opacity duration-700 ease-out motion-reduce:transition-none ${
              isActive ? 'opacity-100' : 'opacity-0'
            }`}
            style={{ backgroundImage: `url('${bgUrl}')` }}
          />
        );
      })}
      {/* Dark atmospheric vignette for razor-sharp text contrast */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-gradient-to-r from-zinc-950/90 via-zinc-950/65 to-zinc-950/90"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-gradient-to-t from-zinc-950 via-transparent to-zinc-950/80"
      />

      {/* Optional VHS CRT scanlines & top tracking strip */}
      {options.vhsEffects && (
        <>
          <div
            aria-hidden="true"
            className="ivoice-vhs-scanlines pointer-events-none fixed inset-0 z-10"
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
            if (customPrompt.trim().length >= 2) {
              void handleGenerateEpisode();
            }
          }}
          onCancel={() => setNeedsPasscode(false)}
        />
      )}

      {/* Top HUD Bar */}
      <header className="relative z-20 mx-auto flex w-full max-w-5xl items-center justify-between px-6 pt-6 sm:px-8">
        <div className="flex items-center gap-2 font-mono text-xs text-zinc-300">
          {activePanel !== null && (
            <>
              <span>
                {activePanel === 'episodes'
                  ? `iVoice · ${blueprint.openingTurn.clockTime}`
                  : 'iVoice'}
              </span>
              <span className="hidden text-muted-foreground sm:inline">·</span>
            </>
          )}
          <span className="hidden items-center gap-2 text-muted-foreground sm:inline-flex">
            <Headphones className="h-4 w-4" aria-hidden="true" />
            <span>แนะนำใส่หูฟัง</span>
          </span>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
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
            className="min-h-[44px] border border-border bg-zinc-950/85 font-mono text-xs text-zinc-200"
          >
            {options.menuAmbience ? (
              <Volume2 className="h-4 w-4 text-zinc-200" aria-hidden="true" />
            ) : (
              <VolumeX
                className="h-4 w-4 text-muted-foreground"
                aria-hidden="true"
              />
            )}
            <span className="hidden sm:inline">
              {options.menuAmbience ? 'เสียงบรรยากาศ' : 'ปิดเสียง'}
            </span>
          </Button>
        </div>
      </header>

      {/* Center Two-Column Stage */}
      <section className="relative z-20 mx-auto grid w-full max-w-5xl grid-cols-1 items-center gap-6 px-6 py-4 md:grid-cols-12 md:gap-8 md:py-8 sm:px-8">
        {/* Left Column: Brand Intro on Main Menu, Episode Preview in Episodes (compacted on mobile when panel is open) */}
        <div
          className={`flex-col gap-3 md:col-span-7 ${
            activePanel !== null ? 'hidden md:flex' : 'flex'
          }`}
        >
          <span className="font-mono text-xs tracking-[0.22em] text-zinc-300 uppercase">
            {activePanel === 'episodes' && blueprint.theme
              ? STORY_THEME_LABELS[blueprint.theme]
              : 'An Episodic Audio Horror'}
          </span>

          <h1 className="ivoice-title-crt text-5xl font-black tracking-tighter text-foreground sm:text-6xl md:text-7xl">
            iVoice
          </h1>

          <div
            key={activePanel === 'episodes' ? `ep-${blueprint.id}` : 'brand-intro'}
            className="ivoice-fade-in flex flex-col gap-2"
          >
            <p className="text-sm font-semibold tracking-wide text-red-400 sm:text-base">
              {activePanel === 'episodes'
                ? blueprint.title
                : 'ละครวิทยุสยองขวัญที่คุณกำหนดชะตาด้วยเสียง'}
            </p>

            <p className="max-w-md text-sm leading-relaxed text-zinc-300">
              {activePanel === 'episodes'
                ? blueprint.premise
                : 'สวมหูฟัง เปิดไมค์ แล้วก้าวเข้าไปอยู่ในเหตุการณ์จริง — ทุกคำพูด คำถาม และการตัดสินใจของคุณจะเปลี่ยนเรื่องราวสดๆ ในเวลา 15 นาที'}
            </p>

            {activePanel === 'episodes' && blueprint.goal && (
              <p className="mt-1 max-w-md border-l border-red-800/80 pl-3 text-xs leading-relaxed text-muted-foreground">
                <span className="font-medium text-zinc-200">เป้าหมาย: </span>
                {blueprint.goal}
              </p>
            )}
          </div>
        </div>

        {/* Right Column: Main Menu OR Active Sub-Panel */}
        <div className="md:col-span-5">
          {activePanel === null ? (
            <div
              key="menu-home"
              className="ivoice-panel-enter flex flex-col gap-6 md:pl-8"
            >
              {/* Direct Play / Continue Clarity Card */}
              <div className="flex flex-col gap-3 rounded-md border border-border bg-card/90 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">
                    ตอนที่เลือกอยู่
                  </span>
                  {savedRun && (
                    <Badge variant="crimson">
                      เล่นต่อ · {savedRun.gameState.clockTime}
                    </Badge>
                  )}
                </div>
                <p className="text-sm font-semibold text-foreground">
                  {blueprint.title}
                </p>
                <div className="flex flex-col gap-2 sm:flex-row">
                  {savedRun ? (
                    <>
                      <Button
                        type="button"
                        variant="default"
                        className="min-h-[44px] flex-1"
                        onClick={() => {
                          onUiClick?.('select');
                          onResume(savedRun, blueprint);
                        }}
                      >
                        <Play className="h-4 w-4" aria-hidden="true" />
                        เล่นต่อ
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        className="min-h-[44px] flex-1"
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
                      className="min-h-[44px] w-full"
                      onClick={() => {
                        onUiClick?.('select');
                        onNewGame(blueprint);
                      }}
                    >
                      <Play className="h-4 w-4" aria-hidden="true" />
                      เริ่มฟังเทป
                    </Button>
                  )}
                </div>
              </div>

              <nav
                aria-label="เมนูหลัก"
                className="flex flex-col items-start gap-2"
              >
                {menuItems.map((item) => {
                  const showContinue = item.id === 'episodes' && hasAnySavedRun;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseEnter={() => onUiClick?.('hover')}
                      onClick={() => handleOpenPanel(item.id)}
                      className={`group flex min-h-[44px] w-full cursor-pointer flex-col items-start rounded-r-md border-l-2 border-transparent py-2 pl-3 text-left transition-[transform,border-color,color] duration-150 ease-out hover:translate-x-1 hover:border-accent motion-reduce:transition-none motion-reduce:hover:translate-x-0 ${FOCUS_RING}`}
                    >
                      <span className="flex items-baseline gap-3">
                        <span className="text-2xl font-bold tracking-tight text-zinc-100 transition-colors duration-150 group-hover:text-white sm:text-3xl">
                          {item.label}
                        </span>
                        {showContinue && (
                          <span className="font-mono text-xs font-medium text-red-400">
                            เล่นต่อ
                          </span>
                        )}
                      </span>
                      <span className="text-xs text-muted-foreground transition-colors duration-150 group-hover:text-zinc-300">
                        {item.hint}
                      </span>
                    </button>
                  );
                })}
              </nav>
            </div>
          ) : (
            <div
              key={activePanel}
              role="region"
              aria-label={PANEL_TITLES[activePanel]}
              className="ivoice-panel-enter flex flex-col gap-4 rounded-md border border-border bg-card/95 p-4 sm:p-6"
            >
              <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
                <h2 className="text-lg font-semibold tracking-tight text-foreground">
                  {PANEL_TITLES[activePanel]}
                </h2>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleClosePanel}
                  className="min-h-[44px] text-xs text-muted-foreground"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  กลับ
                </Button>
              </div>

              {/* EPISODES PANEL */}
              {activePanel === 'episodes' && (
                <div className="flex flex-col gap-4">
                  {/* Long tape lists scroll inside the panel instead of pushing the page off-screen */}
                  <div className="-mr-1 max-h-[min(340px,36vh)] overflow-y-auto pr-1">
                    <StorySelector
                      stories={allSummaries}
                      selectedId={blueprint.id}
                      savedStoryIds={savedStoryIds}
                      customStoryIds={customStoryIds}
                      onSelect={handleStorySelect}
                      onHover={handleStoryHover}
                      onDeleteCustomStory={handleDeleteCustomStory}
                    />
                  </div>

                  {/* Mobile Synopsis Preview (visible only when left column is hidden on mobile) */}
                  <div className="rounded-md border border-border bg-zinc-950/80 p-3 md:hidden">
                    <p className="text-xs leading-relaxed text-zinc-300">
                      {blueprint.premise}
                    </p>
                    {blueprint.goal && (
                      <p className="mt-1.5 border-l border-red-800/80 pl-2 text-xs text-muted-foreground">
                        <span className="font-medium text-zinc-200">เป้าหมาย: </span>
                        {blueprint.goal}
                      </p>
                    )}
                  </div>

                  {/* Primary CTA placed below list for natural thumb reach */}
                  <div className="flex flex-col gap-2">
                    {savedRun ? (
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <Button
                          type="button"
                          variant="default"
                          className="min-h-[44px] flex-1"
                          onClick={() => {
                            onUiClick?.('select');
                            onResume(savedRun, blueprint);
                          }}
                        >
                          <Play className="h-4 w-4" aria-hidden="true" />
                          เล่นต่อ ({savedRun.gameState.clockTime})
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          className="min-h-[44px] flex-1"
                          onClick={() => {
                            onUiClick?.('select');
                            onNewGame(blueprint);
                          }}
                        >
                          เริ่มเรื่องใหม่
                        </Button>
                      </div>
                    ) : (
                      <Button
                        type="button"
                        variant="default"
                        className="min-h-[44px] w-full"
                        onClick={() => {
                          onUiClick?.('select');
                          onNewGame(blueprint);
                        }}
                      >
                        <Play className="h-4 w-4" aria-hidden="true" />
                        เริ่มฟังเทป
                      </Button>
                    )}
                  </div>

                  <div className="flex flex-col gap-2 border-t border-zinc-800 pt-3">
                    <button
                      type="button"
                      aria-expanded={showGenerator}
                      onClick={() => {
                        onUiClick?.('select');
                        setShowGenerator((v) => !v);
                      }}
                      className={`flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md px-2 text-left text-xs text-zinc-200 transition-colors duration-150 hover:bg-zinc-900 hover:text-white ${FOCUS_RING}`}
                    >
                      {showGenerator ? (
                        <Minus
                          className="h-4 w-4 text-red-500"
                          aria-hidden="true"
                        />
                      ) : (
                        <Plus
                          className="h-4 w-4 text-red-500"
                          aria-hidden="true"
                        />
                      )}
                      <span>สร้างตอนใหม่ตามใจคุณ</span>
                    </button>

                    {showGenerator && (
                      <form
                        ref={generatorFormRef}
                        onSubmit={(e) => void handleGenerateEpisode(e)}
                        className="ivoice-popover-enter flex flex-col gap-2 rounded border border-border bg-zinc-950 p-3"
                      >
                        <div className="flex items-center gap-2">
                          <Input
                            value={customPrompt}
                            onChange={(e) => {
                              setCustomPrompt(e.target.value);
                              if (genError) setGenError('');
                            }}
                            placeholder="เช่น คดีฆาตกรรมในบ้านพัก, ปล้นแผนพังผ่านวิทยุ, แก๊งล่าท้าผี..."
                            disabled={isGenerating}
                            aria-label="ธีมเรื่องใหม่"
                            className="min-h-[44px] border-zinc-800 bg-transparent text-xs"
                          />
                          {micSupported && (
                            <Button
                              type="button"
                              variant="secondary"
                              size="icon"
                              disabled={isGenerating}
                              onClick={handleToggleVoicePrompt}
                              aria-label="พูดธีมเรื่องใหม่"
                              aria-pressed={isListeningPrompt}
                              className="min-h-[44px] min-w-[44px] shrink-0"
                            >
                              {isListeningPrompt ? (
                                <MicOff
                                  className="h-4 w-4 text-red-400"
                                  aria-hidden="true"
                                />
                              ) : (
                                <Mic className="h-4 w-4" aria-hidden="true" />
                              )}
                            </Button>
                          )}
                        </div>
                        {genError && (
                          <p className="text-xs text-red-400">{genError}</p>
                        )}
                        <Button
                          type="submit"
                          variant="secondary"
                          size="sm"
                          className="min-h-[44px]"
                          disabled={
                            isGenerating || customPrompt.trim().length < 2
                          }
                        >
                          {isGenerating
                            ? 'กำลังอัดเทปเรื่องใหม่...'
                            : 'สร้างและเริ่มฟังเทป'}
                        </Button>
                      </form>
                    )}

                    {/* Story Cartridge JSON Export / Import */}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={handleExportCartridge}
                        className="min-h-[44px] flex-1 border border-border text-xs text-muted-foreground hover:text-foreground"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        ส่งออกตลับ (.json)
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => importInputRef.current?.click()}
                        className="min-h-[44px] flex-1 border border-border text-xs text-muted-foreground hover:text-foreground"
                      >
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                        นำเข้าตลับ (.json)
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
                    {cartridgeNotice && (
                      <p
                        role="status"
                        className={`text-xs ${
                          cartridgeNotice.tone === 'error'
                            ? 'text-red-400'
                            : 'text-emerald-400'
                        }`}
                      >
                        {cartridgeNotice.text}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* MODE PANEL */}
              {activePanel === 'mode' && (
                <div className="flex flex-col gap-3">
                  <button
                    type="button"
                    onMouseEnter={() => onUiClick?.('hover')}
                    onClick={() => {
                      onUiClick?.('select');
                      if (savedRun) {
                        onResume(savedRun, blueprint, { drivingMode: false });
                      } else {
                        onNewGame(blueprint, { drivingMode: false });
                      }
                    }}
                    className={`flex min-h-[44px] cursor-pointer flex-col gap-1 rounded-md border border-border bg-zinc-950/90 p-4 text-left transition-colors duration-150 hover:border-red-800 ${FOCUS_RING}`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                        <Headphones
                          className="h-4 w-4 text-muted-foreground"
                          aria-hidden="true"
                        />
                        Solo · เล่นคนเดียว
                      </span>
                      <Badge variant="muted">1P</Badge>
                    </div>
                    <span className="text-xs text-muted-foreground">
                      ฟังเทปและโต้ตอบกับตัวละครแบบ 1st-Person เต็มอารมณ์
                    </span>
                  </button>

                  <button
                    type="button"
                    onMouseEnter={() => onUiClick?.('hover')}
                    onClick={() => openMultiplayer(blueprint.id)}
                    className={`flex min-h-[44px] cursor-pointer flex-col gap-1 rounded-md border border-border bg-zinc-950/90 p-4 text-left transition-colors duration-150 hover:border-red-800 ${FOCUS_RING}`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                        <Users
                          className="h-4 w-4 text-muted-foreground"
                          aria-hidden="true"
                        />
                        Co-op · เล่นกับเพื่อน
                      </span>
                      <Badge variant="muted">2–4P</Badge>
                    </div>
                    <span className="text-xs text-muted-foreground">
                      สร้างห้องหรือใส่รหัส 4 ตัว ฟังเทปพร้อมกันแล้วให้ AI ร้อยเรียงการกระทำทุกคน
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={!micSupported}
                    aria-disabled={!micSupported}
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
                    className={`flex min-h-[44px] flex-col gap-1 rounded-md border border-border bg-zinc-950/90 p-4 text-left transition-colors duration-150 ${
                      micSupported
                        ? 'cursor-pointer hover:border-red-800'
                        : 'cursor-not-allowed opacity-50'
                    } ${FOCUS_RING}`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                        <Car
                          className="h-4 w-4 text-muted-foreground"
                          aria-hidden="true"
                        />
                        Driving Mode · โหมดขับรถ
                      </span>
                      <Badge variant="muted">
                        {micSupported ? 'Hands-Free' : 'ต้องใช้ไมค์'}
                      </Badge>
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {micSupported
                        ? 'หลับตาฟังหรือเล่นระหว่างเดินทาง แตะกลางจอเพื่อพูดได้เลย'
                        : 'เบราว์เซอร์นี้ไม่รองรับการสั่งงานด้วยเสียง (Web Speech) จึงไม่สามารถใช้โหมดขับรถได้'}
                    </span>
                  </button>
                </div>
              )}

              {/* HOW TO PLAY PANEL */}
              {activePanel === 'howto' && (
                <div className="flex flex-col gap-4 text-xs">
                  <ol className="flex flex-col gap-2.5">
                    <li className="rounded-md border border-border bg-zinc-950/90 p-3">
                      <p className="font-medium text-foreground">
                        1. ใส่หูฟังแล้วฟังเบาะแสจากเสียง
                      </p>
                      <p className="mt-1 leading-relaxed text-muted-foreground">
                        เกมออกแบบให้ฟังเสียงรอบทิศทางและโทนเสียงตัวละครเป็นหลัก
                        คำพูดขัดกันและเสียงพื้นหลังคือเบาะแสจริง
                      </p>
                    </li>
                    <li className="rounded-md border border-border bg-zinc-950/90 p-3">
                      <p className="font-medium text-foreground">
                        2. โต้ตอบได้อิสระ — ไม่บังคับตามตัวเลือก
                      </p>
                      <p className="mt-1 leading-relaxed text-muted-foreground">
                        กดเลือกแนวทางที่แนะนำ หรือกดไมค์พูด/พิมพ์ทำอะไรนอกกรอบก็ได้
                        (ซักถาม จับพิรุธ ตรวจของ หรือหนี) AI จะจำลองผลลัพธ์จริงพร้อมราคา
                      </p>
                    </li>
                    <li className="rounded-md border border-border bg-zinc-950/90 p-3">
                      <p className="font-medium text-foreground">
                        3. แข่งกับเวลา 15 นาที เพื่อปลดล็อกฉากจบ
                      </p>
                      <p className="mt-1 leading-relaxed text-muted-foreground">
                        แต่ละตอนมีหลายฉากจบ (True / Survival / Dark Twist / Secret)
                        เปิดปุ่ม “บันทึก” ดูเป้าหมาย ของติดตัว และเบาะแสที่พบได้ตลอด
                      </p>
                    </li>
                  </ol>

                  <div className="rounded-md border border-border bg-zinc-950/90 p-3">
                    <p className="mb-2 font-medium text-foreground">
                      ปุ่มลัดบนคอมพิวเตอร์
                    </p>
                    <div className="grid grid-cols-2 gap-2 text-muted-foreground">
                      <span>
                        <kbd className="rounded border border-zinc-700 bg-card px-1.5 py-0.5 font-mono text-zinc-200">
                          1–3
                        </kbd>{' '}
                        เลือกตัวเลือก
                      </span>
                      <span>
                        <kbd className="rounded border border-zinc-700 bg-card px-1.5 py-0.5 font-mono text-zinc-200">
                          Space
                        </kbd>{' '}
                        กดค้างพูด
                      </span>
                      <span>
                        <kbd className="rounded border border-zinc-700 bg-card px-1.5 py-0.5 font-mono text-zinc-200">
                          N
                        </kbd>{' '}
                        เปิด/ปิดบันทึก
                      </span>
                      <span>
                        <kbd className="rounded border border-zinc-700 bg-card px-1.5 py-0.5 font-mono text-zinc-200">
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
                        className="flex items-center gap-2 text-xs font-medium text-zinc-200"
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

                  <div className="flex items-center justify-between gap-3 border-t border-zinc-800 pt-3">
                    <div>
                      <p className="text-xs font-medium text-zinc-200">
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

                  <div className="flex items-center justify-between gap-3 border-t border-zinc-800 pt-3">
                    <div>
                      <p className="text-xs font-medium text-zinc-200">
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

                  <div className="flex items-center justify-between gap-3 border-t border-zinc-800 pt-3">
                    <div>
                      <p className="text-xs font-medium text-zinc-200">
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

                  <div className="flex items-center justify-between border-t border-zinc-800 pt-3 text-xs">
                    <span className="text-zinc-300">สถานะไมโครโฟน</span>
                    <span className="inline-flex items-center gap-2 text-muted-foreground">
                      <span
                        aria-hidden="true"
                        className={`h-2 w-2 rounded-full ${
                          micSupported ? 'bg-emerald-500' : 'bg-zinc-600'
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
                    <p className="mt-1 text-xl font-bold tracking-tight text-foreground">
                      Hamster Hub
                    </p>
                  </div>

                  <div className="flex flex-col gap-2 border-t border-zinc-800 pt-3 text-xs text-muted-foreground">
                    <p className="font-medium text-zinc-200">
                      iVoice · Episodic Thai Audio Horror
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
        </div>
      </section>

      {/* Bottom-Left Version & Footer Metadata */}
      <footer className="relative z-20 mx-auto flex w-full max-w-5xl flex-wrap items-end justify-between gap-3 px-6 pb-6 sm:px-8">
        <div className="flex flex-col gap-1">
          <span className="font-mono text-xs text-muted-foreground">v1.0</span>
          <p className="text-xs text-muted-foreground">
            Created by <span className="font-semibold text-zinc-200">Hamster Hub</span>
            <span className="hidden sm:inline">
              {' '}
              · กด <code className="font-mono text-zinc-300">Space</code> ค้างเพื่อพูดโต้ตอบในเกม
            </span>
          </p>
        </div>

        <Link
          href="/sdk"
          className={`inline-flex min-h-[44px] items-center gap-2 rounded-md border border-border bg-card/85 px-3 py-2 text-xs text-muted-foreground transition-colors duration-150 hover:border-zinc-700 hover:text-foreground ${FOCUS_RING}`}
        >
          <Code2 className="h-3.5 w-3.5 text-red-400" aria-hidden="true" />
          Plug-in Engine API (/sdk)
        </Link>
      </footer>
    </main>
  );
}
