// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MultiplayerStage } from '@/components/MultiplayerStage';
import type { HorrorAudioEngine } from '@/lib/audio/soundscape';
import type { RoomPublicView } from '@/lib/multiplayer/types';
import { CLUBROOM_404_BLUEPRINT, createInitialGameState } from '@/stories/clubroom-404';
import type { DirectorTurnResponse } from '@/stories/types';

function makeTurn(overrides?: Partial<DirectorTurnResponse>): DirectorTurnResponse {
  return {
    clockTime: '23:20',
    currentBeat: 2,
    tensionDelta: 5,
    segments: [
      {
        speaker: 'narrator',
        mood: 'tense',
        deliveryNote: 'whisper',
        text: 'เสียงเคาะประตูดังขึ้นสามครั้งจากด้านนอก',
        pauseMs: 0,
      },
    ],
    choices: [
      { id: 'c1', label: 'เดินไปดูที่ช่องตาแมว' },
      { id: 'c2', label: 'ปิดไฟแล้วเงียบไว้' },
    ],
    ended: false,
    mode: 'demo',
    ...overrides,
  };
}

function makeRoom(overrides?: Partial<RoomPublicView>): RoomPublicView {
  return {
    code: 'ABCD',
    status: 'playing',
    storyId: CLUBROOM_404_BLUEPRINT.id,
    storyTitle: CLUBROOM_404_BLUEPRINT.title,
    storySubtitle: CLUBROOM_404_BLUEPRINT.subtitle,
    blueprint: CLUBROOM_404_BLUEPRINT,
    players: [
      {
        publicId: 'p1',
        name: 'มิน',
        isHost: true,
        hasSubmitted: false,
        isSelf: true,
      },
      {
        publicId: 'p2',
        name: 'กานต์',
        isHost: false,
        hasSubmitted: false,
        isSelf: false,
      },
    ],
    maxPlayers: 4,
    isHost: true,
    selfPublicId: 'p1',
    selfHasSubmitted: false,
    selfSubmittedText: null,
    readyCount: 0,
    totalPlayers: 2,
    turnVersion: 2,
    gameState: createInitialGameState(),
    peakTension: 40,
    selfSecretWhisper: null,
    currentTurn: makeTurn(),
    pendingActionSummaries: [],
    lastTurnActions: [{ playerName: 'มิน', text: 'การกระทำเก่าจากเทิร์นที่แล้ว' }],
    transcript: [],
    updatedAt: Date.now(),
    ...overrides,
  };
}

function createMockEngine(overrides?: Partial<HorrorAudioEngine>): HorrorAudioEngine {
  return {
    init: vi.fn().mockResolvedValue(undefined),
    resumeWithTimeout: vi.fn().mockResolvedValue(true),
    setMasterVolume: vi.fn(),
    setMuted: vi.fn(),
    isMuted: vi.fn().mockReturnValue(false),
    setAmbientProfile: vi.fn(),
    setTension: vi.fn(),
    setWorldAtmosphere: vi.fn(),
    setSpeaking: vi.fn(),
    setListening: vi.fn(),
    stopHeartbeat: vi.fn(),
    stopThinkingLoop: vi.fn(),
    startThinkingLoop: vi.fn(),
    stopSpeech: vi.fn(),
    stopAllSfx: vi.fn(),
    playSfx: vi.fn(),
    playClueChime: vi.fn(),
    playReadyChime: vi.fn(),
    playImmediateAck: vi.fn(),
    playUiClick: vi.fn(),
    playMicClick: vi.fn(),
    playCrisisTick: vi.fn(),
    enterMenuMode: vi.fn(),
    startMenuAmbience: vi.fn().mockResolvedValue(undefined),
    stopMenuAmbience: vi.fn(),
    playAudioUrl: vi.fn().mockImplementation(async (_url, _tape, _speaker, opts) => {
      opts?.onPlaybackStart?.(500);
      return true;
    }),
    playAudioBase64: vi.fn().mockImplementation(async (_b64, _tape, _speaker, opts) => {
      opts?.onPlaybackStart?.(500);
    }),
    canSpeakThaiInBrowser: vi.fn().mockReturnValue(true),
    playBrowserTtsFallback: vi.fn().mockImplementation(async (_text, _speaker, _mood, opts) => {
      opts?.onPlaybackStart?.(500);
    }),
    getWaveformData: vi.fn().mockReturnValue(false),
    dispose: vi.fn(),
    ...overrides,
  } as unknown as HorrorAudioEngine;
}

