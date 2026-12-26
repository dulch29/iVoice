import { randomBytes, randomInt } from 'node:crypto';
import {
  BlobNotFoundError,
  BlobPreconditionFailedError,
  del as blobDel,
  get as blobGet,
  head as blobHead,
  put as blobPut,
} from '@vercel/blob';
import {
  applyPlayerHpDeltas,
  DEFAULT_MAX_HP,
  generateNextTurn,
} from '@/lib/ai/director';
import { generateShowrunnerNote } from '@/lib/ai/showrunner';
import { defaultStanceFor } from '@/lib/story/action-normalizer';
import { advanceBotCastMembers } from '@/lib/story/bot-simulator';
import { assignPartySkills } from '@/lib/story/game-mechanics';
import { resolvePvpClash } from '@/lib/story/pvp-engine';
import { describeNodeSpatialAnchor } from '@/lib/story/scene-map';
import { getStoryById, isCasualTheme } from '@/stories/registry';
import { applyTurnToGameState, createGameState } from '@/stories/state';
import type {
  BotArchetype,
  CastAssignment,
  DirectorTurnResponse,
  GameState,
  PartySkill,
  PvpClashState,
  PvpStance,
  PvpVerdict,
  SpeakerId,
  StoryBlueprint,
} from '@/stories/types';
import type {
  ActionTimelineEntry,
  MultiplayerRoom,
  PendingAction,
  PlayerSecretRole,
  RevealedPlayerRole,
  RoomActionSummary,
  RoomPlayer,
  RoomPublicView,
  RoomTranscriptEntry,
  VoteVerdict,
} from './types';

// Excludes ambiguous characters 0/O and 1/I
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LENGTH = 4;
const ROOM_CODE_REGEX = /^[A-Z0-9]{4}$/;
export const MAX_PLAYERS_PER_ROOM = 12;
const MAX_CONCURRENT_ROOMS = 200;
const DEFAULT_ROOM_TTL_MINUTES = 45;
const REDIS_KEY_PREFIX = 'ivoice:room:';
const BLOB_KEY_PREFIX = 'ivoice-rooms/';
const BLOB_DEGRADED_COOLDOWN_MS = 10 * 60_000;
const RESOLVING_STALE_MS = 45_000;
const HOST_STALE_MS = 45_000;
export const PVP_CLASH_TIMEOUT_MS = 15_000;
const HEARTBEAT_THROTTLE_MS = 10_000;
const MAX_CAS_RETRIES = 8;
const MAX_HISTORY_ENTRIES = 50;
const MAX_TRANSCRIPT_ENTRIES = 80;

const REDIS_CAS_LUA = `
local cur = redis.call('GET', KEYS[1])
if not cur then return 0 end
local ok, decoded = pcall(cjson.decode, cur)
if not ok or type(decoded) ~= 'table' then return 0 end
local ver = tonumber(decoded['roomVersion'] or 0)
if ver ~= tonumber(ARGV[1]) then return 0 end
redis.call('SET', KEYS[1], ARGV[2], 'EX', tonumber(ARGV[3]))
return 1
`;

export type RoomStorageMode = 'redis' | 'blob' | 'memory';

export interface RoomStorageRecord {
  room: MultiplayerRoom;
  etag?: string;
}

export interface RoomStorageAdapter {
  readonly mode: RoomStorageMode;
  get(code: string): Promise<RoomStorageRecord | null>;
  has?(code: string): Promise<boolean>;
  create(room: MultiplayerRoom, ttlMs: number): Promise<boolean>;
  updateCas(
    room: MultiplayerRoom,
    expectedVersion: number,
    ttlMs: number,
    expectedEtag?: string
  ): Promise<boolean>;
  delete(code: string): Promise<void>;
}

function getRoomTtlMs(): number {
  const raw = process.env.IVOICE_ROOM_TTL_MINUTES?.trim();
  const parsed = raw ? Number.parseFloat(raw) : Number.NaN;
  const minutes =
    Number.isFinite(parsed) && parsed >= 1 && parsed <= 180
      ? parsed
      : DEFAULT_ROOM_TTL_MINUTES;
  return Math.round(minutes * 60_000);
}

function getRedisConfig(): { url: string; token: string } | null {
  const url = (
    process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL
  )?.trim();
  const token = (
    process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN
  )?.trim();
  if (!url || !token) return null;
  return { url: url.replace(/\/+$/, ''), token };
}

function isBlobDegraded(now = Date.now()): boolean {
  return (globalForRooms.__ivoiceBlobDegradedUntil ?? 0) > now;
}

function isBlobUnavailableError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return /suspended|quota|limit|forbidden|unauthorized|access denied/i.test(
    error.message
  );
}

function markBlobDegraded(error: unknown): void {
  const now = Date.now();
  const alreadyDegraded = isBlobDegraded(now);
  globalForRooms.__ivoiceBlobDegradedUntil = now + BLOB_DEGRADED_COOLDOWN_MS;
  if (!alreadyDegraded) {
    console.warn(
      '[iVoice Multiplayer] Vercel Blob unavailable — falling back to in-memory room store for 10m:',
      error instanceof Error ? error.message : String(error)
    );
  }
}

function hasBlobStorage(): boolean {
  if (isBlobDegraded()) return false;
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN?.trim());
}

function blobPathForRoom(code: string): string {
  return `${BLOB_KEY_PREFIX}${code}.json`;
}

async function redisCommand<T = unknown>(
  config: { url: string; token: string },
  command: string[]
): Promise<T> {
  const res = await fetch(config.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(command),
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`Redis REST error (${res.status})`);
  }
  const payload = (await res.json()) as { result?: T; error?: string };
  if (payload.error) {
    throw new Error(`Redis command failed: ${payload.error}`);
  }
  return payload.result as T;
}

export class RoomError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'RoomError';
    this.status = status;
    this.code = code;
  }
}

const globalForRooms = globalThis as typeof globalThis & {
  __ivoiceRooms?: Map<string, MultiplayerRoom>;
  __ivoiceWarnedNoStore?: boolean;
  __ivoiceTestRoomAdapter?: RoomStorageAdapter | null;
  __ivoiceBlobDegradedUntil?: number;
};

const roomStore: Map<string, MultiplayerRoom> =
  globalForRooms.__ivoiceRooms ?? new Map<string, MultiplayerRoom>();
globalForRooms.__ivoiceRooms = roomStore;

export function setRoomStorageAdapterForTests(
  adapter: RoomStorageAdapter | null
): void {
  globalForRooms.__ivoiceTestRoomAdapter = adapter;
}

export function resetRoomStoreForTests(): void {
  roomStore.clear();
  globalForRooms.__ivoiceTestRoomAdapter = null;
  globalForRooms.__ivoiceBlobDegradedUntil = 0;
}

function warnIfVercelWithoutSharedStore(): void {
  if (
    process.env.VERCEL &&
    !getRedisConfig() &&
    !hasBlobStorage() &&
    !globalForRooms.__ivoiceWarnedNoStore
  ) {
    globalForRooms.__ivoiceWarnedNoStore = true;
    console.warn(
      '[iVoice Multiplayer] Running on Vercel without shared storage (UPSTASH_REDIS_REST_URL / BLOB_READ_WRITE_TOKEN). In-memory rooms will not persist across serverless instances.'
    );
  }
}

function pruneExpiredMemoryRooms(now: number): void {
  const ttlMs = getRoomTtlMs();
  for (const [code, room] of roomStore.entries()) {
    if (now - room.updatedAt > ttlMs) {
      roomStore.delete(code);
    }
  }
  if (roomStore.size > MAX_CONCURRENT_ROOMS) {
    const oldest = [...roomStore.values()].sort(
      (a, b) => a.updatedAt - b.updatedAt
    );
    const excess = roomStore.size - MAX_CONCURRENT_ROOMS;
    for (let i = 0; i < excess; i += 1) {
      roomStore.delete(oldest[i].code);
    }
  }
}

function createMemoryAdapter(): RoomStorageAdapter {
  return {
    mode: 'memory',
    async get(code: string): Promise<RoomStorageRecord | null> {
      warnIfVercelWithoutSharedStore();
      pruneExpiredMemoryRooms(Date.now());
      const existing = roomStore.get(code);
      if (!existing) return null;
      const cloned = structuredClone(existing);
      return { room: cloned, etag: String(cloned.roomVersion ?? 0) };
    },
    async has(code: string): Promise<boolean> {
      pruneExpiredMemoryRooms(Date.now());
      return roomStore.has(code);
    },
    async create(room: MultiplayerRoom): Promise<boolean> {
      warnIfVercelWithoutSharedStore();
      pruneExpiredMemoryRooms(Date.now());
      if (roomStore.has(room.code)) return false;
      roomStore.set(room.code, structuredClone(room));
      return true;
    },
    async updateCas(
      room: MultiplayerRoom,
      expectedVersion: number
    ): Promise<boolean> {
      warnIfVercelWithoutSharedStore();
      pruneExpiredMemoryRooms(Date.now());
      const existing = roomStore.get(room.code);
      if (!existing || (existing.roomVersion ?? 0) !== expectedVersion) {
        return false;
      }
      roomStore.set(room.code, structuredClone(room));
      return true;
    },
    async delete(code: string): Promise<void> {
      roomStore.delete(code);
    },
  };
}

function createRedisAdapter(config: {
  url: string;
  token: string;
}): RoomStorageAdapter {
  return {
    mode: 'redis',
    async get(code: string): Promise<RoomStorageRecord | null> {
      const raw = await redisCommand<string | null>(config, [
        'GET',
        `${REDIS_KEY_PREFIX}${code}`,
      ]);
      if (!raw) return null;
      try {
        const room = JSON.parse(raw) as MultiplayerRoom;
        if (Date.now() - room.updatedAt > getRoomTtlMs()) {
          void this.delete(code).catch(() => {});
          return null;
        }
        return { room };
      } catch {
        return null;
      }
    },
    async has(code: string): Promise<boolean> {
      const exists = await redisCommand<number>(config, [
        'EXISTS',
        `${REDIS_KEY_PREFIX}${code}`,
      ]);
      return exists > 0;
    },
    async create(room: MultiplayerRoom, ttlMs: number): Promise<boolean> {
      const ttlSec = Math.max(60, Math.ceil(ttlMs / 1000));
      const res = await redisCommand<string | null>(config, [
        'SET',
        `${REDIS_KEY_PREFIX}${room.code}`,
        JSON.stringify(room),
        'EX',
        String(ttlSec),
        'NX',
      ]);
      return res === 'OK';
    },
    async updateCas(
      room: MultiplayerRoom,
      expectedVersion: number,
      ttlMs: number
    ): Promise<boolean> {
      const ttlSec = Math.max(60, Math.ceil(ttlMs / 1000));
      const res = await redisCommand<number>(config, [
        'EVAL',
        REDIS_CAS_LUA,
        '1',
        `${REDIS_KEY_PREFIX}${room.code}`,
        String(expectedVersion),
        JSON.stringify(room),
        String(ttlSec),
      ]);
      return Number(res) === 1;
    },
    async delete(code: string): Promise<void> {
      await redisCommand(config, ['DEL', `${REDIS_KEY_PREFIX}${code}`]);
    },
  };
}

