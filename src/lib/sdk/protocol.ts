import { z } from 'zod';
import { StoryBlueprintSchema } from '@/lib/ai/story-schema';
import { getStoryById } from '@/stories/registry';
import type {
  DirectorTurnResponse,
  GameState,
  StoryBlueprint,
} from '@/stories/types';

export const SDK_VERSION = '1' as const;

export const HostContextSchema = z.object({
  playerName: z.string().trim().min(1).max(40).optional(),
  items: z.array(z.string().trim().min(1).max(80)).max(10).optional(),
  flags: z
    .record(z.string().max(40), z.union([z.string().max(80), z.number(), z.boolean()]))
    .optional(),
  note: z.string().trim().min(1).max(240).optional(),
});

export type HostContext = z.infer<typeof HostContextSchema>;

export type SdkGameEvent =
  | { type: 'SESSION_STARTED'; storyId: string; title: string }
  | { type: 'CLUE_FOUND'; clue: string }
  | { type: 'ITEM_ADDED'; item: string }
  | { type: 'ITEM_REMOVED'; item: string }
  | {
      type: 'TRUST_CHANGED';
      speaker: 'mint' | 'knight';
      name: string;
      delta: number;
      value: number;
    }
  | {
      type: 'WORLD_CHANGED';
      field: 'lightsOn' | 'doorState';
      value: boolean | string;
    }
  | {
      type: 'LOCATION_CHANGED';
      location: string;
      locationLabel: string;
      nodeId?: string;
    }
  | {
      type: 'MAP_NODE_DISCOVERED';
      nodeId: string;
      label: string;
      kind: string;
    }
  | {
      type: 'FRAME_CHANGED';
      frame: 'storyline' | 'diverged';
    }
  | {
      type: 'CRISIS_TRIGGERED';
      seconds: number;
      prompt: string;
    }
  | {
      type: 'ENDED';
      endingId: string;
      endingTitle: string;
      endingTier: string;
      cluesCount: number;
      peakTension: number;
    };

export function resolveSdkEndingTier(
  endingId?: string,
  endingTitle?: string
): string {
  const combined = `${endingId ?? ''} ${endingTitle ?? ''}`;
  if (/secret|เทปม้วนเดิม|ตีสองรอบที่สอง|ผู้ชมคนที่สอง/i.test(combined)) {
    return 'secret';
  }
  if (
    /true|release|last_listener|clean|ปลดปล่อย|หน้ากากที่หลุดออก|ผู้ฟังคนสุดท้าย/i.test(
      combined
    )
  ) {
    return 'true';
  }
  if (
    /dark|no_shadow|empty_seat|ไม่มีเงา|ว่างเปล่า|กินรวบ|ที่นั่งข้างคนขับ|เพื่อนที่หวังดีที่สุด/i.test(
      combined
    )
  ) {
    return 'dark';
  }
  if (/escape|survive|รอด|หนี/i.test(combined)) {
    return 'survival';
  }
  return 'bad';
}

export function applyHostContextToState(
  state: GameState,
  hostContext?: HostContext
): GameState {
  if (!hostContext) return state;

  const existingInv = state.worldState.inventory ?? [];
  const mergedInventory = hostContext.items?.length
    ? Array.from(new Set([...existingInv, ...hostContext.items])).slice(0, 20)
    : existingInv;

  const notes: string[] = [];
  if (hostContext.playerName) {
    notes.push(`ชื่อผู้เล่นจากเกมหลัก: ${hostContext.playerName}`);
  }
  if (hostContext.note) {
    notes.push(`เหตุการณ์จากเกมหลัก: ${hostContext.note}`);
  }
  if (hostContext.flags && Object.keys(hostContext.flags).length > 0) {
    const flagPairs = Object.entries(hostContext.flags)
      .slice(0, 6)
      .map(([k, v]) => `${k}=${String(v)}`)
      .join(', ');
    notes.push(`สถานะเกมหลัก: ${flagPairs}`);
  }

  const pinnedGoal = state.worldState.activeThreads[0];
  const restThreads = state.worldState.activeThreads.slice(1);
  const nextThreads =
    notes.length > 0
      ? pinnedGoal
        ? [pinnedGoal, ...restThreads, ...notes].slice(0, 10)
        : [...state.worldState.activeThreads, ...notes].slice(0, 10)
      : state.worldState.activeThreads;

  const nextHistory =
    notes.length > 0
      ? [
          ...state.history,
          { role: 'director' as const, summary: `[Host Context] ${notes.join(' | ')}` },
        ].slice(-50)
      : state.history;

  return {
    ...state,
    history: nextHistory,
    worldState: {
      ...state.worldState,
      inventory: mergedInventory,
      activeThreads: nextThreads,
    },
  };
}

