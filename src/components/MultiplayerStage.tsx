'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { ChevronRight, Eye, EyeOff, Headphones, Mic, RotateCcw } from 'lucide-react';
import {
  CaseTapeSummary,
  countKeyCluesFound,
} from '@/components/CaseTapeSummary';
import { PasscodePrompt } from '@/components/PasscodePrompt';
import { MinimalMinimap } from '@/components/stage/MinimalMinimap';
import { PvpClashBar } from '@/components/stage/PvpClashBar';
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
import type { HorrorAudioEngine } from '@/lib/audio/soundscape';
import type { RoomPublicView } from '@/lib/multiplayer/types';
import { clearStoredPasscode, getApiHeaders } from '@/lib/security/client-auth';
import { buildShareText, copyText } from '@/lib/share';
import {
  diffTurnConsequences,
  type ConsequenceItem,
} from '@/lib/story/consequence-feed';
import { describeNodeSpatialAnchor } from '@/lib/story/scene-map';
import {
  getGameOptions,
  updateGameOptions,
  useGameOptions,
} from '@/lib/storage/options';
import { unlockEnding } from '@/lib/storage/progress';
import { getSceneBackgroundImage, isCasualTheme } from '@/stories/registry';
import type {
  CastAssignment,
  PvpClashState,
  PvpStance,
  PvpSubmission,
  StoryChoice,
} from '@/stories/types';

type RoomWithStageExtension = RoomPublicView & {
  castAssignments?: CastAssignment[];
  selfCastId?: string | null;
  activeClashes?: Record<string, PvpClashState>;
};

const MAX_INPUT_LENGTH = 500;
const BASE_POLL_INTERVAL_MS = 2000;
const MAX_POLL_BACKOFF_MS = 16000;
const MAX_CONSECUTIVE_404 = 3;
const MP_SESSION_STORAGE_KEY = 'ivoice:mp-session';
export const MP_TURN_TIMER_SECONDS = 20;
const TURN_TIMEOUT_FALLBACK_ACTION = 'ยืนสังเกตสถานการณ์รอบตัวนิ่งๆ';