function createBlobAdapter(): RoomStorageAdapter {
  const fallback = createMemoryAdapter();
  return {
    mode: 'blob',
    async get(code: string): Promise<RoomStorageRecord | null> {
      try {
        const result = await blobGet(blobPathForRoom(code), {
          access: 'private',
          useCache: false,
        });
        if (!result || result.statusCode !== 200 || !result.stream) {
          return null;
        }
        const raw = await new Response(result.stream).text();
        const room = JSON.parse(raw) as MultiplayerRoom;
        if (Date.now() - room.updatedAt > getRoomTtlMs()) {
          void this.delete(code).catch(() => {});
          return null;
        }
        const rawEtag = result.blob.etag?.trim();
        // HTTP GET through Vercel Edge/gzip can return a weak ETag (W/"...")
        // that fails S3 x-if-match precondition checks on put().
        const strongEtag =
          rawEtag && !/^W\//i.test(rawEtag) ? rawEtag : undefined;
        return { room, etag: strongEtag };
      } catch (error) {
        if (error instanceof BlobNotFoundError) {
          return null;
        }
        if (isBlobUnavailableError(error)) {
          markBlobDegraded(error);
          return fallback.get(code);
        }
        throw error;
      }
    },
    async has(code: string): Promise<boolean> {
      try {
        const meta = await blobHead(blobPathForRoom(code));
        if (Date.now() - meta.uploadedAt.getTime() > getRoomTtlMs()) {
          void this.delete(code).catch(() => {});
          return false;
        }
        return true;
      } catch (error) {
        if (error instanceof BlobNotFoundError) {
          return false;
        }
        if (isBlobUnavailableError(error)) {
          markBlobDegraded(error);
          return fallback.has ? fallback.has(code) : false;
        }
        throw error;
      }
    },
    async create(room: MultiplayerRoom, ttlMs: number): Promise<boolean> {
      try {
        await blobPut(blobPathForRoom(room.code), JSON.stringify(room), {
          access: 'private',
          addRandomSuffix: false,
          allowOverwrite: false,
          contentType: 'application/json',
        });
        return true;
      } catch (error) {
        if (
          error instanceof BlobPreconditionFailedError ||
          (error instanceof Error &&
            /already exists|overwrite/i.test(error.message))
        ) {
          return false;
        }
        if (isBlobUnavailableError(error)) {
          markBlobDegraded(error);
          return fallback.create(room, ttlMs);
        }
        throw error;
      }
    },
    async updateCas(
      room: MultiplayerRoom,
      expectedVersion: number,
      ttlMs: number,
      expectedEtag?: string
    ): Promise<boolean> {
      const path = blobPathForRoom(room.code);
      const body = JSON.stringify(room);
      try {
        await blobPut(path, body, {
          access: 'private',
          addRandomSuffix: false,
          allowOverwrite: true,
          ...(expectedEtag ? { ifMatch: expectedEtag } : {}),
          contentType: 'application/json',
        });
        return true;
      } catch (error) {
        if (isBlobUnavailableError(error)) {
          markBlobDegraded(error);
          return fallback.updateCas(room, expectedVersion, ttlMs, expectedEtag);
        }
        if (!(error instanceof BlobPreconditionFailedError)) {
          throw error;
        }
        // Re-check stored roomVersion to distinguish a real concurrent write
        // from a Vercel Blob ETag format/weak-ETag mismatch on private blobs.
        const latest = await this.get(room.code);
        if (!latest || (latest.room.roomVersion ?? 0) !== expectedVersion) {
          return false;
        }
        await blobPut(path, body, {
          access: 'private',
          addRandomSuffix: false,
          allowOverwrite: true,
          contentType: 'application/json',
        });
        return true;
      }
    },
    async delete(code: string): Promise<void> {
      try {
        await blobDel(blobPathForRoom(code));
      } catch (error) {
        if (isBlobUnavailableError(error)) {
          markBlobDegraded(error);
          await fallback.delete(code);
        }
        // ignore if already deleted
      }
    },
  };
}

function getStorageAdapter(): RoomStorageAdapter {
  if (globalForRooms.__ivoiceTestRoomAdapter) {
    return globalForRooms.__ivoiceTestRoomAdapter;
  }
  const redis = getRedisConfig();
  if (redis) return createRedisAdapter(redis);
  if (hasBlobStorage()) return createBlobAdapter();
  return createMemoryAdapter();
}

export function getRoomStorageMode(): RoomStorageMode {
  return getStorageAdapter().mode;
}

function normalizeLoadedRoom(room: MultiplayerRoom, now: number): MultiplayerRoom {
  if (typeof room.roomVersion !== 'number' || !Number.isFinite(room.roomVersion)) {
    room.roomVersion = 1;
  }
  // Auto-recover if a previous serverless invocation timed out mid-resolve
  if (room.status === 'resolving' && now - room.updatedAt > RESOLVING_STALE_MS) {
    room.status = 'playing';
  }
  return room;
}

async function sleepJitterMs(attempt: number): Promise<void> {
  const base = 10 * (attempt + 1);
  const jitter = randomInt(20);
  await new Promise((resolve) => setTimeout(resolve, base + jitter));
}

async function mutateRoom<T>(
  rawCode: string,
  mutator: (room: MultiplayerRoom) => { save: boolean; delete?: boolean; result: T }
): Promise<T> {
  const code = normalizeRoomCode(rawCode);
  const adapter = getStorageAdapter();
  const ttlMs = getRoomTtlMs();

  for (let attempt = 0; attempt <= MAX_CAS_RETRIES; attempt += 1) {
    const record = await adapter.get(code);
    if (!record) {
      throw new RoomError(404, 'ROOM_NOT_FOUND', 'ไม่พบห้องนี้ หรือห้องหมดอายุแล้ว');
    }

    const room = normalizeLoadedRoom(record.room, Date.now());
    const expectedVersion = room.roomVersion;
    const outcome = mutator(room);

    if (outcome.delete) {
      await adapter.delete(code);
      return outcome.result;
    }

    if (!outcome.save) {
      return outcome.result;
    }

    room.roomVersion = expectedVersion + 1;
    const ok = await adapter.updateCas(room, expectedVersion, ttlMs, record.etag);
    if (ok) {
      return outcome.result;
    }

    if (attempt < MAX_CAS_RETRIES) {
      await sleepJitterMs(attempt);
    }
  }

  throw new RoomError(
    409,
    'ROOM_CONFLICT',
    'มีผู้เล่นหลายคนอัปเดตห้องพร้อมกัน กรุณาลองอีกครั้ง'
  );
}

export function normalizeRoomCode(raw: string): string {
  const cleaned = raw.trim().toUpperCase();
  if (!ROOM_CODE_REGEX.test(cleaned)) {
    throw new RoomError(
      400,
      'INVALID_CODE',
      'รหัสห้องต้องเป็นตัวอักษรภาษาอังกฤษหรือตัวเลข 4 ตัว'
    );
  }
  return cleaned;
}

// Zero-width / invisible / control characters would otherwise allow blank-looking names
const INVISIBLE_NAME_CHARS =
  /[\u0000-\u001F\u007F\u00AD\u034F\u115F\u1160\u180E\u200B-\u200F\u2028-\u202F\u2060-\u206F\u3164\uFEFF]/g;

function sanitizePlayerName(raw: string): string {
  const cleaned = raw
    .replace(INVISIBLE_NAME_CHARS, '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 24);
  if (cleaned.length < 1) {
    throw new RoomError(400, 'INVALID_NAME', 'กรุณาใส่ชื่อเล่นของคุณ');
  }
  return cleaned;
}

function generateSecretPlayerId(): string {
  return randomBytes(16).toString('hex');
}

function generatePublicPlayerId(): string {
  return randomBytes(6).toString('hex');
}

function randomRoomCode(): string {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
    code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
  }
  return code;
}

export function formatSpeakerLabel(
  blueprint: StoryBlueprint,
  speaker: SpeakerId
): string {
  if (
    speaker === 'narrator' &&
    blueprint.companionMode?.enabled &&
    blueprint.companionMode.name.trim()
  ) {
    return blueprint.companionMode.name.trim();
  }
  return blueprint.cast[speaker].name.replace(/\s*\((.+)\)$/, ' · $1');
}

function segmentsToTranscript(
  blueprint: StoryBlueprint,
  turn: DirectorTurnResponse,
  turnVersion: number
): RoomTranscriptEntry[] {
  return turn.segments.map((seg, idx) => ({
    id: `v${turnVersion}-s${idx}-${Date.now()}`,
    speakerLabel: formatSpeakerLabel(blueprint, seg.speaker),
    text: seg.text,
    turnVersion,
  }));
}

export function formatCombinedMultiplayerInput(
  actions: PendingAction[]
): string {
  if (actions.length === 1) {
    return `[${actions[0].playerName}]: "${actions[0].text}"`;
  }
  const lines = actions.map(
    (action) => `- [${action.playerName}]: "${action.text}"`
  );
  return `การกระทำของผู้เล่นทุกคนในเทิร์นนี้:\n${lines.join('\n')}`;
}

function getPendingActionSummaries(room: MultiplayerRoom): RoomActionSummary[] {
  return Object.values(room.pendingActions)
    .sort((a, b) => a.submittedAt - b.submittedAt)
    .map((a) => ({
      playerName: a.playerName,
      text: a.text,
    }));
}

function getPendingActionSummariesByZone(
  room: MultiplayerRoom
): Record<string, RoomActionSummary[]> | undefined {
  if (!room.pendingActionsByZone) return undefined;
  const result: Record<string, RoomActionSummary[]> = {};
  for (const [zoneId, actions] of Object.entries(room.pendingActionsByZone)) {
    if (!actions || actions.length === 0) continue;
    result[zoneId] = [...actions]
      .sort((a, b) => a.submittedAt - b.submittedAt)
      .map((a) => ({
        playerName: a.playerName,
        text: a.text,
      }));
  }
  return result;
}

function resolvePlayerZoneId(
  room: MultiplayerRoom,
  player: RoomPlayer,
  explicitNodeId?: string
): string {
  const explicit = explicitNodeId?.trim();
  if (explicit) return explicit;
  const sceneMap = room.gameState.worldState.sceneMap;
  if (sceneMap?.playerPositions?.[player.name]) {
    return sceneMap.playerPositions[player.name];
  }
  if (sceneMap?.currentNodeId) {
    return sceneMap.currentNodeId;
  }
  return 'global';
}

function buildCastAssignmentsForStart(
  room: MultiplayerRoom,
  now: number
): CastAssignment[] {
  const playableCast = room.blueprint.playableCast;
  if (!playableCast || playableCast.length === 0) {
    return [];
  }

  const validCastIds = new Set(playableCast.map((c) => c.id));
  const selectedByPlayerId = new Map<string, string>();
  const takenCastIds = new Set<string>();

  for (const existing of room.castAssignments ?? []) {
    if (
      existing.controller === 'human' &&
      existing.playerId &&
      validCastIds.has(existing.castId) &&
      !takenCastIds.has(existing.castId) &&
      room.players.some((p) => p.id === existing.playerId)
    ) {
      selectedByPlayerId.set(existing.playerId, existing.castId);
      takenCastIds.add(existing.castId);
    }
  }

  for (const player of room.players) {
    if (selectedByPlayerId.has(player.id)) continue;
    const freeCast = playableCast.find((c) => !takenCastIds.has(c.id));
    if (freeCast) {
      selectedByPlayerId.set(player.id, freeCast.id);
      takenCastIds.add(freeCast.id);
    }
  }

  return playableCast.map((member) => {
    const humanPlayer = room.players.find(
      (p) => selectedByPlayerId.get(p.id) === member.id
    );
    if (humanPlayer) {
      return {
        castId: member.id,
        controller: 'human' as const,
        playerId: humanPlayer.id,
        playerName: humanPlayer.name,
        lastHeartbeatAt: humanPlayer.lastSeenAt || now,
      };
    }
    return {
      castId: member.id,
      controller: 'bot' as const,
      playerName: member.name,
    };
  });
}

/**
 * Syncs cast assignment heartbeats:
 * - Reclaims bot-controlled cast back to human when the assigned player reconnects.
 * - Switches stale human assignments (> HOST_STALE_MS = 45s) to bot automatically.
 */
