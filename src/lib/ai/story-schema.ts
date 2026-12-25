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
  'water_splash',
  'bats_flutter',
  'wood_creak',
  'jungle_wind',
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

export const AmbientProfileSchema = z.enum(['room', 'car', 'condo', 'forest', 'silent']);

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

export const CompanionConfigSchema = z.object({
  enabled: z.boolean(),
  name: z.string().min(1).max(80),
  personality: z.string().min(1).max(300),
  speechStyle: z.string().min(1).max(300),
});

export const MapNodeKindSchema = z.enum(['outdoor', 'room', 'danger', 'landmark']);

export const MapNodeStatusSchema = z.enum(['visited', 'discovered', 'hinted']);

export const MapItemStatusSchema = z.enum(['spotted', 'carried', 'used', 'lost']);

export const SceneMapNodeSchema = z.object({
  id: z.string().min(1).max(80),
  label: z.string().min(1).max(120),
  kind: MapNodeKindSchema,
  status: MapNodeStatusSchema,
  gridX: z.number().int(),
  gridY: z.number().int(),
  imageKey: z.string().max(120).optional(),
  description: z.string().max(300).optional(),
});

export const SceneMapEdgeSchema = z.object({
  from: z.string().min(1).max(80),
  to: z.string().min(1).max(80),
  blocked: z.boolean().optional(),
});

export const SceneMapItemSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().min(1).max(120),
  nodeId: z.string().min(1).max(80),
  status: MapItemStatusSchema,
  hint: z.string().max(240).optional(),
});

export const ActionOutcomeTierSchema = z.enum([
  'critical',
  'success',
  'mixed',
  'chaos_fail',
]);

export const PartySkillSchema = z.object({
  id: z.string().min(1).max(80),
  title: z.string().min(1).max(120),
  bonusHint: z.string().min(1).max(240),
  keywords: z.array(z.string().min(1).max(80)),
});

export const PlayerActionOutcomeSchema = z.object({
  playerName: z.string().min(1).max(80),
  roll: z.number(),
  bonus: z.number().optional(),
  tier: ActionOutcomeTierSchema,
  tag: z.string().min(1).max(120),
  brokeRule: z.boolean().optional(),
  comboWith: z.string().min(1).max(80).optional(),
});

export const SceneMapTrapSchema = z.object({
  id: z.string().min(1).max(80),
  nodeId: z.string().min(1).max(80),
  ownerCastId: z.string().min(1).max(80),
  kind: z.enum(['alarm', 'snare', 'decoy']),
  armed: z.boolean(),
  counterItem: z.string().max(120).optional(),
});

export const SceneMapStateSchema = z.object({
  currentNodeId: z.string().min(1).max(80),
  nodes: z.array(SceneMapNodeSchema).max(16),
  edges: z.array(SceneMapEdgeSchema),
  items: z.array(SceneMapItemSchema),
  playerPositions: z.record(z.string(), z.string().min(1).max(80)).optional(),
  threatNodeId: z.string().min(1).max(80).optional(),
  scoutNodeId: z.string().min(1).max(80).optional(),
  scoutNote: z.string().max(240).optional(),
  traps: z.array(SceneMapTrapSchema).max(16).optional(),
});

export const SceneMapDeltaSchema = z.object({
  moveToNodeId: z.string().min(1).max(80).optional(),
  playerMoves: z.record(z.string(), z.string().min(1).max(80)).optional(),
  discoverNodes: z
    .array(
      z.object({
        id: z.string().min(1).max(80),
        label: z.string().min(1).max(120),
        kind: MapNodeKindSchema,
        status: z.enum(['discovered', 'hinted']).optional(),
        connectFromNodeId: z.string().min(1).max(80).optional(),
        imageKey: z.string().max(120).optional(),
        description: z.string().max(300).optional(),
      })
    )
    .optional(),
  blockEdge: z
    .object({
      from: z.string().min(1).max(80),
      to: z.string().min(1).max(80),
      blocked: z.boolean(),
    })
    .optional(),
  upsertItems: z
    .array(
      z.object({
        id: z.string().min(1).max(80),
        name: z.string().min(1).max(120),
        nodeId: z.string().min(1).max(80).optional(),
        status: MapItemStatusSchema,
        hint: z.string().max(240).optional(),
      })
    )
    .optional(),
  threatNodeId: z.string().min(1).max(80).nullable().optional(),
  scoutNodeId: z.string().min(1).max(80).nullable().optional(),
  scoutNote: z.string().max(240).nullable().optional(),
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
  sceneMap: SceneMapStateSchema.optional(),
  playerHp: z.record(z.string(), z.number().int().min(0).max(200)).optional(),
  maxHp: z.number().int().min(1).max(200).optional(),
  mistakes: z.number().int().min(0).max(10).optional(),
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
  hpDeltaByPlayer: z.record(z.string(), z.number()).optional(),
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
  actionOutcomes: z.array(PlayerActionOutcomeSchema).optional(),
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
  'fantasy-isekai',
  'action-shonen',
  'sci-fi-cyberpunk',
  'romcom-drama',
  'slice-of-life',
  'chaos-meme',
  'custom',
]);

export const PlayableCastMemberSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().min(1).max(80),
  title: z.string().min(1).max(120),
  personality: z.string().max(300),
  archetype: z.enum(['bold', 'cautious', 'planner', 'schemer', 'support']),
  startingNodeId: z.string().min(1).max(80),
  startingItems: z.array(z.string().max(120)).max(8),
  skill: PartySkillSchema,
  startingHp: z.number().int().min(1).max(200).optional(),
  secretGoal: z
    .object({
      id: z.string().min(1).max(80),
      title: z.string().min(1).max(120),
      description: z.string().max(300),
      winCondition: z.string().max(160),
      allowsPvp: z.boolean(),
    })
    .optional(),
  voiceSpeakerId: SpeakerIdSchema.optional(),
});

export const StoryNpcSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().min(1).max(80),
  nodeId: z.string().min(1).max(80),
  archetype: z.enum(['trader', 'informant', 'trickster']),
  maxTurns: z.union([z.literal(1), z.literal(2)]),
  stockItems: z.array(z.string().max(120)).max(8).optional(),
  knownClues: z.array(z.string().max(300)).max(6).optional(),
  trapEffect: z.enum(['snare', 'alarm', 'steal_1_item']).optional(),
  voiceSpeakerId: SpeakerIdSchema.optional(),
});

export const StoryBlueprintSchema = z.object({
  id: z.string().min(1).max(100),
  title: z.string().min(1).max(200),
  subtitle: z.string().min(1).max(200),
  theme: StoryThemeSchema.optional(),
  customTheme: z.string().max(80).optional(),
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
  companionMode: CompanionConfigSchema.optional(),
  locationImages: z.record(z.string(), z.string().regex(SAFE_IMAGE_URL_REGEX)).optional(),
  truthSheet: z.string().min(1).max(4000),
  initialWorldState: WorldStateSchema,
  playableCast: z.array(PlayableCastMemberSchema).max(6).optional(),
  npcs: z.array(StoryNpcSchema).max(6).optional(),
  innerVoiceMode: z.boolean().optional(),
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
