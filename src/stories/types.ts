export type SpeakerId = 'narrator' | 'mint' | 'knight' | 'tape';

export type MoodType =
  | 'eerie'
  | 'tense'
  | 'panic'
  | 'whisper'
  | 'revelation'
  | 'calm';

export type SfxCue =
  | 'none'
  | 'tape_click'
  | 'door_lock'
  | 'footsteps'
  | 'knock'
  | 'power_out'
  | 'phone_buzz'
  | 'heartbeat_spike'
  | 'whisper_sting'
  | 'radio_static'
  | 'car_horn_distant'
  | 'brakes_screech'
  | 'intercom_buzz'
  | 'smart_lock_beep'
  | 'door_creak'
  | 'gps_chime'
  | 'flashlight_click'
  | 'teacup_clink'
  | 'elevator_ding'
  | 'ending_sting_dark'
  | 'ending_sting_relief'
  | 'crisis_alarm'
  | 'water_splash'
  | 'bats_flutter'
  | 'wood_creak'
  | 'jungle_wind';

export type VoiceDspProfile =
  | 'room_human'
  | 'haunted_tape'
  | 'digital_recorder'
  | 'car_radio'
  | 'intercom'
  | 'phone_call';

export type CastRegister =
  | 'peer'
  | 'senior_polite'
  | 'formal_guard'
  | 'mysterious'
  | 'narrator';

export type VoiceProviderType =
  | 'local'
  | 'elevenlabs'
  | 'gemini'
  | 'openai'
  | 'azure'
  | 'edge'
  | 'gtts'
  | 'browser';

export type AmbientProfile = 'room' | 'car' | 'condo' | 'forest' | 'silent';

export type StoryTheme =
  | 'classic-horror'
  | 'psychological-horror'
  | 'mystery'
  | 'social-thriller'
  | 'panic-comedy'
  | 'fantasy-isekai'
  | 'action-shonen'
  | 'sci-fi-cyberpunk'
  | 'romcom-drama'
  | 'slice-of-life'
  | 'chaos-meme'
  | 'custom';

export type NarrativeFrame = 'storyline' | 'diverged';

export type EndingOutcome = 'good' | 'neutral' | 'bad';

export interface OffScriptState {
  situation: string;
  threatStatus: string;
  escapeProgress: number;
  stakes: string;
}

export interface CompanionConfig {
  enabled: boolean;
  name: string;
  personality: string;
  speechStyle: string;
}

export type MapNodeKind = 'outdoor' | 'room' | 'danger' | 'landmark';

export type MapNodeStatus = 'visited' | 'discovered' | 'hinted';

export type MapItemStatus = 'spotted' | 'carried' | 'used' | 'lost';

export interface SceneMapNode {
  id: string;
  label: string;
  kind: MapNodeKind;
  status: MapNodeStatus;
  gridX: number;
  gridY: number;
  imageKey?: string;
  description?: string;
}

export interface SceneMapEdge {
  from: string;
  to: string;
  blocked?: boolean;
}

export interface SceneMapItem {
  id: string;
  name: string;
  nodeId: string;
  status: MapItemStatus;
  hint?: string;
}

export type ActionOutcomeTier = 'critical' | 'success' | 'mixed' | 'chaos_fail';

export interface PartySkill {
  id: string;
  title: string;
  bonusHint: string;
  keywords: string[];
}

export interface PlayerActionOutcome {
  playerName: string;
  roll: number;
  bonus?: number;
  tier: ActionOutcomeTier;
  tag: string;
  brokeRule?: boolean;
  comboWith?: string;
}

export interface SceneMapState {
  currentNodeId: string;
  nodes: SceneMapNode[];
  edges: SceneMapEdge[];
  items: SceneMapItem[];
  playerPositions?: Record<string, string>;
  threatNodeId?: string;
  scoutNodeId?: string;
  scoutNote?: string;
}

