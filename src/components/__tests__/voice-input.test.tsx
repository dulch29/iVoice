// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MIC_ECHO_GUARD_MS,
  useVoiceInput,
} from '@/components/stage/useVoiceInput';
import type { HorrorAudioEngine } from '@/lib/audio/soundscape';

describe('useVoiceInput barge-in echo guard', () => {
  const startSpy = vi.fn();
  const stopSpy = vi.fn();
  const speechCancelSpy = vi.fn();

  class MockSpeechRecognition {
    lang = '';
    interimResults = false;
    maxAlternatives = 1;
    onresult: ((e: unknown) => void) | null = null;
    onerror: ((e: { error?: string }) => void) | null = null;
    onend: (() => void) | null = null;
    start = startSpy;
    stop = stopSpy;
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
});
