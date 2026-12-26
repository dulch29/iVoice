import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DirectorTurnResponse } from '@/stories/types';

vi.mock('@/lib/ai/director', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/ai/director')>();
  return {
    ...actual,
    generateNextTurn: vi.fn(),
  };
});

vi.mock('@/lib/ai/showrunner', () => ({
  generateShowrunnerNote: vi.fn().mockResolvedValue(null),
}));

const { mockBlobPut, mockBlobGet, mockBlobHead, mockBlobDel } = vi.hoisted(
  () => ({
    mockBlobPut: vi.fn(),
    mockBlobGet: vi.fn(),
    mockBlobHead: vi.fn(),
    mockBlobDel: vi.fn(),
  })
);

vi.mock('@vercel/blob', () => ({
  BlobNotFoundError: class BlobNotFoundError extends Error {},
  BlobPreconditionFailedError: class BlobPreconditionFailedError extends Error {},
  put: mockBlobPut,
  get: mockBlobGet,
  head: mockBlobHead,
  del: mockBlobDel,
}));

import { generateNextTurn } from '@/lib/ai/director';
import { generateShowrunnerNote } from '@/lib/ai/showrunner';
import {
  castSuspectVote,
  createRoom,
  formatSpeakerLabel,
  getRoom,
  getRoomStorageMode,
  joinRoom,
  leaveRoom,
  normalizeRoomCode,
  openPvpClash,
  recordNpcTurnUsage,
  rematchRoom,
  resetRoomStoreForTests,
  resolveRoomTurn,
  RoomError,
  type RoomStorageAdapter,
  type RoomStorageRecord,
  selectCastMember,
  setRoomStorageAdapterForTests,
  startRoom,
  submitClashAction,
  submitRoomAction,
  syncCastHeartbeats,
  toggleRoomReady,
} from '../room-store';
import type { MultiplayerRoom } from '../types';
import { CLUBROOM_404_BLUEPRINT } from '@/stories/clubroom-404';
import type { StoryBlueprint } from '@/stories/types';

const mockedGenerateNextTurn = vi.mocked(generateNextTurn);

function makeTurn(overrides: Partial<DirectorTurnResponse> = {}): DirectorTurnResponse {
  return {
    clockTime: '23:20',
    currentBeat: 2,
    tensionDelta: 10,
    trustDelta: { mint: 5, knight: -5 },
    newClues: ['clue-1'],
    segments: [
      {
        speaker: 'narrator',
        mood: 'tense',
        deliveryNote: 'low',
        text: 'เสียงฝีเท้าหยุดลงหน้าประตู',
        pauseMs: 500,
      },
    ],
    choices: [{ id: 'c1', label: 'เปิดประตู' }],
    ended: false,
    mode: 'demo',
    ...overrides,
  };
}

