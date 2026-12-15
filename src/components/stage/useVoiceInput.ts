'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { HorrorAudioEngine } from '@/lib/audio/soundscape';
import {
  normalizeVoiceActionText,
  pickBestSpeechAlternative,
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
  onBeforeStart?: () => void;
  onTranscript: (spoken: string) => void;
  onAutoSilentEnd?: () => void;
  onError?: (code: string) => void;
}

export function useVoiceInput({
  engineRef,
  disabled,
  spacePttEnabled,
  echoGuardMs = MIC_ECHO_GUARD_MS,
  onBeforeStart,
  onTranscript,
  onAutoSilentEnd,
  onError,
}: UseVoiceInputOptions) {
  const [isListening, setIsListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [micError, setMicError] = useState('');

  const micSupported = useSyncExternalStore(
    () => () => {},
    () => 'SpeechRecognition' in window || 'webkitSpeechRecognition' in window,
    () => false
  );

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const startGuardTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recognitionStartedRef = useRef(false);
  const autoTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isListeningRef = useRef(false);
  const speechReceivedRef = useRef(false);
  const latestInterimRef = useRef('');
  const isAutoSessionRef = useRef(false);
  const disabledRef = useRef(disabled);

  const onBeforeStartRef = useRef(onBeforeStart);
  const onTranscriptRef = useRef(onTranscript);
  const onAutoSilentEndRef = useRef(onAutoSilentEnd);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    disabledRef.current = disabled;
  }, [disabled]);

  useEffect(() => {
    onBeforeStartRef.current = onBeforeStart;
  }, [onBeforeStart]);

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);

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

  useEffect(() => {
    const engine = engineRef.current;
    return () => {
      clearStartGuardTimer();
      clearAutoTimeout();
      isListeningRef.current = false;
      if (recognitionStartedRef.current) {
        try {
          recognitionRef.current?.stop();
        } catch {
          // ignore if already stopped
        }
      }
      recognitionStartedRef.current = false;
      engine?.setListening(false);
    };
  }, [clearStartGuardTimer, clearAutoTimeout, engineRef]);

  const startListening = useCallback(
    (opts?: { autoTimeoutMs?: number; isAuto?: boolean }) => {
      if (!micSupported || disabledRef.current || isListeningRef.current) {
        return;
      }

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
      latestInterimRef.current = '';
      isAutoSessionRef.current = Boolean(opts?.isAuto);
      setInterimTranscript('');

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
      rec.interimResults = true;
      rec.maxAlternatives = 3;

      rec.onresult = (event) => {
        let finalText = '';
        let interimText = '';
        for (let i = 0; i < event.results.length; i++) {
          const result = event.results[i];
          const alternatives: string[] = [];
          for (let j = 0; j < (result?.length ?? 0); j++) {
            const alt = result?.[j]?.transcript;
            if (alt) alternatives.push(alt);
          }
          const best = pickBestSpeechAlternative(alternatives);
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
        isListeningRef.current = false;
        setIsListening(false);
        setInterimTranscript('');
        engineRef.current?.setListening(false);
        onTranscriptRef.current(spoken);
      };

      rec.onerror = (ev) => {
        clearStartGuardTimer();
        clearAutoTimeout();
        recognitionStartedRef.current = false;
        latestInterimRef.current = '';
        isListeningRef.current = false;
        setIsListening(false);
        setInterimTranscript('');
        engineRef.current?.setListening(false);

        const code = ev?.error ?? '';
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setMicError(
            'ไม่ได้รับสิทธิ์ใช้ไมค์ — กดอนุญาตไมค์ที่แถบ URL หรือพิมพ์โต้ตอบด้านล่าง'
          );
        } else if (code === 'audio-capture') {
          setMicError('ไม่พบไมโครโฟนบนอุปกรณ์นี้');
        } else if (code === 'no-speech') {
          if (!isAutoSessionRef.current) {
            setMicError('ไม่ได้ยินเสียงพูด กรุณาลองพูดใหม่อีกครั้ง');
          }
        } else if (code && code !== 'aborted') {
          setMicError('ไมค์ขัดข้องชั่วคราว สามารถพิมพ์โต้ตอบด้านล่างได้');
        }
        if (code) {
          onErrorRef.current?.(code);
        }
      };

      rec.onend = () => {
        clearStartGuardTimer();
        clearAutoTimeout();
        recognitionStartedRef.current = false;
        isListeningRef.current = false;
        setIsListening(false);
        setInterimTranscript('');
        engineRef.current?.setListening(false);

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

        if (isAutoSessionRef.current && !speechReceivedRef.current) {
          onAutoSilentEndRef.current?.();
        }
      };

      recognitionRef.current = rec;
      setMicError('');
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
          isListeningRef.current = false;
          recognitionStartedRef.current = false;
          setIsListening(false);
          engineRef.current?.setListening(false);
          setMicError('เปิดไมค์ไม่สำเร็จ กรุณาลองกดใหม่หรือพิมพ์โต้ตอบ');
          onErrorRef.current?.('start-failed');
          return;
        }

        if (opts?.autoTimeoutMs) {
          autoTimeoutRef.current = setTimeout(() => {
            try {
              rec.stop();
            } catch {
              // ignore if already stopped
            }
          }, opts.autoTimeoutMs);
        }
      };

      const guardDelayMs = Math.max(0, echoGuardMs);
      if (guardDelayMs === 0) {
        beginRecognition();
      } else {
        startGuardTimerRef.current = setTimeout(beginRecognition, guardDelayMs);
      }
    },
    [micSupported, clearStartGuardTimer, clearAutoTimeout, echoGuardMs, engineRef]
  );

  const stopListening = useCallback(() => {
    clearStartGuardTimer();
    clearAutoTimeout();
    isAutoSessionRef.current = false;
    if (isListeningRef.current) {
      isListeningRef.current = false;
      setIsListening(false);
      setInterimTranscript('');
      if (recognitionStartedRef.current && recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore if already stopped
        }
      }
      recognitionStartedRef.current = false;
      engineRef.current?.playMicClick('close');
      engineRef.current?.setListening(false);
    }
  }, [clearStartGuardTimer, clearAutoTimeout, engineRef]);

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
    interimTranscript,
    micError,
    setMicError,
    startListening,
    stopListening,
    toggleListening,
  };
}
