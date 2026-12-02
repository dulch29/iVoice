'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  FastForward,
  Headphones,
  Mic,
  MicOff,
  RotateCcw,
  ScrollText,
  Send,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { WaveformVisualizer } from '@/components/WaveformVisualizer';
import { HorrorAudioEngine } from '@/lib/audio/soundscape';
import {
  CLUBROOM_404_BLUEPRINT,
  createInitialGameState,
} from '@/stories/clubroom-404';
import type {
  DirectorTurnResponse,
  GameState,
  NarrationSegment,
  SpeakerId,
  StoryChoice,
  VoiceProviderType,
} from '@/stories/types';

interface TranscriptItem {
  id: string;
  speakerLabel: string;
  text: string;
  isPlayer?: boolean;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

const SPEAKER_NAMES: Record<SpeakerId, string> = {
  narrator: 'ผู้บรรยาย',
  mint: 'มิ้นต์',
  knight: 'ไนท์',
  tape: 'เสียงจากเทป · พี่พราว',
};

export function GameStage() {
  const [started, setStarted] = useState(false);
  const [gameState, setGameState] = useState<GameState>(createInitialGameState);
  const [currentTurn, setCurrentTurn] = useState<DirectorTurnResponse>(
    CLUBROOM_404_BLUEPRINT.openingTurn
  );
  const [activeSegment, setActiveSegment] = useState<NarrationSegment | null>(
    null
  );
  const [isPlayingQueue, setIsPlayingQueue] = useState(false);
  const [isLoadingTurn, setIsLoadingTurn] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [showNotes, setShowNotes] = useState(false);
  const [transcript, setTranscript] = useState<TranscriptItem[]>([]);
  const [customInput, setCustomInput] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [voiceProvider, setVoiceProvider] =
    useState<VoiceProviderType>('browser');

  const micSupported = useSyncExternalStore(
    () => () => {},
    () => 'SpeechRecognition' in window || 'webkitSpeechRecognition' in window,
    () => false
  );

  const engineRef = useRef<HorrorAudioEngine | null>(null);
  const queueCancelledRef = useRef(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const ttsCacheRef = useRef<
    Map<
      string,
      { fallback?: boolean; audioBase64?: string; provider?: VoiceProviderType }
    >
  >(new Map());

  useEffect(() => {
    return () => {
      queueCancelledRef.current = true;
      engineRef.current?.dispose();
      recognitionRef.current?.stop();
    };
  }, []);

  const getWaveformData = useCallback(
    (target: Uint8Array<ArrayBuffer>) =>
      engineRef.current?.getWaveformData(target) ?? false,
    []
  );

  const ensureEngine = useCallback(async () => {
    if (!engineRef.current) {
      engineRef.current = new HorrorAudioEngine();
    }
    await engineRef.current.init();
    return engineRef.current;
  }, []);

  const playSegmentsQueue = useCallback(
    async (segments: NarrationSegment[]) => {
      const engine = await ensureEngine();
      queueCancelledRef.current = false;
      setIsPlayingQueue(true);

      type PrefetchedAudio = {
        fallback?: boolean;
        audioBase64?: string;
        provider?: VoiceProviderType;
      };

      const getCacheKey = (seg: NarrationSegment) =>
        `${seg.speaker}|${seg.mood}|${(seg.spokenText || seg.text).trim()}`;

      const fetchSegmentTts = (
        seg: NarrationSegment
      ): Promise<PrefetchedAudio> => {
        const key = getCacheKey(seg);
        const cached = ttsCacheRef.current.get(key);
        if (cached) {
          return Promise.resolve(cached);
        }
        return fetch('/api/voice/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: seg.text,
            spokenText: seg.spokenText,
            speaker: seg.speaker,
            mood: seg.mood,
            deliveryNote: seg.deliveryNote,
          }),
        })
          .then((res) => res.json() as Promise<PrefetchedAudio>)
          .then((data) => {
            if (!data.fallback && data.audioBase64) {
              ttsCacheRef.current.set(key, data);
            }
            return data;
          })
          .catch(() => ({ fallback: true, provider: 'browser' }));
      };

      let nextAudioPromise: Promise<PrefetchedAudio> | null =
        segments.length > 0 ? fetchSegmentTts(segments[0]) : null;

      for (let i = 0; i < segments.length; i++) {
        if (queueCancelledRef.current) break;
        const seg = segments[i];
        const currentAudioPromise = nextAudioPromise;
        nextAudioPromise =
          i + 1 < segments.length ? fetchSegmentTts(segments[i + 1]) : null;

        setActiveSegment(seg);
        setTranscript((prev) => [
          ...prev,
          {
            id: `${Date.now()}-${Math.random()}`,
            speakerLabel: SPEAKER_NAMES[seg.speaker],
            text: seg.text,
          },
        ]);

        if (seg.sfx && seg.sfx !== 'none') {
          engine.playSfx(seg.sfx);
        }

        const data = currentAudioPromise
          ? await currentAudioPromise
          : { fallback: true, provider: 'browser' as const };
        if (queueCancelledRef.current) break;

        if (data.provider) {
          setVoiceProvider(data.provider);
        }

        if (!data.fallback && data.audioBase64) {
          await engine.playAudioBase64(
            data.audioBase64,
            seg.speaker === 'tape',
            seg.speaker
          );
        } else {
          setVoiceProvider('browser');
          await engine.playBrowserTtsFallback(seg.text, seg.speaker, seg.mood);
        }

        if (queueCancelledRef.current) break;
        await new Promise((r) => setTimeout(r, seg.pauseMs));
      }

      setIsPlayingQueue(false);
    },
    [ensureEngine]
  );

  const handleStartGame = async () => {
    const freshState = createInitialGameState();
    setGameState(freshState);
    setCurrentTurn(CLUBROOM_404_BLUEPRINT.openingTurn);
    setTranscript([]);
    setStarted(true);

    const engine = await ensureEngine();
    engine.setTension(freshState.tension);
    await playSegmentsQueue(CLUBROOM_404_BLUEPRINT.openingTurn.segments);
  };

  const handleSkipAudio = () => {
    queueCancelledRef.current = true;
    engineRef.current?.stopSpeech();
    setIsPlayingQueue(false);
    const lastSeg =
      currentTurn.segments[currentTurn.segments.length - 1] || null;
    setActiveSegment(lastSeg);
  };

  const handleReplaySegment = async () => {
    if (!activeSegment || isPlayingQueue) return;
    await playSegmentsQueue([activeSegment]);
  };

  const handleToggleMute = () => {
    const next = !isMuted;
    setIsMuted(next);
    engineRef.current?.setMuted(next);
  };

  const submitDecision = useCallback(
    async (decisionText: string, choiceIndex?: number) => {
      const trimmed = decisionText.trim();
      if (!trimmed || isLoadingTurn || gameState.ended) return;

      queueCancelledRef.current = true;
      engineRef.current?.stopSpeech();
      engineRef.current?.playSfx('tape_click');
      setIsPlayingQueue(false);
      setCustomInput('');
      setIsLoadingTurn(true);

      setTranscript((prev) => [
        ...prev,
        {
          id: `player-${Date.now()}`,
          speakerLabel: 'คุณ',
          text: trimmed,
          isPlayer: true,
        },
      ]);

      try {
        const res = await fetch('/api/story/turn', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            storyId: gameState.storyId,
            playerInput: trimmed,
            choiceIndex,
            state: gameState,
          }),
        });

        const turn = (await res.json()) as DirectorTurnResponse;
        const nextTension = Math.max(
          0,
          Math.min(100, gameState.tension + (turn.tensionDelta || 0))
        );

        const mergedClues = Array.from(
          new Set([...gameState.cluesFound, ...(turn.newClues || [])])
        );

        const updatedState: GameState = {
          ...gameState,
          clockTime: turn.clockTime,
          currentBeat: turn.currentBeat,
          turnCount: gameState.turnCount + 1,
          tension: nextTension,
          trust: {
            mint: Math.max(
              0,
              Math.min(100, gameState.trust.mint + (turn.trustDelta?.mint || 0))
            ),
            knight: Math.max(
              0,
              Math.min(
                100,
                gameState.trust.knight + (turn.trustDelta?.knight || 0)
              )
            ),
          },
          cluesFound: mergedClues,
          history: [
            ...gameState.history,
            { role: 'user', summary: trimmed },
            {
              role: 'director',
              summary: turn.segments.map((s) => s.text).join(' '),
            },
          ],
          worldState: turn.worldState ?? gameState.worldState,
          inkStateJson: turn.inkStateJson ?? gameState.inkStateJson,
          ended: turn.ended,
          endingId: turn.endingId,
          endingTitle: turn.endingTitle,
          endingSummary: turn.endingSummary,
        };

        setGameState(updatedState);
        setCurrentTurn(turn);
        engineRef.current?.setTension(nextTension);
        setIsLoadingTurn(false);

        await playSegmentsQueue(turn.segments);
      } catch {
        setIsLoadingTurn(false);
      }
    },
    [gameState, isLoadingTurn, playSegmentsQueue]
  );

  const startListening = useCallback(() => {
    if (!micSupported || isLoadingTurn || isListening) return;

    // Immediately silence AI speech and duck ambient rain so mic stays clean
    queueCancelledRef.current = true;
    engineRef.current?.stopSpeech();
    engineRef.current?.setSpeaking(true);
    setIsPlayingQueue(false);

    const SpeechRec =
      (
        window as unknown as {
          SpeechRecognition?: new () => SpeechRecognitionLike;
          webkitSpeechRecognition?: new () => SpeechRecognitionLike;
        }
      ).SpeechRecognition ||
      (
        window as unknown as {
          webkitSpeechRecognition?: new () => SpeechRecognitionLike;
        }
      ).webkitSpeechRecognition;

    if (!SpeechRec) return;

    const rec = new SpeechRec();
    rec.lang = 'th-TH';
    rec.interimResults = false;
    rec.maxAlternatives = 1;

    rec.onresult = (event) => {
      const spoken = event.results?.[0]?.[0]?.transcript;
      if (spoken) {
        setIsListening(false);
        engineRef.current?.setSpeaking(false);
        void submitDecision(spoken);
      }
    };
    rec.onerror = () => {
      setIsListening(false);
      engineRef.current?.setSpeaking(false);
    };
    rec.onend = () => {
      setIsListening(false);
      engineRef.current?.setSpeaking(false);
    };

    recognitionRef.current = rec;
    setIsListening(true);
    rec.start();
  }, [micSupported, isLoadingTurn, isListening, submitDecision]);

  const stopListening = useCallback(() => {
    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      engineRef.current?.setSpeaking(false);
    }
  }, [isListening]);

  const handleToggleMic = useCallback(() => {
    if (isListening) {
      stopListening();
    } else {
      startListening();
    }
  }, [isListening, startListening, stopListening]);

  // Spacebar Push-to-Talk when not typing in an input
  useEffect(() => {
    if (!started || gameState.ended || !micSupported) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      e.preventDefault();
      startListening();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      e.preventDefault();
      stopListening();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [started, gameState.ended, micSupported, startListening, stopListening]);

  if (!started) {
    return (
      <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6 py-12">
        <section className="flex flex-col gap-6">
          <div className="flex items-center gap-3 font-mono text-xs text-muted-foreground">
            <span className="h-1.5 w-1.5 rounded-full bg-red-700" />
            <span>23:45 · PROJECT IVOICE</span>
          </div>

          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground md:text-3xl">
              {CLUBROOM_404_BLUEPRINT.title}
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-zinc-400">
              {CLUBROOM_404_BLUEPRINT.premise}
            </p>
          </div>

          <div className="flex flex-col gap-4 border-t border-zinc-900 pt-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Headphones className="h-4 w-4 text-zinc-500" aria-hidden="true" />
              <span>ใส่หูฟังและใช้เสียงพูดโต้ตอบได้</span>
            </div>
            <Button variant="default" size="lg" onClick={handleStartGame}>
              เริ่มฟังเทป
            </Button>
          </div>
        </section>
      </main>
    );
  }

  const isTapeSpeaking = activeSegment?.speaker === 'tape';

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-between px-6 py-6">
      {/* Minimal Hairline Top Bar */}
      <header className="flex items-center justify-between border-b border-zinc-900 pb-3">
        <div className="flex items-center gap-3">
          <span
            className={`h-1.5 w-1.5 rounded-full transition-colors duration-150 ${
              isListening || (isPlayingQueue && isTapeSpeaking)
                ? 'bg-red-600'
                : 'bg-zinc-700'
            }`}
          />
          <span className="font-mono text-sm text-zinc-200">
            {gameState.clockTime}
          </span>
          <span className="text-xs text-muted-foreground">
            {gameState.worldState.locationLabel}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowNotes((v) => !v)}
            aria-label="Toggle notes and transcript"
            className="text-xs text-muted-foreground"
          >
            <ScrollText className="h-3.5 w-3.5" />
            {gameState.cluesFound.length > 0 && (
              <span className="font-mono">{gameState.cluesFound.length}</span>
            )}
          </Button>

          <Button
            variant="ghost"
            size="icon"
            onClick={handleToggleMute}
            aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
          >
            {isMuted ? (
              <VolumeX className="h-4 w-4 text-red-400" />
            ) : (
              <Volume2 className="h-4 w-4 text-muted-foreground" />
            )}
          </Button>
        </div>
      </header>

      {/* Collapsible Notes / Clues & Transcript Drawer */}
      {showNotes && (
        <section className="my-4 border-b border-zinc-900 pb-4 text-xs">
          {gameState.worldState.inventory.length > 0 && (
            <div className="mb-3">
              <div className="mb-1 font-medium text-zinc-300">ของติดตัว</div>
              <div className="text-zinc-400">
                {gameState.worldState.inventory.join(' · ')}
              </div>
            </div>
          )}
          {gameState.worldState.activeThreads.length > 0 && (
            <div className="mb-3">
              <div className="mb-1.5 font-medium text-zinc-300">
                สถานการณ์ปัจจุบัน
              </div>
              <ul className="flex flex-col gap-1 text-zinc-400">
                {gameState.worldState.activeThreads.map((thread, idx) => (
                  <li key={idx}>• {thread}</li>
                ))}
              </ul>
            </div>
          )}
          {gameState.cluesFound.length > 0 && (
            <div className="mb-3">
              <div className="mb-1.5 font-medium text-zinc-300">เบาะแสที่พบ</div>
              <ul className="flex flex-col gap-1 text-zinc-400">
                {gameState.cluesFound.map((clue, idx) => (
                  <li key={idx}>• {clue}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="max-h-36 overflow-y-auto">
            <div className="mb-1.5 font-medium text-zinc-300">บันทึกเสียง</div>
            <div className="flex flex-col gap-1.5">
              {transcript.map((item) => (
                <div key={item.id} className="leading-relaxed">
                  <span
                    className={
                      item.isPlayer
                        ? 'font-medium text-red-400'
                        : 'font-medium text-zinc-300'
                    }
                  >
                    {item.speakerLabel}:{' '}
                  </span>
                  <span className="text-zinc-500">{item.text}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Frameless Center Voice Stage */}
      <section className="my-auto flex flex-col items-center gap-6 py-8 text-center">
        <div className="flex items-center gap-2 text-xs tracking-wide">
          <span
            className={
              isTapeSpeaking
                ? 'font-medium text-red-400'
                : 'text-muted-foreground'
            }
          >
            {activeSegment
              ? SPEAKER_NAMES[activeSegment.speaker]
              : 'กำลังรอฟัง...'}
          </span>
        </div>

        <WaveformVisualizer
          getWaveformData={getWaveformData}
          isSpeaking={isPlayingQueue}
          isListening={isListening}
          isTape={isTapeSpeaking}
          tension={gameState.tension}
        />

        <div className="min-h-20 max-w-lg">
          {isLoadingTurn ? (
            <p className="text-sm text-muted-foreground">
              เสียงฝนข้างนอกดังขึ้น...
            </p>
          ) : activeSegment ? (
            <p className="text-lg leading-relaxed text-zinc-100 md:text-xl">
              {activeSegment.text}
            </p>
          ) : null}
        </div>

        <div className="h-8">
          {isPlayingQueue ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={handleSkipAudio}
              className="text-xs text-muted-foreground"
            >
              <FastForward className="h-3.5 w-3.5" />
              ข้ามเสียง
            </Button>
          ) : (
            activeSegment && (
              <Button
                variant="ghost"
                size="sm"
                onClick={handleReplaySegment}
                className="text-xs text-muted-foreground"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                ฟังซ้ำ
              </Button>
            )
          )}
        </div>
      </section>

      {/* Voice-First Interaction Footer */}
      <footer className="border-t border-zinc-900 pt-5">
        {gameState.ended ? (
          <div className="flex flex-col items-center gap-4 py-2 text-center">
            <span className="font-mono text-xs text-red-400">00:00 น.</span>
            <h2 className="text-xl font-semibold tracking-tight text-foreground">
              {gameState.endingTitle}
            </h2>
            <p className="max-w-md text-sm leading-relaxed text-zinc-400">
              {gameState.endingSummary}
            </p>
            <Button
              variant="default"
              className="mt-2"
              onClick={handleStartGame}
            >
              เล่นใหม่อีกครั้ง
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            {/* Primary Voice + Text Input */}
            <div className="flex flex-col gap-3">
              {micSupported && (
                <Button
                  type="button"
                  variant={isListening ? 'default' : 'secondary'}
                  size="lg"
                  onClick={handleToggleMic}
                  disabled={isLoadingTurn}
                  className={
                    isListening
                      ? 'w-full border-red-700 bg-red-950/50 text-red-200 hover:bg-red-950/70'
                      : 'w-full border-zinc-800 bg-card text-zinc-100 hover:border-zinc-700'
                  }
                >
                  {isListening ? (
                    <>
                      <MicOff className="h-4 w-4 text-red-400" />
                      กำลังฟังเสียงของคุณ... (กดเพื่อหยุด)
                    </>
                  ) : (
                    <>
                      <Mic className="h-4 w-4" />
                      กดเพื่อพูดโต้ตอบ (หรือกด Space ค้าง)
                    </>
                  )}
                </Button>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void submitDecision(customInput);
                }}
                className="flex items-center gap-2"
              >
                <Input
                  value={customInput}
                  onChange={(e) => setCustomInput(e.target.value)}
                  placeholder="หรือพิมพ์สิ่งที่คุณจะพูด / ทำ..."
                  disabled={isLoadingTurn}
                  aria-label="Custom decision input"
                  className="border-zinc-800 bg-transparent text-sm"
                />
                <Button
                  type="submit"
                  variant="secondary"
                  size="icon"
                  disabled={isLoadingTurn || !customInput.trim()}
                  aria-label="Send decision"
                >
                  <Send className="h-4 w-4" />
                </Button>
              </form>
            </div>

            {/* Quiet Secondary Choices */}
            {currentTurn.choices.length > 0 && (
              <div className="flex flex-col gap-2">
                <span className="text-xs text-zinc-600">หรือเลือกแนวทาง</span>
                <div className="flex flex-col gap-1.5">
                  {currentTurn.choices.map(
                    (choice: StoryChoice, index: number) => (
                      <button
                        key={choice.id}
                        type="button"
                        disabled={isLoadingTurn}
                        onClick={() => void submitDecision(choice.label, index)}
                        className="cursor-pointer border-l border-zinc-800 py-1 pl-3 text-left text-xs text-zinc-400 transition-colors duration-150 hover:border-red-800 hover:text-zinc-100 disabled:pointer-events-none disabled:opacity-40"
                      >
                        {choice.label}
                      </button>
                    )
                  )}
                </div>
              </div>
            )}

            {voiceProvider === 'browser' && (
              <p className="text-center text-xs text-zinc-600">
                กำลังใช้เสียง Browser — ใส่ <code className="text-zinc-400">ELEVENLABS_API_KEY</code> ใน <code className="text-zinc-400">.env.local</code> เพื่อเปิดเสียงพากย์ AI
              </p>
            )}
          </div>
        )}
      </footer>
    </main>
  );
}
