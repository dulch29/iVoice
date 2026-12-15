'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { Eye, EyeOff, FastForward, Headphones, RotateCcw } from 'lucide-react';
import {
  CaseTapeSummary,
  countKeyCluesFound,
} from '@/components/CaseTapeSummary';
import { PasscodePrompt } from '@/components/PasscodePrompt';
import { InventoryPanel } from '@/components/stage/InventoryPanel';
import { MinimalMinimap } from '@/components/stage/MinimalMinimap';
import { SecretRoleReveal } from '@/components/stage/SecretRoleReveal';
import { StageActionBar } from '@/components/stage/StageActionBar';
import { StageHeader } from '@/components/stage/StageHeader';
import { StageNotesDrawer } from '@/components/stage/StageNotesDrawer';
import { useVoiceInput } from '@/components/stage/useVoiceInput';
import {
  formatSpeakerLabel,
  resolveEndingSfx,
  useVoicePlayback,
} from '@/components/stage/useVoicePlayback';
import {
  buildIdleNudgeLine,
  IDLE_NUDGE_DELAY_MS,
  TurnProcessingBeat,
} from '@/components/TurnProcessingBeat';
import { TypewriterSubtitle } from '@/components/TypewriterSubtitle';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { WaveformVisualizer } from '@/components/WaveformVisualizer';
import type { HorrorAudioEngine } from '@/lib/audio/soundscape';
import type { RoomPublicView } from '@/lib/multiplayer/types';
import { clearStoredPasscode, getApiHeaders } from '@/lib/security/client-auth';
import { buildShareText, copyText } from '@/lib/share';
import {
  diffTurnConsequences,
  type ConsequenceItem,
} from '@/lib/story/consequence-feed';
import {
  getGameOptions,
  updateGameOptions,
  useGameOptions,
} from '@/lib/storage/options';
import { unlockEnding } from '@/lib/storage/progress';
import { getSceneBackgroundImage } from '@/stories/registry';
import type { StoryChoice } from '@/stories/types';

const MAX_INPUT_LENGTH = 500;
const BASE_POLL_INTERVAL_MS = 2000;
const MAX_POLL_BACKOFF_MS = 16000;
const MAX_CONSECUTIVE_404 = 3;
const MP_SESSION_STORAGE_KEY = 'ivoice:mp-session';

function saveMultiplayerSession(code: string, playerId: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      MP_SESSION_STORAGE_KEY,
      JSON.stringify({ code, playerId })
    );
  } catch {
    // ignore storage failures
  }
}

export function clearMultiplayerSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(MP_SESSION_STORAGE_KEY);
  } catch {
    // ignore storage failures
  }
}

export function readMultiplayerSession(): { code: string; playerId: string } | null {
  if (typeof window === 'undefined') return null;
  try {
    const parsed = JSON.parse(
      window.sessionStorage.getItem(MP_SESSION_STORAGE_KEY) ?? 'null'
    ) as { code?: unknown; playerId?: unknown } | null;
    if (typeof parsed?.code === 'string' && typeof parsed?.playerId === 'string') {
      return { code: parsed.code, playerId: parsed.playerId };
    }
  } catch {
    // ignore storage failures / malformed JSON
  }
  return null;
}

