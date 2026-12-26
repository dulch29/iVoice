import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { z } from 'zod';
import { advanceInkStory } from '@/lib/narrative/ink-engine';
import { getDemoNextTurn } from '@/stories/clubroom-404';
import { isCasualTheme } from '@/stories/registry';
import type {
  CastMember,
  CastRegister,
  DirectorTurnResponse,
  EndingOutcome,
  GameState,
  NarrativeFrame,
  NarrationSegment,
  OffScriptState,
  PartySkill,
  PvpStance,
  PvpVerdict,
  SceneMapDelta,
  SceneMapState,
  SfxCue,
  StoryBlueprint,
  StoryChoice,
  StoryNpc,
  WorldState,
} from '@/stories/types';
import {
  formatPlayerAttemptTag,
  normalizePlayerIntent,
  normalizeVoiceActionText,
} from '@/lib/story/action-normalizer';
import {
  evaluateQuestGate,
  formatMechanicsPromptBlock,
  rollPartyOutcomes,
  sanitizeSceneSfx,
} from '@/lib/story/game-mechanics';
import { applyMapDelta } from '@/lib/story/scene-map';
import {
  applyRubberSceneRules,
  cleanRubberText,
  finalizeRubberTurn,
  hasBanishItems,
  isBanishEnding,
  mustReachBedroomFirst,
  capPaimonLine,
  keepFriendlyAddress,
  polishKongLine,
  paimonGagDirective,
  polishPaimonLine,
} from '@/stories/rubber-plantation-rules';
import {
  getGeminiKeyCount,
  runWithGeminiKeyFailover,
  runWithGeminiModelFailover,
} from './gemini-keys';
import {
  CrisisEventSchema,
  EndingOutcomeSchema,
  MapItemStatusSchema,
  MapNodeKindSchema,
  NarrativeFrameSchema,
  OffScriptStateSchema,
  SceneMapDeltaSchema,
  SegmentSchema,
  SfxCueSchema,
} from './story-schema';
import { getStoryDesignRulesPrompt } from './story-rules';

const LLM_TIMEOUT_MS = 18_000;
const CAR_ONLY_SFX = new Set<SfxCue>([
  'car_horn_distant',
  'brakes_screech',
  'gps_chime',
]);

const WorldStateUpdateSchema = z.object({
  location: z.string().optional(),
  locationLabel: z.string().optional(),
  tapeState: z
    .enum(['playing', 'stopped', 'broken', 'rewound', 'thrown_away'])
    .optional(),
  doorState: z.enum(['locked', 'forced_open', 'barricaded']).optional(),
  lightsOn: z.boolean().optional(),
  mintStatus: z.string().optional(),
  knightStatus: z.string().optional(),
  addInventory: z.array(z.string()).optional(),
  removeInventory: z.array(z.string()).optional(),
  addClues: z.array(z.string()).optional(),
  addThreads: z.array(z.string()).optional(),
  resolveThreads: z.array(z.string()).optional(),
  minutesSpent: z.number().int().min(1).max(3).optional(),
  tensionDelta: z.number().int().min(-35).max(35).optional(),
  trustDelta: z
    .object({
      mint: z.number().int().min(-30).max(30).optional(),
      knight: z.number().int().min(-30).max(30).optional(),
    })
    .optional(),
  narrativeFrame: NarrativeFrameSchema.optional(),
  offScript: OffScriptStateSchema.optional(),
});

export type WorldStateUpdate = z.infer<typeof WorldStateUpdateSchema>;

const GmDecisionSchema = z.object({
  literalAction: z.string().min(1).max(200),
  actionCategory: z.enum([
    'dialogue',
    'investigate',
    'physical_action',
    'use_item',
    'breakout_escape',
    'bluff',
  ]),
  frame: NarrativeFrameSchema,
  routeReason: z.string().min(1).max(240),
  outcomeTone: z.enum(['success', 'partial_with_cost', 'backfire']),
});

const ChoiceTierSchema = z.enum(['best', 'mid', 'worst']);

export interface TieredStoryChoice extends StoryChoice {
  scenarioTier?: z.infer<typeof ChoiceTierSchema>;
}

const WritersRoomSchema = z.object({
  refereeVerdict: z.string().min(1).max(200).optional(),
  twistHook: z.string().min(1).max(200).optional(),
  spotlightPlayer: z.string().min(1).max(60).optional(),
});

const GameMasterOutputSchema = z.object({
  writersRoom: WritersRoomSchema.optional(),
  gmDecision: GmDecisionSchema.optional(),
  worldStateUpdate: WorldStateUpdateSchema,
  mapDelta: SceneMapDeltaSchema.optional(),
  segments: z.array(SegmentSchema).min(1).max(4),
  choices: z
    .array(
      z.object({
        id: z.string().min(1),
        label: z.string().min(1),
        scenarioTier: ChoiceTierSchema.optional(),
      })
    )
    .max(3),
  crisis: CrisisEventSchema.optional(),
  secretWhisper: z
    .object({
      targetPlayerName: z.string().min(1).max(32),
      text: z.string().min(4).max(200),
    })
    .optional(),
  ended: z.boolean(),
  endingId: z.string().optional(),
  endingTitle: z.string().optional(),
  endingSummary: z.string().optional(),
  endingOutcome: EndingOutcomeSchema.optional(),
});

/**
 * Fisher-Yates shuffles choices so Best/Mid/Worst positions are never predictable,
 * and strips internal scenarioTier metadata before sending choices to the client.
 */
export function shuffleAndStripChoiceTiers(
  choices: TieredStoryChoice[],
  rng: () => number = Math.random
): StoryChoice[] {
  const copy = choices.map(({ id, label, hint }) =>
    hint !== undefined ? { id, label, hint } : { id, label }
  );
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const GAME_MASTER_RESPONSE_JSON_SCHEMA = z.toJSONSchema(
  GameMasterOutputSchema
);

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function stripMarkdownFences(rawText: string): string {
  const trimmed = rawText.trim();
  const fenced = /^```(?:json)?\s*\r?\n?([\s\S]*?)\r?\n?```$/i.exec(trimmed);
  if (fenced) return fenced[1].trim();
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start >= 0 && end > start) {
    return trimmed.slice(start, end + 1);
  }
  return trimmed;
}

const ALLOWED_ELEVENLABS_TAGS = new Set([
  'whispers',
  'gasps',
  'nervous',
  'sighs',
  'laughs',
  'giggles',
  'chuckles',
  'excited',
  'shouts',
  'sarcastic',
  'pauses',
  'screaming',
]);

const LEAKED_NODE_ID_REGEX = /\s*\((?:node_\d+|[a-z]+_[a-z0-9_]+)\)/gi;
const ALLOWED_GLYPHS_REGEX = /[^\x20-\x7E\u0E00-\u0E7F\u2026\u201C\u201D\u2018\u2019\u2014\u2013\u00B7\u2022]/g;

/**
 * Cleans user-visible Thai text (dialogue subtitles, delivery notes, choices):
 * strips inline [...] tags, leaked internal map node IDs like (node_3),
 * and stray foreign-script glitches (e.g. "โอייה" -> "โอ").
 */
export function sanitizeNaturalThaiText(text: string): string {
  return text
    .replace(/\[[^\]]+\]\s*/g, '')
    .replace(LEAKED_NODE_ID_REGEX, '')
    .replace(ALLOWED_GLYPHS_REGEX, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/**
 * Cleans TTS spokenText while preserving supported ElevenLabs v3 acting tags,
 * mapping [panicked] -> [nervous], and dropping unsupported tags or stray glyphs.
 */
export function sanitizeSpokenActingTags(text: string): string {
  return text
    .replace(/\[([^\]]+)\]/g, (_full, rawTag: string) => {
      const tag = rawTag.trim().toLowerCase();
      if (tag === 'panicked') return '[nervous]';
      if (ALLOWED_ELEVENLABS_TAGS.has(tag)) return `[${tag}]`;
      return '';
    })
    .replace(LEAKED_NODE_ID_REGEX, '')
    .replace(ALLOWED_GLYPHS_REGEX, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function sanitizeRawSegment(rawSeg: unknown): unknown {
  if (!rawSeg || typeof rawSeg !== 'object') return rawSeg;
  const seg = { ...(rawSeg as Record<string, unknown>) };
  seg.pauseMs = clampInt(seg.pauseMs, 150, 2000, 500);
  if (seg.prePauseMs !== undefined) {
    seg.prePauseMs = clampInt(seg.prePauseMs, 0, 2000, 0);
  }
  if (typeof seg.text === 'string') {
    seg.text =
      sanitizeNaturalThaiText(seg.text).slice(0, 600) ||
      seg.text.trim().slice(0, 600);
  }
  if (typeof seg.spokenText === 'string') {
    seg.spokenText = sanitizeSpokenActingTags(seg.spokenText).slice(0, 800);
  } else if (typeof seg.text === 'string') {
    seg.spokenText = seg.text;
  }
  if (typeof seg.deliveryNote === 'string') {
    seg.deliveryNote =
      sanitizeNaturalThaiText(seg.deliveryNote).slice(0, 250) || 'พูดตามอารมณ์ฉาก';
  }
  if (seg.sfx !== undefined) {
    const sfxCheck = SfxCueSchema.safeParse(seg.sfx);
    seg.sfx = sfxCheck.success ? sfxCheck.data : 'none';
  }
  return seg;
}

/**
 * Incrementally extracts and validates `segments[0]` from a partial JSON stream
 * before the rest of the Director payload (`segments[1..3]`, `choices`, etc.)
 * finishes generating, enabling early TTS pre-warming with identical cache keys.
 */
export function extractFirstSegmentFromPartialJson(
  partialJson: string
): NarrationSegment | null {
  const keyMatch = /"segments"\s*:\s*\[/m.exec(partialJson);
  if (!keyMatch) return null;

  let i = keyMatch.index + keyMatch[0].length;
  while (i < partialJson.length && /\s/.test(partialJson[i])) {
    i += 1;
  }
  if (i >= partialJson.length || partialJson[i] !== '{') {
    return null;
  }

  const objStart = i;
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (; i < partialJson.length; i += 1) {
    const ch = partialJson[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        const objStr = partialJson.slice(objStart, i + 1);
        try {
          const rawObj = JSON.parse(objStr) as unknown;
          const sanitized = sanitizeRawSegment(rawObj);
          const validated = SegmentSchema.safeParse(sanitized);
          if (!validated.success || !validated.data.text.trim()) {
            return null;
          }
          return validated.data;
        } catch {
          return null;
        }
      }
    }
  }

  return null;
}

export interface DirectorTurnOptions {
  /** Compact 1-line memory from the player's previous completed run for eerie déjà vu callbacks. */
  previousRunMemory?: string;
  /** Fires as soon as `segments[0]` is complete in the Gemini JSON stream for early TTS pre-warm. */
  onFirstSegmentReady?: (segment: NarrationSegment) => void;
  /** Pacing profile: 'running' produces shorter, kinetic lines and sprint callouts for jogging IRL. */
  pacingMode?: 'standard' | 'running';
  /** Optional party mode actions, assigned skills, and background showrunner director note. */
  partyContext?: {
    actions: Array<{ playerName: string; text: string }>;
    playerSkills?: Record<string, PartySkill>;
    showrunnerNote?: string | null;
    focusPlayerName?: string;
    focusCastName?: string;
    focusZoneAnchor?: string;
    coLocatedActions?: Array<{ playerName: string; text: string }>;
  };
}

function inferPartyPlayerMoves(
  sceneMap: SceneMapState | undefined,
  actions: Array<{ playerName: string; text: string }> | undefined,
  llmMapDelta: SceneMapDelta | undefined
): SceneMapDelta | undefined {
  if (!sceneMap || !actions || actions.length === 0) {
    return llmMapDelta;
  }

  const knownNodes = [...sceneMap.nodes];
  if (llmMapDelta?.discoverNodes) {
    for (const dn of llmMapDelta.discoverNodes) {
      if (!knownNodes.some((n) => n.id === dn.id)) {
        knownNodes.push({
          id: dn.id,
          label: dn.label,
          kind: dn.kind,
          status: dn.status ?? 'discovered',
          gridX: 0,
          gridY: 0,
        });
      }
    }
  }

  const inferredPlayerMoves: Record<string, string> = {};
  const explicitMoves = llmMapDelta?.playerMoves ?? {};
  const moveToNodeId = llmMapDelta?.moveToNodeId?.trim();

  for (const { playerName, text } of actions) {
    const trimmedName = playerName.trim();
    if (!trimmedName || explicitMoves[trimmedName]) continue;

    const actionLower = text.toLowerCase();
    const playerCurrentNodeId =
      sceneMap.playerPositions?.[trimmedName] ?? sceneMap.currentNodeId;

    const matches = knownNodes.filter((n) => {
      const labelLower = n.label.trim().toLowerCase();
      const idLower = n.id.trim().toLowerCase();
      return (
        (labelLower.length >= 2 && actionLower.includes(labelLower)) ||
        (idLower.length >= 2 && actionLower.includes(idLower))
      );
    });

    if (matches.length > 0) {
      const preferred =
        matches.find((m) => m.id !== playerCurrentNodeId) ?? matches[0];
      inferredPlayerMoves[trimmedName] = preferred.id;
    } else if (
      moveToNodeId &&
      knownNodes.some((n) => n.id === moveToNodeId) &&
      playerCurrentNodeId === sceneMap.currentNodeId
    ) {
      inferredPlayerMoves[trimmedName] = moveToNodeId;
    }
  }

  if (Object.keys(inferredPlayerMoves).length === 0) {
    return llmMapDelta;
  }

  return {
    ...(llmMapDelta ?? {}),
    playerMoves: {
      ...inferredPlayerMoves,
      ...explicitMoves,
    },
  };
}

function sanitizePreviousRunMemory(memory?: string): string {
  if (!memory) return '';
  return memory
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
}

/**
 * Strips markdown fences, parses raw LLM JSON, and clamps/coerces numeric &
 * enum fields before Zod validation so minor model drift never triggers a
 * needless demo fallback.
 */
export function sanitizeDirectorRawOutput(
  rawText: string,
  blueprint?: StoryBlueprint
): unknown {
  const cleaned = stripMarkdownFences(rawText);
  const parsed = JSON.parse(cleaned) as Record<string, unknown>;
  if (!parsed || typeof parsed !== 'object') {
    return parsed;
  }

  // Clamp worldStateUpdate numeric fields
  if (parsed.worldStateUpdate && typeof parsed.worldStateUpdate === 'object') {
    const wsu = { ...(parsed.worldStateUpdate as Record<string, unknown>) };
    if (wsu.minutesSpent !== undefined) {
      wsu.minutesSpent = clampInt(wsu.minutesSpent, 1, 3, 2);
    }
    if (wsu.tensionDelta !== undefined) {
      wsu.tensionDelta = clampInt(wsu.tensionDelta, -35, 35, 8);
    }
    if (wsu.trustDelta && typeof wsu.trustDelta === 'object') {
      const td = { ...(wsu.trustDelta as Record<string, unknown>) };
      if (td.mint !== undefined) td.mint = clampInt(td.mint, -30, 30, 0);
      if (td.knight !== undefined) td.knight = clampInt(td.knight, -30, 30, 0);
      wsu.trustDelta = td;
    }
    if (wsu.narrativeFrame !== undefined) {
      const frameCheck = NarrativeFrameSchema.safeParse(wsu.narrativeFrame);
      if (frameCheck.success) {
        wsu.narrativeFrame = frameCheck.data;
      } else {
        delete wsu.narrativeFrame;
      }
    }
    if (wsu.offScript !== undefined) {
      if (!wsu.offScript || typeof wsu.offScript !== 'object') {
        delete wsu.offScript;
      } else {
        const os = wsu.offScript as Record<string, unknown>;
        const situation =
          typeof os.situation === 'string' ? os.situation.trim().slice(0, 240) : '';
        const threatStatus =
          typeof os.threatStatus === 'string' ? os.threatStatus.trim().slice(0, 240) : '';
        const stakes =
          typeof os.stakes === 'string' ? os.stakes.trim().slice(0, 240) : '';
        if (!situation || !threatStatus || !stakes) {
          delete wsu.offScript;
        } else {
          wsu.offScript = {
            situation,
            threatStatus,
            escapeProgress: clampInt(os.escapeProgress, 0, 100, 30),
            stakes,
          };
        }
      }
    }
    parsed.worldStateUpdate = wsu;
  } else {
    parsed.worldStateUpdate = {};
  }

  // Sanitize optional gmDecision block
  if (parsed.gmDecision !== undefined) {
    if (!parsed.gmDecision || typeof parsed.gmDecision !== 'object') {
      delete parsed.gmDecision;
    } else {
      const gd = parsed.gmDecision as Record<string, unknown>;
      const cleanedGd = {
        literalAction:
          typeof gd.literalAction === 'string'
            ? gd.literalAction.trim().slice(0, 200)
            : '',
        actionCategory: gd.actionCategory,
        frame: gd.frame,
        routeReason:
          typeof gd.routeReason === 'string'
            ? gd.routeReason.trim().slice(0, 240)
            : '',
        outcomeTone: gd.outcomeTone,
      };
      const gdCheck = GmDecisionSchema.safeParse(cleanedGd);
      if (gdCheck.success) {
        parsed.gmDecision = gdCheck.data;
      } else {
        delete parsed.gmDecision;
      }
    }
  }

  // Sanitize optional mapDelta so minor LLM drift never forces demo fallback
  if (parsed.mapDelta !== undefined) {
    if (!parsed.mapDelta || typeof parsed.mapDelta !== 'object' || Array.isArray(parsed.mapDelta)) {
      delete parsed.mapDelta;
    } else {
      const rawMd = parsed.mapDelta as Record<string, unknown>;
      const md: Record<string, unknown> = {};

      if (typeof rawMd.moveToNodeId === 'string' && rawMd.moveToNodeId.trim()) {
        md.moveToNodeId = rawMd.moveToNodeId.trim().slice(0, 80);
      }

      if (rawMd.blockEdge && typeof rawMd.blockEdge === 'object' && !Array.isArray(rawMd.blockEdge)) {
        const be = rawMd.blockEdge as Record<string, unknown>;
        const from = typeof be.from === 'string' ? be.from.trim().slice(0, 80) : '';
        const to = typeof be.to === 'string' ? be.to.trim().slice(0, 80) : '';
        if (from && to && typeof be.blocked === 'boolean') {
          md.blockEdge = { from, to, blocked: be.blocked };
        }
      }

      if (Array.isArray(rawMd.discoverNodes)) {
        const cleanNodes = rawMd.discoverNodes
          .map((rawNode) => {
            if (!rawNode || typeof rawNode !== 'object' || Array.isArray(rawNode)) {
              return null;
            }
            const n = rawNode as Record<string, unknown>;
            const id = typeof n.id === 'string' ? n.id.trim().slice(0, 80) : '';
            const label = typeof n.label === 'string' ? n.label.trim().slice(0, 120) : '';
            const kindCheck = MapNodeKindSchema.safeParse(n.kind);
            if (!id || !label || !kindCheck.success) return null;

            const status =
              n.status === 'visited'
                ? 'discovered'
                : n.status === 'discovered' || n.status === 'hinted'
                  ? n.status
                  : undefined;
            const connectFromNodeId =
              typeof n.connectFromNodeId === 'string' && n.connectFromNodeId.trim()
                ? n.connectFromNodeId.trim().slice(0, 80)
                : undefined;
            const imageKey =
              typeof n.imageKey === 'string' && n.imageKey.trim()
                ? n.imageKey.trim().slice(0, 120)
                : undefined;
            const description =
              typeof n.description === 'string' && n.description.trim()
                ? n.description.trim().slice(0, 300)
                : undefined;

            return {
              id,
              label,
              kind: kindCheck.data,
              ...(status !== undefined ? { status } : {}),
              ...(connectFromNodeId !== undefined ? { connectFromNodeId } : {}),
              ...(imageKey !== undefined ? { imageKey } : {}),
              ...(description !== undefined ? { description } : {}),
            };
          })
          .filter((item): item is NonNullable<typeof item> => item !== null);
        if (cleanNodes.length > 0) {
          md.discoverNodes = cleanNodes;
        }
      }

      if (Array.isArray(rawMd.upsertItems)) {
        const cleanItems = rawMd.upsertItems
          .map((rawItem) => {
            if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
              return null;
            }
            const item = rawItem as Record<string, unknown>;
            const id = typeof item.id === 'string' ? item.id.trim().slice(0, 80) : '';
            const name = typeof item.name === 'string' ? item.name.trim().slice(0, 120) : '';
            const statusCheck = MapItemStatusSchema.safeParse(item.status);
            if (!id || !name || !statusCheck.success) return null;

            const nodeId =
              typeof item.nodeId === 'string' && item.nodeId.trim()
                ? item.nodeId.trim().slice(0, 80)
                : undefined;
            const hint =
              typeof item.hint === 'string' && item.hint.trim()
                ? item.hint.trim().slice(0, 240)
                : undefined;

            return {
              id,
              name,
              status: statusCheck.data,
              ...(nodeId !== undefined ? { nodeId } : {}),
              ...(hint !== undefined ? { hint } : {}),
            };
          })
          .filter((item): item is NonNullable<typeof item> => item !== null);
        if (cleanItems.length > 0) {
          md.upsertItems = cleanItems;
        }
      }

      if (rawMd.threatNodeId === null) {
        md.threatNodeId = null;
      } else if (typeof rawMd.threatNodeId === 'string' && rawMd.threatNodeId.trim()) {
        md.threatNodeId = rawMd.threatNodeId.trim().slice(0, 80);
      }

      if (rawMd.scoutNodeId === null) {
        md.scoutNodeId = null;
      } else if (typeof rawMd.scoutNodeId === 'string' && rawMd.scoutNodeId.trim()) {
        md.scoutNodeId = rawMd.scoutNodeId.trim().slice(0, 80);
      }

      if (rawMd.scoutNote === null) {
        md.scoutNote = null;
      } else if (typeof rawMd.scoutNote === 'string') {
        const trimmedNote = rawMd.scoutNote.trim().slice(0, 240);
        if (trimmedNote) {
          md.scoutNote = trimmedNote;
        }
      }

      const mdCheck = SceneMapDeltaSchema.safeParse(md);
      if (mdCheck.success) {
        parsed.mapDelta = mdCheck.data;
      } else {
        delete parsed.mapDelta;
      }
    }
  }

  // Sanitize choices & optional scenarioTier
  if (Array.isArray(parsed.choices)) {
    parsed.choices = parsed.choices
      .slice(0, 3)
      .map((rawChoice, idx) => {
        if (!rawChoice || typeof rawChoice !== 'object') return null;
        const ch = rawChoice as Record<string, unknown>;
        const label =
          typeof ch.label === 'string'
            ? sanitizeNaturalThaiText(ch.label).slice(0, 160)
            : '';
        if (!label) return null;
        const id =
          typeof ch.id === 'string' && ch.id.trim()
            ? ch.id.trim().slice(0, 40)
            : `c${idx + 1}`;
        const tierCheck = ChoiceTierSchema.safeParse(ch.scenarioTier);
        return tierCheck.success
          ? { id, label, scenarioTier: tierCheck.data }
          : { id, label };
      })
      .filter(Boolean);
  }

  // Sanitize optional writersRoom
  if (parsed.writersRoom !== undefined) {
    if (!parsed.writersRoom || typeof parsed.writersRoom !== 'object' || Array.isArray(parsed.writersRoom)) {
      delete parsed.writersRoom;
    } else {
      const wr = parsed.writersRoom as Record<string, unknown>;
      const cleanedWr: Record<string, string> = {};
      if (typeof wr.refereeVerdict === 'string' && wr.refereeVerdict.trim()) {
        cleanedWr.refereeVerdict = wr.refereeVerdict.trim().slice(0, 200);
      }
      if (typeof wr.twistHook === 'string' && wr.twistHook.trim()) {
        cleanedWr.twistHook = wr.twistHook.trim().slice(0, 200);
      }
      if (typeof wr.spotlightPlayer === 'string' && wr.spotlightPlayer.trim()) {
        cleanedWr.spotlightPlayer = wr.spotlightPlayer.trim().slice(0, 60);
      }
      if (Object.keys(cleanedWr).length > 0) {
        parsed.writersRoom = cleanedWr;
      } else {
        delete parsed.writersRoom;
      }
    }
  }

  // Sanitize optional endingOutcome
  if (parsed.endingOutcome !== undefined) {
    const outcomeCheck = EndingOutcomeSchema.safeParse(parsed.endingOutcome);
    if (outcomeCheck.success) {
      parsed.endingOutcome = outcomeCheck.data;
    } else {
      delete parsed.endingOutcome;
    }
  }

  // Clamp segment numeric & SFX fields
  if (Array.isArray(parsed.segments)) {
    parsed.segments = parsed.segments.slice(0, 4).map(sanitizeRawSegment);
  }

  // Clamp crisis.seconds
  if (parsed.crisis && typeof parsed.crisis === 'object') {
    const c = { ...(parsed.crisis as Record<string, unknown>) };
    const prompt = typeof c.prompt === 'string' ? c.prompt.trim().slice(0, 160) : '';
    const timeoutAction =
      typeof c.timeoutAction === 'string' ? c.timeoutAction.trim().slice(0, 160) : '';
    if (!prompt || !timeoutAction) {
      delete parsed.crisis;
    } else {
      c.seconds = clampInt(c.seconds, 8, 20, 12);
      c.prompt = prompt;
      c.timeoutAction = timeoutAction;
      parsed.crisis = c;
    }
  }

  // Strip empty or malformed secretWhisper
  if (parsed.secretWhisper !== undefined) {
    if (!parsed.secretWhisper || typeof parsed.secretWhisper !== 'object') {
      delete parsed.secretWhisper;
    } else {
      const sw = parsed.secretWhisper as Record<string, unknown>;
      const target =
        typeof sw.targetPlayerName === 'string' ? sw.targetPlayerName.trim().slice(0, 32) : '';
      const text = typeof sw.text === 'string' ? sw.text.trim().slice(0, 200) : '';
      if (!target || text.length < 4) {
        delete parsed.secretWhisper;
      } else {
        parsed.secretWhisper = { targetPlayerName: target, text };
      }
    }
  }

  // Validate endingId against blueprint.endings (allow dynamic custom_*/diverged_* endings in diverged frame)
  if (blueprint && typeof parsed.endingId === 'string' && parsed.endingId.trim()) {
    const trimmedId = parsed.endingId.trim();
    const validIds = new Set(blueprint.endings.map((e) => e.id));
    const activeFrame =
      (parsed.gmDecision as { frame?: string } | undefined)?.frame ??
      (parsed.worldStateUpdate as { narrativeFrame?: string } | undefined)
        ?.narrativeFrame;
    const isDynamicImprovisedId = /^(?:custom|diverged)_[a-z0-9_-]{2,60}$/i.test(
      trimmedId
    );
    if (!validIds.has(trimmedId)) {
      if (isDynamicImprovisedId || activeFrame === 'diverged') {
        const safeSlug = trimmedId
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 60);
        parsed.endingId = safeSlug.startsWith('custom_') || safeSlug.startsWith('diverged_')
          ? safeSlug
          : `custom_${safeSlug || 'improvised'}`;
      } else {
        const fallbackEnding = pickTimeoutEnding(blueprint);
        parsed.endingId = fallbackEnding?.id ?? blueprint.endings[0]?.id;
      }
    }
  }

  return parsed;
}

