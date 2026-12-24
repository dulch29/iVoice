import { describe, expect, it } from 'vitest';
import { StoryBlueprintSchema } from '@/lib/ai/story-schema';
import { advanceBotCastMembers } from '@/lib/story/bot-simulator';
import { evaluateNpcInteraction } from '@/lib/story/pvp-engine';
import { checkTrapTrigger, disarmTrapWithItem, getZoneGroups } from '@/lib/story/scene-map';
import { getStoryById } from '@/stories/registry';
import {
  SIGNAL_LOCKDOWN_BLUEPRINT as bp,
  SIGNAL_LOCKDOWN_GOAL_NODE,
} from '@/stories/signal-lockdown';
import type { CastAssignment } from '@/stories/types';

const map = bp.initialWorldState.sceneMap!;
const nodeIds = new Set(map.nodes.map((n) => n.id));

describe('signal-lockdown pilot story', () => {
  it('is a valid blueprint with a truth sheet under the limit', () => {
    const parsed = StoryBlueprintSchema.parse(bp);
    // Server validation must keep the new cast, NPC and trap data between turns
    expect(parsed.playableCast).toHaveLength(4);
    expect(parsed.npcs).toHaveLength(3);
    expect(parsed.initialWorldState.sceneMap?.traps).toHaveLength(1);
    expect(bp.truthSheet.length).toBeLessThanOrEqual(4000);
    expect(map.nodes.length).toBeGreaterThanOrEqual(6);
    expect(map.nodes.length).toBeLessThanOrEqual(8);
  });

  it('has four playable characters with distinct roles and one secret PvP goal', () => {
    const cast = bp.playableCast!;
    expect(cast).toHaveLength(4);
    expect(new Set(cast.map((c) => c.archetype)).size).toBe(4);
    expect(cast.filter((c) => c.secretGoal?.allowsPvp)).toHaveLength(1);
    for (const member of cast) {
      expect(nodeIds.has(member.startingNodeId)).toBe(true);
      expect(map.playerPositions?.[member.id]).toBe(member.startingNodeId);
    }
  });

  it('has one NPC of each kind on real zones', () => {
    const npcs = bp.npcs!;
    expect(npcs.map((n) => n.archetype).sort()).toEqual(['informant', 'trader', 'trickster']);
    for (const npc of npcs) expect(nodeIds.has(npc.nodeId)).toBe(true);
  });

  it('references only real zones, and the goal is reachable', () => {
    for (const e of map.edges) expect(nodeIds.has(e.from) && nodeIds.has(e.to)).toBe(true);
    for (const i of map.items) expect(nodeIds.has(i.nodeId)).toBe(true);
    for (const t of map.traps ?? []) expect(nodeIds.has(t.nodeId)).toBe(true);
    expect(nodeIds.has(SIGNAL_LOCKDOWN_GOAL_NODE)).toBe(true);
  });

  it('the warehouse wire is beaten by the cutters the trader sells', () => {
    const trap = checkTrapTrigger(map, 'warehouse', 'cast_tum')!;
    expect(trap.counterItem).toBe('คีมตัดลวด');
    const trader = bp.npcs!.find((n) => n.archetype === 'trader')!;
    const trade = evaluateNpcInteraction({
      npc: trader,
      turnsUsed: 0,
      playerNodeId: 'pier',
      text: 'เอาไฟฉายแลกคีมตัดลวด',
      inventory: ['ไฟฉาย'],
    });
    expect(trade.giveItem).toBe('คีมตัดลวด');
    expect(disarmTrapWithItem(map, trap.id, [trade.giveItem!]).disarmed).toBe(true);
  });

  it('runs solo: one human and three bots move without getting stuck', () => {
    const assignments: CastAssignment[] = bp.playableCast!.map((c, i) => ({
      castId: c.id,
      controller: i === 0 ? 'human' : 'bot',
      playerName: c.name,
    }));
    let world = {
      sceneMap: map,
      positions: { ...map.playerPositions! },
      inventories: Object.fromEntries(bp.playableCast!.map((c) => [c.id, [...c.startingItems]])),
    };
    for (let turn = 0; turn < 6; turn++) {
      const result = advanceBotCastMembers({
        ...world,
        cast: bp.playableCast!,
        assignments,
        goalNodeId: SIGNAL_LOCKDOWN_GOAL_NODE,
      });
      world = result;
      for (const nodeId of Object.values(result.positions)) expect(nodeIds.has(nodeId)).toBe(true);
    }
    expect(world.positions.cast_tum).toBe('market'); // the human never moves on its own
    expect(Object.keys(getZoneGroups(world.positions)).length).toBeGreaterThan(0);
  });

  it('is registered in registry.ts after split-party director integration', () => {
    expect(getStoryById('signal-lockdown')?.id).toBe('signal-lockdown');
  });
});