export function formatHostContextPromptPrefix(hostContext?: HostContext): string {
  if (!hostContext) return '';
  const parts: string[] = [];
  if (hostContext.playerName) parts.push(`ผู้เล่นชื่อ ${hostContext.playerName}`);
  if (hostContext.items?.length) {
    parts.push(`พกไอเทมจากเกมหลัก: ${hostContext.items.join(', ')}`);
  }
  if (hostContext.note) parts.push(hostContext.note);
  return parts.length > 0 ? `[บริบทจากเกมหลัก: ${parts.join(' · ')}] ` : '';
}

export function extractSdkGameEvents(
  prevState: GameState,
  nextState: GameState,
  turn: DirectorTurnResponse,
  blueprint: StoryBlueprint,
  peakTension?: number
): SdkGameEvent[] {
  const events: SdkGameEvent[] = [];

  // 1. Clues discovered
  const prevClues = new Set(prevState.cluesFound);
  for (const clue of nextState.cluesFound) {
    if (!prevClues.has(clue)) {
      events.push({ type: 'CLUE_FOUND', clue });
    }
  }

  // 2. Inventory changes
  const prevInv = new Set(prevState.worldState.inventory);
  const nextInv = new Set(nextState.worldState.inventory);
  for (const item of nextState.worldState.inventory) {
    if (!prevInv.has(item)) {
      events.push({ type: 'ITEM_ADDED', item });
    }
  }
  for (const item of prevState.worldState.inventory) {
    if (!nextInv.has(item)) {
      events.push({ type: 'ITEM_REMOVED', item });
    }
  }

  // 3. Significant trust shifts (|delta| >= 8)
  const mintDelta = nextState.trust.mint - prevState.trust.mint;
  if (Math.abs(mintDelta) >= 8) {
    events.push({
      type: 'TRUST_CHANGED',
      speaker: 'mint',
      name: blueprint.cast.mint.name,
      delta: mintDelta,
      value: nextState.trust.mint,
    });
  }
  const knightDelta = nextState.trust.knight - prevState.trust.knight;
  if (Math.abs(knightDelta) >= 8) {
    events.push({
      type: 'TRUST_CHANGED',
      speaker: 'knight',
      name: blueprint.cast.knight.name,
      delta: knightDelta,
      value: nextState.trust.knight,
    });
  }

  // 4. World state transitions
  if (prevState.worldState.lightsOn !== nextState.worldState.lightsOn) {
    events.push({
      type: 'WORLD_CHANGED',
      field: 'lightsOn',
      value: nextState.worldState.lightsOn,
    });
  }
  if (prevState.worldState.doorState !== nextState.worldState.doorState) {
    events.push({
      type: 'WORLD_CHANGED',
      field: 'doorState',
      value: nextState.worldState.doorState,
    });
  }

  // 4b. Location & realtime sceneMap changes
  const prevNodeId = prevState.worldState.sceneMap?.currentNodeId;
  const nextNodeId = nextState.worldState.sceneMap?.currentNodeId;
  if (
    prevState.worldState.location !== nextState.worldState.location ||
    (nextNodeId !== undefined && prevNodeId !== nextNodeId)
  ) {
    events.push({
      type: 'LOCATION_CHANGED',
      location: nextState.worldState.location,
      locationLabel: nextState.worldState.locationLabel,
      ...(nextNodeId ? { nodeId: nextNodeId } : {}),
    });
  }

  const prevNodeIds = new Set(
    (prevState.worldState.sceneMap?.nodes ?? []).map((n) => n.id)
  );
  for (const node of nextState.worldState.sceneMap?.nodes ?? []) {
    if (!prevNodeIds.has(node.id)) {
      events.push({
        type: 'MAP_NODE_DISCOVERED',
        nodeId: node.id,
        label: node.label,
        kind: node.kind,
      });
    }
  }

  // 4c. Narrative frame shifts (storyline vs diverged)
  const prevFrame = prevState.worldState.narrativeFrame ?? 'storyline';
  const nextFrame = nextState.worldState.narrativeFrame ?? 'storyline';
  if (prevFrame !== nextFrame) {
    events.push({
      type: 'FRAME_CHANGED',
      frame: nextFrame,
    });
  }

  // 4d. Timed crisis event
  if (turn.crisis) {
    events.push({
      type: 'CRISIS_TRIGGERED',
      seconds: turn.crisis.seconds,
      prompt: turn.crisis.prompt,
    });
  }

  // 5. Ending reached
  if (turn.ended || nextState.ended) {
    const endingId = turn.endingId ?? nextState.endingId ?? 'ending_unfinished';
    const endingTitle =
      turn.endingTitle ?? nextState.endingTitle ?? 'บทสรุปของค่ำคืน';
    events.push({
      type: 'ENDED',
      endingId,
      endingTitle,
      endingTier: resolveSdkEndingTier(endingId, endingTitle),
      cluesCount: nextState.cluesFound.length,
      peakTension: Math.max(peakTension ?? nextState.tension, nextState.tension),
    });
  }

  return events;
}