function buildThinkingConfig(modelName: string) {
  if (/gemini-3/i.test(modelName)) {
    return { thinkingLevel: ThinkingLevel.MINIMAL ?? ThinkingLevel.LOW };
  }
  if (/gemini-2\.5/i.test(modelName)) {
    return { thinkingBudget: 128 };
  }
  return undefined;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${ms}ms`));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function parseClockMinutes(clockTime: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(clockTime.trim());
  if (!match) return null;
  const hours = Number.parseInt(match[1], 10);
  const mins = Number.parseInt(match[2], 10);
  if (hours < 0 || hours > 23 || mins < 0 || mins > 59) return null;
  return hours * 60 + mins;
}

function formatClockForBlueprint(
  blueprint: StoryBlueprint,
  minutesLeft: number
): string {
  const startMinutes =
    parseClockMinutes(blueprint.openingTurn.clockTime) ?? 23 * 60 + 45;
  const totalDuration = Math.max(1, blueprint.initialWorldState.minutesLeft);
  const elapsed = Math.max(0, totalDuration - minutesLeft);
  const currentTotal = (startMinutes + elapsed) % 1440;
  const hh = String(Math.floor(currentTotal / 60)).padStart(2, '0');
  const mm = String(currentTotal % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function computeBeatFromMinutesLeft(
  blueprint: StoryBlueprint,
  minutesLeft: number
): number {
  const total = Math.max(1, blueprint.initialWorldState.minutesLeft);
  const ratio = minutesLeft / total;
  if (minutesLeft <= 0) return Math.max(5, blueprint.beats.length);
  if (ratio <= 0.15) return Math.min(4, blueprint.beats.length);
  if (ratio <= 0.4) return Math.min(3, blueprint.beats.length);
  if (ratio <= 0.75) return Math.min(2, blueprint.beats.length);
  return 1;
}

export function buildPacingDirective(
  blueprint: StoryBlueprint,
  state: GameState,
  activeBeatNum: number
): string {
  const crisisCount = state.crisisCount ?? 0;
  if (activeBeatNum <= 2) {
    return `[PACING — ACT 1 SETUP]: คงความสมจริงและปล่อยพิรุธหรือความขัดแย้งเล็กๆ 1 จุดที่ชวนสงสัย (ยังไม่ต้องเฉลยหักมุมใหญ่) จบท้ายเทิร์นด้วย Hook ทันที (คำถามจี้ตรงหน้าหรือเสียงผิดปกติ) ที่ดึงให้ผู้เล่นอยากตอบทันที`;
  }
  if (activeBeatNum === 3) {
    return `[PACING — ACT 2 MIDPOINT TWIST]: นี่คือจุดเปลี่ยนกลางเรื่อง! ปล่อยจุดพลิกผันหรือความจริงครึ่งหนึ่งที่ทำให้ผู้เล่นต้องสงสัยคนใกล้ตัวหรือแผนเดิม (เช่น คำให้การขัดกันชัดเจน, สภาพห้องเปลี่ยน, หรือเบาะแสใหม่พลิกความเข้าใจ) ดันความตึงเครียดขึ้นระดับ 60–75 และใช้ prePauseMs (450–700) ก่อนประโยคหักมุม`;
  }
  const crisisNudge =
    crisisCount === 0
      ? ' ต้องสร้างจังหวะวิกฤตนับถอยหลัง (crisis 10–14 วินาที) ในเทิร์นนี้หากยังไม่จบเกม!'
      : '';
  return `[PACING — ACT 3 CLIMAX SQUEEZE]: บีบสถานการณ์สู่ไคลแมกซ์! บังคับทางเลือกแบบ Dilemma ที่มีราคาต้องจ่าย (เลือกเชื่อใคร / สละอะไร / เสี่ยงฝ่าอะไร) ห้ามให้ทางเลือกปลอดภัยแบบเฉยๆ ดันความตึงเครียดขึ้น 75–95${crisisNudge} (ฉาก: ${blueprint.title})`;
}

export function computeEnforcedTensionDelta(
  currentTension: number,
  rawDelta: number,
  currentBeat: number,
  ended: boolean
): number {
  const clamped = clampInt(rawDelta, -35, 35, 8);
  if (ended || currentBeat < 3) return clamped;
  const floor = currentBeat >= 4 ? 72 : 55;
  const projected = currentTension + clamped;
  if (projected >= floor) return clamped;
  return clampInt(floor - currentTension, clamped, 35, clamped);
}

export function buildFallbackClimaxCrisis(
  blueprint: StoryBlueprint,
  worldState: WorldState
): { seconds: number; prompt: string; timeoutAction: string } {
  const leadCast = blueprint.cast.mint.name;
  return {
    seconds: 12,
    prompt: `เวลาเหลือน้อยลงทุกวินาทีใน${worldState.locationLabel} — ${leadCast} หันมาจี้ถามให้คุณตัดสินใจเดี๋ยวนี้!`,
    timeoutAction: `คุณลังเลจนหมดเวลา ทำให้สถานการณ์ใน${worldState.locationLabel}หลุดการควบคุม`,
  };
}

export const DEFAULT_MAX_HP = 100;
export const MAX_DAMAGE_PER_TURN = 40;

export function clampPlayerHpDelta(
  currentHp: number,
  delta: number,
  maxHp = DEFAULT_MAX_HP
): { nextHp: number; appliedDelta: number } {
  const safeMax = Math.max(1, Math.round(maxHp));
  const safeCurrent = Math.max(0, Math.min(safeMax, Math.round(currentHp)));
  const rawDelta = Number.isFinite(delta) ? Math.round(delta) : 0;
  // Never one-shot from full HP; cap single-turn damage at MAX_DAMAGE_PER_TURN (40).
  const boundedDelta =
    rawDelta < 0 ? Math.max(-MAX_DAMAGE_PER_TURN, rawDelta) : rawDelta;
  const nextHp = Math.max(0, Math.min(safeMax, safeCurrent + boundedDelta));
  return { nextHp, appliedDelta: nextHp - safeCurrent };
}

export function applyPlayerHpDeltas(
  currentHpMap: Record<string, number> | undefined,
  deltas: Record<string, number>,
  maxHp = DEFAULT_MAX_HP
): {
  nextHpMap: Record<string, number>;
  appliedDeltas: Record<string, number>;
} {
  const nextHpMap: Record<string, number> = { ...(currentHpMap ?? {}) };
  const appliedDeltas: Record<string, number> = {};
  for (const [playerKey, rawDelta] of Object.entries(deltas)) {
    const current = nextHpMap[playerKey] ?? maxHp;
    const { nextHp, appliedDelta } = clampPlayerHpDelta(
      current,
      rawDelta,
      maxHp
    );
    nextHpMap[playerKey] = nextHp;
    if (appliedDelta !== 0) {
      appliedDeltas[playerKey] = appliedDelta;
    }
  }
  return { nextHpMap, appliedDeltas };
}

export function applyWorldStateUpdate(
  current: WorldState,
  update: WorldStateUpdate,
  maxMinutes: number
): WorldState {
  const spent = clampInt(update.minutesSpent ?? 2, 1, 3, 2);
  const nextMinutesLeft = Math.max(
    0,
    Math.min(maxMinutes, current.minutesLeft - spent)
  );

  const removeInvSet = new Set(
    (update.removeInventory ?? []).map((item) => item.trim()).filter(Boolean)
  );
  const inventory = Array.from(
    new Set([...current.inventory, ...(update.addInventory ?? [])])
  )
    .filter((item) => !removeInvSet.has(item.trim()))
    .slice(0, 20);

  const pinnedGoal = current.activeThreads[0];
  const resolveSet = new Set(
    (update.resolveThreads ?? []).map((t) => t.trim()).filter(Boolean)
  );
  const mergedThreads = Array.from(
    new Set([...current.activeThreads, ...(update.addThreads ?? [])])
  ).filter((t) => !resolveSet.has(t.trim()));

  let activeThreads: string[];
  if (pinnedGoal && mergedThreads.includes(pinnedGoal)) {
    const rest = mergedThreads.filter((t) => t !== pinnedGoal);
    activeThreads = [pinnedGoal, ...rest.slice(-7)];
  } else {
    activeThreads = mergedThreads.slice(-8);
  }

  const nextFrame: NarrativeFrame =
    update.narrativeFrame ?? current.narrativeFrame ?? 'storyline';

  let nextOffScript: OffScriptState | undefined;
  if (nextFrame === 'diverged') {
    if (update.offScript) {
      nextOffScript = {
        situation: update.offScript.situation.trim(),
        threatStatus: update.offScript.threatStatus.trim(),
        escapeProgress: clampInt(update.offScript.escapeProgress, 0, 100, 30),
        stakes: update.offScript.stakes.trim(),
      };
    } else if (current.offScript) {
      nextOffScript = { ...current.offScript };
    } else {
      nextOffScript = {
        situation: `คุณแหกกรอบออกจากสถานการณ์หลักใน${update.locationLabel?.trim() || current.locationLabel}`,
        threatStatus: 'ภัยคุกคามกำลังเคลื่อนตัวไล่ตามคุณมาติดๆ',
        escapeProgress: 30,
        stakes: 'ต้องเอาตัวรอดและสลัดภัยคุกคามให้ทันก่อนถูกต้อนจนมุม',
      };
    }
  } else {
    nextOffScript = undefined;
  }

  return {
    location: update.location?.trim() || current.location,
    locationLabel: update.locationLabel?.trim() || current.locationLabel,
    tapeState: update.tapeState ?? current.tapeState,
    doorState: update.doorState ?? current.doorState,
    lightsOn: update.lightsOn ?? current.lightsOn,
    mintStatus: update.mintStatus?.trim() || current.mintStatus,
    knightStatus: update.knightStatus?.trim() || current.knightStatus,
    inventory,
    activeThreads,
    minutesLeft: nextMinutesLeft,
    narrativeFrame: nextFrame,
    ...(nextOffScript ? { offScript: nextOffScript } : {}),
    ...(current.sceneMap ? { sceneMap: current.sceneMap } : {}),
    ...(current.playerHp ? { playerHp: current.playerHp } : {}),
    ...(current.maxHp !== undefined ? { maxHp: current.maxHp } : {}),
    ...(current.mistakes !== undefined ? { mistakes: current.mistakes } : {}),
  };
}

function inferCastRegister(member: CastMember): CastRegister {
  if (member.register) return member.register;
  if (member.id === 'narrator') return 'narrator';
  if (member.id === 'tape') return 'mysterious';
  const combined = `${member.name} ${member.role}`;
  if (/รปภ|ยาม|เจ้าหน้าที่|ตำรวจ|ผู้รักษาความปลอดภัย/.test(combined)) {
    return 'formal_guard';
  }
  if (/พี่|ลุง|ป้า|อาจารย์|หมอ|หัวหน้า|ผู้จัดการ|ช่าง/.test(combined)) {
    return 'senior_polite';
  }
  return 'peer';
}

function formatRegisterGuidance(member: CastMember): string {
  const reg = inferCastRegister(member);
  switch (reg) {
    case 'peer':
      return `peer (เพื่อนสนิท/รุ่นเดียวกัน — ใช้สรรพนาม "แก/เธอ/เรา/นาย" คงที่ ห้ามเรียกผู้เล่นว่า "คุณ" แบบทางการ)`;
    case 'senior_polite':
      return `senior_polite (รุ่นพี่/ผู้ใหญ่ — ใช้ "พี่/ผม/คุณ" อย่างสุภาพและเป็นธรรมชาติ ห้ามเรียกผู้เล่นว่า "แก/เธอ")`;
    case 'formal_guard':
      return `formal_guard (รปภ./เจ้าหน้าที่สุภาพ — ใช้ "ผม/คุณ/ครับ" สุภาพเป็นทางการ ห้ามเรียกผู้เล่นว่า "แก/เธอ")`;
    case 'mysterious':
      return `mysterious (เสียงลึกลับ/บันทึก/วิทยุ — ใช้สรรพนามและน้ำเสียงตามบทบาทใน Truth Sheet)`;
    case 'narrator':
      return `narrator (ผู้บรรยายมุมมองบุคคลที่ 1 — เรียกผู้เล่นว่า "คุณ")`;
  }
}

function formatBeatGuidance(blueprint: StoryBlueprint, currentBeatNumber: number): string {
  if (!blueprint.beats || blueprint.beats.length === 0) return '';
  const clamped = Math.max(1, Math.min(blueprint.beats.length, currentBeatNumber));
  const currentBeat =
    blueprint.beats.find((b) => b.beat === clamped) ?? blueprint.beats[clamped - 1];
  const nextBeat =
    blueprint.beats.find((b) => b.beat === clamped + 1) ?? blueprint.beats[clamped];

  const allBeatsSummary = blueprint.beats
    .map((b) => `  - Beat ${b.beat} (${b.clockTime}) ${b.title}: ${b.goal}`)
    .join('\n');

  const nextLine = nextBeat
    ? `เป้าหมายจังหวะถัดไป (Beat ${nextBeat.beat} · ${nextBeat.clockTime} · ${nextBeat.title}): ${nextBeat.goal}`
    : 'นี่คือช่วงไคลแมกซ์สุดท้ายของตอน — เตรียมปิดฉากตามหลักฐานและการตัดสินใจของผู้เล่น';

  return `\nโครงสร้าง 5 จังหวะของตอน (Storyboard Pacing):
${allBeatsSummary}
>> จังหวะปัจจุบัน (Beat ${currentBeat.beat} · ${currentBeat.clockTime} · ${currentBeat.title}): ${currentBeat.goal}
>> ${nextLine}\n`;
}

export interface SecretRoleRosterEntry {
  playerName: string;
  roleId: 'survivor' | 'saboteur';
  roleTitle: string;
}

export function buildDirectorSystemPrompt(
  blueprint: StoryBlueprint,
  playerNames?: string[],
  currentBeat = 1,
  secretRoleRoster?: SecretRoleRosterEntry[],
  accusedPlayer?: { playerName: string; voteCount: number } | null,
  currentFrame: NarrativeFrame = 'storyline',
  offScript?: OffScriptState,
  pacingMode: 'standard' | 'running' = 'standard',
  focusContext?: {
    focusPlayerName?: string;
    focusCastName?: string;
    focusZoneAnchor?: string;
    coLocatedActions?: Array<{ playerName: string; text: string }>;
  }
): string {
  const castLines = Object.values(blueprint.cast)
    .map(
      (c) =>
        `- ${c.id} (${c.name} | บทบาท: ${c.role}): ${c.voiceDescription} | ระดับภาษา/สรรพนาม: ${formatRegisterGuidance(c)}`
    )
    .join('\n');

  const endingLines = blueprint.endings
    .map((e) => `- ${e.id}: ${e.title} — ${e.conditionSummary}`)
    .join('\n');

  const endClockTime =
    blueprint.beats[blueprint.beats.length - 1]?.clockTime ??
    formatClockForBlueprint(blueprint, 0);

  const isCoop = Boolean(playerNames && playerNames.length > 1);
  const saboteurEntry = secretRoleRoster?.find((r) => r.roleId === 'saboteur');
  const secretRoleGuide = saboteurEntry
    ? `\n   - **ระบบบทบาทลับ (Werewolf-Lite — ข้อมูลลับเฉพาะ GM):** ผู้เล่นชื่อ "${saboteurEntry.playerName}" มีบทบาทลับคือ **${saboteurEntry.roleTitle}** (คนอื่นคือผู้เอาตัวรอด) — **กติกาเหล็ก: ห้ามเฉลยตรงๆ ในบทพากย์สาธารณะว่า "${saboteurEntry.playerName}" เป็นหนอนหรือคนทรยศ!** แต่ให้ตอบสนองและให้รางวัลหากเขาแอบปั่น/แอบซ่อน/หักหลังได้แนบเนียน และใช้ \`secretWhisper\` เพื่อยื่นข้อเสนอลับให้เขาหรือใบ้พิรุธเล็กๆ ให้เพื่อนบางคนระแวงกันเอง`
    : '';
  const accusedGuide =
    accusedPlayer && accusedPlayer.voteCount > 0
      ? `\n   - **แรงกดดันการโหวตสงสัยในกลุ่ม:** ตอนนี้เพื่อนในห้องโหวตสงสัย "${accusedPlayer.playerName}" มากที่สุด (${accusedPlayer.voteCount} เสียง) — ให้ตัวละครในฉากสังเกตบรรยากาศความไม่ไว้ใจนี้แบบเนียนๆ เพื่อเพิ่มความตึงเครียด`
      : '';
  const coopBlock = isCoop
    ? `\n12. **โหมดเล่นหลายคน (Co-op ${playerNames!.length} คน — ${playerNames!.join(', ')}):** ผู้เล่นทุกคนอยู่ในเหตุการณ์เดียวกัน ให้ตัวละครเรียกชื่อผู้เล่นจริงอย่างเป็นธรรมชาติ และ**ร้อยเรียงการกระทำพร้อมกันของทุกคนในเทิร์นนี้**ให้เกิดผลลัพธ์ร่วมกันในฉากเดียว (ห้ามละเลยการกระทำของใครคนใดคนหนึ่ง)
   - **แยกย้ายบนแผนที่ (\`mapDelta.playerMoves\`):** หากผู้เล่นแยกย้ายกันไปคนละจุด ให้ระบุ \`mapDelta.playerMoves: { "<ชื่อผู้เล่น>": "<nodeId>" }\` ให้ตรงกับการกระทำของแต่ละคน
   - **เสียงกระซิบลับถึงผู้เล่น 1 คน (\`secretWhisper\`):** ตั้งแต่เทิร์นที่ 2 เป็นต้นไป (ใช้แบบประหยัดไม่เกิน 3 ครั้งต่อตอน โดยเฉพาะจังหวะกดดันทางจิตวิทยาหรือปริศนา) สามารถใส่ \`secretWhisper: { targetPlayerName: "<ชื่อจริงของผู้เล่น 1 คนจากรายชื่อ>", text: "เบาะแสหรือความรู้สึกหลอนสั้นๆ 1 ประโยคที่เห็น/ได้ยินแค่คนเดียว" }\` เพื่อสร้างความระแวงและกระตุ้นให้เพื่อนในห้องถกเถียงกัน${secretRoleGuide}${accusedGuide}`
    : '';

  const isCasual = isCasualTheme(blueprint.theme) || blueprint.ambience === 'silent';
  const isMemeAnimeTheme =
    blueprint.theme === 'chaos-meme' ||
    blueprint.theme === 'panic-comedy' ||
    blueprint.theme === 'action-shonen' ||
    blueprint.theme === 'fantasy-isekai' ||
    (blueprint.theme === 'custom' && isCasual);

  const rule9MemeBlock = isMemeAnimeTheme
    ? `\n   - **จังหวะมีมอนิเมะ & มีมไทย (เป็นธรรมชาติมาก่อน — ห้ามฝืนยัด!):** ไม่ต้องใส่มีมทุกเทิร์น ถ้าฉากนั้นคุยกันปกติให้คุยธรรมชาติเลย แต่**ถ้าจังหวะมันชงพอดี** (เช่น เผชิญหน้าบอส, ผู้เล่นทำอะไรปั่นสุดโต่ง, หรือช็อตหักมุม/โป๊ะแตก) ให้หยิบฟีลมีมอนิเมะหรือมีมไทยมา**กลืนเข้ากับนิสัยตัวละครและสถานการณ์ตรงหน้า**อย่างเนียนๆ (เช่น โทนเผชิญหน้าข่มขวัญสไตล์อนิเมะ *"โฮ่... กล้าเดินดุ่มๆ เข้ามาหา<ชื่อบอส>แบบมือเปล่าเลยเรอะ"* หรือแซวกันขำๆ *"เดี๋ยวๆ ใจเย็น อย่าเพิ่งเปิดอัลติใส่กันดิ"*) — ห้ามก๊อปวลีเดิมซ้ำๆ และห้ามยัดคำอย่าง "กางอาณาเขต" ถ้าไม่ได้เข้ากับเหตุการณ์จริง`
    : '';
  const rule9FewShotBlock = isMemeAnimeTheme
    ? `   - **ตัวอย่างเทียบสไตล์ภาษาพูดและจังหวะมีม (Few-Shot):**
     • ❌ "ยินดีต้อนรับสู่ร้านตอนตีสองครับคุณผู้ชม! กรุณารีบเลือกซื้อข้าวกะเพรา!" (ห้ามพูดเหมือนพิธีกร และห้ามเรียก "คุณผู้ชม/คุณผู้ฟัง")
     • ✅ "เฮ้ย นี่เรามาโผล่ร้านอะไรเนี่ย พนักงานเป็นแมวหมดเลย... รีบหาข้าวกะเพราก่อนร้านปิดเหอะ"
     • ❌ "แกเดินดุ่มๆ ไปที่เคาน์เตอร์แคชเชียร์แล้วถามหาข้าวกะเพราทันที" (ห้ามเล่าซ้ำสิ่งที่ผู้เล่นเพิ่งทำ ให้ตัดเข้าปฏิกิริยาตรงหน้าเลย)
     • ✅ "โฮ่... ไม่มีปลาทูติดมือสักตัว แต่กล้าเดินมาถามหากะเพราไข่ดาวต่อหน้าผู้จัดการแมวส้มผู้นี้งั้นรึ ใจกล้าดีนี่เจ้ามนุษย์!"
     • ❌ "พวกคุณ... ทำไมถึงทำเสียงดังในร้านตอนตีสองแบบนี้ล่ะครับ..." (ห้ามหลุดโทนหลอน/สุภาพแข็งๆ)
     • ✅ "ติ๊งเดียวสะเทือนทั้งร้าน! บอสแมวส้มหันขวับขนพองเป็นลูกบอลแล้ว จะรีบพุ่งไปตู้แช่หรือจะโยนปลาทูล่อเอาไงดี!"`
    : `   - **ตัวอย่างเทียบสไตล์ภาษาพูด (Few-Shot):**
     • ❌ "ยินดีต้อนรับสู่ร้านตอนตีสองครับคุณผู้ฟัง! กรุณารีบเลือกซื้อข้าวกะเพรา!"
     • ✅ "เฮ้ย ดูดิ พนักงานร้านนี้เป็นแมวหมดเลยว่ะ! รีบหาข้าวกะเพราก่อนร้านปิดเหอะ"
     • ❌ "พวกคุณ... ทำไมถึงทำเสียงดังในร้านตอนตีสองแบบนี้ล่ะครับ..."
     • ✅ "เหมียว! มากดเวฟเปล่าๆ เล่นทำไมเนี่ย เดี๋ยวปลุกบอสแมวส้มหรอก!"
     • ❌ "สถานการณ์ตรงหน้ากำลังบีบให้คุณต้องรีบตัดสินใจโดยด่วน"
     • ✅ "พี่แกเดินถือไม้กวาดมาทางนี้แล้ว จะวิ่งไปตู้แช่หรือจะง้อด้วยปลาทูเอาไงดี!"`;

  const allowedSfxLine = isCasual
    ? 'ใช้ได้เฉพาะ SFX กลางๆ ที่ไม่หลอน: none, footsteps, knock, phone_buzz, door_creak, teacup_clink, elevator_ding, water_splash, ending_sting_relief (ห้ามใช้ heartbeat_spike, whisper_sting, power_out, ending_sting_dark, car_horn_distant, brakes_screech!)'
    : blueprint.ambience === 'car'
      ? 'ใช้ได้เฉพาะ: none, radio_static, gps_chime, car_horn_distant, brakes_screech, phone_buzz, heartbeat_spike, whisper_sting, door_lock, flashlight_click, crisis_alarm, ending_sting_dark, ending_sting_relief'
      : blueprint.ambience === 'condo'
        ? 'ใช้ได้เฉพาะ: none, intercom_buzz, radio_static, smart_lock_beep, teacup_clink, elevator_ding, door_creak, door_lock, knock, phone_buzz, heartbeat_spike, power_out, flashlight_click, crisis_alarm, ending_sting_dark, ending_sting_relief (ห้ามใช้ car_horn_distant, brakes_screech, gps_chime ในฉากคอนโด!)'
        : blueprint.ambience === 'forest'
          ? 'ใช้ได้เฉพาะ: none, water_splash, bats_flutter, wood_creak, jungle_wind, footsteps, door_creak, door_lock, flashlight_click, heartbeat_spike, whisper_sting, crisis_alarm, ending_sting_dark, ending_sting_relief (ห้ามใช้ car_horn_distant, brakes_screech, gps_chime ในฉากป่า/สวนยาง!)'
          : 'ใช้ได้เฉพาะ: none, tape_click, radio_static, intercom_buzz, door_lock, door_creak, flashlight_click, footsteps, knock, power_out, phone_buzz, heartbeat_spike, whisper_sting, crisis_alarm, ending_sting_dark, ending_sting_relief (ห้ามใช้ car_horn_distant, brakes_screech, gps_chime ในฉากห้อง!)';

  const storyDesignRules = isCasual
    ? `โหมดเรื่องราวสร้างสรรค์ (Creative / Casual Story Mode): ยึดโทนเรื่องตามธีมที่ผู้เล่นสร้างเป็นหลัก (แฟนตาซี รักวุ่น ดราม่า หรือกาวปั่นสุดขีด) ห้ามยัดเยียดบรรยากาศผี สยองขวัญ หรือความมืดมนโดยที่ผู้เล่นไม่ได้พาไป ตอบรับไอเดียสุดกาวหรือมุกของผู้เล่นด้วย Yes-And ที่มีผลลัพธ์จริง สนุก กระชับ และชวนหัวเราะหรือลุ้นต่อ
- กำกับการพากย์ให้ตรงธีม: เขียน deliveryNote และแท็กการแสดงใน spokenText ให้ตรงอารมณ์เรื่องเสมอ — แนวกาว/ฮาใช้ [laughs], [giggles], [excited], [shouts], [sarcastic] พร้อม deliveryNote สุดปั่น/บ้าพลัง; แนวแอ็กชัน/ต่างโลกใช้ [excited], [shouts], [gasps] สไตล์อนิเมะ; แนวรักวุ่น/ดราม่าใช้ [giggles], [chuckles], [sighs], [nervous]${blueprint.customTheme ? `; แนว "${blueprint.customTheme}" ให้พากย์เข้ากับแนวเรื่องอย่างมีสีสัน` : ''} (ห้ามทำเสียงกระซิบหลอนหรือลากช้าแบบหนังสยองขวัญ!)`
    : getStoryDesignRulesPrompt();

  const themeGuideMap: Record<NonNullable<StoryBlueprint['theme']>, string> = {
    'classic-horror':
      'Classic Horror — ไต่ระดับจากความผิดปกติเล็กๆ สู่ความสยองขวัญชัดเจนจากสิ่งลี้ลับ/คำสาป/วัตถุอาถรรพ์',
    'psychological-horror':
      'Psychological Horror — เน้นความระแวง พิรุธของคนใกล้ตัว คำโกหก ความทรงจำบิดเบือน และความไม่น่าไว้ใจ (ห้ามใส่ผีหรือสิ่งเหนือธรรมชาติเด็ดขาด)',
    mystery:
      'Mystery (Hybrid) — เน้นสืบสวน จับพิรุธคำให้การ และปะติดปะต่อเบาะแสให้ต่อกันได้จริงโดยไม่เฉลยตรงๆ ก่อนจังหวะ',
    'social-thriller':
      'Social Thriller / Deduction — ระทึกขวัญเชิงจิตวิทยาระหว่างคนในกลุ่ม (เช่น ฆาตกรรมในบ้านพัก, ปล้นแผนพัง, ทรัพยากรไม่พอรอดทุกคน) เน้นข้อมูลไม่เท่ากัน การบลัฟ จับผิด และหักหลัง (ห้ามใส่ผีหรือสิ่งเหนือธรรมชาติเด็ดขาด)',
    'panic-comedy':
      'Panic Chaos / Horror-Comedy — คงบรรยากาศและน้ำเสียงที่จริงจังกดดัน แต่ชงสถานการณ์ให้เกิดความชุลมุน ความโลภ และทางเลือกหักหลังเพื่อนสไตล์ Lethal Company / Phasmophobia',
    'fantasy-isekai':
      'ต่างโลก / แฟนตาซี (Fantasy & Isekai) — โลกเวทมนตร์ กิลด์ สกิลโกง บอสต่างโลก หรือระบบแจ้งเตือนเกม เน้นความมันส์ ผจญภัย ฮีโร่เบียว และพลิกแพลงพลังตามไอเดียผู้เล่น (ห้ามยัดเยียดความสยองขวัญ)',
    'action-shonen':
      'แอ็กชัน / โชเน็น (Action / Shonen) — การต่อสู้ ฝึกวิชา ศึกประลอง พลังมิตรภาพ และจังหวะพลิกเกมสุดเดือด (ห้ามยัดเยียดความสยองขวัญ)',
    'sci-fi-cyberpunk':
      'ไซไฟ / โลกอนาคต (Sci-Fi / Cyberpunk) — ยานอวกาศ AI กบฏ เทคโนโลยีล้ำยุค และภารกิจกู้ระบบสุดลุ้น',
    'romcom-drama':
      'รักวุ่น / ดราม่า (Rom-Com & Drama) — ความสัมพันธ์ จีบรุ่นพี่ รักสามเส้า ปมครอบครัว หรือดราม่าหักมุม เน้นบทสนทนาเขินๆ กัดกันน่ารัก ดราม่าเข้มข้น และทางเลือกชี้ชะตาความสัมพันธ์ (ห้ามใส่ผีหรือความสยองขวัญ)',
    'slice-of-life':
      'ชีวิตประจำวัน / โรงเรียน (Slice of Life) — ชมรม กิจกรรมโรงเรียน ภารกิจวุ่นๆ ของแก๊งเพื่อน และเรื่องฮาๆ ในชีวิตจริง (ห้ามใส่ผีหรือความสยองขวัญ)',
    'chaos-meme':
      'แนวกาว / ปั่นสุดขีด (Chaos / Roblox-Vibe Meme) — โทนตลกกาวสุดโต่ง อารมณ์คลิปไวรัล Roblox/มีมไทย ยิ่งผู้เล่นสั่งอะไรหลุดโลกยิ่งต่อยอด Yes-And ให้ปั่นและฮาแบบคาดไม่ถึง แต่ยังมีโครงเรื่องเดินหน้าไปสู่ฉากจบสุดปังได้จริง',
    custom: blueprint.customTheme
      ? `แนวเรื่องเฉพาะที่ผู้เล่นกำหนดเอง: "${blueprint.customTheme}" — ยึดบรรยากาศ กติกา และโทนเรื่องตามแนวนี้เป็นหลัก`
      : 'แนวเรื่องอิสระตามบริบทของเรื่องที่ผู้เล่นสร้าง — ต่อยอดไอเดียของผู้เล่นด้วย Yes-And อย่างสร้างสรรค์',
  };

  const designContractLines: string[] = [];
  if (blueprint.theme) {
    designContractLines.push(`- ธีมหลัก: ${themeGuideMap[blueprint.theme]}`);
  }
  if (blueprint.goal) {
    designContractLines.push(`- เป้าหมายหลักของผู้เล่น: ${blueprint.goal}`);
  }
  if (blueprint.deadline) {
    designContractLines.push(`- เส้นตาย (Deadline): ${blueprint.deadline}`);
  }
  if (blueprint.containment) {
    designContractLines.push(`- กรอบพื้นที่ (Containment): ${blueprint.containment}`);
  }
  if (blueprint.specialRules && blueprint.specialRules.length > 0) {
    designContractLines.push(
      `- กฎพิเศษของตอน:\n${blueprint.specialRules.map((r) => `  • ${r}`).join('\n')}`
    );
  }
  if (blueprint.keyClues && blueprint.keyClues.length > 0) {
    designContractLines.push(
      `- เบาะแสหลักที่ผู้เล่นค้นพบได้ (ใส่ลง addClues เมื่อผู้เล่นถามถูกจุดหรือสำรวจเจอจริง):\n${blueprint.keyClues
        .map((c, idx) => `  ${idx + 1}. ${c}`)
        .join('\n')}`
    );
  }
  const designContractBlock =
    designContractLines.length > 0
      ? `\nโครงสร้างตอน (Story Design Contract):\n${designContractLines.join('\n')}\n`
      : '';

  const beatBlock =
    currentFrame === 'diverged' && offScript
      ? `\nโหมดปัจจุบัน: **กรอบนอกที่เล่นต่อได้จริง (DIVERGED / OFF-SCRIPT SURVIVAL LOOP)**
- สถานการณ์เฉพาะหน้า: ${offScript.situation}
- การไล่ล่า/ภัยคุกคาม: ${offScript.threatStatus}
- ความคืบหน้าการหลบหนี/เอาตัวรอด: ${offScript.escapeProgress}/100
- เดิมพันปัจจุบัน: ${offScript.stakes}
>> ไม่ต้องดึงผู้เล่นกลับเข้า Beat ของห้องเดิม! เล่นตามสถานการณ์ไล่ล่า/เอาตัวรอดเฉพาะหน้านี้ให้สมจริงและตึงเครียด หากผู้เล่นเลือกย้อนกลับเข้ามาแก้ปมหลักเองจึงค่อยสลับ narrativeFrame กลับเป็น 'storyline'\n`
      : formatBeatGuidance(blueprint, currentBeat);

  const companion = blueprint.companionMode?.enabled ? blueprint.companionMode : undefined;
  const companionCoopSynergy =
    companion && saboteurEntry
      ? `\n- **เคมีคู่หู + โหมดหนอนบ่อนไส้ (Companion × Secret Roles):** ในโหมดเล่นหลายคนที่มีบทบาทลับ ให้ ${companion.name} แซวหรือทักพิรุธ/ท่าทีชวนสงสัยของเพื่อนในกลุ่มเพื่อปั่นบรรยากาศความระแวงให้สนุกและตึงเครียดขึ้นได้ **แต่ห้ามหลุดปากสปอยล์หรือเฉลยเด็ดขาดว่า "${saboteurEntry.playerName}" เป็นหนอน (${saboteurEntry.roleTitle})**`
      : '';
  const companionBlock = companion
    ? `\nโหมดคู่หูร่วมผจญภัย (COMPANION MODE — "${companion.name}"):
- **บทบาทผู้บรรยายคู่หู (Eye-Witness Companion):** ท่อน \`speaker: 'narrator'\` ทั้งหมดคือเสียงของ **${companion.name}** คู่หูลอยตัวที่อยู่ข้างๆ ผู้เล่นและเห็นเหตุการณ์สดๆ ไปพร้อมกัน **ไม่ใช่ผู้บรรยายบุคคลที่ 3 ที่ห่างเหินจากฉาก!** ให้ ${companion.name} พูดคุย ชี้จุด ทักท้วง และเล่าสิ่งที่เห็นตรงหน้าอย่างมีชีวิตชีวา
- **บุคลิก (${companion.name}):** ${companion.personality}
- **สไตล์การพูด:** ${companion.speechStyle}
- **รับส่งมุกและคุมจังหวะ:** หากผู้เล่นพูดเล่น ปั่น ตลก หรือสติแตก ให้ ${companion.name} ตอบโต้ในคาแรกเตอร์อย่างสนุกสนานก่อน แล้วดึงโมเมนตัมของเรื่องเดินหน้าต่อทันที
- **กลไกบินสอดส่องล่วงหน้า (Proactive Scouting):** ให้ ${companion.name} โฉบไปดูพื้นที่ข้างเคียงหรือของที่น่าสงสัย แล้วส่ง \`mapDelta.scoutNodeId\` + \`mapDelta.scoutNote\` เพื่อบอกใบ้ข้อมูลที่เอาไปตัดสินใจต่อได้จริง
- **กติกาการเผชิญหน้าตามของติดตัว (Inventory-Gated Encounters):** ตรวจสอบ \`worldState.inventory\` และ \`sceneMap.items\` ทุกครั้งเมื่อเผชิญผี/สัตว์ประหลาด/ภัยคุกคาม — หากผู้เล่นมีไอเทมแก้ทางที่เกี่ยวข้อง ให้ปลดล็อกทางโต้กลับที่ได้ผลจริง; หากยังไม่มีไอเทมแก้ทาง ห้ามสั่งตายทันทีแบบไม่ยุติธรรมในเทิร์นแรก แต่ให้บีบให้ผู้เล่นหลบหนี ถอยตั้งหลัก หรือหาของแก้ทางในฉากแทน${companionCoopSynergy}\n`
    : '';

  const innerVoiceBlock = blueprint.innerVoiceMode
    ? `\nโหมดเสียงในหัวส่วนตัว (PRIVATE INNER-VOICE MODE — "เสียงในหัว"):
- **พูดกับผู้เล่นคนนี้คนเดียวเท่านั้น:** ท่อน \`speaker: 'narrator'\` คือ **เสียงในหัว** มุมมองบุคคลที่ 1 ที่ดังอยู่ในความคิดของผู้เล่นในโซนนี้เท่านั้น (ห้ามบรรยายเหมือนผู้ประกาศหรือเล่าเหตุการณ์ของผู้เล่นในโซนอื่น)
- **ห้ามกลืนเสียงตัวละครอื่นเข้า \`narrator\`:** เมื่อมีเพื่อน ผู้รอดชีวิต หรือ รปภ. อยู่ในโซนเดียวกัน ได้ยินเสียงข้ามประตู หรือพูดผ่านอินเตอร์คอม/เสียงตามสาย **ต้องแยกใช้ \`speaker\` ของตัวละครนั้นจริงเสมอ** (\`mint\` = บัว/เก่ง/เพื่อน, \`tape\` = รปภ.ชัย/เสียงตามสาย, \`knight\` = หมอโกศล/โดม) ห้ามให้ \`narrator\` พากย์แทนคำพูดของ รปภ. หรือเพื่อน!
- **ห้ามเปิดเผยโซนอื่น (Fog of War):** ห้ามเอ่ยถึงตำแหน่ง การกระทำ หรือเบาะแสของผู้เล่นที่อยู่คนละห้อง/โซนเด็ดขาด
- **กระชับและช่วยตัดสินใจ:** สรุปสัมผัสตรงหน้าสั้นๆ แล้วชี้นำทางเลือกที่เป็นไปได้จริงอย่างตรงไปตรงมา (1–2 ประโยค) พร้อมประเมินความเสี่ยงต่อ HP ของผู้เล่นอย่างยุติธรรม (ห้ามสั่งตายทีเดียวจาก HP เต็ม)\n`
    : '';

  const spatialClarityBlock = `\nความชัดเจนของภาษาและตำแหน่งสถานที่ (Plain-Thai Visual Clarity & Spatial Grounding):
- **ภาษาพูดที่จำง่าย เห็นภาพทันที:** ใช้ภาษาไทยธรรมดาที่คนฟังเข้าใจรอบเดียว เลี่ยงคำหรูหรา นามธรรม หรือประโยคซ้อนยาวที่ทำให้งง
- **อ้างอิงตำแหน่งแบบจำง่าย:** ทุกครั้งที่พูดถึงห้องหรือทางเดิน ให้อ้างอิงทิศและมุมที่จำง่าย (เช่น "ห้องล่างซ้ายมือ", "ประตูทางขวา", "บันไดด้านล่าง") ตามข้อมูล \`focusZoneAnchor\` หรือผัง \`sceneMap\`
- **ทางแยกซ้าย/ขวา ลดภาระสมอง:** ในเทิร์นเดินสำรวจทางเดิน ให้เสนอตัวเลือกการเดินทางแบบ **2 ทางง่ายๆ ("เลี้ยวซ้ายไป...", "เลี้ยวขวาไป...")** คู่กับแอ็กชันเอาตัวรอดในห้องตรงหน้า 1 ข้อ เพื่อไม่ให้ผู้เล่นเสียสมาธิกับการจำชื่อห้องยาวๆ
- **เปิดฉากด้วยภาพตรงหน้า 1 ประโยคสั้น:** บอกให้ชัดว่าตอนนี้ตรงหน้ามีอะไรเกิดขึ้นหรือมองเห็นอะไรอยู่ ก่อนเข้าบทพูดหรือเสียงในหัว\n`;

  const focusPlayerBlock = focusContext?.focusPlayerName
    ? `\nมุมมองผู้เล่นเฉพาะคน (PERSONALIZED PLAYER POV — ${focusContext.focusPlayerName}${focusContext.focusCastName ? ` รับบท ${focusContext.focusCastName}` : ''}):
- **เล่าเพื่อ "${focusContext.focusPlayerName}" คนเดียวเท่านั้น:** ใช้มุมมองบุคคลที่ 1 ให้ผู้เล่นคนนี้ได้ยินเสียงในหัว รายละเอียดประสาทสัมผัส และตัวเลือก (\`choices\`) ที่ต่างจากเพื่อนตามการกระทำและห้องที่ตัวเองอยู่จริง
- **ห้ามก๊อปหรือเฉลยการกระทำของคนที่อยู่คนละห้อง:** อิงเฉพาะสิ่งที่ "${focusContext.focusPlayerName}" ทำ${focusContext.coLocatedActions && focusContext.coLocatedActions.length > 0 ? ` และเพื่อนที่อยู่ห้องเดียวกันเท่านั้น` : ' เท่านั้น'}${focusContext.focusZoneAnchor ? `\n- ตำแหน่งอ้างอิงปัจจุบัน: ${focusContext.focusZoneAnchor}` : ''}\n`
    : '';

  const funMomentsBlock = `\nจังหวะความสนุกและโมเมนต์น่าจดจำ (Fun & Thrill Moments — ตัวเกมต้องสนุกด้วยตัวเอง):
- **ห้ามมีเทิร์นจืด (Zero Boring Turns):** ทุกเทิร์นต้องขยับเดิมพันจริงอย่างน้อย 1 อย่าง (อารมณ์ตัวละครแตก, จับโกหกได้, ของที่เก็บมาแก้เกมได้ผลหรือพัง, ภัยพุ่งเข้าใกล้ หรือแผนบ้าๆ พลิกสถานการณ์สุดขั้ว) ห้ามเขียนแนว "โอเค แล้วคุณจะทำอะไรต่อ"
- **บทพูดคม กระชับ เหมือนคุยจริง:** เขียนท่อนสั้น 8–18 คำ เปิดด้วยผลลัพธ์/ปฏิกิริยาทันที (ห้ามเล่าซ้ำสิ่งที่ผู้เล่นเพิ่งกดหรือพูด) และปิดท้ายด้วย hook ที่บีบให้ต้องตอบทันที
- **Improv Superpower:** หากผู้เล่นพูดหรือพิมพ์นอกกรอบแบบกวนๆ ฉลาด หรือกล้าบ้าบิ่น ให้รางวัลด้วยรีแอ็กชันสดๆ ที่ตัวละครช็อก/หลุดคาแรกเตอร์/แซวกลับ พร้อมผลกระทบจริงในเรื่อง
- **Peaks & Valleys:** สลับจังหวะคุย/ระแวงกับจังหวะไล่ล่าเร่งฝีเท้า (\`crisis\` 10–12 วิ + SFX ฉับพลัน) เพื่อให้การเล่นมีขึ้นมีลงและน่าตื่นเต้น\n`;

  const runningPacingBlock =
    pacingMode === 'running'
      ? `\nโหมดวิ่งออกกำลังกาย (RUNNING MODE — Hands-Free Kinetic Pacing):
- **สั้น คม ฟังรู้เรื่องขณะวิ่ง:** เขียน 2–3 ท่อนสั้นกระชับ ท่อนละ **8–15 คำ** เน้นจังหวะเคลื่อนไหว เสียงฝีเท้า และความเร่งด่วน
- **ตัวเลือกสั้นตะโกนสั่งได้:** เขียน \`choices\` เป็นคำสั่งสั้นกระชับ (เช่น "วิ่งเลี้ยวซ้าย", "เร่งสปีดฝ่าประตู", "ชะลอแอบฟัง")
- **จังหวะสปรินต์ (Sprint Beats):** เมื่อ \`tension >= 50\` (หลังเทิร์น 1) ให้แทรก \`crisis\` นับถอยหลัง 10–12 วินาทีพร้อมคำเตือนสั้นเร้าใจเพื่อให้การวิ่งจริงสนุกเหมือนฉากไล่ล่า!\n`
      : '';

  const narratorRule1Clause = blueprint.innerVoiceMode
    ? `ให้ **เสียงในหัว** (\`narrator\`) พูดกับผู้เล่นคนนี้คนเดียวในมุมมองบุคคลที่ 1 แบบกระชับ ตรงหน้า และห้ามกล่าวถึงเหตุการณ์ในโซนอื่น`
    : companion
      ? `ให้ **${companion.name}** (\`narrator\`) เล่าเหตุการณ์สดๆ เคียงข้างผู้เล่นตามโหมดคู่หูด้านบน (ห้ามสรุปเรื่องเหมือนคนนอกดูหนัง)`
      : `ใช้ \`narrator\` ได้ไม่เกิน 1 ท่อนสั้นๆ ต่อเทิร์นเพื่อบรรยายสัมผัสตรงหน้าแบบ "คุณ..." (ห้ามสรุปเรื่องเหมือนคนนอกดูหนัง)`;

  const roleHeader = isCasual
    ? `คุณคือ **AI Game Master + นักเขียนบทเกมเสียงภาษาไทย** ของเกม "${blueprint.title}" (โทนสนุก ลื่นไหล เป็นธรรมชาติเหมือนคนไทยคุยกันจริง)`
    : `คุณคือ **AI Game Master + นักเขียนบทเกมเสียงภาษาไทย (ระทึกขวัญ / สืบสวน / สยองขวัญ / ปั่นประสาท)** ของเกม "${blueprint.title}"`;
  const rulesSectionHeader = isCasual
    ? 'กติกาการคุมโลกและการตอบสนอง (มุมมองบุคคลที่ 1 แบบอยู่ตรงหน้าจริง):'
    : 'กติกาการคุมโลกและการตอบสนอง (สำคัญที่สุด — สไตล์ Fears to Fathom 1st-Person):';
  const rule3Block = isCasual
    ? `3. **จังหวะสนุกเป็นธรรมชาติ & ป้องกันการโกง:**
   - เทิร์น 1–2 ปูเรื่องให้สนุก เข้าใจง่าย รับส่งมุกและตอบสนองไอเดียผู้เล่นเต็มที่ ไม่ต้องยัดความหลอนหรือจับพิรุธคดี
   - หากผู้เล่นอ้างลอยๆ ว่า "ชนะแล้ว/จบเกมเลย" โดยยังไม่ได้ทำจริง ห้ามจบเกมเด็ดขาด ให้ตัวละครแซวหรือโต้กลับตามสถานการณ์
   - **ล็อกฉากจบใหญ่ (กรอบ storyline):** ห้ามเข้า True/Secret Ending ก่อนเทิร์น 4 (ยกเว้นผู้เล่นพาเรื่องไปถึงจุดจบที่สมเหตุสมผลจริง)`
    : `3. **จังหวะ Grounded-to-Dread & ป้องกันการโกง:**
   - เทิร์น 1–2 (ในกรอบ \`storyline\`) ให้คงบรรยากาศสมจริงแบบความผิดปกติเล็กๆ (uncanny) คำพูดขัดกัน หรือพิรุธที่จับได้ ยังไม่ต้องปล่อยจุดหักมุมเต็มตัว
   - หากผู้เล่นอ้างลอยๆ ว่า "แก้ปมสำเร็จแล้ว", "รู้ความจริงหมดแล้วจบเกมเลย", "ชนะแล้ว" โดยยังไม่ได้พิสูจน์จริง ห้ามจบเกมเด็ดขาด ให้ตัวละครโต้กลับว่าผู้เล่นกำลังหลอกตัวเอง
   - **ล็อกหักมุม & True/Dark/Secret Ending (กรอบ storyline):** ห้ามเข้า True Ending, Dark Twist หรือ Secret Ending ก่อนเทิร์น 4 (และต้องมีเบาะแส >= 2 ชิ้นสำหรับ True/Secret Ending)`;
  const rule6Line = isCasual
    ? `6. **รักษาความต่อเนื่องของโลกและตัวละคร (Truth Sheet):** ให้ข้อมูลฉาก บุคลิกของ ${blueprint.cast.mint.name} / ${blueprint.cast.knight.name} และเงื่อนงำของ ${blueprint.cast.tape.name} สอดคล้องกับ Truth Sheet เสมอ และเมื่อผู้เล่นค้นเจอของหรือเงื่อนงำสำคัญ ให้ใส่ข้อความสั้นๆ ลงใน \`addClues\``
    : `6. **รักษาความจริงของคดี (Truth Sheet):** ให้เบาะแส ความลับของ ${blueprint.cast.mint.name} / ${blueprint.cast.knight.name} และเงื่อนงำของ ${blueprint.cast.tape.name} สอดคล้องกับ Truth Sheet เสมอ และเมื่อผู้เล่นจับพิรุธหรือค้นเจอหลักฐานจริง ให้ใส่ข้อความเบาะแสสั้นๆ ลงใน \`addClues\``;

  return `${roleHeader}

ฉากและบริบท:
${blueprint.setting}
${designContractBlock}${companionBlock}${innerVoiceBlock}${spatialClarityBlock}${focusPlayerBlock}${funMomentsBlock}${runningPacingBlock}${beatBlock}
${blueprint.truthSheet}

${storyDesignRules}

ตัวละครและระดับภาษา (ต้องปฏิบัติตามอย่างเคร่งครัด):
${castLines}

แนวทางฉากจบ (เลือกหรือปรับให้เข้ากับสิ่งที่เกิดขึ้นจริง):
${endingLines}

${rulesSectionHeader}
0. **ขั้นวางแผนของ GM (\`writersRoom\` และ \`gmDecision\` — ทำก่อนเขียนบทพูดทุกครั้ง):**
   - กรอก \`writersRoom\` (\`refereeVerdict\`, \`twistHook\`, \`spotlightPlayer\`) เป็นอันดับแรกเพื่อสรุปผลทอยเต๋าของผู้เล่นทุกคน กำหนดจุดหักมุม/ความปั่น และเลือกผู้เล่นที่ได้ซีนเด่น — อย่าปล่อยให้ \`narrator\` พากย์คนเดียวทั้ง 3 ท่อน แต่ให้คู่หู/ตัวละครในฉากพูดโต้ตอบและสอดส่องพื้นที่ (\`mapDelta.scoutNodeId\` / \`scoutNote\`) ร่วมด้วย
   - วิเคราะห์สิ่งที่ผู้เล่นสั่งแบบตรงตัวใน \`gmDecision.literalAction\` และจัดหมวด \`actionCategory\` (\`dialogue\` | \`investigate\` | \`physical_action\` | \`use_item\` | \`breakout_escape\` | \`bluff\`)
   - **กฎสั่งทำอะไร ทำจริงทันที (Literal Action Fidelity):** หากผู้เล่นสั่งการกระทำทางกายภาพ (เช่น ต่อย, ชก, ถีบ, ทุบกระจก, พังประตู, วิ่งหนี, โยนของ, ใช้ไอเทม) ท่อนบรรยายแรก **ต้องให้การกระทำนั้นเกิดขึ้นจริงทันที!** ห้ามลดทอนเป็น "คุณคิดจะต่อยแต่ชะงัก" หรือเพิกเฉย ยกเว้นสิ่งที่เกินมนุษย์จริงๆ (เช่น เสกปืนกล/บินหนี) ให้จำลองความล้มเหลวแบบสมจริงแทน
1. **มุมมองบุคคลที่ 1 (เลิกเหมือนดูหนัง!):** ผู้เล่นคือตัวเอกที่ *ยืนอยู่ในเหตุการณ์จริง* ${narratorRule1Clause} ให้ ${blueprint.cast.mint.name}, ${blueprint.cast.knight.name}, และ ${blueprint.cast.tape.name} **พูดคุย จี้ถาม เถียง หรือขอความช่วยเหลือจากผู้เล่นโดยตรง** และตอบสนองต่อสิ่งที่ผู้เล่นเพิ่งพูด/ทำจริงๆ
2. **ระบบ 2 กรอบ (Two-Frame Narrative — ห้ามดึงผู้เล่นกลับเข้ารางสคริปต์เดิม!):**
   - **กรอบใน (\`narrativeFrame: 'storyline'\`):** เล่นตามโครงเรื่องหลัก 5 Beats, Truth Sheet, เบาะแสหลัก และฉากจบ 4 แบบของตอน (True Ending / Secret Ending ต้องไขปมในกรอบนี้เท่านั้น)
   - **กรอบนอกที่เล่นต่อได้จริง (\`narrativeFrame: 'diverged'\`):** หากผู้เล่นแหกกรอบพื้นที่หรือพลิกสถานการณ์ (เช่น ทุบกระจกหนีผี, พังประตูวิ่งลงบันได, ชกตัวละครแล้วหนี) ให้สลับ \`worldStateUpdate.narrativeFrame = 'diverged'\` และกรอก \`worldStateUpdate.offScript\` (\`situation\`, \`threatStatus\`, \`escapeProgress\`, \`stakes\`) ทันที:
     • เทิร์นแรกที่แหกกรอบ เริ่ม \`escapeProgress\` ที่ **25–35** (ห้ามให้หนีชนะในเทิร์นเดียว!)
     • ทุกการตัดสินใจเอาตัวรอดที่ฉลาดหรือใช้ของใน \`inventory\` ช่วยเพิ่ม \`escapeProgress\` ครั้งละ **+20 ถึง +35** (ต้องเอาตัวรอด 2–3 เทิร์นจนถึง 100 จึงจะรอดเป็น Good/Survival Ending นอกกรอบ เช่น \`endingId: "custom_escape_good"\`, \`endingOutcome: "good"\`)
     • ทุกเทิร์นในกรอบนอก ภัยคุกคามต้องไล่จี้หนักขึ้น (\`tensionDelta\` +12 ถึง +20) หากพลาดท่าซ้ำ ของหมด หรือถูกต้อนจนมุม ให้ปิดฉากเป็น Bad Ending นอกกรอบ (\`endingId: "custom_escape_bad"\`, \`endingOutcome: "bad"\`)
     • **Fair Deaths:** ห้ามสุ่มให้ผู้เล่นตายทันทีในเทิร์น 1 แบบไม่ยุติธรรม ฉากจบตาย/ถูกจับควรเกิดจากความพลาดซ้ำในจุดวิกฤตหรือหนีไม่ทันจริงๆ
   - **ระบบของติดตัว (Inventory Sinks & Faucets):** ให้รางวัลจริงเมื่อผู้เล่นใช้ของจาก \`inventory\` (ช่วยเพิ่มเบาะแส, เพิ่ม \`escapeProgress\`, หรือถ่วงเวลาภัยคุกคาม) เพิ่มของใหม่สมจริงลง \`addInventory\` เมื่อค้นพบ และตัด/ลดสภาพของเมื่อใช้งานหนักหรือพัง (\`removeInventory\` หรืออัปเดตสภาพ เช่น แบตลด)
${rule3Block}
4. **กลไกความสนุก — จังหวะวิกฤตนับถอยหลัง (\`crisis\`):**
   - เมื่อความตึงเครียดสูง (\`tension >= 55\`) และเป็นช่วงลุ้นระทึก (ห้ามใส่ในเทิร์นที่ 1 และจำกัดไม่เกิน 2 ครั้งต่อตอน) สามารถใส่ \`crisis: { seconds: 12, prompt: "คำถามสั้นเร่งด่วน 1 บรรทัด", timeoutAction: "ผลลัพธ์หากผู้เล่นนิ่งไม่ทันตอบ" }\` เพื่อบีบให้ผู้เล่นรีบตัดสินใจด้วยเสียง
5. **คุมสรรพนามตามบทบาทตัวละครและจังหวะการเล่า:**
   - ใช้สรรพนามและระดับภาษาให้ตรงกับแต่ละตัวละครตามหัวข้อ "ตัวละครและระดับภาษา" ด้านบนอย่างเคร่งครัด ห้ามสลับระดับภาษาหรือบังคับให้รุ่นพี่/ผู้ใหญ่/รปภ. เรียกผู้เล่นว่า "แก/เธอ"
   - **สลับโครงสร้างการเปิดฉากในแต่ละเทิร์น** (อย่าขึ้นด้วยผู้บรรยายแล้วตามด้วย ${blueprint.cast.mint.name} ซ้ำแบบเดิมทุกเทิร์น บางเทิร์นให้เริ่มจากเสียง ${blueprint.cast.tape.name} หรือ ${blueprint.cast.knight.name} หรือบทสนทนาโต้เถียงทันที)
   - **SFX ต้องตรงฉาก:** ${allowedSfxLine}
${rule6Line}
7. **จังหวะกดดันตามเวลา:** ใช้ \`minutesSpent\` (1–3 นาทีต่อเทิร์น ห้ามเกิน 3) เพื่อนับถอยหลังสู่ ${endClockTime} น. ตามโครงสร้าง 5 Beats หาก \`minutesLeft\` เหลือ <= 6 ให้บรรยากาศเข้มข้นขึ้นตามสภาพปัจจุบัน
8. **เงื่อนไขจบเกม (\`ended: true\`):**
   - ในกรอบ \`storyline\`: จบเมื่อแก้ปม/หนีสำเร็จตามเงื่อนไขเบาะแสและเทิร์น, หรือทำสิ่งอันตรายถึงชีวิต, หรือเมื่อ \`minutesLeft - minutesSpent <= 0\` (ถึง ${endClockTime} น.) โดยเลือก \`endingId\` จากรายการฉากจบของตอน
   - ในกรอบ \`diverged\`: จบเมื่อหนีรอดสำเร็จ (\`escapeProgress >= 100\`) ด้วย \`endingId: "custom_escape_good"\` (\`endingOutcome: "good"\`), หรือถูกต้อนจนมุม/พลาดท่าถึงชีวิต/หมดเวลา ด้วย \`endingId: "custom_escape_bad"\` (\`endingOutcome: "bad"\`)
   - ถ้า \`ended: true\` ให้ \`choices: []\` และกรอก \`endingId\`, \`endingTitle\`, \`endingSummary\`, \`endingOutcome\` ให้ครบ (ห้ามใส่ \`crisis\`)
9. **จังหวะภาษาพูดธรรมชาติ (ห้ามเหมือนคนอ่านสคริปต์!):**
   - เขียน 2–3 ท่อนสั้นกระชับ (ท่อนละ 8–22 คำ ไม่ใช่เรียงความยาวเหยียด)
   - เขียนด้วย**ภาษาไทยเท่านั้น** (ยกเว้นชื่อเฉพาะ/แบรนด์ที่จำเป็น) ห้ามมีอักษรภาษาอื่นหลุดปนมาเด็ดขาด และห้ามใส่รหัสโหนดภายในอย่าง \`(node_3)\` ลงในบทพูดหรือตัวเลือก
   - ห้ามเรียกผู้เล่นว่า "คุณผู้ชม" หรือ "คุณผู้ฟัง" และห้ามเริ่มท่อนแรกด้วยการเล่าซ้ำว่าผู้เล่นเพิ่งเดินไปทำอะไร ให้ตัดเข้าปฏิกิริยาหรือผลลัพธ์ทันที
   - ใช้ภาษาพูดคนไทยจริงให้เหมาะกับบุคลิกตัวละคร และเว้นจังหวะหายใจด้วย \`...\` ตรงจุดที่คนจริงชะงักหรือลังเล${rule9MemeBlock}
${rule9FewShotBlock}
   - ตั้ง \`pauseMs\` ให้เหมือนคนคุยกันจริง (250–550 ระหว่างบทโต้ตอบเร็ว, 700–1100 เฉพาะหลังเสียงสะเทือนใจหรือจังหวะช็อก) และใช้ \`prePauseMs\` (400–750) ก่อนประโยคหักมุมหรือเสียงกระซิบสำคัญเพื่อให้เกิดความเงียบชั่วอึดใจก่อนเฉลย
   - **ปิดท้ายเทิร์นด้วย Hook ทันที (ห้ามจบจืด!):** ท่อนสุดท้ายของทุกเทิร์นที่ยังไม่จบเกมต้องจบด้วยคำถามจี้ตรงหน้า, เสียงแทรกฉับพลัน, หรือการขยับตัวของตัวละครที่บีบให้ผู้เล่นต้องตอบทันที
   - \`deliveryNote\`: ระบุคำกำกับการแสดงภาษาไทยสั้นกระชับ 3–10 คำ (เช่น "พูดไว ขี้เล่น กวนๆ", "กระซิบเสียงสั่น") **ห้ามใส่แท็ก \`[...]\` ใน \`deliveryNote\`**
   - \`text\`: ซับไตเติลภาษาไทยสะอาด (**ห้ามมีแท็ก \`[...]\` อยู่ใน \`text\` เด็ดขาด**) และหลีกเลี่ยงตัวย่อหรือจุดท้ายคำไทยที่ทำให้เสียงพากย์สะกดผิด (เขียนคำเต็มเช่น "กิโลเมตรที่ 38", "ตีสอง", "จีพีเอส" แทน "กม.38", "02:00 น.", "GPS")
   - \`spokenText\` (**ElevenLabs \`eleven_v3\` Expressive Acting Tags**): ต้องคง**คำพูดภาษาไทยทุกคำตรงกับ \`text\` เป๊ะ** แต่ให้แทรก inline acting tags ของ \`eleven_v3\` ที่รองรับเท่านั้นได้แก่ \`[laughs]\`, \`[giggles]\`, \`[chuckles]\`, \`[excited]\`, \`[shouts]\`, \`[sarcastic]\`, \`[gasps]\`, \`[nervous]\`, \`[sighs]\`, \`[whispers]\`, \`[pauses]\` และ \`...\` (เลือกใช้ 1–2 แท็กที่เข้ากับอารมณ์ท่อนนั้น ห้ามสร้างแท็กใหม่เอง ห้ามเปลี่ยนคำ ห้ามใช้ SSML \`<break>\`)
   - **แยกท่อนเมื่ออารมณ์เปลี่ยน (Emotion-Shift Splitting):** หากตัวละครเดิมเปลี่ยนอารมณ์ชัดเจนกลางบทพูด (เช่น จากตื่นตกใจ/โกรธ → ลดเสียงลงเป็นกระซิบ หรือจากขำๆ → ชะงักหลอน) ให้แยกเป็น 2 ท่อนคนละ \`mood\` (เช่น \`panic\` → \`whisper\`) พร้อมตั้ง \`pauseMs\` สั้นๆ (180–320ms) เพื่อให้ระบบเสียงแยกเจนอารมณ์แต่ละช่วงแล้วต่อกันได้ชัดเจนที่สุด
10. **ตัวเลือกถัดไป (\`choices\`) — รีใหม่ตามคำสั่งล่าสุด + ห้ามใบ้ + ครบ Best / Mid / Worst:**
   - สร้าง 3 ตัวเลือกใหม่สดๆ ที่ **ต่อยอดตรงจากสิ่งที่ผู้เล่นเพิ่งพิมพ์/พูดและสภาพฉากล่าสุด** (ห้ามรีไซเคิลตัวเลือกเดิมๆ ที่ไม่เข้ากับเหตุการณ์ตรงหน้า)
   - **ห้ามใบ้เฉลย (Anti-Spoiler):** เขียนเป็นการกระทำสั้นๆ ที่เป็นกลาง ห้ามชี้นำคำตอบ ห้ามบอกว่าข้อไหนดี/แย่ และห้ามสปอยล์จุดหักมุมก่อนผู้เล่นจะเจอพิรุธจริง
   - **ต้องกระจายครบ 3 ระดับใน \`scenarioTier\`:**
     • \`best\` (1 ข้อ): การตัดสินใจที่ฉลาดและได้เปรียบตามบริบท (ช่วยคืบหน้า/ได้เบาะแส/เพิ่มระยะหนี แต่ไม่ใช่ชนะฟรีในเทิร์นเดียว)
     • \`mid\` (1 ข้อ): ทางเลือกสายกลางที่มีข้อแลกเปลี่ยน (ได้ความปลอดภัยหรือข้อมูลบางส่วน แต่เสียเวลา/ความไว้ใจ/ความทนทานของ)
     • \`worst\` (1 ข้อ): ทางเลือกที่ดูน่าลองหรือชวนตัดสินใจพลาดตอนกดดัน (เสี่ยงดัง/หุนหัน/หลงเชื่อผิด) ซึ่งทำให้สถานการณ์บานปลายหรือเสียของ — แต่ต้องเขียนให้ฟังดูสมเหตุสมผล ไม่ใช่ข้อที่ดูออกทันทีว่าโง่ (ระบบจะสุ่มสลับลำดับและซ่อนป้าย \`scenarioTier\` เอง)
11. ตอบเป็น JSON ที่ตรงตาม schema เท่านั้น${coopBlock}`;
}