export function syncCastHeartbeats(
  room: MultiplayerRoom,
  now: number,
  activePlayerId?: string | null
): boolean {
  const assignments = room.castAssignments;
  if (!assignments || assignments.length === 0) return false;

  let changed = false;

  for (const assignment of assignments) {
    if (activePlayerId && assignment.playerId === activePlayerId) {
      if (assignment.lastHeartbeatAt !== now) {
        assignment.lastHeartbeatAt = now;
        changed = true;
      }
      if (assignment.controller === 'bot') {
        assignment.controller = 'human';
        delete assignment.switchedToBotAt;
        changed = true;
      }
      continue;
    }

    if (assignment.controller === 'human' && assignment.playerId) {
      const matchedPlayer = room.players.find(
        (p) => p.id === assignment.playerId
      );
      const lastBeat =
        assignment.lastHeartbeatAt ?? matchedPlayer?.lastSeenAt ?? 0;
      if (now - lastBeat > HOST_STALE_MS) {
        assignment.controller = 'bot';
        assignment.switchedToBotAt = now;
        changed = true;
      }
    }
  }

  return changed;
}

export function recordNpcTurnUsage(
  room: MultiplayerRoom,
  npcId: string
): { allowed: boolean; turnsUsed: number; maxTurns: number } {
  const npc = room.blueprint.npcs?.find((n) => n.id === npcId);
  const maxTurns = npc?.maxTurns ?? 1;
  const usedMap = (room.npcTurnsUsed ??= {});
  const current = usedMap[npcId] ?? 0;
  if (current >= maxTurns) {
    return { allowed: false, turnsUsed: current, maxTurns };
  }
  const next = current + 1;
  usedMap[npcId] = next;
  return { allowed: true, turnsUsed: next, maxTurns };
}

function transferHost(room: MultiplayerRoom, newHostId: string): void {
  room.hostId = newHostId;
  for (const player of room.players) {
    player.isHost = player.id === newHostId;
  }
}

function isHostStale(room: MultiplayerRoom, now: number): boolean {
  const host = room.players.find((p) => p.id === room.hostId);
  if (!host) return true;
  return now - host.lastSeenAt > HOST_STALE_MS;
}

export function assignSecretRoles(
  players: RoomPlayer[],
  blueprint: StoryBlueprint,
  enableSecretRoles?: boolean
): Record<string, PlayerSecretRole> {
  if (enableSecretRoles === false || players.length < 2) {
    return {};
  }

  const isCasual = isCasualTheme(blueprint.theme);
  const isSocialThriller = blueprint.theme === 'social-thriller';
  const firstClueHint = blueprint.keyClues?.[0]?.trim();

  const saboteurRole: PlayerSecretRole = isCasual
    ? {
        id: 'saboteur',
        title: 'ตัวป่วนลับ (Chaos Agent)',
        objective:
          'แอบปั่นเรื่องให้วุ่นวาย พลิกแพลงสถานการณ์ให้ฮาหรือปั่นประสาทเพื่อนแบบเนียนๆ โดยอย่าให้ทีมโหวตจับได้',
        intel:
          'แผนลับ: แกล้งช่วยเพื่อนแต่แอบโยนระเบิดความกาวหรือเบี่ยงทางเลือก — ถ้าจบเรื่องโดยเพื่อนโหวตไม่โดน คุณชนะฝั่งตัวป่วน!',
      }
    : isSocialThriller
      ? {
          id: 'saboteur',
          title: 'หนอนบ่อนไส้ (ผู้ทรยศ)',
          objective:
            'แอบปั่นความระแวง กีดกันเบาะแส หรือชิงของสำคัญหนีคนเดียวโดยอย่าให้เพื่อนจับได้',
          intel:
            'แผนลับ: เบี่ยงประเด็นจากเบาะแสหลักและป้ายสีเพื่อน — ถ้าจบเกมโดยทีมโหวตผิดคน คุณชนะฝั่งหนอน!',
        }
      : {
          id: 'saboteur',
          title: 'ผู้ถูกครอบงำ (คนทรยศลับ)',
          objective:
            'แอบชักนำเพื่อนเข้าสู่ความเสี่ยง ซ่อนความจริง หรือเอาตัวรอดคนเดียวโดยไม่ให้เพื่อนรู้ตัว',
          intel:
            'แผนลับ: ทำตัวเนียนเหมือนเพื่อนปกติ แต่แอบพาทีมออกนอกเส้นทาง — ถ้าจบเกมโดยเพื่อนจับไม่ได้ คุณชนะ!',
        };

  const saboteurIdx = randomInt(players.length);
  const survivorIndices = players
    .map((_, idx) => idx)
    .filter((idx) => idx !== saboteurIdx);
  const seerIdx =
    survivorIndices.length > 0
      ? survivorIndices[randomInt(survivorIndices.length)]
      : -1;

  const assigned: Record<string, PlayerSecretRole> = {};
  players.forEach((p, idx) => {
    if (idx === saboteurIdx) {
      assigned[p.id] = saboteurRole;
      return;
    }

    const intel =
      idx === seerIdx && firstClueHint
        ? `เบาะแสวงใน (เห็นคนเดียว): จับตาดูเรื่องนี้ไว้ — ${firstClueHint}`
        : isCasual
          ? 'ข้อมูลลับ: มีตัวป่วนลับ 1 คนแฝงตัวอยู่ในแก๊งนี้ คอยจับตาคนที่ชอบพาออกทะเลหรือชงมุกแปลกๆ'
          : 'ข้อมูลลับ: มีหนอนบ่อนไส้ 1 คนแฝงตัวในห้องนี้ คอยจับผิดคนที่ชวนเลือกทางเสี่ยงหรือเบี่ยงประเด็น';

    assigned[p.id] = isCasual
      ? {
          id: 'survivor',
          title: 'สมาชิกแก๊ง (ทีมหลัก)',
          objective:
            'ช่วยกันดำเนินเรื่องให้ไปถึงฉากจบที่ต้องการ พร้อมคอยจับพิรุธตัวป่วนลับในกลุ่ม',
          intel,
        }
      : isSocialThriller
        ? {
            id: 'survivor',
            title: 'สมาชิกทีม (ผู้เอาตัวรอด)',
            objective:
              'ช่วยกันเก็บเบาะแส จับพิรุธหนอนบ่อนไส้ในกลุ่ม และหาทางรอดไปด้วยกันก่อนหมดเวลา',
            intel,
          }
        : {
            id: 'survivor',
            title: 'ผู้รอดชีวิต (ทีมหลัก)',
            objective:
              'ช่วยกันสืบหาเบาะแส ระวังคนในกลุ่มที่ทำตัวมีพิรุธ และเอาชีวิตรอดก่อนหมดเวลา',
            intel,
          };
  });
  return assigned;
}

function computeSuspectTally(room: MultiplayerRoom): {
  countsByPublicId: Record<string, number>;
  topAccused: { publicId: string; name: string; count: number } | null;
} {
  const counts: Record<string, number> = {};
  const validPublicIds = new Set(room.players.map((p) => p.publicId));
  for (const targetPublicId of Object.values(room.suspectVotes ?? {})) {
    if (!validPublicIds.has(targetPublicId)) continue;
    counts[targetPublicId] = (counts[targetPublicId] ?? 0) + 1;
  }

  let topAccused: { publicId: string; name: string; count: number } | null = null;
  let tied = false;
  for (const player of room.players) {
    const count = counts[player.publicId] ?? 0;
    if (count <= 0) continue;
    if (!topAccused || count > topAccused.count) {
      topAccused = { publicId: player.publicId, name: player.name, count };
      tied = false;
    } else if (count === topAccused.count) {
      tied = true;
    }
  }

  return {
    countsByPublicId: counts,
    topAccused: tied ? null : topAccused,
  };
}

function buildVoteVerdict(room: MultiplayerRoom): VoteVerdict | null {
  if (!room.secretRoles || Object.keys(room.secretRoles).length === 0) {
    return null;
  }
  const saboteurPlayer = room.players.find(
    (p) => room.secretRoles?.[p.id]?.id === 'saboteur'
  );
  if (!saboteurPlayer) return null;

  const { topAccused } = computeSuspectTally(room);
  const caughtSaboteur = Boolean(
    topAccused && topAccused.publicId === saboteurPlayer.publicId
  );

  const isCasual = isCasualTheme(room.blueprint.theme);
  const roleNoun = isCasual ? 'ตัวป่วน' : 'หนอน';
  let summary: string;
  if (caughtSaboteur && topAccused) {
    summary = `จับ${roleNoun}สำเร็จ! ทีมโหวตสงสัย “${topAccused.name}” (${topAccused.count} เสียง) ตรงตัวพอดี`;
  } else if (topAccused) {
    summary = `${roleNoun}ลอยนวล! ทีมโหวตพลาดไปที่ “${topAccused.name}” — ${roleNoun}ตัวจริงคือ “${saboteurPlayer.name}”`;
  } else {
    summary = `ไม่มีใครโหวตชี้ตัวได้ชัดเจน — ${roleNoun}ตัวจริงคือ “${saboteurPlayer.name}” รอดตัวไปได้!`;
  }

  return {
    caughtSaboteur,
    topAccusedName: topAccused?.name ?? null,
    topVoteCount: topAccused?.count ?? 0,
    saboteurName: saboteurPlayer.name,
    summary,
  };
}

