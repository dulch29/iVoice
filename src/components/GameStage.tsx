'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { ChevronRight, Mic, RotateCcw } from 'lucide-react';
import {
  CaseTapeSummary,
  countKeyCluesFound,
} from '@/components/CaseTapeSummary';
import { MultiplayerLobby } from '@/components/MultiplayerLobby';
import {
  clearMultiplayerSession,
  MultiplayerStage,
  readMultiplayerSession,
} from '@/components/MultiplayerStage';
import { PasscodePrompt } from '@/components/PasscodePrompt';
import { MinimalMinimap } from '@/components/stage/MinimalMinimap';
import { StageActionBar } from '@/components/stage/StageActionBar';
import { StageHeader } from '@/components/stage/StageHeader';
import { StageNotesDrawer } from '@/components/stage/StageNotesDrawer';
import { useVoiceInput } from '@/components/stage/useVoiceInput';
import {
  formatSpeakerLabel,
  resolveEndingSfx,
  useVoicePlayback,
} from '@/components/stage/useVoicePlayback';
import { StartScreen } from '@/components/StartScreen';
import {
  buildIdleNudgeLine,
  DEAD_AIR_WARNING_DELAY_MS,
  IDLE_NUDGE_DELAY_MS,
  TurnProcessingBeat,
} from '@/components/TurnProcessingBeat';
import { TypewriterSubtitle } from '@/components/TypewriterSubtitle';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { classifyMicroReaction } from '@/lib/audio/micro-reactions';
import { HorrorAudioEngine } from '@/lib/audio/soundscape';
import type { RoomPublicView } from '@/lib/multiplayer/types';
import { clearStoredPasscode, getApiHeaders } from '@/lib/security/client-auth';
import { buildShareText, copyText } from '@/lib/share';
import type { SttContextHints } from '@/lib/story/action-normalizer';
import {
  diffTurnConsequences,
  type ConsequenceItem,
} from '@/lib/story/consequence-feed';
import {
  getGameOptions,
  updateGameOptions,
  useGameOptions,
} from '@/lib/storage/options';
import {
  clearSavedRun,
  getCustomStoryById,
  getLastRunMemory,
  saveLastRunMemory,
  saveRun,
  unlockEnding,
  type SavedRun,
  type TranscriptItem,
} from '@/lib/storage/progress';
import { RUBBER_PLANTATION_BLUEPRINT } from '@/stories/rubber-plantation';
import {
  getSceneBackgroundImage,
  getStoryById,
  isCasualTheme,
} from '@/stories/registry';
import { applyTurnToGameState, createGameState } from '@/stories/state';
import type {
  DirectorTurnResponse,
  GameState,
  StoryBlueprint,
  StoryChoice,
} from '@/stories/types';

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
}

const MAX_INPUT_LENGTH = 500;