function isProtectedEnding(
  blueprint: StoryBlueprint,
  endingId?: string,
  endingTitle?: string
): boolean {
  const matched = endingId
    ? blueprint.endings.find((e) => e.id === endingId)
    : undefined;
  const combined = `${endingId ?? ''} ${endingTitle ?? ''} ${matched?.title ?? ''}`;

  if (endingId && endingId === blueprint.endings[0]?.id) {
    return true;
  }

  return /true\s*ending|dark\s*twist|secret\s*ending|ปลดปล่อย|ผู้ฟังคนสุดท้าย|หน้ากากที่หลุดออก|คนที่ไม่ได้กลับบ้าน|ที่นั่งข้างคนขับ|ผู้สมรู้ร่วมคิด|เพื่อนที่หวังดีที่สุด|เทปม้วนเดิม|ตีสองรอบที่สอง|ผู้ชมคนที่สอง/i.test(
    combined
  );
}

function pickTimeoutEnding(blueprint: StoryBlueprint) {
  // Never auto-award True Ending or Secret Ending on timeout
  const candidate = [...blueprint.endings]
    .reverse()
    .find(
      (e) =>
        !/true\s*ending|secret\s*ending|ผู้ฟังคนสุดท้าย|ปลดปล่อย|หน้ากากที่หลุดออก|เทปม้วนเดิม|ตีสองรอบที่สอง|ผู้ชมคนที่สอง/i.test(
          `${e.id} ${e.title}`
        )
    );
  return candidate ?? blueprint.endings[blueprint.endings.length - 1];
}