export interface SceneMapDelta {
  moveToNodeId?: string;
  playerMoves?: Record<string, string>;
  discoverNodes?: Array<{
    id: string;
    label: string;
    kind: MapNodeKind;
    status?: 'discovered' | 'hinted';
    connectFromNodeId?: string;
    imageKey?: string;
    description?: string;
  }>;
  blockEdge?: {
    from: string;
    to: string;
    blocked: boolean;
  };
  upsertItems?: Array<{
    id: string;
    name: string;
    nodeId?: string;
    status: MapItemStatus;
    hint?: string;
  }>;
  threatNodeId?: string | null;
  scoutNodeId?: string | null;
  scoutNote?: string | null;
}

export interface NarrationSegment {
  speaker: SpeakerId;
  mood: MoodType;
  deliveryNote: string;
  text: string;
  spokenText?: string;
  audioUrl?: string;
  prePauseMs?: number;
  pauseMs: number;
  sfx?: SfxCue;
}

export interface StoryChoice {
  id: string;
  label: string;
  hint?: string;
}

export interface HistoryEntry {
  role: 'user' | 'director';
  summary: string;
}

export interface WorldState {
  location: string;
  locationLabel: string;
  tapeState: 'playing' | 'stopped' | 'broken' | 'rewound' | 'thrown_away';
  doorState: 'locked' | 'forced_open' | 'barricaded';
  lightsOn: boolean;
  mintStatus: string;
  knightStatus: string;
  inventory: string[];
  activeThreads: string[];
  minutesLeft: number;
  narrativeFrame?: NarrativeFrame;
  offScript?: OffScriptState;
  sceneMap?: SceneMapState;
  /** Episode-specific failure counter (rubber plantation: wrong moves upstairs) */
  mistakes?: number;
}

export interface GameState {
  storyId: string;
  clockTime: string;
  currentBeat: number;
  turnCount: number;
  tension: number;
  trust: {
    mint: number;
    knight: number;
  };
  cluesFound: string[];
  history: HistoryEntry[];
  worldState: WorldState;
  inkStateJson?: string;
  crisisCount?: number;
  whisperCount?: number;
  actionOutcomes?: PlayerActionOutcome[];
  ended: boolean;
  endingId?: string;
  endingTitle?: string;
  endingSummary?: string;
  endingOutcome?: EndingOutcome;
}

export interface CrisisEvent {
  seconds: number;
  prompt: string;
  timeoutAction: string;
}

export interface SecretWhisper {
  targetPlayerName: string;
  text: string;
}

export interface DirectorTurnResponse {
  clockTime: string;
  currentBeat: number;
  tensionDelta: number;
  trustDelta?: {
    mint?: number;
    knight?: number;
  };
  newClues?: string[];
  segments: NarrationSegment[];
  choices: StoryChoice[];
  crisis?: CrisisEvent;
  secretWhisper?: SecretWhisper;
  worldState?: WorldState;
  inkStateJson?: string;
  crisisCount?: number;
  whisperCount?: number;
  actionOutcomes?: PlayerActionOutcome[];
  ended: boolean;
  endingId?: string;
  endingTitle?: string;
  endingSummary?: string;
  endingOutcome?: EndingOutcome;
  mode: 'gemini' | 'demo';
}

export interface CastMember {
  id: SpeakerId;
  name: string;
  gender: 'male' | 'female';
  role: string;
  voiceName: string;
  voiceDescription: string;
  register?: CastRegister;
  dspProfile?: VoiceDspProfile;
}

export interface StoryBeat {
  beat: number;
  clockTime: string;
  title: string;
  goal: string;
}

export interface StoryEnding {
  id: string;
  title: string;
  conditionSummary: string;
}

export interface StoryBlueprint {
  id: string;
  title: string;
  subtitle: string;
  theme?: StoryTheme;
  customTheme?: string;
  goal?: string;
  deadline?: string;
  containment?: string;
  specialRules?: string[];
  keyClues?: string[];
  setting: string;
  premise: string;
  openingSummary?: string;
  ambience?: AmbientProfile;
  backgroundImage?: string;
  companionMode?: CompanionConfig;
  locationImages?: Record<string, string>;
  truthSheet: string;
  initialWorldState: WorldState;
  cast: Record<SpeakerId, CastMember>;
  beats: StoryBeat[];
  endings: StoryEnding[];
  openingTurn: DirectorTurnResponse;
}
