// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MIC_ECHO_GUARD_MS,
  useVoiceInput,
} from '@/components/stage/useVoiceInput';
import type { HorrorAudioEngine } from '@/lib/audio/soundscape';

describe('useVoiceInput', () => {
  const startSpy = vi.fn();
  const stopSpy = vi.fn();
  const speechCancelSpy = vi.fn();
  let instances: MockSpeechRecognition[] = [];

  class MockSpeechRecognition {
    lang = '';
    interimResults = false;
    maxAlternatives = 1;
    onresult: ((e: unknown) => void) | null = null;
    onerror: ((e: { error?: string }) => void) | null = null;
    onend: (() => void) | null = null;
    start = startSpy;
    stop = stopSpy;

    constructor() {
      instances.push(this);
    }
  }

  function makeEngineRef() {
    const engine = {
      setListening: vi.fn(),
      playMicClick: vi.fn(),
    } as unknown as HorrorAudioEngine;
    return { current: engine };
  }

  beforeEach(() => {
    vi.useFakeTimers();
    instances = [];
    startSpy.mockReset();
    stopSpy.mockReset();
    speechCancelSpy.mockReset();
    vi.stubGlobal('SpeechRecognition', MockSpeechRecognition);
    vi.stubGlobal('speechSynthesis', { cancel: speechCancelSpy });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('cuts playback immediately and delays rec.start() by MIC_ECHO_GUARD_MS to prevent speaker echo bleed', () => {
    const engineRef = makeEngineRef();
    const onBeforeStart = vi.fn();
    const onTranscript = vi.fn();

    const { result } = renderHook(() =>
      useVoiceInput({
        engineRef,
        disabled: false,
        spacePttEnabled: false,
        onBeforeStart,
        onTranscript,
      })
    );

    act(() => {
      result.current.startListening();
    });

    // Immediate barge-in cutoff & UI responsiveness
    expect(onBeforeStart).toHaveBeenCalledTimes(1);
    expect(speechCancelSpy).toHaveBeenCalledTimes(1);
    expect(engineRef.current.setListening).toHaveBeenCalledWith(true);
    expect(engineRef.current.playMicClick).toHaveBeenCalledWith('open');
    expect(result.current.isListening).toBe(true);

    // Mic has NOT opened yet during the echo guard window
    expect(startSpy).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(MIC_ECHO_GUARD_MS - 1);
    });
    expect(startSpy).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(startSpy).toHaveBeenCalledTimes(1);
  });

  it('starts SpeechRecognition synchronously inside user gesture when audio is NOT playing (Safari fix)', () => {
    const engineRef = makeEngineRef();

    const { result } = renderHook(() =>
      useVoiceInput({
        engineRef,
        disabled: false,
        spacePttEnabled: false,
        isAudioPlaying: () => false,
        onTranscript: vi.fn(),
      })
    );

    act(() => {
      result.current.startListening();
    });

    // Must start immediately without setTimeout so iOS/macOS Safari preserves user gesture
    expect(startSpy).toHaveBeenCalledTimes(1);
    expect(result.current.isListening).toBe(true);
  });

  it('cancels pending rec.start() cleanly if stopListening() is called during the echo guard window', () => {
    const engineRef = makeEngineRef();

    const { result } = renderHook(() =>
      useVoiceInput({
        engineRef,
        disabled: false,
        spacePttEnabled: false,
        onTranscript: vi.fn(),
      })
    );

    act(() => {
      result.current.startListening();
    });
    expect(result.current.isListening).toBe(true);
    expect(startSpy).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(50);
      result.current.stopListening();
    });
    expect(result.current.isListening).toBe(false);
    expect(stopSpy).not.toHaveBeenCalled();
    expect(engineRef.current.setListening).toHaveBeenLastCalledWith(false);

    act(() => {
      vi.advanceTimersByTime(MIC_ECHO_GUARD_MS + 100);
    });
    expect(startSpy).not.toHaveBeenCalled();
  });

  it('clears the echo guard timer on unmount without firing rec.start()', () => {
    const engineRef = makeEngineRef();

    const { result, unmount } = renderHook(() =>
      useVoiceInput({
        engineRef,
        disabled: false,
        spacePttEnabled: false,
        onTranscript: vi.fn(),
      })
    );

    act(() => {
      result.current.startListening();
    });
    unmount();

    act(() => {
      vi.advanceTimersByTime(MIC_ECHO_GUARD_MS + 100);
    });
    expect(startSpy).not.toHaveBeenCalled();
  });

  it('ignores stale onend from a previous SpeechRecognition instance and calls rec.stop() on final result', () => {
    const engineRef = makeEngineRef();
    const onTranscript = vi.fn();

    const { result } = renderHook(() =>
      useVoiceInput({
        engineRef,
        disabled: false,
        spacePttEnabled: false,
        isAudioPlaying: () => false,
        onTranscript,
      })
    );

    act(() => {
      result.current.startListening();
    });
    const firstRec = instances[0];
    expect(firstRec).toBeDefined();

    // Stop first session, then immediately start second before firstRec.onend fires
    act(() => {
      result.current.stopListening();
      result.current.startListening();
    });
    const secondRec = instances[1];
    expect(secondRec).toBeDefined();
    expect(result.current.isListening).toBe(true);

    // Delayed onend from firstRec must NOT kill the active second session
    act(() => {
      firstRec.onend?.();
    });
    expect(result.current.isListening).toBe(true);

    // Final result on secondRec commits transcript and stops recognition
    stopSpy.mockClear();
    act(() => {
      secondRec.onresult?.({
        results: [
          Object.assign([{ transcript: 'เปิดประตู' }], { isFinal: true }),
        ],
      });
    });
    expect(onTranscript).toHaveBeenCalledWith('เปิดประตู');
    expect(stopSpy).toHaveBeenCalledTimes(1);
    expect(result.current.isListening).toBe(false);
  });

  it('falls back to MediaRecorder + /api/voice/stt when SpeechRecognition fails with network error', async () => {
    vi.useRealTimers();
    const engineRef = makeEngineRef();
    const onTranscript = vi.fn();
    const trackStopSpy = vi.fn();

    const mockStream = {
      getTracks: () => [{ stop: trackStopSpy }],
    } as unknown as MediaStream;

    const recorders: MockMediaRecorder[] = [];
    class MockMediaRecorder {
      static isTypeSupported = vi.fn(() => true);
      state: 'inactive' | 'recording' = 'inactive';
      mimeType = 'audio/webm';
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      onerror: (() => void) | null = null;

      constructor() {
        recorders.push(this);
      }

      start() {
        this.state = 'recording';
      }

      stop() {
        this.state = 'inactive';
        const chunk = new Blob([new Uint8Array(256)], { type: 'audio/webm' });
        this.ondataavailable?.({ data: chunk });
        this.onstop?.();
      }
    }

    vi.stubGlobal('MediaRecorder', MockMediaRecorder);
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue(mockStream),
      },
    });

    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({ transcript: 'วิ่งหนีไปที่เรือ', provider: 'gemini' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() =>
      useVoiceInput({
        engineRef,
        disabled: false,
        spacePttEnabled: false,
        isAudioPlaying: () => false,
        onTranscript,
      })
    );

    act(() => {
      result.current.startListening();
    });

    // Simulate Brave/Arc Web Speech 'network' error -> auto-switches to MediaRecorder
    await act(async () => {
      instances[0].onerror?.({ error: 'network' });
      await Promise.resolve();
    });

    expect(recorders).toHaveLength(1);
    expect(result.current.isListening).toBe(true);

    // Stop recording -> uploads to /api/voice/stt and releases mic tracks
    await act(async () => {
      result.current.stopListening();
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(trackStopSpy).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/voice/stt',
      expect.objectContaining({ method: 'POST' })
    );
    expect(onTranscript).toHaveBeenCalledWith('วิ่งหนีไปที่เรือ');
    expect(result.current.isTranscribing).toBe(false);
    expect(result.current.micError).toBe('');
  });

  it('calls engine.resumeWithTimeout after mic capture releases when supported (iOS Safari fix)', async () => {
    vi.useRealTimers();
    const resumeWithTimeout = vi.fn().mockResolvedValue(true);
    const engine = {
      setListening: vi.fn(),
      playMicClick: vi.fn(),
      resumeWithTimeout,
    } as unknown as HorrorAudioEngine;
    const engineRef = { current: engine };

    const { result } = renderHook(() =>
      useVoiceInput({
        engineRef,
        disabled: false,
        spacePttEnabled: false,
        isAudioPlaying: () => false,
        onTranscript: vi.fn(),
      })
    );

    act(() => {
      result.current.startListening();
    });
    act(() => {
      instances[0].onend?.();
    });

    expect(resumeWithTimeout).toHaveBeenCalledWith(400);
  });
});