describe('multiplayer/room-store', () => {
  beforeEach(() => {
    resetRoomStoreForTests();
    mockedGenerateNextTurn.mockReset();
    mockedGenerateNextTurn.mockResolvedValue(makeTurn());
  });

  afterEach(() => {
    resetRoomStoreForTests();
    vi.useRealTimers();
  });

  describe('normalizeRoomCode', () => {
    it('accepts valid 4-char alphanumeric codes and uppercases them', () => {
      expect(normalizeRoomCode(' ab29 ')).toBe('AB29');
    });

    it('rejects invalid room codes with RoomError 400 INVALID_CODE', () => {
      for (const bad of ['', 'AB', 'ABCDE', 'AB-1', 'AB 1', '../A']) {
        expect(() => normalizeRoomCode(bad)).toThrowError(RoomError);
        try {
          normalizeRoomCode(bad);
        } catch (err) {
          expect((err as RoomError).status).toBe(400);
          expect((err as RoomError).code).toBe('INVALID_CODE');
        }
      }
    });
  });

  describe('truthSheet redaction', () => {
    it('strips blueprint.truthSheet from RoomPublicView on create, join, and get', async () => {
      const created = await createRoom({
        hostName: 'โฮสต์',
        storyId: 'clubroom-404',
      });
      expect(created.room.blueprint.truthSheet).toBe('');

      const joined = await joinRoom(created.code, 'ผู้เล่น2');
      expect(joined.room.blueprint.truthSheet).toBe('');

      const fetched = await getRoom(created.code, joined.playerId);
      expect(fetched).not.toBeNull();
      expect(fetched!.blueprint.truthSheet).toBe('');
    });
  });

  describe('duplicate-name collision', () => {
    it('checks ALL existing player names when assigning (2)/(3) suffixes', async () => {
      const created = await createRoom({
        hostName: 'มินท์',
        storyId: 'clubroom-404',
      });
      const p2 = await joinRoom(created.code, 'มินท์ (2)');
      expect(p2.room.players.find((p) => p.isSelf)?.name).toBe('มินท์ (2)');

      const p3 = await joinRoom(created.code, 'มินท์');
      expect(p3.room.players.find((p) => p.isSelf)?.name).toBe('มินท์ (3)');

      const p4 = await joinRoom(created.code, 'มินท์');
      expect(p4.room.players.find((p) => p.isSelf)?.name).toBe('มินท์ (4)');
    });
  });

  describe('concurrent joins race (CAS)', () => {
    it('preserves all concurrent joiners under async storage contention', async () => {
      const map = new Map<string, MultiplayerRoom>();
      const delayedAdapter: RoomStorageAdapter = {
        mode: 'memory',
        async get(code: string): Promise<RoomStorageRecord | null> {
          await new Promise((r) => setTimeout(r, 5));
          const room = map.get(code);
          return room ? { room: structuredClone(room), etag: `v${room.roomVersion}` } : null;
        },
        async create(room: MultiplayerRoom): Promise<boolean> {
          if (map.has(room.code)) return false;
          map.set(room.code, structuredClone(room));
          return true;
        },
        async updateCas(room: MultiplayerRoom, expectedVersion: number): Promise<boolean> {
          await new Promise((r) => setTimeout(r, 5));
          const cur = map.get(room.code);
          if (!cur || cur.roomVersion !== expectedVersion) return false;
          map.set(room.code, structuredClone(room));
          return true;
        },
        async delete(code: string): Promise<void> {
          map.delete(code);
        },
      };
      setRoomStorageAdapterForTests(delayedAdapter);

      const created = await createRoom({
        hostName: 'Host',
        storyId: 'clubroom-404',
      });

      const results = await Promise.all([
        joinRoom(created.code, 'Alice'),
        joinRoom(created.code, 'Bob'),
        joinRoom(created.code, 'Charlie'),
      ]);

      expect(results).toHaveLength(3);
      const finalView = await getRoom(created.code, created.playerId);
      expect(finalView!.players.map((p) => p.name).sort()).toEqual([
        'Alice',
        'Bob',
        'Charlie',
        'Host',
      ]);
    });
  });

  describe('concurrent actions + single LLM resolution + pendingActionSummaries', () => {
    it('calls generateNextTurn exactly once when concurrent actions/force-resolve race', async () => {
      mockedGenerateNextTurn.mockImplementation(async () => {
        await new Promise((r) => setTimeout(r, 30));
        return makeTurn();
      });

      const created = await createRoom({
        hostName: 'Host',
        storyId: 'clubroom-404',
      });
      const p2 = await joinRoom(created.code, 'Player2');
      await startRoom(created.code, created.playerId);

      // Player 1 submits -> pendingActionSummaries exposes their action
      const firstSub = await submitRoomAction(created.code, created.playerId, 'ตรวจดูหน้าต่าง');
      expect(firstSub.autoResolved).toBe(false);
      expect(firstSub.room.pendingActionSummaries).toEqual([
        { playerName: 'Host', text: 'ตรวจดูหน้าต่าง' },
      ]);

      // Idempotent duplicate submit does NOT overwrite
      const dupSub = await submitRoomAction(created.code, created.playerId, 'ข้อความใหม่ที่ห้ามทับ');
      expect(dupSub.autoResolved).toBe(false);
      expect(dupSub.room.pendingActionSummaries).toEqual([
        { playerName: 'Host', text: 'ตรวจดูหน้าต่าง' },
      ]);

      // Player 2 submits last action concurrently with Host force-resolving
      await Promise.all([
        submitRoomAction(created.code, p2.playerId, 'ฟังเสียงหน้าประตู'),
        resolveRoomTurn(created.code, created.playerId, { force: true }),
      ]);

      // Exactly 1 round resolves -> 1 personalized call per active human player (2 players)
      expect(mockedGenerateNextTurn).toHaveBeenCalledTimes(2);
    });
  });

  describe('secretWhisper isolation & history memory', () => {
    it('delivers whisper only to targetPublicId and records it in gameState.history', async () => {
      mockedGenerateNextTurn.mockResolvedValueOnce(
        makeTurn({
          secretWhisper: {
            targetPlayerName: 'มินท์ (2)',
            text: 'คุณเห็นรอยเลือดบนแขนเสื้อของเพื่อน',
          },
        })
      );

      const created = await createRoom({
        hostName: 'มินท์',
        storyId: 'clubroom-404',
      });
      const p2 = await joinRoom(created.code, 'มินท์');
      await startRoom(created.code, created.playerId);

      await submitRoomAction(created.code, created.playerId, 'เปิดไฟฉาย');
      const res = await submitRoomAction(created.code, p2.playerId, 'มองรอบห้อง');
      expect(res.autoResolved).toBe(true);

      const viewHost = await getRoom(created.code, created.playerId);
      const viewP2 = await getRoom(created.code, p2.playerId);

      expect(viewHost!.selfSecretWhisper).toBeNull();
      expect(viewP2!.selfSecretWhisper).toBe('คุณเห็นรอยเลือดบนแขนเสื้อของเพื่อน');

      const hasWhisperInHistory = viewHost!.gameState.history.some((h) =>
        h.summary.includes('[กระซิบส่วนตัวถึง มินท์ (2): คุณเห็นรอยเลือดบนแขนเสื้อของเพื่อน]')
      );
      expect(hasWhisperInHistory).toBe(true);
    });
  });

  describe('host-leave auto-resolve & stale-host takeover', () => {
    it('transfers host and auto-resolves turn when host leaves after remaining players submitted', async () => {
      const created = await createRoom({
        hostName: 'Host',
        storyId: 'clubroom-404',
      });
      const p2 = await joinRoom(created.code, 'Player2');
      await startRoom(created.code, created.playerId);

      // Player 2 submits; Host has NOT submitted
      const sub = await submitRoomAction(created.code, p2.playerId, 'รีบปิดประตู');
      expect(sub.autoResolved).toBe(false);

      // Host leaves -> Player 2 becomes host AND turn auto-resolves!
      const left = await leaveRoom(created.code, created.playerId);
      expect(left.deleted).toBe(false);
      expect(mockedGenerateNextTurn).toHaveBeenCalledTimes(1);

      const viewP2 = await getRoom(created.code, p2.playerId);
      expect(viewP2!.isHost).toBe(true);
      expect(viewP2!.turnVersion).toBe(2);
    });

    it('allows remaining player to take over and force-resolve when host is stale (>45s)', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));

      const created = await createRoom({
        hostName: 'AFKHost',
        storyId: 'clubroom-404',
      });
      const p2 = await joinRoom(created.code, 'ActiveP2');
      await startRoom(created.code, created.playerId);

      await submitRoomAction(created.code, p2.playerId, 'เดินไปดูประตู');

      // Advance 50 seconds; host is unseen (>45s)
      vi.advanceTimersByTime(50_000);

      const resolved = await resolveRoomTurn(created.code, p2.playerId, { force: true });
      expect(resolved.isHost).toBe(true);
      // 1 round resolves -> 1 personalized call per active human player (2 players)
      expect(mockedGenerateNextTurn).toHaveBeenCalledTimes(2);
    });
  });

  describe('transcript cap', () => {
    it('caps transcript at 80 entries across many turns', async () => {
      const created = await createRoom({
        hostName: 'SoloHost',
        storyId: 'clubroom-404',
      });
      await startRoom(created.code, created.playerId);

      mockedGenerateNextTurn.mockResolvedValue(
        makeTurn({
          segments: Array.from({ length: 6 }, (_, i) => ({
            speaker: 'narrator' as const,
            mood: 'tense' as const,
            deliveryNote: 'low',
            text: `บรรทัดที่ ${i}`,
            pauseMs: 300,
          })),
        })
      );

      for (let t = 0; t < 15; t += 1) {
        await submitRoomAction(created.code, created.playerId, `action ${t}`);
      }

      const view = await getRoom(created.code, created.playerId);
      expect(view!.transcript.length).toBeLessThanOrEqual(80);
      expect(view!.gameState.history.length).toBeLessThanOrEqual(50);
    });
  });

  describe('Werewolf-lite secret roles', () => {
    it('assigns exactly 1 saboteur in 2+ player rooms, hides other roles while playing, and reveals all roles on ending', async () => {
      const created = await createRoom({
        hostName: 'ปอนด์',
        storyId: 'vault-b2',
      });
      const p2 = await joinRoom(created.code, 'บีม');
      const p3 = await joinRoom(created.code, 'มิว');

      const hostPlaying = await startRoom(created.code, created.playerId);
      const p2Playing = await getRoom(created.code, p2.playerId);
      const p3Playing = await getRoom(created.code, p3.playerId);

      // Every player sees their own role + private asymmetric intel, and nobody sees revealedRoles/verdict/timeline while playing
      const roles = [
        hostPlaying.selfSecretRole,
        p2Playing!.selfSecretRole,
        p3Playing!.selfSecretRole,
      ];
      expect(roles.every((r) => Boolean(r?.intel))).toBe(true);
      expect(roles.filter((r) => r?.id === 'saboteur')).toHaveLength(1);
      expect(roles.filter((r) => r?.id === 'survivor')).toHaveLength(2);
      expect(hostPlaying.revealedRoles).toBeNull();
      expect(p2Playing!.revealedRoles).toBeNull();
      expect(hostPlaying.voteVerdict).toBeNull();
      expect(hostPlaying.actionTimeline).toBeNull();

      // Spoiler hygiene: public blueprint must strip truthSheet, keyClues text, ending conditions, and beat goals
      expect(hostPlaying.blueprint.truthSheet).toBe('');
      expect(hostPlaying.blueprint.keyClues?.every((c) => c === '')).toBe(true);
      expect(hostPlaying.blueprint.endings.every((e) => e.conditionSummary === '')).toBe(true);
      expect(hostPlaying.blueprint.beats.every((b) => b.goal === '')).toBe(true);

      // Identify the saboteur's publicId from the test views so both survivors can vote for them
      const seats = [
        { playerId: created.playerId, view: hostPlaying },
        { playerId: p2.playerId, view: p2Playing! },
        { playerId: p3.playerId, view: p3Playing! },
      ];
      const saboteurSeat = seats.find(
        (s) => s.view.selfSecretRole?.id === 'saboteur'
      )!;
      const saboteurPublicId = saboteurSeat.view.players.find(
        (p) => p.isSelf
      )!.publicId;
      const survivorSeats = seats.filter(
        (s) => s.view.selfSecretRole?.id === 'survivor'
      );

      // Self-voting must be rejected with 400
      await expect(
        castSuspectVote(created.code, saboteurSeat.playerId, saboteurPublicId)
      ).rejects.toMatchObject({ status: 400, code: 'CANNOT_VOTE_SELF' });

      // Both survivors vote for the saboteur -> live suspectVotes becomes 2
      await castSuspectVote(
        created.code,
        survivorSeats[0].playerId,
        saboteurPublicId
      );
      const afterVotes = await castSuspectVote(
        created.code,
        survivorSeats[1].playerId,
        saboteurPublicId
      );
      const votedSaboteur = afterVotes.players.find(
        (p) => p.publicId === saboteurPublicId
      );
      expect(votedSaboteur?.suspectVotes).toBe(2);
      expect(afterVotes.selfSuspectTargetId).toBe(saboteurPublicId);

      // Resolve an ending turn -> revealedRoles, voteVerdict, and actionTimeline must all populate
      mockedGenerateNextTurn.mockResolvedValueOnce(
        makeTurn({
          ended: true,
          choices: [],
          endingId: 'ending_clean_cut',
          endingTitle: 'หักเหลี่ยมคนวางแผน',
          endingSummary: 'คุณเปิดโปงหนอนและหนีออกจากชั้น B2 ได้สำเร็จ',
        })
      );

      await submitRoomAction(created.code, created.playerId, 'ตรวจสอบวิทยุ');
      await submitRoomAction(created.code, p2.playerId, 'ถามฟ้าตรงๆ');
      const endedRes = await submitRoomAction(created.code, p3.playerId, 'ดู Log ประตู');

      expect(endedRes.autoResolved).toBe(true);
      expect(endedRes.room.status).toBe('ended');
      expect(endedRes.room.revealedRoles).toHaveLength(3);
      expect(
        endedRes.room.revealedRoles!.filter((r) => r.roleId === 'saboteur')
      ).toHaveLength(1);
      expect(endedRes.room.voteVerdict?.caughtSaboteur).toBe(true);
      expect(endedRes.room.voteVerdict?.topVoteCount).toBe(2);
      expect(endedRes.room.actionTimeline).toHaveLength(1);
      expect(endedRes.room.actionTimeline![0].actions).toHaveLength(3);
    });
  });

  describe('formatSpeakerLabel with companionMode', () => {
    it('honors blueprint.companionMode.name for narrator speaker and preserves cast names for other speakers', async () => {
      const created = await createRoom({
        hostName: 'Host',
        storyId: 'rubber-plantation',
      });
      const bp = created.room.blueprint;

      expect(formatSpeakerLabel(bp, 'narrator')).toBe('ไพม่อน');
      expect(formatSpeakerLabel(bp, 'mint')).not.toBe('ไพม่อน');

      // When companionMode is disabled, narrator falls back to cast.narrator.name
      const disabledBp = {
        ...bp,
        companionMode: { ...bp.companionMode!, enabled: false },
      };
      expect(formatSpeakerLabel(disabledBp, 'narrator')).toBe(
        bp.cast.narrator.name.replace(/\s*\((.+)\)$/, ' · $1')
      );

      // Co-op room transcript also uses companion name when narrator speaks
      await joinRoom(created.code, 'Player2');
      await startRoom(created.code, created.playerId);
      const roomView = await getRoom(created.code, created.playerId);
      const hasCompanionTranscript = roomView!.transcript.some(
        (entry) => entry.speakerLabel === 'ไพม่อน'
      );
      expect(hasCompanionTranscript).toBe(true);
    });
  });

  describe('Vercel Blob suspended fallback', () => {
    it('falls back to in-memory room store when Vercel Blob throws a suspended error', async () => {
      const prevBlobToken = process.env.BLOB_READ_WRITE_TOKEN;
      const prevRedisUrl = process.env.UPSTASH_REDIS_REST_URL;
      const prevKvUrl = process.env.KV_REST_API_URL;
      process.env.BLOB_READ_WRITE_TOKEN = 'vercel_blob_rw_test_token';
      delete process.env.UPSTASH_REDIS_REST_URL;
      delete process.env.KV_REST_API_URL;

      mockBlobPut.mockRejectedValueOnce(
        new Error('Vercel Blob: This store has been suspended.')
      );
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      try {
        expect(getRoomStorageMode()).toBe('blob');
        const created = await createRoom({
          hostName: 'โฮสต์',
          storyId: 'rubber-plantation',
        });
        expect(created.code).toHaveLength(4);
        expect(getRoomStorageMode()).toBe('memory');

        const joined = await joinRoom(created.code, 'เพื่อน');
        expect(joined.room.players).toHaveLength(2);

        const fetched = await getRoom(created.code, joined.playerId);
        expect(fetched?.players).toHaveLength(2);
        expect(mockBlobPut).toHaveBeenCalledTimes(1);
        expect(mockBlobGet).not.toHaveBeenCalled();
      } finally {
        warnSpy.mockRestore();
        if (prevBlobToken === undefined) {
          delete process.env.BLOB_READ_WRITE_TOKEN;
        } else {
          process.env.BLOB_READ_WRITE_TOKEN = prevBlobToken;
        }
        if (prevRedisUrl !== undefined) {
          process.env.UPSTASH_REDIS_REST_URL = prevRedisUrl;
        }
        if (prevKvUrl !== undefined) {
          process.env.KV_REST_API_URL = prevKvUrl;
        }
      }
    });
  });

  describe('12-player cap & secret-role toggle', () => {
    it('allows up to 12 players and rejects the 13th with 409 ROOM_FULL', async () => {
      const created = await createRoom({
        hostName: 'P1',
        storyId: 'clubroom-404',
      });
      expect(created.room.maxPlayers).toBe(12);

      for (let i = 2; i <= 12; i += 1) {
        const joined = await joinRoom(created.code, `P${i}`);
        expect(joined.room.players).toHaveLength(i);
      }

      await expect(joinRoom(created.code, 'P13')).rejects.toMatchObject({
        status: 409,
        code: 'ROOM_FULL',
      });
    });

    it('skips secret role assignment when enableSecretRoles is false', async () => {
      const created = await createRoom({
        hostName: 'Host',
        storyId: 'clubroom-404',
        enableSecretRoles: false,
      });
      expect(created.room.enableSecretRoles).toBe(false);

      const p2 = await joinRoom(created.code, 'Friend');
      const started = await startRoom(created.code, created.playerId);
      expect(started.selfSecretRole).toBeNull();

      const viewP2 = await getRoom(created.code, p2.playerId);
      expect(viewP2?.selfSecretRole).toBeNull();
    });
  });

  describe('partySkills, playerPositions & showrunnerNote', () => {
    it('assigns partySkills and initializes sceneMap.playerPositions on startRoom, passes partyContext to generateNextTurn, and updates showrunnerNote async', async () => {
      vi.mocked(generateShowrunnerNote).mockClear();
      vi.mocked(generateShowrunnerNote).mockResolvedValueOnce(
        'นัดต่อไปให้เพื่อนซุ่มดูห้องเก็บของ'
      );
      mockedGenerateNextTurn.mockResolvedValueOnce({
        clockTime: '00:05',
        currentBeat: 1,
        tensionDelta: 5,
        segments: [
          {
            speaker: 'narrator',
            text: 'เสียงประตูดังขึ้น',
            mood: 'tense',
            deliveryNote: 'กระซิบตึงเครียด',
            pauseMs: 200,
          },
        ],
        choices: [{ id: 'c1', label: 'เดินต่อ' }],
        ended: false,
        mode: 'demo',
      });

      const created = await createRoom({
        hostName: 'นัท',
        storyId: 'clubroom-404',
      });
      const p2 = await joinRoom(created.code, 'พิม');

      const started = await startRoom(created.code, created.playerId);
      expect(started.selfPartySkill).toBeTruthy();
      expect(started.players.every((p) => Boolean(p.partySkill))).toBe(true);
      const startNodeId = started.gameState.worldState.sceneMap?.currentNodeId;
      if (startNodeId) {
        expect(started.gameState.worldState.sceneMap?.playerPositions).toEqual({
          นัท: startNodeId,
          พิม: startNodeId,
        });
      }

      await submitRoomAction(created.code, created.playerId, 'ส่องไฟฉายดูรอบห้อง');
      await submitRoomAction(created.code, p2.playerId, 'เปิดประตูตรวจดู');

      expect(mockedGenerateNextTurn).toHaveBeenCalledTimes(2);
      const callArgs = mockedGenerateNextTurn.mock.calls[0];
      expect(callArgs[7]).toEqual(
        expect.objectContaining({
          partyContext: expect.objectContaining({
            actions: [
              { playerName: 'นัท', text: 'ส่องไฟฉายดูรอบห้อง' },
              { playerName: 'พิม', text: 'เปิดประตูตรวจดู' },
            ],
            playerSkills: expect.objectContaining({
              นัท: expect.any(Object),
              พิม: expect.any(Object),
            }),
          }),
        })
      );

      // Allow fire-and-forget showrunner note promise to flush
      await new Promise((r) => setTimeout(r, 20));
      expect(generateShowrunnerNote).toHaveBeenCalledTimes(1);

      // Next turn should receive the stored showrunnerNote in partyContext
      mockedGenerateNextTurn.mockResolvedValue({
        clockTime: '00:10',
        currentBeat: 2,
        tensionDelta: 5,
        segments: [
          {
            speaker: 'narrator',
            text: 'เดินเข้าห้องเก็บของ',
            mood: 'tense',
            deliveryNote: 'เสียงต่ำระวังตัว',
            pauseMs: 200,
          },
        ],
        choices: [{ id: 'c1', label: 'สำรวจต่อ' }],
        ended: false,
        mode: 'demo',
      });
      await submitRoomAction(created.code, created.playerId, 'เดินไปห้องเก็บของ');
      await submitRoomAction(created.code, p2.playerId, 'ตามไปติดๆ');
      const secondCallArgs = mockedGenerateNextTurn.mock.calls.find(
        (c) => c[7]?.partyContext?.showrunnerNote === 'นัดต่อไปให้เพื่อนซุ่มดูห้องเก็บของ'
      );
      expect(secondCallArgs).toBeDefined();
      expect(secondCallArgs![7]?.partyContext?.showrunnerNote).toBe(
        'นัดต่อไปให้เพื่อนซุ่มดูห้องเก็บของ'
      );
      mockedGenerateNextTurn.mockReset();
    });
  });

  describe('hostless equal room controls', () => {
    it('allows any room member to start, force-resolve while creator is active, and rematch', async () => {
      const created = await createRoom({
        hostName: 'ผู้สร้าง',
        storyId: 'clubroom-404',
      });
      const p2 = await joinRoom(created.code, 'เพื่อนร่วมทีม');

      const started = await startRoom(created.code, p2.playerId);
      expect(started.status).toBe('playing');

      await submitRoomAction(created.code, p2.playerId, 'เปิดไฟฉายดูโต๊ะ');
      const resolved = await resolveRoomTurn(created.code, p2.playerId, {
        force: true,
      });
      expect(resolved.turnVersion).toBe(2);

      const rematched = await rematchRoom(created.code, p2.playerId);
      expect(rematched.turnVersion).toBe(3);
      expect(rematched.status).toBe('playing');
    });

    it('rejects non-members with 403 NOT_IN_ROOM on start, force-resolve, and rematch', async () => {
      const created = await createRoom({
        hostName: 'ผู้สร้าง',
        storyId: 'clubroom-404',
      });
      const outsiderId = 'outsider-player-id';

      for (const action of [
        () => startRoom(created.code, outsiderId),
        () => resolveRoomTurn(created.code, outsiderId, { force: true }),
        () => rematchRoom(created.code, outsiderId),
      ]) {
        await expect(action()).rejects.toMatchObject({
          status: 403,
          code: 'NOT_IN_ROOM',
        });
      }

      // Ensure rematchRoom is imported and used cleanly
      const p2 = await joinRoom(created.code, 'สมาชิก');
      await startRoom(created.code, p2.playerId);
      await expect(rematchRoom(created.code, outsiderId)).rejects.toMatchObject({
        status: 403,
        code: 'NOT_IN_ROOM',
      });
    });
  });

  describe('lobby ready check', () => {
    it('toggles ready state without auto-starting in a 1-player room', async () => {
      const created = await createRoom({
        hostName: 'ผู้สร้าง',
        storyId: 'clubroom-404',
      });

      const ready1 = await toggleRoomReady(created.code, created.playerId);
      expect(ready1.status).toBe('lobby');
      expect(ready1.lobbyReadyCount).toBe(1);
      expect(ready1.selfLobbyReady).toBe(true);
      expect(ready1.players[0]?.isLobbyReady).toBe(true);

      const unready1 = await toggleRoomReady(created.code, created.playerId);
      expect(unready1.status).toBe('lobby');
      expect(unready1.lobbyReadyCount).toBe(0);
      expect(unready1.selfLobbyReady).toBe(false);
      expect(unready1.players[0]?.isLobbyReady).toBe(false);
    });

    it('auto-starts the room once all players in a 2+ player room are ready', async () => {
      const created = await createRoom({
        hostName: 'นัท',
        storyId: 'clubroom-404',
      });
      const p2 = await joinRoom(created.code, 'พิม');

      const afterP1 = await toggleRoomReady(created.code, created.playerId);
      expect(afterP1.status).toBe('lobby');
      expect(afterP1.lobbyReadyCount).toBe(1);

      const afterP2 = await toggleRoomReady(created.code, p2.playerId);
      expect(afterP2.status).toBe('playing');
      expect(afterP2.turnVersion).toBe(1);
      expect(afterP2.lobbyReadyCount).toBe(0);
    });
  });

  describe('cast assignments, disconnect fallback, zone clocks, PvP clash & NPC cap', () => {
    function makeCastBlueprint(): StoryBlueprint {
      return {
        ...CLUBROOM_404_BLUEPRINT,
        id: 'test-cast-story',
        playableCast: [
          {
            id: 'cast_bold',
            name: 'บอส',
            title: 'สายบวก',
            personality: 'กล้าได้กล้าเสีย',
            archetype: 'bold',
            startingNodeId: 'zone_a',
            startingItems: ['ไฟฉาย'],
            skill: {
              id: 's1',
              title: 'บุกทะลวง',
              bonusHint: '+2 เมื่อบุก',
              keywords: ['บุก', 'พัง'],
            },
          },
          {
            id: 'cast_schemer',
            name: 'ก้อง',
            title: 'สายลับ',
            personality: 'เจ้าเล่ห์',
            archetype: 'schemer',
            startingNodeId: 'zone_b',
            startingItems: ['ลวด'],
            skill: {
              id: 's2',
              title: 'วางกับดัก',
              bonusHint: '+2 เมื่อวางกับดัก',
              keywords: ['กับดัก', 'ล่อ'],
            },
          },
          {
            id: 'cast_support',
            name: 'มิ้นท์',
            title: 'สายซัพ',
            personality: 'ใจเย็น',
            archetype: 'support',
            startingNodeId: 'zone_a',
            startingItems: ['ผ้าพันแผล'],
            skill: {
              id: 's3',
              title: 'ช่วยเหลือ',
              bonusHint: '+2 เมื่อช่วยเพื่อน',
              keywords: ['ช่วย', 'รักษา'],
            },
          },
        ],
        npcs: [
          {
            id: 'npc_trader',
            name: 'ลุงร้านของ',
            nodeId: 'zone_a',
            archetype: 'trader',
            maxTurns: 2,
            stockItems: ['กุญแจสำรอง'],
          },
        ],
        initialWorldState: {
          ...CLUBROOM_404_BLUEPRINT.initialWorldState,
          sceneMap: {
            currentNodeId: 'zone_a',
            nodes: [
              { id: 'zone_a', label: 'โถงหน้า', kind: 'room', status: 'visited', gridX: 0, gridY: 0 },
              { id: 'zone_b', label: 'โกดังหลัง', kind: 'room', status: 'discovered', gridX: 1, gridY: 0 },
            ],
            edges: [{ from: 'zone_a', to: 'zone_b' }],
            items: [],
          },
        },
      };
    }

    it('supports cast selection in lobby and backfills remaining cast slots with bots on start', async () => {
      const bp = makeCastBlueprint();
      // Place both fighters in the same zone so Layer 2 range check lets the clash resolve
      bp.playableCast![1] = {
        ...bp.playableCast![1],
        startingNodeId: 'zone_a',
      };
      const created = await createRoom({
        hostName: 'ผู้เล่น1',
        storyId: bp.id,
        customBlueprint: bp,
      });
      const p2 = await joinRoom(created.code, 'ผู้เล่น2');

      const afterP1 = await selectCastMember(created.code, created.playerId, 'cast_bold');
      expect(afterP1.players.find((p) => p.isSelf)?.castId).toBe('cast_bold');

      await expect(
        selectCastMember(created.code, p2.playerId, 'cast_bold')
      ).rejects.toMatchObject({ status: 409, code: 'CAST_TAKEN' });

      await selectCastMember(created.code, p2.playerId, 'cast_schemer');
      const started = await startRoom(created.code, created.playerId);
      expect(started.status).toBe('playing');
      expect(started.castAssignments).toHaveLength(3);
      expect(
        started.castAssignments?.find((a) => a.castId === 'cast_bold')?.controller
      ).toBe('human');
      expect(
        started.castAssignments?.find((a) => a.castId === 'cast_schemer')?.controller
      ).toBe('human');
      expect(
        started.castAssignments?.find((a) => a.castId === 'cast_support')?.controller
      ).toBe('bot');
    });

    it('switches stale human cast to bot after 45s and reclaims on heartbeat', () => {
      const bp = makeCastBlueprint();
      const room = {
        blueprint: bp,
        players: [
          { id: 'p1', publicId: 'pub1', name: 'A', isHost: true, joinedAt: 0, lastSeenAt: 1000 },
        ],
        castAssignments: [
          {
            castId: 'cast_bold',
            controller: 'human' as const,
            playerId: 'p1',
            playerName: 'A',
            lastHeartbeatAt: 1000,
          },
        ],
      } as unknown as MultiplayerRoom;

      expect(syncCastHeartbeats(room, 46_001, null)).toBe(true);
      expect(room.castAssignments?.[0]?.controller).toBe('bot');
      expect(room.castAssignments?.[0]?.switchedToBotAt).toBe(46_001);

      expect(syncCastHeartbeats(room, 50_000, 'p1')).toBe(true);
      expect(room.castAssignments?.[0]?.controller).toBe('human');
      expect(room.castAssignments?.[0]?.lastHeartbeatAt).toBe(50_000);
    });

    it('waits for ALL active human players before resolving once, keeps pending actions private, and gives each player a personalized turn', async () => {
      const bp = makeCastBlueprint();
      const created = await createRoom({
        hostName: 'ผู้เล่น1',
        storyId: bp.id,
        customBlueprint: bp,
      });
      const p2 = await joinRoom(created.code, 'ผู้เล่น2');
      await selectCastMember(created.code, created.playerId, 'cast_bold');
      await selectCastMember(created.code, p2.playerId, 'cast_schemer');
      await startRoom(created.code, created.playerId);

      // Player 1 submits alone (zone_a) while Player 2 (zone_b) has NOT submitted yet
      const p1First = await submitRoomAction(created.code, created.playerId, 'เปิดประตูสำรวจ', {
        nodeId: 'zone_a',
      });
      expect(p1First.autoResolved).toBe(false);
      expect(p1First.room.status).toBe('playing');
      expect(mockedGenerateNextTurn).toHaveBeenCalledTimes(0);

      // Player 2 must NOT see resolving UI or Player 1's submitted text while typing
      const p2WhileWaiting = await getRoom(created.code, p2.playerId);
      expect(p2WhileWaiting!.status).toBe('playing');
      expect(p2WhileWaiting!.pendingActionSummaries).toEqual([]);
      expect(p2WhileWaiting!.readyCount).toBe(1);

      // Mock personalized distinct responses per player
      mockedGenerateNextTurn
        .mockImplementationOnce(async (_bp, _state, _input, _ci, _pn, _sr, _ap, opts) =>
          makeTurn({
            segments: [
              {
                speaker: 'narrator',
                mood: 'whisper',
                deliveryNote: 'กระซิบ',
                text: `เสียงในหัวสำหรับ ${opts?.partyContext?.focusPlayerName}`,
                pauseMs: 300,
              },
            ],
            choices: [{ id: 'c_a', label: 'ทางขวา → โกดังหลัง' }],
          })
        )
        .mockImplementationOnce(async (_bp, _state, _input, _ci, _pn, _sr, _ap, opts) =>
          makeTurn({
            segments: [
              {
                speaker: 'narrator',
                mood: 'tense',
                deliveryNote: 'ตึงเครียด',
                text: `เสียงในหัวสำหรับ ${opts?.partyContext?.focusPlayerName}`,
                pauseMs: 300,
              },
            ],
            choices: [{ id: 'c_b', label: 'ทางซ้าย → โถงหน้า' }],
          })
        );

      // Now Player 2 submits -> synchronized round resolves for BOTH players
      const p2Submit = await submitRoomAction(created.code, p2.playerId, 'แอบฟังหลังโกดัง', {
        nodeId: 'zone_b',
      });
      expect(p2Submit.autoResolved).toBe(true);
      expect(mockedGenerateNextTurn).toHaveBeenCalledTimes(2);
      expect(mockedGenerateNextTurn.mock.calls[0]?.[7]?.partyContext?.focusZoneAnchor).toContain('โถงหน้า');
      expect(mockedGenerateNextTurn.mock.calls[1]?.[7]?.partyContext?.focusZoneAnchor).toContain('โกดังหลัง');

      const p1After = await getRoom(created.code, created.playerId);
      const p2After = await getRoom(created.code, p2.playerId);

      // Turn version bumps ONCE per synchronized round (opening scene starts at turnCount 1 -> 2)
      expect(p1After!.turnVersion).toBe(2);
      expect(p2After!.turnVersion).toBe(2);
      expect(p1After!.gameState.turnCount).toBe(2);
      expect(p2After!.gameState.turnCount).toBe(2);

      // Each player hears their own personalized inner voice & sees their own room
      expect(p1After!.currentTurn.segments[0].text).toBe('เสียงในหัวสำหรับ ผู้เล่น1');
      expect(p2After!.currentTurn.segments[0].text).toBe('เสียงในหัวสำหรับ ผู้เล่น2');
      expect(p1After!.gameState.worldState.locationLabel).toBe('โถงหน้า');
      expect(p2After!.gameState.worldState.locationLabel).toBe('โกดังหลัง');
      expect(p1After!.lastTurnActions).toEqual([{ playerName: 'ผู้เล่น1', text: 'เปิดประตูสำรวจ' }]);
      expect(p2After!.lastTurnActions).toEqual([{ playerName: 'ผู้เล่น2', text: 'แอบฟังหลังโกดัง' }]);
    });

    it('resolves 3-Way Counter-Play PvP clashes and enforces 15s timeout fallback', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-24T00:00:00Z'));

      const bp = makeCastBlueprint();
      // Place both fighters in the same zone so Layer 2 range check lets the clash resolve
      bp.playableCast![1] = {
        ...bp.playableCast![1],
        startingNodeId: 'zone_a',
      };
      const created = await createRoom({
        hostName: 'บอสคนจริง',
        storyId: bp.id,
        customBlueprint: bp,
      });
      const p2 = await joinRoom(created.code, 'ก้องคนจริง');
      await selectCastMember(created.code, created.playerId, 'cast_bold');
      await selectCastMember(created.code, p2.playerId, 'cast_schemer');
      await startRoom(created.code, created.playerId);

      const opened = await openPvpClash(created.code, created.playerId, {
        nodeId: 'zone_a',
        participants: ['cast_bold', 'cast_schemer'],
        clashId: 'clash-1',
      });
      expect(opened.room.activeClashes?.['clash-1']).toBeDefined();

      const afterA = await submitClashAction(created.code, created.playerId, {
        clashId: 'clash-1',
        stance: 'rush',
        actionText: 'พุ่งเข้าใส่',
      });
      expect(afterA.resolved).toBe(false);

      // Advance past 15s deadline -> cast_schemer defaults to archetype stance ('trap') which beats 'rush'
      vi.advanceTimersByTime(16_000);
      const afterTimeout = await submitClashAction(created.code, created.playerId, {
        clashId: 'clash-1',
        stance: 'rush',
        actionText: 'พุ่งซ้ำ',
      });
      expect(afterTimeout.resolved).toBe(true);
      expect(afterTimeout.verdict?.winnerCastId).toBe('cast_schemer');
      expect(afterTimeout.verdict?.loserCastId).toBe('cast_bold');
      expect(afterTimeout.verdict?.loserPenalty).toBe('stun_1_turn');
      expect(afterTimeout.room.activeClashes?.['clash-1']).toBeUndefined();
    });

    it('enforces NPC maxTurns cap via recordNpcTurnUsage', () => {
      const bp = makeCastBlueprint();
      const room = {
        blueprint: bp,
        npcTurnsUsed: {},
      } as unknown as MultiplayerRoom;

      expect(recordNpcTurnUsage(room, 'npc_trader')).toEqual({
        allowed: true,
        turnsUsed: 1,
        maxTurns: 2,
      });
      expect(recordNpcTurnUsage(room, 'npc_trader')).toEqual({
        allowed: true,
        turnsUsed: 2,
        maxTurns: 2,
      });
      expect(recordNpcTurnUsage(room, 'npc_trader')).toEqual({
        allowed: false,
        turnsUsed: 2,
        maxTurns: 2,
      });
    });
  });

  describe('innerVoiceMode private zone isolation & per-player HP', () => {
    function makeInnerVoiceBlueprint(): StoryBlueprint {
      return {
        ...CLUBROOM_404_BLUEPRINT,
        id: 'ward-zero-test',
        title: 'Ward Zero Test',
        innerVoiceMode: true,
        initialWorldState: {
          ...CLUBROOM_404_BLUEPRINT.initialWorldState,
          maxHp: 100,
          sceneMap: {
            currentNodeId: 'zone_a',
            nodes: [
              { id: 'zone_a', label: 'โถง A', kind: 'room', status: 'visited', gridX: 0, gridY: 0 },
              { id: 'zone_b', label: 'ห้อง B', kind: 'room', status: 'discovered', gridX: 1, gridY: 0 },
            ],
            edges: [{ from: 'zone_a', to: 'zone_b' }],
            items: [],
          },
        },
        playableCast: [
          {
            id: 'cast_a',
            name: 'เอก',
            title: 'ผู้รอดชีวิต A',
            personality: 'ระวังตัว',
            archetype: 'cautious',
            startingNodeId: 'zone_a',
            startingItems: [],
            startingHp: 90,
            skill: { id: 's1', title: 'สังเกต', bonusHint: '+1', keywords: ['ตรวจ'] },
          },
          {
            id: 'cast_b',
            name: 'บี',
            title: 'ผู้รอดชีวิต B',
            personality: 'ใจกล้า',
            archetype: 'bold',
            startingNodeId: 'zone_b',
            startingItems: [],
            startingHp: 100,
            skill: { id: 's2', title: 'ลุย', bonusHint: '+1', keywords: ['วิ่ง'] },
          },
          {
            id: 'cast_a2',
            name: 'ซี',
            title: 'ผู้รอดชีวิต C',
            personality: 'วางแผน',
            archetype: 'planner',
            startingNodeId: 'zone_a',
            startingItems: [],
            skill: { id: 's3', title: 'วางแผน', bonusHint: '+1', keywords: ['แผน'] },
          },
        ],
      };
    }

    it('isolates currentTurn, transcript, locationLabel, and playerPositions per player/zone when innerVoiceMode is true', async () => {
      const bp = makeInnerVoiceBlueprint();
      const bpRoom = await createRoom({
        hostName: 'Alice',
        storyId: bp.id,
        customBlueprint: bp,
      });
      const bpP2 = await joinRoom(bpRoom.code, 'Bob');
      const bpP3 = await joinRoom(bpRoom.code, 'Carol');
      await selectCastMember(bpRoom.code, bpRoom.playerId, 'cast_a');
      await selectCastMember(bpRoom.code, bpP2.playerId, 'cast_b');
      await selectCastMember(bpRoom.code, bpP3.playerId, 'cast_a2');
      await startRoom(bpRoom.code, bpRoom.playerId);

      mockedGenerateNextTurn.mockImplementation(async (_bp, _state, _input, _ci, _pn, _sr, _ap, opts) => {
        const focus = opts?.partyContext?.focusPlayerName;
        if (focus === 'Bob') {
          return makeTurn({
            segments: [
              {
                speaker: 'narrator',
                mood: 'whisper',
                deliveryNote: 'กระซิบ',
                text: 'เสียงลับในห้อง B เท่านั้น',
                pauseMs: 400,
              },
            ],
            hpDeltaByPlayer: { Bob: -30 },
          });
        }
        return makeTurn({
          segments: [
            {
              speaker: 'narrator',
              mood: 'tense',
              deliveryNote: 'ระแวง',
              text: `เสียงในหัวของ ${focus} ในโถง A`,
              pauseMs: 300,
            },
          ],
        });
      });

      // Synchronized round: Bob submitting alone does NOT auto-resolve yet
      const bobSubmit = await submitRoomAction(bpRoom.code, bpP2.playerId, 'แอบส่องประตูห้อง B', {
        nodeId: 'zone_b',
      });
      expect(bobSubmit.autoResolved).toBe(false);
      await submitRoomAction(bpRoom.code, bpRoom.playerId, 'สำรวจโถง A', {
        nodeId: 'zone_a',
      });
      const carolSubmit = await submitRoomAction(bpRoom.code, bpP3.playerId, 'เช็กประตูข้างหลัง', {
        nodeId: 'zone_a',
      });
      expect(carolSubmit.autoResolved).toBe(true);
      expect(mockedGenerateNextTurn).toHaveBeenCalledTimes(3);

      const bobCall = mockedGenerateNextTurn.mock.calls.find(
        (c) => c[7]?.partyContext?.focusPlayerName === 'Bob'
      );
      expect(bobCall?.[1]?.worldState.location).toBe('zone_b');
      expect(bobCall?.[1]?.worldState.locationLabel).toBe('ห้อง B');
      expect(bobCall?.[1]?.worldState.sceneMap?.currentNodeId).toBe('zone_b');

      const bobView = await getRoom(bpRoom.code, bpP2.playerId);
      const aliceView = await getRoom(bpRoom.code, bpRoom.playerId);
      const carolView = await getRoom(bpRoom.code, bpP3.playerId);

      // Bob sees zone_b's private inner voice turn & version bump
      expect(bobView!.selfZoneNodeId).toBe('zone_b');
      expect(bobView!.selfTurnVersion).toBe(2);
      expect(bobView!.currentTurn.segments[0].text).toBe('เสียงลับในห้อง B เท่านั้น');
      expect(bobView!.transcript.some((e) => e.text === 'เสียงลับในห้อง B เท่านั้น')).toBe(true);
      expect(bobView!.selfHp).toBe(70);
      expect(bobView!.selfAlive).toBe(true);

      // Alice & Carol (even in the same zone_a!) each get their own distinct inner voice
      expect(aliceView!.selfZoneNodeId).toBe('zone_a');
      expect(aliceView!.selfTurnVersion).toBe(2);
      expect(aliceView!.currentTurn.segments[0].text).toBe('เสียงในหัวของ Alice ในโถง A');
      expect(carolView!.currentTurn.segments[0].text).toBe('เสียงในหัวของ Carol ในโถง A');
      expect(aliceView!.transcript.some((e) => e.text === 'เสียงลับในห้อง B เท่านั้น')).toBe(false);
      expect(aliceView!.selfHp).toBe(90);

      // Fog of War: Alice sees Alice & Carol (same zone_a) but NOT Bob (zone_b)
      const aliceVisiblePositions = aliceView!.gameState.worldState.sceneMap?.playerPositions ?? {};
      expect(aliceVisiblePositions['Alice']).toBe('zone_a');
      expect(aliceVisiblePositions['Carol']).toBe('zone_a');
      expect(aliceVisiblePositions['Bob']).toBeUndefined();

      const bobVisiblePositions = bobView!.gameState.worldState.sceneMap?.playerPositions ?? {};
      expect(bobVisiblePositions['Bob']).toBe('zone_b');
      expect(bobVisiblePositions['Alice']).toBeUndefined();
      expect(bobVisiblePositions['Carol']).toBeUndefined();
      mockedGenerateNextTurn.mockReset();
    });

    it('initializes playerHp from startingHp ?? 100, clamps single-turn damage to -40, and sets selfAlive false at 0', async () => {
      const bp = makeInnerVoiceBlueprint();
      const bpRoom = await createRoom({
        hostName: 'Alice',
        storyId: bp.id,
        customBlueprint: bp,
      });
      const bpP2 = await joinRoom(bpRoom.code, 'Bob');
      await selectCastMember(bpRoom.code, bpRoom.playerId, 'cast_a'); // startingHp: 90
      await selectCastMember(bpRoom.code, bpP2.playerId, 'cast_b'); // startingHp: 100
      await startRoom(bpRoom.code, bpRoom.playerId);

      // Attempt lethal one-shot (-999) from 100 HP -> clamped to -40 -> HP 60
      mockedGenerateNextTurn.mockImplementation(async (_bp, _state, _input, _ci, _pn, _sr, _ap, opts) =>
        opts?.partyContext?.focusPlayerName === 'Bob'
          ? makeTurn({ hpDeltaByPlayer: { Bob: -999 } })
          : makeTurn()
      );
      await submitRoomAction(bpRoom.code, bpRoom.playerId, 'รอฟังเสียง', { nodeId: 'zone_a' });
      await submitRoomAction(bpRoom.code, bpP2.playerId, 'ชนกับดัก', { nodeId: 'zone_b' });
      let bobView = await getRoom(bpRoom.code, bpP2.playerId);
      expect(bobView!.selfHp).toBe(60);
      expect(bobView!.selfMaxHp).toBe(100);
      expect(bobView!.selfAlive).toBe(true);

      // Second hit -40 -> HP 20
      mockedGenerateNextTurn.mockImplementation(async (_bp, _state, _input, _ci, _pn, _sr, _ap, opts) =>
        opts?.partyContext?.focusPlayerName === 'Bob'
          ? makeTurn({ hpDeltaByPlayer: { Bob: -40 } })
          : makeTurn()
      );
      await submitRoomAction(bpRoom.code, bpRoom.playerId, 'รอฟังเสียง', { nodeId: 'zone_a' });
      await submitRoomAction(bpRoom.code, bpP2.playerId, 'โดนซ้ำ', { nodeId: 'zone_b' });
      bobView = await getRoom(bpRoom.code, bpP2.playerId);
      expect(bobView!.selfHp).toBe(20);
      expect(bobView!.selfAlive).toBe(true);

      // Third hit -40 -> HP clamped at 0 -> selfAlive: false
      mockedGenerateNextTurn.mockImplementation(async (_bp, _state, _input, _ci, _pn, _sr, _ap, opts) =>
        opts?.partyContext?.focusPlayerName === 'Bob'
          ? makeTurn({ hpDeltaByPlayer: { Bob: -40 } })
          : makeTurn()
      );
      await submitRoomAction(bpRoom.code, bpRoom.playerId, 'รอฟังเสียง', { nodeId: 'zone_a' });
      await submitRoomAction(bpRoom.code, bpP2.playerId, 'โดนปิดฉาก', { nodeId: 'zone_b' });
      bobView = await getRoom(bpRoom.code, bpP2.playerId);
      expect(bobView!.selfHp).toBe(0);
      expect(bobView!.selfAlive).toBe(false);
      mockedGenerateNextTurn.mockReset();
    });

    it('treats late toggleRoomReady, startRoom, and duplicate selectCastMember as idempotent when room is already playing', async () => {
      const bp = makeInnerVoiceBlueprint();
      const bpRoom = await createRoom({
        hostName: 'Alice',
        storyId: bp.id,
        customBlueprint: bp,
      });
      const bpP2 = await joinRoom(bpRoom.code, 'Bob');
      await selectCastMember(bpRoom.code, bpRoom.playerId, 'cast_a');
      await selectCastMember(bpRoom.code, bpP2.playerId, 'cast_b');

      // Both players ready -> auto-start transitions room to 'playing'
      await toggleRoomReady(bpRoom.code, bpRoom.playerId);
      const started = await toggleRoomReady(bpRoom.code, bpP2.playerId);
      expect(started.status).toBe('playing');

      // Late/concurrent ready, start, and same-cast select must NOT throw 409
      const lateReady = await toggleRoomReady(bpRoom.code, bpRoom.playerId);
      expect(lateReady.status).toBe('playing');
      const lateStart = await startRoom(bpRoom.code, bpRoom.playerId);
      expect(lateStart.status).toBe('playing');
      const lateSameCast = await selectCastMember(bpRoom.code, bpRoom.playerId, 'cast_a');
      expect(lateSameCast.status).toBe('playing');

      // Switching to a different cast after start still throws 409
      await expect(
        selectCastMember(bpRoom.code, bpRoom.playerId, 'cast_a2')
      ).rejects.toMatchObject({ status: 409, code: 'ROOM_ALREADY_STARTED' });

      // Non-member still throws 403
      await expect(
        toggleRoomReady(bpRoom.code, 'nonexistent-player-id')
      ).rejects.toMatchObject({ status: 403, code: 'NOT_IN_ROOM' });
    });
  });
});
