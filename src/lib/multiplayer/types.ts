import type {
  DirectorTurnResponse,
  GameState,
  StoryBlueprint,
} from '@/stories/types';

export type RoomStatus = 'lobby' | 'playing' | 'resolving' | 'ended';

export interface RoomPlayer {
  /** Secret opaque token returned only to this player on create/join. */
  id: string;
  /** Non-secret identifier safe to share with everyone in the room. */
  publicId: string;
  name: string;
  isHost: boolean;
  joinedAt: number;
  lastSeenAt: number;
}

export interface PendingAction {
  playerId: string;
  playerPublicId: string;
  playerName: string;
  text: string;
  submittedAt: number;
}

export interface RoomTranscriptEntry {
  id: string;
  speakerLabel: string;
  text: string;
  isPlayer?: boolean;
  turnVersion: number;
}

export interface RoomActionSummary {
  playerName: string;
  text: string;
}

export interface MultiplayerRoom {
  code: string;
  status: RoomStatus;
  storyId: string;
  blueprint: StoryBlueprint;
  hostId: string;
  players: RoomPlayer[];
  gameState: GameState;
  currentTurn: DirectorTurnResponse;
  turnVersion: number;
  pendingActions: Record<string, PendingAction>;
  lastTurnActions: RoomActionSummary[];
  transcript: RoomTranscriptEntry[];
  createdAt: number;
  updatedAt: number;
}

export interface RoomPublicPlayer {
  publicId: string;
  name: string;
  isHost: boolean;
  hasSubmitted: boolean;
  isSelf: boolean;
}

export interface RoomPublicView {
  code: string;
  status: RoomStatus;
  storyId: string;
  storyTitle: string;
  storySubtitle: string;
  blueprint: StoryBlueprint;
  players: RoomPublicPlayer[];
  maxPlayers: number;
  isHost: boolean;
  selfPublicId: string | null;
  selfHasSubmitted: boolean;
  selfSubmittedText: string | null;
  readyCount: number;
  totalPlayers: number;
  turnVersion: number;
  gameState: GameState;
  currentTurn: DirectorTurnResponse;
  lastTurnActions: RoomActionSummary[];
  transcript: RoomTranscriptEntry[];
  updatedAt: number;
}