function toPublicView(
  room: MultiplayerRoom,
  viewerPlayerId?: string | null
): RoomPublicView {
  const self = viewerPlayerId
    ? room.players.find((p) => p.id === viewerPlayerId) ?? null
    : null;
  const selfPending = self ? room.pendingActions[self.id] : undefined;

  let selfSecretWhisper: string | null = null;
  if (self && room.secretWhisper) {
    if (room.secretWhisper.targetPublicId !== undefined) {
      if (room.secretWhisper.targetPublicId === self.publicId) {
        selfSecretWhisper = room.secretWhisper.text;
      }
    } else if (
      room.secretWhisper.targetPlayerName.trim().toLowerCase() ===
      self.name.trim().toLowerCase()
    ) {
      selfSecretWhisper = room.secretWhisper.text;
    }
  }

  const selfSecretRole: PlayerSecretRole | null =
    self && room.secretRoles?.[self.id] ? room.secretRoles[self.id] : null;
  const selfSuspectTargetId: string | null =
    self && room.suspectVotes?.[self.id] ? room.suspectVotes[self.id] : null;

  const { countsByPublicId } = computeSuspectTally(room);
  const isEnded = room.status === 'ended' || room.gameState.ended;
  const revealedRoles: RevealedPlayerRole[] | null =
    isEnded && room.secretRoles && Object.keys(room.secretRoles).length > 0
      ? room.players
          .map((p) => {
            const role = room.secretRoles?.[p.id];
            if (!role) return null;
            return {
              publicId: p.publicId,
              name: p.name,
              roleId: role.id,
              roleTitle: role.title,
            };
          })
          .filter((r): r is RevealedPlayerRole => r !== null)
      : null;

  const voteVerdict: VoteVerdict | null = isEnded ? buildVoteVerdict(room) : null;
  const actionTimeline: ActionTimelineEntry[] | null =
    isEnded && room.actionTimeline && room.actionTimeline.length > 0
      ? room.actionTimeline
      : null;

  const publicCurrentTurn: DirectorTurnResponse = { ...room.currentTurn };
  delete publicCurrentTurn.secretWhisper;

  const rawSelfZone = self ? resolvePlayerZoneId(room, self) : null;
  const selfZoneNodeId: string | null =
    rawSelfZone && rawSelfZone !== 'global' ? rawSelfZone : null;
  const maxHp = room.gameState.worldState.maxHp ?? DEFAULT_MAX_HP;
  const selfHp = self
    ? (room.playerHp?.[self.id] ?? maxHp)
    : undefined;
  const selfAlive = selfHp !== undefined ? selfHp > 0 : undefined;
  const publicPlayerHp: Record<string, number> | undefined = room.playerHp
    ? Object.fromEntries(
        room.players.map((p) => [p.publicId, room.playerHp?.[p.id] ?? maxHp])
      )
    : undefined;

  let viewerCurrentTurn: DirectorTurnResponse = publicCurrentTurn;
  let viewerTranscript: RoomTranscriptEntry[] = room.transcript;
  let viewerGameState: GameState = room.gameState;
  const selfTurnVersion: number | undefined = self
    ? room.turnVersion
    : undefined;

  if (self) {
    const personalTurn = room.playerTurns?.[self.id];
    const personalTranscript = room.playerTranscripts?.[self.id];
    if (personalTurn) {
      viewerCurrentTurn = { ...personalTurn };
      delete viewerCurrentTurn.secretWhisper;
    } else if (room.blueprint.innerVoiceMode) {
      const viewerZoneKey = rawSelfZone || 'global';
      const zoneTurn = room.zoneTurns?.[viewerZoneKey];
      if (zoneTurn) {
        viewerCurrentTurn = { ...zoneTurn };
        delete viewerCurrentTurn.secretWhisper;
      }
    }

    if (personalTranscript) {
      viewerTranscript = personalTranscript;
    } else if (room.blueprint.innerVoiceMode) {
      const viewerZoneKey = rawSelfZone || 'global';
      viewerTranscript = room.zoneTranscripts?.[viewerZoneKey] ?? [];
    }

    // Always localize minimap focus & locationLabel to this player's own room
    const sceneMap = room.gameState.worldState.sceneMap;
    if (sceneMap && rawSelfZone) {
      const viewerZoneKey = rawSelfZone;
      const viewerNode = sceneMap.nodes.find((n) => n.id === viewerZoneKey);
      let nextPositions = sceneMap.playerPositions;
      if (room.blueprint.innerVoiceMode && sceneMap.playerPositions) {
        const filteredPositions: Record<string, string> = {};
        for (const [key, nodeId] of Object.entries(sceneMap.playerPositions)) {
          if (nodeId === viewerZoneKey) {
            filteredPositions[key] = nodeId;
          }
        }
        nextPositions = filteredPositions;
      }
      viewerGameState = {
        ...room.gameState,
        worldState: {
          ...room.gameState.worldState,
          ...(viewerNode ? { location: viewerNode.id, locationLabel: viewerNode.label } : {}),
          sceneMap: {
            ...sceneMap,
            ...(viewerNode ? { currentNodeId: viewerNode.id } : {}),
            ...(nextPositions !== undefined ? { playerPositions: nextPositions } : {}),
          },
        },
      };
    }
  }

  // Privacy: never leak other players' submitted text while waiting/resolving
  const viewerPendingSummaries: RoomActionSummary[] = selfPending
    ? [{ playerName: selfPending.playerName, text: selfPending.text }]
    : self
      ? []
      : getPendingActionSummaries(room);

  // Privacy: lastTurnActions shows only self (plus same-zone teammates when not in innerVoiceMode)
  const viewerLastTurnActions: RoomActionSummary[] = self
    ? room.lastTurnActions.filter((entry) => {
        if (entry.playerName === self.name) return true;
        if (room.blueprint.innerVoiceMode) return false;
        const other = room.players.find((p) => p.name === entry.playerName);
        if (!other) return false;
        return resolvePlayerZoneId(room, other) === (rawSelfZone || 'global');
      })
    : room.lastTurnActions;

  const publicBlueprint: StoryBlueprint = {
    ...room.blueprint,
    truthSheet: '',
    // Director-only instructions name the twists (e.g. who has no shadow)
    specialRules: [],
    // Key clues spoil the mystery mid-game; once ended they let the summary count them
    keyClues: isEnded
      ? room.blueprint.keyClues
      : room.blueprint.keyClues?.map(() => ''),
    endings: room.blueprint.endings.map((e) => ({
      id: e.id,
      title: '',
      conditionSummary: '',
    })),
    beats: room.blueprint.beats.map((b) => ({
      beat: b.beat,
      clockTime: b.clockTime,
      title: '',
      goal: '',
    })),
  };

  return {
    code: room.code,
    status: room.status,
    storyId: room.storyId,
    storyTitle: room.blueprint.title,
    storySubtitle: room.blueprint.subtitle,
    blueprint: publicBlueprint,
    players: room.players.map((p) => {
      const assignedCast = room.castAssignments?.find(
        (a) => a.playerId === p.id
      );
      return {
        publicId: p.publicId,
        name: p.name,
        isHost: p.isHost,
        hasSubmitted: Boolean(room.pendingActions[p.id]),
        isLobbyReady: Boolean(room.lobbyReadyIds?.[p.id]),
        isSelf: Boolean(self && p.id === self.id),
        suspectVotes: countsByPublicId[p.publicId] ?? 0,
        partySkill: room.partySkills?.[p.name] ?? null,
        ...(assignedCast ? { castId: assignedCast.castId } : {}),
      };
    }),
    maxPlayers: MAX_PLAYERS_PER_ROOM,
    enableSecretRoles:
      room.enableSecretRoles ?? !isCasualTheme(room.blueprint.theme),
    isHost: Boolean(self && self.id === room.hostId),
    selfPublicId: self?.publicId ?? null,
    selfCastId: self
      ? room.castAssignments?.find((a) => a.playerId === self.id)?.castId ??
        null
      : null,
    ...(selfHp !== undefined ? { selfHp, selfMaxHp: maxHp, selfAlive } : {}),
    selfZoneNodeId,
    ...(selfTurnVersion !== undefined ? { selfTurnVersion } : {}),
    ...(publicPlayerHp ? { playerHp: publicPlayerHp } : {}),
    selfHasSubmitted: Boolean(selfPending),
    selfSubmittedText: selfPending?.text ?? null,
    readyCount: Object.keys(room.pendingActions).length,
    lobbyReadyCount: room.players.filter((p) =>
      Boolean(room.lobbyReadyIds?.[p.id])
    ).length,
    selfLobbyReady: Boolean(self && room.lobbyReadyIds?.[self.id]),
    totalPlayers: room.players.length,
    turnVersion: room.turnVersion,
    gameState: viewerGameState,
    peakTension: room.peakTension ?? room.gameState.tension,
    selfSecretWhisper,
    selfSecretRole,
    selfPartySkill:
      self && room.partySkills?.[self.name]
        ? room.partySkills[self.name]
        : null,
    selfSuspectTargetId,
    revealedRoles,
    voteVerdict,
    actionTimeline,
    currentTurn: viewerCurrentTurn,
    pendingActionSummaries: viewerPendingSummaries,
    lastTurnActions: viewerLastTurnActions,
    transcript: viewerTranscript,
    ...(room.castAssignments ? { castAssignments: room.castAssignments } : {}),
    ...(room.pendingActionsByZone
      ? { pendingActionsByZone: getPendingActionSummariesByZone(room) }
      : {}),
    ...(room.activeClashes ? { activeClashes: room.activeClashes } : {}),
    ...(room.lastPvpVerdict !== undefined
      ? { lastPvpVerdict: room.lastPvpVerdict }
      : {}),
    ...(room.npcTurnsUsed ? { npcTurnsUsed: room.npcTurnsUsed } : {}),
    updatedAt: room.updatedAt,
  };
}

export async function createRoom(params: {
  hostName: string;
  storyId: string;
  customBlueprint?: StoryBlueprint;
  enableSecretRoles?: boolean;
}): Promise<{ room: RoomPublicView; playerId: string; code: string }> {
  const now = Date.now();

  const blueprint = getStoryById(params.storyId) ?? params.customBlueprint;
  if (!blueprint) {
    throw new RoomError(404, 'STORY_NOT_FOUND', 'ไม่พบเรื่องราวที่เลือก');
  }

  const hostName = sanitizePlayerName(params.hostName);
  const hostId = generateSecretPlayerId();
  const initialState = createGameState(blueprint);
  const adapter = getStorageAdapter();
  const ttlMs = getRoomTtlMs();

  const hostPlayer: RoomPlayer = {
    id: hostId,
    publicId: generatePublicPlayerId(),
    name: hostName,
    isHost: true,
    joinedAt: now,
    lastSeenAt: now,
  };

  for (let attempt = 0; attempt < 25; attempt += 1) {
    const code = randomRoomCode();
    const room: MultiplayerRoom = {
      code,
      roomVersion: 1,
      status: 'lobby',
      storyId: blueprint.id,
      blueprint,
      hostId,
      players: [hostPlayer],
      gameState: initialState,
      peakTension: initialState.tension,
      currentTurn: blueprint.openingTurn,
      secretWhisper: null,
      lobbyReadyIds: {},
      enableSecretRoles:
        params.enableSecretRoles ?? !isCasualTheme(blueprint.theme),
      secretRoles: {},
      suspectVotes: {},
      actionTimeline: [],
      turnVersion: 0,
      pendingActions: {},
      pendingActionsByZone: {},
      castAssignments: [],
      activeClashes: {},
      lastPvpVerdict: null,
      npcTurnsUsed: {},
      zoneTurnVersions: {},
      lastTurnActions: [],
      transcript: [],
      createdAt: now,
      updatedAt: now,
    };

    const created = await adapter.create(room, ttlMs);
    if (created) {
      return {
        code,
        playerId: hostId,
        room: toPublicView(room, hostId),
      };
    }
  }

  throw new RoomError(
    503,
    'ROOM_CAPACITY',
    'ไม่สามารถสร้างรหัสห้องได้ในขณะนี้ กรุณาลองใหม่'
  );
}

export async function getRoom(
  rawCode: string,
  playerId?: string | null
): Promise<RoomPublicView | null> {
  const code = normalizeRoomCode(rawCode);
  const adapter = getStorageAdapter();
  const record = await adapter.get(code);
  if (!record) return null;

  const now = Date.now();
  const room = normalizeLoadedRoom(record.room, now);

  if (playerId) {
    const self = room.players.find((p) => p.id === playerId);
    if (self) {
      const needsHeartbeat =
        room.status === 'playing' &&
        now - self.lastSeenAt > HEARTBEAT_THROTTLE_MS;
      const shouldClaimStaleHost =
        room.status === 'playing' &&
        room.hostId !== self.id &&
        isHostStale(room, now);
      const castChanged =
        room.status === 'playing'
          ? syncCastHeartbeats(room, now, self.id)
          : false;

      if (needsHeartbeat || shouldClaimStaleHost || castChanged) {
        const expectedVersion = room.roomVersion;
        if (needsHeartbeat || shouldClaimStaleHost) {
          self.lastSeenAt = now;
        }
        if (shouldClaimStaleHost) {
          transferHost(room, self.id);
        }
        room.updatedAt = now;
        room.roomVersion = expectedVersion + 1;
        // Best-effort CAS heartbeat — ignore conflicts so polling never fails
        await adapter
          .updateCas(room, expectedVersion, getRoomTtlMs(), record.etag)
          .catch(() => false);
      }
    }
  } else if (room.status === 'playing') {
    const castChanged = syncCastHeartbeats(room, now, null);
    if (castChanged) {
      const expectedVersion = room.roomVersion;
      room.updatedAt = now;
      room.roomVersion = expectedVersion + 1;
      await adapter
        .updateCas(room, expectedVersion, getRoomTtlMs(), record.etag)
        .catch(() => false);
    }
  }

  return toPublicView(room, playerId);
}

