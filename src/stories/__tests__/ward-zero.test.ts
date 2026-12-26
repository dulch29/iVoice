import { describe, expect, it } from 'vitest';
import { generateNextTurn } from '@/lib/ai/director';
import { StoryBlueprintSchema } from '@/lib/ai/story-schema';
import { advanceBotCastMembers } from '@/lib/story/bot-simulator';
import { DEFAULT_STORY_ID, getStoryById } from '@/stories/registry';
import { applyTurnToGameState, createGameState } from '@/stories/state';
import type { CastAssignment, PlayableCastMember } from '@/stories/types';
import {
  WARD_ZERO_BLUEPRINT as bp,
  WARD_ZERO_GOAL_NODE,
} from '@/stories/ward-zero';

const EXPECTED_NODES = [
  'er_room',
  'or_room_2',
  'floor2_hall',
  'recovery_room',
  'stairwell',
  'floor1_hall',
  'dr_koson_room',
  'ambulance_bay',
];

const EXPECTED_SPAWNS = ['er_room', 'or_room_2', 'floor2_hall', 'recovery_room'];
const EXPECTED_ITEMS = ['ขวานดับเพลิง', 'ผ้าพันแผล', 'ไฟฉายฉุกเฉิน', 'ผังชั้น 1'];

function isGraphConnected(
  nodeIds: string[],
  edges: Array<{ from: string; to: string; blocked?: boolean }>,
  ignoreBlocked = false
): boolean {
  if (nodeIds.length === 0) return true;
  const adj = new Map<string, Set<string>>();
  for (const id of nodeIds) adj.set(id, new Set());
  for (const edge of edges) {
    if (!ignoreBlocked && edge.blocked) continue;
    adj.get(edge.from)?.add(edge.to);
    adj.get(edge.to)?.add(edge.from);
  }
  const visited = new Set<string>([nodeIds[0]]);
  const queue = [nodeIds[0]];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const next of adj.get(current) ?? []) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return visited.size === nodeIds.length;
}

