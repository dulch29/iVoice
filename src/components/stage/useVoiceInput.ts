'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { HorrorAudioEngine } from '@/lib/audio/soundscape';
import { getApiHeaders } from '@/lib/security/client-auth';
import {
  normalizeVoiceActionText,
  pickBestSpeechAlternative,
  type SttContextHints,
} from '@/lib/story/action-normalizer';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike
  extends ArrayLike<SpeechRecognitionAlternativeLike> {
  isFinal?: boolean;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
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

const MAX_RECORDER_DURATION_MS = 15_000;
const PREFERRED_RECORDER_MIMES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
] as const;

export function isSpeechRecognitionSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return 'SpeechRecognition' in window || 'webkitSpeechRecognition' in window;
}

export function isMediaRecorderSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    typeof MediaRecorder !== 'undefined' &&
    Boolean(navigator?.mediaDevices?.getUserMedia)
  );
}

export function isVoiceInputSupported(): boolean {
  return isSpeechRecognitionSupported() || isMediaRecorderSupported();
}

function pickRecorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  if (typeof MediaRecorder.isTypeSupported !== 'function') return '';
  for (const mime of PREFERRED_RECORDER_MIMES) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

async function blobToBase64(blob: Blob): Promise<string> {
  if (typeof blob.arrayBuffer === 'function') {
    const buffer = await blob.arrayBuffer();
    return arrayBufferToBase64(buffer);
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] ?? '' : result;
      resolve(base64);
    };
    reader.onerror = () => reject(reader.error ?? new Error('FileReader failed'));
    reader.readAsDataURL(blob);
  });
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    tag === 'BUTTON' ||
    tag === 'A'
  ) {
    return true;
  }
  if (target.isContentEditable) return true;
  return Boolean(
    target.closest(
      'input, textarea, select, button, a, [role="button"], [contenteditable="true"]'
    )
  );
}

export const MIC_ECHO_GUARD_MS = 160;

export interface UseVoiceInputOptions {
  engineRef: React.RefObject<HorrorAudioEngine | null>;
  disabled: boolean;
  spacePttEnabled: boolean;
  /** Delay (ms) after barge-in audio cutoff before opening the mic to prevent speaker echo bleed. */
  echoGuardMs?: number;
  /** Prefer server context-aware STT (MediaRecorder -> /api/voice/stt) when supported. */
  preferServerStt?: boolean;
  /** Dynamic vocabulary hints (cast, items, location, choices) to boost Thai STT accuracy. */
  contextHints?: SttContextHints;
  /** Silence duration (ms) after speech starts before MediaRecorder auto-stops. */
  vadSilenceMs?: number;
  /**
   * Optional check for whether TTS/audio is currently playing at the moment mic is triggered.
   * When provided and returning `false`, SpeechRecognition starts synchronously inside the user
   * gesture (required by iOS/macOS Safari) instead of waiting `echoGuardMs`.
   */
  isAudioPlaying?: () => boolean;
  onBeforeStart?: () => void;
  onTranscript: (spoken: string) => void;
  onVoiceClipCaptured?: (blob: Blob) => void;
  onAutoSilentEnd?: () => void;
  onError?: (code: string) => void;
}

