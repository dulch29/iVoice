// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MultiplayerLobby } from '@/components/MultiplayerLobby';
import {
  PVP_ACTION_MAX_LENGTH,
  PvpClashBar,
} from '@/components/stage/PvpClashBar';
import type { RoomPublicView } from '@/lib/multiplayer/types';
import { STORIES } from '@/stories/registry';
import type {
  CastAssignment,
  PlayableCastMember,
  PvpClashState,
} from '@/stories/types';

function makeClash(overrides?: Partial<PvpClashState>): PvpClashState {
  return {
    clashId: 'clash_1',
    nodeId: 'gate',
    participants: ['cast_a', 'cast_b'],
    submissions: {},
    deadlineAt: Date.now() + 15_000,
    ...overrides,
  };
}

function makeCast(): PlayableCastMember[] {
  return [
    {
      id: 'cast_a',
      name: 'อาร์ม',
      title: 'สายลุยหน้างาน',
      personality: 'ใจร้อน ชอบเปิดทางก่อนคิด',
      archetype: 'bold',
      startingNodeId: 'parking',
      startingItems: ['ไฟฉาย'],
      skill: {
        id: 'sk_a',
        title: 'ลุยดะ',
        bonusHint: 'บุกทะลวง',
        keywords: ['พุ่ง'],
      },
    },
    {
      id: 'cast_b',
      name: 'บีม',
      title: 'นักวางแผน',
      personality: 'นิ่ง ชอบเช็กกับดักและเส้นทาง',
      archetype: 'planner',
      startingNodeId: 'tower',
      startingItems: ['กุญแจ'],
      skill: {
        id: 'sk_b',
        title: 'อ่านทาง',
        bonusHint: 'แก้กับดัก',
        keywords: ['ไข'],
      },
    },
    {
      id: 'cast_c',
      name: 'ซี',
      title: 'สายกับดัก',
      personality: 'แอบซุ่มวางแผนป่วน',
      archetype: 'schemer',
      startingNodeId: 'alley',
      startingItems: ['กับดักเสียง'],
      skill: {
        id: 'sk_c',
        title: 'ดักซุ่ม',
        bonusHint: 'วางกับดัก',
        keywords: ['ดัก'],
      },
    },
  ];
}

function makeLobbyRoom(withCast: boolean): RoomPublicView & {
  castAssignments?: CastAssignment[];
  selfCastId?: string | null;
} {
  const baseStory = Object.values(STORIES)[0];
  const cast = withCast ? makeCast() : undefined;
  return {
    code: 'K7M2',
    status: 'lobby',
    storyId: baseStory.id,
    storyTitle: withCast ? 'ชิงกล่องสัญญาณ' : baseStory.title,
    storySubtitle: baseStory.subtitle,
    blueprint: {
      ...baseStory,
      playableCast: cast,
      initialWorldState: withCast
        ? {
            ...baseStory.initialWorldState,
            sceneMap: {
              currentNodeId: 'parking',
              nodes: [
                {
                  id: 'parking',
                  label: 'ลานจอดรถ',
                  kind: 'outdoor',
                  status: 'visited',
                  gridX: 0,
                  gridY: 0,
                },
                {
                  id: 'tower',
                  label: 'ตึกสื่อสาร',
                  kind: 'landmark',
                  status: 'discovered',
                  gridX: 1,
                  gridY: 0,
                },
                {
                  id: 'alley',
                  label: 'ตรอกข้าง',
                  kind: 'outdoor',
                  status: 'discovered',
                  gridX: 0,
                  gridY: 1,
                },
              ],
              edges: [],
              items: [],
            },
          }
        : baseStory.initialWorldState,
    },
    players: [
      {
        publicId: 'pub_self',
        name: 'นัท',
        isHost: true,
        hasSubmitted: false,
        isLobbyReady: false,
        isSelf: true,
      },
      {
        publicId: 'pub_friend',
        name: 'พลอย',
        isHost: false,
        hasSubmitted: false,
        isLobbyReady: false,
        isSelf: false,
      },
    ],
    maxPlayers: 4,
    isHost: true,
    selfPublicId: 'pub_self',
    selfHasSubmitted: false,
    selfSubmittedText: null,
    readyCount: 0,
    lobbyReadyCount: 0,
    selfLobbyReady: false,
    totalPlayers: 2,
    turnVersion: 0,
    gameState: {
      storyId: baseStory.id,
      clockTime: '23:00',
      currentBeat: 1,
      turnCount: 0,
      tension: 10,
      trust: { mint: 0, knight: 0 },
      cluesFound: [],
      ended: false,
      history: [],
      worldState: baseStory.initialWorldState,
    },
    peakTension: 10,
    selfSecretWhisper: null,
    currentTurn: {
      clockTime: '23:00',
      currentBeat: 1,
      segments: [],
      choices: [],
      tensionDelta: 0,
      ended: false,
      mode: 'demo',
    },
    pendingActionSummaries: [],
    lastTurnActions: [],
    transcript: [],
    updatedAt: Date.now(),
    castAssignments: withCast
      ? [
          {
            castId: 'cast_a',
            controller: 'bot',
            playerName: 'อาร์ม',
          },
          {
            castId: 'cast_b',
            controller: 'human',
            playerId: 'other_player_id',
            playerName: 'พลอย',
          },
          {
            castId: 'cast_c',
            controller: 'bot',
            playerName: 'ซี',
          },
        ]
      : undefined,
  };
}

