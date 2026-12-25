import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { z } from 'zod';
import type { SfxCue, StoryBlueprint, StoryTheme } from '@/stories/types';
import {
  getGeminiKeyCount,
  getOrderedGeminiKeys,
  isRateLimitError,
  runWithGeminiModelFailover,
} from './gemini-keys';
import {
  AmbientProfileSchema,
  CastMemberSchema,
  CastRegisterSchema,
  CompanionConfigSchema,
  MapItemStatusSchema,
  MapNodeKindSchema,
  MapNodeStatusSchema,
  MoodTypeSchema,
  SceneMapStateSchema,
  SegmentSchema,
  SfxCueSchema,
  SpeakerIdSchema,
  StoryBeatSchema,
  StoryEndingSchema,
  StoryThemeSchema,
  VoiceDspProfileSchema,
  WorldStateSchema,
} from './story-schema';
import { sanitizeNaturalThaiText, sanitizeSpokenActingTags } from './director';
import { getStoryDesignRulesPrompt } from './story-rules';

const GENERATOR_TIMEOUT_MS = 22_000;
const OPENAI_GENERATOR_TIMEOUT_MS = 20_000;
const RESEARCH_TIMEOUT_MS = 8_000;
const SEARCH_GROUNDING_COOLDOWN_MS = 30 * 60_000;
const DEFAULT_COMPANION_NAME = 'ไพม่อน';

let searchGroundingCooldownUntil = 0;

export function resetEpisodeGeneratorStateForTests(): void {
  searchGroundingCooldownUntil = 0;
}
const CAR_ONLY_SFX = new Set<SfxCue>([
  'car_horn_distant',
  'brakes_screech',
  'gps_chime',
]);

export interface CustomEpisodeOptions {
  prompt: string;
  theme?: StoryTheme;
  customTheme?: string;
  durationMinutes?: 5 | 10 | 15 | 20;
  mintName?: string;
  knightName?: string;
  startingInventory?: string[];
  specialRule?: string;
  enableCompanion?: boolean;
  companionName?: string;
}

const HORROR_EXPLICIT_THEMES = new Set<StoryTheme>([
  'classic-horror',
  'psychological-horror',
  'mystery',
  'social-thriller',
  'panic-comedy',
]);
const HORROR_PROMPT_RE =
  /ผี|สยอง|หลอน|ฆาตกรรม|วิญญาณ|อาถรรพ์|คำสาป|ปล้น|ร้าง|สืบสวน|ศพ/i;

function isHorrorEpisodeMode(options: CustomEpisodeOptions): boolean {
  if (options.theme) {
    return HORROR_EXPLICIT_THEMES.has(options.theme);
  }
  return HORROR_PROMPT_RE.test(options.prompt);
}

const GeneratedBlueprintSchema = z.object({
  title: z.string().min(2).max(200),
  subtitle: z.string().min(2).max(200),
  theme: StoryThemeSchema,
  goal: z.string().min(5).max(400),
  deadline: z.string().min(5).max(200),
  containment: z.string().min(10).max(1000),
  specialRules: z.array(z.string().min(4).max(300)).min(1).max(6),
  keyClues: z.array(z.string().min(4).max(300)).min(3).max(6),
  setting: z.string().min(10).max(1000),
  premise: z.string().min(10).max(1000),
  openingSummary: z.string().min(5).max(500),
  ambience: AmbientProfileSchema,
  companionMode: CompanionConfigSchema.optional(),
  truthSheet: z.string().min(20).max(4000),
  initialWorldState: WorldStateSchema,
  cast: z.object({
    narrator: CastMemberSchema,
    mint: CastMemberSchema,
    knight: CastMemberSchema,
    tape: CastMemberSchema,
  }),
  beats: z.array(StoryBeatSchema).min(3).max(8),
  endings: z.array(StoryEndingSchema).min(3).max(6),
  openingSegments: z.array(SegmentSchema).min(2).max(4),
  openingChoices: z
    .array(
      z.object({
        id: z.string().min(1),
        label: z.string().min(1),
      })
    )
    .min(2)
    .max(3),
});

const HEAVY_JSON_SCHEMA_KEYS = new Set([
  '$schema',
  'additionalProperties',
  'minLength',
  'maxLength',
  'minItems',
  'maxItems',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'pattern',
]);

/**
 * Strips FSA-exploding JSON Schema bounds (minLength/maxLength, minItems/maxItems,
 * numeric bounds, regex patterns) before sending to Gemini `responseJsonSchema`,
 * preventing HTTP 400 "constraint that has too many states for serving".
 * Strict bounds are still enforced locally via `sanitizeGeneratedBlueprint` + Zod.
 */
function simplifySchemaForGemini(node: unknown): unknown {
  if (Array.isArray(node)) {
    return node.map(simplifySchemaForGemini);
  }
  if (!node || typeof node !== 'object') {
    return node;
  }
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (HEAVY_JSON_SCHEMA_KEYS.has(key)) continue;
    if (key === 'properties' && value && typeof value === 'object') {
      const props: Record<string, unknown> = {};
      for (const [propKey, propVal] of Object.entries(
        value as Record<string, unknown>
      )) {
        // LLM never synthesizes local /audio/* file URLs
        if (propKey === 'audioUrl') continue;
        props[propKey] = simplifySchemaForGemini(propVal);
      }
      out[key] = props;
    } else {
      out[key] = simplifySchemaForGemini(value);
    }
  }
  return out;
}

const GENERATED_BLUEPRINT_JSON_SCHEMA = simplifySchemaForGemini(
  z.toJSONSchema(GeneratedBlueprintSchema)
) as Record<string, unknown>;

function isSchemaComplexityError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return /too many states for serving|schema.*constraint|INVALID_ARGUMENT/i.test(
    error.message
  );
}

function buildThinkingConfig(modelName: string) {
  if (/gemini-3/i.test(modelName)) {
    return { thinkingLevel: ThinkingLevel.LOW ?? ThinkingLevel.MINIMAL };
  }
  if (/gemini-2\.5/i.test(modelName)) {
    return { thinkingBudget: 512 };
  }
  return undefined;
}

function buildResearchThinkingConfig(modelName: string) {
  if (/gemini-3/i.test(modelName)) {
    return { thinkingLevel: ThinkingLevel.MINIMAL ?? ThinkingLevel.LOW };
  }
  if (/gemini-2\.5/i.test(modelName)) {
    return { thinkingBudget: 0 };
  }
  return undefined;
}

const REAL_WORLD_PROMPT_CUE_RE =
  /[A-Za-z]{2,}|โรงเรียน|มหาลัย|มหาวิทยาลัย|ห้าง|วัด|สถานี|ตลาด|จังหวัด|อำเภอ|คณะ|บริษัท|เทศกาล|คอมมู|แคมป์|ค่าย|ฮับ|คาเฟ่|พิพิธภัณฑ์|สนามบิน|สวนสนุก/;

export function shouldResearchPrompt(prompt: string): boolean {
  if (process.env.IVOICE_EPISODE_SEARCH?.trim().toLowerCase() === 'false') {
    return false;
  }
  return REAL_WORLD_PROMPT_CUE_RE.test(prompt);
}

async function researchRealWorldContext(
  prompt: string
): Promise<{ brief: string; latencyMs: number } | null> {
  if (
    prompt.trim().length > 300 ||
    !shouldResearchPrompt(prompt) ||
    getGeminiKeyCount() === 0
  ) {
    return null;
  }
  if (Date.now() < searchGroundingCooldownUntil) {
    return null;
  }
  const apiKey = getOrderedGeminiKeys()[0];
  if (!apiKey) return null;

  const startedAt = Date.now();
  try {
    const ai = new GoogleGenAI({ apiKey });
    const geminiModel =
      process.env.IVOICE_LLM_MODEL || 'gemini-3.5-flash-lite';
    const thinkingConfig = buildResearchThinkingConfig(geminiModel);
    const response = await withTimeout(
      ai.models.generateContent({
        model: geminiModel,
        contents: `ตรวจสอบว่าไอเดียเกมเสียงนี้มีชื่อสถานที่ องค์กร แบรนด์ คอมมูนิตี้ กิจกรรม เกม หรือสิ่งที่มีอยู่จริงหรือไม่: "${prompt}"
- ถ้ามี ให้ค้นหาข้อมูลจริงจาก Google Search แล้วสรุปข้อเท็จจริงสั้นๆ 3-5 ข้อเป็นภาษาไทย (ไม่เกิน 600 ตัวอักษร) บอกว่าคืออะไร มีกิจกรรม สถานที่/ห้อง/โซน คำศัพท์เฉพาะ หรือจุดเด่นอะไรบ้าง เพื่อนำไปผูกเป็นฉาก เบาะแส และ Easter Egg ในเกมอย่างสร้างสรรค์
- ถ้าเป็นเรื่องแต่งล้วน ไม่มีชื่อเฉพาะในโลกจริง หรือค้นไม่พบข้อมูลที่เชื่อถือได้ ให้ตอบคำว่า NONE เท่านั้น`,
        config: {
          tools: [{ googleSearch: {} }],
          temperature: 0.2,
          maxOutputTokens: 450,
          ...(thinkingConfig ? { thinkingConfig } : {}),
        },
      }),
      RESEARCH_TIMEOUT_MS,
      'Gemini Real-World Grounding'
    );
    const brief = response.text?.trim() ?? '';

    if (!brief || /^NONE\b/i.test(brief) || brief.length < 15) {
      return null;
    }
    return {
      brief: brief.slice(0, 750),
      latencyMs: Date.now() - startedAt,
    };
  } catch (error) {
    if (isRateLimitError(error)) {
      // Cool down search grounding independently so it NEVER pollutes the main Gemini key pool
      searchGroundingCooldownUntil = Date.now() + SEARCH_GROUNDING_COOLDOWN_MS;
    }
    console.warn(
      '[iVoice Generator] Google Search grounding skipped:',
      error instanceof Error ? error.message.slice(0, 200) : error
    );
    return null;
  }
}

function clampInt(
  value: unknown,
  min: number,
  max: number,
  fallback: number
): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function ensureStringLength(
  value: unknown,
  min: number,
  max: number,
  fallback: string
): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (trimmed.length >= min) return trimmed.slice(0, max);
  return fallback.slice(0, max);
}

function normalizeOptions(
  input: string | CustomEpisodeOptions
): CustomEpisodeOptions {
  if (typeof input === 'string') {
    return {
      prompt: input.trim(),
      enableCompanion: true,
      companionName: DEFAULT_COMPANION_NAME,
    };
  }
  const enableCompanion = input.enableCompanion !== false;
  const companionName =
    input.companionName?.trim().slice(0, 80) || DEFAULT_COMPANION_NAME;
  return {
    ...input,
    prompt: input.prompt.trim(),
    customTheme: input.customTheme?.trim().slice(0, 80) || undefined,
    mintName: input.mintName?.trim() || undefined,
    knightName: input.knightName?.trim() || undefined,
    specialRule: input.specialRule?.trim() || undefined,
    startingInventory: input.startingInventory
      ?.map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 6),
    enableCompanion,
    companionName,
  };
}

