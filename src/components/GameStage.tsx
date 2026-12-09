'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from 'react';
import {
  ArrowLeft,
  Car,
  FastForward,
  Mic,
  MicOff,
  RotateCcw,
  ScrollText,
  Send,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { CaseTapeSummary } from '@/components/CaseTapeSummary';
import { EndingsProgress } from '@/components/EndingsProgress';
import { MultiplayerLobby } from '@/components/MultiplayerLobby';
import { MultiplayerStage } from '@/components/MultiplayerStage';
import { PasscodePrompt } from '@/components/PasscodePrompt';
import { StartScreen } from '@/components/StartScreen';
import { TurnProcessingBeat } from '@/components/TurnProcessingBeat';
import { TypewriterSubtitle } from '@/components/TypewriterSubtitle';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { WaveformVisualizer } from '@/components/WaveformVisualizer';
import { HorrorAudioEngine } from '@/lib/audio/soundscape';
import type { RoomPublicView } from '@/lib/multiplayer/types';
import { clearStoredPasscode, getApiHeaders } from '@/lib/security/client-auth';
import { buildShareText, copyText } from '@/lib/share';
import { getGameOptions, useGameOptions } from '@/lib/storage/options';
import {
  clearSavedRun,
  getCustomStoryById,
  saveRun,
  unlockEnding,
  type SavedRun,
  type TranscriptItem,
} from '@/lib/storage/progress';
import {
  CLUBROOM_404_BLUEPRINT,
  createInitialGameState,
} from '@/stories/clubroom-404';
import { getStoryById } from '@/stories/registry';
import { createGameState } from '@/stories/state';
import type {
  DirectorTurnResponse,
  GameState,
  NarrationSegment,
  SpeakerId,
  StoryBlueprint,
  StoryChoice,
  VoiceProviderType,
} from '@/stories/types';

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
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
}

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
}

const MAX_INPUT_LENGTH = 500;
// Sound effect leads the voice line slightly, but only starts once the voice is ready
const SFX_LEAD_MS = 400;
const IMPACT_SFX = new Set([
  'power_out',
  'knock',
  'heartbeat_spike',
  'brakes_screech',
  'whisper_sting',
  'door_lock',
]);

function formatSpeakerLabel(
  blueprint: StoryBlueprint,
  speaker: SpeakerId
): string {
  return blueprint.cast[speaker].name.replace(/\s*\((.+)\)$/, ' · $1');
}

function makeTranscriptItem(
  blueprint: StoryBlueprint,
  seg: NarrationSegment
): TranscriptItem {
  return {
    id: `${Date.now()}-${Math.random()}`,
    speakerLabel: formatSpeakerLabel(blueprint, seg.speaker),
    text: seg.text,
  };
}

