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
  | 'crisis_alarm';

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

export type AmbientProfile = 'room' | 'car' | 'condo';

export type StoryTheme =
  | 'classic-horror'
  | 'psychological-horror'
  | 'mystery'
  | 'social-thriller'
  | 'panic-comedy';

export type NarrativeFrame = 'storyline' | 'diverged';

export type EndingOutcome = 'good' | 'neutral' | 'bad';

export interface OffScriptState {
  situation: string;
  threatStatus: string;
  escapeProgress: number;
  stakes: string;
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
