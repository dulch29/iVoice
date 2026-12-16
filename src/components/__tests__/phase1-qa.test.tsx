// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameStage } from '@/components/GameStage';
import { MultiplayerStage } from '@/components/MultiplayerStage';
import { InventoryPanel, resolveInventoryIcon } from '@/components/stage/InventoryPanel';
import { MinimalMinimap } from '@/components/stage/MinimalMinimap';
import { SecretRoleReveal } from '@/components/stage/SecretRoleReveal';
import { StageHeader } from '@/components/stage/StageHeader';
import { VisualModeToggle } from '@/components/stage/VisualModeToggle';
import type { HorrorAudioEngine } from '@/lib/audio/soundscape';
import type { RoomPublicView } from '@/lib/multiplayer/types';
import { getGameOptions, updateGameOptions } from '@/lib/storage/options';
import { CLUBROOM_404_BLUEPRINT, createInitialGameState } from '@/stories/clubroom-404';
import { RUBBER_PLANTATION_BLUEPRINT } from '@/stories/rubber-plantation';
import type { DirectorTurnResponse, SceneMapState } from '@/stories/types';

// Shared controllable audio engine instance for GameStage tests
const engineControl = {
  playBrowserTtsImpl: null as
    | ((
        text: string,
        speaker: unknown,
        mood: unknown,
        opts?: { onPlaybackStart?: (durationMs: number) => void }
      ) => Promise<void>)
    | null,
  stopSpeechImpl: null as (() => void) | null,
};

function buildMockEngine(overrides?: Partial<HorrorAudioEngine>): HorrorAudioEngine {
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
    stopSpeech: vi.fn(() => {
      engineControl.stopSpeechImpl?.();
    }),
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
      opts?.onPlaybackStart?.(400);
      return true;
    }),
    playAudioBase64: vi.fn().mockImplementation(async (_b64, _tape, _speaker, opts) => {
      opts?.onPlaybackStart?.(400);
    }),
    canSpeakThaiInBrowser: vi.fn().mockReturnValue(true),
    playBrowserTtsFallback: vi.fn().mockImplementation(async (text, speaker, mood, opts) => {
      if (engineControl.playBrowserTtsImpl) {
        return engineControl.playBrowserTtsImpl(text, speaker, mood, opts);
      }
      opts?.onPlaybackStart?.(400);
    }),
    getWaveformData: vi.fn().mockReturnValue(false),
    dispose: vi.fn(),
    ...overrides,
  } as unknown as HorrorAudioEngine;
}

vi.mock('@/lib/audio/soundscape', () => ({
  HorrorAudioEngine: vi.fn(function MockHorrorAudioEngine() {
    return buildMockEngine();
  }),
}));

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
    code: 'Q1P1',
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
    lastTurnActions: [],
    transcript: [],
    updatedAt: Date.now(),
    ...overrides,
  };
}

function makeSceneMap(overrides?: Partial<SceneMapState>): SceneMapState {
  return {
    currentNodeId: 'shack',
    nodes: [
      {
        id: 'shack',
        label: 'กระท่อมรีดยาง',
        kind: 'room',
        status: 'visited',
        gridX: 0,
        gridY: 0,
      },
      {
        id: 'stream',
        label: 'ลำธารท้ายสวน',
        kind: 'outdoor',
        status: 'discovered',
        gridX: 1,
        gridY: 0,
      },
      {
        id: 'cave',
        label: 'ปากถ้ำร้าง',
        kind: 'danger',
        status: 'hinted',
        gridX: 1,
        gridY: -1,
      },
    ],
    edges: [
      { from: 'shack', to: 'stream' },
      { from: 'stream', to: 'cave', blocked: true },
    ],
    items: [
      {
        id: 'item_torch',
        name: 'ไฟฉายกันน้ำ',
        nodeId: 'shack',
        status: 'spotted',
      },
    ],
    threatNodeId: 'cave',
    scoutNodeId: 'stream',
    scoutNote: 'ทางลำธารมีรอยเท้าเปียกอยู่ใกล้โขดหิน!',
    ...overrides,
  };
}

