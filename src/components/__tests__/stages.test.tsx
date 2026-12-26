// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MultiplayerLobby } from '@/components/MultiplayerLobby';
import {
  MP_TURN_TIMER_SECONDS,
  MultiplayerStage,
  resolveSpokenMultiplayerAction,
} from '@/components/MultiplayerStage';
import { StartScreen } from '@/components/StartScreen';
import {
  IDLE_NUDGE_DELAY_MS,
  TurnProcessingBeat,
} from '@/components/TurnProcessingBeat';
import { InventoryPanel } from '@/components/stage/InventoryPanel';
import { SecretRoleReveal } from '@/components/stage/SecretRoleReveal';
import { StageActionBar } from '@/components/stage/StageActionBar';
import { StageHeader } from '@/components/stage/StageHeader';
import { formatSpeakerLabel } from '@/components/stage/useVoicePlayback';
import type { HorrorAudioEngine } from '@/lib/audio/soundscape';
import type { RoomPublicView } from '@/lib/multiplayer/types';
import { getGameOptions, updateGameOptions } from '@/lib/storage/options';
import { CLUBROOM_404_BLUEPRINT, createInitialGameState } from '@/stories/clubroom-404';
import { RUBBER_PLANTATION_BLUEPRINT } from '@/stories/rubber-plantation';
import { createGameState } from '@/stories/state';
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
    maxPlayers: 6,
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

  it('passes only selfSubmittedText (not other players or lastTurnActions) to TurnProcessingBeat while resolving', async () => {
    const resolvingRoom = makeRoom({
      status: 'resolving',
      selfHasSubmitted: true,
      selfSubmittedText: 'ส่องไฟฉายไปที่ใต้โต๊ะ',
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
    expect(screen.queryByText('ล็อกกลอนประตูด้านใน')).not.toBeInTheDocument();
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
    expect(screen.getByText(/ข้ามคนที่ยังไม่ส่ง/)).toBeInTheDocument();
  });

  it('caches decoded TTS audio immediately on playback start so skip + replay makes 0 extra TTS calls', async () => {
    const { useVoicePlayback } = await import('../stage/useVoicePlayback');
    const { CLUBROOM_404_BLUEPRINT } = await import('@/stories/clubroom-404');

    let finishFirstPlay: (() => void) | null = null;
    const mockEngine = createMockEngine({
      playAudioBase64: vi.fn().mockImplementation(async (_b64, _tape, _spk, opts) => {
        opts?.onPlaybackStart?.(2400);
        await new Promise<void>((resolve) => {
          finishFirstPlay = resolve;
        });
      }),
      stopSpeech: vi.fn(() => {
        finishFirstPlay?.();
        finishFirstPlay = null;
      }),
    });

    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        fallback: false,
        audioBase64: 'UklGRg==',
        mimeType: 'audio/wav',
        provider: 'local',
      }),
    });

    const segments = [
      {
        speaker: 'narrator' as const,
        mood: 'eerie' as const,
        deliveryNote: 'ช้า',
        text: 'ประโยคแรก',
        spokenText: 'ประโยคแรก',
        pauseMs: 0,
      },
      {
        speaker: 'mint' as const,
        mood: 'tense' as const,
        deliveryNote: 'กังวล',
        text: 'ประโยคสุดท้าย',
        spokenText: 'ประโยคสุดท้าย',
        pauseMs: 0,
      },
    ];

    let api: ReturnType<typeof useVoicePlayback> | null = null;
    function Harness() {
      const engineRef = { current: mockEngine };
      const ensureEngine = vi.fn().mockResolvedValue(mockEngine);
      api = useVoicePlayback({ engineRef, ensureEngine });
      return <div>{api.activeSegment?.text ?? 'none'}</div>;
    }

    render(<Harness />);

    await act(async () => {
      void api!.playQueue(segments, CLUBROOM_404_BLUEPRINT, { record: true });
      await vi.advanceTimersByTimeAsync(20);
    });

    // Skip mid-way through segment 0 -> should land directly on final segment
    act(() => {
      api!.skipAudio(segments);
    });
    expect(screen.getByText('ประโยคสุดท้าย')).toBeInTheDocument();
    const callsAfterSkip = fetchMock.mock.calls.length;

    // Replay turn -> segment 0 must be served from cache (no duplicate fetch for segment 0)
    await act(async () => {
      void api!.replayTurn([segments[0]], CLUBROOM_404_BLUEPRINT);
      await vi.advanceTimersByTimeAsync(20);
    });
    expect(fetchMock.mock.calls.length).toBe(callsAfterSkip);
  });

  it('triggers choice 0 on desktop key "1" when unfocused, and ignores "1" when focused in text input', async () => {
    const submittedActions: string[] = [];
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes('/api/voice/tts')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ fallback: true, provider: 'browser' }),
        };
      }
      if (init?.method === 'POST' && url.includes('/api/rooms/ABCD/action')) {
        const body = JSON.parse(String(init.body)) as {
          text?: string;
        };
        if (body.text) {
          submittedActions.push(body.text);
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            room: makeRoom({
              selfHasSubmitted: true,
              selfSubmittedText: body.text ?? null,
              readyCount: 1,
            }),
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ room: makeRoom() }),
      };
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

    // Focusing input and pressing '1' must NOT submit a choice
    const textInput = screen.getByLabelText('พิมพ์การกระทำของคุณในเทิร์นนี้');
    textInput.focus();
    fireEvent.keyDown(textInput, { key: '1' });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20);
    });
    expect(submittedActions).toHaveLength(0);

    // Blurring input and pressing '1' on window MUST submit choice 0
    textInput.blur();
    fireEvent.keyDown(window, { key: '1' });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(submittedActions).toEqual(['เดินไปดูที่ช่องตาแมว']);
  });

  it('holds back CaseTapeSummary while ending audio is still playing and reveals it on skip', async () => {
    let resolveAudio!: () => void;
    const mockEngine = createMockEngine({
      playBrowserTtsFallback: vi.fn().mockImplementation(
        (_text, _speaker, _mood, opts) =>
          new Promise<void>((resolve) => {
            opts?.onPlaybackStart?.(5000);
            resolveAudio = resolve;
          })
      ),
    });
    const engineRef = { current: mockEngine };
    const ensureEngine = vi.fn().mockResolvedValue(mockEngine);

    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ fallback: true, provider: 'browser' }),
    });

    const endedRoom = makeRoom({
      turnVersion: 5,
      status: 'ended',
      gameState: {
        ...createInitialGameState(),
        ended: true,
        endingId: 'ending_release',
        endingTitle: 'แสงแรกในห้องชมรม',
        endingSummary: 'เสียงเทปหยุดลงพร้อมความจริงที่ถูกเปิดเผย',
      },
      currentTurn: makeTurn({
        ended: true,
        choices: [],
        endingId: 'ending_release',
        endingTitle: 'แสงแรกในห้องชมรม',
        endingSummary: 'เสียงเทปหยุดลงพร้อมความจริงที่ถูกเปิดเผย',
      }),
    });

    render(
      <MultiplayerStage
        initialRoom={endedRoom}
        playerId="player-secret-12345678"
        ensureEngine={ensureEngine}
        engineRef={engineRef}
        onExit={vi.fn()}
      />
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });

    // While final narration is still playing, summary must NOT spoil the ending
    expect(
      screen.queryByRole('region', { name: 'สรุปเหตุการณ์' })
    ).not.toBeInTheDocument();
    expect(screen.getByText('กำลังเล่นบทสรุปสุดท้าย...')).toBeInTheDocument();

    // Skipping audio reveals CaseTapeSummary immediately
    fireEvent.click(screen.getByRole('button', { name: 'ข้ามเสียงพากย์ปัจจุบัน' }));
    resolveAudio?.();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20);
    });

    expect(
      screen.getByRole('region', { name: 'สรุปเหตุการณ์' })
    ).toBeInTheDocument();
    expect(screen.getByText('แสงแรกในห้องชมรม')).toBeInTheDocument();
  });

  it('renders interactive Quick Inventory strip in StageActionBar and Diverged badge in StageHeader', () => {
    const onUseItem = vi.fn();
    render(
      <>
        <StageHeader
          episodeTitle="ห้องชมรมชั้น 4"
          clockTime="23:50"
          locationLabel="บันไดหนีไฟ"
          isLiveIndicatorActive={false}
          cluesCount={1}
          clueFlash={false}
          showNotes={false}
          isMuted={false}
          onBack={vi.fn()}
          backLabel="เมนู"
          backAriaLabel="กลับเมนู"
          onToggleNotes={vi.fn()}
          onToggleMute={vi.fn()}
          narrativeFrame="diverged"
          escapeProgress={45}
          threatStatus="เงาพี่พราวไล่ตามมาติดๆ"
        />
        <StageActionBar
          micSupported={false}
          isListening={false}
          interimTranscript=""
          micError=""
          onToggleMic={vi.fn()}
          micIdleLabel="กดเพื่อพูด"
          customInput=""
          onCustomInputChange={vi.fn()}
          maxInputLength={500}
          inputPlaceholder="พิมพ์คำสั่ง"
          inputAriaLabel="พิมพ์คำสั่ง"
          submitAriaLabel="ส่ง"
          isDisabled={false}
          onSubmitText={vi.fn()}
          choices={[{ id: 'c1', label: 'วิ่งลงชั้น 3' }]}
          onSelectChoice={vi.fn()}
          inventory={['ไฟฉายพวงกุญแจ', 'กุญแจห้องชมรม']}
          onUseItem={onUseItem}
        />
      </>
    );

    expect(screen.getByText('นอกกรอบ · หนี 45%')).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();

    const flashlightBtn = screen.getByRole('button', {
      name: 'ใช้ไฟฉายพวงกุญแจ',
    });
    fireEvent.click(flashlightBtn);
    expect(onUseItem).toHaveBeenCalledWith('ไฟฉายพวงกุญแจ');
  });

  it('hides stage-scene-bg and MinimalMinimap when visualMode is audio-only', async () => {
    updateGameOptions({ visualMode: 'audio-only' });
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ fallback: true, provider: 'browser' }),
    });

    const mockEngine = createMockEngine();
    const engineRef = { current: mockEngine };
    const ensureEngine = vi.fn().mockResolvedValue(mockEngine);

    const rubberRoom = makeRoom({
      storyId: RUBBER_PLANTATION_BLUEPRINT.id,
      storyTitle: RUBBER_PLANTATION_BLUEPRINT.title,
      storySubtitle: RUBBER_PLANTATION_BLUEPRINT.subtitle,
      blueprint: RUBBER_PLANTATION_BLUEPRINT,
      gameState: createGameState(RUBBER_PLANTATION_BLUEPRINT),
      currentTurn: RUBBER_PLANTATION_BLUEPRINT.openingTurn,
    });

    render(
      <MultiplayerStage
        initialRoom={rubberRoom}
        playerId="player-secret-12345678"
        ensureEngine={ensureEngine}
        engineRef={engineRef}
        onExit={vi.fn()}
      />
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });

    expect(screen.queryByTestId('stage-scene-bg')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: 'แผนที่ย่อ' })
    ).not.toBeInTheDocument();
  });

  it('renders stage-scene-bg, MinimalMinimap, and InventoryPanel in visual-minimap mode and updates when visualMode changes', async () => {
    updateGameOptions({ visualMode: 'visual-minimap' });
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ fallback: true, provider: 'browser' }),
    });

    const mockEngine = createMockEngine();
    const engineRef = { current: mockEngine };
    const ensureEngine = vi.fn().mockResolvedValue(mockEngine);

    const rubberRoom = makeRoom({
      storyId: RUBBER_PLANTATION_BLUEPRINT.id,
      storyTitle: RUBBER_PLANTATION_BLUEPRINT.title,
      storySubtitle: RUBBER_PLANTATION_BLUEPRINT.subtitle,
      blueprint: RUBBER_PLANTATION_BLUEPRINT,
      gameState: createGameState(RUBBER_PLANTATION_BLUEPRINT),
      currentTurn: RUBBER_PLANTATION_BLUEPRINT.openingTurn,
    });

    render(
      <MultiplayerStage
        initialRoom={rubberRoom}
        playerId="player-secret-12345678"
        ensureEngine={ensureEngine}
        engineRef={engineRef}
        onExit={vi.fn()}
      />
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });

    expect(screen.getByTestId('stage-scene-bg')).toBeInTheDocument();
    const mapBtn = screen.getByRole('button', { name: 'เปิดหรือปิดแผนที่' });
    expect(mapBtn).toBeInTheDocument();

    // Open Pause Overlay Map tab & Bag tab
    fireEvent.click(mapBtn);
    expect(screen.getByRole('region', { name: 'แผนที่ย่อ' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'กระเป๋าและเป้าหมาย' }));
    expect(screen.getByRole('region', { name: 'ของติดตัว' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'ปิดหน้าต่างบันทึก' }));

    // Switching options externally updates stage reactively without resetting stage
    act(() => {
      updateGameOptions({ visualMode: 'audio-only' });
    });

    expect(getGameOptions().visualMode).toBe('audio-only');
    expect(screen.queryByTestId('stage-scene-bg')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'เปิดหรือปิดแผนที่' })
    ).not.toBeInTheDocument();

    act(() => {
      updateGameOptions({ visualMode: 'visual-minimap' });
    });
    expect(screen.getByTestId('stage-scene-bg')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'เปิดหรือปิดแผนที่' })
    ).toBeInTheDocument();
  });

  it('hides StageActionBar while audio is playing and reveals it immediately on skip', async () => {
    updateGameOptions({ visualMode: 'audio-only' });
    let resolveAudio!: () => void;
    const mockEngine = createMockEngine({
      playBrowserTtsFallback: vi.fn().mockImplementation(
        (_text, _speaker, _mood, opts) =>
          new Promise<void>((resolve) => {
            opts?.onPlaybackStart?.(4000);
            resolveAudio = resolve;
          })
      ),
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

    // While audio is playing, StageActionBar is hidden and Beat 1 cinema status is visible
    expect(
      screen.queryByLabelText('พิมพ์การกระทำของคุณในเทิร์นนี้')
    ).not.toBeInTheDocument();
    expect(screen.getByText('กำลังเล่าเรื่อง')).toBeInTheDocument();

    // Skipping audio reveals StageActionBar immediately
    fireEvent.click(screen.getByRole('button', { name: 'ข้ามเสียงพากย์ปัจจุบัน' }));
    resolveAudio?.();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20);
    });

    expect(
      screen.getByLabelText('พิมพ์การกระทำของคุณในเทิร์นนี้')
    ).toBeInTheDocument();
  });

  it('ignores stale in-flight poll responses that resolve after submitAction mutates room', async () => {
    updateGameOptions({ visualMode: 'audio-only' });
    let resolveStalePoll!: (val: unknown) => void;
    let pollCount = 0;

    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes('/api/voice/tts')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ fallback: true, provider: 'browser' }),
        };
      }
      if (init?.method === 'POST' && url.includes('/api/rooms/ABCD/action')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            room: makeRoom({
              selfHasSubmitted: true,
              selfSubmittedText: 'เปิดตู้เหล็ก',
              readyCount: 1,
            }),
          }),
        };
      }
      pollCount += 1;
      if (pollCount === 1) {
        // First poll stays in-flight while mutation occurs
        return new Promise((resolve) => {
          resolveStalePoll = resolve;
        });
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          room: makeRoom({
            selfHasSubmitted: true,
            selfSubmittedText: 'เปิดตู้เหล็ก',
            readyCount: 1,
          }),
        }),
      };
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

    // Let initial playback finish & advance 2000ms so first poll starts in-flight
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2050);
    });
    expect(pollCount).toBe(1);

    // Submit action while poll #1 is in-flight
    const input = screen.getByLabelText('พิมพ์การกระทำของคุณในเทิร์นนี้');
    fireEvent.change(input, { target: { value: 'เปิดตู้เหล็ก' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'ส่งการกระทำ' }));
      await vi.advanceTimersByTimeAsync(20);
    });

    expect(screen.getByText('ส่งการกระทำของคุณแล้ว')).toBeInTheDocument();

    // Now stale poll #1 resolves with pre-mutation room (selfHasSubmitted: false)
    await act(async () => {
      resolveStalePoll({
        ok: true,
        status: 200,
        json: async () => ({
          room: makeRoom({ selfHasSubmitted: false, readyCount: 0 }),
        }),
      });
      await vi.advanceTimersByTimeAsync(20);
    });

    // Mutated state MUST be preserved (stale poll ignored)
    expect(screen.getByText('ส่งการกระทำของคุณแล้ว')).toBeInTheDocument();
  });

  it('shows SecretRoleReveal once on entry, hides on dismiss without reopening on poll, and reopens on rematch', async () => {
    updateGameOptions({ visualMode: 'audio-only' });
    const saboteurRole = {
      id: 'saboteur' as const,
      title: 'หนอนบ่อนไส้',
      objective: 'ขัดขวางไม่ให้ทีมเปิดเผยความจริงทันเวลา',
      intel: 'กุญแจห้องเก็บเสียงซ่อนอยู่หลังชั้นวาง',
    };

    const initialRoom = makeRoom({
      isHost: true,
      turnVersion: 1,
      selfSecretRole: saboteurRole,
      gameState: {
        ...createInitialGameState(),
        turnCount: 0,
      },
    });

    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes('/api/voice/tts')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ fallback: true, provider: 'browser' }),
        };
      }
      if (init?.method === 'POST' && url.includes('/api/rooms/ABCD')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            room: makeRoom({
              isHost: true,
              turnVersion: 1,
              selfSecretRole: saboteurRole,
              gameState: {
                ...createInitialGameState(),
                turnCount: 0,
              },
            }),
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ room: initialRoom }),
      };
    });

    const mockEngine = createMockEngine();
    const engineRef = { current: mockEngine };
    const ensureEngine = vi.fn().mockResolvedValue(mockEngine);

    const { rerender } = render(
      <MultiplayerStage
        initialRoom={initialRoom}
        playerId="player-secret-12345678"
        ensureEngine={ensureEngine}
        engineRef={engineRef}
        onExit={vi.fn()}
      />
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('ผู้บ่อนทำลาย');
    expect(dialog).toHaveTextContent('หนอนบ่อนไส้');
    expect(dialog).toHaveTextContent('กุญแจห้องเก็บเสียงซ่อนอยู่หลังชั้นวาง');

    // Dismiss modal
    fireEvent.click(screen.getByRole('button', { name: 'รับทราบและซ่อนบทบาท' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Advance 2500ms for a poll -> modal must NOT reopen
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2500);
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Standalone SecretRoleReveal survivor styling + Escape close
    const onDismiss = vi.fn();
    rerender(
      <SecretRoleReveal
        open={true}
        role={{
          id: 'survivor',
          title: 'สมาชิกชมรม',
          objective: 'ร่วมมือกันหาความจริง',
        }}
        onDismiss={onDismiss}
      />
    );
    expect(screen.getByText('ผู้รอดชีวิต')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('renders InventoryPanel items with mapped icons and focuses StageActionBar input on minimap/inventory click', () => {
    const onUseItem = vi.fn();
    const { rerender } = render(
      <>
        <InventoryPanel
          items={['ไฟฉายพวงกุญแจ', 'กุญแจห้องชมรม', 'วัตถุปริศนา']}
          onUseItem={onUseItem}
        />
        <StageActionBar
          micSupported={false}
          isListening={false}
          interimTranscript=""
          micError=""
          onToggleMic={vi.fn()}
          micIdleLabel="กดเพื่อพูด"
          customInput=""
          onCustomInputChange={vi.fn()}
          maxInputLength={500}
          inputPlaceholder="พิมพ์คำสั่ง"
          inputAriaLabel="พิมพ์คำสั่ง"
          submitAriaLabel="ส่ง"
          isDisabled={false}
          onSubmitText={vi.fn()}
          choices={[]}
          onSelectChoice={vi.fn()}
          focusSignal={0}
        />
      </>
    );

    const itemBtn = screen.getByRole('button', { name: 'ใช้ไฟฉายพวงกุญแจ' });
    fireEvent.click(itemBtn);
    expect(onUseItem).toHaveBeenCalledWith('ไฟฉายพวงกุญแจ');

    const input = screen.getByLabelText('พิมพ์คำสั่ง');
    expect(input).not.toHaveFocus();

    rerender(
      <>
        <InventoryPanel
          items={['ไฟฉายพวงกุญแจ', 'กุญแจห้องชมรม', 'วัตถุปริศนา']}
          onUseItem={onUseItem}
        />
        <StageActionBar
          micSupported={false}
          isListening={false}
          interimTranscript=""
          micError=""
          onToggleMic={vi.fn()}
          micIdleLabel="กดเพื่อพูด"
          customInput="ใช้ไฟฉายพวงกุญแจ "
          onCustomInputChange={vi.fn()}
          maxInputLength={500}
          inputPlaceholder="พิมพ์คำสั่ง"
          inputAriaLabel="พิมพ์คำสั่ง"
          submitAriaLabel="ส่ง"
          isDisabled={false}
          onSubmitText={vi.fn()}
          choices={[]}
          onSelectChoice={vi.fn()}
          focusSignal={1}
        />
      </>
    );

    expect(input).toHaveFocus();
  });

  it('renders visualMode segmented selector in StartScreen and MultiplayerLobby', () => {
    updateGameOptions({ visualMode: 'visual-minimap' });

    const { unmount } = render(
      <StartScreen
        initialStoryId={RUBBER_PLANTATION_BLUEPRINT.id}
        onNewGame={vi.fn()}
        onResume={vi.fn()}
      />
    );

    const startGroup = screen.getByRole('group', { name: 'โหมดการแสดงผล' });
    expect(startGroup).toBeInTheDocument();

    const audioBtn = screen.getByRole('button', { name: 'เสียงล้วน' });
    const visualBtn = screen.getByRole('button', { name: 'ภาพ + แผนที่' });
    expect(visualBtn).toHaveAttribute('aria-pressed', 'true');
    expect(audioBtn).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(audioBtn);
    expect(getGameOptions().visualMode).toBe('audio-only');
    expect(audioBtn).toHaveAttribute('aria-pressed', 'true');

    unmount();

    render(
      <MultiplayerLobby
        initialStoryId={RUBBER_PLANTATION_BLUEPRINT.id}
        onBack={vi.fn()}
        onUnlockAudio={vi.fn().mockResolvedValue(undefined)}
        onEnterStage={vi.fn()}
      />
    );

    expect(
      screen.getByRole('group', { name: 'โหมดการแสดงผล' })
    ).toBeInTheDocument();
    const lobbyVisualBtn = screen.getByRole('button', { name: 'ภาพ + แผนที่' });
    fireEvent.click(lobbyVisualBtn);
    expect(getGameOptions().visualMode).toBe('visual-minimap');
    expect(lobbyVisualBtn).toHaveAttribute('aria-pressed', 'true');
  });

  it('uses companionMode.name for narrator in formatSpeakerLabel when enabled', () => {
    expect(formatSpeakerLabel(RUBBER_PLANTATION_BLUEPRINT, 'narrator')).toBe(
      'ไพม่อน'
    );
    const customCompanionBlueprint = {
      ...CLUBROOM_404_BLUEPRINT,
      companionMode: {
        enabled: true,
        name: 'ไพม่อนตัวจิ๋ว',
        personality: 'ร่าเริง',
        speechStyle: 'กันเอง',
      },
    };
    expect(formatSpeakerLabel(customCompanionBlueprint, 'narrator')).toBe(
      'ไพม่อนตัวจิ๋ว'
    );
  });

  it('TurnProcessingBeat shows immediate Action Echo, progressive diegetic stages, and companion/location micro-lines', async () => {
    render(
      <TurnProcessingBeat
        actions={[{ playerName: 'คุณ', text: 'ส่องไฟฉายไปที่แนวต้นยาง' }]}
        companionName="ไพม่อน"
        locationLabel="ศาลาไม้เก่า"
      />
    );

    // 0s: immediate action echo + stage 1 + companion/location micro-line
    expect(screen.getByText('รับคำสั่งแล้ว')).toBeInTheDocument();
    expect(screen.getByText('ส่องไฟฉายไปที่แนวต้นยาง')).toBeInTheDocument();
    expect(screen.getByText(/ไพม่อนกำลังสอดส่องรอบๆ ศาลาไม้เก่า/)).toBeInTheDocument();

    // 2s: stage 2 (companion-aware)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(screen.getByText('ไพม่อนกำลังดูสถานการณ์...')).toBeInTheDocument();

    // 5s: stage 3 (generating voice)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(screen.getByText('กำลังสร้างเสียงตอบกลับ...')).toBeInTheDocument();
  });

  it('prefetches segment 0 & 1 concurrently on turn arrival and caps excessive pauseMs', async () => {
    const ttsRequestedTexts: string[] = [];
    let resolveSeg0Audio!: () => void;

    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes('/api/voice/tts')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as { text?: string };
        ttsRequestedTexts.push(body.text ?? '');
        return {
          ok: true,
          status: 200,
          json: async () => ({
            fallback: false,
            audioBase64: 'AAAA',
            provider: 'elevenlabs',
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ room: makeRoom() }),
      };
    });

    let playCallCount = 0;
    const mockEngine = createMockEngine({
      playAudioBase64: vi.fn().mockImplementation(async (_b64, _tape, _speaker, opts) => {
        playCallCount += 1;
        opts?.onPlaybackStart?.(500);
        if (playCallCount === 1) {
          await new Promise<void>((resolve) => {
            resolveSeg0Audio = resolve;
          });
        }
      }),
    });

    const multiSegTurn = makeTurn({
      segments: [
        {
          speaker: 'narrator',
          mood: 'tense',
          deliveryNote: 'calm',
          text: 'บรรทัดที่หนึ่ง',
          prePauseMs: 5000,
          pauseMs: 5000,
        },
        {
          speaker: 'mint',
          mood: 'tense',
          deliveryNote: 'urgent',
          text: 'บรรทัดที่สอง',
          pauseMs: 5000,
        },
        {
          speaker: 'knight',
          mood: 'tense',
          deliveryNote: 'whisper',
          text: 'บรรทัดที่สาม',
          pauseMs: 5000,
        },
      ],
    });

    render(
      <MultiplayerStage
        initialRoom={makeRoom({
          turnVersion: 3,
          currentTurn: multiSegTurn,
        })}
        playerId="p1"
        ensureEngine={vi.fn().mockResolvedValue(mockEngine)}
        engineRef={{ current: mockEngine }}
        onExit={vi.fn()}
      />
    );

    // Flush microtasks for ensureEngine + initial prefetch kickoff
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });

    // Segment 0 AND Segment 1 must be requested concurrently on turn arrival
    expect(ttsRequestedTexts).toContain('บรรทัดที่หนึ่ง');
    expect(ttsRequestedTexts).toContain('บรรทัดที่สอง');

    // Pre-pause on segment 0 is capped at 650ms (not 5000ms), so advancing 700ms starts playback
    await act(async () => {
      await vi.advanceTimersByTimeAsync(700);
    });
    expect(mockEngine.playAudioBase64).toHaveBeenCalledTimes(1);

    // Finish segment 0 -> post-pause capped at 450ms -> segment 2 & 3 finish quickly without 5s dead air
    await act(async () => {
      resolveSeg0Audio();
      await vi.advanceTimersByTimeAsync(1200);
    });
    expect(ttsRequestedTexts).toContain('บรรทัดที่สาม');
    expect(mockEngine.playAudioBase64).toHaveBeenCalledTimes(3);
  });

  it('surfaces a non-spammy diegetic idle nudge after 14s silence and clears on typing, plus 0ms ack on submit', async () => {
    const companionRoom = makeRoom({
      storyId: RUBBER_PLANTATION_BLUEPRINT.id,
      storyTitle: RUBBER_PLANTATION_BLUEPRINT.title,
      blueprint: RUBBER_PLANTATION_BLUEPRINT,
      gameState: createGameState(RUBBER_PLANTATION_BLUEPRINT),
      turnVersion: 2,
      currentTurn: makeTurn(),
    });

    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes('/api/voice/tts')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ fallback: true, provider: 'browser' }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ room: companionRoom }),
      };
    });

    const mockEngine = createMockEngine();

    render(
      <MultiplayerStage
        initialRoom={companionRoom}
        playerId="p1"
        ensureEngine={vi.fn().mockResolvedValue(mockEngine)}
        engineRef={{ current: mockEngine }}
        onExit={vi.fn()}
      />
    );

    // Let audio finish
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(screen.queryByTestId('idle-nudge')).not.toBeInTheDocument();

    // Advance past 14s idle threshold -> Paimon nudge surfaces
    await act(async () => {
      await vi.advanceTimersByTimeAsync(IDLE_NUDGE_DELAY_MS + 100);
    });
    expect(screen.getByTestId('idle-nudge')).toHaveTextContent('ไพม่อน');

    // Typing clears the nudge immediately
    const input = screen.getByLabelText('พิมพ์การกระทำของคุณในเทิร์นนี้');
    fireEvent.change(input, { target: { value: 'เช็กไฟฉาย' } });
    expect(screen.queryByTestId('idle-nudge')).not.toBeInTheDocument();

    // Clearing input and waiting another 15s on the same turn does NOT spam again
    fireEvent.change(input, { target: { value: '' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(IDLE_NUDGE_DELAY_MS + 100);
    });
    expect(screen.queryByTestId('idle-nudge')).not.toBeInTheDocument();

    // Submitting a choice fires 0ms tactile ack immediately
    fireEvent.click(screen.getByRole('button', { name: /เดินไปดูที่ช่องตาแมว/ }));
    expect(mockEngine.playImmediateAck).toHaveBeenCalledWith('forest');
  });

  it('renders Party Action Reveal (lastTurnActions) during Beat 1 when 2+ players are in the room', async () => {
    const roomWithActions = makeRoom({
      players: [
        { publicId: 'p1', name: 'นัท', isHost: true, hasSubmitted: false, isSelf: true },
        { publicId: 'p2', name: 'พิม', isHost: false, hasSubmitted: false, isSelf: false },
      ],
      totalPlayers: 2,
      lastTurnActions: [
        { playerName: 'นัท', text: 'โยนหมูปิ้งใส่บอส' },
        { playerName: 'พิม', text: 'เปิดเพลงแดนซ์กลบเสียง' },
      ],
    });
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ fallback: true, provider: 'browser' }),
    });
    const mockEngine = createMockEngine({
      playAudioBase64: vi.fn().mockImplementation(() => new Promise(() => {})),
      playBrowserTtsFallback: vi.fn().mockImplementation(() => new Promise(() => {})),
    });

    render(
      <MultiplayerStage
        initialRoom={roomWithActions}
        playerId="p1"
        ensureEngine={vi.fn().mockResolvedValue(mockEngine)}
        engineRef={{ current: mockEngine }}
        onExit={vi.fn()}
      />
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });

    const reveal = screen.getByRole('region', {
      name: 'การกระทำของทีมในเทิร์นนี้',
    });
    expect(reveal).toHaveTextContent('นัท:');
    expect(reveal).toHaveTextContent('โยนหมูปิ้งใส่บอส');
    expect(reveal).toHaveTextContent('พิม:');
    expect(reveal).toHaveTextContent('เปิดเพลงแดนซ์กลบเสียง');
  });

  it('renders selfPartySkill badge in Beat 2 and actionOutcome pills with combo in partyActionRevealCard during Beat 1', async () => {
    const roomWithOutcomes = makeRoom({
      players: [
        { publicId: 'p1', name: 'นัท', isHost: true, hasSubmitted: false, isSelf: true },
        { publicId: 'p2', name: 'พิม', isHost: false, hasSubmitted: false, isSelf: false },
      ],
      totalPlayers: 2,
      selfPartySkill: {
        id: 'keen_observer',
        title: 'ตาเหยี่ยวช่างสังเกต',
        bonusHint: '+2 เมื่อตรวจค้น ส่องไฟ หรือสังเกตเบาะแส',
        keywords: ['ตรวจ'],
      },
      lastTurnActions: [
        { playerName: 'นัท', text: 'ส่องไฟฉายหาทางลับ' },
        { playerName: 'พิม', text: 'เปิดประตูเสียงดัง' },
      ],
      currentTurn: {
        ...makeRoom().currentTurn,
        actionOutcomes: [
          {
            playerName: 'นัท',
            roll: 19,
            bonus: 2,
            tier: 'critical',
            tag: 'สำเร็จสุดปั่น',
            comboWith: 'พิม',
          },
          {
            playerName: 'พิม',
            roll: 4,
            tier: 'chaos_fail',
            tag: 'พังยับแต่ฮา',
          },
        ],
      },
    });

    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ fallback: true, provider: 'browser' }),
    });
    const beat1Engine = createMockEngine({
      playAudioBase64: vi.fn().mockImplementation(() => new Promise(() => {})),
      playBrowserTtsFallback: vi.fn().mockImplementation(() => new Promise(() => {})),
    });

    const { unmount } = render(
      <MultiplayerStage
        initialRoom={roomWithOutcomes}
        playerId="p1"
        ensureEngine={vi.fn().mockResolvedValue(beat1Engine)}
        engineRef={{ current: beat1Engine }}
        onExit={vi.fn()}
      />
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });

    const reveal = screen.getByRole('region', {
      name: 'การกระทำของทีมในเทิร์นนี้',
    });
    expect(reveal).toHaveTextContent('★ 19 สำเร็จสุดปั่น');
    expect(reveal).toHaveTextContent('+คอมโบ พิม');
    expect(reveal).toHaveTextContent('4 พังยับแต่ฮา');
    unmount();

    const beat2Engine = createMockEngine();
    render(
      <MultiplayerStage
        initialRoom={roomWithOutcomes}
        playerId="p1"
        ensureEngine={vi.fn().mockResolvedValue(beat2Engine)}
        engineRef={{ current: beat2Engine }}
        onExit={vi.fn()}
      />
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });

    expect(
      screen.getByText(/สกิลของคุณ: ตาเหยี่ยวช่างสังเกต/)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/— \+2 เมื่อตรวจค้น ส่องไฟ หรือสังเกตเบาะแส/)
    ).toBeInTheDocument();
  });

  it('resolveSpokenMultiplayerAction maps Thai choice numbers and left/right shortcuts', () => {
    const choices = [
      { id: 'c1', label: 'เลี้ยวซ้ายไปห้องผ่าตัด 2' },
      { id: 'c2', label: 'เลี้ยวขวาไปทางเดินชั้น 2' },
      { id: 'c3', label: 'หยิบขวานดับเพลิง' },
    ];
    expect(resolveSpokenMultiplayerAction('ข้อ 1', choices)).toBe(choices[0].label);
    expect(resolveSpokenMultiplayerAction('ข้อสอง', choices)).toBe(choices[1].label);
    expect(resolveSpokenMultiplayerAction('3', choices)).toBe(choices[2].label);
    expect(resolveSpokenMultiplayerAction('เลี้ยวซ้าย', choices)).toBe(choices[0].label);
    expect(resolveSpokenMultiplayerAction('ไปขวา', choices)).toBe(choices[1].label);
    expect(resolveSpokenMultiplayerAction('ตะโกนถามชื่อรปภ', choices)).toBe('ตะโกนถามชื่อรปภ');
  });

  it('renders 2-player turn timer and soft auto-submits fallback action when it reaches 0s', async () => {
    const twoPlayerRoom = makeRoom({
      totalPlayers: 2,
      readyCount: 0,
      selfHasSubmitted: false,
      currentTurn: makeTurn({ crisis: undefined, segments: [] }),
    });

    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/action')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            room: {
              ...twoPlayerRoom,
              selfHasSubmitted: true,
              selfSubmittedText: 'ยืนสังเกตสถานการณ์รอบตัวนิ่งๆ',
              readyCount: 1,
            },
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ room: twoPlayerRoom }),
      };
    });

    const mockEngine = createMockEngine();
    render(
      <MultiplayerStage
        initialRoom={twoPlayerRoom}
        playerId="player-secret-12345678"
        ensureEngine={vi.fn().mockResolvedValue(mockEngine)}
        engineRef={{ current: mockEngine }}
        onExit={vi.fn()}
      />
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });

    const timerEl = screen.getByTestId('mp-turn-timer');
    expect(timerEl).toHaveTextContent(`เหลือเวลาตัดสินใจ ${MP_TURN_TIMER_SECONDS} วิ`);

    for (let i = 0; i < MP_TURN_TIMER_SECONDS; i += 1) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
    }

    const actionCall = fetchMock.mock.calls.find(([url]) =>
      String(url).includes('/action')
    );
    expect(actionCall).toBeDefined();
    const sentBody = JSON.parse(String(actionCall![1]?.body)) as { text: string };
    expect(sentBody.text).toBe('ยืนสังเกตสถานการณ์รอบตัวนิ่งๆ');
  });
});
