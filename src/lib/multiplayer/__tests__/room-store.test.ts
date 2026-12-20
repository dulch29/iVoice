import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DirectorTurnResponse } from '@/stories/types';

vi.mock('@/lib/ai/director', () => ({
  generateNextTurn: vi.fn(),
}));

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
  rematchRoom,
  resetRoomStoreForTests,
  resolveRoomTurn,
  RoomError,
  type RoomStorageAdapter,
  type RoomStorageRecord,
  setRoomStorageAdapterForTests,
  startRoom,
  submitRoomAction,
  toggleRoomReady,
} from '../room-store';
import type { MultiplayerRoom } from '../types';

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

      expect(mockedGenerateNextTurn).toHaveBeenCalledTimes(1);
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
      expect(mockedGenerateNextTurn).toHaveBeenCalledTimes(1);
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

      expect(mockedGenerateNextTurn).toHaveBeenCalledTimes(1);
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
      mockedGenerateNextTurn.mockResolvedValueOnce({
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
      const secondCallArgs = mockedGenerateNextTurn.mock.calls[1];
      expect(secondCallArgs[7]?.partyContext?.showrunnerNote).toBe(
        'นัดต่อไปให้เพื่อนซุ่มดูห้องเก็บของ'
      );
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
});