export async function joinRoom(
  rawCode: string,
  rawName: string
): Promise<{ room: RoomPublicView; playerId: string }> {
  const baseName = sanitizePlayerName(rawName);
  const playerId = generateSecretPlayerId();
  const publicId = generatePublicPlayerId();

  return mutateRoom(rawCode, (room) => {
    const now = Date.now();

    if (room.status === 'ended' || room.gameState.ended) {
      throw new RoomError(
        409,
        'ROOM_ENDED',
        'ห้องนี้เล่นจบตอนไปแล้ว กรุณาสร้างห้องใหม่'
      );
    }

    if (room.players.length >= MAX_PLAYERS_PER_ROOM) {
      throw new RoomError(
        409,
        'ROOM_FULL',
        `ห้องเต็มแล้ว (สูงสุด ${MAX_PLAYERS_PER_ROOM} คน)`
      );
    }

    const existingNames = new Set(
      room.players.map((p) => p.name.trim().toLowerCase())
    );
    let finalName = baseName;
    if (existingNames.has(finalName.toLowerCase())) {
      let suffix = 2;
      while (existingNames.has(`${baseName} (${suffix})`.toLowerCase())) {
        suffix += 1;
      }
      finalName = `${baseName} (${suffix})`;
    }

    room.players.push({
      id: playerId,
      publicId,
      name: finalName,
      isHost: false,
      joinedAt: now,
      lastSeenAt: now,
    });
    room.updatedAt = now;

    return {
      save: true,
      result: {
        playerId,
        room: toPublicView(room, playerId),
      },
    };
  });
}

function initSceneMapPlayerPositions(room: MultiplayerRoom): void {
  const sceneMap = room.gameState.worldState.sceneMap;
  if (!sceneMap) return;
  const positions: Record<string, string> = {};
  const playableCast = room.blueprint.playableCast;
  if (playableCast && playableCast.length > 0 && room.castAssignments?.length) {
    for (const assignment of room.castAssignments) {
      const member = playableCast.find((c) => c.id === assignment.castId);
      positions[assignment.playerName] =
        member?.startingNodeId || sceneMap.currentNodeId;
    }
  } else {
    for (const p of room.players) {
      positions[p.name] = sceneMap.currentNodeId;
    }
  }
  sceneMap.playerPositions = positions;
}

function applyStartRoom(room: MultiplayerRoom, now: number): void {
  room.status = 'playing';
  room.lobbyReadyIds = {};
  room.peakTension = room.gameState.tension;
  room.secretWhisper = null;
  room.secretRoles = assignSecretRoles(
    room.players,
    room.blueprint,
    room.enableSecretRoles
  );
  room.partySkills = assignPartySkills(
    room.players.map((p) => p.name),
    room.blueprint.theme
  );
  room.castAssignments = buildCastAssignmentsForStart(room, now);
  if (room.blueprint.playableCast?.length && room.castAssignments.length > 0) {
    const nextSkills = { ...(room.partySkills ?? {}) };
    for (const assignment of room.castAssignments) {
      const member = room.blueprint.playableCast.find(
        (c) => c.id === assignment.castId
      );
      if (member) {
        nextSkills[assignment.playerName] = member.skill;
      }
    }
    room.partySkills = nextSkills;
  }
  room.showrunnerNote = null;
  initSceneMapPlayerPositions(room);
  room.suspectVotes = {};
  room.actionTimeline = [];
  room.turnVersion = 1;
  room.pendingActions = {};
  room.pendingActionsByZone = {};
  room.activeClashes = {};
  room.lastPvpVerdict = null;
  room.npcTurnsUsed = {};
  room.zoneTurnVersions = {};
  room.zoneTurns = {};
  room.zoneTranscripts = {};
  room.playerTurns = {};
  room.playerTranscripts = {};

  const maxHp = room.gameState.worldState.maxHp ?? DEFAULT_MAX_HP;
  const initialPlayerHp: Record<string, number> = {};
  for (const p of room.players) {
    const assignment = room.castAssignments?.find((a) => a.playerId === p.id);
    const castMember = assignment
      ? room.blueprint.playableCast?.find((c) => c.id === assignment.castId)
      : undefined;
    const rawStartHp = castMember?.startingHp ?? maxHp;
    initialPlayerHp[p.id] = Math.max(0, Math.min(maxHp, Math.round(rawStartHp)));
  }
  room.playerHp = initialPlayerHp;

  room.lastTurnActions = [];
  room.transcript = segmentsToTranscript(
    room.blueprint,
    room.currentTurn,
    1
  ).slice(-MAX_TRANSCRIPT_ENTRIES);

  if (room.blueprint.innerVoiceMode) {
    for (const p of room.players) {
      const zoneId = resolvePlayerZoneId(room, p);
      if (!room.zoneTurns[zoneId]) {
        room.zoneTurns[zoneId] = { ...room.currentTurn };
      }
      if (!room.zoneTranscripts[zoneId]) {
        room.zoneTranscripts[zoneId] = segmentsToTranscript(
          room.blueprint,
          room.currentTurn,
          1
        ).slice(-MAX_TRANSCRIPT_ENTRIES);
      }
      if (room.zoneTurnVersions[zoneId] === undefined) {
        room.zoneTurnVersions[zoneId] = 1;
      }
    }
  }
  room.updatedAt = now;
}

export async function selectCastMember(
  rawCode: string,
  playerId: string,
  castId: string
): Promise<RoomPublicView> {
  const cleanedCastId = castId.trim();
  return mutateRoom(rawCode, (room) => {
    const player = room.players.find((p) => p.id === playerId);
    if (!player) {
      throw new RoomError(403, 'NOT_IN_ROOM', 'คุณไม่ได้อยู่ในห้องนี้');
    }
    if (room.status !== 'lobby') {
      if (room.status === 'ended') {
        throw new RoomError(409, 'ROOM_ENDED', 'ห้องนี้จบเกมแล้ว');
      }
      const alreadyAssignedSameCast = (room.castAssignments ?? []).some(
        (a) =>
          a.controller === 'human' &&
          a.playerId === player.id &&
          a.castId === cleanedCastId
      );
      if (alreadyAssignedSameCast) {
        return { save: false, result: toPublicView(room, playerId) };
      }
      throw new RoomError(
        409,
        'ROOM_ALREADY_STARTED',
        'ไม่สามารถเปลี่ยนตัวละครได้หลังจากเริ่มเกมแล้ว'
      );
    }
    const playableCast = room.blueprint.playableCast ?? [];
    const targetMember = playableCast.find((c) => c.id === cleanedCastId);
    if (!targetMember) {
      throw new RoomError(
        400,
        'INVALID_CAST',
        'ไม่พบตัวละครที่เลือกในตอนนี้'
      );
    }

    const currentAssignments = [...(room.castAssignments ?? [])];
    const takenByOther = currentAssignments.find(
      (a) =>
        a.castId === cleanedCastId &&
        a.controller === 'human' &&
        a.playerId &&
        a.playerId !== player.id
    );
    if (takenByOther) {
      throw new RoomError(
        409,
        'CAST_TAKEN',
        `ตัวละคร “${targetMember.name}” มีผู้เล่นอื่นเลือกไปแล้ว`
      );
    }

    const now = Date.now();
    player.lastSeenAt = now;

    const filtered = currentAssignments.filter(
      (a) => a.playerId !== player.id && a.castId !== cleanedCastId
    );
    filtered.push({
      castId: cleanedCastId,
      controller: 'human',
      playerId: player.id,
      playerName: player.name,
      lastHeartbeatAt: now,
    });
    room.castAssignments = filtered;
    room.updatedAt = now;

    return { save: true, result: toPublicView(room, playerId) };
  });
}

export async function toggleRoomReady(
  rawCode: string,
  playerId: string
): Promise<RoomPublicView> {
  return mutateRoom(rawCode, (room) => {
    const player = room.players.find((p) => p.id === playerId);
    if (!player) {
      throw new RoomError(403, 'NOT_IN_ROOM', 'คุณไม่ได้อยู่ในห้องนี้');
    }
    if (room.status !== 'lobby') {
      if (room.status === 'ended') {
        throw new RoomError(409, 'ROOM_ENDED', 'ห้องนี้จบเกมแล้ว');
      }
      return { save: false, result: toPublicView(room, playerId) };
    }

    const now = Date.now();
    player.lastSeenAt = now;

    const nextReady: Record<string, boolean> = { ...(room.lobbyReadyIds ?? {}) };
    if (nextReady[playerId]) {
      delete nextReady[playerId];
    } else {
      nextReady[playerId] = true;
    }
    room.lobbyReadyIds = nextReady;
    room.updatedAt = now;

    if (
      room.players.length >= 2 &&
      room.players.every((p) => Boolean(nextReady[p.id]))
    ) {
      applyStartRoom(room, now);
    }

    return { save: true, result: toPublicView(room, playerId) };
  });
}

export async function startRoom(
  rawCode: string,
  playerId: string
): Promise<RoomPublicView> {
  return mutateRoom(rawCode, (room) => {
    const player = room.players.find((p) => p.id === playerId);
    if (!player) {
      throw new RoomError(403, 'NOT_IN_ROOM', 'คุณไม่ได้อยู่ในห้องนี้');
    }
    if (room.status !== 'lobby') {
      if (room.status === 'ended') {
        throw new RoomError(409, 'ROOM_ENDED', 'ห้องนี้จบเกมแล้ว');
      }
      return { save: false, result: toPublicView(room, playerId) };
    }

    const now = Date.now();
    player.lastSeenAt = now;
    applyStartRoom(room, now);

    return { save: true, result: toPublicView(room, playerId) };
  });
}

export async function rematchRoom(
  rawCode: string,
  playerId: string
): Promise<RoomPublicView> {
  return mutateRoom(rawCode, (room) => {
    const now = Date.now();
    const player = room.players.find((p) => p.id === playerId);
    if (!player) {
      throw new RoomError(403, 'NOT_IN_ROOM', 'คุณไม่ได้อยู่ในห้องนี้');
    }
    if (room.status === 'resolving') {
      throw new RoomError(409, 'ROOM_RESOLVING', 'AI กำลังประมวลผลเทิร์นนี้อยู่');
    }

    player.lastSeenAt = now;
    room.gameState = createGameState(room.blueprint);
    room.peakTension = room.gameState.tension;
    room.currentTurn = room.blueprint.openingTurn;
    room.secretWhisper = null;
    room.secretRoles = assignSecretRoles(
      room.players,
      room.blueprint,
      room.enableSecretRoles
    );
    room.partySkills = assignPartySkills(
      room.players.map((p) => p.name),
      room.blueprint.theme
    );
    room.castAssignments = buildCastAssignmentsForStart(room, now);
    if (room.blueprint.playableCast?.length && room.castAssignments.length > 0) {
      const nextSkills = { ...(room.partySkills ?? {}) };
      for (const assignment of room.castAssignments) {
        const member = room.blueprint.playableCast.find(
          (c) => c.id === assignment.castId
        );
        if (member) {
          nextSkills[assignment.playerName] = member.skill;
        }
      }
      room.partySkills = nextSkills;
    }
    room.showrunnerNote = null;
    initSceneMapPlayerPositions(room);
    room.suspectVotes = {};
    room.actionTimeline = [];
    room.status = 'playing';
    room.turnVersion += 1;
    room.pendingActions = {};
    room.pendingActionsByZone = {};
    room.activeClashes = {};
    room.lastPvpVerdict = null;
    room.npcTurnsUsed = {};
    room.zoneTurnVersions = {};
    room.lastTurnActions = [];
    room.transcript = segmentsToTranscript(
      room.blueprint,
      room.currentTurn,
      room.turnVersion
    ).slice(-MAX_TRANSCRIPT_ENTRIES);
    room.updatedAt = now;

    return { save: true, result: toPublicView(room, playerId) };
  });
}