function buildDefaultCompanionMode(companionName: string) {
  const safeName = companionName.trim().slice(0, 80) || DEFAULT_COMPANION_NAME;
  return {
    enabled: true,
    name: safeName,
    personality:
      'เพื่อนร่วมทางตัวจิ๋วลอยอยู่ข้างๆ ขี้ตกใจ ปากไว ช่างสังเกต ชอบบินไปสอดแนมล่วงหน้าแล้วกลับมารายงานและเตือนภัยให้ผู้เล่น',
    speechStyle: `ภาษาไทยพูดธรรมชาติ เป็นกันเอง แทนตัวเองว่า "${safeName}" เสมอ ห้ามใช้ กู ฉัน หรือ เรา แทนตัวเอง พูดกระชับท่อนละไม่เกิน 2 ประโยคสั้น และคอยชี้จุดสำคัญบนแผนที่`,
  };
}

function buildDefaultSceneMap(params: {
  location: string;
  locationLabel: string;
  ambience: StoryBlueprint['ambience'];
  inventory: string[];
  enableCompanion: boolean;
  companionName: string;
}): z.infer<typeof SceneMapStateSchema> {
  const {
    location,
    locationLabel,
    ambience,
    inventory,
    enableCompanion,
    companionName,
  } = params;
  const startId = location.trim().slice(0, 80) || 'main_room';
  const startLabel = locationLabel.trim().slice(0, 120) || 'จุดเริ่มต้น';

  const nodeTemplates =
    ambience === 'car'
      ? {
          startKind: 'outdoor' as const,
          mid: {
            id: 'roadside_shoulder',
            label: 'ไหล่ทางมืดริมถนน',
            kind: 'outdoor' as const,
            description: 'ขอบถนนที่พอจอดรถและส่องดูรอบคันได้',
          },
          far: {
            id: 'emergency_booth',
            label: 'ตู้โทรศัพท์ฉุกเฉิน',
            kind: 'landmark' as const,
            description: 'ตู้สัญญาณข้างทางที่มีไฟกะพริบอยู่ไกลๆ',
          },
        }
      : ambience === 'condo'
        ? {
            startKind: 'room' as const,
            mid: {
              id: 'upper_corridor',
              label: 'โถงทางเดินชั้นบน',
              kind: 'room' as const,
              description: 'โถงทางเดินเงียบสงัดหน้าห้องพักที่ไฟติดๆ ดับๆ',
            },
            far: {
              id: 'fire_exit',
              label: 'บันไดหนีไฟ',
              kind: 'danger' as const,
              description: 'ประตูเหล็กหนีไฟที่มีเสียงก้องดังมาจากชั้นล่าง',
            },
          }
        : ambience === 'forest'
          ? {
              startKind: 'outdoor' as const,
              mid: {
                id: 'forest_trail',
                label: 'ทางเดินลึกเข้าป่า',
                kind: 'outdoor' as const,
                description: 'เส้นทางดินชื้นที่ทอดยาวเข้าไปในความมืด',
              },
              far: {
                id: 'abandoned_hut',
                label: 'เพิงไม้ร้าง',
                kind: 'landmark' as const,
                description: 'เพิงไม้เก่าที่อาจมีของใช้หรือร่องรอยซ่อนอยู่',
              },
            }
          : {
              startKind: 'room' as const,
              mid: {
                id: 'adjacent_corridor',
                label: 'โถงทางเดินเชื่อมต่อ',
                kind: 'room' as const,
                description: 'โถงทางเดินมืดที่เชื่อมไปยังห้องข้างเคียงและทางออก',
              },
              far: {
                id: 'control_room',
                label: 'ห้องควบคุมระบบ',
                kind: 'landmark' as const,
                description: 'ห้องแผงไฟและอุปกรณ์บันทึกเสียงที่อาจเก็บหลักฐานไว้',
              },
            };

  const midId = nodeTemplates.mid.id === startId ? `${nodeTemplates.mid.id}_next` : nodeTemplates.mid.id;
  const farId =
    nodeTemplates.far.id === startId || nodeTemplates.far.id === midId
      ? `${nodeTemplates.far.id}_far`
      : nodeTemplates.far.id;

  const carriedName = (inventory[0] || 'ไฟฉายขนาดเล็ก').trim().slice(0, 120);
  const spottedName = 'เครื่องบันทึกเสียงหลักฐาน';

  return {
    currentNodeId: startId,
    nodes: [
      {
        id: startId,
        label: startLabel,
        kind: nodeTemplates.startKind,
        status: 'visited',
        gridX: 0,
        gridY: 0,
        description: 'จุดเริ่มต้นของเหตุการณ์คืนนี้',
      },
      {
        id: midId,
        label: nodeTemplates.mid.label,
        kind: nodeTemplates.mid.kind,
        status: 'hinted',
        gridX: 0,
        gridY: -1,
        description: nodeTemplates.mid.description,
      },
      {
        id: farId,
        label: nodeTemplates.far.label,
        kind: nodeTemplates.far.kind,
        status: 'hinted',
        gridX: 1,
        gridY: -1,
        description: nodeTemplates.far.description,
      },
    ],
    edges: [
      { from: startId, to: midId },
      { from: midId, to: farId },
    ],
    items: [
      {
        id: 'item_start_1',
        name: carriedName,
        nodeId: startId,
        status: 'carried',
        hint: 'พกติดตัวไว้ใช้สำรวจและเอาตัวรอด',
      },
      {
        id: 'item_spotted_1',
        name: spottedName,
        nodeId: midId,
        status: 'spotted',
        hint: `สังเกตเห็นร่องรอยอยู่แถว${nodeTemplates.mid.label}`,
      },
    ],
    scoutNodeId: midId,
    scoutNote: enableCompanion
      ? `${companionName}บินโฉบไปสอดแนมที่${nodeTemplates.mid.label}แล้ว — เห็นทางเชื่อมต่อไปยัง${nodeTemplates.far.label}`.slice(
          0,
          240
        )
      : `มองเห็นทางเชื่อมต่อไปยัง${nodeTemplates.mid.label}และ${nodeTemplates.far.label}`.slice(
          0,
          240
        ),
  };
}

function findFreeGridCoordinate(
  preferredX: number,
  preferredY: number,
  usedCoords: Set<string>
): { gridX: number; gridY: number } {
  const startKey = `${preferredX},${preferredY}`;
  if (!usedCoords.has(startKey)) {
    usedCoords.add(startKey);
    return { gridX: preferredX, gridY: preferredY };
  }
  const offsets: Array<[number, number]> = [
    [0, -1],
    [1, 0],
    [-1, 0],
    [0, 1],
    [1, -1],
    [-1, -1],
    [1, 1],
    [-1, 1],
    [0, -2],
    [2, 0],
    [-2, 0],
    [0, 2],
    [2, -1],
    [-2, -1],
    [1, -2],
    [-1, -2],
  ];
  for (const [dx, dy] of offsets) {
    const cx = preferredX + dx;
    const cy = preferredY + dy;
    const key = `${cx},${cy}`;
    if (!usedCoords.has(key)) {
      usedCoords.add(key);
      return { gridX: cx, gridY: cy };
    }
  }
  for (let radius = 3; radius <= 20; radius++) {
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dy = -radius; dy <= radius; dy++) {
        const cx = preferredX + dx;
        const cy = preferredY + dy;
        const key = `${cx},${cy}`;
        if (!usedCoords.has(key)) {
          usedCoords.add(key);
          return { gridX: cx, gridY: cy };
        }
      }
    }
  }
  const fallbackKey = `${preferredX + 99},${preferredY}`;
  usedCoords.add(fallbackKey);
  return { gridX: preferredX + 99, gridY: preferredY };
}

function ensureDistributedSpottedItems(
  items: z.infer<typeof SceneMapStateSchema>['items'],
  nodes: z.infer<typeof SceneMapStateSchema>['nodes'],
  currentNodeId: string,
  questContext?: { keyClues?: string[]; goal?: string }
): z.infer<typeof SceneMapStateSchema>['items'] {
  const nonStartNodes = nodes.filter((n) => n.id !== currentNodeId);
  if (nodes.length < 3 || nonStartNodes.length === 0) {
    return items;
  }

  const result = [...items];
  const seenItemIds = new Set(result.map((it) => it.id));
  const usedNames = new Set(result.map((it) => it.name.trim().toLowerCase()));
  const usedSpottedNodes = new Set(
    result
      .filter((it) => it.status === 'spotted' && it.nodeId !== currentNodeId)
      .map((it) => it.nodeId)
  );

  const targetSpottedCount = Math.min(3, Math.max(2, nonStartNodes.length));
  const availableNodes = nonStartNodes.filter((n) => !usedSpottedNodes.has(n.id));
  const candidateNames = [
    ...(questContext?.keyClues ?? [])
      .map((c) => c.trim().slice(0, 80))
      .filter(Boolean),
    ...(questContext?.goal?.trim()
      ? [`หลักฐานสำคัญ: ${questContext.goal.trim().slice(0, 64)}`]
      : []),
  ];

  while (
    usedSpottedNodes.size < targetSpottedCount &&
    availableNodes.length > 0 &&
    result.length < 8
  ) {
    const targetNode = availableNodes.shift()!;
    const pool = [...candidateNames, `เบาะแสสำคัญที่${targetNode.label}`];
    const pickedName =
      pool.find((name) => name.length > 0 && !usedNames.has(name.toLowerCase())) ??
      `เบาะแสที่${targetNode.label}`;
    const trimmedName = pickedName.trim().slice(0, 120);

    let nextIdx = result.length + 1;
    let id = `quest_item_${nextIdx}`;
    while (seenItemIds.has(id)) {
      nextIdx += 1;
      id = `quest_item_${nextIdx}`;
    }

    seenItemIds.add(id);
    usedNames.add(trimmedName.toLowerCase());
    usedSpottedNodes.add(targetNode.id);
    result.push({
      id,
      name: trimmedName,
      nodeId: targetNode.id,
      status: 'spotted',
      hint: `สำรวจได้ที่${targetNode.label}`.slice(0, 240),
    });
  }

  return result;
}