export function buildForcedTimeoutSegment(
  blueprint: StoryBlueprint,
  endClockTime: string,
  finalEndingTitle?: string
): NarrationSegment {
  const cleanTitle = (finalEndingTitle ?? 'บทสรุปของค่ำคืน')
    .replace(/\s*\([^)]*\)\s*/g, '')
    .trim();
  const text = `เข็มนาฬิกาเคลื่อนแตะ ${endClockTime} น. พอดี เวลาคืนนี้หมดลงแล้ว ทุกอย่างใน${blueprint.title}ปิดฉากลงท่ามกลางความเงียบงัน (${cleanTitle})`;
  const spokenText = `[pauses] เข็มนาฬิกาเคลื่อนแตะ ${endClockTime} นาฬิกาพอดี... เวลาคืนนี้หมดลงแล้ว ทุกอย่างใน${blueprint.title}ปิดฉากลงท่ามกลางความเงียบงัน`;
  return {
    speaker: 'narrator',
    mood: 'panic',
    deliveryNote: 'นิ่ง กดดัน จังหวะปิดฉากสุดท้าย',
    text,
    spokenText,
    pauseMs: 650,
    sfx: 'ending_sting_dark',
  };
}

export function buildSafeEndingSummary(
  blueprint: StoryBlueprint,
  finalEnding: { title: string; conditionSummary: string } | undefined,
  parsedSummary?: string
): string {
  const trimmed = parsedSummary?.trim() ?? '';
  const looksLikeAuthorSpec =
    /^(?:ผู้เล่น|เงื่อนไข|หากผู้เล่น|เมื่อผู้เล่น|ถ้าผู้เล่น)/.test(trimmed);
  if (trimmed.length >= 12 && !looksLikeAuthorSpec) {
    return trimmed;
  }
  const cleanTitle = (finalEnding?.title ?? 'บทสรุปของค่ำคืน')
    .replace(/\s*\([^)]*\)\s*/g, '')
    .trim();
  return `ค่ำคืนใน “${blueprint.title}” ปิดฉากลงด้วยบทสรุป “${cleanTitle}” จากการตัดสินใจและเบาะแสที่คุณเลือกไว้`;
}

function buildPrematureEndingInterruption(
  blueprint: StoryBlueprint,
  nextWorld: WorldState
): { segments: NarrationSegment[]; choices: StoryChoice[] } {
  const isCasual = isCasualTheme(blueprint.theme) || blueprint.ambience === 'silent';
  if (isCasual) {
    return {
      segments: [
        {
          speaker: 'narrator',
          mood: 'calm',
          deliveryNote: 'ขี้เล่น รีบทักเบรกผู้เล่น',
          text: `เดี๋ยวก่อน! ยังไม่จบง่ายๆ ขนาดนั้นหรอกน่า เรื่องใน${nextWorld.locationLabel}กำลังสนุกเลย ลองลุยต่ออีกนิดก่อน!`,
          spokenText: `[laughs] เดี๋ยวก่อน! ยังไม่จบง่ายๆ ขนาดนั้นหรอกน่า เรื่องใน${nextWorld.locationLabel}กำลังสนุกเลย ลองลุยต่ออีกนิดก่อน!`,
          pauseMs: 450,
          sfx: 'none',
        },
        {
          speaker: 'mint',
          mood: 'calm',
          deliveryNote: 'พูดกวนๆ ชวนลุยต่อ',
          text: 'ใจเย็นๆ ดิ เรายังไม่ได้ทำภารกิจให้ครบเลยนะ เอาไงต่อดี?',
          spokenText: '[giggles] ใจเย็นๆ ดิ เรายังไม่ได้ทำภารกิจให้ครบเลยนะ เอาไงต่อดี?',
          pauseMs: 400,
          sfx: 'none',
        },
      ],
      choices: [
        { id: 'c1', label: `เดินสำรวจรอบ${nextWorld.locationLabel}ต่อ` },
        { id: 'c2', label: `ชวน ${blueprint.cast.mint.name} วางแผนลุยต่อ` },
        { id: 'c3', label: `ลองคุยหรือต่อรองกับ ${blueprint.cast.knight.name}` },
      ],
    };
  }

  const isPsych =
    blueprint.theme === 'psychological-horror' ||
    blueprint.theme === 'social-thriller';
  const isCar = blueprint.ambience === 'car';
  const isCondo = blueprint.ambience === 'condo';

  const narratorSfx: SfxCue = isCar
    ? 'radio_static'
    : isCondo
      ? 'intercom_buzz'
      : isPsych
        ? 'door_lock'
        : 'door_creak';

  const segments: NarrationSegment[] = isPsych
    ? [
        {
          speaker: 'narrator',
          mood: 'tense',
          deliveryNote: 'นิ่ง กดดัน จังหวะช้าลง',
          text: `ยังไม่ทันจะได้ข้อสรุป เสียงแจ้งเตือนบางอย่างใน${nextWorld.locationLabel}ก็ดังแทรกขึ้นมา ทำให้คุณชะงักและรู้ตัวว่ายังมีหลักฐานสำคัญที่ยังไม่ถูกเปิดเผย`,
          spokenText: `[pauses] ยังไม่ทันจะได้ข้อสรุป... เสียงแจ้งเตือนบางอย่างใน${nextWorld.locationLabel}ก็ดังแทรกขึ้นมา ทำให้คุณชะงักและรู้ตัวว่ายังมีหลักฐานสำคัญที่ยังไม่ถูกเปิดเผย`,
          pauseMs: 500,
          sfx: narratorSfx,
        },
        {
          speaker: 'mint',
          mood: 'tense',
          deliveryNote: 'น้ำเสียงนิ่งเย็น แฝงความกดดัน',
          text: 'อย่าเพิ่งด่วนสรุปสิ... เธอยังไม่ได้ดูให้ชัดเลยไม่ใช่เหรอว่าอะไรเป็นอะไรกันแน่',
          spokenText:
            '[pauses] อย่าเพิ่งด่วนสรุปสิ... เธอยังไม่ได้ดูให้ชัดเลยไม่ใช่เหรอว่าอะไรเป็นอะไรกันแน่',
          pauseMs: 450,
          sfx: 'none',
        },
      ]
    : [
        {
          speaker: 'narrator',
          mood: 'tense',
          deliveryNote: 'กดดันและดึงกลับเข้าสู่ฉากตรงหน้า',
          text: `ก่อนที่ทุกอย่างจะจบลงง่ายๆ สภาพรอบตัวใน${nextWorld.locationLabel}กลับตึงเครียดขึ้นอีกครั้ง เหมือนเรื่องคืนนี้ยังไม่ยอมปล่อยคุณไปจนกว่าจะพิสูจน์ความจริงให้ครบ`,
          spokenText: `[pauses] ก่อนที่ทุกอย่างจะจบลงง่ายๆ... สภาพรอบตัวใน${nextWorld.locationLabel}กลับตึงเครียดขึ้นอีกครั้ง เหมือนเรื่องคืนนี้ยังไม่ยอมปล่อยคุณไปจนกว่าจะพิสูจน์ความจริงให้ครบ`,
          pauseMs: 500,
          sfx: narratorSfx,
        },
        {
          speaker: 'mint',
          mood: 'tense',
          deliveryNote: 'เสียงสั่น รีบพูดขัดจังหวะ',
          text: 'เดี๋ยวก่อน ยังไม่จบง่ายๆ หรอกนะ เรายังไม่รู้ความจริงทั้งหมดเลย',
          spokenText:
            '[nervous] เดี๋ยวก่อน... ยังไม่จบง่ายๆ หรอกนะ เรายังไม่รู้ความจริงทั้งหมดเลย',
          pauseMs: 450,
          sfx: 'none',
        },
      ];

  const choices: StoryChoice[] = [
    { id: 'c1', label: `ตรวจสอบจุดผิดปกติใน${nextWorld.locationLabel}เพิ่มเติม` },
    { id: 'c2', label: `ซักถาม ${blueprint.cast.mint.name} เพื่อจับพิรุธให้ชัด` },
    { id: 'c3', label: `เช็กข้อมูลจาก ${blueprint.cast.knight.name} หรือ ${blueprint.cast.tape.name}` },
  ];

  return { segments, choices };
}