describe('PvpClashBar', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('supports 3-way stance selection, optional item toggle, and 120-char limit', () => {
    const onSubmitClash = vi.fn();
    render(
      <PvpClashBar
        clash={makeClash()}
        selfCastId="cast_a"
        inventory={['พลุแสง', 'กุญแจ']}
        onSubmitClash={onSubmitClash}
      />
    );

    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(3);
    expect(screen.getByRole('radio', { name: /^บุกทะลวง/ })).toHaveAttribute(
      'aria-checked',
      'true'
    );

    fireEvent.click(screen.getByRole('radio', { name: /^วางกับดัก/ }));
    expect(screen.getByRole('radio', { name: /^วางกับดัก/ })).toHaveAttribute(
      'aria-checked',
      'true'
    );

    // Toggle item on and verify press state
    const itemBtn = screen.getByRole('button', { name: 'พลุแสง' });
    fireEvent.click(itemBtn);
    expect(itemBtn).toHaveAttribute('aria-pressed', 'true');

    // Enforce 120-char limit directly on dedicated note row
    const input = screen.getByLabelText(
      'ความตั้งใจในท่าปะทะ PvP'
    ) as HTMLInputElement;
    const overLong = 'ก'.repeat(160);
    fireEvent.change(input, { target: { value: overLong } });
    expect(input.value).toHaveLength(PVP_ACTION_MAX_LENGTH);
    expect(screen.getByTestId('pvp-char-count')).toHaveTextContent('120/120');

    fireEvent.click(screen.getByRole('button', { name: 'ยืนยันท่า' }));
    expect(onSubmitClash).toHaveBeenCalledTimes(1);
    expect(onSubmitClash).toHaveBeenCalledWith({
      clashId: 'clash_1',
      stance: 'trap',
      actionText: 'ก'.repeat(PVP_ACTION_MAX_LENGTH),
      usedItem: 'พลุแสง',
    });
  });

  it('allows deselecting an inventory item before submit', () => {
    const onSubmitClash = vi.fn();
    render(
      <PvpClashBar
        clash={makeClash()}
        selfCastId="cast_a"
        inventory={['พลุแสง']}
        onSubmitClash={onSubmitClash}
      />
    );

    const itemBtn = screen.getByRole('button', { name: 'พลุแสง' });
    fireEvent.click(itemBtn);
    expect(itemBtn).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(itemBtn);
    expect(itemBtn).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByRole('button', { name: 'ยืนยันท่า' }));
    expect(onSubmitClash).toHaveBeenCalledWith(
      expect.objectContaining({
        usedItem: undefined,
        stance: 'rush',
        actionText: 'บุกทะลวง',
      })
    );
  });

  it('ticks down and fires onTickUrgent(true) during the last 3 seconds', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-23T15:00:00.000Z'));
    const onTickUrgent = vi.fn();
    const clash = makeClash({ deadlineAt: Date.now() + 4_000 });

    render(
      <PvpClashBar
        clash={clash}
        selfCastId="cast_a"
        inventory={[]}
        onSubmitClash={vi.fn()}
        onTickUrgent={onTickUrgent}
      />
    );

    expect(screen.getByTestId('pvp-countdown')).toHaveTextContent('4 วิ');

    act(() => {
      vi.advanceTimersByTime(1_100);
    });

    expect(screen.getByTestId('pvp-countdown')).toHaveTextContent('3 วิ');
    expect(onTickUrgent).toHaveBeenCalledWith(true);
  });

  it('locks the form and shows submitted stance after player submits', () => {
    render(
      <PvpClashBar
        clash={makeClash({
          submissions: {
            cast_a: {
              stance: 'stealth',
              actionText: 'อ้อมทางด้านหลัง',
              usedItem: 'พลุแสง',
              submittedAt: Date.now(),
            },
          },
        })}
        selfCastId="cast_a"
        inventory={['พลุแสง']}
        onSubmitClash={vi.fn()}
      />
    );

    expect(screen.getByText('ส่งท่าแล้ว · รออีกฝ่าย...')).toBeInTheDocument();
    expect(screen.getByText('ลอบอ้อม')).toBeInTheDocument();
    expect(screen.getByText(/ใช้ พลุแสง/)).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
  });

  it('disables controls and shows fallback status when countdown expires', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-23T15:00:00.000Z'));
    const onSubmitClash = vi.fn();

    render(
      <PvpClashBar
        clash={makeClash({ deadlineAt: Date.now() - 1000 })}
        selfCastId="cast_a"
        inventory={['พลุแสง']}
        onSubmitClash={onSubmitClash}
      />
    );

    expect(screen.getByTestId('pvp-countdown')).toHaveTextContent('0 วิ');
    expect(
      screen.getByText('หมดเวลา — ระบบกำลังใช้ท่าเริ่มต้น')
    ).toBeInTheDocument();

    const submitBtn = screen.getByRole('button', { name: 'หมดเวลา' });
    expect(submitBtn).toBeDisabled();
    fireEvent.click(submitBtn);
    expect(onSubmitClash).not.toHaveBeenCalled();
  });
});

