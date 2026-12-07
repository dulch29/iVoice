import { randomBytes, randomInt } from 'node:crypto';
import { generateNextTurn } from '@/lib/ai/director';
import { getStoryById } from '@/stories/registry';
import { createGameState } from '@/stories/state';
import type {
  DirectorTurnResponse,
  GameState,
  SpeakerId,
  StoryBlueprint,
} from '@/stories/types';
import type {
  MultiplayerRoom,
  PendingAction,
  RoomActionSummary,
  RoomPlayer,
  RoomPublicView,
  RoomTranscriptEntry,
} from './types';

// Excludes ambiguous characters 0/O and 1/I
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LENGTH = 4;
export const MAX_PLAYERS_PER_ROOM = 4;
const MAX_CONCURRENT_ROOMS = 200;
const ROOM_TTL_MS = 60 * 60_000; // 60 minutes of inactivity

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
};

const roomStore: Map<string, MultiplayerRoom> =
  globalForRooms.__ivoiceRooms ?? new Map<string, MultiplayerRoom>();
globalForRooms.__ivoiceRooms = roomStore;

export function normalizeRoomCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function sanitizePlayerName(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 24);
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

function generateRoomCode(): string {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    let code = '';
    for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
      code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
    }
    if (!roomStore.has(code)) {
      return code;
    }
  }
  throw new RoomError(
    503,
    'ROOM_CAPACITY',
    'ไม่สามารถสร้างรหัสห้องได้ในขณะนี้ กรุณาลองใหม่'
  );
}

