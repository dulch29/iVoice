import { z } from 'zod';

export const SpeakerIdSchema = z.enum(['narrator', 'mint', 'knight', 'tape']);

export const MoodTypeSchema = z.enum([
  'eerie',
  'tense',
  'panic',
  'whisper',
  'revelation',
  'calm',
]);

export const SfxCueSchema = z.enum([
  'none',
  'tape_click',
  'door_lock',
  'footsteps',
  'knock',
  'power_out',
  'phone_buzz',
  'heartbeat_spike',
  'whisper_sting',
  'radio_static',
  'car_horn_distant',
  'brakes_screech',
  'intercom_buzz',
  'smart_lock_beep',
  'door_creak',
  'gps_chime',
  'flashlight_click',
  'teacup_clink',
  'elevator_ding',
  'ending_sting_dark',
  'ending_sting_relief',
  'crisis_alarm',
]);

export const VoiceDspProfileSchema = z.enum([
  'room_human',
  'haunted_tape',
  'digital_recorder',
  'car_radio',
  'intercom',
  'phone_call',
]);

export const CastRegisterSchema = z.enum([
  'peer',
  'senior_polite',
  'formal_guard',
  'mysterious',
  'narrator',
]);

export const AmbientProfileSchema = z.enum(['room', 'car', 'condo']);

const SAFE_AUDIO_URL_REGEX = /^\/audio\/[a-zA-Z0-9/_-]+\.(mp3|wav|ogg|opus)$/;
const SAFE_IMAGE_URL_REGEX = /^\/images\/[a-zA-Z0-9/_-]+\.(jpg|jpeg|png|webp)$/;

export const SegmentSchema = z.object({
  speaker: SpeakerIdSchema,
  mood: MoodTypeSchema,
  deliveryNote: z.string().min(1).max(250),
  text: z.string().min(1).max(600),
  spokenText: z.string().min(1).max(800),
  audioUrl: z.string().regex(SAFE_AUDIO_URL_REGEX).optional(),
  prePauseMs: z.number().int().min(0).max(2000).optional(),
  pauseMs: z.number().int().min(150).max(2000),
  sfx: SfxCueSchema.optional(),
});

export const NarrativeFrameSchema = z.enum(['storyline', 'diverged']);

export const EndingOutcomeSchema = z.enum(['good', 'neutral', 'bad']);

export const OffScriptStateSchema = z.object({
  situation: z.string().min(1).max(240),
  threatStatus: z.string().min(1).max(240),
  escapeProgress: z.number().int().min(0).max(100),
  stakes: z.string().min(1).max(240),
});

export const WorldStateSchema = z.object({
  location: z.string().max(120),
  locationLabel: z.string().max(120),
  tapeState: z.enum(['playing', 'stopped', 'broken', 'rewound', 'thrown_away']),
  doorState: z.enum(['locked', 'forced_open', 'barricaded']),
  lightsOn: z.boolean(),
  mintStatus: z.string().max(300),
  knightStatus: z.string().max(300),
  inventory: z.array(z.string().max(200)).max(20),
  activeThreads: z.array(z.string().max(200)).max(20),
  minutesLeft: z.number(),
  narrativeFrame: NarrativeFrameSchema.optional(),
  offScript: OffScriptStateSchema.optional(),
});

export const CastMemberSchema = z.object({
  id: SpeakerIdSchema,
  name: z.string().min(1).max(80),
  gender: z.enum(['male', 'female']),
  role: z.string().min(1).max(200),
  voiceName: z.string().min(1).max(60),
  voiceDescription: z.string().min(1).max(300),
  register: CastRegisterSchema.optional(),
  dspProfile: VoiceDspProfileSchema.optional(),
});

export const StoryBeatSchema = z.object({
  beat: z.number().int().min(1),
  clockTime: z.string().min(1).max(20),
  title: z.string().min(1).max(120),
  goal: z.string().min(1).max(300),
});

export const StoryEndingSchema = z.object({
  id: z.string().min(1).max(80),
  title: z.string().min(1).max(160),
  conditionSummary: z.string().min(1).max(400),
});

export const CrisisEventSchema = z.object({
  seconds: z.number().int().min(8).max(20),
  prompt: z.string().min(1).max(160),
  timeoutAction: z.string().min(1).max(160),
});

export const DirectorTurnResponseSchema = z.object({
  clockTime: z.string().min(1),
  currentBeat: z.number().int().min(1),
  tensionDelta: z.number(),
  trustDelta: z
    .object({
      mint: z.number().optional(),
      knight: z.number().optional(),
    })
    .optional(),
  newClues: z.array(z.string()).optional(),
  segments: z.array(SegmentSchema).min(1).max(4),
  choices: z.array(
    z.object({
      id: z.string().min(1),
      label: z.string().min(1),
      hint: z.string().optional(),
    })
  ),
  crisis: CrisisEventSchema.optional(),
  worldState: WorldStateSchema.optional(),
  inkStateJson: z.string().optional(),
  ended: z.boolean(),
  endingId: z.string().optional(),
  endingTitle: z.string().optional(),
  endingSummary: z.string().optional(),
  endingOutcome: EndingOutcomeSchema.optional(),
  mode: z.enum(['gemini', 'demo']),
});

export const StoryThemeSchema = z.enum([
  'classic-horror',
  'psychological-horror',
  'mystery',
  'social-thriller',
  'panic-comedy',
]);

export const StoryBlueprintSchema = z.object({
  id: z.string().min(1).max(100),
  title: z.string().min(1).max(200),
  subtitle: z.string().min(1).max(200),
  theme: StoryThemeSchema.optional(),
  goal: z.string().max(400).optional(),
  deadline: z.string().max(200).optional(),
  containment: z.string().max(1000).optional(),
  specialRules: z.array(z.string().max(300)).max(6).optional(),
  keyClues: z.array(z.string().max(300)).max(6).optional(),
  setting: z.string().min(1).max(1000),
  premise: z.string().min(1).max(1000),
  openingSummary: z.string().max(500).optional(),
  ambience: AmbientProfileSchema.optional(),
  backgroundImage: z.string().max(300).regex(SAFE_IMAGE_URL_REGEX).optional(),
  truthSheet: z.string().min(1).max(4000),
  initialWorldState: WorldStateSchema,
  cast: z.object({
    narrator: CastMemberSchema,
    mint: CastMemberSchema,
    knight: CastMemberSchema,
    tape: CastMemberSchema,
  }),
  beats: z.array(StoryBeatSchema).min(1).max(8),
  endings: z.array(StoryEndingSchema).min(1).max(6),
  openingTurn: DirectorTurnResponseSchema,
});