export function resolveSpokenMultiplayerAction(
  spoken: string,
  choices: StoryChoice[]
): string {
  const trimmed = spoken.trim();
  if (!trimmed || choices.length === 0) return trimmed;

  const compact = trimmed.replace(/\s+/g, '').toLowerCase();
  const choiceIndexMap: ReadonlyArray<{ idx: number; patterns: readonly string[] }> = [
    { idx: 0, patterns: ['1', 'ข้อ1', 'ข้อหนึ่ง', 'เลือก1', 'เลือกข้อ1', 'ทางแรก'] },
    { idx: 1, patterns: ['2', 'ข้อ2', 'ข้อสอง', 'เลือก2', 'เลือกข้อ2', 'ทางที่สอง'] },
    { idx: 2, patterns: ['3', 'ข้อ3', 'ข้อสาม', 'เลือก3', 'เลือกข้อ3', 'ทางที่สาม'] },
  ];
  for (const entry of choiceIndexMap) {
    if (entry.patterns.includes(compact) && choices[entry.idx]) {
      return choices[entry.idx].label;
    }
  }

  if (['ซ้าย', 'ไปซ้าย', 'เลี้ยวซ้าย', 'ทางซ้าย'].includes(compact)) {
    const leftChoice = choices.find((c) => c.label.includes('ซ้าย'));
    if (leftChoice) return leftChoice.label;
  }
  if (['ขวา', 'ไปขวา', 'เลี้ยวขวา', 'ทางขวา'].includes(compact)) {
    const rightChoice = choices.find((c) => c.label.includes('ขวา'));
    if (rightChoice) return rightChoice.label;
  }

  return trimmed;
}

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
  const [isSubmittingClash, setIsSubmittingClash] = useState(false);
  const [optimisticClashSubmissions, setOptimisticClashSubmissions] = useState<
    Record<string, PvpSubmission>
  >({});
  const [isForcingResolve, setIsForcingResolve] = useState(false);
  const [confirmForceResolveTurn, setConfirmForceResolveTurn] = useState<
    number | null
  >(null);
  const [isRematching, setIsRematching] = useState(false);
  const [confirmRematchTurn, setConfirmRematchTurn] = useState<number | null>(
    null
  );
  const [isMuted, setIsMuted] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        if (window.sessionStorage.getItem('ivoice:mp-join-muted') === '1') {
          return true;
        }
      } catch {
        // ignore storage failures
      }
    }
    return false;
  });

  // Sync guest stage-mute preference to shared HorrorAudioEngine on mount
  useEffect(() => {
    if (isMuted) {
      engineRef.current?.setMuted(true);
    }
  }, [engineRef, isMuted]);
  const [pauseOverlayTab, setPauseOverlayTab] = useState<null | 'notes' | 'map'>(
    null
  );
  const showNotes = pauseOverlayTab !== null;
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
  const [autoMic, setAutoMic] = useState(false);
  const [turnTimerState, setTurnTimerState] = useState<{
    version: number;
    seconds: number;
  } | null>(null);
  const gameOptions = useGameOptions();

  const lastPlayedVersionRef = useRef(0);
  const customInputRef = useRef(customInput);
  const autoMicTriggeredVersionRef = useRef<number | null>(null);
  const turnTimerAutoSubmittedVersionRef = useRef<number | null>(null);
  const forceResolveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rematchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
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
  const roomExt = room as RoomWithStageExtension;
  const selfHp = roomExt.selfHp;
  const selfMaxHp = roomExt.selfMaxHp;
  const selfAlive = roomExt.selfAlive;
  const effectiveTurnVersion = roomExt.selfTurnVersion ?? room.turnVersion;
  const isInnerVoice = Boolean(
    (blueprint as { innerVoiceMode?: boolean }).innerVoiceMode
  );
  const selfPlayerName = room.players.find((p) => p.isSelf)?.name;
  const selfCastId =
    roomExt.selfCastId ??
    roomExt.castAssignments?.find(
      (a) =>
        a.controller === 'human' &&
        ((playerId && a.playerId === playerId) ||
          (selfPlayerName && a.playerName === selfPlayerName))
    )?.castId ??
    null;
  const rawActiveClash = selfCastId
    ? Object.values(roomExt.activeClashes ?? {}).find((c) =>
        c.participants.includes(selfCastId)
      ) ?? null
    : null;
  const activeClash: PvpClashState | null =
    rawActiveClash &&
    selfCastId &&
    !rawActiveClash.submissions[selfCastId] &&
    optimisticClashSubmissions[rawActiveClash.clashId]
      ? {
          ...rawActiveClash,
          submissions: {
            ...rawActiveClash.submissions,
            [selfCastId]: optimisticClashSubmissions[rawActiveClash.clashId],
          },
        }
      : rawActiveClash;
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
    customInputRef.current = customInput;
  }, [customInput]);

  useEffect(() => {
    const prev = isResolvingRef.current;
    isResolvingRef.current = isResolving;
    if (!prev && isResolving) {
      engineRef.current?.playMicroReaction?.(
        isCasualTheme(blueprint.theme) ? 'casual_banter' : 'tense_default',
        gameState.turnCount
      );
    }
  }, [isResolving, engineRef, blueprint.theme, gameState.turnCount]);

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
      if (!isCasualTheme(blueprint.theme)) {
        engineRef.current?.playSfx('whisper_sting');
      }
    }
  }, [
    room.selfSecretWhisper,
    isPlayingQueue,
    isResolving,
    gameState.ended,
    blueprint.theme,
    engineRef,
  ]);

  // Sync audio playback ONLY when selfTurnVersion (or turnVersion) actually advances (never cancelled by polling)
  useEffect(() => {
    if (effectiveTurnVersion <= lastPlayedVersionRef.current) return;
    if (room.status === 'lobby') return;

    const latest = roomRef.current;
    const latestEffectiveVersion =
      (latest as RoomWithStageExtension).selfTurnVersion ?? latest.turnVersion;
    lastPlayedVersionRef.current = latestEffectiveVersion;
    const engine = engineRef.current;
    engine?.stopThinkingLoop();
    engine?.setAmbientProfile(
      isCasualTheme(latest.blueprint.theme)
        ? 'silent'
        : (latest.blueprint.ambience ?? 'room')
    );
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
        } else if (
          (latest.blueprint as { innerVoiceMode?: boolean }).innerVoiceMode
        ) {
          engineRef.current?.playReadyChime();
        }
      },
    });
  }, [
    effectiveTurnVersion,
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

  const handleSubmitClash = useCallback(
    async (payload: {
      clashId: string;
      stance: PvpStance;
      actionText: string;
      usedItem?: string;
    }) => {
      if (isSubmittingClash) return;
      engineRef.current?.playPvpStanceCue(payload.stance);
      setActionError('');
      setIsSubmittingClash(true);
      setOptimisticClashSubmissions((prev) => ({
        ...prev,
        [payload.clashId]: {
          stance: payload.stance,
          actionText: payload.actionText,
          usedItem: payload.usedItem,
          submittedAt: Date.now(),
        },
      }));

      try {
        const res = await fetch(
          `/api/rooms/${encodeURIComponent(room.code)}/clash`,
          {
            method: 'POST',
            headers: {
              ...getApiHeaders(),
              'x-ivoice-player': playerId,
            },
            body: JSON.stringify(payload),
          }
        );

        if (res.status === 401) {
          clearStoredPasscode();
          setNeedsPasscode(true);
          return;
        }

        if (res.ok) {
          const data = (await res.json()) as { room?: RoomPublicView };
          if (data.room) {
            setRoom(data.room);
          }
        }
        // Graceful fallback while backend Task 2.2 endpoint is pending.
      } catch {
        // Keep optimistic submission visible offline / before Task 2.2 lands.
      } finally {
        setIsSubmittingClash(false);
      }
    },
    [engineRef, isSubmittingClash, playerId, room.code]
  );

  const submitAction = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (
        !trimmed ||
        isSubmittingAction ||
        room.status !== 'playing' ||
        room.selfHasSubmitted ||
        selfAlive === false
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
      selfAlive,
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
      if (isForcingResolve || isResolvingRef.current) return;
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

  const confirmForceResolve = confirmForceResolveTurn === room.turnVersion;
  const confirmRematch = confirmRematchTurn === room.turnVersion;

  useEffect(() => {
    return () => {
      if (forceResolveTimerRef.current) clearTimeout(forceResolveTimerRef.current);
      if (rematchTimerRef.current) clearTimeout(rematchTimerRef.current);
    };
  }, []);

  const handleForceResolveClick = () => {
    if (isForcingResolve || isResolvingRef.current) return;
    const turn = room.turnVersion;
    if (confirmForceResolveTurn !== turn) {
      setConfirmForceResolveTurn(turn);
      if (forceResolveTimerRef.current) clearTimeout(forceResolveTimerRef.current);
      forceResolveTimerRef.current = setTimeout(() => {
        setConfirmForceResolveTurn((prev) => (prev === turn ? null : prev));
        forceResolveTimerRef.current = null;
      }, 5000);
      return;
    }
    if (forceResolveTimerRef.current) {
      clearTimeout(forceResolveTimerRef.current);
      forceResolveTimerRef.current = null;
    }
    setConfirmForceResolveTurn(null);
    void handleForceResolve();
  };

  const handleRematchClick = () => {
    if (isRematching) return;
    const turn = room.turnVersion;
    if (confirmRematchTurn !== turn) {
      setConfirmRematchTurn(turn);
      if (rematchTimerRef.current) clearTimeout(rematchTimerRef.current);
      rematchTimerRef.current = setTimeout(() => {
        setConfirmRematchTurn((prev) => (prev === turn ? null : prev));
        rematchTimerRef.current = null;
      }, 5000);
      return;
    }
    if (rematchTimerRef.current) {
      clearTimeout(rematchTimerRef.current);
      rematchTimerRef.current = null;
    }
    setConfirmRematchTurn(null);
    void handleRematch();
  };

  const handleRematch = async () => {
    if (isRematching) return;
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
  const sttContextHints = {
    storyTitle: blueprint.title,
    location: gameState.worldState.locationLabel,
    castNames: [
      ...Object.values(blueprint.cast).map((c) => c.name),
      ...(blueprint.npcs?.map((n) => n.name) ?? []),
    ].slice(0, 12),
    items: (gameState.worldState.inventory ?? []).slice(0, 12),
    choices: currentTurn.choices.map((c) => c.label).slice(0, 6),
    recentLine: activeSegment?.text?.slice(0, 240),
  };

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
    preferServerStt: gameOptions.enhancedStt,
    contextHints: sttContextHints,
    isAudioPlaying: () => isPlayingQueueRef.current,
    onBeforeStart: () => {
      interruptQueue();
    },
    onTranscript: (spoken) => {
      void submitAction(resolveSpokenMultiplayerAction(spoken, currentTurn.choices));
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

  // Turn Countdown Timer (2+ players): creates survival urgency, pauses while speaking, soft auto-submits at 0s
  const isTurnTimerEligible =
    room.totalPlayers >= 2 &&
    room.status === 'playing' &&
    !gameState.ended &&
    !isResolving &&
    !isSubmittingAction &&
    !room.selfHasSubmitted &&
    !isPlayingQueue &&
    !isBuffering &&
    !isRoleRevealOpen &&
    selfAlive !== false &&
    crisisSecondsLeft === null &&
    !activeClash;

  const turnSecondsLeft = isTurnTimerEligible
    ? turnTimerState?.version === effectiveTurnVersion
      ? turnTimerState.seconds
      : MP_TURN_TIMER_SECONDS
    : null;

  useEffect(() => {
    if (
      !isTurnTimerEligible ||
      turnSecondsLeft === null ||
      isListening ||
      isTranscribing
    ) {
      return;
    }
    if (turnSecondsLeft <= 0) {
      if (turnTimerAutoSubmittedVersionRef.current !== effectiveTurnVersion) {
        turnTimerAutoSubmittedVersionRef.current = effectiveTurnVersion;
        void submitAction(
          customInputRef.current.trim() || TURN_TIMEOUT_FALLBACK_ACTION
        );
      }
      return;
    }
    if (turnSecondsLeft <= 5) {
      engineRef.current?.playCrisisTick(true);
    }
    const timer = window.setTimeout(() => {
      setTurnTimerState((prev) => {
        const current =
          prev?.version === effectiveTurnVersion
            ? prev.seconds
            : MP_TURN_TIMER_SECONDS;
        return { version: effectiveTurnVersion, seconds: Math.max(0, current - 1) };
      });
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [
    isTurnTimerEligible,
    turnSecondsLeft,
    isListening,
    isTranscribing,
    effectiveTurnVersion,
    submitAction,
    engineRef,
  ]);

  // Hands-free Auto-Mic: optionally opens mic when Beat 2 starts for a new turn
  const isAutoMicReady =
    autoMic &&
    micSupported &&
    room.status === 'playing' &&
    !gameState.ended &&
    !isResolving &&
    !isSubmittingAction &&
    !room.selfHasSubmitted &&
    !isPlayingQueue &&
    !isBuffering &&
    !isRoleRevealOpen &&
    selfAlive !== false &&
    !isListening &&
    !isTranscribing;

  useEffect(() => {
    if (!isAutoMicReady) return;
    if (autoMicTriggeredVersionRef.current === effectiveTurnVersion) return;
    const timer = window.setTimeout(() => {
      autoMicTriggeredVersionRef.current = effectiveTurnVersion;
      toggleListening();
    }, 250);
    return () => window.clearTimeout(timer);
  }, [isAutoMicReady, effectiveTurnVersion, toggleListening]);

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
        void handleForceResolveRef.current(crisisTimeoutAction);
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
  const darkness = 0.14 + (gameState.tension / 100) * 0.16;
  const flickers =
    lightsOut && gameState.tension >= 50 && gameOptions.vhsEffects;
  const isVisualMinimap = gameOptions.visualMode === 'visual-minimap';
  const isStoryAudioRunning = isPlayingQueue || isBuffering;
  const isBeat1Running = isStoryAudioRunning || isResolving;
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
        {isResolving
          ? 'กำลังรวมคำสั่งทั้งห้อง'
          : activeSegment
            ? formatSpeakerLabel(blueprint, activeSegment.speaker)
            : null}
      </span>
    </div>
  );

  const audioUnlockButton = needsAudioTap ? (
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
      className="min-h-[44px] rounded-[2px]"
    >
      <Headphones className="h-4 w-4 text-red-400" aria-hidden="true" />
      แตะเพื่อเปิดเสียงเทป
    </Button>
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
        className={`relative z-20 flex min-h-[44px] w-full cursor-pointer flex-col gap-1.5 rounded-[2px] border px-3 py-2 text-left text-xs transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
          showSecretRole && room.selfSecretRole.id === 'saboteur'
            ? 'border-red-900/70 bg-red-950/25'
            : 'border-border/80 bg-[#0E0E10]/90 hover:border-foreground/30'
        }`}
      >
        <div className="flex w-full items-center justify-between gap-2">
          <span className="flex items-center gap-2 font-medium text-foreground">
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
    room.players.length >= 2 &&
    room.enableSecretRoles !== false &&
    !gameState.ended ? (
      <div
        role="group"
        aria-label="โหวตชี้ตัวผู้ต้องสงสัย"
        className="relative z-20 flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-border/80 bg-[#0E0E10]/90 px-3 py-2 text-xs"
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
                  className={`min-h-[44px] cursor-pointer rounded-[2px] border px-2.5 py-1 text-xs transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 ${
                    isSelected
                      ? 'border-red-700 bg-red-950/40 font-medium text-foreground'
                      : 'border-border bg-[#060607]/80 text-zinc-300 hover:border-foreground/40 hover:text-foreground'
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

  const selfPartySkillBadge =
    room.selfPartySkill && !gameState.ended ? (
      <div
        role="status"
        aria-label={`สกิลของคุณ: ${room.selfPartySkill.title}`}
        className="flex items-center gap-2 truncate rounded-[2px] border border-[#F97316]/35 bg-[#121216] px-3 py-1.5 text-xs text-zinc-200"
      >
        <span
          aria-hidden="true"
          className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#F97316]"
        />
        <span className="truncate">
          <span className="font-medium text-[#F97316]">
            สกิลของคุณ: {room.selfPartySkill.title}
          </span>{' '}
          <span className="text-muted-foreground">
            — {room.selfPartySkill.bonusHint}
          </span>
        </span>
      </div>
    ) : null;

  const outcomesByPlayer = new Map(
    (currentTurn.actionOutcomes ?? []).map((o) => [
      o.playerName.trim().toLowerCase(),
      o,
    ])
  );

  const partyActionRevealCard =
    room.players.length >= 2 &&
    room.lastTurnActions.length > 0 &&
    !isResolving &&
    !gameState.ended ? (
      <div
        role="region"
        aria-label="การกระทำของทีมในเทิร์นนี้"
        className="w-full rounded-[2px] border border-border/80 bg-[#0E0E10]/90 px-3 py-2 text-left text-xs"
      >
        <p className="mb-1.5 font-mono text-[11px] text-muted-foreground">
          คำสั่งทั้งทีมในเทิร์นนี้
        </p>
        <ul className="flex flex-wrap gap-x-4 gap-y-1.5">
          {room.lastTurnActions.map((act, idx) => {
            const outcome = outcomesByPlayer.get(
              act.playerName.trim().toLowerCase()
            );
            const pillClass = outcome
              ? outcome.brokeRule || outcome.tier === 'chaos_fail'
                ? 'border-red-500/30 bg-red-500/10 text-red-300'
                : outcome.tier === 'critical'
                  ? 'border-[#F97316]/40 bg-[#F97316]/15 text-[#F97316]'
                  : outcome.tier === 'success'
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                    : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
              : '';
            const pillText = outcome
              ? outcome.tier === 'critical'
                ? `★ ${outcome.roll} ${outcome.tag}`
                : `${outcome.roll} ${outcome.tag}`
              : '';

            return (
              <li
                key={`${act.playerName}-${idx}`}
                className="flex flex-wrap items-center gap-1.5 text-zinc-200"
              >
                <span className="font-medium text-orange-400">
                  {act.playerName}:
                </span>
                {outcome && (
                  <span
                    className={`inline-flex items-center rounded-[2px] border px-1.5 py-0.5 font-mono text-[11px] leading-none tabular-nums ${pillClass}`}
                  >
                    {pillText}
                  </span>
                )}
                {outcome?.comboWith && (
                  <span className="inline-flex items-center rounded-[2px] border border-[#F97316]/30 bg-[#F97316]/10 px-1.5 py-0.5 font-mono text-[11px] leading-none text-[#F97316]">
                    +คอมโบ {outcome.comboWith}
                  </span>
                )}
                <span>{act.text}</span>
              </li>
            );
          })}
        </ul>
      </div>
    ) : null;

  const feedbackOverlays = (
    <>
      {room.selfSecretWhisper &&
        !isPlayingQueue &&
        !isResolving &&
        !gameState.ended && (
          <div
            role="status"
            className="w-full border-l-2 border-red-700 bg-red-950/25 px-3 py-2 text-left text-xs"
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
        <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
          {room.lastTurnActions.map((act, idx) => (
            <span
              key={idx}
              className="border-l border-border pl-2 text-left"
            >
              <span className="text-foreground">{act.playerName}:</span>{' '}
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
            className="flex w-full max-w-md items-center justify-between gap-4 border-l-2 border-red-700 bg-[#0E0E10]/90 px-3 py-2 text-left text-xs"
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
          className="ivoice-subtitle-shadow border-l-2 border-accent pl-3 text-xs text-foreground/90"
        >
          เบาะแสใหม่: {latestClueToast}
        </p>
      )}

      {consequences.length > 0 && !gameState.ended && (
        <div role="status" className="flex flex-wrap items-center gap-2">
          {consequences.map((item) => (
            <span
              key={item.id}
              className={`ivoice-popover-enter border-l-2 bg-[#0E0E10]/90 px-2.5 py-1 text-xs ${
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
    </>
  );

  return (
    <main
      className={`mx-auto flex min-h-dvh w-full flex-col justify-between px-4 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-10 sm:py-4 ${
        isVisualMinimap && !gameState.ended ? 'max-w-6xl' : 'max-w-3xl'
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
              !isBeat1Running && !gameState.ended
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
        showNotes={pauseOverlayTab === 'notes'}
        isMuted={isMuted}
        onBack={() => void handleLeaveRoom()}
        backLabel="ออก"
        backAriaLabel="ออกจากห้อง"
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
        roomCode={room.code}
        players={room.players}
        readyCount={room.readyCount}
        totalPlayers={room.totalPlayers}
        isResolving={isResolving}
        ended={gameState.ended}
        playerHp={selfHp}
        maxHp={selfMaxHp}
        isInnerVoice={isInnerVoice}
      />

      {selfAlive === false && (
        <div
          role="status"
          aria-live="polite"
          data-testid="knocked-out-banner"
          className="mx-auto mt-3 w-full max-w-3xl rounded-[2px] border border-red-700 bg-red-950/30 px-3.5 py-2.5 text-center font-mono text-xs text-red-200"
        >
          HP 0 — คุณหมดสติไปแล้ว รอเพื่อนจบเหตุการณ์
        </div>
      )}

      <StageNotesDrawer
        open={pauseOverlayTab !== null}
        initialTab={pauseOverlayTab === 'map' ? 'map' : 'notes'}
        onClose={() => setPauseOverlayTab(null)}
        blueprint={blueprint}
        worldState={gameState.worldState}
        cluesFound={gameState.cluesFound}
        transcript={room.transcript}
        sceneMap={hasMap ? gameState.worldState.sceneMap : null}
        companionName={blueprint.companionMode?.name}
        actionsDisabled={
          isSubmittingAction ||
          isResolving ||
          room.selfHasSubmitted ||
          selfAlive === false ||
          gameState.ended
        }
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

      {room.selfSecretRole && (
        <SecretRoleReveal
          open={isRoleRevealOpen}
          role={room.selfSecretRole}
          onDismiss={() => {
            if (activeRoleKey) setDismissedRoleKey(activeRoleKey);
          }}
        />
      )}

      {/* Cinema Co-op Body (2-Beat HUD or Ending Summary) */}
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
                    className="text-lg leading-relaxed sm:text-xl"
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
              onOpenNotes={() => setPauseOverlayTab('notes')}
              primaryActionLabel={
                isRematching
                  ? 'กำลังเริ่มใหม่...'
                  : confirmRematch
                    ? 'กดอีกครั้งเพื่อเริ่มรอบใหม่ทั้งห้อง'
                    : 'เล่นใหม่อีกครั้งพร้อมกัน'
              }
              primaryActionDisabled={isRematching}
              onPrimaryAction={handleRematchClick}
              secondaryActionLabel="ออกจากห้อง"
              onSecondaryAction={() => void handleLeaveRoom()}
            />
          )}
        </section>
      ) : isBeat1Running ? (
        /* Beat 1: Clean Scene + Lower-Third Subtitles + Quiet Skip */
        <section className="relative z-20 flex w-full flex-1 flex-col justify-end pt-4 pb-2">
          <div
            className={`mx-auto flex w-full max-w-2xl flex-col items-center gap-2.5 text-center ${
              isVisualMinimap ? 'mt-auto pb-8 sm:pb-12' : 'my-auto py-8'
            }`}
          >
            {audioUnlockButton}
            {speakerMeta}
            {partyActionRevealCard}
            {isResolving ? (
              <TurnProcessingBeat
                actions={
                  room.selfSubmittedText
                    ? [
                        {
                          playerName: selfPlayerName ?? 'คุณ',
                          text: room.selfSubmittedText,
                        },
                      ]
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
              className="flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-border/80 bg-[#0E0E10]/90 px-3 py-2 text-xs"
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
            gameState.worldState.sceneMap && (() => {
              const anchor = describeNodeSpatialAnchor(
                gameState.worldState.sceneMap
              );
              return (
                <>
                  {anchor && (
                    <div
                      data-testid="spatial-anchor-strip"
                      className="flex w-full flex-wrap items-center justify-between gap-2 rounded-[2px] border border-border bg-card px-3 py-2 text-left text-xs"
                    >
                      <span className="text-foreground">
                        {anchor.summaryLine}
                      </span>
                    </div>
                  )}
                  <MinimalMinimap
                    sceneMap={gameState.worldState.sceneMap}
                    theme={blueprint.theme}
                    companionName={blueprint.companionMode?.name}
                    npcs={blueprint.npcs}
                    selfCastId={selfCastId ?? undefined}
                    disabled={
                      isSubmittingAction || isResolving || room.selfHasSubmitted
                    }
                    onSelectNode={(node) => {
                      handlePrefillInput(`เดินไปที่${node.label}`);
                    }}
                    onSelectItem={(item) => {
                      handlePrefillInput(`เก็บ${item.name}`);
                    }}
                  />
                </>
              );
            })()}
          </div>

          {actionError && (
            <p role="alert" className="text-center text-xs text-red-400">
              {actionError}
            </p>
          )}

          <div className="flex w-full items-center justify-between gap-4 border-t border-border/40 pt-2">
            <span className="text-xs text-muted-foreground">
              {isResolving
                ? 'กำลังประมวลผลการกระทำของทุกคนในเทิร์นนี้...'
                : 'กำลังเล่าเรื่อง'}
            </span>
            {isPlayingQueue && (
              <div className="flex shrink-0 items-center gap-1">
                {micSupported &&
                  !room.selfHasSubmitted &&
                  !isResolving &&
                  !isRoleRevealOpen && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={toggleListening}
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
        /* Beat 2: Player Turn / Waiting on Friends (Director's Wide Stage) */
        (() => {
          const hasSidebar = Boolean(
            blueprint.goal || (hasMap && gameState.worldState.sceneMap)
          );
          return (
            <section
              className={`relative z-20 mx-auto my-auto w-full py-4 ${
                hasSidebar
                  ? 'grid max-w-6xl grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start lg:gap-10'
                  : 'flex max-w-3xl flex-col gap-5'
              }`}
            >
              <div
                className={`flex flex-col gap-5 ${
                  hasSidebar ? 'lg:col-span-7' : 'w-full'
                }`}
              >
                {audioUnlockButton && (
                  <div className="flex justify-center">{audioUnlockButton}</div>
                )}

                {/* Layer 1: Character Quote Card */}
                <div className="flex flex-col gap-1.5 border-l-2 border-accent pl-4">
                  <div className="flex items-center justify-between gap-2">
                    {speakerMeta}
                    {activeSegment && !isResolving && (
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

                {(selfPartySkillBadge || secretRoleCard || suspectVoteCard) && (
                  <div className="flex flex-col gap-2">
                    {selfPartySkillBadge}
                    {secretRoleCard}
                    {suspectVoteCard}
                  </div>
                )}

                {actionError && (
                  <p role="alert" className="text-center text-xs text-red-400">
                    {actionError}
                  </p>
                )}

                {activeClash && selfCastId && room.status === 'playing' ? (
                  <PvpClashBar
                    clash={activeClash}
                    selfCastId={selfCastId}
                    inventory={gameState.worldState.inventory}
                    isSubmitting={isSubmittingClash}
                    onSubmitClash={handleSubmitClash}
                    onTickUrgent={(urgent) =>
                      engineRef.current?.playCrisisTick(urgent)
                    }
                  />
                ) : room.selfHasSubmitted ? (
                  <div className="flex flex-col gap-3 rounded-[2px] border border-border bg-card p-4">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-foreground">ส่งการกระทำของคุณแล้ว</span>
                      <span className="font-mono text-muted-foreground tabular-nums">
                        พร้อมแล้ว {room.readyCount}/{room.totalPlayers} คน
                      </span>
                    </div>
                    {room.selfSubmittedText && (
                      <p className="border-l-2 border-accent pl-3 text-sm text-zinc-200">
                        “{room.selfSubmittedText}”
                      </p>
                    )}
                    <p className="text-xs text-muted-foreground">
                      กำลังรอเพื่อนที่เหลือส่งการกระทำ...
                    </p>
                    {room.readyCount >= 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isForcingResolve}
                        onClick={handleForceResolveClick}
                        className={`min-h-[44px] self-start rounded-[2px] border text-xs ${
                          confirmForceResolve
                            ? 'border-amber-500/60 bg-amber-500/10 text-amber-200 hover:bg-amber-500/15'
                            : 'border-border/70 text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {isForcingResolve
                          ? 'กำลังดำเนินเหตุการณ์...'
                          : confirmForceResolve
                            ? `กดอีกครั้งเพื่อข้ามเพื่อนที่เหลือ (${room.readyCount}/${room.totalPlayers})`
                            : `ข้ามคนที่ยังไม่ส่ง (${room.readyCount}/${room.totalPlayers} พร้อมแล้ว)`}
                      </Button>
                    )}
                  </div>
                ) : (
                  <>
                    {(turnSecondsLeft !== null || micSupported) && (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {turnSecondsLeft !== null ? (
                          <div
                            data-testid="mp-turn-timer"
                            role="status"
                            aria-live="off"
                            className={`inline-flex items-center gap-2 rounded-[2px] border bg-card px-2.5 py-1 text-xs font-mono tabular-nums ${
                              isListening || isTranscribing
                                ? 'border-border text-muted-foreground'
                                : turnSecondsLeft <= 5
                                  ? 'border-red-700/60 text-red-400'
                                  : 'border-border text-foreground'
                            }`}
                          >
                            <span>
                              {isListening || isTranscribing
                                ? 'กำลังฟังเสียงคุณ (หยุดเวลาชั่วคราว)'
                                : `เหลือเวลาตัดสินใจ ${turnSecondsLeft} วิ`}
                            </span>
                          </div>
                        ) : (
                          <span />
                        )}
                        {micSupported && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            data-testid="mp-auto-mic-toggle"
                            aria-pressed={autoMic}
                            onClick={() => setAutoMic((prev) => !prev)}
                            className={`min-h-[36px] rounded-[2px] border px-2.5 text-xs transition-colors duration-150 ${
                              autoMic
                                ? 'border-accent/60 bg-accent/10 text-foreground'
                                : 'border-border text-muted-foreground hover:text-foreground'
                            }`}
                          >
                            {autoMic ? 'ไมค์อัตโนมัติ: เปิด' : 'ไมค์อัตโนมัติ: ปิด'}
                          </Button>
                        )}
                      </div>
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
                      isDisabled={isSubmittingAction || selfAlive === false}
                      onSubmitText={(text) => void submitAction(text)}
                      choices={currentTurn.choices}
                      onSelectChoice={(choice: StoryChoice) =>
                        void submitAction(choice.label)
                      }
                      focusSignal={inputFocusSignal}
                      voiceProvider={voiceProvider}
                      noThaiVoice={noThaiVoice}
                      showFreeformTip={room.turnVersion <= 1}
                    />

                    {room.readyCount >= 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isForcingResolve}
                        onClick={handleForceResolveClick}
                        className={`min-h-[44px] self-start rounded-[2px] border text-xs ${
                          confirmForceResolve
                            ? 'border-amber-500/60 bg-amber-500/10 text-amber-200 hover:bg-amber-500/15'
                            : 'border-border/70 text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {isForcingResolve
                          ? 'กำลังดำเนินเหตุการณ์...'
                          : confirmForceResolve
                            ? `กดอีกครั้งเพื่อข้ามเพื่อนที่เหลือ (${room.readyCount}/${room.totalPlayers})`
                            : `ข้ามคนที่ยังไม่ส่ง (${room.readyCount}/${room.totalPlayers} พร้อมแล้ว)`}
                      </Button>
                    )}
                  </>
                )}
              </div>

              {hasSidebar && (
                <aside className="flex flex-col gap-3 lg:col-span-5 lg:sticky lg:top-20">
                  {blueprint.goal && (
                    <div
                      role="region"
                      aria-label="ภารกิจหลัก"
                      className="flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-border bg-card px-3.5 py-2.5 text-xs"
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
                        npcs={blueprint.npcs}
                        selfCastId={selfCastId ?? undefined}
                        defaultExpanded
                        disabled={
                          isSubmittingAction || isResolving || room.selfHasSubmitted
                        }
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
          );
        })()
      )}
    </main>
  );
}