describe('MultiplayerLobby Cast Picker', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders cast cards with badges, allows claiming a bot slot, and disables slots taken by others', async () => {
    const room = makeLobbyRoom(true);
    const onSelectCast = vi.fn();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ room, playerId: 'self_player_id' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <MultiplayerLobby
        onBack={vi.fn()}
        onUnlockAudio={vi.fn().mockResolvedValue(undefined)}
        onEnterStage={vi.fn()}
        onSelectCast={onSelectCast}
      />
    );

    fireEvent.change(screen.getByLabelText(/ชื่อเล่นของคุณ/), {
      target: { value: 'นัท' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'สร้างห้อง' }));

    await waitFor(() => {
      expect(screen.getByTestId('cast-picker')).toBeInTheDocument();
    });

    const cardA = screen.getByTestId('cast-card-cast_a');
    const cardB = screen.getByTestId('cast-card-cast_b');
    const cardC = screen.getByTestId('cast-card-cast_c');

    expect(cardA).toHaveTextContent('อาร์ม');
    expect(cardA).toHaveTextContent('สายบวก');
    expect(cardA).toHaveTextContent('ลานจอดรถ');
    expect(cardA).toHaveTextContent('ไฟฉาย');
    expect(cardA).toHaveTextContent('บอท');
    expect(cardA).not.toBeDisabled();

    expect(cardB).toHaveTextContent('คนเล่น · พลอย');
    expect(cardB).toBeDisabled();

    expect(cardC).toHaveTextContent('ซี');
    expect(cardC).toHaveTextContent('สายกับดัก');
    expect(cardC).not.toBeDisabled();

    fireEvent.click(cardA);
    expect(onSelectCast).toHaveBeenCalledWith('cast_a');
    expect(cardA).toHaveAttribute('aria-pressed', 'true');
    expect(cardA).toHaveTextContent('คุณ');
  });

  it('does not render Cast Picker for legacy stories without playableCast', async () => {
    const room = makeLobbyRoom(false);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ room, playerId: 'self_player_id' }),
      })
    );

    render(
      <MultiplayerLobby
        onBack={vi.fn()}
        onUnlockAudio={vi.fn().mockResolvedValue(undefined)}
        onEnterStage={vi.fn()}
      />
    );

    fireEvent.change(screen.getByLabelText(/ชื่อเล่นของคุณ/), {
      target: { value: 'นัท' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'สร้างห้อง' }));

    await waitFor(() => {
      expect(screen.getByTestId('room-code')).toBeInTheDocument();
    });

    expect(screen.queryByTestId('cast-picker')).not.toBeInTheDocument();
  });
});
