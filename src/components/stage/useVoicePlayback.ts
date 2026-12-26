'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { extractTimedFoleyCues } from '@/lib/audio/foley-triggers';
import type { HorrorAudioEngine } from '@/lib/audio/soundscape';
import { clearStoredPasscode, getApiHeaders } from '@/lib/security/client-auth';
import { getGameOptions } from '@/lib/storage/options';
import type { TranscriptItem } from '@/lib/storage/progress';
import type {
  NarrationSegment,
  SfxCue,
  SpeakerId,
  StoryBlueprint,
  VoiceProviderType,
} from '@/stories/types';

// Sound effect leads the voice line slightly, but only starts once the voice is ready
const SFX_LEAD_MS = 180;
const MAX_PRE_PAUSE_MS = 420;
const MAX_POST_PAUSE_MS = 260;
const IMPACT_SFX = new Set<SfxCue>([
  'power_out',
  'knock',
  'heartbeat_spike',
  'brakes_screech',
  'whisper_sting',
  'door_lock',
  'crisis_alarm',
  'ending_sting_dark',
]);

type PrefetchedAudio = {
  fallback?: boolean;
  audioBase64?: string;
  audioUrl?: string;
  provider?: VoiceProviderType;
};

export function formatSpeakerLabel(
  blueprint: StoryBlueprint,
  speaker: SpeakerId
): string {
  if (blueprint.innerVoiceMode && speaker === 'narrator') {
    return 'เสียงในหัว';
  }
  if (
    speaker === 'narrator' &&
    blueprint.companionMode?.enabled &&
    blueprint.companionMode.name.trim()
  ) {
    return blueprint.companionMode.name.trim();
  }
  return blueprint.cast[speaker].name.replace(/\s*\((.+)\)$/, ' · $1');
}

export function makeTranscriptItem(
  blueprint: StoryBlueprint,
  seg: NarrationSegment
): TranscriptItem {
  return {
    id: `${Date.now()}-${Math.random()}`,
    speakerLabel: formatSpeakerLabel(blueprint, seg.speaker),
    text: seg.text,
  };
}

export function resolveEndingSfx(
  endingId?: string,
  tension = 50
): 'ending_sting_relief' | 'ending_sting_dark' {
  if (
    endingId &&
    /(release|truth|dawn|escape|survive|safe|saved|relief|free|good|clean|true|banish)/i.test(
      endingId
    )
  ) {
    return 'ending_sting_relief';
  }
  return tension < 55 ? 'ending_sting_relief' : 'ending_sting_dark';
}

function getSegmentTtsCacheKey(
  storyBlueprint: StoryBlueprint,
  seg: NarrationSegment
): string {
  return `${storyBlueprint.id}|${storyBlueprint.theme ?? ''}|${storyBlueprint.customTheme ?? ''}|${seg.speaker}|${seg.mood}|${(seg.spokenText || seg.text).trim()}`;
}

export interface UseVoicePlaybackOptions {
  engineRef: React.RefObject<HorrorAudioEngine | null>;
  ensureEngine: () => Promise<HorrorAudioEngine>;
  onUnauthorized?: () => void;
  onRecordTranscript?: (item: TranscriptItem) => void;
}

export interface PlayQueueOptions {
  record?: boolean;
  checkAudioResume?: boolean;
  onSegmentStart?: (seg: NarrationSegment, durationMs: number) => void;
  onComplete?: () => void;
}