const CartridgeEnvelopeSchema = z.object({
  format: z.literal('ivoice-cartridge'),
  version: z.number().int().min(1),
  blueprint: StoryBlueprintSchema,
});

export function serializeCartridgeJson(blueprint: StoryBlueprint): string {
  return JSON.stringify(
    {
      format: 'ivoice-cartridge',
      version: 1,
      blueprint,
    },
    null,
    2
  );
}

export function parseCartridgeJson(
  raw: string
): { ok: true; blueprint: StoryBlueprint } | { ok: false; error: string } {
  let decoded: unknown;
  try {
    decoded = JSON.parse(raw);
  } catch {
    return {
      ok: false,
      error: 'ไฟล์ไม่ใช่ JSON ที่ถูกต้อง กรุณาตรวจสอบรูปแบบไฟล์ .json',
    };
  }

  let candidate: StoryBlueprint | null = null;
  const wrapped = CartridgeEnvelopeSchema.safeParse(decoded);
  if (wrapped.success) {
    candidate = wrapped.data.blueprint;
  } else {
    const bare = StoryBlueprintSchema.safeParse(decoded);
    if (bare.success) {
      candidate = bare.data;
    }
  }

  if (!candidate) {
    return {
      ok: false,
      error:
        'โครงสร้างตลับไม่ตรงตาม StoryBlueprint Schema (ต้องมี id, title, cast, beats, endings และ openingTurn ครบ)',
    };
  }

  // Avoid colliding with built-in episode IDs
  const safeId = getStoryById(candidate.id)
    ? `custom-${candidate.id}-${Date.now().toString(36).slice(-4)}`
    : candidate.id.startsWith('custom-')
      ? candidate.id
      : `custom-${candidate.id}`;

  return {
    ok: true,
    blueprint: {
      ...candidate,
      id: safeId.slice(0, 96),
    },
  };
}