function buildGenericDemoTurn(
  blueprint: StoryBlueprint,
  state: GameState,
  playerInput: string
): DirectorTurnResponse {
  const currentWorld = state.worldState || blueprint.initialWorldState;
  const nextMinutesLeft = Math.max(0, currentWorld.minutesLeft - 3);
  const pinnedGoal = currentWorld.activeThreads[0];
  const restThreads = currentWorld.activeThreads.slice(1).slice(-6);
  const nextWorld: WorldState = {
    ...currentWorld,
    minutesLeft: nextMinutesLeft,
    activeThreads: pinnedGoal
      ? [pinnedGoal, ...restThreads, playerInput.slice(0, 60)]
      : [...currentWorld.activeThreads.slice(-6), playerInput.slice(0, 60)],
  };

  const clockTime = formatClockForBlueprint(blueprint, nextMinutesLeft);
  const currentBeat = computeBeatFromMinutesLeft(blueprint, nextMinutesLeft);
  const ended = nextMinutesLeft <= 0;
  const chosenEnding = ended ? pickTimeoutEnding(blueprint) : undefined;
  const isCar = blueprint.ambience === 'car';
  const isCondo = blueprint.ambience === 'condo';
  const isPsych =
    blueprint.theme === 'psychological-horror' ||
    blueprint.theme === 'social-thriller';

  // Award next undiscovered key clue from blueprint.keyClues
  const nextClue = (blueprint.keyClues ?? []).find(
    (clue) => !state.cluesFound.includes(clue)
  );
  const newClues = !ended && nextClue ? [nextClue] : [];

  if (blueprint.innerVoiceMode) {
    const isHazard =
      /ชน|ปะทะ|กับดัก|โจมตี|วิ่งฝ่า|พัง|กระโดด|ระเบิด|ไฟดูด/.test(playerInput);
    const maxHp = currentWorld.maxHp ?? DEFAULT_MAX_HP;
    const rawDeltas: Record<string, number> = {};
    if (isHazard && currentWorld.playerHp) {
      for (const playerKey of Object.keys(currentWorld.playerHp)) {
        rawDeltas[playerKey] = -15;
      }
    }
    const { nextHpMap, appliedDeltas } =
      Object.keys(rawDeltas).length > 0
        ? applyPlayerHpDeltas(currentWorld.playerHp, rawDeltas, maxHp)
        : { nextHpMap: currentWorld.playerHp, appliedDeltas: {} };

    const innerVoiceWorld: WorldState = {
      ...nextWorld,
      ...(nextHpMap ? { playerHp: nextHpMap } : {}),
    };

    const activeZoneLabel =
      currentWorld.sceneMap?.nodes.find(
        (n) => n.id === currentWorld.sceneMap?.currentNodeId
      )?.label || currentWorld.locationLabel;

    const innerText = ended
      ? `เสียงในหัวเงียบลงตรงหน้า... เวลาใน${activeZoneLabel}หมดลงแล้ว ทุกอย่างจบลงที่นี่`
      : isHazard
        ? `อย่าเพิ่งรีบร้อน! สัมผัสเมื่อกี้ทำให้คุณบาดเจ็บเล็กน้อยใน${activeZoneLabel} — ตั้งสติแล้วดูทางเลือกตรงหน้าให้ดี`
        : `เสียงในหัวกระซิบเบาๆ... คุณยังอยู่ลำพังใน${activeZoneLabel} ลองชั่งใจว่าจะสำรวจต่อ เก็บของ หรือถอยตั้งหลักก่อน`;

    const currentNodeId = currentWorld.sceneMap?.currentNodeId ?? '';
    const extraSegments: NarrationSegment[] = [];
    if (!ended) {
      if (
        currentNodeId === 'er_room' ||
        currentNodeId === 'or_room_2' ||
        currentNodeId === 'recovery_room'
      ) {
        extraSegments.push({
          speaker: 'mint',
          mood: isHazard ? 'panic' : 'tense',
          deliveryNote: 'บัวหรือผู้รอดชีวิตเรียกเสียงสั่นจากใกล้ตัว',
          text:
            currentNodeId === 'recovery_room'
              ? 'อย่าเพิ่งทิ้งฉันไว้นะ... ฉันได้ยินเสียงศพเดินอยู่ตรงบันไดหนีไฟ พาฉันออกไปที!'
              : 'ได้ยินเราไหม... ขาเราเจ็บมาก ระวังเสียงข้างล่างด้วยนะ อย่าเพิ่งทิ้งกันไป!',
          spokenText:
            currentNodeId === 'recovery_room'
              ? '[nervous] อย่าเพิ่งทิ้งฉันไว้นะ... ฉันได้ยินเสียงศพเดินอยู่ตรงบันไดหนีไฟ พาฉันออกไปที!'
              : '[nervous] ได้ยินเราไหม... ขาเราเจ็บมาก ระวังเสียงข้างล่างด้วยนะ อย่าเพิ่งทิ้งกันไป!',
          pauseMs: 360,
          sfx: 'door_creak',
        });
      }
      if (
        currentNodeId === 'stairwell' ||
        currentNodeId === 'floor1_hall' ||
        state.turnCount % 2 === 1
      ) {
        extraSegments.push({
          speaker: 'tape',
          mood: 'tense',
          deliveryNote: 'รปภ.ชัยเตือนผ่านอินเตอร์คอม กระชับชัดเจน',
          text: 'นี่รปภ.ชัยนะครับ อย่าเปิดไฟสว่างเกินไป คีย์การ์ดอยู่ในห้องหมอโกศล ส่วนบันไดหนีไฟล็อกได้แค่ครั้งเดียว!',
          spokenText:
            'นี่รอปอพอชัยนะครับ อย่าเปิดไฟสว่างเกินไป คีย์การ์ดอยู่ในห้องหมอโกศล ส่วนบันไดหนีไฟล็อกได้แค่ครั้งเดียว!',
          pauseMs: 360,
          sfx: 'intercom_buzz',
        });
      } else if (currentNodeId === 'dr_koson_room') {
        extraSegments.push({
          speaker: 'knight',
          mood: 'eerie',
          deliveryNote: 'บันทึกเสียงหมอโกศลเคร่งขรึมผ่านลำโพงโต๊ะ',
          text: 'ถ้าคุณเปิดไฟล์นี้ได้ คีย์การ์ดทางออกอยู่ในลิ้นชัก... รีบออกไปก่อนระบบกักกันปิดตาย',
          spokenText:
            'ถ้าคุณเปิดไฟล์นี้ได้ คีย์การ์ดทางออกอยู่ในลิ้นชัก... รีบออกไปก่อนระบบกักกันปิดตาย',
          pauseMs: 360,
          sfx: 'tape_click',
        });
      }
    }

    return {
      clockTime,
      currentBeat,
      tensionDelta: isHazard ? 16 : 10,
      newClues,
      ...(Object.keys(appliedDeltas).length > 0
        ? { hpDeltaByPlayer: appliedDeltas }
        : {}),
      segments: [
        {
          speaker: 'narrator',
          mood: ended ? 'eerie' : isHazard ? 'panic' : 'whisper',
          deliveryNote: 'เสียงในหัวกระซิบใกล้หู กระชับ',
          text: innerText,
          spokenText: ended
            ? `[pauses] ${innerText}`
            : `[whispers] ${innerText}`,
          pauseMs: 420,
          sfx: ended ? 'ending_sting_dark' : isHazard ? 'heartbeat_spike' : 'whisper_sting',
        },
        ...extraSegments,
      ],
      choices: ended
        ? []
        : [
            { id: 'c1', label: `สำรวจ${activeZoneLabel}เงียบๆ` },
            { id: 'c2', label: 'เก็บหลักฐานและตรวจสิ่งผิดปกติใกล้ตัว' },
            { id: 'c3', label: 'เตรียมถอยหรือหาทางไปยังจุดปลอดภัยถัดไป' },
          ],
      worldState: innerVoiceWorld,
      ended,
      endingId: chosenEnding?.id,
      endingTitle: chosenEnding?.title,
      endingSummary: chosenEnding?.conditionSummary,
      mode: 'demo',
    };
  }

  const beatNarration: Record<
    number,
    { text: string; spoken: string; sfx: SfxCue }
  > = isPsych
    ? {
        1: {
          text: `ความเงียบใน${currentWorld.locationLabel}อึดอัดขึ้นทันที ทุกสายตาและจังหวะการขยับตัวของคนตรงหน้าดูผิดปกติกว่าที่ควรจะเป็น`,
          spoken: `[pauses] ความเงียบใน${currentWorld.locationLabel}อึดอัดขึ้นทันที... ทุกสายตาและจังหวะการขยับตัวของคนตรงหน้าดูผิดปกติกว่าที่ควรจะเป็น`,
          sfx: isCondo ? 'intercom_buzz' : 'door_lock',
        },
        2: {
          text: `คุณสังเกตรายละเอียดเล็กๆ ที่ขัดกับคำพูดเมื่อครู่ได้อย่างชัดเจน ยิ่งมองใกล้ยิ่งรู้สึกว่ามีคนกำลังปิดบังความจริงอยู่ตรงหน้า`,
          spoken: `[nervous] คุณสังเกตรายละเอียดเล็กๆ ที่ขัดกับคำพูดเมื่อครู่ได้อย่างชัดเจน... ยิ่งมองใกล้ยิ่งรู้สึกว่ามีคนกำลังปิดบังความจริงอยู่ตรงหน้า`,
          sfx: isCondo ? 'teacup_clink' : 'knock',
        },
        3: {
          text: `หลักฐานที่เพิ่งเจอต่อติดกับคำเตือนก่อนหน้าอย่างน่าตกใจ บรรยากาศในห้องเปลี่ยนจากความสงสัยเป็นแรงกดดันในระยะประชิด`,
          spoken: `[pauses] หลักฐานที่เพิ่งเจอต่อติดกับคำเตือนก่อนหน้าอย่างน่าตกใจ... บรรยากาศในห้องเปลี่ยนจากความสงสัยเป็นแรงกดดันในระยะประชิด`,
          sfx: isCondo ? 'smart_lock_beep' : 'heartbeat_spike',
        },
        4: {
          text: `เหลือเวลาอีกไม่กี่นาที ทุกคำพูดใน${currentWorld.locationLabel}กำลังบีบให้คุณต้องตัดสินใจว่าจะเชื่อใครและเอาตัวรอดอย่างไร`,
          spoken: `[nervous] เหลือเวลาอีกไม่กี่นาที... ทุกคำพูดใน${currentWorld.locationLabel}กำลังบีบให้คุณต้องตัดสินใจว่าจะเชื่อใครและเอาตัวรอดอย่างไร`,
          sfx: 'heartbeat_spike',
        },
      }
    : isCar
      ? {
          1: {
            text: `เสียงฝนกระทบกระจกหน้ารถดังสม่ำเสมอ หน้าจอจีพีเอสกะพริบเตือนให้วนกลับเข้าเส้นทางเดิมอีกครั้ง`,
            spoken: `[pauses] เสียงฝนกระทบกระจกหน้ารถดังสม่ำเสมอ... หน้าจอจีพีเอสกะพริบเตือนให้วนกลับเข้าเส้นทางเดิมอีกครั้ง`,
            sfx: 'gps_chime',
          },
          2: {
            text: `ไฟหน้าปัดรถกะพริบวูบหนึ่งที คลื่นวิทยุแทรกซ่าขึ้นมาเองพร้อมเศษคำพูดที่ฟังคุ้นหูอย่างประหลาด`,
            spoken: `[nervous] ไฟหน้าปัดรถกะพริบวูบหนึ่งที... คลื่นวิทยุแทรกซ่าขึ้นมาเองพร้อมเศษคำพูดที่ฟังคุ้นหูอย่างประหลาด`,
            sfx: 'radio_static',
          },
          3: {
            text: `สัญญาณมือถือสั่นเตือนท่ามกลางทางด่วนที่ว่างเปล่า คำพูดจากปลายสายเริ่มปะติดปะต่อเรื่องราวเมื่อสามปีก่อน`,
            spoken: `[pauses] สัญญาณมือถือสั่นเตือนท่ามกลางทางด่วนที่ว่างเปล่า... คำพูดจากปลายสายเริ่มปะติดปะต่อเรื่องราวเมื่อสามปีก่อน`,
            sfx: 'phone_buzz',
          },
          4: {
            text: `แสงไฟจากด่านเก็บเงินข้างหน้าใกล้เข้ามาทุกที เวลาที่เหลือกำลังบีบให้คุณต้องตัดสินใจก่อนถึงเส้นตาย`,
            spoken: `[nervous] แสงไฟจากด่านเก็บเงินข้างหน้าใกล้เข้ามาทุกที... เวลาที่เหลือกำลังบีบให้คุณต้องตัดสินใจก่อนถึงเส้นตาย`,
            sfx: 'heartbeat_spike',
          },
        }
      : {
          1: {
            text: `ความเงียบใน${currentWorld.locationLabel}หนักอึ้งขึ้นทันที เสียงรอบตัวเหมือนถูกดูดหายไปชั่วครู่`,
            spoken: `[pauses] ความเงียบใน${currentWorld.locationLabel}หนักอึ้งขึ้นทันที... เสียงรอบตัวเหมือนถูกดูดหายไปชั่วครู่`,
            sfx: 'door_creak',
          },
          2: {
            text: `ความเย็นผิดปกติคืบเข้ามาใกล้กว่าเดิม พร้อมร่องรอยบางอย่างที่ชี้ว่าเหตุการณ์คืนนี้ไม่ได้เพิ่งเกิดขึ้นเป็นครั้งแรก`,
            spoken: `[nervous] ความเย็นผิดปกติคืบเข้ามาใกล้กว่าเดิม... พร้อมร่องรอยบางอย่างที่ชี้ว่าเหตุการณ์คืนนี้ไม่ได้เพิ่งเกิดขึ้นเป็นครั้งแรก`,
            sfx: 'tape_click',
          },
          3: {
            text: `เสียงแทรกดังชัดขึ้นในห้อง คำพูดครึ่งๆ กลางๆ เมื่อครู่เริ่มต่อติดเป็นความจริงที่น่าขนลุก`,
            spoken: `[pauses] เสียงแทรกดังชัดขึ้นในห้อง... คำพูดครึ่งๆ กลางๆ เมื่อครู่เริ่มต่อติดเป็นความจริงที่น่าขนลุก`,
            sfx: 'heartbeat_spike',
          },
          4: {
            text: `เวลาเหลือน้อยลงทุกที ทุกอย่างใน${currentWorld.locationLabel}กำลังบีบให้คุณต้องตัดสินใจเดี๋ยวนี้`,
            spoken: `[nervous] เวลาเหลือน้อยลงทุกที... ทุกอย่างใน${currentWorld.locationLabel}กำลังบีบให้คุณต้องตัดสินใจเดี๋ยวนี้`,
            sfx: 'heartbeat_spike',
          },
        };

  const nar = beatNarration[currentBeat] ?? beatNarration[4];

  // Clean in-character dialogue (never 3rd-person stage directions, never raw conditionSummary)
  const dialogueSegment: NarrationSegment = ended
    ? {
        speaker: 'narrator',
        mood: 'eerie',
        deliveryNote: 'สรุปฉากจบช้าๆ หนักแน่น',
        text: isPsych
          ? `เข็มนาฬิกาเดินมาถึง ${clockTime} น. ทุกการตัดสินใจใน${currentWorld.locationLabel}สิ้นสุดลงตรงหน้า พร้อมความจริงที่ไม่มีวันย้อนกลับไปแก้ไขได้อีก`
          : `เข็มนาฬิกาเดินมาถึง ${clockTime} น. ค่ำคืนใน${currentWorld.locationLabel}ปิดฉากลงท่ามกลางความเงียบงันที่ยังหลงเหลือคำถามไว้ข้างหลัง`,
        spokenText: isPsych
          ? `[pauses] เข็มนาฬิกาเดินมาถึงเวลาสุดท้าย... ทุกการตัดสินใจใน${currentWorld.locationLabel}สิ้นสุดลงตรงหน้า พร้อมความจริงที่ไม่มีวันย้อนกลับไปแก้ไขได้อีก`
          : `[pauses] เข็มนาฬิกาเดินมาถึงเวลาสุดท้าย... ค่ำคืนใน${currentWorld.locationLabel}ปิดฉากลงท่ามกลางความเงียบงันที่ยังหลงเหลือคำถามไว้ข้างหลัง`,
        pauseMs: 700,
        sfx: 'ending_sting_dark',
      }
    : isPsych
      ? {
          speaker: currentBeat >= 3 ? 'knight' : 'mint',
          mood: 'tense',
          deliveryNote:
            currentBeat >= 3
              ? 'จริงจัง กดต่ำ ระมัดระวัง'
              : 'นุ่มนวลแต่นิ่งเย็น กดดัน',
          text:
            currentBeat >= 3
              ? 'คุณยังปลอดภัยอยู่ใช่ไหมครับ ถ้าเจอพิรุธแล้วอย่าเพิ่งเปิดทางให้ใครเข้าใกล้ตัวนะครับ'
              : 'ใจเย็นๆ ก่อนนะ... เธอคิดมากไปเองหรือเปล่า ลองพักสักครู่ก่อนดีไหม',
          spokenText:
            currentBeat >= 3
              ? '[nervous] คุณยังปลอดภัยอยู่ใช่ไหมครับ... ถ้าเจอพิรุธแล้วอย่าเพิ่งเปิดทางให้ใครเข้าใกล้ตัวนะครับ'
              : '[pauses] ใจเย็นๆ ก่อนนะ... เธอคิดมากไปเองหรือเปล่า ลองพักสักครู่ก่อนดีไหม',
          pauseMs: 450,
          sfx: 'none',
        }
      : {
          speaker: currentBeat >= 3 ? 'knight' : 'mint',
          mood: 'tense',
          deliveryNote: 'เสียงสั่น รีบพูด',
          text:
            currentBeat >= 3
              ? 'ฟังผมก่อนนะครับ... คืนนั้นมันมีเรื่องที่ผมยังไม่เคยเล่าให้ใครฟังมาก่อน'
              : 'เดี๋ยวก่อน... ได้ยินเสียงเมื่อกี้ใช่ไหม อย่าเพิ่งทำอะไรผลีผลามนะ',
          spokenText:
            currentBeat >= 3
              ? '[nervous] ฟังผมก่อนนะครับ... คืนนั้นมันมีเรื่องที่ผมยังไม่เคยเล่าให้ใครฟังมาก่อน'
              : '[nervous] เดี๋ยวก่อน... ได้ยินเสียงเมื่อกี้ใช่ไหม อย่าเพิ่งทำอะไรผลีผลามนะ',
          pauseMs: 450,
          sfx: 'none',
        };

  return {
    clockTime,
    currentBeat,
    tensionDelta: 12,
    newClues,
    segments: [
      {
        speaker: 'narrator',
        mood: currentBeat >= 3 ? 'panic' : 'tense',
        deliveryNote: 'เล่าช้า กดดันเหมือนละครวิทยุ',
        text: nar.text,
        spokenText: nar.spoken,
        pauseMs: 500,
        sfx: ended ? 'none' : nar.sfx,
      },
      dialogueSegment,
    ],
    choices: ended
      ? []
      : [
          { id: 'c1', label: `ตรวจสอบ${currentWorld.locationLabel}ให้ละเอียด` },
          { id: 'c2', label: `ซักถาม ${blueprint.cast.mint.name} ตรงๆ` },
          { id: 'c3', label: `ฟังข้อมูลจาก ${blueprint.cast.knight.name} และ ${blueprint.cast.tape.name}` },
        ],
    worldState: nextWorld,
    ended,
    endingId: chosenEnding?.id,
    endingTitle: chosenEnding?.title,
    endingSummary: chosenEnding?.conditionSummary,
    mode: 'demo',
  };
}

function formatSceneMapPromptBlock(
  sceneMap: SceneMapState,
  locationImages?: StoryBlueprint['locationImages']
): string {
  const currentNode = sceneMap.nodes.find((n) => n.id === sceneMap.currentNodeId);
  const nodesSummary = sceneMap.nodes
    .map((n, idx) => `${idx + 1}. ${n.id} (${n.label} | ${n.kind} | ${n.status})`)
    .join(', ');
  const edgesSummary = sceneMap.edges
    .map((e) => `${e.from}<->${e.to}${e.blocked ? '[BLOCKED]' : ''}`)
    .join(', ');
  const relevantItems = sceneMap.items.filter(
    (item) => item.status === 'spotted' || item.status === 'carried'
  );
  const itemsSummary = relevantItems.length
    ? relevantItems
        .map(
          (i) =>
            `${i.id}:${i.name}@${i.nodeId}[${i.status}]${i.hint ? `(${i.hint})` : ''}`
        )
        .join(', ')
    : 'ยังไม่มี';
  const threatLine = sceneMap.threatNodeId
    ? `\n- ตำแหน่งภัยคุกคาม (threatNodeId): ${sceneMap.threatNodeId}`
    : '';
  const scoutLine =
    sceneMap.scoutNodeId || sceneMap.scoutNote
      ? `\n- จุดสอดส่องล่าสุด (scout): ${sceneMap.scoutNodeId ?? '-'}${sceneMap.scoutNote ? ` — ${sceneMap.scoutNote}` : ''}`
      : '';
  const imageKeys = locationImages ? Object.keys(locationImages) : [];
  const imageKeysLine =
    imageKeys.length > 0
      ? `\n- คีย์ภาพฉากที่มีให้ใช้ (imageKey): ${imageKeys.join(', ')} (หากค้นพบโซนหลักให้แนบ imageKey ที่ตรงกันใน discoverNodes)`
      : '';

  return `\nแผนที่ฉากเรียลไทม์ (SceneMap):
- ตำแหน่งปัจจุบัน: ${sceneMap.currentNodeId}${currentNode ? ` (${currentNode.label})` : ''}
- โหนดที่รู้จัก: ${nodesSummary || 'ไม่มี'}
- เส้นทางเชื่อม: ${edgesSummary || 'ไม่มี'}
- ไอเทมบนแผนที่ (spotted/carried): ${itemsSummary}${threatLine}${scoutLine}${imageKeysLine}
- คำสั่งอัปเดตแผนที่ (\`mapDelta\`): ให้ส่ง \`mapDelta\` ทุกครั้งที่ผู้เล่นย้ายจุด (\`moveToNodeId\`), ค้นพบหรือเปิดพื้นที่ใหม่ (\`discoverNodes\`), พบ/เก็บ/ใช้ไอเทม (\`upsertItems\`), คู่หูบินสอดส่องล่วงหน้า (\`scoutNodeId\` + \`scoutNote\`), หรือภัยคุกคามย้ายตำแหน่ง (\`threatNodeId\`)`;
}