function sanitizeSceneMap(
  rawSceneMap: unknown,
  fallbackSceneMap: z.infer<typeof SceneMapStateSchema>,
  enableCompanion: boolean,
  companionName: string,
  questContext?: { keyClues?: string[]; goal?: string }
): z.infer<typeof SceneMapStateSchema> {
  if (!rawSceneMap || typeof rawSceneMap !== 'object') {
    const distributedFallbackItems = ensureDistributedSpottedItems(
      fallbackSceneMap.items,
      fallbackSceneMap.nodes,
      fallbackSceneMap.currentNodeId,
      questContext
    );
    return distributedFallbackItems === fallbackSceneMap.items
      ? fallbackSceneMap
      : { ...fallbackSceneMap, items: distributedFallbackItems };
  }
  const src = rawSceneMap as Record<string, unknown>;
  const usedCoords = new Set<string>();
  const seenNodeIds = new Set<string>();
  const nodes: z.infer<typeof SceneMapStateSchema>['nodes'] = [];

  if (Array.isArray(src.nodes)) {
    for (let i = 0; i < src.nodes.length && nodes.length < 16; i++) {
      const rawNode = src.nodes[i];
      if (!rawNode || typeof rawNode !== 'object') continue;
      const n = rawNode as Record<string, unknown>;
      const rawId = typeof n.id === 'string' ? n.id.trim().slice(0, 80) : '';
      const id = rawId && !seenNodeIds.has(rawId) ? rawId : `node_${nodes.length + 1}`;
      if (seenNodeIds.has(id)) continue;
      seenNodeIds.add(id);

      const kindCheck = MapNodeKindSchema.safeParse(n.kind);
      const statusCheck = MapNodeStatusSchema.safeParse(n.status);
      const prefX = clampInt(n.gridX, -10, 10, nodes.length === 0 ? 0 : nodes.length);
      const prefY = clampInt(n.gridY, -10, 10, nodes.length === 0 ? 0 : -1);
      const { gridX, gridY } = findFreeGridCoordinate(prefX, prefY, usedCoords);

      const label = ensureStringLength(n.label, 1, 120, `จุดที่ ${nodes.length + 1}`);
      const description =
        typeof n.description === 'string' && n.description.trim()
          ? n.description.trim().slice(0, 300)
          : undefined;
      const imageKey =
        typeof n.imageKey === 'string' && n.imageKey.trim()
          ? n.imageKey.trim().slice(0, 120)
          : undefined;

      nodes.push({
        id,
        label,
        kind: kindCheck.success ? kindCheck.data : 'room',
        status: statusCheck.success ? statusCheck.data : nodes.length === 0 ? 'visited' : 'hinted',
        gridX,
        gridY,
        ...(imageKey ? { imageKey } : {}),
        ...(description ? { description } : {}),
      });
    }
  }

  // Ensure at least 2 nodes by supplementing from fallbackSceneMap
  for (const fbNode of fallbackSceneMap.nodes) {
    if (nodes.length >= 2) break;
    const candidateId = seenNodeIds.has(fbNode.id) ? `${fbNode.id}_${nodes.length + 1}` : fbNode.id;
    seenNodeIds.add(candidateId);
    const { gridX, gridY } = findFreeGridCoordinate(fbNode.gridX, fbNode.gridY, usedCoords);
    nodes.push({
      ...fbNode,
      id: candidateId,
      gridX,
      gridY,
      status: nodes.length === 0 ? 'visited' : fbNode.status,
    });
  }

  const nodeIdSet = new Set(nodes.map((n) => n.id));
  const rawCurrent =
    typeof src.currentNodeId === 'string' ? src.currentNodeId.trim() : '';
  const currentNodeId = nodeIdSet.has(rawCurrent) ? rawCurrent : nodes[0].id;
  const currentNode = nodes.find((n) => n.id === currentNodeId);
  if (currentNode) {
    currentNode.status = 'visited';
  }

  // Repair edges: keep valid edges between distinct existing nodes and ensure connectivity
  const edgeKeys = new Set<string>();
  const edges: z.infer<typeof SceneMapStateSchema>['edges'] = [];
  if (Array.isArray(src.edges)) {
    for (const rawEdge of src.edges) {
      if (!rawEdge || typeof rawEdge !== 'object') continue;
      const e = rawEdge as Record<string, unknown>;
      const from = typeof e.from === 'string' ? e.from.trim() : '';
      const to = typeof e.to === 'string' ? e.to.trim() : '';
      if (!from || !to || from === to) continue;
      if (!nodeIdSet.has(from) || !nodeIdSet.has(to)) continue;
      const canonical = [from, to].sort().join('::');
      if (edgeKeys.has(canonical)) continue;
      edgeKeys.add(canonical);
      edges.push({
        from,
        to,
        ...(typeof e.blocked === 'boolean' ? { blocked: e.blocked } : {}),
      });
    }
  }

  // BFS from currentNodeId to guarantee all nodes are connected
  const adjacency = new Map<string, Set<string>>();
  for (const id of nodeIdSet) adjacency.set(id, new Set());
  for (const e of edges) {
    adjacency.get(e.from)?.add(e.to);
    adjacency.get(e.to)?.add(e.from);
  }
  const reachable = new Set<string>([currentNodeId]);
  const queue = [currentNodeId];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const next of adjacency.get(curr) ?? []) {
      if (!reachable.has(next)) {
        reachable.add(next);
        queue.push(next);
      }
    }
  }
  let anchorId = currentNodeId;
  for (const node of nodes) {
    if (!reachable.has(node.id)) {
      const canonical = [anchorId, node.id].sort().join('::');
      if (!edgeKeys.has(canonical)) {
        edgeKeys.add(canonical);
        edges.push({ from: anchorId, to: node.id });
      }
      reachable.add(node.id);
      anchorId = node.id;
    }
  }

  // Repair tactical items (at least 1 item)
  const seenItemIds = new Set<string>();
  const items: z.infer<typeof SceneMapStateSchema>['items'] = [];
  if (Array.isArray(src.items)) {
    for (let i = 0; i < src.items.length && items.length < 8; i++) {
      const rawItem = src.items[i];
      if (!rawItem || typeof rawItem !== 'object') continue;
      const it = rawItem as Record<string, unknown>;
      const name = typeof it.name === 'string' ? it.name.trim().slice(0, 120) : '';
      if (!name) continue;
      const rawId = typeof it.id === 'string' ? it.id.trim().slice(0, 80) : '';
      const id = rawId && !seenItemIds.has(rawId) ? rawId : `item_${items.length + 1}`;
      if (seenItemIds.has(id)) continue;
      seenItemIds.add(id);
      const rawNodeId = typeof it.nodeId === 'string' ? it.nodeId.trim() : '';
      const nodeId = nodeIdSet.has(rawNodeId) ? rawNodeId : currentNodeId;
      const statusCheck = MapItemStatusSchema.safeParse(it.status);
      const hint =
        typeof it.hint === 'string' && it.hint.trim()
          ? it.hint.trim().slice(0, 240)
          : undefined;
      items.push({
        id,
        name,
        nodeId,
        status: statusCheck.success ? statusCheck.data : 'spotted',
        ...(hint ? { hint } : {}),
      });
    }
  }
  const baseItems =
    items.length > 0
      ? items
      : fallbackSceneMap.items.map((item, idx) => ({
          ...item,
          nodeId: idx === 0 ? currentNodeId : (nodes[1]?.id ?? currentNodeId),
        }));
  const finalItems = ensureDistributedSpottedItems(
    baseItems,
    nodes,
    currentNodeId,
    questContext
  );

  const rawThreat =
    typeof src.threatNodeId === 'string' ? src.threatNodeId.trim() : '';
  const threatNodeId = nodeIdSet.has(rawThreat) ? rawThreat : undefined;

  const rawScout =
    typeof src.scoutNodeId === 'string' ? src.scoutNodeId.trim() : '';
  const defaultScoutNode = nodes.find((n) => n.id !== currentNodeId) ?? nodes[0];
  const scoutNodeId = nodeIdSet.has(rawScout) ? rawScout : defaultScoutNode.id;
  const scoutNode = nodes.find((n) => n.id === scoutNodeId) ?? defaultScoutNode;
  const scoutNote =
    typeof src.scoutNote === 'string' && src.scoutNote.trim()
      ? src.scoutNote.trim().slice(0, 240)
      : (enableCompanion
          ? `${companionName}บินโฉบไปสอดแนมที่${scoutNode.label}แล้ว — พบเส้นทางไปต่อ`
          : `มองเห็นทางเชื่อมต่อไปยัง${scoutNode.label}`
        ).slice(0, 240);

  const repaired: z.infer<typeof SceneMapStateSchema> = {
    currentNodeId,
    nodes,
    edges,
    items: finalItems,
    ...(threatNodeId ? { threatNodeId } : {}),
    scoutNodeId,
    scoutNote,
  };

  const checked = SceneMapStateSchema.safeParse(repaired);
  return checked.success ? checked.data : fallbackSceneMap;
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

