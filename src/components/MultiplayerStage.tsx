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
  FastForward,
  Headphones,
  Mic,
  MicOff,
  RotateCcw,
  ScrollText,
  Send,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { CaseTapeSummary } from '@/components/CaseTapeSummary';
import { PasscodePrompt } from '@/components/PasscodePrompt';
import { TurnProcessingBeat } from '@/components/TurnProcessingBeat';
import { TypewriterSubtitle } from '@/components/TypewriterSubtitle';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { WaveformVisualizer } from '@/components/WaveformVisualizer';
import type { HorrorAudioEngine } from '@/lib/audio/soundscape';
import type { RoomPublicView } from '@/lib/multiplayer/types';
import { clearStoredPasscode, getApiHeaders } from '@/lib/security/client-auth';
import { buildShareText, copyText } from '@/lib/share';
import { getGameOptions, useGameOptions } from '@/lib/storage/options';
import type {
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

const MAX_INPUT_LENGTH = 500;
const POLL_INTERVAL_MS = 2000;
const MAX_CONSECUTIVE_404 = 3;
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
  const [activeSegment, setActiveSegment] = useState<NarrationSegment | null>(
    null
  );
  const [isPlayingQueue, setIsPlayingQueue] = useState(false);
  const [isSubmittingAction, setIsSubmittingAction] = useState(false);
  const [isForcingResolve, setIsForcingResolve] = useState(false);
  const [isRematching, setIsRematching] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [showNotes, setShowNotes] = useState(false);
  const [customInput, setCustomInput] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [voiceProvider, setVoiceProvider] =
    useState<VoiceProviderType>('browser');
  const [clueFlash, setClueFlash] = useState(false);
  const [latestClueToast, setLatestClueToast] = useState<string | null>(null);
  const [crisisSecondsLeft, setCrisisSecondsLeft] = useState<number | null>(
    null
  );
  const [shareCopied, setShareCopied] = useState(false);
  const [needsPasscode, setNeedsPasscode] = useState(false);
  const [actionError, setActionError] = useState('');
  const [micError, setMicError] = useState('');
  const [needsAudioTap, setNeedsAudioTap] = useState(false);
  const [noThaiVoice, setNoThaiVoice] = useState(false);
  const [impactFlash, setImpactFlash] = useState(false);
  const [skippedCurrent, setSkippedCurrent] = useState(false);
  const gameOptions = useGameOptions();
  const impactTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastWhisperRef = useRef<string | null>(null);

  const micSupported = useSyncExternalStore(
    () => () => {},
    () => 'SpeechRecognition' in window || 'webkitSpeechRecognition' in window,
    () => false
  );

  const queueRunRef = useRef(0);
  const lastPlayedVersionRef = useRef(0);
  const missCountRef = useRef(0);
  const roomRef = useRef<RoomPublicView>(initialRoom);
  const prevClueCountRef = useRef(initialRoom.gameState.cluesFound.length);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const notesBoxRef = useRef<HTMLDivElement | null>(null);
  const clueFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clueToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shareTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isResolvingRef = useRef(initialRoom.status === 'resolving');
  const ttsCacheRef = useRef<
    Map<
      string,
      { fallback?: boolean; audioBase64?: string; provider?: VoiceProviderType }
    >
  >(new Map());

  const blueprint = room.blueprint;
  const gameState = room.gameState;
  const currentTurn = room.currentTurn;
  const isResolving = room.status === 'resolving';

  useEffect(() => {
    roomRef.current = room;
  }, [room]);

  useEffect(() => {
    isResolvingRef.current = isResolving;
  }, [isResolving]);

  useEffect(() => {
    const engine = engineRef.current;
    return () => {
      queueRunRef.current += 1;
      recognitionRef.current?.stop();
      engine?.stopSpeech();
      engine?.stopThinkingLoop();
      engine?.stopHeartbeat();
      if (clueFlashTimerRef.current) clearTimeout(clueFlashTimerRef.current);
      if (clueToastTimerRef.current) clearTimeout(clueToastTimerRef.current);
      if (shareTimerRef.current) clearTimeout(shareTimerRef.current);
      if (impactTimerRef.current) clearTimeout(impactTimerRef.current);
    };
  }, [engineRef]);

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

  // Subtle whisper sting when this player receives a private Secret Whisper
  useEffect(() => {
    if (
      room.selfSecretWhisper &&
      room.selfSecretWhisper !== lastWhisperRef.current
    ) {
      lastWhisperRef.current = room.selfSecretWhisper;
      engineRef.current?.playSfx('whisper_sting');
    }
  }, [room.selfSecretWhisper, engineRef]);

  const getWaveformData = useCallback(
    (target: Uint8Array<ArrayBuffer>) =>
      engineRef.current?.getWaveformData(target) ?? false,
    [engineRef]
  );

  const playSegmentsQueue = useCallback(
    async (segments: NarrationSegment[], storyBlueprint: StoryBlueprint) => {
      const runId = ++queueRunRef.current;
      const isStale = () => queueRunRef.current !== runId;

      let engine: HorrorAudioEngine;
      try {
        engine = await ensureEngine();
      } catch {
        setNeedsAudioTap(true);
        return;
      }
      if (isStale()) return;

      setNeedsAudioTap(false);
      setIsPlayingQueue(true);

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
        if (cached) return Promise.resolve(cached);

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

        const data = currentAudioPromise
          ? await currentAudioPromise
          : { fallback: true, provider: 'browser' as const };
        if (isStale()) break;

        if (data.provider) setVoiceProvider(data.provider);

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
            // fall through to browser voice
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
            // fall through to browser voice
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

      if (!isStale()) {
        setIsPlayingQueue(false);
      }
    },
    [ensureEngine, triggerHorrorImpact]
  );

  // Sync audio playback ONLY when turnVersion actually advances (never cancelled by polling)
  useEffect(() => {
    if (room.turnVersion <= lastPlayedVersionRef.current) return;
    if (room.status === 'lobby') return;

    const latest = roomRef.current;
    lastPlayedVersionRef.current = latest.turnVersion;
    const engine = engineRef.current;
    engine?.stopThinkingLoop();
    engine?.setAmbientProfile(latest.blueprint.ambience ?? 'room');
    engine?.setTension(latest.gameState.tension);
    if (latest.gameState.ended) {
      engine?.stopHeartbeat();
    }

    if (latest.gameState.cluesFound.length > prevClueCountRef.current) {
      const newest =
        latest.gameState.cluesFound[latest.gameState.cluesFound.length - 1];
      engine?.playClueChime();
      const flashInit = setTimeout(() => {
        setClueFlash(true);
        if (newest) setLatestClueToast(newest);
      }, 0);
      if (clueFlashTimerRef.current) clearTimeout(clueFlashTimerRef.current);
      clueFlashTimerRef.current = setTimeout(() => setClueFlash(false), 2600);
      if (clueToastTimerRef.current) clearTimeout(clueToastTimerRef.current);
      clueToastTimerRef.current = setTimeout(
        () => setLatestClueToast(null),
        4200
      );
      prevClueCountRef.current = latest.gameState.cluesFound.length;
      void playSegmentsQueue(latest.currentTurn.segments, latest.blueprint);
      return () => clearTimeout(flashInit);
    }

    prevClueCountRef.current = latest.gameState.cluesFound.length;
    void playSegmentsQueue(latest.currentTurn.segments, latest.blueprint);
  }, [room.turnVersion, room.status, engineRef, playSegmentsQueue]);

  // Thinking loop sound while server is resolving turn
  useEffect(() => {
    if (isResolving) {
      engineRef.current?.startThinkingLoop();
    } else {
      engineRef.current?.stopThinkingLoop();
    }
  }, [isResolving, engineRef]);

  // Poll room state every 2s
  useEffect(() => {
    let cancelled = false;
    missCountRef.current = 0;

    const poll = async () => {
      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(room.code)}`, {
          headers: {
            ...getApiHeaders(),
            'x-ivoice-player': playerId,
          },
          cache: 'no-store',
        });
        if (cancelled) return;
        if (res.status === 404) {
          missCountRef.current += 1;
          if (missCountRef.current >= MAX_CONSECUTIVE_404) {
            setActionError('ห้องนี้หมดอายุหรือถูกปิดแล้ว');
          }
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as { room?: RoomPublicView };
        if (cancelled || !data.room) return;
        missCountRef.current = 0;
        setActionError((prev) =>
          prev === 'ห้องนี้หมดอายุหรือถูกปิดแล้ว' ? '' : prev
        );
        setRoom(data.room);
      } catch {
        // transient network error
      }
    };

    const interval = setInterval(() => {
      void poll();
    }, POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [room.code, playerId]);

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

      queueRunRef.current += 1;
      engineRef.current?.stopSpeech();
      engineRef.current?.playImmediateAck(blueprint.ambience ?? 'room');
      setIsPlayingQueue(false);
      setActionError('');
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
    ]
  );

  const handleForceResolve = useCallback(
    async (timeoutAction?: string) => {
      if (!room.isHost || isForcingResolve || isResolvingRef.current) return;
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

        const data = (await res.json()) as {
          room?: RoomPublicView;
          error?: string;
        };

        if (!res.ok || !data.room) {
          engineRef.current?.stopThinkingLoop();
          setActionError(data.error || 'ไม่สามารถตัดสินเทิร์นได้');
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
    [room.isHost, room.code, isForcingResolve, playerId, engineRef]
  );

  const handleRematch = async () => {
    if (!room.isHost || isRematching) return;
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
      setRoom(data.room);
      setIsRematching(false);
    } catch {
      setActionError('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ');
      setIsRematching(false);
    }
  };

  const handleLeaveRoom = async () => {
    queueRunRef.current += 1;
    if (isListening) recognitionRef.current?.stop();
    engineRef.current?.stopSpeech();
    engineRef.current?.stopThinkingLoop();
    engineRef.current?.stopHeartbeat();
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

  // Crisis countdown (Host auto-resolves at 0s so only one client triggers it)
  useEffect(() => {
    const crisis = currentTurn.crisis;
    if (!crisis || isPlayingQueue || isResolving || gameState.ended) {
      return;
    }

    let remaining = crisis.seconds;
    const initTimer = setTimeout(() => setCrisisSecondsLeft(remaining), 0);
    const interval = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearInterval(interval);
        setCrisisSecondsLeft(null);
        if (room.isHost) {
          void handleForceResolve(crisis.timeoutAction);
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
    currentTurn,
    isPlayingQueue,
    isResolving,
    gameState.ended,
    room.isHost,
    handleForceResolve,
    engineRef,
  ]);

  const startListening = useCallback(() => {
    if (
      !micSupported ||
      isSubmittingAction ||
      isResolving ||
      room.selfHasSubmitted ||
      gameState.ended ||
      isListening
    ) {
      return;
    }

    queueRunRef.current += 1;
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
      const spoken = event.results?.[0]?.[0]?.transcript?.trim();
      setIsListening(false);
      engineRef.current?.setSpeaking(false);
      if (spoken) {
        void submitAction(spoken);
      }
    };

    rec.onerror = (ev) => {
      setIsListening(false);
      engineRef.current?.setSpeaking(false);
      const code = ev?.error;
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        setMicError(
          'ไม่ได้รับสิทธิ์ใช้ไมค์ — กดอนุญาตไมค์ที่แถบ URL หรือพิมพ์โต้ตอบด้านล่าง'
        );
      } else if (code === 'audio-capture') {
        setMicError('ไม่พบไมโครโฟนบนอุปกรณ์นี้');
      } else if (code && code !== 'no-speech' && code !== 'aborted') {
        setMicError('ไมค์ขัดข้องชั่วคราว สามารถพิมพ์โต้ตอบด้านล่างได้');
      }
    };

    rec.onend = () => {
      setIsListening(false);
      engineRef.current?.setSpeaking(false);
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
  }, [
    micSupported,
    isSubmittingAction,
    isResolving,
    room.selfHasSubmitted,
    gameState.ended,
    isListening,
    engineRef,
    submitAction,
  ]);

  const stopListening = useCallback(() => {
    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      engineRef.current?.playMicClick('close');
      engineRef.current?.setSpeaking(false);
    }
  }, [isListening, engineRef]);

  // Spacebar Push-to-Talk
  useEffect(() => {
    if (gameState.ended || !micSupported || room.selfHasSubmitted) return;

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
  }, [
    gameState.ended,
    micSupported,
    room.selfHasSubmitted,
    startListening,
    stopListening,
  ]);

  useEffect(() => {
    const box = notesBoxRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [showNotes, room.transcript.length]);

  const handleSkipAudio = () => {
    queueRunRef.current += 1;
    engineRef.current?.stopSpeech();
    setIsPlayingQueue(false);
    setSkippedCurrent(true);
    const lastSeg =
      currentTurn.segments[currentTurn.segments.length - 1] || null;
    setActiveSegment(lastSeg);
  };

  const handleReplaySegment = async () => {
    if (!activeSegment || isResolving) return;
    await playSegmentsQueue([activeSegment], blueprint);
  };

  const handleToggleMute = () => {
    const next = !isMuted;
    setIsMuted(next);
    engineRef.current?.setMuted(next);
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
            setActionError('บันทึกรหัสผ่านแล้ว กรุณาส่งคำสั่งอีกครั้ง');
          }}
          onCancel={() => setNeedsPasscode(false)}
        />
      )}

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
      <header className="flex flex-col gap-3 border-b border-zinc-900 pb-3">
        <div className="flex items-center justify-between gap-2">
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
            <Badge variant="muted" className="font-mono">
              {room.code}
            </Badge>
            <span className="hidden text-xs text-muted-foreground sm:inline">
              {gameState.worldState.locationLabel}
            </span>
          </div>

          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void handleLeaveRoom()}
              aria-label="Leave room"
              className="text-xs text-muted-foreground"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">ออก</span>
            </Button>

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
                <span
                  className={`font-mono ${clueFlash ? 'animate-pulse' : ''}`}
                >
                  {gameState.cluesFound.length}
                </span>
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
        </div>

        {/* Live Co-op Readiness Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            {room.players.map((p) => (
              <span
                key={p.publicId}
                className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 ${
                  p.hasSubmitted
                    ? 'border-red-900/60 bg-red-950/30 text-zinc-200'
                    : 'border-zinc-800 bg-card text-zinc-400'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    p.hasSubmitted ? 'bg-red-500' : 'bg-zinc-600'
                  }`}
                />
                <span>
                  {p.name}
                  {p.isSelf ? ' (คุณ)' : ''}
                </span>
              </span>
            ))}
          </div>
          {!gameState.ended && (
            <span className="font-mono text-muted-foreground">
              {isResolving
                ? 'AI กำลังตัดสิน...'
                : `พร้อมแล้ว ${room.readyCount}/${room.totalPlayers} คน`}
            </span>
          )}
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
              {room.transcript.map((item) => (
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

      {/* Center Voice Stage */}
      <section className="my-auto flex flex-col items-center gap-6 py-8 text-center">
        {needsAudioTap && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() =>
              void playSegmentsQueue(currentTurn.segments, blueprint)
            }
          >
            <Headphones className="h-3.5 w-3.5 text-red-400" />
            แตะเพื่อเปิดเสียงเทป
          </Button>
        )}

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
          isProcessing={isResolving}
          isTape={isTapeSpeaking}
          tension={gameState.tension}
        />

        <div className="min-h-20 w-full max-w-lg">
          {isResolving ? (
            <TurnProcessingBeat
              actions={
                room.lastTurnActions.length > 0
                  ? room.lastTurnActions
                  : undefined
              }
            />
          ) : activeSegment ? (
            <TypewriterSubtitle
              text={activeSegment.text}
              isPlaying={isPlayingQueue}
              mood={activeSegment.mood}
              instant={skippedCurrent}
            />
          ) : null}
        </div>

        {room.selfSecretWhisper && !isResolving && !gameState.ended && (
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
          <div className="flex flex-wrap justify-center gap-2 text-xs text-zinc-500">
            {room.lastTurnActions.map((act, idx) => (
              <span
                key={idx}
                className="border-l border-zinc-800 pl-2 text-left"
              >
                <span className="text-zinc-300">{act.playerName}:</span>{' '}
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
            !isResolving && (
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

      {/* Co-op Action Footer */}
      <footer className="border-t border-zinc-900 pt-5">
        {gameState.ended ? (
          <CaseTapeSummary
            storyTitle={blueprint.title}
            clockTime={gameState.clockTime}
            endingTitle={gameState.endingTitle}
            endingSummary={gameState.endingSummary}
            cluesCount={gameState.cluesFound.length}
            peakTension={room.peakTension}
            players={room.players.map((p) => ({
              name: p.name,
              isHost: p.isHost,
            }))}
            shareCopied={shareCopied}
            onCopyShare={() => void handleCopyShare()}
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
        ) : (
          <div className="flex flex-col gap-4">
            {actionError && (
              <p className="text-center text-xs text-red-400">{actionError}</p>
            )}

            {isResolving ? (
              <div className="rounded-md border border-border bg-card px-4 py-3 text-center text-xs text-muted-foreground">
                AI กำลังประมวลผลการกระทำของทุกคนในเทิร์นนี้...
              </div>
            ) : room.selfHasSubmitted ? (
              <div className="flex flex-col gap-3 rounded-md border border-border bg-card p-4">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-zinc-300">ส่งการกระทำของคุณแล้ว</span>
                  <span className="font-mono text-muted-foreground">
                    พร้อมแล้ว {room.readyCount}/{room.totalPlayers} คน
                  </span>
                </div>
                {room.selfSubmittedText && (
                  <p className="border-l border-red-700 pl-3 text-sm text-zinc-200">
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
                    className="self-start"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {isForcingResolve
                      ? 'กำลังให้ AI ตัดสิน...'
                      : 'ให้ AI ตัดสินเลย'}
                  </Button>
                )}
              </div>
            ) : (
              <>
                <div className="flex flex-col gap-3">
                  {micSupported ? (
                    <Button
                      type="button"
                      variant={isListening ? 'default' : 'secondary'}
                      size="lg"
                      onClick={() =>
                        isListening ? stopListening() : startListening()
                      }
                      disabled={isSubmittingAction}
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
                          กดเพื่อพูดการกระทำของคุณ (หรือกด Space ค้าง)
                        </>
                      )}
                    </Button>
                  ) : (
                    <p className="text-center text-xs text-zinc-500">
                      เบราว์เซอร์นี้ไม่รองรับไมค์ — แนะนำเปิดใน Chrome / Safari หรือพิมพ์โต้ตอบด้านล่าง
                    </p>
                  )}

                  {micError && (
                    <p className="text-center text-xs text-red-400">
                      {micError}
                    </p>
                  )}

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void submitAction(customInput);
                    }}
                    className="flex items-center gap-2"
                  >
                    <Input
                      value={customInput}
                      onChange={(e) => setCustomInput(e.target.value)}
                      maxLength={MAX_INPUT_LENGTH}
                      placeholder="หรือพิมพ์สิ่งที่คุณจะพูด / ทำในเทิร์นนี้..."
                      disabled={isSubmittingAction}
                      aria-label="Co-op action input"
                      className="border-zinc-800 bg-transparent text-sm"
                    />
                    <Button
                      type="submit"
                      variant="secondary"
                      size="icon"
                      disabled={isSubmittingAction || !customInput.trim()}
                      aria-label="Send action"
                    >
                      <Send className="h-4 w-4" />
                    </Button>
                  </form>
                </div>

                {currentTurn.choices.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <span className="text-xs text-zinc-600">หรือเลือกแนวทาง</span>
                    <div className="flex flex-col gap-1.5">
                      {currentTurn.choices.map((choice: StoryChoice) => (
                        <button
                          key={choice.id}
                          type="button"
                          disabled={isSubmittingAction}
                          onClick={() => void submitAction(choice.label)}
                          className="cursor-pointer border-l border-zinc-800 py-1 pl-3 text-left text-xs text-zinc-400 transition-colors duration-150 hover:border-red-800 hover:text-zinc-100 disabled:pointer-events-none disabled:opacity-40"
                        >
                          {choice.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {room.isHost && room.readyCount >= 1 && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={isForcingResolve}
                    onClick={() => void handleForceResolve()}
                    className="self-start text-xs"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-red-400" />
                    {isForcingResolve
                      ? 'กำลังให้ AI ตัดสิน...'
                      : `ให้ AI ตัดสินเลย (${room.readyCount}/${room.totalPlayers} พร้อมแล้ว)`}
                  </Button>
                )}
              </>
            )}

            {voiceProvider === 'browser' && noThaiVoice && (
              <p className="text-center text-xs text-zinc-500">
                เครื่องนี้ไม่มีเสียงภาษาไทย จึงแสดงเป็นข้อความอย่างเดียว · ลองเปิดด้วย Microsoft Edge หรือเพิ่มเสียงไทยใน Windows
              </p>
            )}
          </div>
        )}
      </footer>
    </main>
  );
}