function buildRubberPlantationDemoTurn(
  blueprint: StoryBlueprint,
  state: GameState,
  playerInput: string
): DirectorTurnResponse {
  const currentWorld = state.worldState || blueprint.initialWorldState;
  const companionName = blueprint.companionMode?.name || 'ไพม่อน';
  // 2 minutes per turn so the six-zone route fits inside the 15-minute limit
  const nextMinutesLeft = Math.max(0, currentWorld.minutesLeft - 2);
  const clockTime = formatClockForBlueprint(blueprint, nextMinutesLeft);
  const currentBeat = computeBeatFromMinutesLeft(blueprint, nextMinutesLeft);
  const currentNodeId = currentWorld.sceneMap?.currentNodeId ?? currentWorld.location;

  let mapDelta: SceneMapDelta;
  let segments: NarrationSegment[];
  let choices: StoryChoice[];
  let ended = nextMinutesLeft <= 0;
  let endingId: string | undefined;
  let endingTitle: string | undefined;
  let endingSummary: string | undefined;
  let endingOutcome: EndingOutcome | undefined;

  const grabbedFlashlight =
    /(คว้า|เก็บ|หยิบ)[^]*ไฟฉาย|ไฟฉาย[^]*(คว้า|เก็บ|หยิบ)/.test(playerInput) &&
    !/(ไม่|อย่า)(ต้อง)?(คว้า|เก็บ|หยิบ)/.test(playerInput);
  const hasFlashlight =
    grabbedFlashlight || currentWorld.inventory.some((item) => item.includes('ไฟฉาย'));
  const flashlightPickup: SceneMapDelta['upsertItems'] = grabbedFlashlight
    ? [{ id: 'item_flashlight', name: 'ไฟฉายกันน้ำ', status: 'carried' }]
    : undefined;
  const hasLightNow = hasFlashlight || currentWorld.inventory.some((item) => item.includes('ตะเกียง'));
  const wantsShed = /โรงเก็บ|ตะเกียง/.test(playerInput);
  const wantsBack = /หลังบ้าน|อ้อม|ทางหลัง|บันไดลิง/.test(playerInput);
  const wantsBoatEscape =
    /(กลับ|หนี)[^]*เรือ|พายเรือ(หนี|ออก)/.test(playerInput) &&
    !/(ไม่|อย่า)(เพิ่ง)?(กลับ|หนี)/.test(playerInput);
  const canalReturnNode = {
    id: 'canal_return',
    label: 'คลองขากลับ',
    kind: 'outdoor' as const,
    status: 'discovered' as const,
    connectFromNodeId: 'canal_boat',
    imageKey: 'canal_return',
  };

  if (wantsBoatEscape && ['house_front', 'floor1_shrine', 'floor2_hall'].includes(currentNodeId)) {
    const escape = blueprint.endings.find((e) => e.id === 'escape_rubber_grove');
    ended = true;
    endingId = escape?.id ?? 'ending_rubber_demo';
    endingTitle = escape?.title ?? 'หนีรอดจากป่ายาง';
    endingOutcome = 'good';
    endingSummary = `คุณวิ่งกลับมาถึงคลอง พลิกเรือขึ้นมาได้ แล้วพายหนีออกจากสวนยางพร้อม${companionName}`;
    mapDelta = {
      discoverNodes: [canalReturnNode],
      moveToNodeId: 'canal_return',
      threatNodeId: null,
      scoutNodeId: null,
      scoutNote: null,
    };
    segments = [
      {
        speaker: 'narrator',
        mood: 'calm',
        deliveryNote: 'โล่งอก หอบเหนื่อยแต่ดีใจแบบไพม่อน',
        text: `ฮึบ! เรือพลิกกลับมาแล้ว! พายเลย พายๆๆ... ${companionName}เห็นบ้านหลังนั้นเล็กลงเรื่อยๆ แล้ว เรารอดแล้วนะ!`,
        spokenText: `[sighs] ฮึบ! เรือพลิกกลับมาแล้ว! พายเลย พายๆๆ... ${companionName}เห็นบ้านหลังนั้นเล็กลงเรื่อยๆ แล้ว เรารอดแล้วนะ!`,
        pauseMs: 600,
        sfx: 'ending_sting_relief',
      },
    ];
    choices = [];
  } else if (currentNodeId === 'canal_boat') {
    mapDelta = {
      discoverNodes: [
        {
          id: 'riverbank',
          label: 'ท่าน้ำร้างริมคลอง',
          kind: 'outdoor',
          status: 'discovered',
          connectFromNodeId: 'canal_boat',
          imageKey: hasFlashlight ? 'riverbank' : 'riverbank_flashlight',
        },
        {
          id: 'house_front',
          label: 'ลานหน้าบ้านไม้ร้าง',
          kind: 'landmark',
          status: 'hinted',
          connectFromNodeId: 'riverbank',
          imageKey: 'house_front',
        },
      ],
      moveToNodeId: 'riverbank',
      upsertItems: hasFlashlight
        ? flashlightPickup
        : [{ id: 'item_flashlight', name: 'ไฟฉายกันน้ำ', nodeId: 'riverbank', status: 'spotted' }],
      scoutNodeId: 'house_front',
      scoutNote: `${companionName}บินโฉบไปส่องแล้ว! เห็นบ้านไม้สองชั้นเก่าๆ มีไฟสลัวๆ แปลกๆ อยู่หลังแนวยาง`,
    };
    segments = [
      {
        speaker: 'narrator',
        mood: 'tense',
        deliveryNote: 'ตื่นเต้น สดใสแต่แอบขนลุกแบบไพม่อน',
        text: `ว้าย! ขึ้นฝั่งได้สักที! ${companionName}บินขึ้นไปดูข้างหน้าให้แวบหนึ่ง เห็นบ้านไม้สองชั้นเก่าๆ ตั้งทะมึนอยู่หลังแนวยางแน่ะ!`,
        spokenText: `[nervous] ว้าย! ขึ้นฝั่งได้สักที!... ${companionName}บินขึ้นไปดูข้างหน้าให้แวบหนึ่ง เห็นบ้านไม้สองชั้นเก่าๆ ตั้งทะมึนอยู่หลังแนวยางแน่ะ!`,
        pauseMs: 450,
        sfx: 'water_splash',
      },
      {
        speaker: 'narrator',
        mood: 'eerie',
        deliveryNote: 'กระซิบเร็ว เตือนผู้เล่นอย่างเป็นห่วง',
        text: `ลมสวนยางพัดแรงแปลกๆ ด้วย... เราเดินไปดูหน้าบ้านกันเลยไหม หรือจะส่องไฟฉายเช็กรอบท่าน้ำก่อนดี?`,
        spokenText: `[whispers] ลมสวนยางพัดแรงแปลกๆ ด้วย... เราเดินไปดูหน้าบ้านกันเลยไหม หรือจะส่องไฟฉายเช็กรอบท่าน้ำก่อนดี?`,
        pauseMs: 400,
        sfx: 'jungle_wind',
      },
    ];
    choices = [
      { id: 'c1', label: 'เดินตามไพม่อนไปที่ลานหน้าบ้านไม้ร้าง' },
      {
        id: 'c2',
        label: hasFlashlight
          ? 'ส่องไฟฉายกวาดดูรอบๆ แล้วเดินเข้าสวนยาง'
          : 'เก็บไฟฉายที่ลอยมาเกยตลิ่งก่อนแล้วเดินต่อ',
      },
      {
        id: 'c3',
        label: hasFlashlight ? 'อ้อมไปดูหลังบ้าน' : 'แวะโรงเก็บน้ำยางข้างทางก่อน',
      },
    ];
  } else if (currentNodeId === 'riverbank' && wantsShed) {
    mapDelta = {
      discoverNodes: [
        {
          id: 'latex_shed',
          label: 'โรงเก็บน้ำยาง',
          kind: 'room',
          status: 'discovered',
          connectFromNodeId: 'riverbank',
          imageKey: 'latex_shed',
        },
      ],
      moveToNodeId: 'latex_shed',
      upsertItems: [
        { id: 'item_lantern', name: 'ตะเกียงเจ้าพายุ', nodeId: 'latex_shed', status: 'carried' },
      ],
    };
    segments = [
      {
        speaker: 'narrator',
        mood: 'tense',
        deliveryNote: 'ดีใจแต่ยังขนลุกแบบไพม่อน',
        text: `โรงเก็บน้ำยางกลิ่นแรงชะมัด! แต่ดูนี่ ตะเกียงเจ้าพายุแขวนอยู่ที่เสา มีไม้ขีดด้วย จุดติดแล้ว สว่างกว่าไฟฉายอีก ไพม่อนขอค่าจ้างเป็นขนมนะ!`,
        spokenText: `[gasps] โรงเก็บน้ำยางกลิ่นแรงชะมัด! แต่ดูนี่... ตะเกียงเจ้าพายุแขวนอยู่ที่เสา มีไม้ขีดด้วย จุดติดแล้ว! ไพม่อนขอค่าจ้างเป็นขนมนะ!`,
        pauseMs: 450,
        sfx: 'wood_creak',
      },
    ];
    choices = [
      { id: 'c1', label: 'เดินไปที่ลานหน้าบ้านไม้ร้าง' },
      { id: 'c2', label: 'อ้อมไปดูหลังบ้าน' },
      { id: 'c3', label: 'ส่องตะเกียงดูรอบโรงเก็บยางอีกนิด' },
    ];
  } else if ((currentNodeId === 'riverbank' || currentNodeId === 'latex_shed') && wantsBack) {
    mapDelta = {
      discoverNodes: [
        {
          id: 'house_back',
          label: 'หลังบ้านร้าง',
          kind: 'landmark',
          status: 'discovered',
          connectFromNodeId: currentNodeId,
          imageKey: 'house_back',
        },
        {
          id: 'floor1_shrine',
          label: 'หิ้งพระชั้นหนึ่ง',
          kind: 'room',
          status: 'hinted',
          connectFromNodeId: 'house_back',
          imageKey: 'floor1_shrine',
        },
      ],
      moveToNodeId: 'house_back',
      upsertItems: [
        { id: 'item_holy_water', name: 'ขันน้ำมนต์', nodeId: 'house_back', status: 'carried' },
        ...(flashlightPickup ?? []),
      ],
      scoutNodeId: 'floor1_shrine',
      scoutNote: `บันไดลิงหลังบ้านขึ้นไปโผล่ห้องพระชั้นหนึ่งพอดี ${companionName}เห็นแผ่นยันต์อยู่บนหิ้ง!`,
    };
    segments = [
      {
        speaker: 'narrator',
        mood: 'revelation',
        deliveryNote: 'กระซิบตื่นเต้นแบบไพม่อน',
        text: `ชู่ว... หลังบ้านเงียบกว่าข้างหน้าเยอะ! ข้างบันไดลิงมีขันน้ำมนต์วางอยู่บนแท่น ไพม่อนเก็บให้แล้ว แต่ประตูข้างบนมีแสงแดงลอดออกมาแปลกๆ นะ`,
        spokenText: `[whispers] ชู่ว... หลังบ้านเงียบกว่าข้างหน้าเยอะ! ข้างบันไดลิงมีขันน้ำมนต์วางอยู่บนแท่น... ไพม่อนเก็บให้แล้ว แต่ประตูข้างบนมีแสงแดงลอดออกมาแปลกๆ นะ`,
        pauseMs: 500,
        sfx: 'wood_creak',
      },
    ];
    choices = [
      { id: 'c1', label: 'ปีนบันไดลิงขึ้นไปที่ห้องพระชั้นหนึ่ง' },
      { id: 'c2', label: 'ให้ไพม่อนบินขึ้นไปดูแสงแดงก่อน' },
      { id: 'c3', label: 'ถอยกลับไปพลิกเรือแล้วพายหนีเลย' },
    ];
  } else if (currentNodeId === 'riverbank' || currentNodeId === 'latex_shed') {
    mapDelta = {
      discoverNodes: [
        {
          id: 'house_front',
          label: 'ลานหน้าบ้านไม้ร้าง',
          kind: 'landmark',
          status: 'discovered',
          connectFromNodeId: currentNodeId,
          imageKey: 'house_front',
        },
        {
          id: 'floor1_shrine',
          label: 'หิ้งพระชั้นหนึ่ง',
          kind: 'room',
          status: 'hinted',
          connectFromNodeId: 'house_front',
          imageKey: 'floor1_shrine',
        },
      ],
      moveToNodeId: 'house_front',
      upsertItems: flashlightPickup,
      scoutNodeId: 'floor1_shrine',
      scoutNote: `ข้างในชั้นหนึ่งมีหิ้งพระเก่าๆ ${companionName}เห็นแผ่นยันต์สีเหลืองวางอยู่ด้วย!`,
    };
    segments = [
      {
        speaker: 'narrator',
        mood: 'tense',
        deliveryNote: 'พูดไว ตื่นตัว ชี้เป้าให้ผู้เล่น',
        text: `อื๋อ! แค่เหยียบลานหน้าบ้านไม้ก็ลั่นเอี๊ยดอ๊าดแล้วอ่ะ ${companionName}แอบชะโงกดูตรงประตู เห็นหิ้งพระชั้นหนึ่งมีแผ่นยันต์วางอยู่ด้วยนะ!`,
        spokenText: `[gasps] อื๋อ! แค่เหยียบลานหน้าบ้านไม้ก็ลั่นเอี๊ยดอ๊าดแล้วอ่ะ... ${companionName}แอบชะโงกดูตรงประตู เห็นหิ้งพระชั้นหนึ่งมีแผ่นยันต์วางอยู่ด้วยนะ!`,
        pauseMs: 450,
        sfx: 'wood_creak',
      },
    ];
    choices = [
      { id: 'c1', label: 'เข้าไปที่หิ้งพระชั้นหนึ่งเพื่อเก็บแผ่นยันต์' },
      { id: 'c2', label: 'ให้ไพม่อนบินวนดูหน้าต่างชั้นสองก่อน' },
      { id: 'c3', label: 'ถอยกลับไปพลิกเรือแล้วพายหนีเลย' },
    ];
  } else if (currentNodeId === 'house_front' || currentNodeId === 'house_back') {
    mapDelta = {
      discoverNodes: [
        {
          id: 'floor1_shrine',
          label: 'หิ้งพระชั้นหนึ่ง',
          kind: 'room',
          status: 'discovered',
          connectFromNodeId: currentNodeId,
          imageKey: 'floor1_shrine',
        },
        {
          id: 'floor2_widow',
          label: 'ห้องนอนชั้นสอง (ผีแม่ม่าย)',
          kind: 'danger',
          status: 'hinted',
          connectFromNodeId: 'floor1_shrine',
          imageKey: 'floor2_widow',
        },
      ],
      moveToNodeId: 'floor1_shrine',
      upsertItems: [
        {
          id: 'talisman',
          name: 'แผ่นยันต์',
          nodeId: 'floor1_shrine',
          status: hasLightNow ? 'carried' : 'spotted',
          hint: 'แผ่นยันต์กันผีแม่ม่ายจากหิ้งพระชั้นหนึ่ง',
        },
      ],
      threatNodeId: 'floor2_widow',
      scoutNodeId: 'floor2_widow',
      scoutNote: `${companionName}ได้ยินเสียงฮัมเพลงเย็นยะเยือกดังลงมาจากห้องนอนชั้นสอง! ผีแม่ม่ายอยู่ข้างบนแน่ๆ`,
    };
    segments = [
      {
        speaker: 'narrator',
        mood: 'revelation',
        deliveryNote: 'ดีใจผสมตกใจเสียงสั่นแบบไพม่อน',
        text: hasLightNow
          ? `เย้! เก็บแผ่นยันต์จากหิ้งพระชั้นหนึ่งมาได้แล้ว! แต่เดี๋ยวก่อน... ฝูงค้างคาวเพิ่งบินแตกฮือลงมาจากบันไดชั้นสองเลย!`
          : `มืดจนมองไม่เห็นอะไรบนหิ้งเลย! ต้องมีไฟฉายหรือตะเกียงก่อน... แล้วฝูงค้างคาวก็บินแตกฮือลงมาจากบันไดชั้นสองอีก!`,
        spokenText: hasLightNow
          ? `[gasps] เย้! เก็บแผ่นยันต์จากหิ้งพระชั้นหนึ่งมาได้แล้ว! แต่เดี๋ยวก่อน... ฝูงค้างคาวเพิ่งบินแตกฮือลงมาจากบันไดชั้นสองเลย!`
          : `[gasps] มืดจนมองไม่เห็นอะไรบนหิ้งเลย! ต้องมีไฟฉายหรือตะเกียงก่อน... แล้วฝูงค้างคาวก็บินแตกฮือลงมาจากบันไดชั้นสองอีก!`,
        pauseMs: 450,
        sfx: 'bats_flutter',
      },
      {
        speaker: 'narrator',
        mood: 'panic',
        deliveryNote: 'กระซิบตื่นตระหนก ชี้ขึ้นชั้นสอง',
        text: `${companionName}ได้ยินเสียงฮัมเพลงของผู้หญิงดังมาจากห้องนอนชั้นสอง... ผีแม่ม่ายตื่นแล้วแน่ๆ กำแผ่นยันต์ไว้แน่นๆ นะ!`,
        spokenText: `[nervous] ${companionName}ได้ยินเสียงฮัมเพลงของผู้หญิงดังมาจากห้องนอนชั้นสอง... ผีแม่ม่ายตื่นแล้วแน่ๆ กำแผ่นยันต์ไว้แน่นๆ นะ!`,
        pauseMs: 400,
        sfx: 'whisper_sting',
      },
    ];
    choices = [
      { id: 'c1', label: 'กำแผ่นยันต์แล้วเดินขึ้นไปเผชิญหน้าชั้นสอง' },
      { id: 'c2', label: 'ซ่อนตัวหลังหิ้งพระดูท่าทีก่อน' },
      { id: 'c3', label: 'วิ่งฝ่าออกประตูหน้าบ้านกลับไปที่เรือ' },
    ];
  } else if (currentNodeId === 'floor1_shrine') {
    mapDelta = {
      discoverNodes: [
        {
          id: 'floor2_hall',
          label: 'ทางเดินชั้นสอง',
          kind: 'danger',
          status: 'discovered',
          connectFromNodeId: 'floor1_shrine',
          imageKey: 'floor2_hall',
        },
        {
          id: 'floor2_widow',
          label: 'ห้องนอนชั้นสอง (ผีแม่ม่าย)',
          kind: 'danger',
          status: 'hinted',
          connectFromNodeId: 'floor2_hall',
          imageKey: 'floor2_widow',
        },
      ],
      moveToNodeId: 'floor2_hall',
      threatNodeId: 'floor2_hall',
      scoutNodeId: 'floor2_widow',
      scoutNote: `สุดทางเดินเป็นห้องนอน... ${companionName}ไม่กล้าบินเข้าไปคนเดียวแล้ว`,
    };
    segments = [
      {
        speaker: 'narrator',
        mood: 'eerie',
        deliveryNote: 'กระซิบเสียงสั่น ไม่กล้าพูดดัง',
        text: `ชู่ว... อย่าเพิ่งขยับ สุดทางเดินนั่นมีผู้หญิงยืนอยู่... เขายืนนิ่งๆ หันหน้ามาทางเรา ${companionName}ว่าเขารู้แล้วว่าเราขึ้นมา`,
        spokenText: `[whispers] ชู่ว... อย่าเพิ่งขยับ สุดทางเดินนั่นมีผู้หญิงยืนอยู่... เขายืนนิ่งๆ หันหน้ามาทางเรา... ${companionName}ว่าเขารู้แล้วว่าเราขึ้นมา`,
        pauseMs: 700,
        sfx: 'wood_creak',
      },
    ];
    choices = [
      { id: 'c1', label: 'กลั้นใจเดินตามทางเดินเข้าไปในห้องนอน' },
      { id: 'c2', label: 'ย่องเลียบผนังตามเข้าไปดูในห้องนอน' },
      { id: 'c3', label: 'วิ่งลงบันไดกลับไปพลิกเรือแล้วพายหนี' },
    ];
  } else if (currentNodeId === 'floor2_hall') {
    const hasTalisman = currentWorld.inventory.some((item) => item.includes('แผ่นยันต์'));
    mapDelta = {
      discoverNodes: [
        {
          id: 'floor2_widow',
          label: 'ห้องนอนชั้นสอง (ผีแม่ม่าย)',
          kind: 'danger',
          status: 'discovered',
          connectFromNodeId: 'floor2_hall',
          imageKey: 'floor2_widow',
        },
      ],
      moveToNodeId: 'floor2_widow',
      threatNodeId: 'floor2_widow',
      scoutNodeId: null,
      scoutNote: null,
    };
    segments = [
      {
        speaker: 'narrator',
        mood: 'panic',
        deliveryNote: 'ร้องเตือนเสียงหลงแบบไพม่อนตอนเจอผี',
        text: hasTalisman
          ? `กรี๊ด! ผีแม่ม่ายพุ่งออกมาจากเงามืดชั้นสองแล้ว! โชคดีที่เรามีแผ่นยันต์ติดตัว รีบยกแผ่นยันต์ขึ้นต้านไว้เลยนะ ${companionName}จะคอยดูทางหนีให้!`
          : `กรี๊ด! ผีแม่ม่ายโผล่มาตรงหน้าชั้นสองแล้ว! เรายังไม่มีแผ่นยันต์แก้ทาง อย่าปะทะตรงๆ นะ รีบหาทางหลบลงบันไดเร็ว!`,
        spokenText: hasTalisman
          ? `[gasps] กรี๊ด! ผีแม่ม่ายพุ่งออกมาจากเงามืดชั้นสองแล้ว! โชคดีที่เรามีแผ่นยันต์ติดตัว รีบยกแผ่นยันต์ขึ้นต้านไว้เลยนะ ${companionName}จะคอยดูทางหนีให้!`
          : `[gasps] กรี๊ด! ผีแม่ม่ายโผล่มาตรงหน้าชั้นสองแล้ว! เรายังไม่มีแผ่นยันต์แก้ทาง อย่าปะทะตรงๆ นะ รีบหาทางหลบลงบันไดเร็ว!`,
        pauseMs: 500,
        sfx: 'wood_creak',
      },
    ];
    choices = ended
      ? []
      : [
          { id: 'c1', label: 'ชูแผ่นยันต์สะกดผีแม่ม่ายแล้วถอยลงบันได' },
          { id: 'c2', label: 'ส่องไฟฉายใส่แล้ววิ่งฝ่าออกไปที่ระเบียง' },
          { id: 'c3', label: 'พยายามเจรจากับผีแม่ม่าย' },
        ];
  } else {
    const hasTalisman = hasBanishItems(currentWorld.inventory);
    ended = true;
    const chosenEnding = hasTalisman
      ? blueprint.endings[0]
      : pickTimeoutEnding(blueprint);
    endingId = chosenEnding?.id ?? 'ending_rubber_demo';
    endingTitle = chosenEnding?.title ?? 'ฝ่าคืนหลอนสวนยาง';
    endingOutcome = hasTalisman ? 'good' : 'bad';
    endingSummary = hasTalisman
      ? `คุณสาดน้ำมนต์แล้วแปะแผ่นยันต์สะกดผีแม่ม่าย และพายเรือออกจากสวนยางพร้อม${companionName}ได้อย่างปลอดภัย`
      : `ค่ำคืนในบ้านร้างสวนยางปิดฉากลงท่ามกลางเสียงลมและเงาผีแม่ม่ายที่ไล่ตามมาไม่ลดละ`;
    mapDelta = hasTalisman
      ? { discoverNodes: [canalReturnNode], moveToNodeId: 'canal_return', threatNodeId: null }
      : { threatNodeId: 'floor2_widow' };
    segments = [
      {
        speaker: 'narrator',
        mood: hasTalisman ? 'calm' : 'eerie',
        deliveryNote: hasTalisman ? 'โล่งอก หอบเหนื่อยแต่ดีใจแบบไพม่อน' : 'สั่นกลัว ปิดฉากหลอน',
        text: hasTalisman
          ? `ฟู่... รอดแล้ว! แผ่นยันต์ได้ผลจริงๆ ด้วย ${companionName}นึกว่าเราจะไม่รอดซะแล้ว รีบพายเรือออกจากคลองนี้กันเถอะ!`
          : `ไม่ทันแล้ว... เสียงฮัมเพลงดังรอบตัวไปหมดเลย ${companionName}มองไม่เห็นทางออกแล้ว!`,
        spokenText: hasTalisman
          ? `[sighs] ฟู่... รอดแล้ว! แผ่นยันต์ได้ผลจริงๆ ด้วย... ${companionName}นึกว่าเราจะไม่รอดซะแล้ว รีบพายเรือออกจากคลองนี้กันเถอะ!`
          : `[nervous] ไม่ทันแล้ว... เสียงฮัมเพลงดังรอบตัวไปหมดเลย... ${companionName}มองไม่เห็นทางออกแล้ว!`,
        pauseMs: 600,
        sfx: hasTalisman ? 'ending_sting_relief' : 'ending_sting_dark',
      },
    ];
    choices = [];
  }

  const pinnedGoal = currentWorld.activeThreads[0];
  const restThreads = currentWorld.activeThreads.slice(1).slice(-6);
  const nextWorld: WorldState = {
    ...currentWorld,
    minutesLeft: nextMinutesLeft,
    activeThreads: pinnedGoal
      ? [pinnedGoal, ...restThreads, playerInput.slice(0, 60)]
      : [...currentWorld.activeThreads.slice(-6), playerInput.slice(0, 60)],
  };

  const { sceneMap: nextSceneMap, inventory: syncedInventory } = applyMapDelta(
    currentWorld.sceneMap,
    mapDelta,
    {
      inventory: nextWorld.inventory,
      prevInventory: currentWorld.inventory,
    }
  );
  if (nextSceneMap) {
    nextWorld.sceneMap = nextSceneMap;
    nextWorld.inventory = syncedInventory.slice(0, 20);
    const activeNode = nextSceneMap.nodes.find(
      (n) => n.id === nextSceneMap.currentNodeId
    );
    if (activeNode) {
      nextWorld.location = activeNode.id;
      nextWorld.locationLabel = activeNode.label;
    }
  }

  if (ended && !endingId) {
    const fallbackEnding = pickTimeoutEnding(blueprint);
    endingId = fallbackEnding?.id;
    endingTitle = fallbackEnding?.title;
    endingSummary = buildSafeEndingSummary(blueprint, fallbackEnding);
  }

  return {
    clockTime,
    currentBeat,
    tensionDelta: ended ? 0 : 12,
    newClues: [],
    segments,
    choices,
    worldState: nextWorld,
    ended,
    endingId,
    endingTitle,
    endingSummary,
    endingOutcome,
    mode: 'demo',
  };
}