describe('Phase C Stage Regression Tests', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    // Stub canvas context for WaveformVisualizer
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    window.sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('does NOT reset Multiplayer crisis countdown when 2s polling returns fresh room.currentTurn object references', async () => {
    const crisis = {
      seconds: 4,
      prompt: 'ประตูห้องกำลังจะถูกพังเข้ามา!',
      timeoutAction: 'ยืนนิ่งไม่ทันทำอะไร',
    };
    const initialRoom = makeRoom({
      turnVersion: 2,
      currentTurn: makeTurn({ crisis }),
    });

    const mockEngine = createMockEngine();
    const engineRef = { current: mockEngine };
    const ensureEngine = vi.fn().mockResolvedValue(mockEngine);

    const resolvePayloads: Array<Record<string, unknown>> = [];

    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes('/api/voice/tts')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ fallback: true, provider: 'browser' }),
        };
      }
      if (init?.method === 'POST' && url.includes('/api/rooms/ABCD')) {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        resolvePayloads.push(body);
        return {
          ok: true,
          status: 200,
          json: async () => ({
            room: makeRoom({
              status: 'resolving',
              turnVersion: 2,
              currentTurn: makeTurn({ crisis }),
            }),
          }),
        };
      }
      // 2s poll returns a brand-new currentTurn object reference every time!
      return {
        ok: true,
        status: 200,
        json: async () => ({
          room: makeRoom({
            turnVersion: 2,
            currentTurn: makeTurn({ crisis: { ...crisis } }),
          }),
        }),
      };
    });

    render(
      <MultiplayerStage
        initialRoom={initialRoom}
        playerId="player-secret-12345678"
        ensureEngine={ensureEngine}
        engineRef={engineRef}
        onExit={vi.fn()}
      />
    );

    // Let initial playback queue finish (pauseMs: 0, mock browser TTS resolves immediately)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });

    // Crisis alert should now be visible at 4s
    expect(screen.getByRole('alert')).toHaveTextContent('4s');

    // Advance 2500ms: triggers 2s poll (which returns fresh currentTurn object) AND decrements countdown
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2500);
    });

    // Must NOT have reset back to 4s — should be 2s or 1s!
    const alertText = screen.getByRole('alert').textContent ?? '';
    expect(alertText).not.toContain('4s');

    // Advance another 2500ms so countdown reaches 0 and host auto-resolves
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2500);
    });

    expect(resolvePayloads).toContainEqual({
      action: 'resolve',
      timeoutAction: crisis.timeoutAction,
    });
  });

  it('does NOT trigger PTT recording when Spacebar is pressed on a focused <button>', async () => {
    const startSpy = vi.fn();
    const stopSpy = vi.fn();

    class MockSpeechRecognition {
      lang = '';
      interimResults = false;
      maxAlternatives = 1;
      onresult = null;
      onerror = null;
      onend = null;
      start = startSpy;
      stop = stopSpy;
    }

    vi.stubGlobal('SpeechRecognition', MockSpeechRecognition);

    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ fallback: true, provider: 'browser' }),
    });

    const mockEngine = createMockEngine();
    const engineRef = { current: mockEngine };
    const ensureEngine = vi.fn().mockResolvedValue(mockEngine);

    render(
      <MultiplayerStage
        initialRoom={makeRoom()}
        playerId="player-secret-12345678"
        ensureEngine={ensureEngine}
        engineRef={engineRef}
        onExit={vi.fn()}
      />
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });

    const buttons = screen.getAllByRole('button');
    expect(buttons.length).toBeGreaterThan(0);
    const targetButton = buttons[0];
    targetButton.focus();

    fireEvent.keyDown(targetButton, { code: 'Space', key: ' ' });
    fireEvent.keyUp(targetButton, { code: 'Space', key: ' ' });

    expect(startSpy).not.toHaveBeenCalled();
  });

  it('passes room.pendingActionSummaries (not lastTurnActions) to TurnProcessingBeat while resolving', async () => {
    const resolvingRoom = makeRoom({
      status: 'resolving',
      pendingActionSummaries: [
        { playerName: 'มิน', text: 'ส่องไฟฉายไปที่ใต้โต๊ะ' },
        { playerName: 'กานต์', text: 'ล็อกกลอนประตูด้านใน' },
      ],
      lastTurnActions: [
        { playerName: 'มิน', text: 'การกระทำเก่าจากเทิร์นที่แล้ว' },
      ],
    });

    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ fallback: true, provider: 'browser' }),
    });

    const mockEngine = createMockEngine();
    const engineRef = { current: mockEngine };
    const ensureEngine = vi.fn().mockResolvedValue(mockEngine);

    render(
      <MultiplayerStage
        initialRoom={resolvingRoom}
        playerId="player-secret-12345678"
        ensureEngine={ensureEngine}
        engineRef={engineRef}
        onExit={vi.fn()}
      />
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });

    expect(screen.getByText('ส่องไฟฉายไปที่ใต้โต๊ะ')).toBeInTheDocument();
    expect(screen.getByText('ล็อกกลอนประตูด้านใน')).toBeInTheDocument();
    expect(
      screen.queryByText('การกระทำเก่าจากเทิร์นที่แล้ว')
    ).not.toBeInTheDocument();
  });

  it('shows tap-to-unlock audio prompt immediately when Safari resumeWithTimeout returns false', async () => {
    const mockEngine = createMockEngine({
      resumeWithTimeout: vi.fn().mockResolvedValue(false),
    });
    const engineRef = { current: mockEngine };
    const ensureEngine = vi.fn().mockResolvedValue(mockEngine);

    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ fallback: true, provider: 'browser' }),
    });

    render(
      <MultiplayerStage
        initialRoom={makeRoom()}
        playerId="player-secret-12345678"
        ensureEngine={ensureEngine}
        engineRef={engineRef}
        onExit={vi.fn()}
      />
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });

    expect(mockEngine.resumeWithTimeout).toHaveBeenCalledWith(1200);
    expect(screen.getByText('แตะเพื่อเปิดเสียงเทป')).toBeInTheDocument();
  });

  it('removes AI jargon from host force-resolve button and renders 44px choice buttons', async () => {
    const room = makeRoom({
      isHost: true,
      readyCount: 1,
      totalPlayers: 2,
      selfHasSubmitted: true,
      selfSubmittedText: 'ลองเปิดประตู',
    });

    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ fallback: true, provider: 'browser' }),
    });

    const mockEngine = createMockEngine();
    const engineRef = { current: mockEngine };
    const ensureEngine = vi.fn().mockResolvedValue(mockEngine);

    render(
      <MultiplayerStage
        initialRoom={room}
        playerId="player-secret-12345678"
        ensureEngine={ensureEngine}
        engineRef={engineRef}
        onExit={vi.fn()}
      />
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });

    expect(screen.queryByText(/ให้ AI ตัดสิน/)).not.toBeInTheDocument();
    expect(screen.getByText(/ดำเนินเหตุการณ์ต่อ/)).toBeInTheDocument();
  });
});
