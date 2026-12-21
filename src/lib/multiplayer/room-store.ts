import { randomBytes, randomInt } from 'node:crypto';
import {
  BlobNotFoundError,
  BlobPreconditionFailedError,
  del as blobDel,
  get as blobGet,
  head as blobHead,
  put as blobPut,
} from '@vercel/blob';
import { generateNextTurn } from '@/lib/ai/director';
import { generateShowrunnerNote } from '@/lib/ai/showrunner';
import { assignPartySkills } from '@/lib/story/game-mechanics';
import { getStoryById, isCasualTheme } from '@/stories/registry';
import { applyTurnToGameState, createGameState } from '@/stories/state';
import type {
  DirectorTurnResponse,
  GameState,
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
    players: room.players.map((p) => ({
      publicId: p.publicId,
      name: p.name,
      isHost: p.isHost,
      hasSubmitted: Boolean(room.pendingActions[p.id]),
      isLobbyReady: Boolean(room.lobbyReadyIds?.[p.id]),
      isSelf: Boolean(self && p.id === self.id),
      suspectVotes: countsByPublicId[p.publicId] ?? 0,
      partySkill: room.partySkills?.[p.name] ?? null,
    })),
    maxPlayers: MAX_PLAYERS_PER_ROOM,
    enableSecretRoles:
      room.enableSecretRoles ?? !isCasualTheme(room.blueprint.theme),
    isHost: Boolean(self && self.id === room.hostId),
    selfPublicId: self?.publicId ?? null,
    selfHasSubmitted: Boolean(selfPending),
    selfSubmittedText: selfPending?.text ?? null,
    readyCount: Object.keys(room.pendingActions).length,
    lobbyReadyCount: room.players.filter((p) =>
      Boolean(room.lobbyReadyIds?.[p.id])
    ).length,
    selfLobbyReady: Boolean(self && room.lobbyReadyIds?.[self.id]),
    totalPlayers: room.players.length,
    turnVersion: room.turnVersion,
    gameState: room.gameState,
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
    currentTurn: publicCurrentTurn,
    pendingActionSummaries: getPendingActionSummaries(room),
    lastTurnActions: room.lastTurnActions,
    transcript: room.transcript,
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

      if (needsHeartbeat || shouldClaimStaleHost) {
        const expectedVersion = room.roomVersion;
        self.lastSeenAt = now;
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
  for (const p of room.players) {
    positions[p.name] = sceneMap.currentNodeId;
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
  room.showrunnerNote = null;
  initSceneMapPlayerPositions(room);
  room.suspectVotes = {};
  room.actionTimeline = [];
  room.turnVersion = 1;
  room.pendingActions = {};
  room.lastTurnActions = [];
  room.transcript = segmentsToTranscript(
    room.blueprint,
    room.currentTurn,
    1
  ).slice(-MAX_TRANSCRIPT_ENTRIES);
  room.updatedAt = now;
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
    room.showrunnerNote = null;
    initSceneMapPlayerPositions(room);
    room.suspectVotes = {};
    room.actionTimeline = [];
    room.status = 'playing';
    room.turnVersion += 1;
    room.pendingActions = {};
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
  options?: { force?: boolean; timeoutAction?: string }
): Promise<RoomPublicView> {
  type ClaimResult =
    | { alreadyResolving: true; view: RoomPublicView }
    | {
        alreadyResolving: false;
        code: string;
        blueprint: StoryBlueprint;
        gameState: GameState;
        playerNames: string[];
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

    const submittedActions = Object.values(room.pendingActions).sort(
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
    const turn = await generateNextTurn(
      claimed.blueprint,
      claimed.gameState,
      combinedInput,
      undefined,
      claimed.playerNames,
      claimed.secretRoleRoster,
      claimed.accusedPlayer,
      {
        partyContext: {
          actions: actionSummaries,
          playerSkills: claimed.partySkills,
          showrunnerNote: claimed.showrunnerNote,
        },
      }
    );

    // Phase 2: Persist resolved turn via CAS (preserves any player who late-joined during LLM generation)
    const saved = await mutateRoom(claimed.code, (room) => {
      const updatedState = applyTurnToGameState(
        room.gameState,
        turn,
        combinedInput,
        { maxHistory: MAX_HISTORY_ENTRIES }
      );

      let resolvedWhisper: MultiplayerRoom['secretWhisper'] = null;
      if (turn.secretWhisper) {
        const targetNorm = turn.secretWhisper.targetPlayerName
          .trim()
          .toLowerCase();
        const matchedPlayer = room.players.find(
          (p) => p.name.trim().toLowerCase() === targetNorm
        );
        const resolvedName =
          matchedPlayer?.name ?? turn.secretWhisper.targetPlayerName.trim();
        resolvedWhisper = {
          targetPlayerName: resolvedName,
          text: turn.secretWhisper.text,
          targetPublicId: matchedPlayer?.publicId ?? null,
        };

        const whisperHistoryEntry = {
          role: 'director' as const,
          summary: `[กระซิบส่วนตัวถึง ${resolvedName}: ${turn.secretWhisper.text}]`,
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

      room.peakTension = Math.max(
        room.peakTension ?? room.gameState.tension,
        updatedState.tension
      );
      room.secretWhisper = resolvedWhisper;
      room.gameState = updatedState;
      room.currentTurn = sanitizedTurn;
      room.turnVersion = nextVersion;
      room.pendingActions = {};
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
      room.status = turn.ended ? 'ended' : 'playing';
      room.updatedAt = Date.now();

      return {
        save: true,
        result: {
          view: toPublicView(room, requesterId),
          showrunnerParams: !turn.ended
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
  rawText: string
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

    // Idempotent: if player already submitted for this turn, return current state without overwriting
    if (room.pendingActions[player.id]) {
      return {
        save: false,
        result: {
          code: room.code,
          allSubmitted: false,
          view: toPublicView(room, playerId),
        },
      };
    }

    const now = Date.now();
    player.lastSeenAt = now;
    room.pendingActions[player.id] = {
      playerId: player.id,
      playerPublicId: player.publicId,
      playerName: player.name,
      text,
      submittedAt: now,
    };
    room.updatedAt = now;

    const allSubmitted = room.players.every((p) =>
      Boolean(room.pendingActions[p.id])
    );

    return {
      save: true,
      result: {
        code: room.code,
        allSubmitted,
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