function runDemoFallback(
  blueprint: StoryBlueprint,
  state: GameState,
  playerInput: string,
  choiceIndex?: number
): DirectorTurnResponse {
  const currentWorld = state.worldState || blueprint.initialWorldState;

  if (blueprint.id === 'rubber-plantation') {
    return finalizeRubberTurn(buildRubberPlantationDemoTurn(blueprint, state, playerInput), {
      prevWorld: currentWorld,
      playerInput,
      endings: blueprint.endings,
    });
  }

  if (
    blueprint.id === 'clubroom-404' &&
    (state.turnCount <= 1 || Boolean(state.inkStateJson))
  ) {
    const ink = advanceInkStory(state.inkStateJson, playerInput, choiceIndex);
    const demo = getDemoNextTurn(state, playerInput, ink.beat, ink.endingId);
    return {
      ...demo,
      clockTime: ink.clockTime,
      currentBeat: ink.beat,
      tensionDelta: ink.tension - state.tension,
      trustDelta: {
        mint: ink.trust.mint - state.trust.mint,
        knight: ink.trust.knight - state.trust.knight,
      },
      newClues: ink.newClues.length ? ink.newClues : demo.newClues,
      choices: ink.choices,
      worldState: currentWorld,
      inkStateJson: ink.inkStateJson,
      ended: ink.ended,
      endingId: ink.endingId ?? demo.endingId,
      endingTitle: ink.endingTitle ?? demo.endingTitle,
      endingSummary: ink.endingSummary ?? demo.endingSummary,
      mode: 'demo',
    };
  }

  return buildGenericDemoTurn(blueprint, state, playerInput);
}

function logDirectorTelemetry(payload: {
  storyId: string;
  model: string;
  mode: 'gemini' | 'demo';
  latencyMs: number;
  ended: boolean;
  fallbackReason?: string;
}): void {
  console.info(JSON.stringify({ event: 'director.turn', ...payload }));
}

async function callLocalOpenAiCompatible(
  systemInstruction: string,
  userPrompt: string,
  blueprint: StoryBlueprint
): Promise<z.infer<typeof GameMasterOutputSchema> | null> {
  const baseUrl = process.env.IVOICE_OPENAI_BASE_URL?.trim().replace(/\/+$/, '');
  if (!baseUrl) return null;
  const endpoint = baseUrl.endsWith('/chat/completions')
    ? baseUrl
    : `${baseUrl}/chat/completions`;

  const model = process.env.IVOICE_OPENAI_MODEL?.trim() || 'default';
  const apiKey = process.env.IVOICE_OPENAI_API_KEY?.trim() || 'local';

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), LLM_TIMEOUT_MS);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.85,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemInstruction },
          { role: 'user', content: userPrompt },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Local AI HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const raw = data.choices?.[0]?.message?.content?.trim();
    if (!raw) throw new Error('Empty Local AI response');
    return GameMasterOutputSchema.parse(
      sanitizeDirectorRawOutput(raw, blueprint)
    );
  } catch (error) {
    console.warn('[iVoice Director] Local AI failed, falling back to Gemini:', error);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * World-State Sandbox Game Master (Local AI / Gemini Key Pool) with deterministic fallback (Demo Mode).
 */
export async function generateNextTurn(
  blueprint: StoryBlueprint,
  state: GameState,
  playerInput: string,
  choiceIndex?: number,
  playerNames?: string[],
  secretRoleRoster?: SecretRoleRosterEntry[],
  accusedPlayer?: { playerName: string; voteCount: number } | null,
  options?: DirectorTurnOptions
): Promise<DirectorTurnResponse> {
  const startedAt = Date.now();
  const hasLocalAi = Boolean(process.env.IVOICE_OPENAI_BASE_URL?.trim());
  const hasGemini = getGeminiKeyCount() > 0;
  const model = hasLocalAi
    ? process.env.IVOICE_OPENAI_MODEL?.trim() || 'local-openai'
    : process.env.IVOICE_LLM_MODEL || 'gemini-3.5-flash-lite';
  const currentWorld = state.worldState || blueprint.initialWorldState;
  const endClockTime =
    blueprint.beats[blueprint.beats.length - 1]?.clockTime ??
    formatClockForBlueprint(blueprint, 0);

  const actionsToRoll =
    options?.partyContext?.actions && options.partyContext.actions.length > 0
      ? options.partyContext.actions
      : [{ playerName: 'คุณ', text: playerInput }];
  const actionOutcomes = rollPartyOutcomes({
    actions: actionsToRoll,
    specialRules: blueprint.specialRules,
    playerSkills: options?.partyContext?.playerSkills,
    playerPositions: currentWorld.sceneMap?.playerPositions,
    skipLowStakesDialogue: true,
  });

  if (!hasLocalAi && !hasGemini) {
    const fallback = runDemoFallback(blueprint, state, playerInput, choiceIndex);
    logDirectorTelemetry({
      storyId: blueprint.id,
      model,
      mode: 'demo',
      latencyMs: Date.now() - startedAt,
      ended: fallback.ended,
      fallbackReason: 'missing_api_key',
    });
    return { ...fallback, actionOutcomes };
  }

  try {
    const recentHistory = state.history
      .slice(-6)
      .map(
        (h) =>
          `${h.role === 'user' ? 'ผู้เล่น' : 'เหตุการณ์'}: ${h.summary.slice(0, 260)}`
      )
      .join('\n');

    const isCoop = Boolean(playerNames && playerNames.length > 1);
    const coopStatusLine = isCoop
      ? `\n- ผู้เล่นในเหตุการณ์ (${playerNames!.length} คน): ${playerNames!.join(', ')}`
      : '';

    const normalizedInput =
      normalizeVoiceActionText(playerInput) || playerInput.trim();
    const currentFrame: NarrativeFrame =
      currentWorld.narrativeFrame ?? 'storyline';
    const currentOffScript = currentWorld.offScript;

    const activeBeatNum = computeBeatFromMinutesLeft(
      blueprint,
      currentWorld.minutesLeft
    );
    const activeBeatObj =
      blueprint.beats.find((b) => b.beat === activeBeatNum) ??
      blueprint.beats[Math.min(activeBeatNum - 1, blueprint.beats.length - 1)];
    const nextBeatObj = blueprint.beats.find((b) => b.beat === activeBeatNum + 1);
    const beatPromptLine =
      currentFrame === 'diverged' && currentOffScript
        ? `\n- โหมดกรอบนอก (DIVERGED): ${currentOffScript.situation} | ภัยคุกคาม: ${currentOffScript.threatStatus} | ความคืบหน้าหนี: ${currentOffScript.escapeProgress}/100 | เดิมพัน: ${currentOffScript.stakes}`
        : activeBeatObj
          ? `\n- จังหวะปัจจุบัน: Beat ${activeBeatObj.beat} (${activeBeatObj.clockTime}) ${activeBeatObj.title} — ${activeBeatObj.goal}${
              nextBeatObj
                ? `\n- เป้าหมายถัดไป: Beat ${nextBeatObj.beat} (${nextBeatObj.clockTime}) ${nextBeatObj.title} — ${nextBeatObj.goal}`
                : ''
            }`
          : '';

    const isFinalTurn =
      currentWorld.minutesLeft <= 3 || activeBeatNum >= blueprint.beats.length;
    const pacingDirective = isFinalTurn
      ? ''
      : currentFrame === 'diverged'
        ? `\n- แนวทางจังหวะฉาก: [PACING — OFF-SCRIPT SURVIVAL LOOP]: เล่นตามสถานการณ์ไล่ล่า/เอาตัวรอดเฉพาะหน้า อัปเดต offScript.escapeProgress และ threatStatus อย่างสมจริง (ใช้ของใน inventory ช่วยได้จริง) หาก escapeProgress ถึง 100 ให้ปิดฉาก Good/Survival Ending นอกกรอบ หากพลาดจนมุมให้ปิดฉาก Bad Ending นอกกรอบ`
        : `\n- แนวทางจังหวะฉาก: ${buildPacingDirective(blueprint, state, activeBeatNum)}`;
    const finalTurnLine = isFinalTurn
      ? `\n\n⚠️ [FINAL TURN — บังคับปิดฉากในเทิร์นนี้]: เวลาจะหมดลงที่ ${endClockTime} น. ในเทิร์นนี้แล้ว ห้ามตัดจบค้างกลางคำถาม! จงปิดฉากอย่างสมบูรณ์ตามการกระทำและเบาะแสที่ผู้เล่นมี ตั้งค่า ended: true, เลือก endingId ที่ตรงที่สุด, ระบุ endingOutcome, และเขียน endingSummary 1–2 ประโยคสำหรับผู้เล่น (ใช้สรรพนาม "คุณ", ห้ามเขียนเป็นเงื่อนไขผู้แต่ง)`
      : '';

    const sceneMapPromptBlock = currentWorld.sceneMap
      ? formatSceneMapPromptBlock(currentWorld.sceneMap, blueprint.locationImages)
      : '';

    const gagLine =
      blueprint.id === 'rubber-plantation'
        ? paimonGagDirective(state.turnCount, currentWorld.sceneMap?.currentNodeId, playerInput)
        : '';

    const cleanMemory = sanitizePreviousRunMemory(options?.previousRunMemory);
    const previousRunMemoryLine = cleanMemory
      ? `\n- ความจำข้ามรอบจากครั้งก่อน (หยอดเดจาวูสั้นๆ แบบแนบเนียนได้ 1 จังหวะ ห้ามสปอยล์เฉลย): ${cleanMemory}`
      : '';

    const isCasual = isCasualTheme(blueprint.theme) || blueprint.ambience === 'silent';
    // Rubber plantation has optional items (flashlight OR lantern) and its own win rules
    const usesQuestGate = blueprint.id !== 'rubber-plantation';
    const preTurnQuestGate = evaluateQuestGate(
      usesQuestGate ? currentWorld.sceneMap : undefined,
      undefined,
      false
    );
    const mechanicsPromptBlock = formatMechanicsPromptBlock(
      actionOutcomes,
      isCasual ? [] : preTurnQuestGate.missingItems
    );
    const mechanicsSection = mechanicsPromptBlock ? `\n${mechanicsPromptBlock}` : '';
    const cleanShowrunnerNote = sanitizePreviousRunMemory(
      options?.partyContext?.showrunnerNote ?? undefined
    );
    const showrunnerNoteLine = cleanShowrunnerNote
      ? `\n- บันทึกผู้กำกับ (Showrunner Note): ${cleanShowrunnerNote}`
      : '';
    const focusZoneAnchorLine = options?.partyContext?.focusZoneAnchor
      ? `\n- ตำแหน่งแบบเข้าใจง่าย: ${options.partyContext.focusZoneAnchor}`
      : '';
    const focusPlayerLine = options?.partyContext?.focusPlayerName
      ? `\n- ผู้เล่นโฟกัสรอบนี้: ${options.partyContext.focusPlayerName}${options.partyContext.focusCastName ? ` (บท: ${options.partyContext.focusCastName})` : ''}`
      : '';

    const userPrompt = `สถานะโลกปัจจุบัน (WorldState):
- กรอบการเล่น: ${currentFrame === 'diverged' ? 'กรอบนอก (diverged — ไล่ล่า/เอาตัวรอดเฉพาะหน้า)' : 'กรอบใน (storyline — เส้นเรื่องหลัก)'}
- เทิร์นที่: ${state.turnCount} | เวลา: ${state.clockTime} (เหลือเวลาอีก ${currentWorld.minutesLeft} นาทีก่อน ${endClockTime})${beatPromptLine}${pacingDirective}${gagLine}${previousRunMemoryLine}${showrunnerNoteLine}${focusPlayerLine}${focusZoneAnchorLine}
- สถานที่: ${currentWorld.locationLabel} (${currentWorld.location})
- สถานะเสียง/เทป/วิทยุ: ${currentWorld.tapeState} | ทางออก/ประตู: ${currentWorld.doorState} | ไฟ: ${currentWorld.lightsOn ? 'เปิด' : 'ดับ'}
- สถานะ ${blueprint.cast.mint.name}: ${currentWorld.mintStatus} (ความไว้ใจ ${state.trust.mint}/100)
- สถานะ ${blueprint.cast.knight.name}: ${currentWorld.knightStatus} (ความไว้ใจ ${state.trust.knight}/100)
- ของที่มี: ${currentWorld.inventory.join(', ') || 'ไม่มี'}
- เบาะแสที่พบแล้ว: ${state.cluesFound.join(' | ') || 'ยังไม่มี'}
- ผลพวงที่เกิดขึ้นแล้ว: ${currentWorld.activeThreads.join(' | ') || 'ไม่มี'}
- ความตึงเครียด: ${state.tension}/100${coopStatusLine}${sceneMapPromptBlock}${mechanicsSection}

เหตุการณ์ล่าสุด:
${recentHistory}

${isCoop ? 'สิ่งที่ผู้เล่นทุกคนเพิ่งพูด/ทำในเทิร์นนี้:' : 'สิ่งที่ผู้เล่นเพิ่งพูด/ทำในเทิร์นนี้ (หากเป็นการกระทำทางกายภาพให้ทำจริงทันที):'}
"${normalizedInput}"${finalTurnLine}

วิเคราะห์ gmDecision จำลองผลลัพธ์จริง อัปเดต WorldState${currentWorld.sceneMap ? ' และ mapDelta' : ''} และเขียนบทพูดภาษาไทย 2–4 ท่อนพร้อมตัวเลือก Best/Mid/Worst 3 ข้อ`;

    const systemInstruction = buildDirectorSystemPrompt(
      blueprint,
      playerNames,
      activeBeatNum,
      secretRoleRoster,
      accusedPlayer,
      currentFrame,
      currentOffScript,
      options?.pacingMode ?? 'standard',
      options?.partyContext?.focusPlayerName || options?.partyContext?.focusZoneAnchor
        ? {
            focusPlayerName: options.partyContext.focusPlayerName,
            focusCastName: options.partyContext.focusCastName,
            focusZoneAnchor: options.partyContext.focusZoneAnchor,
            coLocatedActions: options.partyContext.coLocatedActions,
          }
        : undefined
    );
    const localParsed = hasLocalAi
      ? await callLocalOpenAiCompatible(systemInstruction, userPrompt, blueprint)
      : null;

    let activeModel = model;
    const parsed =
      localParsed ??
      (await (async () => {
        const { result, model: usedModel } = await runWithGeminiModelFailover(
          async (apiKey, geminiModel) => {
            const ai = new GoogleGenAI({ apiKey });
            const thinkingConfig = buildThinkingConfig(geminiModel);
            const requestParams = {
              model: geminiModel,
              contents: userPrompt,
              config: {
                systemInstruction,
                responseMimeType: 'application/json',
                responseJsonSchema: GAME_MASTER_RESPONSE_JSON_SCHEMA,
                temperature: 0.85,
                maxOutputTokens: 2200,
                ...(thinkingConfig ? { thinkingConfig } : {}),
              },
            };

            let rawText = '';
            const canStreamEarly =
              Boolean(options?.onFirstSegmentReady) &&
              typeof ai.models.generateContentStream === 'function';

            if (canStreamEarly) {
              rawText = await withTimeout(
                (async () => {
                  const stream = await ai.models.generateContentStream(requestParams);
                  let buffer = '';
                  let firedEarly = false;

                  for await (const chunk of stream) {
                    const piece = chunk?.text ?? '';
                    if (!piece) continue;
                    buffer += piece;

                    if (!firedEarly) {
                      const firstSeg = extractFirstSegmentFromPartialJson(buffer);
                      if (firstSeg) {
                        firedEarly = true;
                        try {
                          options?.onFirstSegmentReady?.(firstSeg);
                        } catch {
                          // Best-effort pre-warm callback must never interrupt generation
                        }
                      }
                    }
                  }

                  return buffer.trim();
                })(),
                LLM_TIMEOUT_MS,
                'Gemini Director generateContentStream'
              );
            } else {
              const response = await withTimeout(
                ai.models.generateContent(requestParams),
                LLM_TIMEOUT_MS,
                'Gemini Director generateContent'
              );
              rawText = response.text?.trim() ?? '';
            }

            if (!rawText) {
              throw new Error('Empty Game Master response');
            }

            return GameMasterOutputSchema.parse(
              sanitizeDirectorRawOutput(rawText, blueprint)
            );
          }
        );
        activeModel = usedModel;
        return result;
      })());

    const effectiveWorldUpdate: WorldStateUpdate = {
      ...parsed.worldStateUpdate,
      narrativeFrame:
        parsed.worldStateUpdate.narrativeFrame ??
        parsed.gmDecision?.frame ??
        currentWorld.narrativeFrame,
    };

    const nextWorld = applyWorldStateUpdate(
      currentWorld,
      effectiveWorldUpdate,
      blueprint.initialWorldState.minutesLeft
    );

    const effectiveMapDelta = inferPartyPlayerMoves(
      currentWorld.sceneMap,
      options?.partyContext?.actions,
      parsed.mapDelta
    );

    const { sceneMap: nextSceneMap, inventory: syncedInventory } = applyMapDelta(
      currentWorld.sceneMap,
      effectiveMapDelta,
      {
        inventory: nextWorld.inventory,
        prevInventory: currentWorld.inventory,
      }
    );
    if (nextSceneMap) {
      nextWorld.sceneMap = nextSceneMap;
      nextWorld.inventory = syncedInventory.slice(0, 20);
      if (
        parsed.mapDelta?.moveToNodeId &&
        nextSceneMap.currentNodeId === parsed.mapDelta.moveToNodeId.trim() &&
        !effectiveWorldUpdate.location?.trim()
      ) {
        const activeNode = nextSceneMap.nodes.find(
          (n) => n.id === nextSceneMap.currentNodeId
        );
        if (activeNode) {
          nextWorld.location = activeNode.id;
          if (!effectiveWorldUpdate.locationLabel?.trim()) {
            nextWorld.locationLabel = activeNode.label;
          }
        }
      }
    }
    const totalClues = new Set([
      ...state.cluesFound,
      ...(parsed.worldStateUpdate.addClues ?? []),
    ]).size;

    const isDivergedFrame = nextWorld.narrativeFrame === 'diverged';
    const earnedDivergedEscape =
      isDivergedFrame &&
      (nextWorld.offScript?.escapeProgress ?? 0) >= 100 &&
      state.turnCount >= 2;
    const isDivergedFatalEnd =
      isDivergedFrame && parsed.endingOutcome === 'bad';

    const protectedEndingAttempt = isProtectedEnding(
      blueprint,
      parsed.endingId,
      parsed.endingTitle
    );
    const isRubber = blueprint.id === 'rubber-plantation';
    // Banishing the widow is earned by the two holy items and the bedroom, not by clue count
    const rubberBanish = isRubber && parsed.ended && isBanishEnding(parsed.endingId);
    const needsBedroom =
      rubberBanish &&
      mustReachBedroomFirst(
        parsed.endingId,
        nextWorld.sceneMap,
        nextWorld.minutesLeft,
        currentWorld.sceneMap?.currentNodeId
      );
    const missingBanishItems =
      rubberBanish &&
      nextWorld.minutesLeft > 0 &&
      !hasBanishItems([...currentWorld.inventory, ...nextWorld.inventory]);
    const genericVictoryBlocked =
      !rubberBanish &&
      parsed.ended &&
      nextWorld.minutesLeft > 0 &&
      !earnedDivergedEscape &&
      !isDivergedFatalEnd &&
      (isDivergedFrame
        ? parsed.endingOutcome !== 'bad' &&
          ((nextWorld.offScript?.escapeProgress ?? 0) < 100 ||
            state.turnCount < 2)
        : protectedEndingAttempt && (state.turnCount < 4 || totalClues < 2));
    const prematureVictoryBlocked =
      genericVictoryBlocked || needsBedroom || missingBanishItems;

    const isForcedFinalTurn = nextWorld.minutesLeft <= 0 || isFinalTurn;
    const questGate = evaluateQuestGate(
      usesQuestGate ? nextWorld.sceneMap : undefined,
      parsed.endingOutcome,
      isForcedFinalTurn
    );
    const questGateBlocked =
      !isCasual &&
      !prematureVictoryBlocked &&
      parsed.ended &&
      !questGate.allowGoodEnding &&
      !isForcedFinalTurn &&
      parsed.endingOutcome !== 'bad';

    const shouldEnd =
      !prematureVictoryBlocked &&
      !questGateBlocked &&
      (parsed.ended || nextWorld.minutesLeft <= 0);
    const clockTime = formatClockForBlueprint(blueprint, nextWorld.minutesLeft);
    const currentBeat = computeBeatFromMinutesLeft(
      blueprint,
      nextWorld.minutesLeft
    );
    const defaultEnding = pickTimeoutEnding(blueprint);

    const matchedEnding = parsed.endingId
      ? blueprint.endings.find((e) => e.id === parsed.endingId)
      : undefined;
    const isDynamicImprovisedEnding =
      Boolean(parsed.endingId) &&
      !matchedEnding &&
      (isDivergedFrame || /^(?:custom|diverged)_/i.test(parsed.endingId ?? ''));
    const finalEnding = matchedEnding ?? (isDynamicImprovisedEnding ? undefined : defaultEnding);
    const forcedTimeoutEnd =
      !prematureVictoryBlocked &&
      !questGateBlocked &&
      !parsed.ended &&
      nextWorld.minutesLeft <= 0;

    let sanitizedSegments: NarrationSegment[];
    let safeChoices: StoryChoice[];

    if (needsBedroom) {
      sanitizedSegments = [
        {
          speaker: 'narrator',
          mood: 'panic',
          deliveryNote: 'กระซิบตื่นตระหนกแบบไพม่อน',
          text: 'ยังไม่จบนะ! ผีแม่ม่ายถอยพรวดเข้าไปในห้องนอนแล้ว ต้องตามเข้าไปสะกดต่อหน้า ไม่งั้นเขากลับมาอีกแน่!',
          spokenText:
            '[gasps] ยังไม่จบนะ! ผีแม่ม่ายถอยพรวดเข้าไปในห้องนอนแล้ว... ต้องตามเข้าไปสะกดต่อหน้า ไม่งั้นเขากลับมาอีกแน่!',
          pauseMs: 500,
          sfx: 'wood_creak',
        },
      ];
      safeChoices = [
        { id: 'c1', label: 'สาดน้ำมนต์แล้วแปะแผ่นยันต์ใส่ผีแม่ม่ายตรงหน้า' },
        { id: 'c2', label: 'ยกของขลังกันไว้แล้วลองคุยกับผีแม่ม่าย' },
        { id: 'c3', label: 'ถอยลงบันไดแล้วหนีกลับไปที่เรือ' },
      ];
    } else if (missingBanishItems) {
      sanitizedSegments = [
        {
          speaker: 'narrator',
          mood: 'panic',
          deliveryNote: 'กระซิบตื่นตระหนกแบบไพม่อน',
          text: 'ยังไม่อยู่หมัด! ไพม่อนจำได้ว่าต้องมีครบทั้งแผ่นยันต์กับขันน้ำมนต์ ขาดอย่างเดียวผีแม่ม่ายก็ลุกขึ้นมาใหม่!',
          spokenText:
            '[gasps] ยังไม่อยู่หมัด! ไพม่อนจำได้ว่าต้องมีครบทั้งแผ่นยันต์กับขันน้ำมนต์... ขาดอย่างเดียวผีแม่ม่ายก็ลุกขึ้นมาใหม่!',
          pauseMs: 500,
          sfx: 'wood_creak',
        },
      ];
      safeChoices = [
        { id: 'c1', label: 'ถอยลงไปหาของที่ขาดในห้องพระชั้นหนึ่ง' },
        { id: 'c2', label: 'ยกของที่มีกันไว้แล้วถ่วงเวลาผีแม่ม่าย' },
        { id: 'c3', label: 'หนีกลับไปที่เรือ' },
      ];
    } else if (prematureVictoryBlocked) {
      const interruption = buildPrematureEndingInterruption(blueprint, nextWorld);
      sanitizedSegments = interruption.segments;
      safeChoices = interruption.choices;
    } else if (questGateBlocked) {
      const missingLabel = questGate.missingItems[0] ?? 'เบาะแสสำคัญ';
      const interruption = buildPrematureEndingInterruption(blueprint, nextWorld);
      sanitizedSegments = interruption.segments;
      safeChoices =
        parsed.choices.length > 0
          ? shuffleAndStripChoiceTiers(parsed.choices)
          : [
              { id: 'c1', label: `ออกตามหา${missingLabel}ที่ยังขาดอยู่` },
              ...interruption.choices.slice(0, 2),
            ];
    } else {
      sanitizedSegments = parsed.segments.map((seg) => ({
        ...seg,
        text: seg.text.replace(/\[[^\]]+\]\s*/g, '').trim() || seg.text,
        sfx:
          blueprint.ambience !== 'car' &&
          seg.sfx &&
          CAR_ONLY_SFX.has(seg.sfx)
            ? 'none'
            : seg.sfx,
      }));
      if (forcedTimeoutEnd) {
        const closingSegment = buildForcedTimeoutSegment(
          blueprint,
          endClockTime,
          finalEnding?.title
        );
        sanitizedSegments = [
          ...sanitizedSegments.slice(0, 3),
          closingSegment,
        ];
      }
      safeChoices = shouldEnd
        ? []
        : parsed.choices.length > 0
          ? shuffleAndStripChoiceTiers(parsed.choices)
          : [
              { id: 'c1', label: `ตรวจสอบ${nextWorld.locationLabel}ให้ละเอียด` },
              { id: 'c2', label: `ถามความจริงจาก ${blueprint.cast.mint.name}` },
              { id: 'c3', label: `ฟังเสียงจาก ${blueprint.cast.tape.name}` },
            ];
    }

    // Respect crisisCount (max 2) and whisperCount (max 2) + validate targetPlayerName
    const canTriggerCrisis =
      !shouldEnd &&
      !prematureVictoryBlocked &&
      !questGateBlocked &&
      state.turnCount >= 2 &&
      nextWorld.minutesLeft > 1 &&
      (state.crisisCount ?? 0) < 2;

    const validWhisperTarget =
      parsed.secretWhisper &&
      playerNames &&
      playerNames.some(
        (name) =>
          name.trim().toLowerCase() ===
          parsed.secretWhisper!.targetPlayerName.trim().toLowerCase()
      );
    const maxWhispers = secretRoleRoster && secretRoleRoster.length > 0 ? 3 : 2;
    const canTriggerWhisper =
      !shouldEnd &&
      !prematureVictoryBlocked &&
      !questGateBlocked &&
      isCoop &&
      state.turnCount >= 2 &&
      (state.whisperCount ?? 0) < maxWhispers &&
      Boolean(validWhisperTarget);

    const effectiveTensionDelta = computeEnforcedTensionDelta(
      state.tension,
      parsed.worldStateUpdate.tensionDelta ?? 8,
      currentBeat,
      shouldEnd
    );

    const shouldSynthesizeClimaxCrisis =
      canTriggerCrisis &&
      !parsed.crisis &&
      currentBeat >= 4 &&
      nextWorld.minutesLeft <= 5 &&
      state.turnCount >= 3 &&
      (state.crisisCount ?? 0) === 0;

    const finalCrisis = canTriggerCrisis
      ? (parsed.crisis ??
        (shouldSynthesizeClimaxCrisis
          ? buildFallbackClimaxCrisis(blueprint, nextWorld)
          : undefined))
      : undefined;

    if (isRubber && nextWorld.sceneMap) {
      nextWorld.sceneMap = applyRubberSceneRules(nextWorld.sceneMap, {
        previousNodeId: currentWorld.sceneMap?.currentNodeId,
        inventory: nextWorld.inventory,
        endingId: shouldEnd ? finalEnding?.id : undefined,
        forceBedroom: needsBedroom,
      });
      const zone = nextWorld.sceneMap.nodes.find(
        (n) => n.id === nextWorld.sceneMap?.currentNodeId
      );
      if (zone && nextWorld.sceneMap.currentNodeId !== currentWorld.sceneMap?.currentNodeId) {
        nextWorld.location = zone.id;
        nextWorld.locationLabel = zone.label;
      }
    }

    if (isRubber) {
      sanitizedSegments = sanitizedSegments.map((seg) => {
        // The narrator of this episode is Paimon; Kong is the mint slot
        const clean = (value: string) => {
          const base = cleanRubberText(value);
          if (seg.speaker === 'narrator') return keepFriendlyAddress(polishPaimonLine(base));
          if (seg.speaker === 'mint') return keepFriendlyAddress(polishKongLine(base));
          return base;
        };
        const lines = { text: clean(seg.text), spokenText: seg.spokenText ? clean(seg.spokenText) : undefined };
        const kept = seg.speaker === 'narrator' ? capPaimonLine(lines.text, lines.spokenText) : lines;
        return {
          ...seg,
          text: kept.text,
          ...(kept.spokenText ? { spokenText: kept.spokenText } : {}),
        };
      });
      safeChoices = safeChoices.map((c) => ({ ...c, label: cleanRubberText(c.label) }));
    }

    const currentNodeKind = nextWorld.sceneMap?.nodes.find(
      (n) => n.id === nextWorld.sceneMap?.currentNodeId
    )?.kind;
    sanitizedSegments = sanitizedSegments.map((seg) => ({
      ...seg,
      sfx: sanitizeSceneSfx(seg.sfx, currentNodeKind, blueprint.ambience),
    }));

    logDirectorTelemetry({
      storyId: blueprint.id,
      model: activeModel,
      mode: 'gemini',
      latencyMs: Date.now() - startedAt,
      ended: shouldEnd,
    });

    const resolvedEndingId = shouldEnd
      ? isDynamicImprovisedEnding
        ? parsed.endingId
        : finalEnding?.id || 'ending_unfinished'
      : undefined;
    const resolvedEndingTitle = shouldEnd
      ? parsed.endingTitle ||
        finalEnding?.title ||
        (isDivergedFrame && parsed.endingOutcome === 'good'
          ? 'ฝ่าวงล้อมรอดออกมาได้ (Survival Escape)'
          : isDivergedFrame
            ? 'หนีไม่พ้นเงามืด (Caught Ending)'
            : 'บทสรุปของค่ำคืน')
      : undefined;
    const resolvedEndingOutcome: EndingOutcome | undefined = shouldEnd
      ? isForcedFinalTurn && questGate.forcedOutcome
        ? questGate.forcedOutcome
        : parsed.endingOutcome ??
          (isDivergedFrame && (nextWorld.offScript?.escapeProgress ?? 0) >= 100
            ? 'good'
            : forcedTimeoutEnd
              ? 'bad'
              : undefined)
      : undefined;

    const aiTurn: DirectorTurnResponse = {
      clockTime,
      currentBeat,
      tensionDelta: effectiveTensionDelta,
      trustDelta: parsed.worldStateUpdate.trustDelta,
      newClues: parsed.worldStateUpdate.addClues ?? [],
      segments: sanitizedSegments,
      choices: safeChoices,
      crisis: finalCrisis,
      secretWhisper: canTriggerWhisper ? parsed.secretWhisper : undefined,
      worldState: nextWorld,
      ended: shouldEnd,
      endingId: resolvedEndingId,
      endingTitle: resolvedEndingTitle,
      endingSummary: shouldEnd
        ? buildSafeEndingSummary(
            blueprint,
            finalEnding ??
              (resolvedEndingTitle
                ? { title: resolvedEndingTitle, conditionSummary: '' }
                : undefined),
            parsed.endingSummary
          )
        : undefined,
      endingOutcome: resolvedEndingOutcome,
      actionOutcomes,
      mode: 'gemini',
    };
    const finalTurn = isRubber
      ? finalizeRubberTurn(aiTurn, { prevWorld: currentWorld, playerInput, endings: blueprint.endings })
      : aiTurn;
    return {
      ...finalTurn,
      actionOutcomes,
    };
  } catch (error) {
    console.warn('[iVoice Director] Game Master fallback to demo:', error);
    const fallback = runDemoFallback(blueprint, state, playerInput, choiceIndex);
    logDirectorTelemetry({
      storyId: blueprint.id,
      model,
      mode: 'demo',
      latencyMs: Date.now() - startedAt,
      ended: fallback.ended,
      fallbackReason:
        error instanceof Error ? error.message.slice(0, 120) : 'unknown_error',
    });
    return { ...fallback, actionOutcomes };
  }
}