export function MultiplayerStage({
  initialRoom,
  playerId,
  ensureEngine,
  engineRef,
  onExit,
}: {
  initialRoom: RoomPublicView;
  playerId: string;
  ensureEngine: () => Promise<HorrorAudioEngine>;
  engineRef: React.RefObject<HorrorAudioEngine | null>;
  onExit: () => void;
}) {
  const [room, setRoom] = useState<RoomPublicView>(initialRoom);
  const [isSubmittingAction, setIsSubmittingAction] = useState(false);
  const [isForcingResolve, setIsForcingResolve] = useState(false);
  const [isRematching, setIsRematching] = useState(false);
  const [isMuted, setIsMuted] = useState(false);

  // Sync mute state from shared HorrorAudioEngine on mount (no Solo/Co-op mute desync)
  useEffect(() => {
    setIsMuted(engineRef.current?.isMuted() ?? false);
  }, [engineRef]);
  const [showNotes, setShowNotes] = useState(false);
  const [customInput, setCustomInput] = useState('');
  const [clueFlash, setClueFlash] = useState(false);
  const [latestClueToast, setLatestClueToast] = useState<string | null>(null);
  const [crisisSecondsLeft, setCrisisSecondsLeft] = useState<number | null>(
    null
  );
  const [shareCopied, setShareCopied] = useState(false);
  const [needsPasscode, setNeedsPasscode] = useState(false);
  const [actionError, setActionError] = useState('');
  const [endingRevealed, setEndingRevealed] = useState(false);
  const [consequences, setConsequences] = useState<ConsequenceItem[]>([]);
  const [showSecretRole, setShowSecretRole] = useState(false);
  const [isVoting, setIsVoting] = useState(false);
  const [inputFocusSignal, setInputFocusSignal] = useState(0);
  const [rematchEpoch, setRematchEpoch] = useState(0);
  const [dismissedRoleKey, setDismissedRoleKey] = useState<string | null>(null);
  const [idleNudge, setIdleNudge] = useState<{
    turn: number;
    text: string;
  } | null>(null);
  const gameOptions = useGameOptions();

  const lastPlayedVersionRef = useRef(0);
  const missCountRef = useRef(0);
  const pollDelayRef = useRef(BASE_POLL_INTERVAL_MS);
  const mutationSeqRef = useRef(0);
  const pollAbortRef = useRef<AbortController | null>(null);
  const roomRef = useRef<RoomPublicView>(initialRoom);
  const prevGameStateRef = useRef(initialRoom.gameState);
  const prevClueCountRef = useRef(initialRoom.gameState.cluesFound.length);
  const prevTurnCountForRoleRef = useRef(initialRoom.gameState.turnCount);
  const lastWhisperRef = useRef<string | null>(null);
  const nudgedTurnVersionRef = useRef<number | null>(null);
  const clueFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clueToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const consequenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shareTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isResolvingRef = useRef(initialRoom.status === 'resolving');
  const handleForceResolveRef = useRef<
    (timeoutAction?: string) => Promise<void>
  >(async () => {});

  const blueprint = room.blueprint;
  const gameState = room.gameState;
  const currentTurn = room.currentTurn;
  const isResolving = room.status === 'resolving';
  const activeRoleKey = room.selfSecretRole
    ? `${room.code}:${room.selfSecretRole.id}:${rematchEpoch}`
    : null;
  const isRoleRevealOpen = Boolean(
    room.selfSecretRole &&
      !gameState.ended &&
      activeRoleKey !== null &&
      dismissedRoleKey !== activeRoleKey
  );

  useEffect(() => {
    roomRef.current = room;
  }, [room]);

  useEffect(() => {
    isResolvingRef.current = isResolving;
  }, [isResolving]);

  useEffect(() => {
    const prev = prevTurnCountForRoleRef.current;
    const curr = room.gameState.turnCount;
    prevTurnCountForRoleRef.current = curr;
    if (prev > 0 && curr === 0) {
      setRematchEpoch((e) => e + 1);
      setDismissedRoleKey(null);
    }
  }, [room.gameState.turnCount]);

  const bumpMutationSeq = useCallback(() => {
    mutationSeqRef.current += 1;
    pollAbortRef.current?.abort();
    pollAbortRef.current = null;
  }, []);

  // Persist seat in sessionStorage for mobile refresh recovery
  useEffect(() => {
    saveMultiplayerSession(room.code, playerId);
  }, [room.code, playerId]);

  // No leave beacon on pagehide: a reload looks the same as closing the tab, and leaving
  // would drop the seat (and secret role) before GameStage can restore it. The host can
  // force-resolve if someone really closed the tab.

  useEffect(() => {
    const engine = engineRef.current;
    return () => {
      engine?.stopSpeech();
      engine?.stopThinkingLoop();
      engine?.stopHeartbeat();
      if (clueFlashTimerRef.current) clearTimeout(clueFlashTimerRef.current);
      if (clueToastTimerRef.current) clearTimeout(clueToastTimerRef.current);
      if (shareTimerRef.current) clearTimeout(shareTimerRef.current);
    };
  }, [engineRef]);

  const getWaveformData = useCallback(
    (target: Uint8Array<ArrayBuffer>) =>
      engineRef.current?.getWaveformData(target) ?? false,
    [engineRef]
  );

  const playback = useVoicePlayback({
    engineRef,
    ensureEngine,
    onUnauthorized: () => setNeedsPasscode(true),
  });

  const {
    activeSegment,
    activeDurationMs,
    isPlayingQueue,
    isPlayingQueueRef,
    isBuffering,
    voiceProvider,
    noThaiVoice,
    skippedCurrent,
    needsAudioTap,
    impactFlash,
    playQueue,
    interruptQueue,
    skipAudio,
    replayTurn,
  } = playback;

  const triggerClueFeedback = useCallback(
    (newestClue?: string) => {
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
    },
    [engineRef]
  );

  // Unlock ending in local progress when Co-op episode ends
  useEffect(() => {
    if (gameState.ended && gameState.endingId) {
      unlockEnding(gameState.storyId, gameState.endingId);
    }
  }, [gameState.ended, gameState.storyId, gameState.endingId]);

  // Play secret whisper sting ONLY AFTER public segments finish (no collision with segment 0)
  useEffect(() => {
    if (
      !room.selfSecretWhisper ||
      isPlayingQueue ||
      isResolving ||
      gameState.ended
    ) {
      return;
    }
    if (room.selfSecretWhisper !== lastWhisperRef.current) {
      lastWhisperRef.current = room.selfSecretWhisper;
      engineRef.current?.playSfx('whisper_sting');
    }
  }, [
    room.selfSecretWhisper,
    isPlayingQueue,
    isResolving,
    gameState.ended,
    engineRef,
  ]);

  // Sync audio playback ONLY when turnVersion actually advances (never cancelled by polling)
  useEffect(() => {
    if (room.turnVersion <= lastPlayedVersionRef.current) return;
    if (room.status === 'lobby') return;

    const latest = roomRef.current;
    lastPlayedVersionRef.current = latest.turnVersion;
    const engine = engineRef.current;
    engine?.stopThinkingLoop();
    engine?.setAmbientProfile(latest.blueprint.ambience ?? 'room');
    engine?.setWorldAtmosphere({
      lightsOn: latest.gameState.worldState.lightsOn,
      tension: latest.gameState.tension,
    });
    if (latest.gameState.ended) {
      engine?.stopHeartbeat();
    }

    // Reset clue tracking on rematch for both host and guests
    const isReset =
      latest.gameState.turnCount <= 1 ||
      latest.gameState.cluesFound.length < prevClueCountRef.current;
    if (isReset) {
      prevClueCountRef.current = 0;
      lastWhisperRef.current = null;
    }

    const turnConsequences = isReset
      ? []
      : diffTurnConsequences(
          prevGameStateRef.current,
          latest.gameState,
          latest.blueprint
        );
    prevGameStateRef.current = latest.gameState;

    const foundNewClue =
      latest.gameState.cluesFound.length > prevClueCountRef.current;
    const newestClue = foundNewClue
      ? latest.gameState.cluesFound[latest.gameState.cluesFound.length - 1]
      : undefined;
    prevClueCountRef.current = latest.gameState.cluesFound.length;

    void playQueue(latest.currentTurn.segments, latest.blueprint, {
      record: false,
      checkAudioResume: true,
      onComplete: () => {
        if (foundNewClue) {
          triggerClueFeedback(newestClue);
        }
        if (turnConsequences.length > 0) {
          setConsequences(turnConsequences);
          if (consequenceTimerRef.current) {
            clearTimeout(consequenceTimerRef.current);
          }
          consequenceTimerRef.current = setTimeout(
            () => setConsequences([]),
            4500
          );
        }
        if (latest.gameState.ended) {
          setEndingRevealed(true);
          engineRef.current?.playSfx(
            resolveEndingSfx(
              latest.gameState.endingId,
              latest.gameState.tension
            )
          );
        }
      },
    });
  }, [
    room.turnVersion,
    room.status,
    engineRef,
    playQueue,
    triggerClueFeedback,
  ]);

  // Thinking loop sound while server is resolving turn
  useEffect(() => {
    if (isResolving) {
      engineRef.current?.startThinkingLoop();
    } else {
      engineRef.current?.stopThinkingLoop();
    }
  }, [isResolving, engineRef]);

  // Poll room state with visibility pause, ended pause, 401 auth prompt, and 429 backoff
  useEffect(() => {
    if (room.status === 'ended') return;

    let cancelled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    missCountRef.current = 0;
    pollDelayRef.current = BASE_POLL_INTERVAL_MS;

    const scheduleNext = () => {
      if (cancelled) return;
      if (document.visibilityState === 'hidden') return;
      if (roomRef.current.status === 'ended') return;
      timerId = setTimeout(() => {
        void poll();
      }, pollDelayRef.current);
    };

    const poll = async () => {
      if (
        cancelled ||
        document.visibilityState === 'hidden' ||
        roomRef.current.status === 'ended'
      ) {
        return;
      }

      const seq = mutationSeqRef.current;
      const controller = new AbortController();
      pollAbortRef.current = controller;

      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(room.code)}`, {
          headers: {
            ...getApiHeaders(),
            'x-ivoice-player': playerId,
          },
          cache: 'no-store',
          signal: controller.signal,
        });
        if (cancelled) return;
        if (seq !== mutationSeqRef.current) {
          scheduleNext();
          return;
        }

        if (res.status === 401) {
          clearStoredPasscode();
          setNeedsPasscode(true);
          pollDelayRef.current = Math.min(
            MAX_POLL_BACKOFF_MS,
            pollDelayRef.current * 2
          );
          scheduleNext();
          return;
        }

        if (res.status === 429) {
          pollDelayRef.current = Math.min(
            MAX_POLL_BACKOFF_MS,
            pollDelayRef.current * 2
          );
          scheduleNext();
          return;
        }

        if (res.status === 404) {
          missCountRef.current += 1;
          if (missCountRef.current >= MAX_CONSECUTIVE_404) {
            setActionError('ห้องนี้หมดอายุหรือถูกปิดแล้ว');
          }
          scheduleNext();
          return;
        }

        if (!res.ok) {
          scheduleNext();
          return;
        }

        const data = (await res.json()) as { room?: RoomPublicView };
        if (cancelled || seq !== mutationSeqRef.current) {
          if (!cancelled) scheduleNext();
          return;
        }
        if (!data.room) {
          scheduleNext();
          return;
        }

        missCountRef.current = 0;
        pollDelayRef.current = BASE_POLL_INTERVAL_MS;
        setActionError((prev) =>
          prev === 'ห้องนี้หมดอายุหรือถูกปิดแล้ว' ? '' : prev
        );
        setRoom(data.room);
      } catch (err) {
        if ((err as { name?: string } | null)?.name === 'AbortError') {
          if (!cancelled) scheduleNext();
          return;
        }
        // transient network error
      }

      scheduleNext();
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (timerId) {
          clearTimeout(timerId);
          timerId = null;
        }
      } else if (!cancelled && roomRef.current.status !== 'ended') {
        if (timerId) {
          clearTimeout(timerId);
          timerId = null;
        }
        void poll();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    scheduleNext();

    return () => {
      cancelled = true;
      if (timerId) clearTimeout(timerId);
      pollAbortRef.current?.abort();
      pollAbortRef.current = null;
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [room.code, room.status, playerId]);

  const submitAction = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (
        !trimmed ||
        isSubmittingAction ||
        room.status !== 'playing' ||
        room.selfHasSubmitted
      ) {
        return;
      }

      bumpMutationSeq();
      interruptQueue();
      engineRef.current?.playImmediateAck(blueprint.ambience ?? 'room');
      setActionError('');
      setInputFocusSignal(0);
      setIsSubmittingAction(true);

      try {
        const res = await fetch(
          `/api/rooms/${encodeURIComponent(room.code)}/action`,
          {
            method: 'POST',
            headers: {
              ...getApiHeaders(),
              'x-ivoice-player': playerId,
            },
            body: JSON.stringify({ text: trimmed }),
          }
        );

        if (res.status === 401) {
          clearStoredPasscode();
          setNeedsPasscode(true);
          setIsSubmittingAction(false);
          return;
        }

        if (res.status === 429) {
          setActionError('ส่งคำสั่งถี่เกินไป กรุณารอสักครู่แล้วลองใหม่');
          setIsSubmittingAction(false);
          return;
        }

        const data = (await res.json()) as {
          room?: RoomPublicView;
          error?: string;
        };

        if (!res.ok || !data.room) {
          setActionError(data.error || 'ไม่สามารถส่งการกระทำได้');
          setIsSubmittingAction(false);
          return;
        }

        setCustomInput('');
        setRoom(data.room);
        setIsSubmittingAction(false);
      } catch {
        setActionError('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ กรุณาลองใหม่');
        setIsSubmittingAction(false);
      }
    },
    [
      isSubmittingAction,
      room.status,
      room.selfHasSubmitted,
      room.code,
      blueprint.ambience,
      playerId,
      engineRef,
      interruptQueue,
      bumpMutationSeq,
    ]
  );

  const handleForceResolve = useCallback(
    async (timeoutAction?: string) => {
      if (!room.isHost || isForcingResolve || isResolvingRef.current) return;
      bumpMutationSeq();
      setActionError('');
      setIsForcingResolve(true);
      engineRef.current?.startThinkingLoop();

      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(room.code)}`, {
          method: 'POST',
          headers: {
            ...getApiHeaders(),
            'x-ivoice-player': playerId,
          },
          body: JSON.stringify({
            action: 'resolve',
            ...(timeoutAction ? { timeoutAction } : {}),
          }),
        });

        if (res.status === 401) {
          clearStoredPasscode();
          engineRef.current?.stopThinkingLoop();
          setNeedsPasscode(true);
          setIsForcingResolve(false);
          return;
        }

        if (res.status === 429) {
          engineRef.current?.stopThinkingLoop();
          setActionError('ส่งคำสั่งถี่เกินไป กรุณารอสักครู่แล้วลองใหม่');
          setIsForcingResolve(false);
          return;
        }

        const data = (await res.json()) as {
          room?: RoomPublicView;
          error?: string;
        };

        if (!res.ok || !data.room) {
          engineRef.current?.stopThinkingLoop();
          setActionError(data.error || 'ไม่สามารถดำเนินเหตุการณ์ต่อได้');
          setIsForcingResolve(false);
          return;
        }

        setRoom(data.room);
        setIsForcingResolve(false);
      } catch {
        engineRef.current?.stopThinkingLoop();
        setActionError('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ');
        setIsForcingResolve(false);
      }
    },
    [
      room.isHost,
      room.code,
      isForcingResolve,
      playerId,
      engineRef,
      bumpMutationSeq,
    ]
  );

  useEffect(() => {
    handleForceResolveRef.current = handleForceResolve;
  }, [handleForceResolve]);

  const handleRematch = async () => {
    if (!room.isHost || isRematching) return;
    bumpMutationSeq();
    setActionError('');
    setIsRematching(true);
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(room.code)}`, {
        method: 'POST',
        headers: {
          ...getApiHeaders(),
          'x-ivoice-player': playerId,
        },
        body: JSON.stringify({ action: 'rematch' }),
      });

      if (res.status === 401) {
        clearStoredPasscode();
        setNeedsPasscode(true);
        setIsRematching(false);
        return;
      }

      if (res.status === 429) {
        setActionError('ส่งคำสั่งถี่เกินไป กรุณารอสักครู่แล้วลองใหม่');
        setIsRematching(false);
        return;
      }

      const data = (await res.json()) as {
        room?: RoomPublicView;
        error?: string;
      };
      if (!res.ok || !data.room) {
        setActionError(data.error || 'ไม่สามารถเริ่มใหม่ได้');
        setIsRematching(false);
        return;
      }
      prevClueCountRef.current = 0;
      lastWhisperRef.current = null;
      setEndingRevealed(false);
      setConsequences([]);
      setShowSecretRole(false);
      setInputFocusSignal(0);
      setRematchEpoch((e) => e + 1);
      setDismissedRoleKey(null);
      setRoom(data.room);
      setIsRematching(false);
    } catch {
      setActionError('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ');
      setIsRematching(false);
    }
  };

  const handleVoteSuspect = async (targetPublicId: string) => {
    if (isVoting || gameState.ended) return;
    bumpMutationSeq();
    const nextTarget =
      room.selfSuspectTargetId === targetPublicId ? null : targetPublicId;
    setIsVoting(true);
    setActionError('');
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(room.code)}`, {
        method: 'POST',
        headers: {
          ...getApiHeaders(),
          'x-ivoice-player': playerId,
        },
        body: JSON.stringify({
          action: 'vote',
          targetPublicId: nextTarget,
        }),
      });

      if (res.status === 401) {
        setNeedsPasscode(true);
        setIsVoting(false);
        return;
      }

      const data = (await res.json()) as {
        room?: RoomPublicView;
        error?: string;
      };
      if (!res.ok || !data.room) {
        setActionError(data.error || 'ไม่สามารถส่งผลโหวตได้');
        setIsVoting(false);
        return;
      }
      setRoom(data.room);
      setIsVoting(false);
    } catch {
      setActionError('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ');
      setIsVoting(false);
    }
  };

  // Shared voice input hook (Spacebar PTT ignores interactive controls)
  const voiceInput = useVoiceInput({
    engineRef,
    disabled:
      isSubmittingAction ||
      isResolving ||
      room.selfHasSubmitted ||
      gameState.ended ||
      isRoleRevealOpen ||
      needsPasscode,
    spacePttEnabled:
      !gameState.ended &&
      !room.selfHasSubmitted &&
      !showNotes &&
      !isResolving &&
      !isRoleRevealOpen &&
      !needsPasscode,
    isAudioPlaying: () => isPlayingQueueRef.current,
    onBeforeStart: () => {
      interruptQueue();
    },
    onTranscript: (spoken) => {
      void submitAction(spoken);
    },
  });

  const {
    micSupported,
    isListening,
    isTranscribing,
    interimTranscript,
    micError,
    stopListening,
    toggleListening,
  } = voiceInput;

  // Diegetic idle nudge if the player sits silent >14s after audio finishes
  const isIdleNudgeEligible =
    !gameState.ended &&
    !isResolving &&
    !isSubmittingAction &&
    !room.selfHasSubmitted &&
    !isPlayingQueue &&
    !isBuffering &&
    !isListening &&
    !isRoleRevealOpen &&
    crisisSecondsLeft === null &&
    customInput.trim().length === 0;

  useEffect(() => {
    if (!isIdleNudgeEligible) {
      return;
    }
    if (nudgedTurnVersionRef.current === room.turnVersion) {
      return;
    }
    const timer = window.setTimeout(() => {
      nudgedTurnVersionRef.current = room.turnVersion;
      setIdleNudge({
        turn: room.turnVersion,
        text: buildIdleNudgeLine(
          blueprint.companionMode?.enabled
            ? blueprint.companionMode.name
            : undefined,
          gameState.worldState.locationLabel,
          room.turnVersion
        ),
      });
    }, IDLE_NUDGE_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      setIdleNudge(null);
    };
  }, [
    isIdleNudgeEligible,
    room.turnVersion,
    gameState.worldState.locationLabel,
    blueprint.companionMode?.enabled,
    blueprint.companionMode?.name,
  ]);

  const visibleIdleNudge =
    isIdleNudgeEligible && idleNudge?.turn === room.turnVersion
      ? idleNudge.text
      : null;

  const handleLeaveRoom = async () => {
    clearMultiplayerSession();
    interruptQueue();
    stopListening();
    engineRef.current?.enterMenuMode(getGameOptions().menuAmbience);
    try {
      await fetch(`/api/rooms/${encodeURIComponent(room.code)}`, {
        method: 'POST',
        headers: {
          ...getApiHeaders(),
          'x-ivoice-player': playerId,
        },
        body: JSON.stringify({ action: 'leave' }),
      });
    } catch {
      // ignore leave failure
    }
    onExit();
  };

  // P0 Crisis countdown: keyed strictly on turnVersion & crisis primitives, NEVER room.currentTurn object reference!
  const crisisSeconds = currentTurn.crisis?.seconds ?? null;
  const crisisTimeoutAction = currentTurn.crisis?.timeoutAction ?? null;

  useEffect(() => {
    if (
      crisisSeconds === null ||
      !crisisTimeoutAction ||
      isPlayingQueue ||
      isResolving ||
      gameState.ended
    ) {
      return;
    }

    engineRef.current?.playSfx('crisis_alarm');
    let remaining = crisisSeconds;
    const initTimer = setTimeout(() => setCrisisSecondsLeft(remaining), 0);
    const interval = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearInterval(interval);
        setCrisisSecondsLeft(null);
        if (room.isHost) {
          void handleForceResolveRef.current(crisisTimeoutAction);
        }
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
    room.turnVersion,
    crisisSeconds,
    crisisTimeoutAction,
    isPlayingQueue,
    isResolving,
    gameState.ended,
    room.isHost,
    engineRef,
  ]);

  const handleSkipAudio = () => {
    skipAudio(currentTurn.segments);
    if (gameState.ended) {
      setEndingRevealed(true);
    }
  };

  const handleReplayTurn = async () => {
    if (currentTurn.segments.length === 0 || isResolving) return;
    await replayTurn(currentTurn.segments, blueprint, {
      checkAudioResume: true,
    });
  };

  const handleToggleMute = useCallback(() => {
    const next = !(engineRef.current?.isMuted() ?? isMuted);
    engineRef.current?.setMuted(next);
    setIsMuted(next);
  }, [engineRef, isMuted]);

  const handleVolumeChange = useCallback(
    (volume: number) => {
      updateGameOptions({ masterVolume: volume });
      engineRef.current?.setMasterVolume(volume);
    },
    [engineRef]
  );

  const handlePrefillInput = useCallback((text: string) => {
    setCustomInput(text);
    setInputFocusSignal((s) => s + 1);
  }, []);

  // Desktop keyboard shortcuts: 1-3 pick suggested choice, N toggles notes, M toggles mute
  useEffect(() => {
    if (needsPasscode) return;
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
        setShowNotes((v) => !v);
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
        !isRoleRevealOpen &&
        !isResolving &&
        !isSubmittingAction &&
        !room.selfHasSubmitted &&
        (e.key === '1' || e.key === '2' || e.key === '3')
      ) {
        const idx = Number(e.key) - 1;
        const choice = currentTurn.choices[idx];
        if (choice) {
          e.preventDefault();
          void submitAction(choice.label);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    needsPasscode,
    gameState.ended,
    showNotes,
    isRoleRevealOpen,
    isResolving,
    isSubmittingAction,
    room.selfHasSubmitted,
    currentTurn.choices,
    handleToggleMute,
    submitAction,
  ]);

  const handleCopyShare = async () => {
    const copied = await copyText(
      buildShareText(blueprint, gameState, window.location.origin)
    );
    if (!copied) return;
    setShareCopied(true);
    if (shareTimerRef.current) clearTimeout(shareTimerRef.current);
    shareTimerRef.current = setTimeout(() => setShareCopied(false), 2200);
  };

  const isTapeSpeaking = activeSegment?.speaker === 'tape';
  const lightsOut = !gameState.worldState.lightsOn;
  const darkness = 0.3 + (gameState.tension / 100) * 0.2;
  const flickers = lightsOut && gameState.tension >= 50 && gameOptions.vhsEffects;
  const isVisualMinimap = gameOptions.visualMode === 'visual-minimap';
  const isStoryAudioRunning = isPlayingQueue || isBuffering;
  const backdropUrl = isVisualMinimap
    ? getSceneBackgroundImage(blueprint, gameState.worldState.sceneMap)
    : null;
  const channelStatus = isResolving
    ? 'กำลังประมวลผล'
    : isListening
      ? 'กำลังรับเสียง'
      : isBuffering
        ? 'กำลังเตรียมเสียง'
        : isPlayingQueue
          ? 'กำลังฟังเทป'
          : gameState.ended
            ? 'สิ้นสุดเทป'
            : room.selfHasSubmitted
              ? 'รอเพื่อนร่วมทีม'
              : 'ตาคุณโต้ตอบ';

  const goalCard =
    blueprint.goal && !gameState.ended ? (
      <button
        type="button"
        onClick={() => setShowNotes(true)}
        aria-label="เปิดดูเป้าหมายและบันทึกเหตุการณ์"
        className="relative z-20 flex min-h-[44px] w-full cursor-pointer items-center justify-between gap-3 rounded-md border border-border/70 bg-card/70 px-3 py-2 text-left text-xs text-muted-foreground transition-colors duration-150 hover:border-zinc-700 hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="line-clamp-2">
          <span className="font-medium text-zinc-200">เป้าหมาย: </span>
          {blueprint.goal}
        </span>
        <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
          ช่วง {Math.min(gameState.currentBeat, blueprint.beats.length)}/
          {blueprint.beats.length}
        </span>
      </button>
    ) : null;

  const secretRoleCard =
    room.selfSecretRole && !gameState.ended ? (
      <button
        type="button"
        onClick={() => setShowSecretRole((v) => !v)}
        aria-expanded={showSecretRole}
        aria-label={
          showSecretRole ? 'ซ่อนบทบาทลับของคุณ' : 'เปิดดูบทบาทลับของคุณ'
        }
        className={`relative z-20 flex min-h-[44px] w-full cursor-pointer flex-col gap-1.5 rounded-md border px-3 py-2 text-left text-xs transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
          showSecretRole && room.selfSecretRole.id === 'saboteur'
            ? 'border-red-900/70 bg-red-950/20'
            : 'border-border/80 bg-card/85 hover:border-zinc-700'
        }`}
      >
        <div className="flex w-full items-center justify-between gap-2">
          <span className="flex items-center gap-2 font-medium text-zinc-200">
            {showSecretRole ? (
              <EyeOff
                className="h-3.5 w-3.5 text-muted-foreground"
                aria-hidden="true"
              />
            ) : (
              <Eye className="h-3.5 w-3.5 text-red-400" aria-hidden="true" />
            )}
            {showSecretRole ? 'บทบาทลับของคุณ' : 'บทบาทลับของคุณ (เห็นคนเดียว)'}
          </span>
          {showSecretRole ? (
            <Badge
              variant={
                room.selfSecretRole.id === 'saboteur' ? 'crimson' : 'muted'
              }
            >
              {room.selfSecretRole.title}
            </Badge>
          ) : (
            <span className="text-muted-foreground">แตะเพื่อเปิดดู</span>
          )}
        </div>
        {showSecretRole && (
          <div className="space-y-1.5">
            <p className="leading-relaxed text-muted-foreground">
              {room.selfSecretRole.objective}
            </p>
            {room.selfSecretRole.intel && (
              <p className="border-l-2 border-red-800/80 pl-2.5 leading-relaxed text-zinc-200">
                <span className="font-medium text-red-300">ข้อมูลลับ: </span>
                {room.selfSecretRole.intel}
              </p>
            )}
          </div>
        )}
      </button>
    ) : null;

  const suspectVoteCard =
    room.players.length >= 2 && !gameState.ended ? (
      <div
        role="group"
        aria-label="โหวตชี้ตัวผู้ต้องสงสัย"
        className="relative z-20 flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/80 bg-card/85 px-3 py-2 text-xs"
      >
        <span className="text-muted-foreground">โหวตผู้ต้องสงสัย:</span>
        <div className="flex flex-wrap items-center gap-1.5">
          {room.players
            .filter((p) => !p.isSelf)
            .map((p) => {
              const isSelected = room.selfSuspectTargetId === p.publicId;
              const votes = p.suspectVotes ?? 0;
              return (
                <button
                  key={p.publicId}
                  type="button"
                  disabled={isVoting}
                  onClick={() => void handleVoteSuspect(p.publicId)}
                  aria-pressed={isSelected}
                  aria-label={
                    isSelected
                      ? `ยกเลิกโหวตสงสัย ${p.name}`
                      : `โหวตสงสัย ${p.name}`
                  }
                  className={`min-h-[44px] cursor-pointer rounded border px-2.5 py-1 text-xs transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 ${
                    isSelected
                      ? 'border-red-700 bg-red-950/40 font-medium text-zinc-100'
                      : 'border-border bg-zinc-950/60 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100'
                  }`}
                >
                  {p.name}
                  {votes > 0 && (
                    <span className="ml-1.5 font-mono text-red-300 tabular-nums">
                      ({votes})
                    </span>
                  )}
                </button>
              );
            })}
        </div>
      </div>
    ) : null;

  const voiceStageSection = (
    <section className="relative z-20 my-auto flex flex-col items-center gap-3 py-3 text-center sm:gap-5 sm:py-5">
      {needsAudioTap && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() =>
            void playQueue(currentTurn.segments, blueprint, {
              record: false,
              checkAudioResume: true,
            })
          }
          aria-label="แตะเพื่อเปิดเสียงเทป"
          className="min-h-[44px]"
        >
          <Headphones className="h-4 w-4 text-red-400" aria-hidden="true" />
          แตะเพื่อเปิดเสียงเทป
        </Button>
      )}

      <div className="flex flex-col items-center gap-1">
        <div className="flex items-center gap-2 text-xs tracking-wide">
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
                  ? 'font-medium text-zinc-100'
                  : 'text-muted-foreground'
            }
          >
            {activeSegment
              ? formatSpeakerLabel(blueprint, activeSegment.speaker)
              : 'กำลังรอฟัง...'}
          </span>
        </div>
        <span className="font-mono text-xs text-muted-foreground">
          {channelStatus}
        </span>
      </div>

      <WaveformVisualizer
        getWaveformData={getWaveformData}
        isSpeaking={isPlayingQueue && !isBuffering}
        isListening={isListening}
        isProcessing={isResolving}
        isBuffering={isBuffering}
        isTape={isTapeSpeaking}
        tension={gameState.tension}
      />

      <div className="min-h-12 w-full max-w-lg sm:min-h-14">
        {isResolving ? (
          <TurnProcessingBeat
            actions={
              room.pendingActionSummaries.length > 0
                ? room.pendingActionSummaries
                : undefined
            }
            companionName={
              blueprint.companionMode?.enabled
                ? blueprint.companionMode.name.trim() || undefined
                : undefined
            }
            locationLabel={gameState.worldState.locationLabel}
          />
        ) : activeSegment ? (
          <TypewriterSubtitle
            text={activeSegment.text}
            isPlaying={isPlayingQueue}
            mood={activeSegment.mood}
            instant={skippedCurrent}
            durationMs={activeDurationMs}
            isAudioActive={!isBuffering}
          />
        ) : isBuffering ? (
          <TypewriterSubtitle
            text=""
            isPlaying={isPlayingQueue}
            isAudioActive={false}
          />
        ) : null}
      </div>

      {room.selfSecretWhisper &&
        !isPlayingQueue &&
        !isResolving &&
        !gameState.ended && (
          <div
            role="status"
            className="w-full max-w-md border-l-2 border-red-700 bg-red-950/20 px-3 py-2 text-left text-xs"
          >
            <span className="block font-mono text-red-400">
              เสียงกระซิบถึงคุณคนเดียว
            </span>
            <span className="mt-0.5 block italic text-zinc-200">
              “{room.selfSecretWhisper}”
            </span>
          </div>
        )}

      {room.lastTurnActions.length > 0 && !isResolving && !gameState.ended && (
        <div className="flex flex-wrap justify-center gap-2 text-xs text-muted-foreground">
          {room.lastTurnActions.map((act, idx) => (
            <span
              key={idx}
              className="border-l border-border pl-2 text-left"
            >
              <span className="text-zinc-200">{act.playerName}:</span>{' '}
              {act.text}
            </span>
          ))}
        </div>
      )}

      {currentTurn.crisis &&
        crisisSecondsLeft !== null &&
        !isPlayingQueue &&
        !isResolving &&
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

      {consequences.length > 0 && !gameState.ended && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-center gap-2"
        >
          {consequences.map((item) => (
            <span
              key={item.id}
              className={`ivoice-popover-enter border-l-2 bg-card/90 px-2.5 py-1 text-xs ${
                item.tone === 'warning'
                  ? 'border-red-700 text-red-300'
                  : item.tone === 'positive'
                    ? 'border-zinc-400 text-zinc-200'
                    : 'border-zinc-600 text-muted-foreground'
              }`}
            >
              {item.label}
            </span>
          ))}
        </div>
      )}

      <div className="min-h-[44px] flex items-center justify-center">
        {isPlayingQueue ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleSkipAudio}
            aria-label="ข้ามเสียงพากย์ปัจจุบัน"
            className="min-h-[44px] text-xs text-muted-foreground"
          >
            <FastForward className="h-3.5 w-3.5" aria-hidden="true" />
            ข้ามเสียง
          </Button>
        ) : (
          activeSegment &&
          !isResolving && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void handleReplayTurn()}
              aria-label="ฟังเสียงเทิร์นนี้ซ้ำทั้งหมด"
              className="min-h-[44px] text-xs text-muted-foreground"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              ฟังซ้ำ
            </Button>
          )
        )}
      </div>
    </section>
  );

  const stageFooter = (
    <footer className="relative z-20 border-t border-border pt-3 sm:pt-4">
      {gameState.ended ? (
        !endingRevealed && (isPlayingQueue || isBuffering) ? (
          <div
            role="status"
            className="flex flex-col items-center gap-1 rounded-md border border-border bg-card/90 px-4 py-4 text-center"
          >
            <p className="text-sm font-medium text-zinc-200">
              กำลังเล่นบทสรุปสุดท้าย...
            </p>
            <p className="text-xs text-muted-foreground">
              รอฟังจนจบ หรือกด “ข้ามเสียง” ด้านบนเพื่อดูผลสรุปทันที
            </p>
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
            peakTension={room.peakTension}
            castTrust={[
              { name: blueprint.cast.mint.name, value: gameState.trust.mint },
              {
                name: blueprint.cast.knight.name,
                value: gameState.trust.knight,
              },
            ]}
            players={room.players.map((p) => ({
              name: p.name,
              isHost: p.isHost,
            }))}
            revealedRoles={room.revealedRoles}
            voteVerdict={room.voteVerdict}
            actionTimeline={room.actionTimeline}
            recapHistory={gameState.history}
            recapLocationLabels={gameState.worldState.sceneMap?.nodes
              .filter((n) => n.status === 'visited')
              .map((n) => n.label)}
            shareCopied={shareCopied}
            onCopyShare={() => void handleCopyShare()}
            onOpenNotes={() => setShowNotes(true)}
            primaryActionLabel={
              room.isHost
                ? isRematching
                  ? 'กำลังเริ่มใหม่...'
                  : 'เล่นใหม่อีกครั้งพร้อมกัน'
                : undefined
            }
            primaryActionDisabled={isRematching}
            onPrimaryAction={room.isHost ? () => void handleRematch() : undefined}
            secondaryActionLabel="ออกจากห้อง"
            onSecondaryAction={() => void handleLeaveRoom()}
          />
        )
      ) : (
        <div className="flex flex-col gap-4">
          {actionError && (
            <p role="alert" className="text-center text-xs text-red-400">
              {actionError}
            </p>
          )}

          {isResolving ? (
            <div
              role="status"
              className="rounded-md border border-border bg-card px-4 py-3 text-center text-xs text-muted-foreground"
            >
              กำลังประมวลผลการกระทำของทุกคนในเทิร์นนี้...
            </div>
          ) : room.selfHasSubmitted ? (
            <div className="flex flex-col gap-3 rounded-md border border-border bg-card p-4">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-zinc-200">ส่งการกระทำของคุณแล้ว</span>
                <span className="font-mono text-muted-foreground">
                  พร้อมแล้ว {room.readyCount}/{room.totalPlayers} คน
                </span>
              </div>
              {room.selfSubmittedText && (
                <p className="border-l-2 border-red-700 pl-3 text-sm text-zinc-200">
                  “{room.selfSubmittedText}”
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                กำลังรอเพื่อนที่เหลือส่งการกระทำ...
              </p>
              {room.isHost && room.readyCount >= 1 && (
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  disabled={isForcingResolve}
                  onClick={() => void handleForceResolve()}
                  className="min-h-[44px] self-start"
                >
                  {isForcingResolve
                    ? 'กำลังดำเนินเหตุการณ์...'
                    : 'ดำเนินเหตุการณ์ต่อ'}
                </Button>
              )}
            </div>
          ) : (
            <>
              {isStoryAudioRunning ? (
                <div
                  role="status"
                  className="rounded-md border border-border bg-card/85 px-4 py-3 text-center text-xs text-muted-foreground"
                >
                  กำลังเล่นเสียงเรื่องราว — กด “ข้ามเสียง” ด้านบนเพื่อตอบโต้ทันที
                </div>
              ) : (
                <>
                  {visibleIdleNudge && (
                    <p
                      role="status"
                      aria-live="polite"
                      data-testid="idle-nudge"
                      className="rounded-md border border-border bg-card px-3 py-2 text-left text-xs text-zinc-300"
                    >
                      {visibleIdleNudge}
                    </p>
                  )}
                  <StageActionBar
                  micSupported={micSupported}
                  isListening={isListening}
                  isTranscribing={isTranscribing}
                  interimTranscript={interimTranscript}
                  micError={micError}
                  onToggleMic={toggleListening}
                  micIdleLabel="กดเพื่อพูดการกระทำของคุณ"
                  customInput={customInput}
                  onCustomInputChange={setCustomInput}
                  maxInputLength={MAX_INPUT_LENGTH}
                  inputPlaceholder="หรือพิมพ์สิ่งที่คุณจะพูด / ทำในเทิร์นนี้..."
                  inputAriaLabel="พิมพ์การกระทำของคุณในเทิร์นนี้"
                  submitAriaLabel="ส่งการกระทำ"
                  isDisabled={isSubmittingAction}
                  onSubmitText={(text) => void submitAction(text)}
                  choices={currentTurn.choices}
                  onSelectChoice={(choice: StoryChoice) =>
                    void submitAction(choice.label)
                  }
                  inventory={gameState.worldState.inventory}
                  onUseItem={(item) => handlePrefillInput(`ใช้${item} `)}
                  onOpenInventoryDrawer={() => setShowNotes(true)}
                  hideInventoryOnDesktop={isVisualMinimap}
                  focusSignal={inputFocusSignal}
                  voiceProvider={voiceProvider}
                  noThaiVoice={noThaiVoice}
                  showFreeformTip={room.turnVersion <= 1}
                />
                </>
              )}

              {room.isHost && room.readyCount >= 1 && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={isForcingResolve}
                  onClick={() => void handleForceResolve()}
                  className="min-h-[44px] self-start text-xs"
                >
                  {isForcingResolve
                    ? 'กำลังดำเนินเหตุการณ์...'
                    : `ดำเนินเหตุการณ์ต่อ (${room.readyCount}/${room.totalPlayers} พร้อมแล้ว)`}
                </Button>
              )}
            </>
          )}
        </div>
      )}
    </footer>
  );

  return (
    <main
      className={`mx-auto flex min-h-dvh flex-col justify-between px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-4 ${
        isVisualMinimap && !gameState.ended
          ? 'max-w-2xl lg:max-w-7xl'
          : 'max-w-2xl'
      } ${impactFlash ? 'ivoice-shake' : ''}`}
    >
      {/* Living Scene Backdrop */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0">
        {isVisualMinimap && backdropUrl && (
          <div
            data-testid="stage-scene-bg"
            className={`absolute inset-0 bg-cover bg-center transition-opacity duration-300 ${
              lightsOut ? 'opacity-70' : 'opacity-90'
            }`}
            style={{ backgroundImage: `url(${backdropUrl})` }}
          />
        )}
        {isVisualMinimap && (
          <div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse at center, rgba(9,9,11,0.25) 0%, rgba(9,9,11,0.55) 72%, rgba(9,9,11,0.8) 100%)',
            }}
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
          className="ivoice-vhs-scanlines pointer-events-none fixed inset-0 z-10 opacity-45"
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
            setActionError('บันทึกรหัสผ่านแล้ว กรุณาส่งคำสั่งอีกครั้ง');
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
        showNotes={showNotes}
        isMuted={isMuted}
        onBack={() => void handleLeaveRoom()}
        backLabel="ออก"
        backAriaLabel="ออกจากห้อง"
        onToggleNotes={() => setShowNotes((v) => !v)}
        onToggleMute={handleToggleMute}
        minutesLeft={gameState.worldState.minutesLeft}
        tension={gameState.tension}
        narrativeFrame={gameState.worldState.narrativeFrame}
        escapeProgress={gameState.worldState.offScript?.escapeProgress}
        threatStatus={gameState.worldState.offScript?.threatStatus}
        masterVolume={gameOptions.masterVolume}
        onVolumeChange={handleVolumeChange}
        roomCode={room.code}
        players={room.players}
        readyCount={room.readyCount}
        totalPlayers={room.totalPlayers}
        isResolving={isResolving}
        ended={gameState.ended}
      />

      <StageNotesDrawer
        open={showNotes}
        onClose={() => setShowNotes(false)}
        blueprint={blueprint}
        worldState={gameState.worldState}
        cluesFound={gameState.cluesFound}
        transcript={room.transcript}
      />

      {room.selfSecretRole && (
        <SecretRoleReveal
          open={isRoleRevealOpen}
          role={room.selfSecretRole}
          onDismiss={() => {
            if (activeRoleKey) setDismissedRoleKey(activeRoleKey);
          }}
        />
      )}

      {isVisualMinimap && !gameState.ended ? (
        <div className="relative z-20 flex flex-1 flex-col gap-4 lg:grid lg:grid-cols-[260px_minmax(0,1fr)_280px] lg:items-start lg:gap-6 lg:py-2">
          <aside className="order-1 flex flex-col gap-3 lg:order-none lg:sticky lg:top-6">
            {goalCard}
            <InventoryPanel
              items={gameState.worldState.inventory}
              onUseItem={(item) => handlePrefillInput(`ใช้${item} `)}
              disabled={
                isSubmittingAction ||
                isResolving ||
                room.selfHasSubmitted ||
                gameState.ended
              }
              className="hidden lg:flex"
            />
            {secretRoleCard}
            {suspectVoteCard}
          </aside>

          <div className="order-3 flex min-w-0 flex-1 flex-col justify-between lg:order-none lg:min-h-[calc(100dvh-10rem)]">
            {voiceStageSection}
            {stageFooter}
          </div>

          {gameState.worldState.sceneMap && (
            <aside className="order-2 lg:order-none lg:sticky lg:top-6">
              <MinimalMinimap
                sceneMap={gameState.worldState.sceneMap}
                companionName={blueprint.companionMode?.name}
                disabled={
                  isSubmittingAction ||
                  isResolving ||
                  room.selfHasSubmitted ||
                  gameState.ended
                }
                onSelectNode={(node) =>
                  handlePrefillInput(`เดินไปที่${node.label}`)
                }
                onSelectItem={(item) =>
                  handlePrefillInput(`เก็บ${item.name}`)
                }
              />
            </aside>
          )}
        </div>
      ) : (
        <>
          {(goalCard || secretRoleCard || suspectVoteCard) && (
            <div className="relative z-20 mt-2 flex flex-col gap-2">
              {goalCard}
              {secretRoleCard}
              {suspectVoteCard}
            </div>
          )}
          {voiceStageSection}
          {stageFooter}
        </>
      )}
    </main>
  );
}