export function GameStage() {
  const [started, setStarted] = useState(false);
  const [mpMode, setMpMode] = useState<'none' | 'lobby' | 'stage'>('none');
  const [mpInitialCode, setMpInitialCode] = useState('');
  const [mpSelectedStoryId, setMpSelectedStoryId] = useState<string | null>(
    null
  );
  const [mpSession, setMpSession] = useState<{
    room: RoomPublicView;
    playerId: string;
  } | null>(null);
  const [activeBlueprint, setActiveBlueprint] = useState<StoryBlueprint>(
    RUBBER_PLANTATION_BLUEPRINT
  );
  const [gameState, setGameState] = useState<GameState>(() =>
    createGameState(RUBBER_PLANTATION_BLUEPRINT)
  );
  const [currentTurn, setCurrentTurn] = useState<DirectorTurnResponse>(
    RUBBER_PLANTATION_BLUEPRINT.openingTurn
  );
  const [isLoadingTurn, setIsLoadingTurn] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [pauseOverlayTab, setPauseOverlayTab] = useState<null | 'notes' | 'map'>(
    null
  );
  const showNotes = pauseOverlayTab !== null;
  const [transcript, setTranscript] = useState<TranscriptItem[]>([]);
  const [customInput, setCustomInput] = useState('');
  const [clueFlash, setClueFlash] = useState(false);
  const [latestClueToast, setLatestClueToast] = useState<string | null>(null);
  const [crisisSecondsLeft, setCrisisSecondsLeft] = useState<number | null>(
    null
  );
  const [shareCopied, setShareCopied] = useState(false);
  const [drivingMode, setDrivingMode] = useState(false);
  const [drivingPaused, setDrivingPaused] = useState(false);
  const [runningMode, setRunningMode] = useState(false);
  const [runningPaused, setRunningPaused] = useState(false);
  const [needsPasscode, setNeedsPasscode] = useState(false);
  const [turnError, setTurnError] = useState('');
  const [pendingActionText, setPendingActionText] = useState<string | null>(
    null
  );
  const [pendingReactionLine, setPendingReactionLine] = useState<string | null>(
    null
  );
  const [peakTension, setPeakTension] = useState(25);
  const [endingRevealed, setEndingRevealed] = useState(false);
  const [consequences, setConsequences] = useState<ConsequenceItem[]>([]);
  const [inputFocusSignal, setInputFocusSignal] = useState(0);
  const [idleNudge, setIdleNudge] = useState<{
    turn: number;
    text: string;
  } | null>(null);
  const [deadAirWarning, setDeadAirWarning] = useState<{
    turn: number;
    active: boolean;
  } | null>(null);
  const gameOptions = useGameOptions();

  const blueprint =
    getStoryById(gameState.storyId) ??
    activeBlueprint ??
    RUBBER_PLANTATION_BLUEPRINT;

  const engineRef = useRef<HorrorAudioEngine | null>(null);
  // Bumped when a game starts/resumes/exits so late turn responses can be ignored
  const sessionRef = useRef(0);
  const clueFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clueToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const consequenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shareTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoListenDelayRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const nudgedTurnRef = useRef<number | null>(null);
  const playerVoiceEchoClipsRef = useRef<Blob[]>([]);
  const voiceEchoPlayedRef = useRef(false);

  const drivingModeRef = useRef(drivingMode);
  const drivingPausedRef = useRef(drivingPaused);
  const runningModeRef = useRef(runningMode);
  const runningPausedRef = useRef(runningPaused);
  const gameEndedRef = useRef(gameState.ended);
  const blueprintRef = useRef(blueprint);
  const currentTurnRef = useRef(currentTurn);
  const isLoadingTurnRef = useRef(isLoadingTurn);
  const transcriptRef = useRef(transcript);
  const consecutiveSilentTimeoutsRef = useRef(0);
  const submitDecisionRef = useRef<
    (decisionText: string, choiceIndex?: number) => Promise<void>
  >(async () => {});
  const startListeningRef = useRef<
    (opts?: { autoTimeoutMs?: number; isAuto?: boolean }) => void
  >(() => {});

  useEffect(() => {
    drivingModeRef.current = drivingMode;
  }, [drivingMode]);

  useEffect(() => {
    drivingPausedRef.current = drivingPaused;
  }, [drivingPaused]);

  useEffect(() => {
    runningModeRef.current = runningMode;
  }, [runningMode]);

  useEffect(() => {
    runningPausedRef.current = runningPaused;
  }, [runningPaused]);

  useEffect(() => {
    gameEndedRef.current = gameState.ended;
  }, [gameState.ended]);

  useEffect(() => {
    blueprintRef.current = blueprint;
  }, [blueprint]);

  useEffect(() => {
    currentTurnRef.current = currentTurn;
  }, [currentTurn]);

  useEffect(() => {
    isLoadingTurnRef.current = isLoadingTurn;
  }, [isLoadingTurn]);

  useEffect(() => {
    transcriptRef.current = transcript;
  }, [transcript]);

  const clearAutoListenDelay = useCallback(() => {
    if (autoListenDelayRef.current) {
      clearTimeout(autoListenDelayRef.current);
      autoListenDelayRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearAutoListenDelay();
      playerVoiceEchoClipsRef.current = [];
      voiceEchoPlayedRef.current = false;
      engineRef.current?.dispose();
      void wakeLockRef.current?.release().catch(() => {});
      if (clueFlashTimerRef.current) clearTimeout(clueFlashTimerRef.current);
      if (clueToastTimerRef.current) clearTimeout(clueToastTimerRef.current);
      if (shareTimerRef.current) clearTimeout(shareTimerRef.current);
    };
  }, [clearAutoListenDelay]);

  const ensureEngine = useCallback(async () => {
    if (!engineRef.current) {
      engineRef.current = new HorrorAudioEngine();
    }
    engineRef.current.setMasterVolume(getGameOptions().masterVolume);
    await engineRef.current.init();
    setIsMuted(engineRef.current.isMuted());
    return engineRef.current;
  }, []);

  const handleRecordTranscript = useCallback((item: TranscriptItem) => {
    setTranscript((prev) => [...prev, item]);
  }, []);

  const playback = useVoicePlayback({
    engineRef,
    ensureEngine,
    onUnauthorized: () => setNeedsPasscode(true),
    onRecordTranscript: handleRecordTranscript,
  });

  const {
    activeSegment,
    setActiveSegment,
    activeDurationMs,
    isPlayingQueue,
    isPlayingQueueRef,
    isBuffering,
    voiceProvider,
    noThaiVoice,
    skippedCurrent,
    setSkippedCurrent,
    needsAudioTap,
    impactFlash,
    prefetchSegment,
    playQueue,
    interruptQueue,
    skipAudio,
    replayTurn,
    clearPendingTranscript,
  } = playback;

  const scheduleDrivingAutoListen = useCallback(() => {
    const isDrivingActive = drivingModeRef.current && !drivingPausedRef.current;
    const isRunningActive = runningModeRef.current && !runningPausedRef.current;
    if ((!isDrivingActive && !isRunningActive) || gameEndedRef.current) {
      return;
    }
    consecutiveSilentTimeoutsRef.current = 0;
    if (isRunningActive) {
      engineRef.current?.playRunnerCue('listen');
    } else {
      engineRef.current?.playReadyChime();
    }
    clearAutoListenDelay();
    autoListenDelayRef.current = setTimeout(() => {
      const stillDriving = drivingModeRef.current && !drivingPausedRef.current;
      const stillRunning = runningModeRef.current && !runningPausedRef.current;
      if ((stillDriving || stillRunning) && !gameEndedRef.current) {
        startListeningRef.current({
          autoTimeoutMs: stillRunning ? 9000 : 7000,
          isAuto: true,
        });
      }
    }, 280);
  }, [clearAutoListenDelay]);

  const handleInterruptForInput = useCallback(() => {
    const unheard = interruptQueue();
    if (unheard.length > 0) {
      setTranscript((prev) => [...prev, ...unheard]);
    }
    clearAutoListenDelay();
  }, [interruptQueue, clearAutoListenDelay]);

  const handleReplayTurn = useCallback(
    async (force = false) => {
      const segments = currentTurnRef.current.segments;
      if (segments.length === 0 || isLoadingTurnRef.current) return;
      if (!force && isPlayingQueueRef.current) return;
      await replayTurn(segments, blueprintRef.current, {
        onComplete: scheduleDrivingAutoListen,
      });
    },
    [replayTurn, isPlayingQueueRef, scheduleDrivingAutoListen]
  );

  const handleReadChoicesAloud = useCallback(async () => {
    const choices = currentTurnRef.current.choices;
    if (choices.length === 0 || isLoadingTurnRef.current) return;
    const thaiNums = ['หนึ่ง', 'สอง', 'สาม'];
    const lines = choices
      .slice(0, 3)
      .map((c, idx) => `ข้อ${thaiNums[idx] ?? String(idx + 1)} ${c.label}`);
    await playQueue(
      [
        {
          speaker: 'narrator',
          mood: 'calm',
          deliveryNote: 'อ่านตัวเลือกสั้นกระชับชัดเจน',
          text: `ตัวเลือกตอนนี้คือ ${lines.join(' · ')}`,
          spokenText: `ตัวเลือกตอนนี้คือ ${lines.join(' ... ')}`,
          pauseMs: 250,
          sfx: 'none',
        },
      ],
      blueprintRef.current,
      {
        record: false,
        onComplete: scheduleDrivingAutoListen,
      }
    );
  }, [playQueue, scheduleDrivingAutoListen]);

  const handleVoiceTranscript = useCallback(
    (spoken: string) => {
      clearAutoListenDelay();
      consecutiveSilentTimeoutsRef.current = 0;
      const isHandsFree = drivingModeRef.current || runningModeRef.current;

      if (isHandsFree) {
        if (
          /^(ฟังซ้ำ|ขอฟังซ้ำ|พูดอีกที|ขอฟังอีกที|ฟังใหม่อีกที)$/.test(spoken)
        ) {
          void handleReplayTurn(true);
          return;
        }
        if (
          /^(อ่านตัวเลือก|มีอะไรให้เลือก|ตัวเลือก|บอกตัวเลือก)$/.test(spoken)
        ) {
          void handleReadChoicesAloud();
          return;
        }
        const choiceMatch =
          /^(?:เลือก|ข้อ|เอา)?\s*(หนึ่ง|สอง|สาม|1|2|3)$/.exec(spoken);
        if (choiceMatch) {
          const mapIdx: Record<string, number> = {
            หนึ่ง: 0,
            '1': 0,
            สอง: 1,
            '2': 1,
            สาม: 2,
            '3': 2,
          };
          const idx = mapIdx[choiceMatch[1]];
          const choice =
            idx !== undefined ? currentTurnRef.current.choices[idx] : undefined;
          if (choice) {
            void submitDecisionRef.current(choice.label, idx);
            return;
          }
        }
        if (/^(หยุดก่อน|พักก่อน|หยุดฟัง|พักโหมดขับรถ|พักโหมดวิ่ง)$/.test(spoken)) {
          if (runningModeRef.current) {
            setRunningPaused(true);
          } else {
            setDrivingPaused(true);
          }
          engineRef.current?.playMicClick('close');
          return;
        }
        if (/^(ขอคำใบ้|ใบ้หน่อย|ขอใบ้หน่อย)$/.test(spoken)) {
          void submitDecisionRef.current(
            'ขอคำใบ้สั้นๆ จากสถานการณ์ตอนนี้ว่าฉันควรสังเกตหรือทำอะไรต่อ'
          );
          return;
        }
      }

      void submitDecisionRef.current(spoken);
    },
    [clearAutoListenDelay, handleReplayTurn, handleReadChoicesAloud]
  );

  const handleAutoSilentEnd = useCallback(() => {
    const isDrivingActive = drivingModeRef.current && !drivingPausedRef.current;
    const isRunningActive = runningModeRef.current && !runningPausedRef.current;
    if (
      (!isDrivingActive && !isRunningActive) ||
      gameEndedRef.current ||
      isPlayingQueueRef.current ||
      isLoadingTurnRef.current
    ) {
      return;
    }

    if (consecutiveSilentTimeoutsRef.current < 2) {
      consecutiveSilentTimeoutsRef.current += 1;
      clearAutoListenDelay();
      autoListenDelayRef.current = setTimeout(() => {
        const stillDriving = drivingModeRef.current && !drivingPausedRef.current;
        const stillRunning = runningModeRef.current && !runningPausedRef.current;
        if (
          (stillDriving || stillRunning) &&
          !gameEndedRef.current &&
          !isPlayingQueueRef.current &&
          !isLoadingTurnRef.current
        ) {
          if (stillRunning) {
            engineRef.current?.playRunnerCue('listen');
          } else {
            engineRef.current?.playReadyChime();
          }
          autoListenDelayRef.current = setTimeout(() => {
            startListeningRef.current({
              autoTimeoutMs: stillRunning ? 9000 : 7000,
              isAuto: true,
            });
          }, 280);
        }
      }, 2200);
    } else {
      if (runningModeRef.current) {
        setRunningPaused(true);
      } else {
        setDrivingPaused(true);
      }
      engineRef.current?.playMicClick('close');
    }
  }, [clearAutoListenDelay, isPlayingQueueRef]);

  const handleMicError = useCallback((code: string) => {
    if (
      (drivingModeRef.current || runningModeRef.current) &&
      code !== 'aborted' &&
      code !== 'no-speech'
    ) {
      if (runningModeRef.current) {
        setRunningPaused(true);
      } else {
        setDrivingPaused(true);
      }
      engineRef.current?.playMicClick('close');
    }
  }, []);

  const handleVoiceClipCaptured = useCallback((blob: Blob) => {
    const clips = playerVoiceEchoClipsRef.current;
    clips.push(blob);
    if (clips.length > 2) {
      clips.shift();
    }
  }, []);

  const sttContextHints = useMemo<SttContextHints>(() => {
    const castNames = [
      ...Object.values(blueprint.cast).map((c) => c.name),
      ...(blueprint.npcs?.map((n) => n.name) ?? []),
    ].slice(0, 12);
    return {
      storyTitle: blueprint.title,
      location: gameState.worldState.locationLabel,
      castNames,
      items: (gameState.worldState.inventory ?? []).slice(0, 12),
      choices: currentTurn.choices.map((c) => c.label).slice(0, 6),
      recentLine: activeSegment?.text?.slice(0, 240),
    };
  }, [
    blueprint.title,
    blueprint.cast,
    blueprint.npcs,
    gameState.worldState.locationLabel,
    gameState.worldState.inventory,
    currentTurn.choices,
    activeSegment?.text,
  ]);

  const voiceInput = useVoiceInput({
    engineRef,
    disabled: !started || isLoadingTurn || gameState.ended || needsPasscode,
    spacePttEnabled: started && !gameState.ended && !showNotes && !needsPasscode,
    preferServerStt: gameOptions.enhancedStt,
    contextHints: sttContextHints,
    vadSilenceMs: runningMode ? 1900 : 1400,
    isAudioPlaying: () => isPlayingQueueRef.current,
    onBeforeStart: handleInterruptForInput,
    onTranscript: handleVoiceTranscript,
    onVoiceClipCaptured: handleVoiceClipCaptured,
    onAutoSilentEnd: handleAutoSilentEnd,
    onError: handleMicError,
  });

  const {
    micSupported,
    isListening,
    isTranscribing,
    interimTranscript,
    micError,
    startListening,
    stopListening,
  } = voiceInput;

  useEffect(() => {
    startListeningRef.current = startListening;
  }, [startListening]);

  // Guard Driving/Running Modes when mic is unsupported
  const effectiveDrivingMode = drivingMode && micSupported;
  const effectiveRunningMode = runningMode && micSupported;

  // Screen Wake Lock while Driving or Running Mode is active
  useEffect(() => {
    if (
      !started ||
      (!effectiveDrivingMode && !effectiveRunningMode) ||
      gameState.ended
    ) {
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
  }, [started, effectiveDrivingMode, effectiveRunningMode, gameState.ended]);

  const triggerClueFeedback = useCallback((newestClue?: string) => {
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
  }, []);

  const handleStartGame = async (
    storyBlueprint: StoryBlueprint,
    opts?: { drivingMode?: boolean; runningMode?: boolean }
  ) => {
    const freshState = createGameState(storyBlueprint);
    const savedOpts = getGameOptions();
    const nextRunning =
      micSupported && (opts?.runningMode ?? savedOpts.defaultRunningMode);
    const nextDriving =
      !nextRunning &&
      micSupported &&
      (opts?.drivingMode ?? savedOpts.defaultDrivingMode);
    sessionRef.current += 1;
    interruptQueue();
    clearPendingTranscript();
    clearAutoListenDelay();
    gameEndedRef.current = false;
    setActiveBlueprint(storyBlueprint);
    setMpSelectedStoryId(storyBlueprint.id);
    setGameState(freshState);
    setCurrentTurn(storyBlueprint.openingTurn);
    setTranscript([]);
    setActiveSegment(null);
    setPauseOverlayTab(null);
    setTurnError('');
    setPeakTension(freshState.tension);
    setEndingRevealed(false);
    setConsequences([]);
    setSkippedCurrent(false);
    setInputFocusSignal(0);
    setIdleNudge(null);
    setDeadAirWarning(null);
    nudgedTurnRef.current = null;
    playerVoiceEchoClipsRef.current = [];
    voiceEchoPlayedRef.current = false;
    setRunningMode(nextRunning);
    setRunningPaused(false);
    setDrivingMode(nextDriving);
    setDrivingPaused(false);
    setStarted(true);

    const engine = await ensureEngine();
    engine.setAmbientProfile(
      isCasualTheme(storyBlueprint.theme)
        ? 'silent'
        : (storyBlueprint.ambience ?? 'room')
    );
    engine.setWorldAtmosphere({
      lightsOn: freshState.worldState.lightsOn,
      tension: freshState.tension,
    });
    await playQueue(storyBlueprint.openingTurn.segments, storyBlueprint, {
      record: true,
      onComplete: () => {
        if (micSupported) scheduleDrivingAutoListen();
      },
    });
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
    const unheard = interruptQueue();
    clearAutoListenDelay();
    stopListening();
    playerVoiceEchoClipsRef.current = [];
    voiceEchoPlayedRef.current = false;
    setDeadAirWarning(null);
    engineRef.current?.enterMenuMode(getGameOptions().menuAmbience);
    isLoadingTurnRef.current = false;
    setIsLoadingTurn(false);

    // Keep unheard lines so "เล่นต่อ" resumes exactly here
    const nextTranscript = [...transcriptRef.current, ...unheard];
    setTranscript(nextTranscript);
    if (!gameState.ended) {
      saveRun(gameState, currentTurn, nextTranscript);
    }
    setStarted(false);
  };

  const handleResumeGame = async (
    run: SavedRun,
    selectedBlueprint: StoryBlueprint,
    opts?: { drivingMode?: boolean; runningMode?: boolean }
  ) => {
    const resolved =
      getStoryById(run.gameState.storyId) ??
      getCustomStoryById(run.gameState.storyId) ??
      selectedBlueprint;
    sessionRef.current += 1;
    interruptQueue();
    clearPendingTranscript();
    clearAutoListenDelay();
    gameEndedRef.current = run.gameState.ended;
    setActiveBlueprint(resolved);
    setMpSelectedStoryId(resolved.id);
    setGameState(run.gameState);
    setCurrentTurn(run.currentTurn);
    setTranscript(run.transcript);
    setActiveSegment(
      run.currentTurn.segments[run.currentTurn.segments.length - 1] ?? null
    );
    setTurnError('');
    setPeakTension(run.gameState.tension);
    setEndingRevealed(run.gameState.ended);
    setConsequences([]);
    setSkippedCurrent(true);
    setInputFocusSignal(0);
    setIdleNudge(null);
    nudgedTurnRef.current = null;
    if (opts?.runningMode !== undefined) {
      setRunningMode(micSupported && opts.runningMode);
      if (opts.runningMode) setDrivingMode(false);
    }
    if (opts?.drivingMode !== undefined) {
      setDrivingMode(micSupported && opts.drivingMode);
      if (opts.drivingMode) setRunningMode(false);
    }
    setRunningPaused(false);
    setDrivingPaused(false);
    setStarted(true);

    const engine = await ensureEngine();
    engine.setAmbientProfile(
      isCasualTheme(resolved.theme) ? 'silent' : (resolved.ambience ?? 'room')
    );
    engine.setWorldAtmosphere({
      lightsOn: run.gameState.worldState.lightsOn,
      tension: run.gameState.tension,
    });
  };

  const handleSkipAudio = () => {
    const unheard = skipAudio(currentTurn.segments);
    clearAutoListenDelay();
    if (unheard.length > 0) {
      setTranscript((prev) => [...prev, ...unheard]);
    }
    if (gameState.ended) {
      setEndingRevealed(true);
    }
  };

  const handleToggleMute = useCallback(() => {
    const next = !(engineRef.current?.isMuted() ?? isMuted);
    engineRef.current?.setMuted(next);
    setIsMuted(next);
  }, [isMuted]);

  const handleVolumeChange = useCallback((volume: number) => {
    updateGameOptions({ masterVolume: volume });
    engineRef.current?.setMasterVolume(volume);
  }, []);

  const handlePrefillInput = useCallback((text: string) => {
    setCustomInput(text);
    setInputFocusSignal((s) => s + 1);
  }, []);

  const handleToggleMic = useCallback(() => {
    setDrivingPaused(false);
    setRunningPaused(false);
    consecutiveSilentTimeoutsRef.current = 0;
    if (isListening) {
      stopListening();
    } else {
      startListening();
    }
  }, [isListening, startListening, stopListening]);

  const submitDecision = useCallback(
    async (decisionText: string, choiceIndex?: number) => {
      const trimmed = decisionText.trim();
      if (!trimmed || isLoadingTurnRef.current || gameEndedRef.current) return;

      const session = sessionRef.current;
      handleInterruptForInput();
      consecutiveSilentTimeoutsRef.current = 0;
      const reaction = classifyMicroReaction(
        trimmed,
        blueprint.ambience ?? 'room',
        isCasualTheme(blueprint.theme),
        gameState.turnCount
      );
      engineRef.current?.playImmediateAck(blueprint.ambience ?? 'room');
      engineRef.current?.playMicroReaction?.(reaction.kind, gameState.turnCount);
      if (
        (reaction.kind === 'physical_rush' || reaction.kind === 'urgent_panic') &&
        typeof navigator !== 'undefined' &&
        'vibrate' in navigator
      ) {
        try {
          navigator.vibrate(18);
        } catch {
          // ignore vibration permission errors on restricted mobile browsers
        }
      }
      engineRef.current?.startThinkingLoop();
      setCrisisSecondsLeft(null);
      setTurnError('');
      setInputFocusSignal(0);
      setPendingActionText(trimmed);
      setPendingReactionLine(reaction.caption);
      isLoadingTurnRef.current = true;
      setIsLoadingTurn(true);

      try {
        const isBuiltin = Boolean(getStoryById(gameState.storyId));
        const previousRunMemory = getLastRunMemory(gameState.storyId);
        const res = await fetch('/api/story/turn', {
          method: 'POST',
          headers: {
            ...getApiHeaders(),
            Accept: 'text/event-stream, application/json',
          },
          body: JSON.stringify({
            storyId: gameState.storyId,
            playerInput: trimmed,
            choiceIndex,
            pacingMode: runningModeRef.current ? 'running' : 'standard',
            state: gameState,
            ...(previousRunMemory ? { previousRunMemory } : {}),
            ...(isBuiltin ? {} : { customBlueprint: blueprint }),
          }),
        });

        if (session !== sessionRef.current) return;

        if (res.status === 401) {
          clearStoredPasscode();
          engineRef.current?.stopThinkingLoop();
          setNeedsPasscode(true);
          setPendingActionText(null);
          setPendingReactionLine(null);
          isLoadingTurnRef.current = false;
          setIsLoadingTurn(false);
          return;
        }

        const contentType = res.headers.get('content-type') ?? '';
        let payload: (DirectorTurnResponse & { error?: string }) | null = null;

        if (res.ok && contentType.includes('text/event-stream') && res.body) {
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';

          const handleSseBlock = (block: string) => {
            const lines = block.split(/\r?\n/);
            let eventName = 'message';
            const dataLines: string[] = [];
            for (const line of lines) {
              if (line.startsWith('event:')) {
                eventName = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataLines.push(line.slice(5).trim());
              }
            }
            if (dataLines.length === 0) return;
            const parsed = JSON.parse(dataLines.join('\n')) as unknown;
            if (eventName === 'segment0') {
              const segData = parsed as {
                segment?: DirectorTurnResponse['segments'][number];
              };
              if (session === sessionRef.current && segData.segment) {
                prefetchSegment(segData.segment, blueprint);
              }
            } else if (eventName === 'turn') {
              payload = parsed as DirectorTurnResponse;
            } else if (eventName === 'error') {
              const errData = parsed as { error?: string };
              throw new Error(errData.error || 'เกิดข้อผิดพลาดในการส่งคำสั่ง');
            }
          };

          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const blocks = buffer.split(/\r?\n\r?\n/);
            buffer = blocks.pop() ?? '';
            for (const block of blocks) {
              if (block.trim()) handleSseBlock(block);
            }
          }
          if (buffer.trim()) {
            handleSseBlock(buffer);
          }

          if (session !== sessionRef.current) return;
          if (!payload) {
            throw new Error('ไม่ได้รับข้อมูลตอบกลับจากเซิร์ฟเวอร์');
          }
        } else {
          payload = (await res.json()) as DirectorTurnResponse & {
            error?: string;
          };
          if (session !== sessionRef.current) return;

          if (!res.ok) {
            engineRef.current?.stopThinkingLoop();
            setTurnError(
              res.status === 413
                ? `ข้อความยาวเกินไป ลองย่อให้สั้นลง (ไม่เกิน ${MAX_INPUT_LENGTH} ตัวอักษร)`
                : res.status === 429
                  ? 'ส่งคำสั่งถี่เกินไป กรุณารอสักครู่แล้วลองใหม่'
                  : payload.error || 'เกิดข้อผิดพลาดในการส่งคำสั่ง'
            );
            if (drivingModeRef.current) {
              engineRef.current?.playMicClick('close');
            }
            setPendingActionText(null);
            setPendingReactionLine(null);
            isLoadingTurnRef.current = false;
            setIsLoadingTurn(false);
            return;
          }
        }

        setCustomInput('');
        const turn: DirectorTurnResponse = payload;
        const updatedState = applyTurnToGameState(gameState, turn, trimmed);
        const turnConsequences = diffTurnConsequences(
          gameState,
          updatedState,
          blueprint
        );
        const foundNewClue =
          updatedState.cluesFound.length > gameState.cluesFound.length;
        const newestClue = foundNewClue
          ? (turn.newClues?.[turn.newClues.length - 1] ??
            updatedState.cluesFound[updatedState.cluesFound.length - 1])
          : undefined;

        gameEndedRef.current = updatedState.ended;
        if (updatedState.ended) {
          setEndingRevealed(false);
        }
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
        setPeakTension((prev) => Math.max(prev, updatedState.tension));
        setCurrentTurn(turn);
        engineRef.current?.setWorldAtmosphere({
          lightsOn: updatedState.worldState.lightsOn,
          tension: updatedState.tension,
        });
        setPendingActionText(null);
        setPendingReactionLine(null);
        isLoadingTurnRef.current = false;
        setIsLoadingTurn(false);

        const surfaceConsequences = () => {
          if (turnConsequences.length === 0) return;
          if (turnConsequences.some((c) => c.tone === 'positive')) {
            engineRef.current?.playRunnerCue?.('reward');
          }
          setConsequences(turnConsequences);
          if (consequenceTimerRef.current) {
            clearTimeout(consequenceTimerRef.current);
          }
          consequenceTimerRef.current = setTimeout(
            () => setConsequences([]),
            4500
          );
        };

        const result = await playQueue(turn.segments, blueprint, {
          record: true,
          onComplete: () => {
            if (foundNewClue) {
              triggerClueFeedback(newestClue);
            }
            surfaceConsequences();
            if (updatedState.ended) {
              setEndingRevealed(true);
              engineRef.current?.playSfx(
                resolveEndingSfx(updatedState.endingId, updatedState.tension)
              );
            } else {
              if (
                !voiceEchoPlayedRef.current &&
                updatedState.tension >= 70 &&
                !isCasualTheme(blueprint.theme) &&
                playerVoiceEchoClipsRef.current.length > 0
              ) {
                const echoClip =
                  playerVoiceEchoClipsRef.current[
                    playerVoiceEchoClipsRef.current.length - 1
                  ];
                if (echoClip) {
                  voiceEchoPlayedRef.current = true;
                  void engineRef.current?.playPlayerVoiceEcho(
                    echoClip,
                    blueprint.ambience === 'car' ? 'phone_call' : 'haunted_tape'
                  );
                }
              }
              if (micSupported) {
                scheduleDrivingAutoListen();
              }
            }
          },
        });

        // If playback was skipped on an ending turn, still reveal summary and play ending sting
        if (!result.completed && session === sessionRef.current) {
          surfaceConsequences();
          if (updatedState.ended) {
            setEndingRevealed(true);
            engineRef.current?.playSfx(
              resolveEndingSfx(updatedState.endingId, updatedState.tension)
            );
          }
        }
      } catch {
        if (session !== sessionRef.current) return;
        engineRef.current?.stopThinkingLoop();
        setTurnError('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ กรุณาลองใหม่');
        if (drivingModeRef.current) {
          engineRef.current?.playMicClick('close');
        }
        setPendingActionText(null);
        setPendingReactionLine(null);
        isLoadingTurnRef.current = false;
        setIsLoadingTurn(false);
      }
    },
    [
      gameState,
      blueprint,
      handleInterruptForInput,
      prefetchSegment,
      playQueue,
      triggerClueFeedback,
      micSupported,
      scheduleDrivingAutoListen,
    ]
  );

  useEffect(() => {
    submitDecisionRef.current = submitDecision;
  }, [submitDecision]);

  // Timed Crisis countdown: auto-triggers consequence if player freezes past 0s
  const crisisSeconds = currentTurn.crisis?.seconds ?? null;
  const crisisTimeoutAction = currentTurn.crisis?.timeoutAction ?? null;

  // Diegetic idle nudge if the player sits silent >14s after audio playback finishes
  const isIdleNudgeEligible =
    started &&
    !gameState.ended &&
    !isLoadingTurn &&
    !isPlayingQueue &&
    !isBuffering &&
    !isListening &&
    crisisSecondsLeft === null &&
    customInput.trim().length === 0;

  useEffect(() => {
    if (!isIdleNudgeEligible) {
      return;
    }
    const warningTimer = gameOptions.voiceOnlyMode
      ? window.setTimeout(() => {
          setDeadAirWarning({ turn: gameState.turnCount, active: true });
        }, DEAD_AIR_WARNING_DELAY_MS)
      : null;
    if (nudgedTurnRef.current === gameState.turnCount) {
      return () => {
        if (warningTimer !== null) window.clearTimeout(warningTimer);
        setDeadAirWarning(null);
      };
    }
    const timer = window.setTimeout(() => {
      nudgedTurnRef.current = gameState.turnCount;
      if (gameOptions.voiceOnlyMode) {
        engineRef.current?.playSfx(
          blueprint.ambience === 'car' ? 'radio_static' : 'knock'
        );
      }
      setIdleNudge({
        turn: gameState.turnCount,
        text: buildIdleNudgeLine(
          blueprint.companionMode?.enabled
            ? blueprint.companionMode.name
            : undefined,
          gameState.worldState.locationLabel,
          gameState.turnCount
        ),
      });
    }, IDLE_NUDGE_DELAY_MS);
    return () => {
      if (warningTimer !== null) window.clearTimeout(warningTimer);
      window.clearTimeout(timer);
      setIdleNudge(null);
      setDeadAirWarning(null);
    };
  }, [
    isIdleNudgeEligible,
    gameOptions.voiceOnlyMode,
    gameState.turnCount,
    gameState.worldState.locationLabel,
    blueprint.ambience,
    blueprint.companionMode?.enabled,
    blueprint.companionMode?.name,
  ]);

  const visibleIdleNudge =
    isIdleNudgeEligible && idleNudge?.turn === gameState.turnCount
      ? idleNudge.text
      : null;

  useEffect(() => {
    if (
      !started ||
      crisisSeconds === null ||
      !crisisTimeoutAction ||
      isPlayingQueue ||
      isLoadingTurn ||
      gameState.ended
    ) {
      return;
    }

    if (runningModeRef.current) {
      engineRef.current?.playRunnerCue('sprint');
    } else {
      engineRef.current?.playSfx('crisis_alarm');
    }
    let remaining = crisisSeconds;
    const initTimer = setTimeout(() => setCrisisSecondsLeft(remaining), 0);
    const interval = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearInterval(interval);
        setCrisisSecondsLeft(null);
        void submitDecisionRef.current(crisisTimeoutAction);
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
    gameState.turnCount,
    crisisSeconds,
    crisisTimeoutAction,
    isPlayingQueue,
    isLoadingTurn,
    gameState.ended,
  ]);

  // Auto-save per settled turn (NOT on every transcript segment)
  useEffect(() => {
    if (!started) return;
    if (gameState.ended) {
      if (gameState.endingId) {
        unlockEnding(gameState.storyId, gameState.endingId);
      }
      const outcomeLabel =
        gameState.endingOutcome === 'good'
          ? 'รอดสำเร็จ'
          : gameState.endingOutcome === 'bad'
            ? 'พลาดท่า'
            : 'จบแบบก้ำกึ่ง';
      const memoryParts = [
        gameState.endingTitle ? `จบ "${gameState.endingTitle}" (${outcomeLabel})` : `รอบก่อน${outcomeLabel}`,
        gameState.worldState?.locationLabel ? `จุดสุดท้าย: ${gameState.worldState.locationLabel}` : '',
        gameState.endingSummary ? gameState.endingSummary : '',
      ].filter(Boolean);
      if (memoryParts.length > 0) {
        saveLastRunMemory(gameState.storyId, memoryParts.join(' — '));
      }
      clearSavedRun(gameState.storyId);
      engineRef.current?.stopHeartbeat();
      return;
    }
    if (isLoadingTurn) return;
    saveRun(gameState, currentTurn, transcriptRef.current);
  }, [started, gameState, currentTurn, isLoadingTurn]);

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

  // After a reload, put a Co-op player back into the seat they had (same id, role and pending action)
  useEffect(() => {
    const saved = readMultiplayerSession();
    if (!saved) return;
    let cancelled = false;
    fetch(`/api/rooms/${encodeURIComponent(saved.code)}`, {
      headers: { ...getApiHeaders(), 'x-ivoice-player': saved.playerId },
      cache: 'no-store',
    })
      .then(async (res) => {
        if (cancelled) return;
        if (!res.ok) {
          if (res.status === 404) clearMultiplayerSession();
          return;
        }
        const data = (await res.json()) as { room?: RoomPublicView };
        if (cancelled) return;
        if (data.room?.selfPublicId) {
          handleEnterMultiplayerStage(data.room, saved.playerId);
        } else {
          clearMultiplayerSession();
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [handleEnterMultiplayerStage]);

  const handleExitMultiplayer = useCallback(() => {
    setMpSession(null);
    setMpInitialCode('');
    setMpMode('none');
    setIsMuted(engineRef.current?.isMuted() ?? false);
    if (
      typeof window !== 'undefined' &&
      window.location.search.includes('room=')
    ) {
      const url = new URL(window.location.href);
      url.searchParams.delete('room');
      window.history.replaceState({}, '', url.toString());
    }
  }, []);

  const handleOpenMultiplayer = useCallback((storyId?: string) => {
    if (typeof storyId === 'string' && storyId.trim()) {
      setMpSelectedStoryId(storyId);
    }
    setMpMode('lobby');
  }, []);

  // Desktop keyboard shortcuts: 1-3 pick suggested choice, N toggles notes, M toggles mute
  useEffect(() => {
    if (!started || needsPasscode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        setPauseOverlayTab((v) => (v ? null : 'notes'));
        return;
      }
      if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        handleToggleMute();
        return;
      }
      if (
        !gameState.ended &&
        !showNotes &&
        !isLoadingTurn &&
        (e.key === '1' || e.key === '2' || e.key === '3')
      ) {
        const idx = Number(e.key) - 1;
        const choice = currentTurn.choices[idx];
        if (choice) {
          e.preventDefault();
          void submitDecision(choice.label, idx);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    started,
    needsPasscode,
    gameState.ended,
    showNotes,
    isLoadingTurn,
    currentTurn.choices,
    handleToggleMute,
    submitDecision,
  ]);

  if (!started) {
    if (mpMode === 'stage' && mpSession) {
      return (
        <div key="view-coop" className="ivoice-page-enter">
          <MultiplayerStage
            initialRoom={mpSession.room}
            playerId={mpSession.playerId}
            ensureEngine={ensureEngine}
            engineRef={engineRef}
            onExit={handleExitMultiplayer}
          />
        </div>
      );
    }

    if (mpMode === 'lobby') {
      return (
        <div key="view-lobby" className="ivoice-page-enter">
          <MultiplayerLobby
            initialStoryId={mpSelectedStoryId ?? gameState.storyId}
            initialJoinCode={mpInitialCode}
            onBack={handleExitMultiplayer}
            onUnlockAudio={handleUnlockMultiplayerAudio}
            onEnterStage={handleEnterMultiplayerStage}
          />
        </div>
      );
    }

    return (
      <div key="view-start" className="ivoice-page-enter">
        <StartScreen
          initialStoryId={mpSelectedStoryId ?? gameState.storyId}
          onNewGame={handleStartGame}
          onResume={handleResumeGame}
          onMultiplayer={handleOpenMultiplayer}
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
      </div>
    );
  }

  const isTapeSpeaking = activeSegment?.speaker === 'tape';
  const lightsOut = !gameState.worldState.lightsOn;
  const darkness = 0.14 + (gameState.tension / 100) * 0.16;
  const flickers =
    lightsOut && gameState.tension >= 50 && gameOptions.vhsEffects;
  const isVisualMinimap = gameOptions.visualMode === 'visual-minimap';
  const isStoryRunning = isPlayingQueue || isBuffering || isLoadingTurn;
  const backdropUrl = isVisualMinimap
    ? getSceneBackgroundImage(blueprint, gameState.worldState.sceneMap)
    : null;
  const hasMap =
    isVisualMinimap &&
    Boolean(gameState.worldState.sceneMap) &&
    !gameState.ended;

  const speakerMeta = (
    <div className="flex flex-wrap items-center gap-2 text-xs tracking-wide">
      {isListening && (
        <span className="inline-flex items-center gap-1 font-mono text-xs text-red-400">
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 animate-pulse motion-reduce:animate-none rounded-full bg-red-500"
          />
          REC
        </span>
      )}
      <span
        className={
          isTapeSpeaking || activeSegment?.mood === 'panic'
            ? 'font-medium text-red-400'
            : activeSegment?.mood === 'revelation'
              ? 'font-medium text-foreground'
              : 'text-muted-foreground'
        }
      >
        {isLoadingTurn
          ? 'บันทึกคำสั่งแล้ว'
          : activeSegment
            ? formatSpeakerLabel(blueprint, activeSegment.speaker)
            : null}
      </span>
      {gameState.tension >= 70 && !gameState.ended && (
        <span className="rounded-[2px] border border-red-700/60 bg-red-950/30 px-2 py-0.5 font-mono text-xs text-red-300">
          {gameState.tension >= 85 ? 'วิกฤต!' : 'ตึงเครียดสูง'}
        </span>
      )}
    </div>
  );

  const feedbackOverlays = (
    <>
      {needsAudioTap && !gameState.ended && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() =>
            void playQueue(currentTurn.segments, blueprint, {
              record: false,
              checkAudioResume: true,
              onComplete: () => {
                if (micSupported) scheduleDrivingAutoListen();
              },
            })
          }
          aria-label="แตะเพื่อเปิดเสียงเทป"
          className="min-h-[44px] touch-manipulation rounded-[2px]"
        >
          แตะเพื่อเปิดเสียงเทป
        </Button>
      )}
      {currentTurn.crisis &&
        crisisSecondsLeft !== null &&
        !isPlayingQueue &&
        !isLoadingTurn &&
        !gameState.ended && (
          <div
            role="alert"
            className="flex w-full max-w-md items-center justify-between gap-4 border-l-2 border-red-700 bg-card/90 px-3 py-2 text-left text-xs"
          >
            <span className="text-foreground">{currentTurn.crisis.prompt}</span>
            <span className="shrink-0 font-mono text-red-400 tabular-nums">
              {crisisSecondsLeft}s
            </span>
          </div>
        )}

      {latestClueToast && !gameState.ended && (
        <p
          role="status"
          className="border-l-2 border-accent pl-3 text-xs text-foreground/90 ivoice-subtitle-shadow"
        >
          เบาะแสใหม่: {latestClueToast}
        </p>
      )}

      {consequences.length > 0 && !gameState.ended && (
        <div role="status" className="flex flex-wrap items-center gap-2">
          {consequences.map((item) => (
            <span
              key={item.id}
              className={`ivoice-popover-enter border-l-2 bg-card/90 px-2.5 py-1 text-xs ${
                item.tone === 'warning'
                  ? 'border-red-700 text-red-300'
                  : item.tone === 'positive'
                    ? 'border-zinc-400 text-foreground'
                    : 'border-zinc-600 text-muted-foreground'
              }`}
            >
              {item.label}
            </span>
          ))}
        </div>
      )}

      {/* Dedicated non-nested Driving Mode tap target */}
      {effectiveDrivingMode && !gameState.ended && (
        <Button
          type="button"
          variant={isListening ? 'default' : 'secondary'}
          onClick={handleToggleMic}
          disabled={isLoadingTurn || isTranscribing}
          aria-label="แตะเพื่อพูดหรือแทรกเสียงในโหมดขับรถ"
          className="min-h-[44px] w-full max-w-md whitespace-normal rounded-[2px] px-4 py-3 text-xs leading-relaxed"
        >
          {isTranscribing
            ? 'กำลังแปลงเสียงเป็นข้อความ...'
            : drivingPaused
              ? 'พักโหมดขับรถแล้ว · แตะที่นี่เพื่อฟังต่อ'
              : 'โหมดขับรถเปิดอยู่ · แตะที่นี่เพื่อพูด (คำสั่ง: "ฟังซ้ำ", "หยุดก่อน", "ขอคำใบ้")'}
        </Button>
      )}

      {/* Pocket-safe Hands-Free Running Mode HUD */}
      {effectiveRunningMode && !gameState.ended && (
        <div
          role="region"
          aria-label="แผงควบคุมโหมดวิ่ง"
          className="flex w-full max-w-md flex-col gap-2 rounded-[2px] border border-border bg-card/95 p-3 text-left"
        >
          <div className="flex items-center justify-between gap-2">
            <Badge
              variant={crisisSecondsLeft !== null ? 'crimson' : 'muted'}
              className="font-mono text-[11px]"
            >
              {crisisSecondsLeft !== null ? 'SPRINT' : 'RUNNING MODE'}
            </Badge>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setRunningPaused((p) => {
                    const next = !p;
                    if (next) stopListening();
                    return next;
                  });
                }}
                className="min-h-[44px] px-2.5 text-xs text-muted-foreground hover:text-foreground"
              >
                {runningPaused ? 'ฟังต่อ' : 'พักฟัง'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setRunningMode(false);
                  setRunningPaused(false);
                  stopListening();
                }}
                className="min-h-[44px] px-2.5 text-xs text-muted-foreground hover:text-foreground"
              >
                ออกโหมดวิ่ง
              </Button>
            </div>
          </div>

          <Button
            type="button"
            variant={isListening ? 'default' : 'secondary'}
            onClick={handleToggleMic}
            disabled={isLoadingTurn || isTranscribing}
            aria-label="แตะพื้นที่กว้างเพื่อพูดหรือแทรกเสียงในโหมดวิ่ง"
            className="min-h-[112px] w-full flex-col gap-1 whitespace-normal rounded-[2px] border border-border px-4 py-4 text-center text-sm font-medium"
          >
            <span>
              {isTranscribing
                ? 'กำลังแปลงเสียงเป็นข้อความ...'
                : isListening
                  ? 'กำลังฟังอยู่ — พูดคำสั่งได้เลย'
                  : runningPaused
                    ? 'พักโหมดวิ่งแล้ว — แตะเพื่อฟังต่อ'
                    : 'แตะตรงไหนก็ได้เพื่อพูดแทรก'}
            </span>
            <span className="text-xs font-normal text-muted-foreground">
              &ldquo;อ่านตัวเลือก&rdquo; · &ldquo;ข้อ 1–3&rdquo; · &ldquo;ฟังซ้ำ&rdquo; · &ldquo;พักก่อน&rdquo;
            </span>
          </Button>
        </div>
      )}
    </>
  );

  return (
    <div key="view-solo" className="ivoice-page-enter">
      <main
        className={`mx-auto flex min-h-dvh flex-col justify-between px-4 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-8 sm:py-4 ${
          isVisualMinimap && !gameState.ended ? 'max-w-7xl' : 'max-w-3xl'
        } ${impactFlash ? 'ivoice-shake' : ''}`}
      >
        {/* Living Cinema Scene Backdrop */}
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0">
          {isVisualMinimap && backdropUrl && (
            <div
              data-testid="stage-scene-bg"
              className={`absolute inset-0 bg-cover bg-center transition-opacity duration-500 ${
                lightsOut ? 'opacity-80' : 'opacity-95'
              }`}
              style={{ backgroundImage: `url(${backdropUrl})` }}
            />
          )}
          {isVisualMinimap && (
            <div
              className={`absolute inset-0 transition-colors duration-300 ${
                !isStoryRunning && !gameState.ended
                  ? 'bg-[#060607]/72'
                  : 'bg-gradient-to-t from-[#060607]/90 via-[#060607]/15 via-40% to-[#060607]/30'
              }`}
            />
          )}
          {gameState.tension >= 70 && (
            <div
              className="absolute inset-0 transition-opacity duration-700"
              style={{
                background:
                  'radial-gradient(ellipse at center, transparent 52%, rgba(153, 27, 27, 0.26) 100%)',
              }}
            />
          )}
        </div>

        {gameOptions.vhsEffects && (
          <div
            aria-hidden="true"
            className="ivoice-vhs-scanlines pointer-events-none fixed inset-0 z-10 opacity-30"
          />
        )}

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

        {/* Lights-out dimmer: sits at z-10 underneath interactive stage layers (z-20) */}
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

        <StageHeader
          episodeTitle={blueprint.title}
          clockTime={gameState.clockTime}
          locationLabel={gameState.worldState.locationLabel}
          isLiveIndicatorActive={
            isListening || (isPlayingQueue && isTapeSpeaking)
          }
          cluesCount={gameState.cluesFound.length}
          clueFlash={clueFlash}
          showNotes={pauseOverlayTab === 'notes'}
          isMuted={isMuted}
          onBack={handleBackToMenu}
          backLabel="เมนู"
          backAriaLabel="กลับไปหน้าเมนู"
          onToggleNotes={() =>
            setPauseOverlayTab((v) => (v === 'notes' ? null : 'notes'))
          }
          onToggleMute={handleToggleMute}
          hasMap={hasMap}
          showMap={pauseOverlayTab === 'map'}
          onToggleMap={() =>
            setPauseOverlayTab((v) => (v === 'map' ? null : 'map'))
          }
          notesLabel="กระเป๋า"
          minutesLeft={gameState.worldState.minutesLeft}
          tension={gameState.tension}
          narrativeFrame={gameState.worldState.narrativeFrame}
          escapeProgress={gameState.worldState.offScript?.escapeProgress}
          threatStatus={gameState.worldState.offScript?.threatStatus}
          masterVolume={gameOptions.masterVolume}
          onVolumeChange={handleVolumeChange}
        />

        <StageNotesDrawer
          open={pauseOverlayTab !== null}
          initialTab={pauseOverlayTab === 'map' ? 'map' : 'notes'}
          onClose={() => setPauseOverlayTab(null)}
          blueprint={blueprint}
          worldState={gameState.worldState}
          cluesFound={gameState.cluesFound}
          transcript={transcript}
          sceneMap={hasMap ? gameState.worldState.sceneMap : null}
          companionName={blueprint.companionMode?.name}
          actionsDisabled={isLoadingTurn || gameState.ended}
          onSelectNode={(node) => {
            setPauseOverlayTab(null);
            handlePrefillInput(`เดินไปที่${node.label}`);
          }}
          onSelectItem={(item) => {
            setPauseOverlayTab(null);
            handlePrefillInput(`เก็บ${item.name}`);
          }}
          onUseInventoryItem={(item) => {
            setPauseOverlayTab(null);
            handlePrefillInput(`ใช้${item} `);
          }}
        />

        {/* Cinema Stage Body (2-Beat HUD or Ending Summary) */}
        {gameState.ended ? (
          <section className="relative z-20 my-auto py-4">
            {!endingRevealed && (isPlayingQueue || isBuffering) ? (
              <div className="mx-auto flex max-w-xl flex-col items-center gap-3 text-center">
                <div className="ivoice-subtitle-shadow w-full">
                  {activeSegment ? (
                    <TypewriterSubtitle
                      text={activeSegment.text}
                      isPlaying={isPlayingQueue}
                      mood={activeSegment.mood}
                      instant={skippedCurrent}
                      durationMs={activeDurationMs}
                      isAudioActive={!isBuffering}
                    />
                  ) : null}
                </div>
                <p className="text-sm font-medium text-foreground">
                  กำลังเล่นบทสรุปสุดท้าย...
                </p>
                {isPlayingQueue && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleSkipAudio}
                    aria-label="ข้ามเสียงพากย์ปัจจุบัน"
                    className="min-h-[44px] text-xs text-muted-foreground hover:text-foreground"
                  >
                    <span>ข้าม</span>
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                )}
              </div>
            ) : (
              <CaseTapeSummary
                storyId={blueprint.id}
                endingIds={blueprint.endings.map((e) => e.id)}
                endingId={gameState.endingId}
                storyTitle={blueprint.title}
                clockTime={gameState.clockTime}
                endingTitle={gameState.endingTitle}
                endingSummary={gameState.endingSummary}
                cluesCount={gameState.cluesFound.length}
                totalKeyClues={blueprint.keyClues?.length}
                keyCluesFound={countKeyCluesFound(
                  gameState.cluesFound,
                  blueprint.keyClues
                )}
                peakTension={peakTension}
                castTrust={[
                  {
                    name: blueprint.cast.mint.name,
                    value: gameState.trust.mint,
                  },
                  {
                    name: blueprint.cast.knight.name,
                    value: gameState.trust.knight,
                  },
                ]}
                recapHistory={gameState.history}
                recapLocationLabels={gameState.worldState.sceneMap?.nodes
                  .filter((n) => n.status === 'visited')
                  .map((n) => n.label)}
                shareCopied={shareCopied}
                onCopyShare={() => void handleCopyShare()}
                onOpenNotes={() => setPauseOverlayTab('notes')}
                primaryActionLabel="เล่นใหม่อีกครั้ง"
                onPrimaryAction={() => void handleStartGame(blueprint)}
                secondaryActionLabel="เลือกตลับเทปอื่น"
                onSecondaryAction={handleBackToMenu}
              />
            )}
          </section>
        ) : isStoryRunning ? (
          /* Beat 1: Clean Unobstructed Scene + Lower-Third Movie Subtitles + Quiet Skip */
          <section className="relative z-20 flex w-full flex-1 flex-col justify-end pt-4 pb-2">
            {/* Lower-Third Movie Subtitle Zone (or vertically centered in Audio-Only mode) */}
            <div
              className={`mx-auto flex w-full max-w-2xl flex-col items-center gap-2.5 text-center ${
                isVisualMinimap ? 'mt-auto pb-8 sm:pb-12' : 'my-auto py-8'
              }`}
            >
              {speakerMeta}
              {isLoadingTurn ? (
                <TurnProcessingBeat
                  actions={
                    pendingActionText
                      ? [{ playerName: 'คุณ', text: pendingActionText }]
                      : undefined
                  }
                  companionName={
                    blueprint.companionMode?.enabled
                      ? blueprint.companionMode.name.trim() || undefined
                      : undefined
                  }
                  locationLabel={gameState.worldState.locationLabel}
                  reactionLine={pendingReactionLine}
                />
              ) : activeSegment ? (
                <div className="ivoice-subtitle-shadow w-full">
                  <TypewriterSubtitle
                    text={activeSegment.text}
                    isPlaying={isPlayingQueue}
                    mood={activeSegment.mood}
                    instant={skippedCurrent}
                    durationMs={activeDurationMs}
                    isAudioActive={!isBuffering}
                    className="text-lg leading-relaxed sm:text-xl"
                  />
                </div>
              ) : isBuffering ? (
                <TypewriterSubtitle
                  text=""
                  isPlaying={isPlayingQueue}
                  isAudioActive={false}
                />
              ) : null}

              {feedbackOverlays}

            {blueprint.goal && (
              <div
                role="region"
                aria-label="ภารกิจหลัก"
                className="hidden flex-wrap items-center justify-between gap-2 rounded-[2px] border border-border/80 bg-[#0E0E10]/90 px-3 py-2 text-xs sm:flex"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <Badge variant="crimson" className="shrink-0 font-mono">
                    QUEST
                  </Badge>
                  <span className="text-foreground">{blueprint.goal}</span>
                </div>
                {gameState.worldState.minutesLeft > 0 && (
                  <span className="shrink-0 font-mono text-muted-foreground tabular-nums">
                    เหลือ {gameState.worldState.minutesLeft} นาที
                  </span>
                )}
              </div>
            )}

            {hasMap &&
              pauseOverlayTab === null &&
              gameState.worldState.sceneMap && (
                <MinimalMinimap
                  sceneMap={gameState.worldState.sceneMap}
                  theme={blueprint.theme}
                  companionName={blueprint.companionMode?.name}
                  defaultExpanded={false}
                  disabled={isLoadingTurn}
                  onSelectNode={(node) => {
                    handlePrefillInput(`เดินไปที่${node.label}`);
                  }}
                  onSelectItem={(item) => {
                    handlePrefillInput(`เก็บ${item.name}`);
                  }}
                />
              )}
            </div>

            {turnError && (
              <p role="alert" className="text-center text-xs text-red-400">
                {turnError}
              </p>
            )}

            <div className="flex w-full items-center justify-between gap-2 border-t border-border/40 pt-2">
              <span className="truncate text-xs text-muted-foreground">
                {isLoadingTurn ? 'กำลังประมวลผลเหตุการณ์...' : 'กำลังเล่าเรื่อง'}
              </span>
              {isPlayingQueue && (
                <div className="flex shrink-0 items-center gap-1">
                  {micSupported && !isLoadingTurn && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={handleToggleMic}
                      aria-label="พูดแทรกกลางประโยค"
                      className="min-h-[44px] touch-manipulation gap-1.5 px-2.5 text-xs text-foreground hover:text-accent"
                    >
                      <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>พูดแทรก</span>
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleSkipAudio}
                    aria-label="ข้ามเสียงพากย์ปัจจุบัน"
                    className="min-h-[44px] touch-manipulation px-2 text-xs text-muted-foreground hover:text-foreground"
                  >
                    <span>ข้าม</span>
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </div>
              )}
            </div>
          </section>
        ) : (
          /* Beat 2: Director's Wide Stage (Left: Voice/Choices, Right: Quest + Live Zone Map) */
          <section
            className={`relative z-20 mx-auto my-auto w-full py-2 sm:py-4 ${
              hasMap || blueprint.goal
                ? 'grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start lg:gap-8'
                : 'flex max-w-2xl flex-col gap-3.5 sm:gap-5'
            }`}
          >
            <div
              className={
                hasMap || blueprint.goal
                  ? 'flex flex-col gap-3.5 sm:gap-5 lg:col-span-7'
                  : 'flex flex-col gap-3.5 sm:gap-5'
              }
            >
              {/* Layer 1: Character Quote Card */}
              <div className="flex flex-col gap-1.5 border-l-2 border-accent pl-4">
                <div className="flex items-center justify-between gap-2">
                  {speakerMeta}
                  {activeSegment && !isLoadingTurn && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => void handleReplayTurn()}
                      aria-label="ฟังเสียงเทิร์นนี้ซ้ำทั้งหมด"
                      className="min-h-[44px] px-2 text-xs text-muted-foreground hover:text-foreground"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>ฟังซ้ำ</span>
                    </Button>
                  )}
                </div>

                {activeSegment && (
                  <div className="ivoice-subtitle-shadow">
                    <TypewriterSubtitle
                      text={activeSegment.text}
                      isPlaying={false}
                      mood={activeSegment.mood}
                      instant
                      durationMs={activeDurationMs}
                      isAudioActive={!isBuffering}
                      className="text-lg leading-relaxed sm:text-xl"
                    />
                  </div>
                )}
              </div>

              {feedbackOverlays}

              {turnError && (
                <p role="alert" className="text-center text-xs text-red-400">
                  {turnError}
                </p>
              )}

              {visibleIdleNudge && (
                <p
                  role="status"
                  aria-live="polite"
                  data-testid="idle-nudge"
                  className="border-l-2 border-border bg-card/85 px-3 py-2 text-left text-xs text-foreground/90"
                >
                  {visibleIdleNudge}
                </p>
              )}

              {/* Layers 2 & 3: Tactile Choice Cards + Single-Row Voice/Text Dock */}
              <StageActionBar
                micSupported={micSupported}
                isListening={isListening}
                isTranscribing={isTranscribing}
                interimTranscript={interimTranscript}
                micError={micError}
                onToggleMic={handleToggleMic}
                micIdleLabel="กดเพื่อพูดโต้ตอบ"
                customInput={customInput}
                onCustomInputChange={setCustomInput}
                maxInputLength={MAX_INPUT_LENGTH}
                inputPlaceholder="หรือพิมพ์สิ่งที่คุณจะพูด / ทำ..."
                inputAriaLabel="พิมพ์สิ่งที่คุณจะพูดหรือทำ"
                submitAriaLabel="ส่งคำสั่ง"
                isDisabled={isLoadingTurn}
                onSubmitText={(text) => void submitDecision(text)}
                choices={currentTurn.choices}
                onSelectChoice={(choice: StoryChoice, index: number) =>
                  void submitDecision(choice.label, index)
                }
                focusSignal={inputFocusSignal}
                voiceProvider={voiceProvider}
                noThaiVoice={noThaiVoice}
                showDevVoiceHint
                showFreeformTip={gameState.turnCount === 0}
                voiceOnlyMode={gameOptions.voiceOnlyMode}
                deadAirWarning={Boolean(
                  gameOptions.voiceOnlyMode &&
                    isIdleNudgeEligible &&
                    deadAirWarning?.turn === gameState.turnCount &&
                    deadAirWarning.active
                )}
              />
            </div>

            {(hasMap || blueprint.goal) && (
              <aside className="flex flex-col gap-3 lg:col-span-5 lg:sticky lg:top-20">
                {blueprint.goal && (
                  <div
                    role="region"
                    aria-label="ภารกิจหลัก"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-border bg-card/95 px-3 py-2.5 text-xs sm:text-sm"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <Badge variant="spotlight" className="shrink-0 font-mono">
                        QUEST
                      </Badge>
                      <span className="text-foreground">{blueprint.goal}</span>
                    </div>
                    {gameState.worldState.minutesLeft > 0 && (
                      <span className="shrink-0 font-mono text-muted-foreground tabular-nums">
                        เหลือ {gameState.worldState.minutesLeft} นาที
                      </span>
                    )}
                  </div>
                )}

                {hasMap &&
                  pauseOverlayTab === null &&
                  gameState.worldState.sceneMap && (
                    <MinimalMinimap
                      sceneMap={gameState.worldState.sceneMap}
                      theme={blueprint.theme}
                      companionName={blueprint.companionMode?.name}
                      disabled={isLoadingTurn}
                      onSelectNode={(node) => {
                        handlePrefillInput(`เดินไปที่${node.label}`);
                      }}
                      onSelectItem={(item) => {
                        handlePrefillInput(`เก็บ${item.name}`);
                      }}
                    />
                  )}
              </aside>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