export async function castSuspectVote(
  rawCode: string,
  playerId: string,
  targetPublicId: string | null
): Promise<RoomPublicView> {
  return mutateRoom(rawCode, (room) => {
    const voter = room.players.find((p) => p.id === playerId);
    if (!voter) {
      throw new RoomError(403, 'NOT_IN_ROOM', 'คุณไม่ได้อยู่ในห้องนี้');
    }
    if (room.status === 'ended' || room.gameState.ended || room.status === 'lobby') {
      throw new RoomError(409, 'ROOM_NOT_PLAYING', 'ยังไม่สามารถโหวตในสถานะนี้ได้');
    }

    const nextVotes: Record<string, string> = { ...(room.suspectVotes ?? {}) };
    if (!targetPublicId || nextVotes[voter.id] === targetPublicId) {
      delete nextVotes[voter.id];
    } else {
      const target = room.players.find((p) => p.publicId === targetPublicId);
      if (!target) {
        throw new RoomError(404, 'TARGET_NOT_FOUND', 'ไม่พบผู้เล่นที่ต้องการโหวต');
      }
      if (target.id === voter.id) {
        throw new RoomError(400, 'CANNOT_VOTE_SELF', 'ไม่สามารถโหวตสงสัยตัวเองได้');
      }
      nextVotes[voter.id] = target.publicId;
    }

    voter.lastSeenAt = Date.now();
    room.suspectVotes = nextVotes;
    room.updatedAt = Date.now();
    return { save: true, result: toPublicView(room, playerId) };
  });
}