function buildGeneratorPrompt(
  options: CustomEpisodeOptions,
  realWorldBrief?: string | null
): string {
  const storyDesignRules = getStoryDesignRulesPrompt();
  const durationMinutes = options.durationMinutes ?? 15;
  const endMinuteStr = String(durationMinutes).padStart(2, '0');
  const enableCompanion = options.enableCompanion !== false;
  const companionName = options.companionName?.trim() || DEFAULT_COMPANION_NAME;
  const isHorrorMode = isHorrorEpisodeMode(options);
  const customConstraints: string[] = [];
  if (options.theme) {
    customConstraints.push(`- ธีมที่ผู้เล่นเลือก (ต้องใช้ค่านี้): '${options.theme}'`);
  }
  if (options.customTheme) {
    customConstraints.push(
      `- แนวเรื่องที่ผู้เล่นระบุเอง (ต้องยึดแนวนี้เป็นหลัก): "${options.customTheme}"`
    );
  }
  customConstraints.push(
    isHorrorMode
      ? `- ความยาวตอน: ${durationMinutes} นาที (initialWorldState.minutesLeft = ${durationMinutes}, เส้นตาย 01:00 -> 01:${endMinuteStr} น.)`
      : `- ความยาวตอน: ${durationMinutes} นาที (initialWorldState.minutesLeft = ${durationMinutes}, กำหนดเวลาเริ่มต้นให้เข้ากับฉาก ไม่ต้องบังคับตีหนึ่ง)`
  );
  if (enableCompanion) {
    customConstraints.push(
      `- โหมดเพื่อนร่วมทาง + แผนที่เรียลไทม์: เปิดใช้งาน — ชื่อคู่หูนำทาง "${companionName}" (ต้องใส่ companionMode: { enabled: true, name: "${companionName}", personality, speechStyle } และให้ cast.narrator เป็น "${companionName}" ที่คอยสอดแนมล่วงหน้า)`
    );
  } else {
    customConstraints.push(
      '- โหมดเพื่อนร่วมทาง: ปิดใช้งาน (ไม่ต้องใส่ companionMode ให้ cast.narrator เป็นผู้บรรยายปกติ)'
    );
  }
  if (options.mintName) {
    customConstraints.push(`- ชื่อตัวละครคู่หู (cast.mint.name): "${options.mintName}"`);
  }
  if (options.knightName) {
    customConstraints.push(`- ชื่อบุคคลที่สาม (cast.knight.name): "${options.knightName}"`);
  }
  if (options.startingInventory && options.startingInventory.length > 0) {
    customConstraints.push(`- ของติดตัวเริ่มต้น (ต้องมีใน initialWorldState.inventory): ${options.startingInventory.join(', ')}`);
  }
  if (options.specialRule) {
    customConstraints.push(`- กฎพิเศษที่ผู้เล่นต้องการ (ต้องใส่ใน specialRules): "${options.specialRule}"`);
  }
  const constraintsBlock = `\nเงื่อนไขเพิ่มเติมจากผู้เล่น:\n${customConstraints.join('\n')}\n`;
  const groundedBlock = realWorldBrief
    ? `\nข้อมูลโลกจริงจากการค้นหา (นำรายละเอียด กิจกรรม สถานที่/โซน คำศัพท์เฉพาะ และ Easter Egg จริงด้านล่างมาดัดแปลงเข้ากับฉาก ตัวละคร เบาะแส และชื่อห้องบนแผนที่อย่างสร้างสรรค์ ห้ามแต่งหลุดบริบทของสถานที่/องค์กรจริง):\n${realWorldBrief}\n`
    : '';

  if (!isHorrorMode) {
    return `คุณคือผู้สร้างบทเกมเสียงภาษาไทยแบบโต้ตอบสุดสร้างสรรค์ (Project iVoice — โหมดสร้างเรื่องอิสระ: ต่างโลก แฟนตาซี แอ็กชันโชเน็น ไซไฟ รักวุ่น ดราม่า ชีวิตประจำวัน แนวกาวปั่นสุดขีดสไตล์ Roblox/มีม หรือแนวเฉพาะที่ผู้เล่นแต่งเอง)
จงสร้าง StoryBlueprint ที่สนุก เฮฮา มันส์ หรืออินจัดตามไอเดียของผู้เล่นที่ส่งมาในข้อความผู้ใช้โดยตรง (ห้ามยัดเยียดความสยองขวัญ ผี หรือเวลาตีหนึ่งถ้าผู้เล่นไม่ได้ขอ)
${constraintsBlock}${groundedBlock}
ข้อกำหนดสำคัญ (ต้องตรงตาม JSON schema ทุกช่อง):
1. theme: เลือก 1 ธีมที่ตรงไอเดียที่สุด ('fantasy-isekai' | 'action-shonen' | 'sci-fi-cyberpunk' | 'romcom-drama' | 'slice-of-life' | 'chaos-meme' | 'custom' | 'panic-comedy' | 'mystery' | 'social-thriller' | 'classic-horror' | 'psychological-horror') — หากผู้เล่นระบุธีมไว้ด้านบนให้ใช้ธีมนั้นตรงๆ
2. goal & deadline: กำหนด **Quest หลักที่ท้าทายและชัดเจน** (เช่น "กู้ระเบิดเวลาในห้องแล็บภายใน 5 นาที", "รวบรวมวัตถุดิบสูตรลับ 3 อย่างจาก 3 โซนก่อนออดเลิกเรียน", "ปิดประตูมิติบนยอดหอคอยก่อนจอมมารตื่น") ให้ผู้เล่นเข้าใจทันทีตั้งแต่เทิร์น 1 และกรอบเวลาที่เข้ากับเรื่อง (ไม่จำเป็นต้องเป็นตีหนึ่ง ใช้เวลาที่เหมาะกับฉาก เช่น 08:30, 14:00, เย็นวันงาน ฯลฯ)
3. containment & specialRules: ระบุเหตุผลที่สถานการณ์นี้กำลังสนุก/ป่วน/ห้ามพลาด และกฎพิเศษหรือกิมมิคฮาๆ/แฟนตาซี 2-3 ข้อ
4. keyClues: สิ่งสำคัญ/ความลับ/เงื่อนงำหรือจุดหักมุม 3-4 ข้อที่ผู้เล่นจะค้นพบหรือปลดล็อกระหว่างเล่น
5. cast ต้องมีครบ 4 คีย์คือ narrator, mint, knight, tape (แต่ละตัวมี id ตรงกับคีย์, gender เป็น 'male' หรือ 'female', voiceName เป็น 'Charon' | 'Aoede' | 'Fenrir' | 'Kore', register และ dspProfile ที่เข้ากับบทบาท — ใช้ dspProfile: 'room_human' เป็นหลัก):
   - narrator: ${enableCompanion ? `คู่หูนำทาง "${companionName}" ตัวจิ๋วสุดแสบที่คอยคุยเล่นและสอดแนม (female, Aoede, register: 'peer', dspProfile: 'room_human')` : `ผู้บรรยายสุดอินที่เล่าเรื่องตามโทนของแนวนี้ (male, Charon, register: 'narrator', dspProfile: 'room_human')`}
   - mint: ตัวละครหลักที่ร่วมซีนกับผู้เล่น — เช่น เพื่อนซี้สุดกาว นางเอก/รุ่นพี่ จอมเวท หรือคู่หูต่างโลก (female, Aoede)
   - knight: บุคคลที่สามตัวชงสถานการณ์ — เช่น คู่แข่ง หัวหน้ากิลด์ อาจารย์ บอสสุดเบียว หรือ NPC สุดปั่น (male, Fenrir)
   - tape: เสียงระบบ/ประกาศ/ข้อความ — เช่น เสียงระบบต่างโลก (System AI), แชทกลุ่ม, ประกาศโรงเรียน หรือเสียงสวรรค์ (female, Kore)
6. ambience: ใช้ 'silent' สำหรับแนวที่ไม่ใช่สยองขวัญ (หรือ 'room'/'car'/'condo'/'forest' เฉพาะถ้าฉากต้องการเสียงฝน/ป่าจริงๆ)
7. initialWorldState:
   - minutesLeft: ${durationMinutes}
   - tapeState: 'stopped'
   - doorState: 'forced_open'
   - lightsOn: true
   - inventory: ของติดตัวสนุกๆ หรือเข้ากับธีม 2-4 ชิ้นที่เอาไปใช้แก้สถานการณ์หรือปั่นเรื่องได้จริง
   - activeThreads: ปมหรือเป้าหมายเริ่มต้น 2-3 ข้อ (ข้อแรกขึ้นต้นด้วย "เป้าหมาย: ...")
   - sceneMap: แผนที่เรียลไทม์เริ่มต้น **4–5 โหนดที่เชื่อมถึงกัน** (จุดที่ 1..5 เช่น จุดเริ่มต้น, โซนหาของ, ด่านอุปสรรค, จุดไคลแมกซ์) ให้ผู้เล่นวางแผนเดินทางหรือแยกกันสำรวจเป็นจุดๆ ได้จริง (currentNodeId ตรงกับ initialWorldState.location, พิกัด gridX/gridY จำนวนเต็มไม่ซ้ำกัน, มี edges ต่อครบ, items 1-2 ชิ้น, scoutNodeId และ scoutNote)
8. beats: 5 ช่วงเหตุการณ์ (beat 1..5) พร้อม clockTime ที่เดินไปข้างหน้า
9. endings: 4 ฉากจบสนุกๆ ที่แตกต่างกัน (True/Epic Ending, Chaotic/Meme Ending, Plot Twist Ending, Fail/Comedy Ending)
10. truthSheet: ข้อมูลเบื้องหลังโลก/ความลับตัวละคร 5-8 ข้อเพื่อให้เรื่องต่อกันเนียนไม่หลุดคอนเซปต์
11. openingSegments: 3 ท่อนสั้นๆ เปิดเรื่องทันทีให้สนุกและเข้าใจง่าย (พูดเป็นภาษาพูดคนไทยจริง กระชับ เป็นธรรมชาติ ห้ามเปิดแบบพิธีกรรายการวิทยุ "ยินดีต้อนรับสู่..." ห้ามเรียกผู้เล่นว่า "คุณผู้ชม" หรือ "คุณผู้ฟัง" ห้ามใช้ภาษาแปลแข็งๆ "กรุณารีบ..." ห้ามใส่แท็ก [...] ใน text หรือ deliveryNote และใส่แท็ก ElevenLabs ที่รองรับได้เฉพาะใน spokenText):
   - ปรับ \`deliveryNote\`, \`mood\`, และแท็กการพากย์ใน \`spokenText\` ให้ตรงกับแนวเรื่องสุดขีด:
     * แนวกาว/ฮา/ปั่น (\`chaos-meme\`, \`panic-comedy\`): พากย์สนุก ปั่น เป็นธรรมชาติแบบคนไทยคุยกันจริง (ถ้าจังหวะเจอบอสหรือฉากมันชง จะหยอดฟีลมีมอนิเมะ/มีมไทยที่เข้ากับตัวละครแบบเนียนๆ ก็ได้ แต่ห้ามฝืนยัดถ้าไม่เข้า) ใช้ \`[laughs]\`, \`[giggles]\`, \`[excited]\`, \`[shouts]\`, \`[sarcastic]\`, \`[gasps]\` (ห้ามใช้ \`[whispers]\` หรือทำเสียงช้าหลอน!)
     * แนวแอ็กชัน/ต่างโลก (\`action-shonen\`, \`fantasy-isekai\`): พากย์มันส์ ดุดัน มีพลังสไตล์อนิเมะ (หยอดอารมณ์คำคมอนิเมะให้เข้ากับบอสหรือฉากได้แบบเป็นธรรมชาติ ไม่ต้องฝืนยัด) ใช้ \`[excited]\`, \`[shouts]\`, \`[gasps]\`
     * แนวรักวุ่น/ชีวิตประจำวัน (\`romcom-drama\`, \`slice-of-life\`): พากย์สดใส ขี้เล่น แซวกัน หรือซึ้งตามอารมณ์ ใช้ \`[giggles]\`, \`[chuckles]\`, \`[sighs]\`, \`[nervous]\`
     * แนวระบุเอง (\`custom\`): ปรับน้ำเสียงและแท็กพากย์ให้เข้ากับแนวเรื่องที่ผู้เล่นระบุอย่างมีสีสัน
12. openingChoices: 3 ตัวเลือกสนุกๆ ที่ชวนให้ผู้เล่นอยากลองกดหรือพูดต่อยอดเอง (ห้ามใส่รหัสโหนดอย่าง (node_1) ในตัวเลือก)

ตอบเป็น JSON เท่านั้น`;
  }

  return `คุณคือผู้สร้างบทเกมเสียงภาษาไทยแบบโต้ตอบได้ (Project iVoice — รองรับทั้งระทึกขวัญ สืบสวน จับผิดคนในกลุ่ม สยองขวัญ และปั่นประสาทชุลมุน)
จงสร้าง StoryBlueprint ที่เล่นได้ทันทีจากไอเดียของผู้เล่นที่ส่งมาในข้อความผู้ใช้
${constraintsBlock}${groundedBlock}
${storyDesignRules}

ข้อกำหนดสำคัญ (ต้องตรงตาม JSON schema ทุกช่อง):
1. theme: เลือก 1 ธีมหลักให้ชัด ('classic-horror' | 'psychological-horror' | 'mystery' | 'social-thriller' | 'panic-comedy') — หากผู้เล่นระบุธีมไว้ด้านบนให้ใช้ธีมนั้นตรงๆ; หากไอเดียเกี่ยวกับฆาตกรรมในกลุ่ม ปล้นแผนพัง หรือจับผิดคนโกหกให้เลือก 'social-thriller' (ห้ามใส่ผี), หากเกี่ยวกับแก๊งล่าท้าผี/ความโลภ/หักหลังชุลมุนให้เลือก 'panic-comedy'
2. goal & deadline: กำหนดเป้าหมายหลักที่ผู้เล่นเข้าใจตั้งแต่เทิร์น 1 และเส้นตาย ${durationMinutes} นาทีให้ชัด
3. containment & specialRules: ระบุเหตุผลที่ยังหนีออกไปง่ายๆ ไม่ได้ และกฎพิเศษ/ราคาของการกระทำเสี่ยง 2-3 ข้อ
4. keyClues: เบาะแสหลัก 3-4 ชิ้นที่หาได้จากการซักถามหรือสำรวจจริง (ห้ามเฉลยตรงๆ ตั้งแต่ต้น)
5. cast ต้องมีครบ 4 คีย์คือ narrator, mint, knight, tape (แต่ละตัวมี id ตรงกับคีย์, gender เป็น 'male' หรือ 'female', voiceName เป็น 'Charon' | 'Aoede' | 'Fenrir' | 'Kore', พร้อม register และ dspProfile ที่เข้ากับบทบาท):
   - narrator: ผู้บรรยายมุมมองบุคคลที่ 1 (male, Charon, register: 'narrator', dspProfile: 'room_human')
   - mint: ตัวละครหลักที่อยู่ร่วมเหตุการณ์กับผู้เล่น — ออกแบบบุคลิกให้หลากหลายตามเรื่อง เช่น เพื่อนร่วมงานที่ใจเย็นเกินเหตุ พี่น้อง คนแปลกหน้า หรือผู้ร่วมชะตากรรม (female, Aoede)
   - knight: บุคคลที่สามที่มีบทบาทสำคัญในฉากหรือภายนอก — ไม่จำเป็นต้องเป็นสายโทรเข้าเสมอไป อาจเป็นเจ้าหน้าที่ ช่างอาคาร ยาม หรือพยานในพื้นที่ (male, Fenrir)
   - tape: แหล่งเสียง/หลักฐานเสียงในเรื่อง — ปรับให้ตรงบริบท เช่น เครื่องบันทึกเสียง วิทยุ อินเตอร์คอม ระบบประกาศ ลำโพงกล้องวงจรปิด หรือข้อความฝากเสียง (female, Kore)
6. ambience: เลือก 'car' (ในรถ/บนถนน), 'condo' (คอนโด/อพาร์ตเมนต์/อาคารพักอาศัย), หรือ 'room' (ห้องเรียน/โรงพยาบาล/ลิฟต์/อาคารปิด)
7. initialWorldState:
   - minutesLeft: ${durationMinutes}
   - tapeState: 'playing' | 'stopped'
   - doorState: 'locked' | 'forced_open' | 'barricaded'
   - lightsOn: true หรือ false ตามฉาก
   - inventory: ของติดตัวสมจริง 2-4 ชิ้นที่นำไปใช้แก้ปัญหาหรือเอาตัวรอดได้จริง
   - activeThreads: ปมเริ่มต้น 2-3 ข้อ (ข้อแรกต้องขึ้นต้นด้วย "เป้าหมาย: ..." ให้ชัดเจน)
   - sceneMap: แผนที่เรียลไทม์เริ่มต้นที่สมบูรณ์
     * currentNodeId ต้องตรงกับ initialWorldState.location
     * nodes: 3-4 โหนดที่เชื่อมถึงกัน มีพิกัด gridX, gridY เป็นจำนวนเต็มไม่ซ้ำกัน (เช่น (0,0), (0,-1), (1,-1), (0,-2)) โหนดเริ่มต้นเป็น status: 'visited' โหนดถัดไปเป็น 'hinted' หรือ 'discovered'
     * edges: เชื่อมโหนดทั้งหมดให้ต่อกันครบ
     * items: ไอเทมสำคัญ 1-2 ชิ้น (status: 'carried' หรือ 'spotted')
     * scoutNodeId และ scoutNote: ระบุโหนดที่${enableCompanion ? companionName + 'บินไปสอดแนมล่วงหน้า' : 'มองเห็นเป็นจุดหมายถัดไป'}พร้อมโน้ตสั้นๆ
8. beats: 5 ช่วงเวลา (beat 1..5) พร้อม clockTime ที่เดินไปข้างหน้า (เช่น 01:00 -> 01:${endMinuteStr})
9. endings: 4 ฉากจบครบ 4 แบบ (True Ending, Survival Ending, Dark Twist, Bad Ending) ที่มี id, title, conditionSummary ชัดเจน
10. truthSheet: ความจริง 5-8 ข้อที่ห้ามขัดแย้ง (ระบุต้นตอเหตุการณ์ ผู้ก่อเหตุ/ความลับของแต่ละตัวละคร วัตถุสำคัญ และวิธีคลี่คลายชัดเจน)
11. openingSegments: 3 ท่อนสั้นๆ สไตล์ Fears to Fathom (1st-person Grounded Intro) เพื่อไม่ให้ผู้เล่นงง:
   - ท่อน 1 (narrator, mood: 'calm'): บอกชัดใน 1-2 ประโยคว่า "คุณคือใคร อยู่กับใคร ที่ไหน และมาทำภารกิจปกติอะไรคืนนี้"
   - ท่อน 2 (mint, mood: 'tense'): ตัวละครคุยกับ "คุณ" ตรงๆ จากเรื่องปกติแล้วเริ่มสะดุดกับความผิดปกติแรกเล็กๆ พร้อมถามความเห็นคุณ
   - ท่อน 3 (tape หรือ knight, mood: 'eerie'): สัญญาณหรือเสียงปริศนาแรกสั้นๆ (ยังไม่เฉลยจุดหักมุมเต็มตัว)
   แยก text (ซับไตเติลสะอาด ห้ามมีแท็ก [...]) และ spokenText (คงคำพูดเดียวกับ text แต่ใส่แท็ก ElevenLabs เช่น [whispers], [nervous], [pauses], ... ห้ามใช้ <break>)
12. openingChoices: 3 ตัวเลือกสั้นๆ ที่เป็นธรรมชาติ ไม่ใบ้เฉลย และสมจริงสำหรับเริ่มโต้ตอบ

ตอบเป็น JSON เท่านั้น`;
}