export function useVoiceInput({
  engineRef,
  disabled,
  spacePttEnabled,
  echoGuardMs = MIC_ECHO_GUARD_MS,
  preferServerStt = false,
  contextHints,
  vadSilenceMs = 1400,
  isAudioPlaying,
  onBeforeStart,
  onTranscript,
  onVoiceClipCaptured,
  onAutoSilentEnd,
  onError,
}: UseVoiceInputOptions) {
  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [micError, setMicError] = useState('');

  const micSupported = useSyncExternalStore(
    () => () => {},
    () => isVoiceInputSupported(),
    () => false
  );

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const startGuardTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recognitionStartedRef = useRef(false);
  const autoTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isListeningRef = useRef(false);
  const isTranscribingRef = useRef(false);
  const speechReceivedRef = useRef(false);
  const hadFatalErrorRef = useRef(false);
  const latestInterimRef = useRef('');
  const isAutoSessionRef = useRef(false);
  const disabledRef = useRef(disabled);

  // Server STT fallback via MediaRecorder
  const preferServerSttRef = useRef(preferServerStt);
  const serverSttUnavailableRef = useRef(false);
  const contextHintsRef = useRef<SttContextHints | undefined>(contextHints);
  const vadSilenceMsRef = useRef(vadSilenceMs);
  const vadIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const vadAudioCtxRef = useRef<AudioContext | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recorderSessionIdRef = useRef(0);
  const sttAbortRef = useRef<AbortController | null>(null);
  const isMountedRef = useRef(true);

  const isAudioPlayingRef = useRef(isAudioPlaying);
  const onBeforeStartRef = useRef(onBeforeStart);
  const onTranscriptRef = useRef(onTranscript);
  const onVoiceClipCapturedRef = useRef(onVoiceClipCaptured);
  const onAutoSilentEndRef = useRef(onAutoSilentEnd);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    disabledRef.current = disabled;
  }, [disabled]);

  useEffect(() => {
    if (!serverSttUnavailableRef.current) {
      preferServerSttRef.current = preferServerStt;
    }
  }, [preferServerStt]);

  useEffect(() => {
    contextHintsRef.current = contextHints;
  }, [contextHints]);

  useEffect(() => {
    vadSilenceMsRef.current = vadSilenceMs;
  }, [vadSilenceMs]);

  useEffect(() => {
    isAudioPlayingRef.current = isAudioPlaying;
  }, [isAudioPlaying]);

  useEffect(() => {
    onBeforeStartRef.current = onBeforeStart;
  }, [onBeforeStart]);

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);

  useEffect(() => {
    onVoiceClipCapturedRef.current = onVoiceClipCaptured;
  }, [onVoiceClipCaptured]);

  useEffect(() => {
    onAutoSilentEndRef.current = onAutoSilentEnd;
  }, [onAutoSilentEnd]);

  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  const clearStartGuardTimer = useCallback(() => {
    if (startGuardTimerRef.current) {
      clearTimeout(startGuardTimerRef.current);
      startGuardTimerRef.current = null;
    }
  }, []);

  const clearAutoTimeout = useCallback(() => {
    if (autoTimeoutRef.current) {
      clearTimeout(autoTimeoutRef.current);
      autoTimeoutRef.current = null;
    }
  }, []);

  const cleanupVad = useCallback(() => {
    if (vadIntervalRef.current) {
      clearInterval(vadIntervalRef.current);
      vadIntervalRef.current = null;
    }
    const vadCtx = vadAudioCtxRef.current;
    vadAudioCtxRef.current = null;
    if (vadCtx) {
      void vadCtx.close().catch(() => {});
    }
  }, []);

  const releaseMediaStream = useCallback(() => {
    cleanupVad();
    const stream = mediaStreamRef.current;
    mediaStreamRef.current = null;
    if (stream) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore track stop errors
        }
      }
    }
    void engineRef.current?.resumeWithTimeout?.(400);
  }, [cleanupVad, engineRef]);

  useEffect(() => {
    isMountedRef.current = true;
    const engine = engineRef.current;
    return () => {
      isMountedRef.current = false;
      recorderSessionIdRef.current += 1;
      clearStartGuardTimer();
      clearAutoTimeout();
      isListeningRef.current = false;
      isTranscribingRef.current = false;

      sttAbortRef.current?.abort();
      sttAbortRef.current = null;

      const activeRec = recognitionRef.current;
      recognitionRef.current = null;
      if (recognitionStartedRef.current && activeRec) {
        try {
          activeRec.stop();
        } catch {
          // ignore if already stopped
        }
      }
      recognitionStartedRef.current = false;

      const activeRecorder = mediaRecorderRef.current;
      mediaRecorderRef.current = null;
      if (activeRecorder && activeRecorder.state !== 'inactive') {
        try {
          activeRecorder.stop();
        } catch {
          // ignore if already stopped
        }
      }
      releaseMediaStream();
      engine?.setListening(false);
    };
  }, [clearStartGuardTimer, clearAutoTimeout, releaseMediaStream, engineRef]);

  const transcribeRecordedBlob = useCallback(
    async (blob: Blob, sessionId: number, isAuto: boolean) => {
      if (!isMountedRef.current || recorderSessionIdRef.current !== sessionId) {
        return;
      }

      if (blob.size < 100) {
        if (!isAuto) {
          setMicError('ไม่ได้ยินเสียงพูด กรุณากดค้างหรือพูดให้ชัดขึ้น');
        } else {
          onAutoSilentEndRef.current?.();
        }
        return;
      }

      sttAbortRef.current?.abort();
      const controller = new AbortController();
      sttAbortRef.current = controller;

      isTranscribingRef.current = true;
      setIsTranscribing(true);

      try {
        const audioBase64 = await blobToBase64(blob);
        if (
          !isMountedRef.current ||
          recorderSessionIdRef.current !== sessionId ||
          controller.signal.aborted
        ) {
          return;
        }

        const mimeType = blob.type || 'audio/webm';
        const response = await fetch('/api/voice/stt', {
          method: 'POST',
          headers: getApiHeaders(),
          body: JSON.stringify({
            audioBase64,
            mimeType,
            language: 'th-TH',
            ...(contextHintsRef.current
              ? { contextHints: contextHintsRef.current }
              : {}),
          }),
          signal: controller.signal,
        });

        if (
          !isMountedRef.current ||
          recorderSessionIdRef.current !== sessionId
        ) {
          return;
        }

        if (!response.ok) {
          const payload = (await response.json().catch(() => ({}))) as {
            code?: string;
          };
          if (response.status === 503 || payload.code === 'stt_unavailable') {
            if (isSpeechRecognitionSupported()) {
              serverSttUnavailableRef.current = true;
              preferServerSttRef.current = false;
            }
            setMicError(
              'เซิร์ฟเวอร์แปลงเสียงยังไม่พร้อมใช้งาน สลับกลับใช้ไมค์เบราว์เซอร์หรือพิมพ์โต้ตอบได้'
            );
            onErrorRef.current?.('stt-unavailable');
            return;
          }
          if (response.status === 429) {
            setMicError('ส่งเสียงถี่เกินไป กรุณารอสักครู่หรือพิมพ์โต้ตอบ');
            onErrorRef.current?.('rate-limited');
            return;
          }
          setMicError('แปลงเสียงไม่สำเร็จ กรุณาลองพูดใหม่หรือพิมพ์โต้ตอบ');
          onErrorRef.current?.('stt-failed');
          return;
        }

        const data = (await response.json()) as { transcript?: string };
        const spoken = normalizeVoiceActionText(data.transcript ?? '');
        if (!spoken) {
          if (!isAuto) {
            setMicError('ไม่ได้ยินเสียงพูด กรุณาลองพูดใหม่อีกครั้ง');
          } else {
            onAutoSilentEndRef.current?.();
          }
          return;
        }

        speechReceivedRef.current = true;
        setMicError('');
        onTranscriptRef.current(spoken);
      } catch (err) {
        if (
          !isMountedRef.current ||
          recorderSessionIdRef.current !== sessionId ||
          (err instanceof Error && err.name === 'AbortError')
        ) {
          return;
        }
        setMicError('เชื่อมต่อระบบแปลงเสียงไม่สำเร็จ สามารถพิมพ์โต้ตอบด้านล่างได้');
        onErrorRef.current?.('network');
      } finally {
        if (sttAbortRef.current === controller) {
          sttAbortRef.current = null;
        }
        if (isMountedRef.current && recorderSessionIdRef.current === sessionId) {
          isTranscribingRef.current = false;
          setIsTranscribing(false);
        }
      }
    },
    []
  );

  const startMediaRecorderListening = useCallback(
    async (opts?: { autoTimeoutMs?: number; isAuto?: boolean }) => {
      if (!isMediaRecorderSupported()) {
        isListeningRef.current = false;
        setIsListening(false);
        engineRef.current?.setListening(false);
        if (typeof window !== 'undefined' && window.isSecureContext === false) {
          setMicError('ต้องเปิดผ่าน HTTPS หรือ localhost จึงจะใช้ไมโครโฟนได้');
        } else {
          setMicError('เบราว์เซอร์นี้ไม่รองรับการอัดเสียง กรุณาพิมพ์โต้ตอบด้านล่าง');
        }
        onErrorRef.current?.('not-supported');
        return;
      }

      const sessionId = ++recorderSessionIdRef.current;
      const isAuto = Boolean(opts?.isAuto);
      recordedChunksRef.current = [];
      isListeningRef.current = true;
      setIsListening(true);
      setMicError('');
      engineRef.current?.setListening(true);

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
              channelCount: 1,
            },
          });
        } catch (constraintErr) {
          const name = constraintErr instanceof Error ? constraintErr.name : '';
          if (name === 'OverconstrainedError' || name === 'TypeError') {
            stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          } else {
            throw constraintErr;
          }
        }
        if (
          !isMountedRef.current ||
          !isListeningRef.current ||
          recorderSessionIdRef.current !== sessionId
        ) {
          for (const track of stream.getTracks()) {
            track.stop();
          }
          return;
        }

        mediaStreamRef.current = stream;
        const mimeType = pickRecorderMimeType();
        const recorder = mimeType
          ? new MediaRecorder(stream, { mimeType })
          : new MediaRecorder(stream);

        mediaRecorderRef.current = recorder;

        // Optional client-side VAD auto-stop on silence after speech starts
        try {
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext })
              .webkitAudioContext;
          if (AudioCtx) {
            const vadCtx = new AudioCtx();
            if (typeof vadCtx.createMediaStreamSource === 'function') {
              vadAudioCtxRef.current = vadCtx;
              const src = vadCtx.createMediaStreamSource(stream);
              const analyser = vadCtx.createAnalyser();
              analyser.fftSize = 512;
              src.connect(analyser);
              const samples = new Uint8Array(analyser.fftSize);
              let activeMs = 0;
              let speechDetected = false;
              let silenceMs = 0;
              const tickMs = 80;
              vadIntervalRef.current = setInterval(() => {
                if (
                  recorderSessionIdRef.current !== sessionId ||
                  mediaRecorderRef.current !== recorder ||
                  recorder.state !== 'recording'
                ) {
                  cleanupVad();
                  return;
                }
                analyser.getByteTimeDomainData(samples);
                let sumSq = 0;
                for (let i = 0; i < samples.length; i++) {
                  const norm = (samples[i] - 128) / 128;
                  sumSq += norm * norm;
                }
                const rms = Math.sqrt(sumSq / samples.length);
                if (rms > 0.024) {
                  activeMs += tickMs;
                  silenceMs = 0;
                  if (activeMs >= 180) {
                    speechDetected = true;
                  }
                } else if (speechDetected) {
                  silenceMs += tickMs;
                  if (silenceMs >= vadSilenceMsRef.current) {
                    cleanupVad();
                    try {
                      recorder.stop();
                    } catch {
                      // ignore if already stopped
                    }
                  }
                }
              }, tickMs);
            } else {
              void vadCtx.close().catch(() => {});
            }
          }
        } catch {
          // ignore VAD setup failures in restricted browsers / jsdom
        }

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            recordedChunksRef.current.push(ev.data);
          }
        };

        recorder.onerror = () => {
          if (recorderSessionIdRef.current !== sessionId) return;
          clearAutoTimeout();
          mediaRecorderRef.current = null;
          releaseMediaStream();
          isListeningRef.current = false;
          setIsListening(false);
          engineRef.current?.setListening(false);
          setMicError('บันทึกเสียงไม่สำเร็จ กรุณาลองใหม่หรือพิมพ์โต้ตอบ');
          onErrorRef.current?.('audio-capture');
        };

        recorder.onstop = () => {
          if (recorderSessionIdRef.current !== sessionId) return;
          clearAutoTimeout();
          mediaRecorderRef.current = null;
          releaseMediaStream();
          isListeningRef.current = false;
          setIsListening(false);
          engineRef.current?.setListening(false);

          const chunks = recordedChunksRef.current;
          recordedChunksRef.current = [];
          const resolvedType =
            recorder.mimeType || mimeType || chunks[0]?.type || 'audio/webm';
          const blob = new Blob(chunks, { type: resolvedType });
          if (blob.size >= 100) {
            onVoiceClipCapturedRef.current?.(blob);
          }
          void transcribeRecordedBlob(blob, sessionId, isAuto);
        };

        recorder.start();

        const maxMs = opts?.autoTimeoutMs ?? MAX_RECORDER_DURATION_MS;
        autoTimeoutRef.current = setTimeout(() => {
          if (
            mediaRecorderRef.current === recorder &&
            recorder.state !== 'inactive'
          ) {
            try {
              recorder.stop();
            } catch {
              // ignore if already stopped
            }
          }
        }, maxMs);
      } catch (err) {
        if (
          !isMountedRef.current ||
          recorderSessionIdRef.current !== sessionId
        ) {
          return;
        }
        clearAutoTimeout();
        mediaRecorderRef.current = null;
        releaseMediaStream();
        isListeningRef.current = false;
        setIsListening(false);
        engineRef.current?.setListening(false);

        const errName = err instanceof Error ? err.name : '';
        if (typeof window !== 'undefined' && window.isSecureContext === false) {
          setMicError('ต้องเปิดผ่าน HTTPS หรือ localhost จึงจะใช้ไมโครโฟนได้');
          onErrorRef.current?.('not-allowed');
        } else if (
          errName === 'NotAllowedError' ||
          errName === 'PermissionDeniedError'
        ) {
          setMicError(
            'ไม่ได้รับสิทธิ์ใช้ไมค์ — กดอนุญาตไมค์ที่แถบ URL หรือพิมพ์โต้ตอบด้านล่าง'
          );
          onErrorRef.current?.('not-allowed');
        } else if (
          errName === 'NotFoundError' ||
          errName === 'DevicesNotFoundError'
        ) {
          setMicError('ไม่พบไมโครโฟนบนอุปกรณ์นี้');
          onErrorRef.current?.('audio-capture');
        } else {
          setMicError('เปิดไมค์ไม่สำเร็จ กรุณาลองกดใหม่หรือพิมพ์โต้ตอบ');
          onErrorRef.current?.('start-failed');
        }
      }
    },
    [
      clearAutoTimeout,
      cleanupVad,
      engineRef,
      releaseMediaStream,
      transcribeRecordedBlob,
    ]
  );

  const startListening = useCallback(
    (opts?: { autoTimeoutMs?: number; isAuto?: boolean }) => {
      if (
        !micSupported ||
        disabledRef.current ||
        isListeningRef.current ||
        isTranscribingRef.current
      ) {
        return;
      }

      if (typeof window !== 'undefined' && window.isSecureContext === false) {
        setMicError('ต้องเปิดผ่าน HTTPS หรือ localhost จึงจะใช้ไมโครโฟนได้');
        onErrorRef.current?.('not-allowed');
        return;
      }

      const wasPlayingAudio = isAudioPlayingRef.current
        ? isAudioPlayingRef.current()
        : true;

      onBeforeStartRef.current?.();
      try {
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          window.speechSynthesis.cancel();
        }
      } catch {
        // ignore browser speechSynthesis cancel errors
      }
      clearStartGuardTimer();
      clearAutoTimeout();
      recognitionStartedRef.current = false;
      speechReceivedRef.current = false;
      hadFatalErrorRef.current = false;
      latestInterimRef.current = '';
      isAutoSessionRef.current = Boolean(opts?.isAuto);
      setInterimTranscript('');
      setMicError('');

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

      // Use MediaRecorder -> /api/voice/stt when Web Speech API is absent or previously failed
      if (!SpeechRec || (preferServerSttRef.current && isMediaRecorderSupported())) {
        engineRef.current?.playMicClick('open');
        void startMediaRecorderListening(opts);
        return;
      }

      const rec = new SpeechRec();
      rec.lang = 'th-TH';
      rec.interimResults = true;
      rec.maxAlternatives = 5;

      rec.onresult = (event) => {
        if (recognitionRef.current !== rec) return;

        let finalText = '';
        let interimText = '';
        for (let i = 0; i < event.results.length; i++) {
          const result = event.results[i];
          const alternatives: string[] = [];
          for (let j = 0; j < (result?.length ?? 0); j++) {
            const alt = result?.[j]?.transcript;
            if (alt) alternatives.push(alt);
          }
          const best = pickBestSpeechAlternative(
            alternatives,
            contextHintsRef.current
          );
          if (result?.isFinal !== false) {
            finalText += (finalText && best ? ' ' : '') + best;
          } else {
            interimText += (interimText && best ? ' ' : '') + best;
          }
        }

        const liveText = normalizeVoiceActionText(
          `${finalText} ${interimText}`
        );
        latestInterimRef.current = liveText;
        setInterimTranscript(liveText);

        const spoken = normalizeVoiceActionText(finalText);
        if (!spoken || speechReceivedRef.current) return;

        clearAutoTimeout();
        speechReceivedRef.current = true;
        latestInterimRef.current = '';
        recognitionRef.current = null;
        recognitionStartedRef.current = false;
        isListeningRef.current = false;
        setIsListening(false);
        setInterimTranscript('');
        engineRef.current?.setListening(false);
        try {
          rec.stop();
        } catch {
          // ignore if already stopped
        }
        onTranscriptRef.current(spoken);
      };

      rec.onerror = (ev) => {
        if (recognitionRef.current !== rec) return;

        clearStartGuardTimer();
        clearAutoTimeout();
        recognitionRef.current = null;
        recognitionStartedRef.current = false;
        latestInterimRef.current = '';
        isListeningRef.current = false;
        setIsListening(false);
        setInterimTranscript('');
        engineRef.current?.setListening(false);

        const code = ev?.error ?? '';
        const shouldFallbackToServerStt =
          isMediaRecorderSupported() &&
          (code === 'network' ||
            code === 'service-not-allowed' ||
            code === 'language-not-supported');

        if (shouldFallbackToServerStt) {
          preferServerSttRef.current = true;
          if (!isAutoSessionRef.current) {
            void startMediaRecorderListening(opts);
            return;
          }
          hadFatalErrorRef.current = true;
          setMicError(
            'สลับไปใช้ระบบบันทึกเสียงอัตโนมัติ — กดปุ่มไมค์เพื่อพูดอีกครั้ง'
          );
          onErrorRef.current?.(code);
          return;
        }

        if (code && code !== 'no-speech' && code !== 'aborted') {
          hadFatalErrorRef.current = true;
        }

        if (code === 'not-allowed' || code === 'service-not-allowed') {
          if (typeof window !== 'undefined' && window.isSecureContext === false) {
            setMicError('ต้องเปิดผ่าน HTTPS หรือ localhost จึงจะใช้ไมโครโฟนได้');
          } else {
            setMicError(
              'ไม่ได้รับสิทธิ์ใช้ไมค์ — กดอนุญาตไมค์ที่แถบ URL หรือพิมพ์โต้ตอบด้านล่าง'
            );
          }
        } else if (code === 'audio-capture') {
          setMicError('ไม่พบไมโครโฟนบนอุปกรณ์นี้');
        } else if (code === 'no-speech') {
          if (!isAutoSessionRef.current) {
            setMicError('ไม่ได้ยินเสียงพูด กรุณาลองพูดใหม่อีกครั้ง');
          }
        } else if (code === 'network') {
          setMicError(
            'บริการรับเสียงของเบราว์เซอร์เชื่อมต่อไม่ได้ กรุณาเปิดใน Chrome หรือพิมพ์โต้ตอบด้านล่าง'
          );
        } else if (code && code !== 'aborted') {
          setMicError('ไมค์ขัดข้องชั่วคราว สามารถพิมพ์โต้ตอบด้านล่างได้');
        }
        if (code) {
          onErrorRef.current?.(code);
        }
      };

      rec.onend = () => {
        if (recognitionRef.current !== rec) return;

        clearStartGuardTimer();
        clearAutoTimeout();
        recognitionRef.current = null;
        recognitionStartedRef.current = false;
        isListeningRef.current = false;
        setIsListening(false);
        setInterimTranscript('');
        engineRef.current?.setListening(false);
        void engineRef.current?.resumeWithTimeout?.(400);

        // Commit captured interim speech if recognition ended (e.g. short Thai verb or PTT release) before isFinal fired
        const pendingInterim = normalizeVoiceActionText(
          latestInterimRef.current
        );
        latestInterimRef.current = '';
        if (!speechReceivedRef.current && pendingInterim) {
          speechReceivedRef.current = true;
          onTranscriptRef.current(pendingInterim);
          return;
        }

        if (
          isAutoSessionRef.current &&
          !speechReceivedRef.current &&
          !hadFatalErrorRef.current
        ) {
          onAutoSilentEndRef.current?.();
        }
      };

      recognitionRef.current = rec;
      isListeningRef.current = true;
      setIsListening(true);
      engineRef.current?.setListening(true);
      engineRef.current?.playMicClick('open');

      const beginRecognition = () => {
        startGuardTimerRef.current = null;
        if (!isListeningRef.current || recognitionRef.current !== rec) {
          return;
        }
        try {
          rec.start();
          recognitionStartedRef.current = true;
        } catch {
          recognitionRef.current = null;
          isListeningRef.current = false;
          recognitionStartedRef.current = false;
          setIsListening(false);
          engineRef.current?.setListening(false);
          if (isMediaRecorderSupported() && !isAutoSessionRef.current) {
            preferServerSttRef.current = true;
            void startMediaRecorderListening(opts);
            return;
          }
          setMicError('เปิดไมค์ไม่สำเร็จ กรุณาลองกดใหม่หรือพิมพ์โต้ตอบ');
          onErrorRef.current?.('start-failed');
          return;
        }

        if (opts?.autoTimeoutMs) {
          autoTimeoutRef.current = setTimeout(() => {
            if (recognitionRef.current !== rec) return;
            try {
              rec.stop();
            } catch {
              // ignore if already stopped
            }
          }, opts.autoTimeoutMs);
        }
      };

      const guardDelayMs = wasPlayingAudio ? Math.max(0, echoGuardMs) : 0;
      if (guardDelayMs === 0) {
        beginRecognition();
      } else {
        startGuardTimerRef.current = setTimeout(beginRecognition, guardDelayMs);
      }
    },
    [
      micSupported,
      clearStartGuardTimer,
      clearAutoTimeout,
      echoGuardMs,
      engineRef,
      startMediaRecorderListening,
    ]
  );

  const stopListening = useCallback(() => {
    clearStartGuardTimer();
    clearAutoTimeout();
    isAutoSessionRef.current = false;
    if (isListeningRef.current) {
      isListeningRef.current = false;
      setIsListening(false);
      setInterimTranscript('');

      const activeRecorder = mediaRecorderRef.current;
      if (activeRecorder && activeRecorder.state !== 'inactive') {
        try {
          activeRecorder.stop();
        } catch {
          // ignore if already stopped
        }
        engineRef.current?.playMicClick('close');
        engineRef.current?.setListening(false);
        return;
      }

      if (mediaStreamRef.current) {
        // User cancelled while getUserMedia was still resolving or recorder inactive
        recorderSessionIdRef.current += 1;
        releaseMediaStream();
      }

      const activeRec = recognitionRef.current;
      if (recognitionStartedRef.current && activeRec) {
        try {
          activeRec.stop();
        } catch {
          // ignore if already stopped
        }
      } else {
        recognitionRef.current = null;
      }
      recognitionStartedRef.current = false;
      engineRef.current?.playMicClick('close');
      engineRef.current?.setListening(false);
    }
  }, [clearStartGuardTimer, clearAutoTimeout, releaseMediaStream, engineRef]);

  const toggleListening = useCallback(() => {
    if (isListeningRef.current) {
      stopListening();
    } else {
      startListening();
    }
  }, [startListening, stopListening]);

  // Scoped Spacebar Push-to-Talk (ignores interactive controls to prevent WCAG keyboard traps)
  useEffect(() => {
    if (!spacePttEnabled || !micSupported || disabled) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return;
      if (isInteractiveTarget(e.target)) return;
      e.preventDefault();
      startListening();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      if (isInteractiveTarget(e.target)) return;
      if (!isListeningRef.current) return;
      e.preventDefault();
      stopListening();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [spacePttEnabled, micSupported, disabled, startListening, stopListening]);

  return {
    micSupported,
    isListening,
    isTranscribing,
    interimTranscript,
    micError,
    startListening,
    stopListening,
    toggleListening,
  };
}
