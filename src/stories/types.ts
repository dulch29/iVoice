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
  | 'brakes_screech';

export type VoiceProviderType =
  | 'elevenlabs'
  | 'gemini'
  | 'openai'
  | 'azure'
  | 'edge'
  | 'gtts'
  | 'browser';

export type AmbientProfile = 'room' | 'car';

export type StoryTheme =
  | 'classic-horror'
  | 'psychological-horror'
  | 'mystery';

export interface NarrationSegment {
  speaker: SpeakerId;
  mood: MoodType;
  deliveryNote: string;
  text: string;
  spokenText?: string;
  audioUrl?: string;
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
  ended: boolean;
  endingId?: string;
  endingTitle?: string;
  endingSummary?: string;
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
  ended: boolean;
  endingId?: string;
  endingTitle?: string;
  endingSummary?: string;
  mode: 'gemini' | 'demo';
}

export interface CastMember {
  id: SpeakerId;
  name: string;
  gender: 'male' | 'female';
  role: string;
  voiceName: string;
  voiceDescription: string;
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
  truthSheet: string;
  initialWorldState: WorldState;
  cast: Record<SpeakerId, CastMember>;
  beats: StoryBeat[];
  endings: StoryEnding[];
  openingTurn: DirectorTurnResponse;
}