export function GameStage() {
  const [started, setStarted] = useState(false);
  const [mpMode, setMpMode] = useState<'none' | 'lobby' | 'stage'>('none');
  const [mpInitialCode, setMpInitialCode] = useState('');
  const [mpSession, setMpSession] = useState<{
    room: RoomPublicView;
    playerId: string;
  } | null>(null);
  const [activeBlueprint, setActiveBlueprint] = useState<StoryBlueprint>(
    CLUBROOM_404_BLUEPRINT
  );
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
  const [clueFlash, setClueFlash] = useState(false);
  const [latestClueToast, setLatestClueToast] = useState<string | null>(null);
  const [crisisSecondsLeft, setCrisisSecondsLeft] = useState<number | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const [drivingMode, setDrivingMode] = useState(false);
  const [drivingPaused, setDrivingPaused] = useState(false);
  const [needsPasscode, setNeedsPasscode] = useState(false);
  const [turnError, setTurnError] = useState('');
  const [micError, setMicError] = useState('');
  const [noThaiVoice, setNoThaiVoice] = useState(false);
  const [peakTension, setPeakTension] = useState(25);
  const [impactFlash, setImpactFlash] = useState(false);
  const [skippedCurrent, setSkippedCurrent] = useState(false);
  const gameOptions = useGameOptions();
  const impactTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const micSupported = useSyncExternalStore(
    () => () => {},
    () => 'SpeechRecognition' in window || 'webkitSpeechRecognition' in window,
    () => false
  );

  const blueprint =
    getStoryById(gameState.storyId) ?? activeBlueprint ?? CLUBROOM_404_BLUEPRINT;

  const engineRef = useRef<HorrorAudioEngine | null>(null);
  // Every playback queue takes a number; bumping it makes all older queues stop for good
  const queueRunRef = useRef(0);
  // Bumped when a game starts/resumes/exits so late turn responses can be ignored
  const sessionRef = useRef(0);
  // Lines of the running queue that are not in the transcript yet (skipped or interrupted)
  const pendingTranscriptRef = useRef<{
    blueprint: StoryBlueprint | null;
    segments: NarrationSegment[];
  }>({ blueprint: null, segments: [] });
  const notesBoxRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const clueFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clueToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shareTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoListenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoListenDelayRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);

  const drivingModeRef = useRef(drivingMode);
  const drivingPausedRef = useRef(drivingPaused);
  const gameEndedRef = useRef(gameState.ended);
  const activeSegmentRef = useRef(activeSegment);
  const blueprintRef = useRef(blueprint);
  const isPlayingQueueRef = useRef(isPlayingQueue);
  const isLoadingTurnRef = useRef(isLoadingTurn);
  const speechReceivedRef = useRef(false);
  const isAutoSessionRef = useRef(false);
  const consecutiveSilentTimeoutsRef = useRef(0);

  useEffect(() => {
    drivingModeRef.current = drivingMode;
  }, [drivingMode]);

  useEffect(() => {
    drivingPausedRef.current = drivingPaused;
  }, [drivingPaused]);

  useEffect(() => {
    gameEndedRef.current = gameState.ended;
  }, [gameState.ended]);

  useEffect(() => {
    activeSegmentRef.current = activeSegment;
  }, [activeSegment]);

  useEffect(() => {
    blueprintRef.current = blueprint;
  }, [blueprint]);

  useEffect(() => {
    isPlayingQueueRef.current = isPlayingQueue;
  }, [isPlayingQueue]);

  useEffect(() => {
    isLoadingTurnRef.current = isLoadingTurn;
  }, [isLoadingTurn]);

  const ttsCacheRef = useRef<
    Map<
      string,
      { fallback?: boolean; audioBase64?: string; provider?: VoiceProviderType }
    >
  >(new Map());

  const clearAutoListenTimers = useCallback(() => {
    if (autoListenTimerRef.current) {
      clearTimeout(autoListenTimerRef.current);
      autoListenTimerRef.current = null;
    }
    if (autoListenDelayRef.current) {
      clearTimeout(autoListenDelayRef.current);
      autoListenDelayRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      queueRunRef.current += 1;
      clearAutoListenTimers();
      engineRef.current?.dispose();
      recognitionRef.current?.stop();
      void wakeLockRef.current?.release().catch(() => {});
      if (clueFlashTimerRef.current) clearTimeout(clueFlashTimerRef.current);
      if (clueToastTimerRef.current) clearTimeout(clueToastTimerRef.current);
      if (shareTimerRef.current) clearTimeout(shareTimerRef.current);
      if (impactTimerRef.current) clearTimeout(impactTimerRef.current);
    };
  }, [clearAutoListenTimers]);

  const triggerHorrorImpact = useCallback(() => {
    if (!getGameOptions().vhsEffects) return;
    setImpactFlash(true);
    if (impactTimerRef.current) clearTimeout(impactTimerRef.current);
    impactTimerRef.current = setTimeout(() => setImpactFlash(false), 210);
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate([50, 35, 90]);
      } catch {
        // ignore vibration permission failures
      }
    }
  }, []);

  // Screen Wake Lock while Driving Mode is active
  useEffect(() => {
    if (!started || !drivingMode || gameState.ended) {
      if (wakeLockRef.current && !wakeLockRef.current.released) {
        void wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
      return;
    }

    const requestWakeLock = async () => {
      const nav = navigator as unknown as {
        wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
      };
      if (!nav.wakeLock) return;
      try {
        wakeLockRef.current = await nav.wakeLock.request('screen');
      } catch {
        // Wake Lock not permitted or unsupported on this device
      }
    };

    void requestWakeLock();

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void requestWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (wakeLockRef.current && !wakeLockRef.current.released) {
        void wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
    };
  }, [started, drivingMode, gameState.ended]);

  const getWaveformData = useCallback(
    (target: Uint8Array<ArrayBuffer>) =>
      engineRef.current?.getWaveformData(target) ?? false,
    []
  );

  const ensureEngine = useCallback(async () => {
    if (!engineRef.current) {
      engineRef.current = new HorrorAudioEngine();
    }
    engineRef.current.setMasterVolume(getGameOptions().masterVolume);
    await engineRef.current.init();
    return engineRef.current;
  }, []);

  const startListeningRef = useRef<
    (opts?: { autoTimeoutMs?: number; isAuto?: boolean }) => void
  >(() => {});

  const takePendingTranscript = useCallback((): TranscriptItem[] => {
    const { blueprint: pendingBlueprint, segments } = pendingTranscriptRef.current;
    pendingTranscriptRef.current = { blueprint: pendingBlueprint, segments: [] };
    if (!pendingBlueprint) return [];
    return segments.map((seg) => makeTranscriptItem(pendingBlueprint, seg));
  }, []);

  // Stops whatever is playing and keeps the lines that were never reached in the transcript
  const interruptQueue = useCallback(() => {
    const unheard = takePendingTranscript();
    queueRunRef.current += 1;
    if (unheard.length > 0) {
      setTranscript((prev) => [...prev, ...unheard]);
    }
  }, [takePendingTranscript]);

  const playSegmentsQueue = useCallback(
    async (
      segments: NarrationSegment[],
      storyBlueprint: StoryBlueprint,
      options?: { record?: boolean }
    ) => {
      const runId = ++queueRunRef.current;
      const isStale = () => queueRunRef.current !== runId;
      const record = options?.record ?? true;

      const engine = await ensureEngine();
      if (isStale()) return;
      clearAutoListenTimers();
      isPlayingQueueRef.current = true;
      setIsPlayingQueue(true);
      if (record) {
        pendingTranscriptRef.current = {
          blueprint: storyBlueprint,
          segments: [...segments],
        };
      }

      type PrefetchedAudio = {
        fallback?: boolean;
        audioBase64?: string;
        audioUrl?: string;
        provider?: VoiceProviderType;
      };

      const getCacheKey = (seg: NarrationSegment) =>
        `${storyBlueprint.id}|${seg.speaker}|${seg.mood}|${(seg.spokenText || seg.text).trim()}`;

      const fetchSegmentTts = (
        seg: NarrationSegment
      ): Promise<PrefetchedAudio> => {
        if (seg.audioUrl) {
          return Promise.resolve({
            fallback: false,
            audioUrl: seg.audioUrl,
            provider: 'edge',
          });
        }
        const key = getCacheKey(seg);
        const cached = ttsCacheRef.current.get(key);
        if (cached) {
          return Promise.resolve(cached);
        }
        const castMember = storyBlueprint.cast[seg.speaker];
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 22000);
        return fetch('/api/voice/tts', {
          method: 'POST',
          headers: getApiHeaders(),
          signal: controller.signal,
          body: JSON.stringify({
            storyId: storyBlueprint.id,
            text: seg.text,
            spokenText: seg.spokenText,
            speaker: seg.speaker,
            mood: seg.mood,
            deliveryNote: seg.deliveryNote,
            voiceName: castMember?.voiceName,
            gender: castMember?.gender,
          }),
        })
          .then(async (res) => {
            clearTimeout(timeoutId);
            if (res.status === 401) {
              clearStoredPasscode();
              setNeedsPasscode(true);
              return { fallback: true, provider: 'browser' as const };
            }
            if (!res.ok) {
              return { fallback: true, provider: 'browser' as const };
            }
            return (await res.json()) as PrefetchedAudio;
          })
          .then((data) => {
            if (!data.fallback && data.audioBase64) {
              ttsCacheRef.current.set(key, data);
            }
            return data;
          })
          .catch(() => {
            clearTimeout(timeoutId);
            return { fallback: true, provider: 'browser' };
          });
      };

      let nextAudioPromise: Promise<PrefetchedAudio> | null =
        segments.length > 0 ? fetchSegmentTts(segments[0]) : null;

      for (let i = 0; i < segments.length; i++) {
        if (isStale()) break;
        const seg = segments[i];
        const currentAudioPromise = nextAudioPromise;
        nextAudioPromise =
          i + 1 < segments.length ? fetchSegmentTts(segments[i + 1]) : null;

        setSkippedCurrent(false);
        setActiveSegment(seg);
        if (record) {
          pendingTranscriptRef.current.segments.shift();
          const item = makeTranscriptItem(storyBlueprint, seg);
          setTranscript((prev) => [...prev, item]);
        }

        const data = currentAudioPromise
          ? await currentAudioPromise
          : { fallback: true, provider: 'browser' as const };
        if (isStale()) break;

        if (data.provider) {
          setVoiceProvider(data.provider);
        }

        // Play the cue only now that the voice is ready, so effects never run ahead of it
        if (seg.sfx && seg.sfx !== 'none') {
          engine.playSfx(seg.sfx);
          if (IMPACT_SFX.has(seg.sfx)) {
            triggerHorrorImpact();
          }
          await new Promise((r) => setTimeout(r, SFX_LEAD_MS));
          if (isStale()) break;
        } else if (seg.mood === 'panic') {
          triggerHorrorImpact();
        }

        let needsBrowserVoice = true;
        if (!data.fallback && data.audioUrl) {
          try {
            const played = await engine.playAudioUrl(
              data.audioUrl,
              seg.speaker === 'tape',
              seg.speaker
            );
            if (played) needsBrowserVoice = false;
          } catch {
            // fall through to browser fallback
          }
        } else if (!data.fallback && data.audioBase64) {
          try {
            await engine.playAudioBase64(
              data.audioBase64,
              seg.speaker === 'tape',
              seg.speaker
            );
            needsBrowserVoice = false;
          } catch {
            // Undecodable audio: fall through to the browser voice instead of hanging
          }
        }
        if (needsBrowserVoice) {
          setVoiceProvider('browser');
          setNoThaiVoice(!engine.canSpeakThaiInBrowser());
          await engine.playBrowserTtsFallback(seg.text, seg.speaker, seg.mood);
        }

        if (isStale()) break;
        await new Promise((r) => setTimeout(r, seg.pauseMs));
      }

      const completedNaturally = !isStale();
      if (completedNaturally) {
        isPlayingQueueRef.current = false;
        setIsPlayingQueue(false);
      }

      if (
        completedNaturally &&
        drivingModeRef.current &&
        !drivingPausedRef.current &&
        !gameEndedRef.current &&
        micSupported
      ) {
        consecutiveSilentTimeoutsRef.current = 0;
        engine.playReadyChime();
        autoListenDelayRef.current = setTimeout(() => {
          if (
            drivingModeRef.current &&
            !drivingPausedRef.current &&
            !gameEndedRef.current
          ) {
            startListeningRef.current({ autoTimeoutMs: 7000, isAuto: true });
          }
        }, 280);
      }
    },
    [ensureEngine, clearAutoListenTimers, micSupported, triggerHorrorImpact]
  );

  const handleStartGame = async (
    storyBlueprint: StoryBlueprint,
    opts?: { drivingMode?: boolean }
  ) => {
    const freshState = createGameState(storyBlueprint);
    const nextDriving =
      opts?.drivingMode ?? getGameOptions().defaultDrivingMode;
    sessionRef.current += 1;
    queueRunRef.current += 1;
    pendingTranscriptRef.current = { blueprint: null, segments: [] };
    gameEndedRef.current = false;
    setActiveBlueprint(storyBlueprint);
    setGameState(freshState);
    setCurrentTurn(storyBlueprint.openingTurn);
    setTranscript([]);
    setActiveSegment(null);
    setShowNotes(false);
    setTurnError('');
    setPeakTension(freshState.tension);
    setSkippedCurrent(false);
    setDrivingMode(nextDriving);
    setDrivingPaused(false);
    setStarted(true);

    const engine = await ensureEngine();
    engine.setAmbientProfile(storyBlueprint.ambience ?? 'room');
    engine.setTension(freshState.tension);
    await playSegmentsQueue(storyBlueprint.openingTurn.segments, storyBlueprint);
  };

  const handleCopyShare = async () => {
    const copied = await copyText(
      buildShareText(blueprint, gameState, window.location.origin)
    );
    if (!copied) return;
    setShareCopied(true);
    if (shareTimerRef.current) clearTimeout(shareTimerRef.current);
    shareTimerRef.current = setTimeout(() => setShareCopied(false), 2200);
  };

  const handleBackToMenu = () => {
    sessionRef.current += 1;
    const unheard = takePendingTranscript();
    queueRunRef.current += 1;
    clearAutoListenTimers();
    if (isListening) recognitionRef.current?.stop();
    const engine = engineRef.current;
    engine?.stopSpeech();
    engine?.stopThinkingLoop();
    engine?.stopHeartbeat();
    engine?.setTension(20);
    isPlayingQueueRef.current = false;
    setIsPlayingQueue(false);
    isLoadingTurnRef.current = false;
    setIsLoadingTurn(false);
    setIsListening(false);

    // Keep the unheard lines and make sure "เล่นต่อ" resumes exactly here
    const nextTranscript = [...transcript, ...unheard];
    setTranscript(nextTranscript);
    if (!gameState.ended) {
      saveRun(gameState, currentTurn, nextTranscript);
    }
    setStarted(false);
  };

  const handleResumeGame = async (
    run: SavedRun,
    selectedBlueprint: StoryBlueprint,
    opts?: { drivingMode?: boolean }
  ) => {
    const resolved =
      getStoryById(run.gameState.storyId) ??
      getCustomStoryById(run.gameState.storyId) ??
      selectedBlueprint;
    sessionRef.current += 1;
    queueRunRef.current += 1;
    pendingTranscriptRef.current = { blueprint: null, segments: [] };
    gameEndedRef.current = run.gameState.ended;
    setActiveBlueprint(resolved);
    setGameState(run.gameState);
    setCurrentTurn(run.currentTurn);
    setTranscript(run.transcript);
    setActiveSegment(
      run.currentTurn.segments[run.currentTurn.segments.length - 1] ?? null
    );
    setTurnError('');
    setPeakTension(run.gameState.tension);
    setSkippedCurrent(true);
    if (opts?.drivingMode !== undefined) {
      setDrivingMode(opts.drivingMode);
    }
    setDrivingPaused(false);
    setStarted(true);

    const engine = await ensureEngine();
    engine.setAmbientProfile(resolved.ambience ?? 'room');
    engine.setTension(run.gameState.tension);
  };

  const handleSkipAudio = () => {
    interruptQueue();
    clearAutoListenTimers();
    engineRef.current?.stopSpeech();
    isPlayingQueueRef.current = false;
    setIsPlayingQueue(false);
    setSkippedCurrent(true);
    const lastSeg =
      currentTurn.segments[currentTurn.segments.length - 1] || null;
    setActiveSegment(lastSeg);
  };

  const handleReplaySegment = useCallback(
    async (force = false) => {
      const seg = activeSegmentRef.current;
      if (!seg || isLoadingTurnRef.current) return;
      if (!force && isPlayingQueueRef.current) return;
      await playSegmentsQueue([seg], blueprintRef.current, { record: false });
    },
    [playSegmentsQueue]
  );

  const handleToggleMute = () => {
    const next = !isMuted;
    setIsMuted(next);
    engineRef.current?.setMuted(next);
  };

  const handleToggleDrivingMode = () => {
    const next = !drivingMode;
    setDrivingMode(next);
    setDrivingPaused(false);
    if (!next) {
      clearAutoListenTimers();
    }
  };

  const submitDecision = useCallback(
    async (decisionText: string, choiceIndex?: number) => {
      const trimmed = decisionText.trim();
      if (!trimmed || isLoadingTurn || gameState.ended) return;

      const session = sessionRef.current;
      interruptQueue();
      clearAutoListenTimers();
      consecutiveSilentTimeoutsRef.current = 0;
      engineRef.current?.stopSpeech();
      engineRef.current?.playImmediateAck(blueprint.ambience ?? 'room');
      engineRef.current?.startThinkingLoop();
      setCrisisSecondsLeft(null);
      isPlayingQueueRef.current = false;
      setIsPlayingQueue(false);
      setTurnError('');
      isLoadingTurnRef.current = true;
      setIsLoadingTurn(true);

      try {
        const isBuiltin = Boolean(getStoryById(gameState.storyId));
        const res = await fetch('/api/story/turn', {
          method: 'POST',
          headers: getApiHeaders(),
          body: JSON.stringify({
            storyId: gameState.storyId,
            playerInput: trimmed,
            choiceIndex,
            state: gameState,
            ...(isBuiltin ? {} : { customBlueprint: blueprint }),
          }),
        });

        // The player left the game (or restarted) while this turn was loading
        if (session !== sessionRef.current) return;

        if (res.status === 401) {
          clearStoredPasscode();
          engineRef.current?.stopThinkingLoop();
          setNeedsPasscode(true);
          isLoadingTurnRef.current = false;
          setIsLoadingTurn(false);
          return;
        }

        const payload = (await res.json()) as DirectorTurnResponse & {
          error?: string;
        };
        if (session !== sessionRef.current) return;

        if (!res.ok) {
          engineRef.current?.stopThinkingLoop();
          setTurnError(
            res.status === 400 || res.status === 413
              ? `ข้อความยาวเกินไป ลองย่อให้สั้นลง (ไม่เกิน ${MAX_INPUT_LENGTH} ตัวอักษร)`
              : payload.error || 'เกิดข้อผิดพลาดในการส่งคำสั่ง'
          );
          isLoadingTurnRef.current = false;
          setIsLoadingTurn(false);
          return;
        }

        setCustomInput('');
        const turn = payload;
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

        if (mergedClues.length > gameState.cluesFound.length) {
          const newestClue =
            turn.newClues?.[turn.newClues.length - 1] ??
            mergedClues[mergedClues.length - 1];
          engineRef.current?.playClueChime();
          setClueFlash(true);
          if (newestClue) {
            setLatestClueToast(newestClue);
            if (clueToastTimerRef.current) clearTimeout(clueToastTimerRef.current);
            clueToastTimerRef.current = setTimeout(
              () => setLatestClueToast(null),
              4200
            );
          }
          if (clueFlashTimerRef.current) clearTimeout(clueFlashTimerRef.current);
          clueFlashTimerRef.current = setTimeout(() => setClueFlash(false), 2600);
        }

        gameEndedRef.current = turn.ended;
        setTranscript((prev) => [
          ...prev,
          {
            id: `player-${Date.now()}`,
            speakerLabel: 'คุณ',
            text: trimmed,
            isPlayer: true,
          },
        ]);
        engineRef.current?.stopThinkingLoop();
        setGameState(updatedState);
        setPeakTension((prev) => Math.max(prev, nextTension));
        setCurrentTurn(turn);
        engineRef.current?.setTension(nextTension);
        isLoadingTurnRef.current = false;
        setIsLoadingTurn(false);

        await playSegmentsQueue(turn.segments, blueprint);
      } catch {
        if (session !== sessionRef.current) return;
        engineRef.current?.stopThinkingLoop();
        setTurnError('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ กรุณาลองใหม่');
        isLoadingTurnRef.current = false;
        setIsLoadingTurn(false);
      }
    },
    [
      gameState,
      isLoadingTurn,
      playSegmentsQueue,
      interruptQueue,
      blueprint,
      clearAutoListenTimers,
    ]
  );

  const startListening = useCallback(
    (opts?: { autoTimeoutMs?: number; isAuto?: boolean }) => {
      if (!micSupported || isLoadingTurnRef.current || isListening) return;

      // Immediately silence AI speech and duck ambient rain so mic stays clean
      interruptQueue();
      clearAutoListenTimers();
      speechReceivedRef.current = false;
      isAutoSessionRef.current = Boolean(opts?.isAuto);
      engineRef.current?.stopSpeech();
      engineRef.current?.setSpeaking(true);
      isPlayingQueueRef.current = false;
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
        clearAutoListenTimers();
        speechReceivedRef.current = true;
        consecutiveSilentTimeoutsRef.current = 0;
        const spoken = event.results?.[0]?.[0]?.transcript?.trim();
        setIsListening(false);
        engineRef.current?.setSpeaking(false);

        if (!spoken) return;

        if (drivingModeRef.current) {
          if (/^(ฟังซ้ำ|ขอฟังซ้ำ|พูดอีกที|ขอฟังอีกที|ฟังใหม่อีกที)$/.test(spoken)) {
            void handleReplaySegment(true);
            return;
          }
          if (/^(หยุดก่อน|พักก่อน|หยุดฟัง|พักโหมดขับรถ)$/.test(spoken)) {
            setDrivingPaused(true);
            return;
          }
          if (/^(ขอคำใบ้|ใบ้หน่อย|ขอใบ้หน่อย)$/.test(spoken)) {
            void submitDecision(
              'ขอคำใบ้สั้นๆ จากสถานการณ์ตอนนี้ว่าฉันควรสังเกตหรือทำอะไรต่อ'
            );
            return;
          }
        }

        void submitDecision(spoken);
      };

      rec.onerror = (ev) => {
        clearAutoListenTimers();
        setIsListening(false);
        engineRef.current?.setSpeaking(false);
        const code = ev?.error;
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setMicError('ไม่ได้รับสิทธิ์ใช้ไมค์ — กดอนุญาตไมค์ที่แถบ URL หรือพิมพ์โต้ตอบด้านล่าง');
        } else if (code === 'audio-capture') {
          setMicError('ไม่พบไมโครโฟนบนอุปกรณ์นี้');
        } else if (code && code !== 'no-speech' && code !== 'aborted') {
          setMicError('ไมค์ขัดข้องชั่วคราว สามารถพิมพ์โต้ตอบด้านล่างได้');
        }
      };

      rec.onend = () => {
        clearAutoListenTimers();
        setIsListening(false);
        engineRef.current?.setSpeaking(false);

        if (
          isAutoSessionRef.current &&
          !speechReceivedRef.current &&
          drivingModeRef.current &&
          !drivingPausedRef.current &&
          !gameEndedRef.current &&
          !isPlayingQueueRef.current &&
          !isLoadingTurnRef.current
        ) {
          if (consecutiveSilentTimeoutsRef.current < 2) {
            consecutiveSilentTimeoutsRef.current += 1;
            autoListenDelayRef.current = setTimeout(() => {
              if (
                drivingModeRef.current &&
                !drivingPausedRef.current &&
                !gameEndedRef.current &&
                !isPlayingQueueRef.current &&
                !isLoadingTurnRef.current
              ) {
                engineRef.current?.playReadyChime();
                autoListenDelayRef.current = setTimeout(() => {
                  startListeningRef.current({ autoTimeoutMs: 7000, isAuto: true });
                }, 280);
              }
            }, 2200);
          } else {
            setDrivingPaused(true);
          }
        }
      };

      recognitionRef.current = rec;
      setMicError('');
      setIsListening(true);
      engineRef.current?.playMicClick('open');
      try {
        rec.start();
      } catch {
        setIsListening(false);
        engineRef.current?.setSpeaking(false);
        setMicError('เปิดไมค์ไม่สำเร็จ กรุณาลองกดใหม่หรือพิมพ์โต้ตอบ');
      }

      if (opts?.autoTimeoutMs) {
        autoListenTimerRef.current = setTimeout(() => {
          try {
            rec.stop();
          } catch {
            // ignore if already stopped
          }
        }, opts.autoTimeoutMs);
      }
    },
    [
      micSupported,
      isListening,
      submitDecision,
      handleReplaySegment,
      interruptQueue,
      clearAutoListenTimers,
    ]
  );

  useEffect(() => {
    startListeningRef.current = startListening;
  }, [startListening]);

  const stopListening = useCallback(() => {
    clearAutoListenTimers();
    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      engineRef.current?.playMicClick('close');
      engineRef.current?.setSpeaking(false);
    }
  }, [isListening, clearAutoListenTimers]);

  const handleToggleMic = useCallback(() => {
    setDrivingPaused(false);
    consecutiveSilentTimeoutsRef.current = 0;
    if (isListening) {
      isAutoSessionRef.current = false;
      stopListening();
    } else {
      startListening();
    }
  }, [isListening, startListening, stopListening]);

  const handleStageTap = (e: React.MouseEvent | React.KeyboardEvent) => {
    if (!drivingMode || gameState.ended || !micSupported) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, form')) return;
    handleToggleMic();
  };

  // Timed Crisis countdown: auto-triggers consequence if player freezes past 0s
  useEffect(() => {
    const crisis = currentTurn.crisis;
    if (!started || !crisis || isPlayingQueue || isLoadingTurn || gameState.ended) {
      return;
    }

    let remaining = crisis.seconds;
    const initTimer = setTimeout(() => setCrisisSecondsLeft(remaining), 0);
    const interval = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearInterval(interval);
        setCrisisSecondsLeft(null);
        void submitDecision(crisis.timeoutAction);
        return;
      }
      setCrisisSecondsLeft(remaining);
      if (remaining <= 5) {
        engineRef.current?.playCrisisTick(remaining <= 3);
      }
    }, 1000);

    return () => {
      clearTimeout(initTimer);
      clearInterval(interval);
      setCrisisSecondsLeft(null);
    };
  }, [
    started,
    currentTurn,
    isPlayingQueue,
    isLoadingTurn,
    gameState.ended,
    submitDecision,
  ]);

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

  // Auto-save every settled turn; record the ending and drop the save when the run finishes
  useEffect(() => {
    if (!started) return;
    if (gameState.ended) {
      if (gameState.endingId) {
        unlockEnding(gameState.storyId, gameState.endingId);
      }
      clearSavedRun(gameState.storyId);
      engineRef.current?.stopHeartbeat();
      return;
    }
    if (isLoadingTurn) return;
    saveRun(gameState, currentTurn, transcript);
  }, [started, gameState, currentTurn, transcript, isLoadingTurn]);

  // Auto-open Co-op lobby when visiting an invite link (?room=XXXX)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const inviteCode = params
      .get('room')
      ?.trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 4);
    if (inviteCode && inviteCode.length === 4) {
      const t = setTimeout(() => {
        setMpInitialCode(inviteCode);
        setMpMode('lobby');
      }, 0);
      return () => clearTimeout(t);
    }
  }, []);

  // Keep the newest line of the notes drawer in view
  useEffect(() => {
    const box = notesBoxRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [showNotes, transcript.length]);

  const handleUnlockMultiplayerAudio = useCallback(async () => {
    await ensureEngine();
  }, [ensureEngine]);

  const handleEnterMultiplayerStage = useCallback(
    (room: RoomPublicView, playerId: string) => {
      setMpSession({ room, playerId });
      setMpMode('stage');
    },
    []
  );

  const handleExitMultiplayer = useCallback(() => {
    setMpSession(null);
    setMpInitialCode('');
    setMpMode('none');
    if (typeof window !== 'undefined' && window.location.search.includes('room=')) {
      const url = new URL(window.location.href);
      url.searchParams.delete('room');
      window.history.replaceState({}, '', url.toString());
    }
  }, []);

  if (!started) {
    if (mpMode === 'stage' && mpSession) {
      return (
        <MultiplayerStage
          initialRoom={mpSession.room}
          playerId={mpSession.playerId}
          ensureEngine={ensureEngine}
          engineRef={engineRef}
          onExit={handleExitMultiplayer}
        />
      );
    }

    if (mpMode === 'lobby') {
      return (
        <MultiplayerLobby
          initialStoryId={gameState.storyId}
          initialJoinCode={mpInitialCode}
          onBack={handleExitMultiplayer}
          onUnlockAudio={handleUnlockMultiplayerAudio}
          onEnterStage={handleEnterMultiplayerStage}
        />
      );
    }

    return (
      <StartScreen
        initialStoryId={gameState.storyId}
        onNewGame={handleStartGame}
        onResume={handleResumeGame}
        onMultiplayer={() => setMpMode('lobby')}
        onVolumeChange={(v) => engineRef.current?.setMasterVolume(v)}
        onUiClick={(type) => engineRef.current?.playUiClick(type)}
        onMenuAmbienceToggle={(enabled) => {
          if (enabled) {
            void ensureEngine().then((eng) => eng.startMenuAmbience(true));
          } else {
            engineRef.current?.stopMenuAmbience();
          }
        }}
      />
    );
  }

  const isTapeSpeaking = activeSegment?.speaker === 'tape';
  const lightsOut = !gameState.worldState.lightsOn;
  const darkness = 0.3 + (gameState.tension / 100) * 0.2;
  const flickers = lightsOut && gameState.tension >= 50;

  return (
    <main
      className={`mx-auto flex min-h-screen max-w-2xl flex-col justify-between px-6 py-6 ${
        impactFlash ? 'ivoice-shake' : ''
      }`}
    >
      {impactFlash && gameOptions.vhsEffects && (
        <div
          aria-hidden="true"
          className="ivoice-glitch-flash pointer-events-none fixed inset-0 z-30"
        />
      )}
      {needsPasscode && (
        <PasscodePrompt
          onSubmit={() => {
            setNeedsPasscode(false);
            setTurnError('บันทึกรหัสผ่านแล้ว กรุณาส่งคำสั่งอีกครั้ง');
          }}
          onCancel={() => setNeedsPasscode(false)}
        />
      )}

      {/* Lights-out dimmer: darker and twitchier as tension rises */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 z-10 bg-black transition-opacity duration-1000 ${
          flickers ? 'ivoice-flicker' : ''
        }`}
        style={
          {
            opacity: lightsOut ? darkness : 0,
            '--dark-base': darkness,
            animationDuration: `${Math.max(2.4, 7 - gameState.tension / 20)}s`,
          } as CSSProperties
        }
      />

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
            onClick={handleBackToMenu}
            aria-label="Back to tape menu"
            className="text-xs text-muted-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">เมนู</span>
          </Button>

          {micSupported && (
            <Button
              variant="ghost"
              size="sm"
              onClick={handleToggleDrivingMode}
              aria-pressed={drivingMode}
              aria-label="Toggle driving hands-free mode"
              className={`text-xs ${
                drivingMode ? 'text-red-400' : 'text-muted-foreground'
              }`}
            >
              <Car className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">โหมดขับรถ</span>
            </Button>
          )}

          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowNotes((v) => !v)}
            aria-label="Toggle notes and transcript"
            className={`text-xs transition-colors duration-300 ${
              clueFlash ? 'text-red-400' : 'text-muted-foreground'
            }`}
          >
            <ScrollText className="h-3.5 w-3.5" />
            {gameState.cluesFound.length > 0 && (
              <span className={`font-mono ${clueFlash ? 'animate-pulse' : ''}`}>
                {gameState.cluesFound.length}
              </span>
            )}
            {clueFlash && (
              <span
                aria-hidden="true"
                className="h-1 w-1 animate-pulse rounded-full bg-red-500"
              />
            )}
            <span className="sr-only" role="status">
              {clueFlash ? 'พบเบาะแสใหม่' : ''}
            </span>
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
          <div className="mb-3 text-zinc-400">
            <EndingsProgress
              storyId={blueprint.id}
              endingIds={blueprint.endings.map((ending) => ending.id)}
            />
          </div>
          {blueprint.goal && (
            <div className="mb-3 border-l border-red-800 pl-3">
              <div className="mb-1 font-medium text-zinc-200">เป้าหมายหลัก</div>
              <div className="text-zinc-400">{blueprint.goal}</div>
            </div>
          )}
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
          <div ref={notesBoxRef} className="max-h-36 overflow-y-auto">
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

      {/* Frameless Center Voice Stage (acts as eyes-free tap zone in Driving Mode) */}
      <section
        onClick={handleStageTap}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            handleStageTap(e);
          }
        }}
        role={drivingMode && !gameState.ended ? 'button' : undefined}
        tabIndex={drivingMode && !gameState.ended ? 0 : undefined}
        aria-label={
          drivingMode && !gameState.ended
            ? 'แตะพื้นที่ตรงกลางเพื่อพูดหรือแทรกเสียง'
            : undefined
        }
        className={`my-auto flex flex-col items-center gap-6 py-8 text-center ${
          drivingMode && !gameState.ended ? 'cursor-pointer select-none' : ''
        }`}
      >
        <div className="flex items-center gap-2 text-xs tracking-wide">
          {isListening && (
            <span className="inline-flex items-center gap-1 font-mono text-xs text-red-400">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-500" />
              REC
            </span>
          )}
          <span
            className={
              isTapeSpeaking || activeSegment?.mood === 'panic'
                ? 'font-medium text-red-400'
                : activeSegment?.mood === 'revelation'
                  ? 'font-medium text-amber-400'
                  : 'text-muted-foreground'
            }
          >
            {activeSegment
              ? formatSpeakerLabel(blueprint, activeSegment.speaker)
              : 'กำลังรอฟัง...'}
          </span>
        </div>

        <WaveformVisualizer
          getWaveformData={getWaveformData}
          isSpeaking={isPlayingQueue}
          isListening={isListening}
          isProcessing={isLoadingTurn}
          isTape={isTapeSpeaking}
          tension={gameState.tension}
        />

        <div className="min-h-20 w-full max-w-lg">
          {isLoadingTurn ? (
            <TurnProcessingBeat />
          ) : activeSegment ? (
            <TypewriterSubtitle
              text={activeSegment.text}
              isPlaying={isPlayingQueue}
              mood={activeSegment.mood}
              instant={skippedCurrent}
            />
          ) : null}
        </div>

        {currentTurn.crisis &&
          crisisSecondsLeft !== null &&
          !isPlayingQueue &&
          !isLoadingTurn &&
          !gameState.ended && (
            <div
              role="alert"
              className="flex w-full max-w-md items-center justify-between gap-4 border-l-2 border-red-700 bg-card px-3 py-2 text-left text-xs"
            >
              <span className="text-zinc-200">{currentTurn.crisis.prompt}</span>
              <span className="shrink-0 font-mono text-red-400">
                {crisisSecondsLeft}s
              </span>
            </div>
          )}

        {latestClueToast && !gameState.ended && (
          <p
            role="status"
            className="border-l border-zinc-700 pl-3 text-xs text-zinc-300"
          >
            เบาะแสใหม่: {latestClueToast}
          </p>
        )}

        {drivingMode && !gameState.ended && (
          <p className="text-xs text-zinc-500">
            {drivingPaused
              ? 'พักโหมดขับรถแล้ว · แตะกลางจอเพื่อฟังต่อ'
              : 'โหมดขับรถเปิดอยู่ · แตะตรงไหนก็ได้เพื่อพูด (คำสั่ง: "ฟังซ้ำ", "หยุดก่อน", "ขอคำใบ้")'}
          </p>
        )}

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
            activeSegment &&
            !isLoadingTurn && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void handleReplaySegment()}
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
          <CaseTapeSummary
            storyTitle={blueprint.title}
            clockTime={gameState.clockTime}
            endingTitle={gameState.endingTitle}
            endingSummary={gameState.endingSummary}
            cluesCount={gameState.cluesFound.length}
            peakTension={peakTension}
            shareCopied={shareCopied}
            onCopyShare={() => void handleCopyShare()}
            primaryActionLabel="เล่นใหม่อีกครั้ง"
            onPrimaryAction={() => void handleStartGame(blueprint)}
            secondaryActionLabel="เลือกตลับเทปอื่น"
            onSecondaryAction={handleBackToMenu}
          />
        ) : (
          <div className="flex flex-col gap-5">
            {turnError && (
              <p className="text-center text-xs text-red-400">{turnError}</p>
            )}

            {/* Primary Voice + Text Input */}
            <div className="flex flex-col gap-3">
              {micSupported ? (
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
              ) : (
                <p className="text-center text-xs text-zinc-500">
                  เบราว์เซอร์นี้ไม่รองรับไมค์ — แนะนำเปิดใน Chrome / Safari หรือพิมพ์โต้ตอบด้านล่าง
                </p>
              )}

              {micError && (
                <p className="text-center text-xs text-red-400">{micError}</p>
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
                  maxLength={MAX_INPUT_LENGTH}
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
              {customInput.length >= MAX_INPUT_LENGTH - 100 && (
                <p className="text-right font-mono text-xs text-zinc-600">
                  {customInput.length}/{MAX_INPUT_LENGTH}
                </p>
              )}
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

            {voiceProvider === 'browser' && noThaiVoice && (
              <p className="text-center text-xs text-zinc-500">
                เครื่องนี้ไม่มีเสียงภาษาไทย จึงแสดงเป็นข้อความอย่างเดียว · ลองเปิดด้วย Microsoft Edge หรือเพิ่มเสียงไทยใน Windows (Settings → Time &amp; language → Speech)
              </p>
            )}
            {process.env.NODE_ENV !== 'production' && voiceProvider === 'browser' && (
              <p className="text-center text-xs text-zinc-600">
                [dev] กำลังใช้เสียง Browser — ใส่ <code className="text-zinc-400">ELEVENLABS_API_KEY</code> ใน <code className="text-zinc-400">.env.local</code> เพื่อเปิดเสียงพากย์ AI
              </p>
            )}
          </div>
        )}
      </footer>
    </main>
  );
}