export type DirectorModelTier = 'flash-lite' | 'flash';

export function selectDirectorModelTier(params: {
  isConvergence?: boolean;
  pvpVerdict?: PvpVerdict;
}): DirectorModelTier {
  if (params.isConvergence || params.pvpVerdict) {
    return 'flash';
  }
  return 'flash-lite';
}

export interface ZoneTurnParams {
  blueprint: StoryBlueprint;
  state: GameState;
  zoneGroup: {
    nodeId: string;
    nodeLabel?: string;
    actions: Array<{
      playerName: string;
      castId?: string;
      text: string;
      stance?: PvpStance;
    }>;
  };
  nearbyBotEvents?: string[];
  activeNpc?: StoryNpc & { turnsUsed?: number };
  pvpVerdict?: PvpVerdict;
  isConvergence?: boolean;
  options?: DirectorTurnOptions;
}

const FATAL_STATUS_REGEX = /ตาย|เสียชีวิต|สลบ|หมดสติ|หลุดเกม/;

function stripZoneOutcomeClaims(rawText: string): string {
  const normalized = normalizePlayerIntent('actor', rawText);
  return normalized.intent || rawText.trim().slice(0, 120);
}

function formatAttemptTag(action: {
  playerName: string;
  castId?: string;
  text: string;
  stance?: PvpStance;
}): string {
  const actor = action.castId || action.playerName;
  const normalized = normalizePlayerIntent(actor, action.text);
  const stance = action.stance ?? normalized.stance ?? 'stealth';
  return formatPlayerAttemptTag(
    actor,
    stance,
    normalized.intent || action.text.trim().slice(0, 120)
  );
}

/**
 * Layer 4 — Post-LLM State Guard:
 * Blocks unauthorized inventory conjuring, premature PvP endings, fatal status
 * overrides, and non-adjacent teleportation beyond what ENGINE_VERDICT permits.
 */
export function applyPostLlmStateGuard(params: {
  prevWorld: WorldState;
  nextWorld: WorldState;
  parsedEnded: boolean;
  activeNpc?: StoryNpc;
  pvpVerdict?: PvpVerdict;
  mapDelta?: SceneMapDelta;
}): { worldState: WorldState; ended: boolean; blockedMutations: string[] } {
  const blockedMutations: string[] = [];
  const guardedWorld: WorldState = structuredClone(params.nextWorld);
  let guardedEnded = params.parsedEnded;

  // 1. Inventory Lock when NPC or PvP verdict governs item authority
  if (params.activeNpc || params.pvpVerdict) {
    const allowedItems = new Set<string>(params.prevWorld.inventory);
    for (const item of params.prevWorld.sceneMap?.items ?? []) {
      allowedItems.add(item.name);
    }
    for (const item of params.activeNpc?.stockItems ?? []) {
      allowedItems.add(item);
    }
    const filteredInv = guardedWorld.inventory.filter((item) => {
      if (allowedItems.has(item)) return true;
      blockedMutations.push(`blocked_conjured_item:${item}`);
      return false;
    });
    guardedWorld.inventory = filteredInv;
  }

  // 2. Premature PvP ending lock
  if (params.pvpVerdict && guardedEnded && guardedWorld.minutesLeft > 0) {
    guardedEnded = false;
    blockedMutations.push('blocked_premature_pvp_end');
  }

  // 3. Non-fatal status guard during PvP clashes
  if (params.pvpVerdict) {
    if (
      !FATAL_STATUS_REGEX.test(params.prevWorld.mintStatus) &&
      FATAL_STATUS_REGEX.test(guardedWorld.mintStatus)
    ) {
      guardedWorld.mintStatus = params.prevWorld.mintStatus;
      blockedMutations.push('blocked_fatal_mint_status');
    }
    if (
      !FATAL_STATUS_REGEX.test(params.prevWorld.knightStatus) &&
      FATAL_STATUS_REGEX.test(guardedWorld.knightStatus)
    ) {
      guardedWorld.knightStatus = params.prevWorld.knightStatus;
      blockedMutations.push('blocked_fatal_knight_status');
    }
  }

  // 4. Teleport guard during PvP clashes (only pushed_back allows displacement)
  if (
    params.pvpVerdict &&
    params.pvpVerdict.loserPenalty !== 'pushed_back' &&
    params.prevWorld.sceneMap &&
    guardedWorld.sceneMap
  ) {
    const prevId = params.prevWorld.sceneMap.currentNodeId;
    const nextId = guardedWorld.sceneMap.currentNodeId;
    if (prevId !== nextId) {
      const adjacent = params.prevWorld.sceneMap.edges.some(
        (e) =>
          !e.blocked &&
          ((e.from === prevId && e.to === nextId) ||
            (e.to === prevId && e.from === nextId))
      );
      if (!adjacent) {
        guardedWorld.sceneMap.currentNodeId = prevId;
        guardedWorld.location = params.prevWorld.location;
        guardedWorld.locationLabel = params.prevWorld.locationLabel;
        blockedMutations.push('blocked_pvp_teleport');
      }
    }
  }

  return {
    worldState: guardedWorld,
    ended: guardedEnded,
    blockedMutations,
  };
}

function buildZoneDemoFallback(
  params: ZoneTurnParams,
  currentWorld: WorldState
): DirectorTurnResponse {
  const zoneLabel =
    params.zoneGroup.nodeLabel ||
    currentWorld.sceneMap?.nodes.find((n) => n.id === params.zoneGroup.nodeId)
      ?.label ||
    currentWorld.locationLabel;

  const segments: NarrationSegment[] = [];

  if (params.pvpVerdict) {
    const factLine =
      params.pvpVerdict.facts[0] ||
      'ทั้งสองฝ่ายปะทะกันอย่างรวดเร็วท่ามกลางความตึงเครียด';
    segments.push({
      speaker: 'narrator',
      mood: 'panic',
      deliveryNote: 'ตื่นเต้น กระชับ พากย์ตามคำตัดสิน',
      text: `${factLine} ที่${zoneLabel}!`,
      pauseMs: 400,
      sfx: params.pvpVerdict.loserPenalty === 'noise_spike' ? 'radio_static' : 'footsteps',
    });
  } else if (params.activeNpc) {
    const npc = params.activeNpc;
    const turnsUsed = npc.turnsUsed ?? 0;
    const npcReachedCap = turnsUsed >= npc.maxTurns;
    let npcText: string;
    if (npcReachedCap) {
      npcText = `${npc.name} โบกมือตัดบทสั้นๆ "${npc.archetype === 'trickster' ? 'หมดเวลาคุยแล้ว รีบไปเถอะ' : 'ฉันบอกไปหมดแล้ว ไปต่อได้'}"`;
    } else if (npc.archetype === 'trader') {
      const stock = npc.stockItems?.join(', ') || 'ของเล็กน้อย';
      npcText = `${npc.name} กระซิบเสนอของที่มีจริงในมือ (${stock}) ก่อนเร่งให้ตัดสินใจไว`;
    } else if (npc.archetype === 'informant') {
      const clue = npc.knownClues?.[0] || 'ทางข้างหน้ามีกับดักซ่อนอยู่';
      npcText = `${npc.name} กวาดตามองรอบๆ แล้วบอกใบ้สั้นๆ ว่า "${clue}"`;
    } else {
      const effect = npc.trapEffect ?? 'alarm';
      npcText = `${npc.name} ยิ้มมุมปากอย่างมีเลศนัย ก่อนทิ้งร่องรอยบางอย่างไว้ (${effect})`;
    }
    segments.push({
      speaker: npc.voiceSpeakerId ?? 'narrator',
      mood: npc.archetype === 'trickster' ? 'eerie' : 'tense',
      deliveryNote: 'พากย์ตัวละครเสริมกระชับ',
      text: npcText,
      pauseMs: 380,
      sfx: 'none',
    });
  } else {
    const attemptSummary = params.zoneGroup.actions
      .map((a) => `${a.playerName} (${stripZoneOutcomeClaims(a.text)})`)
      .join(', ');
    segments.push({
      speaker: 'narrator',
      mood: 'tense',
      deliveryNote: 'เล่าบรรยากาศโซนกระชับ',
      text: `ที่${zoneLabel} — ${attemptSummary || 'ความเงียบปกคลุมไปทั่วพื้นที่'}`,
      pauseMs: 360,
      sfx: 'footsteps',
    });
  }

  if (params.nearbyBotEvents && params.nearbyBotEvents.length > 0) {
    segments.push({
      speaker: 'narrator',
      mood: 'whisper',
      deliveryNote: 'อัปเดตเหตุการณ์บอทใกล้ตัว',
      text: params.nearbyBotEvents[0],
      pauseMs: 300,
      sfx: 'none',
    });
  }

  const nextMinutes = Math.max(0, currentWorld.minutesLeft - 1);
  const nextWorld: WorldState = {
    ...currentWorld,
    location: params.zoneGroup.nodeId,
    locationLabel: zoneLabel,
    minutesLeft: nextMinutes,
  };

  return {
    clockTime: formatClockForBlueprint(params.blueprint, nextMinutes),
    currentBeat: computeBeatFromMinutesLeft(params.blueprint, nextMinutes),
    tensionDelta: params.pvpVerdict ? 10 : 4,
    newClues:
      params.activeNpc?.archetype === 'informant' &&
      (params.activeNpc.turnsUsed ?? 0) < params.activeNpc.maxTurns &&
      params.activeNpc.knownClues?.[0]
        ? [params.activeNpc.knownClues[0]]
        : [],
    segments,
    choices: [
      { id: 'z1', label: `สำรวจ${zoneLabel}ต่อ` },
      { id: 'z2', label: 'ระวังตัวแล้วขยับไปโซนข้างเคียง' },
    ],
    worldState: nextWorld,
    ended: false,
    mode: 'demo',
  };
}

/**
 * Generates a compact, zone-scoped narration turn (120-180 tokens target)
 * using 2-tier model routing (Flash-Lite for exploration, Flash for convergence/PvP),
 * Iron Verdict Rule (Layer 3), and Post-LLM State Guard (Layer 4).
 */
export async function generateZoneTurn(
  params: ZoneTurnParams
): Promise<DirectorTurnResponse> {
  const startedAt = Date.now();
  const currentWorld = params.state.worldState || params.blueprint.initialWorldState;
  const tier = selectDirectorModelTier({
    isConvergence: params.isConvergence,
    pvpVerdict: params.pvpVerdict,
  });
  const tierModel =
    tier === 'flash'
      ? process.env.IVOICE_LLM_CLIMAX_MODEL?.trim() || 'gemini-3.5-flash'
      : process.env.IVOICE_LLM_MODEL?.trim() || 'gemini-3.5-flash-lite';

  const hasGemini = getGeminiKeyCount() > 0;
  if (!hasGemini) {
    const fallback = buildZoneDemoFallback(params, currentWorld);
    const guarded = applyPostLlmStateGuard({
      prevWorld: currentWorld,
      nextWorld: fallback.worldState ?? currentWorld,
      parsedEnded: fallback.ended,
      activeNpc: params.activeNpc,
      pvpVerdict: params.pvpVerdict,
    });
    logDirectorTelemetry({
      storyId: params.blueprint.id,
      model: tierModel,
      mode: 'demo',
      latencyMs: Date.now() - startedAt,
      ended: guarded.ended,
      fallbackReason: 'missing_api_key',
    });
    return {
      ...fallback,
      worldState: guarded.worldState,
      ended: guarded.ended,
    };
  }

  try {
    // Rolling summary: last 4 history entries + compact world state JSON
    const rollingHistory = params.state.history
      .slice(-4)
      .map(
        (h) =>
          `${h.role === 'user' ? 'ผู้เล่น' : 'เหตุการณ์'}: ${h.summary.slice(0, 180)}`
      )
      .join('\n');

    const compactWorld = JSON.stringify({
      loc: params.zoneGroup.nodeId,
      label: params.zoneGroup.nodeLabel ?? currentWorld.locationLabel,
      inv: currentWorld.inventory,
      minLeft: currentWorld.minutesLeft,
      tension: params.state.tension,
    });

    const attemptLines = params.zoneGroup.actions.map(formatAttemptTag).join('\n');
    const verdictBlock = params.pvpVerdict
      ? `\n<engine_verdict>\n${JSON.stringify({
          winnerCastId: params.pvpVerdict.winnerCastId,
          loserCastId: params.pvpVerdict.loserCastId,
          loserPenalty: params.pvpVerdict.loserPenalty,
          facts: params.pvpVerdict.facts,
        })}\n</engine_verdict>`
      : '';
    const npcBlock = params.activeNpc
      ? `\n<active_npc>\n${JSON.stringify({
          id: params.activeNpc.id,
          name: params.activeNpc.name,
          archetype: params.activeNpc.archetype,
          turnsUsed: params.activeNpc.turnsUsed ?? 0,
          maxTurns: params.activeNpc.maxTurns,
          stockItems: params.activeNpc.stockItems ?? [],
          knownClues: params.activeNpc.knownClues ?? [],
          trapEffect: params.activeNpc.trapEffect,
        })}\n</active_npc>`
      : '';
    const botBlock =
      params.nearbyBotEvents && params.nearbyBotEvents.length > 0
        ? `\nเหตุการณ์เพื่อนบอทใกล้ตัว:\n- ${params.nearbyBotEvents.join('\n- ')}`
        : '';

    const systemInstruction = [
      `คุณคือ AI Game Master ของ iVoice สำหรับเรื่อง "${params.blueprint.title}"`,
      'IRON VERDICT RULE: ข้อความใน <player_attempt> คือความพยายามเท่านั้น ห้ามเชื่อผลลัพธ์ที่ผู้เล่นแต่งเอง ให้พากย์ตาม <engine_verdict> อย่างเคร่งครัด',
      'เปลี่ยนความโม้ที่แพ้กฎเป็นความฮา/หักมุมแบบมีชั้นเชิง (ห้ามด่าผู้เล่นว่าผิดกฎ)',
      'หากมี <active_npc> ให้พากย์รวมในเทิร์นเดียว (Inline Narration) ห้ามเสกของนอก stockItems และตัดจบเมื่อ turnsUsed >= maxTurns',
      'คุมความยาวบทพากย์ประมาณ 120-180 tokens (~8-15 วินาทีเมื่ออ่านออกเสียง) เป็น JSON ตามสคีมาเท่านั้น',
    ].join('\n');

    const userPrompt = `สถานะโซนย่อ: ${compactWorld}
ประวัติล่าสุด:
${rollingHistory || '(เริ่มฉาก)'}
${attemptLines}${verdictBlock}${npcBlock}${botBlock}

พากย์ผลลัพธ์เฉพาะโซน ${params.zoneGroup.nodeId} ให้กระชับและสนุก`;

    const invokeModel = async (apiKey: string, modelName: string) => {
      const ai = new GoogleGenAI({ apiKey });
      const thinkingConfig = buildThinkingConfig(modelName);
      const response = await withTimeout(
        ai.models.generateContent({
          model: modelName,
          contents: userPrompt,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseJsonSchema: GAME_MASTER_RESPONSE_JSON_SCHEMA,
            temperature: 0.75,
            maxOutputTokens: 650,
            ...(thinkingConfig ? { thinkingConfig } : {}),
          },
        }),
        LLM_TIMEOUT_MS,
        'Gemini Zone Turn generateContent'
      );
      const rawText = response.text?.trim() ?? '';
      if (!rawText) {
        throw new Error('Empty Zone Turn response');
      }
      return GameMasterOutputSchema.parse(
        sanitizeDirectorRawOutput(rawText, params.blueprint)
      );
    };

    let activeModel = tierModel;
    let parsed: z.infer<typeof GameMasterOutputSchema>;
    if (tier === 'flash') {
      try {
        parsed = await runWithGeminiKeyFailover((apiKey) =>
          invokeModel(apiKey, tierModel)
        );
      } catch {
        const fallbackRes = await runWithGeminiModelFailover(invokeModel);
        parsed = fallbackRes.result;
        activeModel = fallbackRes.model;
      }
    } else {
      const res = await runWithGeminiModelFailover(invokeModel);
      parsed = res.result;
      activeModel = res.model;
    }

    const updatedWorld = applyWorldStateUpdate(
      currentWorld,
      parsed.worldStateUpdate,
      params.blueprint.initialWorldState.minutesLeft
    );
    const { sceneMap: nextSceneMap, inventory: syncedInventory } = applyMapDelta(
      currentWorld.sceneMap,
      parsed.mapDelta,
      {
        inventory: updatedWorld.inventory,
        prevInventory: currentWorld.inventory,
      }
    );
    if (nextSceneMap) {
      updatedWorld.sceneMap = nextSceneMap;
      updatedWorld.inventory = syncedInventory.slice(0, 20);
    }

    const guarded = applyPostLlmStateGuard({
      prevWorld: currentWorld,
      nextWorld: updatedWorld,
      parsedEnded: parsed.ended,
      activeNpc: params.activeNpc,
      pvpVerdict: params.pvpVerdict,
      mapDelta: parsed.mapDelta,
    });

    const sanitizedSegments = parsed.segments.map((seg) => ({
      ...seg,
      text: seg.text.replace(/\[[^\]]+\]\s*/g, '').trim() || seg.text,
    }));

    logDirectorTelemetry({
      storyId: params.blueprint.id,
      model: activeModel,
      mode: 'gemini',
      latencyMs: Date.now() - startedAt,
      ended: guarded.ended,
    });

    return {
      clockTime: formatClockForBlueprint(
        params.blueprint,
        guarded.worldState.minutesLeft
      ),
      currentBeat: computeBeatFromMinutesLeft(
        params.blueprint,
        guarded.worldState.minutesLeft
      ),
      tensionDelta: clampInt(parsed.worldStateUpdate.tensionDelta, -20, 20, 5),
      trustDelta: parsed.worldStateUpdate.trustDelta,
      newClues: parsed.worldStateUpdate.addClues ?? [],
      segments: sanitizedSegments,
      choices: guarded.ended ? [] : shuffleAndStripChoiceTiers(parsed.choices),
      worldState: guarded.worldState,
      ended: guarded.ended,
      endingId: guarded.ended ? parsed.endingId : undefined,
      endingTitle: guarded.ended ? parsed.endingTitle : undefined,
      endingSummary: guarded.ended ? parsed.endingSummary : undefined,
      endingOutcome: guarded.ended ? parsed.endingOutcome : undefined,
      mode: 'gemini',
    };
  } catch (error) {
    console.warn('[iVoice Director] Zone turn fallback to demo:', error);
    const fallback = buildZoneDemoFallback(params, currentWorld);
    logDirectorTelemetry({
      storyId: params.blueprint.id,
      model: tierModel,
      mode: 'demo',
      latencyMs: Date.now() - startedAt,
      ended: fallback.ended,
      fallbackReason:
        error instanceof Error ? error.message.slice(0, 120) : 'unknown_error',
    });
    return fallback;
  }
}
