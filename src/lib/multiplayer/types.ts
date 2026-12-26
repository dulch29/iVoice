import type {
  CastAssignment,
  DirectorTurnResponse,
  GameState,
  PartySkill,
  PvpClashState,
  PvpVerdict,
  SecretWhisper,
  StoryBlueprint,
} from '@/stories/types';

export type RoomStatus = 'lobby' | 'playing' | 'resolving' | 'ended';

export type SecretRoleId = 'survivor' | 'saboteur';

export interface PlayerSecretRole {
  id: SecretRoleId;
  title: string;
  objective: string;
  /** Asymmetric private intel shown only to this player. */
  intel?: string;
}

export interface ActionTimelineEntry {
  turnVersion: number;
  clockTime: string;
  actions: RoomActionSummary[];
}

export interface VoteVerdict {
  caughtSaboteur: boolean;
  topAccusedName: string | null;
  topVoteCount: number;
  saboteurName: string | null;
  summary: string;
}

export interface RevealedPlayerRole {
  publicId: string;
  name: string;
  roleId: SecretRoleId;
  roleTitle: string;
}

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
  nodeId?: string;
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

export interface RoomSecretWhisper extends SecretWhisper {
  targetPublicId?: string | null;
}

export interface MultiplayerRoom {
  code: string;
  roomVersion: number;
  status: RoomStatus;
  storyId: string;
  blueprint: StoryBlueprint;
  hostId: string;
  players: RoomPlayer[];
  gameState: GameState;
  peakTension: number;
  currentTurn: DirectorTurnResponse;
  secretWhisper: RoomSecretWhisper | null;
  /** Whether secret roles (saboteur/chaos agent) are enabled for this room. */
  enableSecretRoles?: boolean;
  /** Secret role per player.id (server-side only; never leaked to other players while playing). */
  secretRoles?: Record<string, PlayerSecretRole>;
  /** Lobby ready check keyed by player.id -> true. */
  lobbyReadyIds?: Record<string, boolean>;
  /** Assigned party skill per player.name (server-side + public self/player view). */
  partySkills?: Record<string, PartySkill>;
  /** Concise AI showrunner note generated asynchronously after each resolved turn. */
  showrunnerNote?: string | null;
  /** Suspect votes keyed by voter player.id -> accused player.publicId. */
  suspectVotes?: Record<string, string>;
  /** History of what each player secretly submitted per turn (revealed only when ended). */
  actionTimeline?: ActionTimelineEntry[];
  /** Cast assignments for playableCast (human/bot + disconnect fallback). */
  castAssignments?: CastAssignment[];
  /** Zone-grouped pending actions keyed by nodeId for independent clock resolution. */
  pendingActionsByZone?: Record<string, PendingAction[]>;
  /** Active simultaneous 15s PvP clashes keyed by clashId. */
  activeClashes?: Record<string, PvpClashState>;
  /** Latest resolved PvP verdict for director narration/UI display. */
  lastPvpVerdict?: PvpVerdict | null;
  /** Number of dialogue turns consumed per NPC id. */
  npcTurnsUsed?: Record<string, number>;
  /** Per-zone turn version counters for split-party independent clocks. */
  zoneTurnVersions?: Record<string, number>;
  /** Per-zone private Director turns keyed by nodeId (innerVoiceMode). */
  zoneTurns?: Record<string, DirectorTurnResponse>;
  /** Per-zone private transcripts keyed by nodeId (innerVoiceMode). */
  zoneTranscripts?: Record<string, RoomTranscriptEntry[]>;
  /** Per-player personalized Director turns keyed by player.id. */
  playerTurns?: Record<string, DirectorTurnResponse>;
  /** Per-player personalized transcripts keyed by player.id. */
  playerTranscripts?: Record<string, RoomTranscriptEntry[]>;
  /** Per-player HP keyed by player.id (server-side source of truth). */
  playerHp?: Record<string, number>;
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
  isLobbyReady?: boolean;
  isSelf: boolean;
  suspectVotes?: number;
  partySkill?: PartySkill | null;
  castId?: string | null;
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
  enableSecretRoles?: boolean;
  isHost: boolean;
  selfPublicId: string | null;
  selfCastId?: string | null;
  selfHp?: number;
  selfMaxHp?: number;
  selfAlive?: boolean;
  selfZoneNodeId?: string | null;
  selfTurnVersion?: number;
  playerHp?: Record<string, number>;
  selfHasSubmitted: boolean;
  selfSubmittedText: string | null;
  readyCount: number;
  lobbyReadyCount?: number;
  selfLobbyReady?: boolean;
  totalPlayers: number;
  turnVersion: number;
  gameState: GameState;
  peakTension: number;
  selfSecretWhisper: string | null;
  selfSecretRole?: PlayerSecretRole | null;
  selfPartySkill?: PartySkill | null;
  selfSuspectTargetId?: string | null;
  revealedRoles?: RevealedPlayerRole[] | null;
  voteVerdict?: VoteVerdict | null;
  actionTimeline?: ActionTimelineEntry[] | null;
  currentTurn: DirectorTurnResponse;
  pendingActionSummaries: RoomActionSummary[];
  lastTurnActions: RoomActionSummary[];
  transcript: RoomTranscriptEntry[];
  castAssignments?: CastAssignment[];
  pendingActionsByZone?: Record<string, RoomActionSummary[]>;
  activeClashes?: Record<string, PvpClashState>;
  lastPvpVerdict?: PvpVerdict | null;
  npcTurnsUsed?: Record<string, number>;
  updatedAt: number;
}