describe('ward-zero hospital split-spawn inner-voice pilot', () => {
  it('validates against StoryBlueprintSchema with truth sheet within limit', () => {
    const parsed = StoryBlueprintSchema.parse(bp);
    expect(parsed.id).toBe('ward-zero');
    expect(parsed.companionMode?.enabled).toBe(false);
    expect((bp as { innerVoiceMode?: boolean }).innerVoiceMode).toBe(true);
    expect(bp.truthSheet.length).toBeLessThanOrEqual(4000);
    expect(parsed.playableCast).toHaveLength(4);
    expect(parsed.npcs).toHaveLength(3);
  });

  it('registers ward-zero in registry without changing DEFAULT_STORY_ID', () => {
    expect(DEFAULT_STORY_ID).toBe('rubber-plantation');
    expect(getStoryById('ward-zero')?.id).toBe('ward-zero');
  });

  it('defines the 8-node hospital map with connected edges and unique grid coordinates', () => {
    const map = bp.initialWorldState.sceneMap!;
    const nodeIds = map.nodes.map((n) => n.id);
    expect(nodeIds).toHaveLength(8);
    expect(new Set(nodeIds)).toEqual(new Set(EXPECTED_NODES));

    const coords = map.nodes.map((n) => `${n.gridX},${n.gridY}`);
    expect(new Set(coords).size).toBe(8);

    const nodeSet = new Set(nodeIds);
    for (const edge of map.edges) {
      expect(nodeSet.has(edge.from) && nodeSet.has(edge.to)).toBe(true);
    }
    expect(isGraphConnected(nodeIds, map.edges)).toBe(true);
    expect(nodeSet.has(WARD_ZERO_GOAL_NODE)).toBe(true);
  });

  it('has 4 split-spawn cast members with distinct items and injured member at startingHp 50', () => {
    const cast = bp.playableCast! as Array<
      PlayableCastMember & { startingHp?: number }
    >;
    const map = bp.initialWorldState.sceneMap!;
    expect(cast).toHaveLength(4);
    expect(new Set(cast.map((c) => c.startingNodeId))).toEqual(
      new Set(EXPECTED_SPAWNS)
    );
    expect(new Set(cast.flatMap((c) => c.startingItems))).toEqual(
      new Set(EXPECTED_ITEMS)
    );

    const injured = cast.filter((c) => c.startingHp === 50);
    const healthy = cast.filter((c) => c.startingHp === 100);
    expect(injured).toHaveLength(1);
    expect(healthy).toHaveLength(3);

    for (const member of cast) {
      expect(map.playerPositions?.[member.id]).toBe(member.startingNodeId);
    }
  });

  it('includes injured survivor and doctor/security informants on valid zones', () => {
    const map = bp.initialWorldState.sceneMap!;
    const nodeSet = new Set(map.nodes.map((n) => n.id));
    const npcs = bp.npcs!;
    expect(npcs.length).toBeGreaterThanOrEqual(2);
    for (const npc of npcs) {
      expect(nodeSet.has(npc.nodeId)).toBe(true);
    }
    expect(npcs.some((n) => n.name.includes('ผู้รอดชีวิต'))).toBe(true);
    expect(
      npcs.some((n) => n.name.includes('หมอ') || n.name.includes('รปภ.'))
    ).toBe(true);
  });

  it('runs Demo Mode turn simulation and bot movement cleanly without API keys', async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    const prevKeys = process.env.GEMINI_API_KEYS;
    const prevLocal = process.env.IVOICE_OPENAI_BASE_URL;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEYS;
    delete process.env.IVOICE_OPENAI_BASE_URL;

    try {
      let state = createGameState(bp);
      const initialTurnCount = state.turnCount;
      const turn = await generateNextTurn(
        bp,
        state,
        'คว้าขวานดับเพลิงแล้วแง้มประตูเข้าไปตรวจห้องผ่าตัด 2',
        0
      );
      expect(turn.mode).toBe('demo');
      expect(turn.segments.length).toBeGreaterThan(0);
      expect(bp.cast.tape.voiceName).toBe('Orus');
      expect(bp.cast.tape.dspProfile).toBe('intercom');
      expect(bp.openingTurn.segments.some((s) => s.speaker === 'mint')).toBe(true);
      expect(bp.openingTurn.segments.some((s) => s.speaker === 'tape')).toBe(true);
      expect(turn.segments.some((s) => s.speaker === 'mint')).toBe(true);
      state = applyTurnToGameState(
        state,
        turn,
        'คว้าขวานดับเพลิงแล้วแง้มประตูเข้าไปตรวจห้องผ่าตัด 2'
      );
      expect(state.turnCount).toBe(initialTurnCount + 1);

      const map = bp.initialWorldState.sceneMap!;
      const nodeSet = new Set(map.nodes.map((n) => n.id));
      const assignments: CastAssignment[] = bp.playableCast!.map((c, i) => ({
        castId: c.id,
        controller: i === 0 ? 'human' : 'bot',
        playerName: c.name,
      }));
      const botResult = advanceBotCastMembers({
        sceneMap: map,
        positions: { ...map.playerPositions! },
        inventories: Object.fromEntries(
          bp.playableCast!.map((c) => [c.id, [...c.startingItems]])
        ),
        cast: bp.playableCast!,
        assignments,
        goalNodeId: WARD_ZERO_GOAL_NODE,
      });
      for (const pos of Object.values(botResult.positions)) {
        expect(nodeSet.has(pos)).toBe(true);
      }
      expect(botResult.positions.cast_art).toBe('er_room');
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
      if (prevKeys !== undefined) process.env.GEMINI_API_KEYS = prevKeys;
      if (prevLocal !== undefined)
        process.env.IVOICE_OPENAI_BASE_URL = prevLocal;
    }
  });
});