function cleanShortTitle(userPrompt: string): string {
  const cleaned = userPrompt.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= 48) return cleaned || 'ค่ำคืนปริศนาหลังตีหนึ่ง';
  const cut = cleaned.slice(0, 48);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace >= 20 ? cut.slice(0, lastSpace) : cut).trim();
}

function dedupeSpecialRules(rules: string[], customRule?: string): string[] {
  const custom = customRule?.trim().slice(0, 300);
  const customLower = custom?.toLowerCase();
  const seen = new Set<string>();
  const result: string[] = [];

  const addRule = (rule: string) => {
    const trimmed = rule.trim().slice(0, 300);
    if (trimmed.length < 4) return;
    const lower = trimmed.toLowerCase();
    if (seen.has(lower)) return;
    if (
      customLower &&
      result.some((existing) => {
        const exLower = existing.toLowerCase();
        return (
          (exLower.includes(customLower) || customLower.includes(exLower)) &&
          (lower.includes(customLower) || customLower.includes(lower))
        );
      })
    ) {
      return;
    }
    seen.add(lower);
    result.push(trimmed);
  };

  if (custom) {
    const hasContaining = rules.some((r) =>
      r.trim().toLowerCase().includes(customLower!)
    );
    if (!hasContaining) {
      addRule(custom);
    }
  }
  for (const r of rules) {
    addRule(r);
  }
  return result;
}

function sanitizeActiveThreads(
  threads: string[],
  replacements: { mintName: string; knightName: string; companionName?: string }
): string[] {
  const mintReplacement =
    replacements.mintName && !/^mint$/i.test(replacements.mintName.trim())
      ? replacements.mintName.trim()
      : replacements.companionName || 'เพื่อนร่วมทาง';
  const knightReplacement =
    replacements.knightName && !/^knight$/i.test(replacements.knightName.trim())
      ? replacements.knightName.trim()
      : 'ผู้ติดต่อ';

  return threads
    .map((t) =>
      t
        .replace(/\bMint\b/gi, mintReplacement)
        .replace(/\bKnight\b/gi, knightReplacement)
        .replace(/มิ้นต์/g, mintReplacement)
        .replace(/ไนท์/g, knightReplacement)
        .trim()
        .slice(0, 200)
    )
    .filter((t) => t.length > 0);
}