export async function resolveRoomTurn(
  rawCode: string,
  requesterId: string,
  options?: { force?: boolean; timeoutAction?: string; zoneNodeId?: string }
): Promise<RoomPublicView> {
  type ClaimResult =
    | { alreadyResolving: true; view: RoomPublicView }
    | {
        alreadyResolving: false;
        code: string;
        blueprint: StoryBlueprint;
        gameState: GameState;
        playerNames: string[];
        targetPlayers: Array<{
          id: string;
          publicId: string;
          name: string;
          castId?: string;
          castName?: string;
          zoneId: string;
        }>;
        zoneNodeId?: string;
        secretRoleRoster?: Array<{
          playerName: string;
          roleId: 'survivor' | 'saboteur';
          roleTitle: string;
        }>;
        accusedPlayer?: { playerName: string; voteCount: number } | null;
        partySkills?: MultiplayerRoom['partySkills'];
        showrunnerNote?: string | null;
        submittedActions: PendingAction[];
        timeoutText?: string;
      };

  // Phase 1: Atomically claim the `resolving` lock via CAS so only 1 serverless instance calls the LLM
  const claimed = await mutateRoom<ClaimResult>(rawCode, (room) => {
    const now = Date.now();
    const player = room.players.find((p) => p.id === requesterId);
    if (!player) {
      throw new RoomError(403, 'NOT_IN_ROOM', 'คุณไม่ได้อยู่ในห้องนี้');
    }

    syncCastHeartbeats(room, now, requesterId);

    if (options?.force && room.hostId !== requesterId && isHostStale(room, now)) {
      transferHost(room, requesterId);
    }

    if (room.status === 'resolving') {
      return {
        save: false,
        result: {
          alreadyResolving: true as const,
          view: toPublicView(room, requesterId),
        },
      };
    }

    if (room.status !== 'playing' || room.gameState.ended) {
      throw new RoomError(409, 'ROOM_NOT_PLAYING', 'ห้องไม่ได้อยู่ในสถานะกำลังเล่น');
    }

    const zoneNodeId = options?.zoneNodeId?.trim() || undefined;
    const zonePending = zoneNodeId
      ? room.pendingActionsByZone?.[zoneNodeId]
      : undefined;
    const submittedActions =
      zonePending && zonePending.length > 0
        ? [...zonePending].sort((a, b) => a.submittedAt - b.submittedAt)
        : Object.values(room.pendingActions).sort(
            (a, b) => a.submittedAt - b.submittedAt
          );

    const timeoutText = options?.timeoutAction?.trim();
    if (submittedActions.length === 0 && !timeoutText) {
      throw new RoomError(
        400,
        'NO_ACTIONS',
        'ต้องมีผู้เล่นอย่างน้อย 1 คนส่งการกระทำก่อนตัดสินเทิร์น'
      );
    }

    const botControlledPlayerIds = new Set(
      (room.castAssignments ?? [])
        .filter((a) => a.controller === 'bot' && a.playerId)
        .map((a) => a.playerId as string)
    );
    const maxHp = room.gameState.worldState.maxHp ?? DEFAULT_MAX_HP;
    const nonBotHumans = room.players.filter(
      (p) => !botControlledPlayerIds.has(p.id)
    );
    const aliveHumans = nonBotHumans.filter(
      (p) => (room.playerHp?.[p.id] ?? maxHp) > 0
    );
    const activeHumans =
      aliveHumans.length > 0 ? aliveHumans : nonBotHumans;
    const targetPlayers = activeHumans.map((p) => {
      const assignment = room.castAssignments?.find((a) => a.playerId === p.id);
      const castMember = assignment
        ? room.blueprint.playableCast?.find((c) => c.id === assignment.castId)
        : undefined;
      return {
        id: p.id,
        publicId: p.publicId,
        name: p.name,
        ...(assignment?.castId ? { castId: assignment.castId } : {}),
        ...(castMember?.name ? { castName: castMember.name } : {}),
        zoneId: resolvePlayerZoneId(room, p, room.pendingActions[p.id]?.nodeId),
      };
    });

    player.lastSeenAt = now;
    room.status = 'resolving';
    room.updatedAt = now;

    return {
      save: true,
      result: {
        alreadyResolving: false as const,
        code: room.code,
        blueprint: room.blueprint,
        gameState: room.gameState,
        playerNames: room.players.map((p) => p.name),
        targetPlayers,
        zoneNodeId: zonePending && zonePending.length > 0 ? zoneNodeId : undefined,
        secretRoleRoster:
          room.secretRoles && Object.keys(room.secretRoles).length > 0
            ? room.players
                .map((p) => {
                  const role = room.secretRoles?.[p.id];
                  if (!role) return null;
                  return {
                    playerName: p.name,
                    roleId: role.id,
                    roleTitle: role.title,
                  };
                })
                .filter(
                  (
                    r
                  ): r is {
                    playerName: string;
                    roleId: 'survivor' | 'saboteur';
                    roleTitle: string;
                  } => r !== null
                )
            : undefined,
        accusedPlayer: (() => {
          const { topAccused } = computeSuspectTally(room);
          return topAccused
            ? { playerName: topAccused.name, voteCount: topAccused.count }
            : null;
        })(),
        partySkills: room.partySkills,
        showrunnerNote: room.showrunnerNote,
        submittedActions,
        timeoutText,
      },
    };
  });

  if (claimed.alreadyResolving) {
    return claimed.view;
  }

  const combinedInput =
    claimed.submittedActions.length > 0
      ? formatCombinedMultiplayerInput(claimed.submittedActions)
      : claimed.timeoutText!;

  const actionSummaries: RoomActionSummary[] =
    claimed.submittedActions.length > 0
      ? claimed.submittedActions.map((a) => ({
          playerName: a.playerName,
          text: a.text,
        }))
      : [{ playerName: 'หมดเวลา', text: claimed.timeoutText! }];

  try {
    const resolvedByPlayer = await Promise.all(
      claimed.targetPlayers.map(async (tp) => {
        const ownAction = claimed.submittedActions.find(
          (a) => a.playerId === tp.id
        );
        const ownText =
          ownAction?.text ??
          claimed.timeoutText ??
          'ยืนสังเกตสถานการณ์รอบตัว';

        const coLocatedActions: RoomActionSummary[] = claimed.submittedActions
          .filter(
            (a) =>
              a.playerId !== tp.id &&
              (a.nodeId ?? tp.zoneId) === tp.zoneId
          )
          .map((a) => ({ playerName: a.playerName, text: a.text }));

        const zoneNode = claimed.gameState.worldState.sceneMap?.nodes.find(
          (n) => n.id === tp.zoneId
        );
        const effectiveGameState: GameState =
          claimed.gameState.worldState.sceneMap && tp.zoneId !== 'global'
            ? {
                ...claimed.gameState,
                worldState: {
                  ...claimed.gameState.worldState,
                  location: tp.zoneId,
                  ...(zoneNode?.label ? { locationLabel: zoneNode.label } : {}),
                  sceneMap: {
                    ...claimed.gameState.worldState.sceneMap,
                    currentNodeId: tp.zoneId,
                  },
                },
              }
            : claimed.gameState;

        const focusZoneAnchor =
          effectiveGameState.worldState.sceneMap && tp.zoneId !== 'global'
            ? describeNodeSpatialAnchor(
                effectiveGameState.worldState.sceneMap,
                tp.zoneId
              )?.summaryLine
            : undefined;

        const playerActions: RoomActionSummary[] = [
          { playerName: tp.name, text: ownText },
          ...coLocatedActions,
        ];
        const playerInput =
          coLocatedActions.length > 0
            ? `[${tp.name}]: "${ownText}"\nเพื่อนที่อยู่ห้องเดียวกันในเทิร์นนี้:\n${coLocatedActions
                .map((a) => `- [${a.playerName}]: "${a.text}"`)
                .join('\n')}`
            : `[${tp.name}]: "${ownText}"`;

        const playerTurn = await generateNextTurn(
          claimed.blueprint,
          effectiveGameState,
          playerInput,
          undefined,
          claimed.playerNames,
          claimed.secretRoleRoster,
          claimed.accusedPlayer,
          {
            partyContext: {
              actions: playerActions,
              playerSkills: claimed.partySkills,
              showrunnerNote: claimed.showrunnerNote,
              focusPlayerName: tp.name,
              focusCastName: tp.castName,
              focusZoneAnchor,
              coLocatedActions,
            },
          }
        );

        return { target: tp, ownText, playerInput, turn: playerTurn };
      })
    );

    const primaryResult = resolvedByPlayer[0];
    const turn = primaryResult.turn;

    // Phase 2: Persist resolved round atomically via CAS (preserves any player who late-joined during LLM generation)
    const saved = await mutateRoom(claimed.code, (room) => {
      // Advance turnCount & minutesLeft ONCE for the whole round using the primary turn
      const updatedState = applyTurnToGameState(
        room.gameState,
        primaryResult.turn,
        combinedInput,
        { maxHistory: MAX_HISTORY_ENTRIES }
      );

      // Merge state deltas from every player's personalized turn into canonical room state
      let maxTension = updatedState.tension;
      let anyEnded = Boolean(primaryResult.turn.ended);
      const clueSet = new Set(updatedState.cluesFound);
      const invSet = new Set(updatedState.worldState.inventory);
      const nextMap = updatedState.worldState.sceneMap;

      for (let i = 1; i < resolvedByPlayer.length; i += 1) {
        const res = resolvedByPlayer[i];
        const otherTurn = res.turn;
        if (otherTurn.ended) anyEnded = true;
        if (otherTurn.newClues) {
          for (const clue of otherTurn.newClues) {
            const clean = clue.trim();
            if (clean && !clueSet.has(clean)) {
              clueSet.add(clean);
              updatedState.cluesFound.push(clean);
            }
          }
        }
        if (otherTurn.worldState?.inventory) {
          for (const item of otherTurn.worldState.inventory) {
            const clean = item.trim();
            if (clean && !invSet.has(clean)) {
              invSet.add(clean);
              updatedState.worldState.inventory.push(clean);
            }
          }
        }
        maxTension = Math.max(
          maxTension,
          Math.max(0, Math.min(100, room.gameState.tension + (otherTurn.tensionDelta ?? 0)))
        );
        const otherMap = otherTurn.worldState?.sceneMap;
        if (nextMap && otherMap) {
          const movedTo = otherMap.currentNodeId;
          if (movedTo && nextMap.nodes.some((n) => n.id === movedTo)) {
            const destNode = nextMap.nodes.find((n) => n.id === movedTo);
            if (destNode) destNode.status = 'visited';
            nextMap.playerPositions = {
              ...(nextMap.playerPositions ?? {}),
              [res.target.name]: movedTo,
              ...(res.target.castId ? { [res.target.castId]: movedTo } : {}),
            };
          }
          if (otherMap.playerPositions) {
            for (const [k, dest] of Object.entries(otherMap.playerPositions)) {
              if (nextMap.nodes.some((n) => n.id === dest)) {
                nextMap.playerPositions = {
                  ...(nextMap.playerPositions ?? {}),
                  [k]: dest,
                };
              }
            }
          }
          for (const otherNode of otherMap.nodes) {
            const targetNode = nextMap.nodes.find((n) => n.id === otherNode.id);
            if (targetNode && otherNode.status === 'visited') {
              targetNode.status = 'visited';
            } else if (
              targetNode &&
              targetNode.status === 'hinted' &&
              otherNode.status === 'discovered'
            ) {
              targetNode.status = 'discovered';
            }
          }
        }
      }
      updatedState.tension = Math.max(0, Math.min(100, maxTension));
      updatedState.ended = anyEnded;

      let resolvedWhisper: MultiplayerRoom['secretWhisper'] = null;
      const whisperTurn = resolvedByPlayer.find((r) => r.turn.secretWhisper)?.turn;
      if (whisperTurn?.secretWhisper) {
        const targetNorm = whisperTurn.secretWhisper.targetPlayerName
          .trim()
          .toLowerCase();
        const matchedPlayer = room.players.find(
          (p) => p.name.trim().toLowerCase() === targetNorm
        );
        const resolvedName =
          matchedPlayer?.name ?? whisperTurn.secretWhisper.targetPlayerName.trim();
        resolvedWhisper = {
          targetPlayerName: resolvedName,
          text: whisperTurn.secretWhisper.text,
          targetPublicId: matchedPlayer?.publicId ?? null,
        };

        const whisperHistoryEntry = {
          role: 'director' as const,
          summary: `[กระซิบส่วนตัวถึง ${resolvedName}: ${whisperTurn.secretWhisper.text}]`,
        };
        const appended = [...updatedState.history, whisperHistoryEntry];
        updatedState.history =
          appended.length <= MAX_HISTORY_ENTRIES
            ? appended
            : [appended[0], ...appended.slice(-(MAX_HISTORY_ENTRIES - 1))];
      }

      const nextVersion = room.turnVersion + 1;
      const playerEntries: RoomTranscriptEntry[] = actionSummaries.map(
        (a, idx) => ({
          id: `v${nextVersion}-p${idx}-${Date.now()}`,
          speakerLabel: a.playerName,
          text: a.text,
          isPlayer: true,
          turnVersion: nextVersion,
        })
      );
      const directorEntries = segmentsToTranscript(
        room.blueprint,
        turn,
        nextVersion
      );

      const sanitizedTurn: DirectorTurnResponse = { ...turn };
      delete sanitizedTurn.secretWhisper;

      // Apply per-player HP deltas from ALL players' resolved turns
      const combinedHpDeltasByPlayerId: Record<string, number> = {};
      for (const res of resolvedByPlayer) {
        const deltas = res.turn.hpDeltaByPlayer;
        if (!deltas) continue;
        for (const [key, delta] of Object.entries(deltas)) {
          const norm = key.trim().toLowerCase();
          const matched = room.players.find(
            (p) =>
              p.id === key ||
              p.publicId === key ||
              p.name.trim().toLowerCase() === norm
          );
          if (matched) {
            combinedHpDeltasByPlayerId[matched.id] =
              (combinedHpDeltasByPlayerId[matched.id] ?? 0) + delta;
          }
        }
      }
      if (Object.keys(combinedHpDeltasByPlayerId).length > 0) {
        const maxHp = updatedState.worldState.maxHp ?? DEFAULT_MAX_HP;
        const { nextHpMap } = applyPlayerHpDeltas(
          room.playerHp,
          combinedHpDeltasByPlayerId,
          maxHp
        );
        room.playerHp = nextHpMap;
        updatedState.worldState.playerHp = Object.fromEntries(
          room.players.map((p) => [p.name, nextHpMap[p.id] ?? maxHp])
        );
      }

      // Persist personalized turn & transcript for each player
      const playerTurns = (room.playerTurns ??= {});
      const playerTranscripts = (room.playerTranscripts ??= {});
      for (const res of resolvedByPlayer) {
        const sanitizedPlayerTurn: DirectorTurnResponse = { ...res.turn };
        delete sanitizedPlayerTurn.secretWhisper;
        playerTurns[res.target.id] = sanitizedPlayerTurn;

        const prevPlayerTx =
          playerTranscripts[res.target.id] ??
          room.zoneTranscripts?.[res.target.zoneId] ??
          [];
        const selfEntry: RoomTranscriptEntry = {
          id: `p-${res.target.publicId}-v${nextVersion}-in-${Date.now()}`,
          speakerLabel: res.target.name,
          text: res.ownText,
          isPlayer: true,
          turnVersion: nextVersion,
        };
        const dirEntries = segmentsToTranscript(
          room.blueprint,
          res.turn,
          nextVersion
        );
        playerTranscripts[res.target.id] = [
          ...prevPlayerTx,
          selfEntry,
          ...dirEntries,
        ].slice(-MAX_TRANSCRIPT_ENTRIES);
      }

      room.peakTension = Math.max(
        room.peakTension ?? room.gameState.tension,
        updatedState.tension
      );
      room.secretWhisper = resolvedWhisper;
      room.gameState = updatedState;
      room.currentTurn = sanitizedTurn;
      room.turnVersion = nextVersion;
      const targetZoneId =
        claimed.zoneNodeId ??
        (room.blueprint.innerVoiceMode
          ? (claimed.submittedActions[0]?.nodeId ??
              room.gameState.worldState.sceneMap?.currentNodeId ??
              'global')
          : undefined);
      if (claimed.zoneNodeId) {
        const resolvedIds = new Set(
          claimed.submittedActions.map((a) => a.playerId)
        );
        for (const id of resolvedIds) {
          delete room.pendingActions[id];
        }
        if (room.pendingActionsByZone) {
          delete room.pendingActionsByZone[claimed.zoneNodeId];
        }
      } else {
        room.pendingActions = {};
        room.pendingActionsByZone = {};
      }
      if (targetZoneId) {
        const zoneVersions = (room.zoneTurnVersions ??= {});
        const nextZoneVersion = (zoneVersions[targetZoneId] ?? 0) + 1;
        zoneVersions[targetZoneId] = nextZoneVersion;
        const zoneTurns = (room.zoneTurns ??= {});
        zoneTurns[targetZoneId] = sanitizedTurn;
        const zoneTranscripts = (room.zoneTranscripts ??= {});
        const prevZoneTx = zoneTranscripts[targetZoneId] ?? [];
        const zonePlayerEntries: RoomTranscriptEntry[] = actionSummaries.map(
          (a, idx) => ({
            id: `z-${targetZoneId}-v${nextZoneVersion}-p${idx}-${Date.now()}`,
            speakerLabel: a.playerName,
            text: a.text,
            isPlayer: true,
            turnVersion: nextZoneVersion,
          })
        );
        const zoneDirectorEntries = segmentsToTranscript(
          room.blueprint,
          turn,
          nextZoneVersion
        );
        zoneTranscripts[targetZoneId] = [
          ...prevZoneTx,
          ...zonePlayerEntries,
          ...zoneDirectorEntries,
        ].slice(-MAX_TRANSCRIPT_ENTRIES);
      }
      room.lastTurnActions = actionSummaries;
      room.actionTimeline = [
        ...(room.actionTimeline ?? []),
        {
          turnVersion: nextVersion,
          clockTime: updatedState.clockTime,
          actions: actionSummaries,
        },
      ].slice(-12);
      room.transcript = [
        ...room.transcript,
        ...playerEntries,
        ...directorEntries,
      ].slice(-MAX_TRANSCRIPT_ENTRIES);
      room.status = anyEnded ? 'ended' : 'playing';
      room.updatedAt = Date.now();

      // Zero-LLM bot backfill progression when playableCast + sceneMap are active
      if (
        !turn.ended &&
        room.blueprint.playableCast?.length &&
        room.castAssignments?.length &&
        updatedState.worldState.sceneMap
      ) {
        const sceneMap = updatedState.worldState.sceneMap;
        const positions: Record<string, string> = {};
        const inventories: Record<string, string[]> = {};
        for (const member of room.blueprint.playableCast) {
          const assignment = room.castAssignments.find(
            (a) => a.castId === member.id
          );
          const posByCast = sceneMap.playerPositions?.[member.id];
          const posByName = assignment
            ? sceneMap.playerPositions?.[assignment.playerName]
            : undefined;
          positions[member.id] =
            posByCast ??
            posByName ??
            member.startingNodeId ??
            sceneMap.currentNodeId;
          inventories[member.id] = [...member.startingItems];
        }
        const botResult = advanceBotCastMembers({
          sceneMap,
          positions,
          inventories,
          cast: room.blueprint.playableCast,
          assignments: room.castAssignments,
        });
        const nextPositions: Record<string, string> = {
          ...(botResult.sceneMap.playerPositions ?? {}),
        };
        for (const [castId, nodeId] of Object.entries(botResult.positions)) {
          nextPositions[castId] = nodeId;
          const assignment = room.castAssignments.find(
            (a) => a.castId === castId
          );
          if (assignment) {
            nextPositions[assignment.playerName] = nodeId;
          }
        }
        updatedState.worldState.sceneMap = {
          ...botResult.sceneMap,
          playerPositions: nextPositions,
        };
        room.gameState = updatedState;
      }

      return {
        save: true,
        result: {
          view: toPublicView(room, requesterId),
          showrunnerParams: !anyEnded
            ? {
                blueprint: room.blueprint,
                state: room.gameState,
                playerNames: room.players.map((p) => p.name),
                lastTurnActions: actionSummaries,
                turnVersion: nextVersion,
              }
            : null,
        },
      };
    });

    if (saved.showrunnerParams) {
      const { turnVersion: targetTurnVersion, ...params } =
        saved.showrunnerParams;
      void generateShowrunnerNote(params)
        .then(async (note) => {
          if (!note) return;
          await mutateRoom(claimed.code, (room) => {
            if (room.turnVersion !== targetTurnVersion || room.gameState.ended) {
              return { save: false, result: null };
            }
            room.showrunnerNote = note;
            return { save: true, result: null };
          });
        })
        .catch(() => {});
    }

    return saved.view;
  } catch (error) {
    // Release lock on unexpected error so room never freezes in resolving state
    await mutateRoom(claimed.code, (room) => {
      if (room.status === 'resolving') {
        room.status = 'playing';
        room.updatedAt = Date.now();
        return { save: true, result: null };
      }
      return { save: false, result: null };
    }).catch(() => {});
    throw error;
  }
}