function pruneExpiredRooms(now: number): void {
  for (const [code, room] of roomStore.entries()) {
    if (now - room.updatedAt > ROOM_TTL_MS) {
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

function formatSpeakerLabel(
  blueprint: StoryBlueprint,
  speaker: SpeakerId
): string {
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

function toPublicView(
  room: MultiplayerRoom,
  viewerPlayerId?: string | null
): RoomPublicView {
  const self = viewerPlayerId
    ? room.players.find((p) => p.id === viewerPlayerId) ?? null
    : null;
  const selfPending = self ? room.pendingActions[self.id] : undefined;

  return {
    code: room.code,
    status: room.status,
    storyId: room.storyId,
    storyTitle: room.blueprint.title,
    storySubtitle: room.blueprint.subtitle,
    blueprint: room.blueprint,
    players: room.players.map((p) => ({
      publicId: p.publicId,
      name: p.name,
      isHost: p.isHost,
      hasSubmitted: Boolean(room.pendingActions[p.id]),
      isSelf: Boolean(self && p.id === self.id),
    })),
    maxPlayers: MAX_PLAYERS_PER_ROOM,
    isHost: Boolean(self && self.id === room.hostId),
    selfPublicId: self?.publicId ?? null,
    selfHasSubmitted: Boolean(selfPending),
    selfSubmittedText: selfPending?.text ?? null,
    readyCount: Object.keys(room.pendingActions).length,
    totalPlayers: room.players.length,
    turnVersion: room.turnVersion,
    gameState: room.gameState,
    currentTurn: room.currentTurn,
    lastTurnActions: room.lastTurnActions,
    transcript: room.transcript,
    updatedAt: room.updatedAt,
  };
}

function getRoomOrThrow(rawCode: string): MultiplayerRoom {
  const now = Date.now();
  pruneExpiredRooms(now);
  const code = normalizeRoomCode(rawCode);
  const room = roomStore.get(code);
  if (!room) {
    throw new RoomError(404, 'ROOM_NOT_FOUND', 'ไม่พบห้องนี้ หรือห้องหมดอายุแล้ว');
  }
  return room;
}

export async function createRoom(params: {
  hostName: string;
  storyId: string;
  customBlueprint?: StoryBlueprint;
}): Promise<{ room: RoomPublicView; playerId: string; code: string }> {
  const now = Date.now();
  pruneExpiredRooms(now);

  const blueprint = getStoryById(params.storyId) ?? params.customBlueprint;
  if (!blueprint) {
    throw new RoomError(404, 'STORY_NOT_FOUND', 'ไม่พบเรื่องราวที่เลือก');
  }

  const hostName = sanitizePlayerName(params.hostName);
  const hostId = generateSecretPlayerId();
  const code = generateRoomCode();
  const initialState = createGameState(blueprint);

  const hostPlayer: RoomPlayer = {
    id: hostId,
    publicId: generatePublicPlayerId(),
    name: hostName,
    isHost: true,
    joinedAt: now,
    lastSeenAt: now,
  };

  const room: MultiplayerRoom = {
    code,
    status: 'lobby',
    storyId: blueprint.id,
    blueprint,
    hostId,
    players: [hostPlayer],
    gameState: initialState,
    currentTurn: blueprint.openingTurn,
    turnVersion: 0,
    pendingActions: {},
    lastTurnActions: [],
    transcript: [],
    createdAt: now,
    updatedAt: now,
  };

  roomStore.set(code, room);

  return {
    code,
    playerId: hostId,
    room: toPublicView(room, hostId),
  };
}

export async function getRoom(
  rawCode: string,
  playerId?: string | null
): Promise<RoomPublicView | null> {
  const now = Date.now();
  pruneExpiredRooms(now);
  const code = normalizeRoomCode(rawCode);
  const room = roomStore.get(code);
  if (!room) return null;

  if (playerId) {
    const player = room.players.find((p) => p.id === playerId);
    if (player) {
      player.lastSeenAt = now;
    }
  }
  return toPublicView(room, playerId);
}

export async function joinRoom(
  rawCode: string,
  rawName: string
): Promise<{ room: RoomPublicView; playerId: string }> {
  const room = getRoomOrThrow(rawCode);
  const now = Date.now();

  if (room.status !== 'lobby') {
    throw new RoomError(
      409,
      'ROOM_ALREADY_STARTED',
      'ห้องนี้เริ่มเล่นไปแล้ว ไม่สามารถเข้าร่วมกลางเรื่องได้'
    );
  }

  if (room.players.length >= MAX_PLAYERS_PER_ROOM) {
    throw new RoomError(
      409,
      'ROOM_FULL',
      `ห้องเต็มแล้ว (สูงสุด ${MAX_PLAYERS_PER_ROOM} คน)`
    );
  }

  const baseName = sanitizePlayerName(rawName);
  const duplicateCount = room.players.filter(
    (p) => p.name.toLowerCase() === baseName.toLowerCase()
  ).length;
  const finalName =
    duplicateCount > 0 ? `${baseName} (${duplicateCount + 1})` : baseName;

  const playerId = generateSecretPlayerId();
  room.players.push({
    id: playerId,
    publicId: generatePublicPlayerId(),
    name: finalName,
    isHost: false,
    joinedAt: now,
    lastSeenAt: now,
  });
  room.updatedAt = now;

  return {
    playerId,
    room: toPublicView(room, playerId),
  };
}

export async function startRoom(
  rawCode: string,
  playerId: string
): Promise<RoomPublicView> {
  const room = getRoomOrThrow(rawCode);
  if (room.hostId !== playerId) {
    throw new RoomError(403, 'HOST_ONLY', 'เฉพาะเจ้าของห้องเท่านั้นที่เริ่มเกมได้');
  }
  if (room.status !== 'lobby') {
    return toPublicView(room, playerId);
  }

  const now = Date.now();
  room.status = 'playing';
  room.turnVersion = 1;
  room.pendingActions = {};
  room.lastTurnActions = [];
  room.transcript = segmentsToTranscript(room.blueprint, room.currentTurn, 1);
  room.updatedAt = now;

  return toPublicView(room, playerId);
}

export async function rematchRoom(
  rawCode: string,
  playerId: string
): Promise<RoomPublicView> {
  const room = getRoomOrThrow(rawCode);
  if (room.hostId !== playerId) {
    throw new RoomError(403, 'HOST_ONLY', 'เฉพาะเจ้าของห้องเท่านั้นที่เริ่มใหม่ได้');
  }
  if (room.status === 'resolving') {
    throw new RoomError(409, 'ROOM_RESOLVING', 'AI กำลังประมวลผลเทิร์นนี้อยู่');
  }

  const now = Date.now();
  room.gameState = createGameState(room.blueprint);
  room.currentTurn = room.blueprint.openingTurn;
  room.status = 'playing';
  room.turnVersion += 1;
  room.pendingActions = {};
  room.lastTurnActions = [];
  room.transcript = segmentsToTranscript(
    room.blueprint,
    room.currentTurn,
    room.turnVersion
  );
  room.updatedAt = now;

  return toPublicView(room, playerId);
}

export async function resolveRoomTurn(
  rawCode: string,
  requesterId: string,
  options?: { force?: boolean; timeoutAction?: string }
): Promise<RoomPublicView> {
  const room = getRoomOrThrow(rawCode);
  const player = room.players.find((p) => p.id === requesterId);
  if (!player) {
    throw new RoomError(403, 'NOT_IN_ROOM', 'คุณไม่ได้อยู่ในห้องนี้');
  }

  if (options?.force && room.hostId !== requesterId) {
    throw new RoomError(
      403,
      'HOST_ONLY',
      'เฉพาะเจ้าของห้องเท่านั้นที่กดให้ AI ตัดสินก่อนได้'
    );
  }

  if (room.status === 'resolving') {
    return toPublicView(room, requesterId);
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

  // Atomic synchronous lock BEFORE any await to prevent double LLM calls
  room.status = 'resolving';
  room.updatedAt = Date.now();

  const combinedInput =
    submittedActions.length > 0
      ? formatCombinedMultiplayerInput(submittedActions)
      : timeoutText!;

  const actionSummaries: RoomActionSummary[] =
    submittedActions.length > 0
      ? submittedActions.map((a) => ({
          playerName: a.playerName,
          text: a.text,
        }))
      : [{ playerName: 'หมดเวลา', text: timeoutText! }];

  const playerNames = room.players.map((p) => p.name);

  try {
    const turn = await generateNextTurn(
      room.blueprint,
      room.gameState,
      combinedInput,
      undefined,
      playerNames
    );

    const nextTension = Math.max(
      0,
      Math.min(100, room.gameState.tension + (turn.tensionDelta || 0))
    );
    const mergedClues = Array.from(
      new Set([...room.gameState.cluesFound, ...(turn.newClues || [])])
    );

    const updatedState: GameState = {
      ...room.gameState,
      clockTime: turn.clockTime,
      currentBeat: turn.currentBeat,
      turnCount: room.gameState.turnCount + 1,
      tension: nextTension,
      trust: {
        mint: Math.max(
          0,
          Math.min(
            100,
            room.gameState.trust.mint + (turn.trustDelta?.mint || 0)
          )
        ),
        knight: Math.max(
          0,
          Math.min(
            100,
            room.gameState.trust.knight + (turn.trustDelta?.knight || 0)
          )
        ),
      },
      cluesFound: mergedClues,
      history: [
        ...room.gameState.history,
        { role: 'user', summary: combinedInput },
        {
          role: 'director',
          summary: turn.segments.map((s) => s.text).join(' '),
        },
      ],
      worldState: turn.worldState ?? room.gameState.worldState,
      inkStateJson: turn.inkStateJson ?? room.gameState.inkStateJson,
      ended: turn.ended,
      endingId: turn.endingId,
      endingTitle: turn.endingTitle,
      endingSummary: turn.endingSummary,
    };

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

    room.gameState = updatedState;
    room.currentTurn = turn;
    room.turnVersion = nextVersion;
    room.pendingActions = {};
    room.lastTurnActions = actionSummaries;
    room.transcript = [...room.transcript, ...playerEntries, ...directorEntries];
    room.status = turn.ended ? 'ended' : 'playing';
    room.updatedAt = Date.now();

    return toPublicView(room, requesterId);
  } catch (error) {
    // Release lock on unexpected error so room never freezes in resolving state
    room.status = 'playing';
    room.updatedAt = Date.now();
    throw error;
  }
}

export async function submitRoomAction(
  rawCode: string,
  playerId: string,
  rawText: string
): Promise<{ room: RoomPublicView; autoResolved: boolean }> {
  const room = getRoomOrThrow(rawCode);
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

  const text = rawText.trim();
  if (!text) {
    throw new RoomError(400, 'EMPTY_ACTION', 'กรุณาพูดหรือพิมพ์การกระทำของคุณ');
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

  if (allSubmitted) {
    const resolvedView = await resolveRoomTurn(room.code, playerId);
    return { room: resolvedView, autoResolved: true };
  }

  return { room: toPublicView(room, playerId), autoResolved: false };
}

export async function leaveRoom(
  rawCode: string,
  playerId: string
): Promise<{ deleted: boolean; room: RoomPublicView | null }> {
  const code = normalizeRoomCode(rawCode);
  const room = roomStore.get(code);
  if (!room) {
    return { deleted: true, room: null };
  }

  const idx = room.players.findIndex((p) => p.id === playerId);
  if (idx === -1) {
    return { deleted: false, room: toPublicView(room, null) };
  }

  room.players.splice(idx, 1);
  delete room.pendingActions[playerId];

  if (room.players.length === 0) {
    roomStore.delete(code);
    return { deleted: true, room: null };
  }

  if (room.hostId === playerId) {
    room.hostId = room.players[0].id;
    room.players[0].isHost = true;
  }

  room.updatedAt = Date.now();
  return { deleted: false, room: toPublicView(room, null) };
}