export function buildFallbackCustomBlueprint(
  id: string,
  input: string | CustomEpisodeOptions
): StoryBlueprint {
  const options = normalizeOptions(input);
  const userPrompt = options.prompt;
  const durationMinutes = options.durationMinutes ?? 15;
  const endMinuteStr = String(durationMinutes).padStart(2, '0');
  const enableCompanion = options.enableCompanion !== false;
  const companionName = options.companionName || DEFAULT_COMPANION_NAME;
  const mintName = options.mintName || 'มิน';
  const knightName = options.knightName || 'ก้อง';
  const isCasual = !isHorrorEpisodeMode(options);
  const isCar = !isCasual && /รถ|ทางด่วน|ขับ|ถนน/.test(userPrompt);
  const isCondo =
    !isCasual && /คอนโด|หอพัก|ห้องพัก|อพาร์ตเมนต์|โรงแรม/.test(userPrompt);
  const ambience: StoryBlueprint['ambience'] = isCasual
    ? 'silent'
    : isCar
      ? 'car'
      : isCondo
        ? 'condo'
        : 'room';
  const safeTitle = cleanShortTitle(userPrompt);
  const locationId = isCasual
    ? 'main_plaza'
    : isCar
      ? 'car_cabin'
      : 'main_room';
  const locationLabel = isCasual
    ? 'ลานกิจกรรมหลัก · จุดเริ่มต้นเรื่องราว'
    : isCar
      ? 'ห้องโดยสารรถ · ถนนสายเปลี่ยว'
      : isCondo
        ? 'ห้องพักชั้นบน · กลางดึก'
        : 'จุดเกิดเหตุหลัก · อาคารปิดตาย';

  const goalText = isCasual
    ? `พิชิตภารกิจของ "${safeTitle}" และสร้างฉากจบสุดปังให้สำเร็จก่อนหมดเวลา ${durationMinutes} นาที`
    : `เปิดโปงความจริงเบื้องหลังเหตุการณ์คืนนี้และหาทางออกจาก${locationLabel}ให้ปลอดภัยก่อน 01:${endMinuteStr} น.`;
  const startingInventory =
    options.startingInventory && options.startingInventory.length > 0
      ? options.startingInventory
      : isCasual
        ? ['มือถือพร้อมกล้อง', 'ไอเทมปริศนาประจำตัว']
        : ['มือถือ (แบต 25%)', 'ไฟฉายขนาดเล็ก'];
  const specialRules = dedupeSpecialRules(
    [
      ...(enableCompanion
        ? [
            `${companionName}เป็นเพื่อนร่วมทางตัวจิ๋วที่บินไปสอดแนมล่วงหน้าและอัปเดตแผนที่เรียลไทม์ให้ผู้เล่นได้ทุกเทิร์น`,
          ]
        : []),
      'การทำลายอุปกรณ์สื่อสารไม่ได้ทำให้ปัญหาหายไป แต่จะตัดช่องทางขอความช่วยเหลือและเพิ่มความเสี่ยงทันที',
      'ทุกการกระทำเสี่ยงหรือส่งเสียงดังจะเพิ่มความตึงเครียดและทำให้คนรอบข้างเริ่มระวังตัวมากขึ้น',
    ],
    options.specialRule
  ).slice(0, 6);
  const sceneMap = buildDefaultSceneMap({
    location: locationId,
    locationLabel,
    ambience,
    inventory: startingInventory,
    enableCompanion,
    companionName,
  });

  return {
    id,
    title: safeTitle,
    subtitle: enableCompanion
      ? `Custom Episode · ${companionName}นำทาง · แผนที่เรียลไทม์`
      : 'Custom Episode · แผนที่เรียลไทม์',
    theme: options.theme ?? (isCasual ? 'chaos-meme' : 'mystery'),
    ...(options.customTheme ? { customTheme: options.customTheme } : {}),
    goal: goalText,
    deadline: `${durationMinutes} นาที (01:00 → 01:${endMinuteStr} น.) ก่อนที่ทางออกและสัญญาณช่วยเหลือจะถูกตัดขาด`,
    containment: isCar
      ? 'รถวิ่งอยู่บนถนนเปลี่ยวตอนดึกท่ามกลางฝนตกหนัก ไม่มีรถคันอื่นและสัญญาณขาดๆ หายๆ หากหักหลบหรือฝ่าออกไปแบบไม่ระวังอาจเกิดอุบัติเหตุร้ายแรง'
      : 'ทางออกหลักถูกล็อกระบบจากด้านในและสัญญาณมือถืออ่อนมาก หากฝ่าออกไปโดยไม่เก็บหลักฐานสำคัญ ผู้ก่อเหตุจะยังลอยนวลและตามคุกคามต่อได้',
    specialRules,
    keyClues: [
      `คำให้การของ${mintName}เรื่องเวลาที่มาถึงขัดแย้งกับบันทึกการใช้งานประตูเมื่อ 20 นาทีก่อน`,
      `ข้อความเสียงที่${knightName}ส่งมาจากภายนอกระบุว่ามีคนจงใจตัดระบบแจ้งเตือนเพื่อปกปิดหลักฐานเมื่อหนึ่งปีก่อน`,
      'เครื่องบันทึกเสียงที่ซ่อนอยู่ในพื้นที่เก็บคำสารภาพของตัวการที่แท้จริงไว้อย่างชัดเจน',
    ],
    setting: `01:00 น. บรรยากาศเงียบผิดปกติภายใน${locationLabel} ท่ามกลางสถานการณ์ "${safeTitle}" ที่ทุกอย่างดูเหมือนถูกจัดฉากไว้ล่วงหน้า`,
    premise: `คุณติดอยู่ในเหตุการณ์ "${safeTitle}" โดยมี${mintName}อยู่ด้วยและมีข้อความเตือนจาก${knightName}ที่ขัดแย้งกับคำพูดของคนตรงหน้าอย่างน่าสงสัย`,
    ambience,
    ...(enableCompanion
      ? { companionMode: buildDefaultCompanionMode(companionName) }
      : {}),
    openingSummary: `01:00 เริ่มต้นเหตุการณ์ "${safeTitle}" ภายใน${locationLabel} พร้อมสัญญาณเตือนที่ขัดแย้งกับคำพูดของคนใกล้ตัว`,
    truthSheet: `ความจริงที่ห้ามขัดแย้ง (Truth Sheet):
1. ต้นตอและผู้ก่อเหตุ: เมื่อหนึ่งปีก่อนเกิดเหตุปกปิดหลักฐานสำคัญในพื้นที่นี้ โดย "${mintName}" เป็นหนึ่งในผู้ร่วมรู้เห็นที่แอบย้อนกลับมาคืนนี้เพื่อทำลายเครื่องบันทึกเสียงหลักฐานก่อนจะถูกเปิดเผย
2. ความลับของ${mintName}: ${mintName}แกล้งทำเป็นติดอยู่ในสถานการณ์เดียวกันกับคุณเพื่อถ่วงเวลาและเบี่ยงเบนความสนใจไม่ให้คุณค้นพบเครื่องบันทึกเสียง
3. ความจริงของ${knightName}: "${knightName}" เป็นพยานจากภายนอกที่พยายามติดต่อเข้ามาเตือนผ่านสายสัญญาณที่ขาดๆ หายๆ เขาไม่ได้หลอกคุณ แต่ไม่รู้ว่า${mintName}ยืนฟังอยู่ข้างคุณ
4. บทบาทของเสียงบันทึก: เครื่องบันทึกเสียงที่ถูกเปิดทิ้งไว้เก็บหลักฐานเสียงสนทนาในคืนเกิดเหตุเมื่อหนึ่งปีก่อนซึ่งระบุชื่อผู้ก่อเหตุชัดเจน
5. วิธีคลี่คลายก่อน 01:${endMinuteStr} น.: หากผู้เล่นจับพิรุธคำให้การของ${mintName} เก็บหลักฐานจากเครื่องบันทึกเสียง และประสานกับ${knightName}ได้ทันก่อน 01:${endMinuteStr} น. จะเปิดโปงความจริงและรอดออกมาได้อย่างปลอดภัย`,
    initialWorldState: {
      location: locationId,
      locationLabel,
      tapeState: 'playing',
      doorState: 'locked',
      lightsOn: false,
      mintStatus: 'ยืนนิ่ง มองรอบตัวอย่างระแวงและพยายามคุมสถานการณ์',
      knightStatus: 'รอการตอบกลับผ่านสายสัญญาณที่ขาดๆ หายๆ',
      inventory: startingInventory,
      activeThreads: [
        `เป้าหมาย: ${goalText}`,
        'มีสัญญาณเสียงบันทึกปริศนาดังแทรกขึ้นมาในพื้นที่',
      ],
      minutesLeft: durationMinutes,
      narrativeFrame: 'storyline',
      sceneMap,
    },
    cast: {
      narrator: enableCompanion
        ? {
            id: 'narrator',
            name: companionName,
            gender: 'female',
            role: 'เพื่อนร่วมทางตัวจิ๋วลอยนำทางและคอยสอดแนม',
            voiceName: 'Aoede',
            voiceDescription:
              'ใส ร่าเริง ขี้ตกใจ ปากไว คอยรายงานสิ่งที่เห็นและสอดแนมเส้นทางบนแผนที่แบบสดๆ',
            register: 'peer',
            dspProfile: 'room_human',
          }
        : {
            id: 'narrator',
            name: 'ผู้บรรยาย',
            gender: 'male',
            role: 'Narrator',
            voiceName: 'Charon',
            voiceDescription: 'ทุ้ม ต่ำ นิ่ง เล่าบรรยากาศชวนระแวง',
            register: 'narrator',
            dspProfile: 'room_human',
          },
      mint: {
        id: 'mint',
        name: mintName,
        gender: 'female',
        role: 'เพื่อนร่วมเหตุการณ์',
        voiceName: 'Aoede',
        voiceDescription: 'พูดเร็วเวลาถูกจี้ถาม พยายามเบี่ยงเบนประเด็นอย่างแนบเนียน',
        register: 'peer',
        dspProfile: 'room_human',
      },
      knight: {
        id: 'knight',
        name: knightName,
        gender: 'male',
        role: 'ผู้ติดต่อจากภายนอก',
        voiceName: 'Fenrir',
        voiceDescription: 'นิ่ง สุขุม จริงจัง ผ่านสายสัญญาณที่ขาดๆ หายๆ',
        register: 'senior_polite',
        dspProfile: isCondo ? 'intercom' : 'phone_call',
      },
      tape: {
        id: 'tape',
        name: 'เสียงบันทึกหลักฐาน',
        gender: 'female',
        role: 'คลิปเสียงจากคืนเกิดเหตุเมื่อหนึ่งปีก่อน',
        voiceName: 'Kore',
        voiceDescription: 'ชัดสลับซ่า ก้องและกดดัน',
        register: 'mysterious',
        dspProfile: isCar ? 'car_radio' : 'digital_recorder',
      },
    },
    beats: [
      { beat: 1, clockTime: '01:00', title: 'สัญญาณแรก', goal: 'รับรู้สถานการณ์ผิดปกติและเป้าหมายหลัก' },
      { beat: 2, clockTime: `01:${String(Math.round(durationMinutes * 0.25)).padStart(2, '0')}`, title: 'รอยแยก', goal: `พบพิรุธแรกจากคำพูดของ${mintName}หรือพื้นที่รอบตัว` },
      { beat: 3, clockTime: `01:${String(Math.round(durationMinutes * 0.5)).padStart(2, '0')}`, title: 'สายแทรก', goal: `ได้รับข้อมูลขัดแย้งจาก${knightName}และเครื่องบันทึกเสียง` },
      { beat: 4, clockTime: `01:${String(Math.round(durationMinutes * 0.8)).padStart(2, '0')}`, title: 'เผชิญหน้า', goal: `ตัดสินใจก่อนเส้นตาย 01:${endMinuteStr} น.` },
      { beat: 5, clockTime: `01:${endMinuteStr}`, title: 'บทสรุป', goal: 'ปิดฉากตามหลักฐานและการตัดสินใจของผู้เล่น' },
    ],
    endings: [
      {
        id: 'ending_truth',
        title: 'ความจริงที่ถูกเปิดเผย (True Ending)',
        conditionSummary: `รวบรวมหลักฐานและเปิดโปงแผนการของ${mintName}ร่วมกับ${knightName}ได้สำเร็จก่อน 01:${endMinuteStr} น.`,
      },
      {
        id: 'ending_escape',
        title: 'หนีรอดแบบไร้คำตอบ (Survival Ending)',
        conditionSummary: 'ฝ่าทางออกหนีออกมาได้ทันเวลา แต่หลักฐานถูกทำลายและผู้ก่อเหตุยังคงลอยนวล',
      },
      {
        id: 'ending_dark_twist',
        title: 'คนที่อยู่ข้างคุณ (Dark Twist)',
        conditionSummary: `เชื่อคำโกหกของ${mintName}จนถึง 01:${endMinuteStr} น. และพลาดท่าถูกปิดปากพร้อมหลักฐาน`,
      },
      {
        id: 'ending_silence',
        title: 'กลืนหายไปในความมืด (Bad Ending)',
        conditionSummary: 'ตัดสินใจเสี่ยงอันตรายสุดโต่งหรือปล่อยให้เวลาหมดโดยไม่คลี่คลายปม',
      },
    ],
    openingTurn: {
      clockTime: '01:00',
      currentBeat: 1,
      tensionDelta: 0,
      newClues: [],
      segments: [
        {
          speaker: 'narrator',
          mood: 'eerie',
          deliveryNote: 'เล่าช้า ทิ้งจังหวะให้บรรยากาศกดดัน',
          text: `เวลาตีหนึ่งตรง ภายใน${locationLabel} ความเงียบงันรอบตัวถูกฉีกด้วยเสียงซ่าจากอุปกรณ์บันทึกเสียงที่เปิดทำงานเอง`,
          spokenText: `[pauses] เวลาตีหนึ่งตรง... ภายใน${locationLabel} ความเงียบงันรอบตัวถูกฉีกด้วยเสียงซ่าจากอุปกรณ์บันทึกเสียงที่เปิดทำงานเอง`,
          pauseMs: 550,
          sfx: isCar ? 'radio_static' : isCondo ? 'intercom_buzz' : 'tape_click',
        },
        {
          speaker: 'mint',
          mood: 'tense',
          deliveryNote: 'กระซิบอย่างตื่นตระหนก',
          text: 'อย่าเพิ่งขยับนะ... ได้ยินเสียงนั่นไหม เหมือนมีคนเปิดอะไรทิ้งไว้แถวนี้เลย',
          spokenText:
            '[nervous] อย่าเพิ่งขยับนะ... ได้ยินเสียงนั่นไหม เหมือนมีคนเปิดอะไรทิ้งไว้แถวนี้เลย',
          pauseMs: 500,
          sfx: 'none',
        },
      ],
      choices: [
        { id: 'c1', label: 'เปิดไฟฉายสำรวจรอบตัวทันที' },
        { id: 'c2', label: 'หันไปถามมินว่ารู้อะไรเกี่ยวกับที่นี่' },
        { id: 'c3', label: 'เงียบฟังเสียงจากอุปกรณ์บันทึกเสียงต่อ' },
      ],
      ended: false,
      mode: 'demo',
    },
  };
}