export async function submitRoomAction(
  rawCode: string,
  playerId: string,
  rawText: string,
  options?: { nodeId?: string }
): Promise<{ room: RoomPublicView; autoResolved: boolean }> {
  const text = rawText.trim();
  if (!text) {
    throw new RoomError(400, 'EMPTY_ACTION', 'กรุณาพูดหรือพิมพ์การกระทำของคุณ');
  }

  const submitted = await mutateRoom(rawCode, (room) => {
    const player = room.players.find((p) => p.id === playerId);
    if (!player) {
      throw new RoomError(403, 'NOT_IN_ROOM', 'คุณไม่ได้อยู่ในห้องนี้');
    }
    if (room.status === 'resolving') {
      throw new RoomError(
        409,
        'ROOM_RESOLVING',
        'AI กำลังประมวลผลเทิร์นนี้อยู่ กรุณารอสักครู่'
      );
    }
    if (room.status !== 'playing' || room.gameState.ended) {
      throw new RoomError(409, 'ROOM_NOT_PLAYING', 'ห้องไม่ได้อยู่ในสถานะกำลังเล่น');
    }

    const now = Date.now();
    syncCastHeartbeats(room, now, player.id);

    // Idempotent: if player already submitted for this turn, return current state without overwriting
    if (room.pendingActions[player.id]) {
      return {
        save: false,
        result: {
          code: room.code,
          allSubmitted: false,
          zoneNodeId: undefined as string | undefined,
          view: toPublicView(room, playerId),
        },
      };
    }

    const zoneId = resolvePlayerZoneId(room, player, options?.nodeId);
    const pendingEntry: PendingAction = {
      playerId: player.id,
      playerPublicId: player.publicId,
      playerName: player.name,
      text,
      submittedAt: now,
      nodeId: zoneId,
    };

    player.lastSeenAt = now;
    room.pendingActions[player.id] = pendingEntry;
    const byZone = (room.pendingActionsByZone ??= {});
    const existingZoneList = (byZone[zoneId] ?? []).filter(
      (a) => a.playerId !== player.id
    );
    byZone[zoneId] = [...existingZoneList, pendingEntry];
    room.updatedAt = now;

    // Synchronized Round: wait until ALL active human players have submitted before resolving ONCE
    const botControlledPlayerIds = new Set(
      (room.castAssignments ?? [])
        .filter((a) => a.controller === 'bot' && a.playerId)
        .map((a) => a.playerId as string)
    );
    const maxHp = room.gameState.worldState.maxHp ?? DEFAULT_MAX_HP;
    const nonBotHumans = room.players.filter(
      (p) => !botControlledPlayerIds.has(p.id)
    );
    const aliveHumans = nonBotHumans.filter(
      (p) => (room.playerHp?.[p.id] ?? maxHp) > 0
    );
    const activeHumans =
      aliveHumans.length > 0 ? aliveHumans : nonBotHumans;
    const allSubmitted =
      activeHumans.length > 0 &&
      activeHumans.every((p) => Boolean(room.pendingActions[p.id]));

    return {
      save: true,
      result: {
        code: room.code,
        allSubmitted,
        zoneNodeId: undefined as string | undefined,
        view: toPublicView(room, playerId),
      },
    };
  });

  if (submitted.allSubmitted) {
    const resolvedView = await resolveRoomTurn(submitted.code, playerId);
    return { room: resolvedView, autoResolved: true };
  }

  return { room: submitted.view, autoResolved: false };
}

function runRoomPvpClash(
  room: MultiplayerRoom,
  clash: PvpClashState,
  now: number
): PvpVerdict {
  const playableCast = room.blueprint.playableCast ?? [];
  const positions: Record<string, string> = {};
  const inventories: Record<string, string[]> = {};
  const skills: Record<string, PartySkill> = {};
  const archetypes: Record<string, BotArchetype> = {};
  const names: Record<string, string> = {};
  const sharedInv = room.gameState.worldState.inventory ?? [];
  const sceneMap = room.gameState.worldState.sceneMap;

  for (const participantId of clash.participants) {
    const member = playableCast.find((c) => c.id === participantId);
    const assignment = room.castAssignments?.find(
      (a) => a.castId === participantId
    );
    const pos =
      sceneMap?.playerPositions?.[participantId] ??
      (assignment ? sceneMap?.playerPositions?.[assignment.playerName] : undefined) ??
      clash.nodeId;
    positions[participantId] = pos;
    inventories[participantId] = Array.from(
      new Set([...(member?.startingItems ?? []), ...sharedInv])
    );
    if (member) {
      skills[participantId] = member.skill;
      archetypes[participantId] = member.archetype;
    }
    names[participantId] = assignment?.playerName ?? member?.name ?? participantId;
  }

  return resolvePvpClash({
    clash,
    positions,
    inventories,
    skills,
    archetypes,
    names,
    traps: sceneMap?.traps,
    now,
  });
}

export async function openPvpClash(
  rawCode: string,
  requesterId: string,
  params: {
    nodeId: string;
    participants: string[];
    clashId?: string;
    timeoutMs?: number;
  }
): Promise<{ room: RoomPublicView; clash: PvpClashState }> {
  const nodeId = params.nodeId.trim();
  const participants = Array.from(
    new Set(params.participants.map((p) => p.trim()).filter(Boolean))
  );
  if (!nodeId || participants.length < 2) {
    throw new RoomError(
      400,
      'INVALID_CLASH',
      'ต้องระบุโซนและผู้ปะทะอย่างน้อย 2 ตัวละคร'
    );
  }

  return mutateRoom(rawCode, (room) => {
    const player = room.players.find((p) => p.id === requesterId);
    if (!player) {
      throw new RoomError(403, 'NOT_IN_ROOM', 'คุณไม่ได้อยู่ในห้องนี้');
    }
    if (room.status !== 'playing' || room.gameState.ended) {
      throw new RoomError(409, 'ROOM_NOT_PLAYING', 'ห้องไม่ได้อยู่ในสถานะกำลังเล่น');
    }

    const now = Date.now();
    const timeoutMs =
      typeof params.timeoutMs === 'number' && params.timeoutMs > 0
        ? params.timeoutMs
        : PVP_CLASH_TIMEOUT_MS;
    const clashId =
      params.clashId?.trim() || `clash-${now}-${randomBytes(3).toString('hex')}`;
    const clash: PvpClashState = {
      clashId,
      nodeId,
      participants,
      submissions: {},
      deadlineAt: now + timeoutMs,
    };

    const clashes = (room.activeClashes ??= {});
    clashes[clashId] = clash;
    player.lastSeenAt = now;
    room.updatedAt = now;

    return {
      save: true,
      result: {
        clash,
        room: toPublicView(room, requesterId),
      },
    };
  });
}

export async function submitClashAction(
  rawCode: string,
  playerId: string,
  params: {
    clashId: string;
    stance: PvpStance;
    actionText: string;
    usedItem?: string;
  }
): Promise<{ room: RoomPublicView; resolved: boolean; verdict?: PvpVerdict }> {
  const clashId = params.clashId.trim();
  const actionText = params.actionText.trim().slice(0, 120);
  if (!clashId || !actionText) {
    throw new RoomError(
      400,
      'INVALID_CLASH_ACTION',
      'ข้อมูลการส่งท่าปะทะไม่ครบถ้วน'
    );
  }

  return mutateRoom<{
    room: RoomPublicView;
    resolved: boolean;
    verdict?: PvpVerdict;
  }>(rawCode, (room) => {
    const player = room.players.find((p) => p.id === playerId);
    if (!player) {
      throw new RoomError(403, 'NOT_IN_ROOM', 'คุณไม่ได้อยู่ในห้องนี้');
    }
    const clash = room.activeClashes?.[clashId];
    if (!clash) {
      throw new RoomError(404, 'CLASH_NOT_FOUND', 'ไม่พบการปะทะนี้ หรือตัดสินจบไปแล้ว');
    }

    const now = Date.now();
    player.lastSeenAt = now;
    syncCastHeartbeats(room, now, player.id);

    const assignedCast = room.castAssignments?.find(
      (a) => a.playerId === player.id
    );
    const actorId =
      (assignedCast && clash.participants.includes(assignedCast.castId)
        ? assignedCast.castId
        : undefined) ??
      (clash.participants.includes(player.publicId)
        ? player.publicId
        : undefined) ??
      (clash.participants.includes(player.name) ? player.name : undefined);

    if (!actorId) {
      throw new RoomError(
        403,
        'NOT_IN_CLASH',
        'คุณไม่ได้เป็นคู่กรณีในการปะทะนี้'
      );
    }

    clash.submissions[actorId] = {
      stance: params.stance,
      actionText,
      ...(params.usedItem?.trim() ? { usedItem: params.usedItem.trim() } : {}),
      submittedAt: now,
    };

    const timedOut = now >= clash.deadlineAt;
    for (const participantId of clash.participants) {
      if (clash.submissions[participantId]) continue;
      const assignment = room.castAssignments?.find(
        (a) => a.castId === participantId
      );
      const isBot = assignment?.controller === 'bot';
      if (isBot || timedOut) {
        const castMember = room.blueprint.playableCast?.find(
          (c) => c.id === participantId
        );
        const defaultStance = defaultStanceFor(castMember?.archetype);
        clash.submissions[participantId] = {
          stance: defaultStance,
          actionText: isBot ? `${participantId} ตอบสนองอัตโนมัติ` : 'หมดเวลาตัดสินใจ',
          submittedAt: now,
        };
      }
    }

    const allSubmitted = clash.participants.every((id) =>
      Boolean(clash.submissions[id])
    );

    room.updatedAt = now;
    if (!allSubmitted) {
      return {
        save: true,
        result: {
          resolved: false,
          room: toPublicView(room, playerId),
        },
      };
    }

    const verdict = runRoomPvpClash(room, clash, now);
    room.lastPvpVerdict = verdict;
    if (room.activeClashes) {
      delete room.activeClashes[clashId];
    }

    return {
      save: true,
      result: {
        resolved: true,
        verdict,
        room: toPublicView(room, playerId),
      },
    };
  });
}

export async function leaveRoom(
  rawCode: string,
  playerId: string
): Promise<{ deleted: boolean; room: RoomPublicView | null }> {
  const code = normalizeRoomCode(rawCode);
  const adapter = getStorageAdapter();
  const existing = await adapter.get(code);
  if (!existing) {
    return { deleted: true, room: null };
  }

  try {
    const outcome = await mutateRoom<{
      deleted: boolean;
      room: RoomPublicView | null;
      shouldAutoResolve: boolean;
      nextHostId: string | null;
    }>(code, (room) => {
      const idx = room.players.findIndex((p) => p.id === playerId);
      if (idx === -1) {
        return {
          save: false,
          result: {
            deleted: false,
            room: toPublicView(room, null),
            shouldAutoResolve: false,
            nextHostId: null,
          },
        };
      }

      const removedPlayer = room.players[idx];
      room.players.splice(idx, 1);
      delete room.pendingActions[playerId];
      if (room.pendingActionsByZone) {
        for (const [zoneId, list] of Object.entries(room.pendingActionsByZone)) {
          const nextList = list.filter((a) => a.playerId !== playerId);
          if (nextList.length === 0) {
            delete room.pendingActionsByZone[zoneId];
          } else {
            room.pendingActionsByZone[zoneId] = nextList;
          }
        }
      }
      if (room.suspectVotes) {
        delete room.suspectVotes[playerId];
        for (const [voterId, targetPub] of Object.entries(room.suspectVotes)) {
          if (targetPub === removedPlayer?.publicId) {
            delete room.suspectVotes[voterId];
          }
        }
      }

      if (room.lobbyReadyIds) {
        delete room.lobbyReadyIds[playerId];
      }
      if (room.players.length === 0) {
        return {
          save: false,
          delete: true,
          result: {
            deleted: true,
            room: null,
            shouldAutoResolve: false,
            nextHostId: null,
          },
        };
      }

      if (room.hostId === playerId) {
        transferHost(room, room.players[0].id);
      }

      room.updatedAt = Date.now();
      const shouldAutoResolve =
        room.status === 'playing' &&
        !room.gameState.ended &&
        room.players.length > 0 &&
        room.players.every((p) => Boolean(room.pendingActions[p.id]));

      return {
        save: true,
        result: {
          deleted: false,
          room: toPublicView(room, null),
          shouldAutoResolve,
          nextHostId: room.hostId,
        },
      };
    });

    if (outcome.shouldAutoResolve && outcome.nextHostId) {
      const resolvedRoom = await resolveRoomTurn(code, outcome.nextHostId);
      return { deleted: false, room: resolvedRoom };
    }

    return { deleted: outcome.deleted, room: outcome.room };
  } catch (error) {
    if (error instanceof RoomError && error.code === 'ROOM_NOT_FOUND') {
      return { deleted: true, room: null };
    }
    throw error;
  }
}