export function useVoicePlayback({
  engineRef,
  ensureEngine,
  onUnauthorized,
  onRecordTranscript,
}: UseVoicePlaybackOptions) {
  const [activeSegment, setActiveSegment] = useState<NarrationSegment | null>(
    null
  );
  const [activeDurationMs, setActiveDurationMs] = useState<number>(0);
  const [isPlayingQueue, setIsPlayingQueue] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [voiceProvider, setVoiceProvider] =
    useState<VoiceProviderType | null>(null);
  const [noThaiVoice, setNoThaiVoice] = useState(false);
  const [skippedCurrent, setSkippedCurrent] = useState(false);
  const [needsAudioTap, setNeedsAudioTap] = useState(false);
  const [impactFlash, setImpactFlash] = useState(false);

  const queueRunRef = useRef(0);
  const isPlayingQueueRef = useRef(false);
  const activeSegmentRef = useRef<NarrationSegment | null>(null);
  const activeAbortRef = useRef<AbortController | null>(null);
  const impactTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingTranscriptRef = useRef<{
    blueprint: StoryBlueprint | null;
    segments: NarrationSegment[];
  }>({ blueprint: null, segments: [] });
  const ttsCacheRef = useRef<Map<string, PrefetchedAudio>>(new Map());
  const inFlightTtsRef = useRef<Map<string, Promise<PrefetchedAudio>>>(new Map());

  const onUnauthorizedRef = useRef(onUnauthorized);
  const onRecordTranscriptRef = useRef(onRecordTranscript);

  useEffect(() => {
    onUnauthorizedRef.current = onUnauthorized;
  }, [onUnauthorized]);

  useEffect(() => {
    onRecordTranscriptRef.current = onRecordTranscript;
  }, [onRecordTranscript]);

  useEffect(() => {
    activeSegmentRef.current = activeSegment;
  }, [activeSegment]);

  useEffect(() => {
    isPlayingQueueRef.current = isPlayingQueue;
  }, [isPlayingQueue]);

  const abortAllFetches = useCallback(() => {
    if (activeAbortRef.current) {
      activeAbortRef.current.abort();
      activeAbortRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      queueRunRef.current += 1;
      abortAllFetches();
      if (impactTimerRef.current) {
        clearTimeout(impactTimerRef.current);
      }
    };
  }, [abortAllFetches]);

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

  const takePendingTranscript = useCallback((): TranscriptItem[] => {
    const { blueprint: pendingBlueprint, segments } =
      pendingTranscriptRef.current;
    pendingTranscriptRef.current = { blueprint: pendingBlueprint, segments: [] };
    if (!pendingBlueprint || segments.length === 0) return [];
    return segments.map((seg) => makeTranscriptItem(pendingBlueprint, seg));
  }, []);

  const clearPendingTranscript = useCallback(() => {
    pendingTranscriptRef.current = { blueprint: null, segments: [] };
  }, []);

  const interruptQueue = useCallback((): TranscriptItem[] => {
    const unheard = takePendingTranscript();
    queueRunRef.current += 1;
    abortAllFetches();
    engineRef.current?.stopSpeech();
    isPlayingQueueRef.current = false;
    setIsPlayingQueue(false);
    setIsBuffering(false);
    return unheard;
  }, [takePendingTranscript, abortAllFetches, engineRef]);

  const prefetchSegment = useCallback(
    (seg: NarrationSegment, storyBlueprint: StoryBlueprint) => {
      if (seg.audioUrl) return;
      const key = getSegmentTtsCacheKey(storyBlueprint, seg);
      if (ttsCacheRef.current.has(key) || inFlightTtsRef.current.has(key)) {
        return;
      }

      const castMember = storyBlueprint.cast[seg.speaker];
      const reqController = new AbortController();
      const timeoutId = setTimeout(() => reqController.abort(), 26000);

      const promise: Promise<PrefetchedAudio> = fetch('/api/voice/tts', {
        method: 'POST',
        headers: getApiHeaders(),
        signal: reqController.signal,
        body: JSON.stringify({
          storyId: storyBlueprint.id,
          ...(storyBlueprint.theme ? { theme: storyBlueprint.theme } : {}),
          ...(storyBlueprint.customTheme
            ? { customTheme: storyBlueprint.customTheme }
            : {}),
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
          if (res.status === 401) {
            clearStoredPasscode();
            onUnauthorizedRef.current?.();
            return { fallback: true, provider: 'browser' as const };
          }
          if (!res.ok) {
            return { fallback: true, provider: 'browser' as const };
          }
          const data = (await res.json()) as PrefetchedAudio;
          if (!data.fallback && data.audioBase64) {
            ttsCacheRef.current.set(key, data);
          }
          return data;
        })
        .catch(() => ({ fallback: true, provider: 'browser' as const }))
        .finally(() => {
          clearTimeout(timeoutId);
          if (inFlightTtsRef.current.get(key) === promise) {
            inFlightTtsRef.current.delete(key);
          }
        });

      inFlightTtsRef.current.set(key, promise);
    },
    []
  );

  const playQueue = useCallback(
    async (
      segments: NarrationSegment[],
      storyBlueprint: StoryBlueprint,
      options?: PlayQueueOptions
    ): Promise<{ completed: boolean }> => {
      const runId = ++queueRunRef.current;
      const isStale = () => queueRunRef.current !== runId;
      const record = options?.record ?? false;

      abortAllFetches();
      const queueAbort = new AbortController();
      activeAbortRef.current = queueAbort;

      engineRef.current?.stopSpeech();

      if (options?.checkAudioResume && engineRef.current) {
        const resumed = await engineRef.current.resumeWithTimeout(1200);
        if (isStale()) return { completed: false };
        if (!resumed) {
          setNeedsAudioTap(true);
          return { completed: false };
        }
      }

      let engine: HorrorAudioEngine;
      try {
        engine = await ensureEngine();
      } catch {
        if (options?.checkAudioResume) {
          setNeedsAudioTap(true);
        }
        return { completed: false };
      }
      if (isStale()) return { completed: false };

      if (options?.checkAudioResume) {
        const resumed = await engine.resumeWithTimeout(1200);
        if (isStale()) return { completed: false };
        if (!resumed) {
          setNeedsAudioTap(true);
          return { completed: false };
        }
      }

      engine.stopSpeech();
      setNeedsAudioTap(false);
      isPlayingQueueRef.current = true;
      setIsPlayingQueue(true);
      setIsBuffering(segments.length > 0);

      if (record) {
        // Clear previous turn's lingering speaker so skipAudio & subtitle never show stale Turn N-1 lines
        setActiveSegment(null);
        pendingTranscriptRef.current = {
          blueprint: storyBlueprint,
          segments: [...segments],
        };
      }

      const getCacheKey = (seg: NarrationSegment) =>
        getSegmentTtsCacheKey(storyBlueprint, seg);

      const fetchSegmentTts = (
        seg: NarrationSegment,
        prevSeg?: NarrationSegment,
        nextSeg?: NarrationSegment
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
        const inFlight = inFlightTtsRef.current.get(key);
        if (inFlight) {
          return inFlight;
        }
        if (queueAbort.signal.aborted) {
          return Promise.resolve({ fallback: true, provider: 'browser' });
        }

        const castMember = storyBlueprint.cast[seg.speaker];
        const previousText = prevSeg?.text?.trim().slice(0, 250) || undefined;
        const nextText = nextSeg?.text?.trim().slice(0, 250) || undefined;
        const bodyPayload = JSON.stringify({
          storyId: storyBlueprint.id,
          ...(storyBlueprint.theme ? { theme: storyBlueprint.theme } : {}),
          ...(storyBlueprint.customTheme
            ? { customTheme: storyBlueprint.customTheme }
            : {}),
          text: seg.text,
          spokenText: seg.spokenText,
          speaker: seg.speaker,
          mood: seg.mood,
          deliveryNote: seg.deliveryNote,
          voiceName: castMember?.voiceName,
          gender: castMember?.gender,
          ...(previousText ? { previousText } : {}),
          ...(nextText ? { nextText } : {}),
        });

        const executeFetch = async (): Promise<{
          audio: PrefetchedAudio;
          retryable: boolean;
        }> => {
          const reqController = new AbortController();
          const onQueueAbort = () => reqController.abort();
          queueAbort.signal.addEventListener('abort', onQueueAbort, {
            once: true,
          });
          const timeoutId = setTimeout(() => reqController.abort(), 26000);
          try {
            const res = await fetch('/api/voice/tts', {
              method: 'POST',
              headers: getApiHeaders(),
              signal: reqController.signal,
              body: bodyPayload,
            });
            if (res.status === 401) {
              clearStoredPasscode();
              onUnauthorizedRef.current?.();
              return {
                audio: { fallback: true, provider: 'browser' as const },
                retryable: false,
              };
            }
            if (!res.ok) {
              return {
                audio: { fallback: true, provider: 'browser' as const },
                retryable: res.status >= 500 || res.status === 429,
              };
            }
            const data = (await res.json()) as PrefetchedAudio;
            return {
              audio: data,
              retryable: false,
            };
          } catch {
            return {
              audio: { fallback: true, provider: 'browser' as const },
              retryable: !queueAbort.signal.aborted,
            };
          } finally {
            clearTimeout(timeoutId);
            queueAbort.signal.removeEventListener('abort', onQueueAbort);
          }
        };

        return executeFetch().then(async ({ audio, retryable }) => {
          if (!retryable || queueAbort.signal.aborted) {
            return audio;
          }
          await new Promise((r) => setTimeout(r, 350));
          if (queueAbort.signal.aborted) {
            return audio;
          }
          return (await executeFetch()).audio;
        });
      };

      const prefetchPromises = new Map<number, Promise<PrefetchedAudio>>();
      const resolvedAudio = new Map<number, PrefetchedAudio>();

      const ensurePrefetched = (index: number): Promise<PrefetchedAudio> | null => {
        if (index < 0 || index >= segments.length) return null;
        const existing = prefetchPromises.get(index);
        if (existing) return existing;

        const targetSeg = segments[index];
        const promise = fetchSegmentTts(
          targetSeg,
          segments[index - 1],
          segments[index + 1]
        ).then((res) => {
          if (!isStale()) {
            resolvedAudio.set(index, res);
            if (!res.fallback && res.audioBase64) {
              ttsCacheRef.current.set(getCacheKey(targetSeg), res);
            }
          }
          return res;
        });

        prefetchPromises.set(index, promise);
        return promise;
      };

      // Pre-warm only segment 0 first to avoid bursting ElevenLabs concurrency (429 cooldowns)
      if (segments.length > 0) {
        void ensurePrefetched(0);
      }

      for (let i = 0; i < segments.length; i++) {
        if (isStale()) break;
        const seg = segments[i];
        if (!resolvedAudio.has(i)) {
          setIsBuffering(true);
        }
        const currentAudioPromise = ensurePrefetched(i);
        const data = currentAudioPromise
          ? await currentAudioPromise
          : { fallback: true, provider: 'browser' as const };
        if (isStale()) break;

        // Strictly max 1 lookahead prefetch right after segment i resolves
        if (i + 1 < segments.length) {
          void ensurePrefetched(i + 1);
        }

        if (data.provider) {
          setVoiceProvider(data.provider);
        }

        // Dramatic silence-before-reveal when the Director sets prePauseMs (tightly capped for radio pacing)
        const prePause = Math.max(
          0,
          Math.min(MAX_PRE_PAUSE_MS, seg.prePauseMs ?? 0)
        );
        if (prePause > 0) {
          await new Promise((r) => setTimeout(r, prePause));
          if (isStale()) break;
        }

        // Play SFX cue only now that the voice is ready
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

        let revealed = false;
        const handlePlaybackStart = (durationMs: number) => {
          if (isStale() || revealed) return;
          revealed = true;
          // Cache decoded audio immediately on playback start so mid-line Skip still enables instant Replay
          if (!data.fallback && data.audioBase64) {
            ttsCacheRef.current.set(getCacheKey(seg), data);
          }
          setIsBuffering(false);
          setSkippedCurrent(false);
          setActiveSegment(seg);
          setActiveDurationMs(durationMs);
          // Trigger non-blocking scene-reactive background foley timed to the voice line
          const foleyEvents = extractTimedFoleyCues(seg.text, seg.sfx);
          for (const ev of foleyEvents) {
            engine.playBackgroundFoley?.(ev.cue, {
              delayMs: Math.round(durationMs * ev.delayRatio),
              pan: ev.pan,
            });
          }
          if (record) {
            pendingTranscriptRef.current.segments.shift();
            onRecordTranscriptRef.current?.(
              makeTranscriptItem(storyBlueprint, seg)
            );
          }
          options?.onSegmentStart?.(seg, durationMs);
        };

        const dspProfile = storyBlueprint.cast[seg.speaker]?.dspProfile;
        const playbackOpts = {
          mood: seg.mood,
          dspProfile,
          onPlaybackStart: handlePlaybackStart,
        };

        let needsBrowserVoice = true;
        if (!data.fallback && data.audioUrl) {
          try {
            const played = await engine.playAudioUrl(
              data.audioUrl,
              seg.speaker === 'tape',
              seg.speaker,
              playbackOpts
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
              seg.speaker,
              playbackOpts
            );
            needsBrowserVoice = false;
            if (!isStale()) {
              ttsCacheRef.current.set(getCacheKey(seg), data);
            }
          } catch {
            // Undecodable audio: fall through to browser voice
          }
        }

        if (needsBrowserVoice && !isStale()) {
          setVoiceProvider('browser');
          setNoThaiVoice(!engine.canSpeakThaiInBrowser());
          await engine.playBrowserTtsFallback(
            seg.text,
            seg.speaker,
            seg.mood,
            { onPlaybackStart: handlePlaybackStart }
          );
        }

        if (!revealed && !isStale()) {
          handlePlaybackStart(Math.max(1500, seg.text.length * 80));
        }

        if (isStale()) break;
        const postPause =
          i < segments.length - 1
            ? Math.max(0, Math.min(MAX_POST_PAUSE_MS, seg.pauseMs ?? 0))
            : 0;
        if (postPause > 0) {
          await new Promise((r) => setTimeout(r, postPause));
          if (isStale()) break;
        }
      }

      const completedNaturally = !isStale();
      if (completedNaturally) {
        if (activeAbortRef.current === queueAbort) {
          activeAbortRef.current = null;
        }
        isPlayingQueueRef.current = false;
        setIsPlayingQueue(false);
        setIsBuffering(false);
        options?.onComplete?.();
      }
      return { completed: completedNaturally };
    },
    [abortAllFetches, engineRef, ensureEngine, triggerHorrorImpact]
  );

  const skipAudio = useCallback(
    (segments: NarrationSegment[]): TranscriptItem[] => {
      const unheard = interruptQueue();
      setSkippedCurrent(true);
      const lastSeg = segments[segments.length - 1] ?? null;
      if (lastSeg) {
        setActiveSegment(lastSeg);
      }
      return unheard;
    },
    [interruptQueue]
  );

  const replayTurn = useCallback(
    async (
      segments: NarrationSegment[],
      storyBlueprint: StoryBlueprint,
      opts?: { checkAudioResume?: boolean; onComplete?: () => void }
    ) => {
      if (segments.length === 0) return;
      await playQueue(segments, storyBlueprint, {
        record: false,
        checkAudioResume: opts?.checkAudioResume,
        onComplete: opts?.onComplete,
      });
    },
    [playQueue]
  );

  return {
    activeSegment,
    setActiveSegment,
    activeSegmentRef,
    activeDurationMs,
    isPlayingQueue,
    isPlayingQueueRef,
    isBuffering,
    voiceProvider,
    noThaiVoice,
    skippedCurrent,
    setSkippedCurrent,
    needsAudioTap,
    setNeedsAudioTap,
    impactFlash,
    prefetchSegment,
    playQueue,
    interruptQueue,
    skipAudio,
    replayTurn,
    takePendingTranscript,
    clearPendingTranscript,
    abortAllFetches,
  };
}