/**
 * Defensively repairs minor LLM schema drift (bad SFX, out-of-range pauseMs,
 * missing optional cast register/dspProfile, [tags] in text, short arrays)
 * BEFORE Zod validation so real AI custom episodes never needlessly fall back
 * to the generic demo template.
 */
export function sanitizeGeneratedBlueprint(
  rawText: string,
  fallbackOptions: CustomEpisodeOptions
): unknown {
  const cleaned = stripMarkdownFences(rawText);
  const parsed = JSON.parse(cleaned) as Record<string, unknown>;
  if (!parsed || typeof parsed !== 'object') return parsed;

  const normalizedOptions = normalizeOptions(fallbackOptions);
  const fallback = buildFallbackCustomBlueprint('sanitize-ref', normalizedOptions);
  const durationMinutes = normalizedOptions.durationMinutes ?? 15;
  const enableCompanion = normalizedOptions.enableCompanion !== false;
  const companionName = normalizedOptions.companionName || DEFAULT_COMPANION_NAME;

  const themeCheck = StoryThemeSchema.safeParse(parsed.theme);
  const theme = normalizedOptions.theme ?? (themeCheck.success ? themeCheck.data : fallback.theme!);

  const ambienceCheck = AmbientProfileSchema.safeParse(parsed.ambience);
  const ambience = ambienceCheck.success ? ambienceCheck.data : (fallback.ambience ?? 'room');

  const rawRules = Array.isArray(parsed.specialRules)
    ? parsed.specialRules
        .filter((r): r is string => typeof r === 'string' && r.trim().length >= 4)
        .map((r) => r.trim().slice(0, 300))
    : [];
  const dedupedRules = dedupeSpecialRules(rawRules, normalizedOptions.specialRule);
  const specialRules = (
    dedupedRules.length >= 1 ? dedupedRules : fallback.specialRules!
  ).slice(0, 6);

  const rawClues = Array.isArray(parsed.keyClues)
    ? parsed.keyClues
        .filter((c): c is string => typeof c === 'string' && c.trim().length >= 4)
        .map((c) => c.trim().slice(0, 300))
    : [];
  const keyClues = [
    ...rawClues,
    ...(fallback.keyClues ?? []),
  ].slice(0, Math.max(3, Math.min(6, rawClues.length || 3)));

  // Repair companionMode (always present when enableCompanion !== false, omitted when false)
  let companionMode: z.infer<typeof CompanionConfigSchema> | undefined;
  if (enableCompanion) {
    const defaultComp = buildDefaultCompanionMode(companionName);
    const rawComp =
      parsed.companionMode && typeof parsed.companionMode === 'object'
        ? (parsed.companionMode as Record<string, unknown>)
        : {};
    companionMode = {
      enabled: true,
      name: companionName,
      personality: ensureStringLength(rawComp.personality, 4, 300, defaultComp.personality),
      speechStyle: ensureStringLength(rawComp.speechStyle, 4, 300, defaultComp.speechStyle),
    };
  }

  // Repair cast (enforce exact 4 keys + valid enums + user custom names)
  const rawCast = (parsed.cast && typeof parsed.cast === 'object'
    ? parsed.cast
    : {}) as Record<string, Record<string, unknown> | undefined>;
  const repairCastMember = (
    key: 'narrator' | 'mint' | 'knight' | 'tape',
    overrideName?: string
  ) => {
    const src = rawCast[key] ?? {};
    const fb = fallback.cast[key];
    const regCheck = CastRegisterSchema.safeParse(src.register);
    const dspCheck = VoiceDspProfileSchema.safeParse(src.dspProfile);
    const gender = src.gender === 'male' || src.gender === 'female' ? src.gender : fb.gender;
    return {
      id: key,
      name: ensureStringLength(overrideName || src.name, 1, 80, fb.name),
      gender,
      role: ensureStringLength(src.role, 1, 200, fb.role),
      voiceName: ensureStringLength(src.voiceName, 1, 60, fb.voiceName),
      voiceDescription: ensureStringLength(src.voiceDescription, 1, 300, fb.voiceDescription),
      register: regCheck.success ? regCheck.data : fb.register,
      dspProfile: dspCheck.success ? dspCheck.data : fb.dspProfile,
    };
  };

  const rawNarrator = repairCastMember(
    'narrator',
    enableCompanion ? companionName : undefined
  );
  const repairedNarrator =
    enableCompanion &&
    (rawNarrator.register === 'narrator' ||
      rawNarrator.voiceName.toLowerCase() === 'charon')
      ? {
          ...rawNarrator,
          gender: 'female' as const,
          voiceName: 'Aoede',
          register: 'peer' as const,
        }
      : rawNarrator;

  const cast = {
    narrator: repairedNarrator,
    mint: repairCastMember('mint', normalizedOptions.mintName),
    knight: repairCastMember('knight', normalizedOptions.knightName),
    tape: repairCastMember('tape'),
  };

  // Repair initialWorldState
  const rawWorld = (parsed.initialWorldState && typeof parsed.initialWorldState === 'object'
    ? parsed.initialWorldState
    : {}) as Record<string, unknown>;
  const validTapeStates = new Set(['playing', 'stopped', 'broken', 'rewound', 'thrown_away']);
  const validDoorStates = new Set(['locked', 'forced_open', 'barricaded']);
  const rawInv = Array.isArray(rawWorld.inventory)
    ? rawWorld.inventory
        .filter((i): i is string => typeof i === 'string' && i.trim().length > 0)
        .map((i) => i.trim().slice(0, 200))
    : [];
  const mergedInv = Array.from(
    new Set([
      ...(normalizedOptions.startingInventory ?? []),
      ...(rawInv.length > 0 ? rawInv : fallback.initialWorldState.inventory),
    ])
  ).slice(0, 20);
  const rawThreads = Array.isArray(rawWorld.activeThreads)
    ? rawWorld.activeThreads
        .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        .map((t) => t.trim().slice(0, 200))
    : [];
  const resolvedLocation = ensureStringLength(
    rawWorld.location,
    1,
    120,
    fallback.initialWorldState.location
  );
  const resolvedLocationLabel = ensureStringLength(
    rawWorld.locationLabel,
    1,
    120,
    fallback.initialWorldState.locationLabel
  );
  const defaultSceneMapForWorld = buildDefaultSceneMap({
    location: resolvedLocation,
    locationLabel: resolvedLocationLabel,
    ambience,
    inventory: mergedInv,
    enableCompanion,
    companionName,
  });
  const resolvedGoal = ensureStringLength(parsed.goal, 5, 400, fallback.goal!);
  const sceneMap = sanitizeSceneMap(
    rawWorld.sceneMap,
    defaultSceneMapForWorld,
    enableCompanion,
    companionName,
    { keyClues, goal: resolvedGoal }
  );
  const cleanedThreads = sanitizeActiveThreads(
    rawThreads.length > 0 ? rawThreads : fallback.initialWorldState.activeThreads,
    {
      mintName: cast.mint.name,
      knightName: cast.knight.name,
      companionName: enableCompanion ? companionName : undefined,
    }
  );
  const initialWorldState = {
    location: resolvedLocation,
    locationLabel: resolvedLocationLabel,
    tapeState:
      typeof rawWorld.tapeState === 'string' && validTapeStates.has(rawWorld.tapeState)
        ? rawWorld.tapeState
        : fallback.initialWorldState.tapeState,
    doorState:
      typeof rawWorld.doorState === 'string' && validDoorStates.has(rawWorld.doorState)
        ? rawWorld.doorState
        : fallback.initialWorldState.doorState,
    lightsOn: typeof rawWorld.lightsOn === 'boolean' ? rawWorld.lightsOn : fallback.initialWorldState.lightsOn,
    mintStatus: ensureStringLength(rawWorld.mintStatus, 1, 300, fallback.initialWorldState.mintStatus),
    knightStatus: ensureStringLength(rawWorld.knightStatus, 1, 300, fallback.initialWorldState.knightStatus),
    inventory: mergedInv,
    activeThreads: (cleanedThreads.length > 0 ? cleanedThreads : fallback.initialWorldState.activeThreads).slice(0, 20),
    minutesLeft: durationMinutes,
    narrativeFrame: 'storyline',
    sceneMap,
  };

  // Repair beats (3..8)
  const rawBeats = Array.isArray(parsed.beats)
    ? parsed.beats
        .slice(0, 8)
        .map((b, idx) => {
          if (!b || typeof b !== 'object') return null;
          const bo = b as Record<string, unknown>;
          const fbBeat = fallback.beats[idx] ?? fallback.beats[fallback.beats.length - 1];
          return {
            beat: idx + 1,
            clockTime: ensureStringLength(bo.clockTime, 1, 20, fbBeat.clockTime),
            title: ensureStringLength(bo.title, 1, 120, fbBeat.title),
            goal: ensureStringLength(bo.goal, 1, 300, fbBeat.goal),
          };
        })
        .filter(Boolean)
    : [];
  const beats = rawBeats.length >= 3 ? rawBeats : fallback.beats;

  // Repair endings (3..6, unique ids)
  const seenEndingIds = new Set<string>();
  const rawEndings = Array.isArray(parsed.endings)
    ? parsed.endings
        .slice(0, 6)
        .map((e, idx) => {
          if (!e || typeof e !== 'object') return null;
          const eo = e as Record<string, unknown>;
          const fbEnd = fallback.endings[idx] ?? fallback.endings[0];
          let eid = ensureStringLength(eo.id, 1, 80, fbEnd.id);
          if (seenEndingIds.has(eid)) eid = `${eid}_${idx + 1}`;
          seenEndingIds.add(eid);
          return {
            id: eid,
            title: ensureStringLength(eo.title, 1, 160, fbEnd.title),
            conditionSummary: ensureStringLength(eo.conditionSummary, 1, 400, fbEnd.conditionSummary),
          };
        })
        .filter(Boolean)
    : [];
  const endings = rawEndings.length >= 3 ? rawEndings : fallback.endings;

  // Repair openingSegments (2..4)
  const rawSegs = Array.isArray(parsed.openingSegments)
    ? parsed.openingSegments
        .slice(0, 4)
        .map((rawSeg, idx) => {
          if (!rawSeg || typeof rawSeg !== 'object') return null;
          const seg = rawSeg as Record<string, unknown>;
          const speakerCheck = SpeakerIdSchema.safeParse(seg.speaker);
          const moodCheck = MoodTypeSchema.safeParse(seg.mood);
          const sfxCheck = SfxCueSchema.safeParse(seg.sfx);
          const rawTextVal = typeof seg.text === 'string' ? seg.text.trim() : '';
          const cleanText =
            sanitizeNaturalThaiText(rawTextVal).slice(0, 600) ||
            rawTextVal.slice(0, 600);
          if (!cleanText) return null;
          const spokenText =
            typeof seg.spokenText === 'string' && seg.spokenText.trim()
              ? sanitizeSpokenActingTags(seg.spokenText).slice(0, 800)
              : cleanText;
          const safeSfx: SfxCue = sfxCheck.success
            ? ambience !== 'car' && CAR_ONLY_SFX.has(sfxCheck.data)
              ? 'none'
              : sfxCheck.data
            : 'none';
          const cleanDeliveryNote =
            typeof seg.deliveryNote === 'string'
              ? sanitizeNaturalThaiText(seg.deliveryNote).slice(0, 250)
              : '';
          return {
            speaker: speakerCheck.success
              ? speakerCheck.data
              : idx === 0
                ? 'narrator'
                : 'mint',
            mood: moodCheck.success ? moodCheck.data : 'tense',
            deliveryNote: cleanDeliveryNote || 'พูดตามอารมณ์ฉาก',
            text: cleanText,
            spokenText,
            ...(seg.prePauseMs !== undefined
              ? { prePauseMs: clampInt(seg.prePauseMs, 0, 2000, 0) }
              : {}),
            pauseMs: clampInt(seg.pauseMs, 150, 2000, 500),
            sfx: safeSfx,
          };
        })
        .filter(Boolean)
    : [];
  const openingSegments =
    rawSegs.length >= 2 ? rawSegs : fallback.openingTurn.segments;

  // Repair openingChoices (2..3)
  const rawChoices = Array.isArray(parsed.openingChoices)
    ? parsed.openingChoices
        .slice(0, 3)
        .map((c, idx) => {
          if (!c || typeof c !== 'object') return null;
          const co = c as Record<string, unknown>;
          const label =
            typeof co.label === 'string'
              ? sanitizeNaturalThaiText(co.label).slice(0, 160)
              : '';
          if (!label) return null;
          const id =
            typeof co.id === 'string' && co.id.trim()
              ? co.id.trim().slice(0, 40)
              : `c${idx + 1}`;
          return { id, label };
        })
        .filter(Boolean)
    : [];
  const openingChoices =
    rawChoices.length >= 2 ? rawChoices : fallback.openingTurn.choices;

  return {
    title: ensureStringLength(parsed.title, 2, 200, fallback.title),
    subtitle: ensureStringLength(parsed.subtitle, 2, 200, fallback.subtitle),
    theme,
    goal: ensureStringLength(parsed.goal, 5, 400, fallback.goal!),
    deadline: ensureStringLength(parsed.deadline, 5, 200, fallback.deadline!),
    containment: ensureStringLength(parsed.containment, 10, 1000, fallback.containment!),
    specialRules,
    keyClues,
    setting: ensureStringLength(parsed.setting, 10, 1000, fallback.setting),
    premise: ensureStringLength(parsed.premise, 10, 1000, fallback.premise),
    openingSummary: ensureStringLength(parsed.openingSummary, 5, 500, fallback.openingSummary!),
    ambience,
    ...(companionMode ? { companionMode } : {}),
    truthSheet: ensureStringLength(parsed.truthSheet, 20, 4000, fallback.truthSheet),
    initialWorldState,
    cast,
    beats,
    endings,
    openingSegments,
    openingChoices,
  };
}