describe('Phase 1 QA Regression & Component Suite', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    window.localStorage.clear();
    window.sessionStorage.clear();
    engineControl.playBrowserTtsImpl = null;
    engineControl.stopSpeechImpl = null;
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  describe('1. Stale Poll Regression (MultiplayerStage)', () => {
    it('ignores in-flight GET /api/rooms/<code> resolving after POST /action with stale selfHasSubmitted: false', async () => {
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
        if (init?.method === 'POST' && url.includes('/api/rooms/Q1P1/action')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              room: makeRoom({
                selfHasSubmitted: true,
                selfSubmittedText: 'ไขกุญแจเปิดประตูห้อง',
                readyCount: 1,
              }),
            }),
          };
        }
        pollCount += 1;
        if (pollCount === 1) {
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
              selfSubmittedText: 'ไขกุญแจเปิดประตูห้อง',
              readyCount: 1,
            }),
          }),
        };
      });

      const mockEngine = buildMockEngine();
      render(
        <MultiplayerStage
          initialRoom={makeRoom()}
          playerId="player-secret-12345678"
          ensureEngine={vi.fn().mockResolvedValue(mockEngine)}
          engineRef={{ current: mockEngine }}
          onExit={vi.fn()}
        />
      );

      // Finish opening audio and trigger poll #1 (stays in-flight)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2050);
      });
      expect(pollCount).toBe(1);

      // Submit action while poll #1 is still pending
      const input = screen.getByLabelText('พิมพ์การกระทำของคุณในเทิร์นนี้');
      fireEvent.change(input, { target: { value: 'ไขกุญแจเปิดประตูห้อง' } });
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'ส่งการกระทำ' }));
        await vi.advanceTimersByTimeAsync(20);
      });

      expect(screen.getByText('ส่งการกระทำของคุณแล้ว')).toBeInTheDocument();

      // Now stale poll #1 resolves with pre-submission room (selfHasSubmitted: false)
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

      expect(screen.getByText('ส่งการกระทำของคุณแล้ว')).toBeInTheDocument();
      expect(
        screen.queryByLabelText('พิมพ์การกระทำของคุณในเทิร์นนี้')
      ).not.toBeInTheDocument();
    });
  });

  describe('2. ActionBar Timing (GameStage & MultiplayerStage)', () => {
    it('hides StageActionBar in GameStage while audio is playing or turn is loading, and reveals on ข้ามเสียง or completion', async () => {
      updateGameOptions({ visualMode: 'visual-minimap' });
      let resolveSegment!: () => void;

      engineControl.playBrowserTtsImpl = (_text, _spk, _mood, opts) =>
        new Promise<void>((resolve) => {
          opts?.onPlaybackStart?.(5000);
          resolveSegment = resolve;
        });
      engineControl.stopSpeechImpl = () => {
        resolveSegment?.();
      };

      let resolveTurnFetch!: (val: unknown) => void;
      fetchMock.mockImplementation(async (url: string) => {
        if (url.includes('/api/voice/tts')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ fallback: true, provider: 'browser' }),
          };
        }
        if (url.includes('/api/story/turn')) {
          return new Promise((resolve) => {
            resolveTurnFetch = resolve;
          });
        }
        return { ok: true, status: 200, json: async () => ({}) };
      });

      render(<GameStage />);

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'เริ่มฟังเทป' }));
        await vi.advanceTimersByTimeAsync(50);
      });

      // Audio is playing -> StageActionBar must be hidden, Cinema Beat 1 status visible
      expect(
        screen.queryByLabelText('พิมพ์สิ่งที่คุณจะพูดหรือทำ')
      ).not.toBeInTheDocument();
      expect(screen.getByText('กำลังเล่าเรื่อง')).toBeInTheDocument();

      // Clicking "ข้ามเสียง" reveals StageActionBar immediately
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'ข้ามเสียงพากย์ปัจจุบัน' }));
        await vi.advanceTimersByTimeAsync(20);
      });

      const actionInput = screen.getByLabelText('พิมพ์สิ่งที่คุณจะพูดหรือทำ');
      expect(actionInput).toBeInTheDocument();

      // Submit a turn -> isLoadingTurn hides StageActionBar until turn resolves & audio finishes
      fireEvent.change(actionInput, { target: { value: 'ลองส่องไฟฉาย' } });
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'ส่งคำสั่ง' }));
        await vi.advanceTimersByTimeAsync(20);
      });

      expect(
        screen.queryByLabelText('พิมพ์สิ่งที่คุณจะพูดหรือทำ')
      ).not.toBeInTheDocument();
      expect(
        screen.getByText('กำลังประมวลผลเหตุการณ์...')
      ).toBeInTheDocument();

      // Resolve turn fetch with auto-completing playback -> StageActionBar returns on playback finish
      engineControl.playBrowserTtsImpl = async (_t, _s, _m, opts) => {
        opts?.onPlaybackStart?.(200);
      };
      await act(async () => {
        resolveTurnFetch({
          ok: true,
          status: 200,
          json: async () =>
            makeTurn({
              choices: [{ id: 'next', label: 'เดินขึ้นริมตลิ่ง' }],
            }),
        });
        await vi.advanceTimersByTimeAsync(50);
      });

      expect(
        screen.getByLabelText('พิมพ์สิ่งที่คุณจะพูดหรือทำ')
      ).toBeInTheDocument();
    });

    it('hides StageActionBar in MultiplayerStage while audio plays and reveals immediately when ข้ามเสียง is clicked', async () => {
      updateGameOptions({ visualMode: 'audio-only' });
      let resolveAudio!: () => void;
      const mockEngine = buildMockEngine({
        playBrowserTtsFallback: vi.fn().mockImplementation(
          (_t, _s, _m, opts) =>
            new Promise<void>((resolve) => {
              opts?.onPlaybackStart?.(4000);
              resolveAudio = resolve;
            })
        ),
      });

      fetchMock.mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ fallback: true, provider: 'browser' }),
      });

      render(
        <MultiplayerStage
          initialRoom={makeRoom()}
          playerId="player-secret-12345678"
          ensureEngine={vi.fn().mockResolvedValue(mockEngine)}
          engineRef={{ current: mockEngine }}
          onExit={vi.fn()}
        />
      );

      await act(async () => {
        await vi.advanceTimersByTimeAsync(50);
      });

      expect(
        screen.queryByLabelText('พิมพ์การกระทำของคุณในเทิร์นนี้')
      ).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'ข้ามเสียงพากย์ปัจจุบัน' }));
      resolveAudio?.();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(20);
      });

      expect(
        screen.getByLabelText('พิมพ์การกระทำของคุณในเทิร์นนี้')
      ).toBeInTheDocument();
    });
  });

  describe('3. StageHeader Overhaul', () => {
    it('places Back button on left before clock/title, keeps right side to Notes + single Audio popover (slider + mute), and removes legacy buttons', () => {
      const onBack = vi.fn();
      const onVolumeChange = vi.fn();
      const onToggleMute = vi.fn();

      const { rerender } = render(
        <StageHeader
          episodeTitle="บ้านร้างในป่ายาง"
          clockTime="00:05"
          locationLabel="ริมตลิ่งป่ายาง"
          isLiveIndicatorActive={false}
          cluesCount={2}
          clueFlash={false}
          showNotes={false}
          isMuted={false}
          onBack={onBack}
          backLabel="เมนู"
          backAriaLabel="กลับไปหน้าเมนู"
          onToggleNotes={vi.fn()}
          onToggleMute={onToggleMute}
          masterVolume={0.85}
          onVolumeChange={onVolumeChange}
        />
      );

      const header = screen.getByRole('banner');
      const buttons = Array.from(header.querySelectorAll('button'));
      expect(buttons).toHaveLength(3);

      const backBtn = buttons[0];
      const clockEl = screen.getByText('00:05');
      expect(backBtn).toHaveAttribute('aria-label', 'กลับไปหน้าเมนู');
      expect(backBtn).toHaveTextContent('เมนู');
      expect(
        Boolean(
          backBtn.compareDocumentPosition(clockEl) & Node.DOCUMENT_POSITION_FOLLOWING
        )
      ).toBe(true);

      // Right side has Notes and Audio buttons only
      expect(buttons[1]).toHaveAttribute('aria-label', 'เปิดหรือปิดบันทึกและเบาะแส');
      expect(buttons[2]).toHaveAttribute('aria-label', 'ปรับระดับเสียง');

      // Removed buttons must not exist
      expect(screen.queryByText(/ภาพ\+แมพ/)).not.toBeInTheDocument();
      expect(screen.queryByText(/เสียงล้วน/)).not.toBeInTheDocument();
      expect(screen.queryByText(/โหมดขับรถ/)).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /ตัวเลือก|ตั้งค่า/ })
      ).not.toBeInTheDocument();

      // Open Audio popover -> contains volume slider and Mute button
      fireEvent.click(buttons[2]);
      const dialog = screen.getByRole('dialog', { name: 'ปรับระดับเสียงหลัก' });
      expect(dialog).toBeInTheDocument();

      const slider = screen.getByRole('slider', { name: 'ระดับเสียงหลัก' });
      fireEvent.change(slider, { target: { value: '40' } });
      expect(onVolumeChange).toHaveBeenCalledWith(0.4);

      const muteBtn = screen.getByRole('button', { name: 'ปิดเสียง' });
      fireEvent.click(muteBtn);
      expect(onToggleMute).toHaveBeenCalledTimes(1);

      // Verify Co-op "ออก" label variant also renders on left
      rerender(
        <StageHeader
          episodeTitle="บ้านร้างในป่ายาง"
          clockTime="00:05"
          locationLabel="ริมตลิ่งป่ายาง"
          isLiveIndicatorActive={false}
          cluesCount={0}
          clueFlash={false}
          showNotes={false}
          isMuted={true}
          onBack={onBack}
          backLabel="ออก"
          backAriaLabel="ออกจากห้อง"
          onToggleNotes={vi.fn()}
          onToggleMute={onToggleMute}
          masterVolume={0.4}
          onVolumeChange={onVolumeChange}
        />
      );
      expect(screen.getByRole('button', { name: 'ออกจากห้อง' })).toHaveTextContent(
        'ออก'
      );
    });
  });

  describe('4. VisualModeToggle Persistence', () => {
    it('persists toggling between เสียงล้วน and ภาพ + แผนที่ to localStorage (ivoice:options:v1)', () => {
      render(<VisualModeToggle label="โหมดการแสดงผล" />);

      const audioOnlyBtn = screen.getByRole('button', { name: 'เสียงล้วน' });
      const visualBtn = screen.getByRole('button', { name: 'ภาพ + แผนที่' });

      expect(visualBtn).toHaveAttribute('aria-pressed', 'true');
      expect(audioOnlyBtn).toHaveAttribute('aria-pressed', 'false');

      fireEvent.click(audioOnlyBtn);
      expect(getGameOptions().visualMode).toBe('audio-only');
      expect(
        JSON.parse(window.localStorage.getItem('ivoice:options:v1') ?? '{}').visualMode
      ).toBe('audio-only');
      expect(audioOnlyBtn).toHaveAttribute('aria-pressed', 'true');

      fireEvent.click(visualBtn);
      expect(getGameOptions().visualMode).toBe('visual-minimap');
      expect(
        JSON.parse(window.localStorage.getItem('ivoice:options:v1') ?? '{}').visualMode
      ).toBe('visual-minimap');
      expect(visualBtn).toHaveAttribute('aria-pressed', 'true');
    });
  });

  describe('5. MinimalMinimap Collapse, Legend & StageActionBar Focus', () => {
    it('auto-collapses when viewport matches (max-width: 639px) and renders Legend markers when expanded', () => {
      const origMatchMedia = window.matchMedia;
      window.matchMedia = vi.fn().mockImplementation((query: string) => ({
        matches: query === '(max-width: 639px)',
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }));

      try {
        render(<MinimalMinimap sceneMap={makeSceneMap()} />);
        const toggleBtn = screen.getByRole('button', {
          name: 'เปิดหรือปิดแผนที่ย่อ',
        });
        expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
        expect(
          screen.queryByLabelText('คำอธิบายสัญลักษณ์แผนที่')
        ).not.toBeInTheDocument();

        fireEvent.click(toggleBtn);
        expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
        expect(
          screen.getByLabelText('คำอธิบายสัญลักษณ์แผนที่')
        ).toBeInTheDocument();
        expect(screen.getByText('ตำแหน่งคุณ')).toBeInTheDocument();
        expect(screen.getByText('ไพม่อน')).toBeInTheDocument();
        expect(screen.getByText('อันตราย')).toBeInTheDocument();
        expect(screen.getByText('ของที่พบ')).toBeInTheDocument();
      } finally {
        window.matchMedia = origMatchMedia;
      }
    });

    it('pre-fills and focuses StageActionBar input on node/item click (both when mounted and after audio skip)', async () => {
      updateGameOptions({ visualMode: 'visual-minimap' });
      let resolveAudio!: () => void;

      engineControl.playBrowserTtsImpl = (_t, _s, _m, opts) =>
        new Promise<void>((resolve) => {
          opts?.onPlaybackStart?.(5000);
          resolveAudio = resolve;
        });
      engineControl.stopSpeechImpl = () => {
        resolveAudio?.();
      };

      fetchMock.mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ fallback: true, provider: 'browser' }),
      });

      render(<GameStage />);

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'เริ่มฟังเทป' }));
        await vi.advanceTimersByTimeAsync(50);
      });

      // StageActionBar is hidden during playback, open Diegetic Pause Overlay Map to pick an item
      expect(
        screen.queryByLabelText('พิมพ์สิ่งที่คุณจะพูดหรือทำ')
      ).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'เปิดหรือปิดแผนที่' }));
      fireEvent.click(screen.getByTestId('minimap-item-item_flashlight'));

      // Skip audio -> StageActionBar mounts and focuses input with pre-filled text
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'ข้ามเสียงพากย์ปัจจุบัน' }));
        await vi.advanceTimersByTimeAsync(20);
      });

      const input = screen.getByLabelText('พิมพ์สิ่งที่คุณจะพูดหรือทำ') as HTMLInputElement;
      expect(input.value).toBe('เก็บไฟฉายกันน้ำ');
      expect(input).toHaveFocus();

      // Blur and open Map overlay again while StageActionBar is mounted -> updates & refocuses on node click
      input.blur();
      expect(input).not.toHaveFocus();

      fireEvent.click(screen.getByRole('button', { name: 'เปิดหรือปิดแผนที่' }));
      fireEvent.click(screen.getByTestId('minimap-move-riverbank'));
      expect(input.value).toBe('เดินไปที่ริมตลิ่งป่ายาง');
      expect(input).toHaveFocus();
    });
  });

  describe('6. InventoryPanel Icons & Interaction', () => {
    it('renders icon cards for Thai and English items and calls onUseItem on click', () => {
      const onUseItem = vi.fn();
      const items = [
        'ไฟฉายกันน้ำ',
        'brass key',
        'สมุดบันทึกเก่า',
        'tape cassette',
        'first aid bandage',
        'unknown relic',
      ];

      expect(resolveInventoryIcon('ไฟฉายกันน้ำ')).not.toBe(
        resolveInventoryIcon('brass key')
      );
      expect(resolveInventoryIcon('สมุดบันทึกเก่า')).not.toBe(
        resolveInventoryIcon('tape cassette')
      );

      render(<InventoryPanel items={items} onUseItem={onUseItem} />);

      for (const item of items) {
        const btn = screen.getByRole('button', { name: `ใช้${item}` });
        expect(btn).toBeInTheDocument();
        expect(btn.querySelector('svg')).toBeInTheDocument();
      }

      fireEvent.click(screen.getByRole('button', { name: 'ใช้brass key' }));
      expect(onUseItem).toHaveBeenCalledWith('brass key');
    });
  });

  describe('7. SecretRoleReveal Modal & Poll Persistence', () => {
    it('opens immediately on Co-op start for saboteur & survivor, dismisses via button and Escape, and stays closed on subsequent polls', async () => {
      updateGameOptions({ visualMode: 'audio-only' });
      const survivorRole = {
        id: 'survivor' as const,
        title: 'ผู้เอาชีวิตรอด',
        objective: 'ร่วมมือกันหาเบาะแสและหนีออกจากป่ายาง',
        intel: 'ไฟฉายกันน้ำลอยอยู่ข้างกราบเรือ',
      };

      const startRoom = makeRoom({
        storyId: RUBBER_PLANTATION_BLUEPRINT.id,
        blueprint: RUBBER_PLANTATION_BLUEPRINT,
        selfSecretRole: survivorRole,
        gameState: {
          ...createInitialGameState(),
          turnCount: 0,
        },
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
          json: async () => ({ room: startRoom }),
        };
      });

      const mockEngine = buildMockEngine();
      render(
        <MultiplayerStage
          initialRoom={startRoom}
          playerId="player-secret-12345678"
          ensureEngine={vi.fn().mockResolvedValue(mockEngine)}
          engineRef={{ current: mockEngine }}
          onExit={vi.fn()}
        />
      );

      const dialog = screen.getByRole('dialog');
      expect(dialog).toHaveTextContent('ผู้รอดชีวิต');
      expect(dialog).toHaveTextContent('ผู้เอาชีวิตรอด');
      expect(dialog).toHaveTextContent('ไฟฉายกันน้ำลอยอยู่ข้างกราบเรือ');

      const dismissBtn = screen.getByRole('button', { name: 'รับทราบและซ่อนบทบาท' });
      expect(dismissBtn).toHaveFocus();

      // Dismiss via Escape key
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      // Subsequent 2s polls must NOT reopen the modal
      await act(async () => {
        await vi.advanceTimersByTimeAsync(4500);
      });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      // Saboteur variant standalone open + button dismiss
      cleanup();
      const onDismiss = vi.fn();
      render(
        <SecretRoleReveal
          open={true}
          role={{
            id: 'saboteur',
            title: 'หนอนบ่อนไส้',
            objective: 'ขัดขวางไม่ให้ทีมรอดก่อนเที่ยงคืน',
            intel: 'กุญแจห้องเก็บของอยู่ที่โต๊ะครูเวร',
          }}
          onDismiss={onDismiss}
        />
      );

      const saboteurDialog = screen.getByRole('dialog');
      expect(saboteurDialog).toHaveTextContent('ผู้บ่อนทำลาย');
      expect(saboteurDialog).toHaveTextContent('หนอนบ่อนไส้');
      const saboteurBtn = screen.getByRole('button', {
        name: 'รับทราบและซ่อนบทบาท',
      });
      expect(saboteurBtn).toHaveFocus();

      fireEvent.click(saboteurBtn);
      expect(onDismiss).toHaveBeenCalledTimes(1);
    });
  });

  describe('8. StageHeader Popover Layer & Volume Slider Focus Ring', () => {
    it('elevates StageHeader above z-20 stage cards and adds focus-visible ring to the volume slider', () => {
      render(
        <StageHeader
          clockTime="23:45"
          episodeTitle="บ้านร้างในป่ายาง"
          locationLabel="ห้องโถง"
          backLabel="กลับ"
          backAriaLabel="กลับหน้าเมนูหลัก"
          tension={35}
          isLiveIndicatorActive={true}
          cluesCount={0}
          clueFlash={false}
          showNotes={false}
          isMuted={false}
          masterVolume={0.8}
          onBack={vi.fn()}
          onToggleNotes={vi.fn()}
          onToggleMute={vi.fn()}
          onVolumeChange={vi.fn()}
        />
      );

      const header = screen.getByRole('banner');
      expect(header.className).toContain('z-30');

      fireEvent.click(screen.getByRole('button', { name: 'ปรับระดับเสียง' }));
      const slider = screen.getByRole('slider', { name: 'ระดับเสียงหลัก' });
      expect(slider.className).toContain('focus-visible:ring-2');
    });
  });
});
