'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Headphones, Mic, MicOff, Plus, Users } from 'lucide-react';
import { PasscodePrompt } from '@/components/PasscodePrompt';
import { StorySelector } from '@/components/StorySelector';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { clearStoredPasscode, getApiHeaders } from '@/lib/security/client-auth';
import {
  saveCustomStory,
  useCustomStories,
  useSavedRun,
  type SavedRun,
} from '@/lib/storage/progress';
import {
  getStoryById,
  listStorySummaries,
  STORIES,
  type StorySummary,
} from '@/stories/registry';
import type { StoryBlueprint } from '@/stories/types';

const BUILTIN_SUMMARIES = listStorySummaries();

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

export function StartScreen({
  initialStoryId,
  onNewGame,
  onResume,
  onMultiplayer,
}: {
  initialStoryId: string;
  onNewGame: (blueprint: StoryBlueprint) => void;
  onResume: (run: SavedRun, blueprint: StoryBlueprint) => void;
  onMultiplayer: () => void;
}) {
  const customStories = useCustomStories();
  const [selectedId, setSelectedId] = useState(initialStoryId);
  const [showGenerator, setShowGenerator] = useState(false);
  const [customPrompt, setCustomPrompt] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [isListeningPrompt, setIsListeningPrompt] = useState(false);
  const [genError, setGenError] = useState('');
  const [needsPasscode, setNeedsPasscode] = useState(false);
  const recognitionRef = useRef<SpeechRecLike | null>(null);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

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
      endingIds: story.endings.map((e) => e.id),
    }));
    return [...BUILTIN_SUMMARIES, ...customSummaries];
  }, [customStories]);

  const blueprint = useMemo(() => {
    return (
      getStoryById(selectedId) ??
      customStories.find((s) => s.id === selectedId) ??
      Object.values(STORIES)[0]
    );
  }, [selectedId, customStories]);

  const savedRun = useSavedRun(blueprint.id);

  const handleToggleVoicePrompt = () => {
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
    rec.start();
  };

  const handleGenerateEpisode = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = customPrompt.trim();
    if (trimmed.length < 2 || isGenerating) return;

    setGenError('');
    setIsGenerating(true);

    try {
      const res = await fetch('/api/story/generate', {
        method: 'POST',
        headers: getApiHeaders(),
        body: JSON.stringify({ prompt: trimmed }),
      });

      if (res.status === 401) {
        clearStoredPasscode();
        setNeedsPasscode(true);
        setIsGenerating(false);
        return;
      }

      const data = (await res.json()) as {
        blueprint?: StoryBlueprint;
        error?: string;
      };

      if (!res.ok || !data.blueprint) {
        setGenError(data.error || 'ไม่สามารถสร้างเรื่องใหม่ได้');
        setIsGenerating(false);
        return;
      }

      saveCustomStory(data.blueprint);
      setSelectedId(data.blueprint.id);
      setIsGenerating(false);
      onNewGame(data.blueprint);
    } catch {
      setGenError('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ');
      setIsGenerating(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6 py-12">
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

      <section className="flex flex-col gap-6">
        <div className="flex items-center gap-3 font-mono text-xs text-muted-foreground">
          <span className="h-1.5 w-1.5 rounded-full bg-red-700" />
          <span>{blueprint.openingTurn.clockTime} · PROJECT IVOICE</span>
        </div>

        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground md:text-3xl">
            {blueprint.title}
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-zinc-400">
            {blueprint.premise}
          </p>
        </div>

        <div className="flex flex-col gap-5 border-t border-zinc-900 pt-6">
          <StorySelector
            stories={allSummaries}
            selectedId={blueprint.id}
            onSelect={setSelectedId}
          />

          <div className="flex flex-col gap-3">
            <button
              type="button"
              onClick={() => setShowGenerator((v) => !v)}
              className="flex cursor-pointer items-center gap-2 text-left text-xs text-zinc-400 transition-colors duration-150 hover:text-zinc-200"
            >
              <Plus className="h-3.5 w-3.5 text-red-500" aria-hidden="true" />
              <span>สร้างเรื่องใหม่ตามใจคุณ (สุ่มเรื่องใหม่ตอนเบื่อ)</span>
            </button>

            {showGenerator && (
              <form
                onSubmit={(e) => void handleGenerateEpisode(e)}
                className="flex flex-col gap-2 rounded-md border border-border bg-card p-3"
              >
                <div className="flex items-center gap-2">
                  <Input
                    value={customPrompt}
                    onChange={(e) => {
                      setCustomPrompt(e.target.value);
                      if (genError) setGenError('');
                    }}
                    placeholder="เช่น โรงพยาบาลร้างต่างจังหวัด, ติดลิฟต์คนเดียว..."
                    disabled={isGenerating}
                    aria-label="ธีมเรื่องใหม่"
                    className="h-9 border-zinc-800 bg-transparent text-xs"
                  />
                  {micSupported && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="icon"
                      disabled={isGenerating}
                      onClick={handleToggleVoicePrompt}
                      aria-label="พูดธีมเรื่องใหม่"
                      className="h-9 w-9 shrink-0"
                    >
                      {isListeningPrompt ? (
                        <MicOff className="h-3.5 w-3.5 text-red-400" />
                      ) : (
                        <Mic className="h-3.5 w-3.5" />
                      )}
                    </Button>
                  )}
                </div>

                {genError && <p className="text-xs text-red-400">{genError}</p>}

                <Button
                  type="submit"
                  variant="secondary"
                  size="sm"
                  disabled={isGenerating || customPrompt.trim().length < 2}
                >
                  {isGenerating ? 'กำลังอัดเทปเรื่องใหม่...' : 'สร้างและเริ่มฟังเทป'}
                </Button>
              </form>
            )}
          </div>

          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Headphones className="h-4 w-4 text-zinc-500" aria-hidden="true" />
            <span>ใส่หูฟังและใช้เสียงพูดโต้ตอบได้</span>
          </div>

          {savedRun ? (
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button
                variant="default"
                size="lg"
                className="flex-1"
                onClick={() => onResume(savedRun, blueprint)}
              >
                เล่นต่อ ({savedRun.gameState.clockTime})
              </Button>
              <Button
                variant="secondary"
                size="lg"
                className="flex-1"
                onClick={() => onNewGame(blueprint)}
              >
                เริ่มเรื่องใหม่
              </Button>
            </div>
          ) : (
            <Button variant="default" size="lg" onClick={() => onNewGame(blueprint)}>
              เริ่มฟังเทป
            </Button>
          )}

          <Button
            type="button"
            variant="secondary"
            size="default"
            onClick={onMultiplayer}
            className="w-full"
          >
            <Users className="h-4 w-4 text-zinc-400" />
            เล่นกับเพื่อน (2–4 คน)
          </Button>
        </div>
      </section>
    </main>
  );
}