function normalizeGeneratedBlueprint(
  id: string,
  parsed: z.infer<typeof GeneratedBlueprintSchema>,
  mode: 'gemini' | 'demo',
  durationMinutes = 15,
  customTheme?: string
): StoryBlueprint {
  const firstClock = parsed.beats[0]?.clockTime || '01:00';
  const sanitizedSegments = parsed.openingSegments.map((seg) => ({
    ...seg,
    text: seg.text.replace(/\[[^\]]+\]\s*/g, '').trim() || seg.text,
    sfx:
      parsed.ambience !== 'car' && seg.sfx && CAR_ONLY_SFX.has(seg.sfx)
        ? 'none'
        : seg.sfx,
  }));

  const rawThreads = sanitizeActiveThreads(parsed.initialWorldState.activeThreads, {
    mintName: parsed.cast.mint.name,
    knightName: parsed.cast.knight.name,
    companionName: parsed.companionMode?.enabled ? parsed.companionMode.name : undefined,
  });
  if (rawThreads.length === 0 || !rawThreads[0].includes('เป้าหมาย')) {
    rawThreads.unshift(`เป้าหมาย: ${parsed.goal.slice(0, 180)}`);
  }

  return {
    id,
    title: parsed.title,
    subtitle: parsed.subtitle,
    theme: parsed.theme,
    ...(customTheme ? { customTheme } : {}),
    goal: parsed.goal,
    deadline: parsed.deadline,
    containment: parsed.containment,
    specialRules: parsed.specialRules,
    keyClues: parsed.keyClues,
    setting: parsed.setting,
    premise: parsed.premise,
    openingSummary: parsed.openingSummary,
    ambience: parsed.ambience,
    ...(parsed.companionMode?.enabled ? { companionMode: parsed.companionMode } : {}),
    truthSheet: parsed.truthSheet,
    initialWorldState: {
      ...parsed.initialWorldState,
      activeThreads: rawThreads.slice(0, 20),
      minutesLeft: durationMinutes,
      narrativeFrame: 'storyline',
    },
    cast: parsed.cast,
    beats: parsed.beats,
    endings: parsed.endings,
    openingTurn: {
      clockTime: firstClock,
      currentBeat: 1,
      tensionDelta: 0,
      newClues: [],
      segments: sanitizedSegments,
      choices: parsed.openingChoices,
      ended: false,
      mode,
    },
  };
}

async function callLocalOpenAiEpisodeGenerator(
  systemPrompt: string,
  options: CustomEpisodeOptions
): Promise<z.infer<typeof GeneratedBlueprintSchema> | null> {
  const baseUrl = process.env.IVOICE_OPENAI_BASE_URL?.trim().replace(/\/+$/, '');
  if (!baseUrl) return null;
  const endpoint = baseUrl.endsWith('/chat/completions')
    ? baseUrl
    : `${baseUrl}/chat/completions`;

  const model = process.env.IVOICE_OPENAI_MODEL?.trim() || 'default';
  const apiKey = process.env.IVOICE_OPENAI_API_KEY?.trim() || 'local';

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), OPENAI_GENERATOR_TIMEOUT_MS);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.9,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: `สร้างตอนใหม่จากธีมนี้: "${options.prompt}"` },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`Local AI HTTP ${res.status}: ${errBody.slice(0, 200)}`);
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const raw = data.choices?.[0]?.message?.content?.trim();
    if (!raw) throw new Error('Empty Local AI episode generator response');
    return GeneratedBlueprintSchema.parse(
      sanitizeGeneratedBlueprint(raw, options)
    );
  } catch (error) {
    console.warn('[iVoice Generator] Local AI failed, falling back to Gemini:', error);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function generateCustomEpisode(
  input: string | CustomEpisodeOptions
): Promise<{
  blueprint: StoryBlueprint;
  mode: 'gemini' | 'demo';
  fallbackReason?: string;
}> {
  const startedAt = Date.now();
  const options = normalizeOptions(input);
  const durationMinutes = options.durationMinutes ?? 15;
  const id = `custom-${Date.now().toString(36)}`;
  const hasLocalAi = Boolean(process.env.IVOICE_OPENAI_BASE_URL?.trim());
  const hasGemini = getGeminiKeyCount() > 0;
  const model = hasLocalAi
    ? process.env.IVOICE_OPENAI_MODEL?.trim() || 'local-openai'
    : process.env.IVOICE_LLM_MODEL || 'gemini-3.5-flash-lite';

  if (!hasLocalAi && !hasGemini) {
    const blueprint = buildFallbackCustomBlueprint(id, options);
    console.info(
      JSON.stringify({
        event: 'episode.generate',
        storyId: id,
        model,
        mode: 'demo',
        latencyMs: Date.now() - startedAt,
        fallbackReason: 'missing_api_key',
      })
    );
    return { blueprint, mode: 'demo', fallbackReason: 'missing_api_key' };
  }

  try {
    const research = await researchRealWorldContext(options.prompt);
    const systemPrompt = buildGeneratorPrompt(options, research?.brief);
    const localParsed = hasLocalAi
      ? await callLocalOpenAiEpisodeGenerator(systemPrompt, options)
      : null;

    let activeModel = model;
    const runGeminiOnce = async (useResponseJsonSchema: boolean) => {
      const { result, model: usedModel } = await runWithGeminiModelFailover(
        async (apiKey, geminiModel) => {
          const ai = new GoogleGenAI({ apiKey });
          const thinkingConfig = buildThinkingConfig(geminiModel);
          const response = await withTimeout(
            ai.models.generateContent({
              model: geminiModel,
              contents: `สร้างตอนใหม่จากธีมนี้: "${options.prompt}"`,
              config: {
                systemInstruction: systemPrompt,
                responseMimeType: 'application/json',
                ...(useResponseJsonSchema
                  ? { responseJsonSchema: GENERATED_BLUEPRINT_JSON_SCHEMA }
                  : {}),
                temperature: 0.9,
                ...(thinkingConfig ? { thinkingConfig } : {}),
              },
            }),
            GENERATOR_TIMEOUT_MS,
            'Gemini Episode Generator'
          );
          const rawText = response.text?.trim();
          if (!rawText) throw new Error('Empty episode generator response');
          return GeneratedBlueprintSchema.parse(
            sanitizeGeneratedBlueprint(rawText, options)
          );
        }
      );
      activeModel = usedModel;
      return result;
    };

    let parsed = localParsed;
    if (!parsed) {
      try {
        parsed = await runGeminiOnce(true);
      } catch (firstErr) {
        const dropSchema = isSchemaComplexityError(firstErr);
        const isParseOrSchemaFailure =
          dropSchema ||
          firstErr instanceof SyntaxError ||
          (firstErr as { name?: string } | null)?.name === 'ZodError';
        if (!isParseOrSchemaFailure) {
          throw firstErr;
        }
        console.warn(
          dropSchema
            ? '[iVoice Generator] Gemini rejected responseJsonSchema, retrying with JSON-only mode:'
            : '[iVoice Generator] First Gemini attempt failed, retrying once:',
          firstErr
        );
        parsed = await runGeminiOnce(!dropSchema);
      }
    }

    const blueprint = normalizeGeneratedBlueprint(
      id,
      parsed,
      'gemini',
      durationMinutes,
      options.customTheme
    );

    console.info(
      JSON.stringify({
        event: 'episode.generate',
        storyId: id,
        model: activeModel,
        mode: 'gemini',
        grounded: Boolean(research),
        researchMs: research?.latencyMs ?? 0,
        latencyMs: Date.now() - startedAt,
      })
    );
    return { blueprint, mode: 'gemini' };
  } catch (error) {
    console.warn('[iVoice Generator] Falling back to template blueprint:', error);
    const reason =
      error instanceof Error ? error.message.slice(0, 120) : 'unknown_error';
    const blueprint = buildFallbackCustomBlueprint(id, options);
    console.info(
      JSON.stringify({
        event: 'episode.generate',
        storyId: id,
        model,
        mode: 'demo',
        latencyMs: Date.now() - startedAt,
        fallbackReason: reason,
      })
    );
    return { blueprint, mode: 'demo', fallbackReason: reason };
  }
}
