/**
 * Zero-LLM bot backfill (Task 1.4, docs/IVOICE_TECHNICAL_DESIGN.md §1.2–1.3).
 *
 * Characters without a human player act by simple utility rules on the scene
 * map: at most one step or one action per turn, deterministic, 0 tokens.
 * Only events a human can witness (same zone, or a cross-zone catalyst) are
 * meant to reach the director; the rest update state silently.
 */
import { armTrap, checkTrapTrigger, getAdjacentNodes, springTrap } from '@/lib/story/scene-map';
import type {
  BotArchetype,
  CastAssignment,
  PlayableCastMember,
  SceneMapState,
  SceneMapTrap,
} from '@/stories/types';

export type CastCondition = 'ok' | 'hurt' | 'stunned' | 'trapped';

export type BotEventKind =
  | 'move'
  | 'pick_up'
  | 'arm_trap'
  | 'unblock'
  | 'rescue'
  | 'catalyst'
  | 'trap_triggered'
  | 'wait';

export interface BotEvent {
  castId: string;
  kind: BotEventKind;
  fromNodeId: string;
  nodeId: string;
  item?: string;
  trapId?: string;
  targetCastId?: string;
  /** True when other zones notice it (a lure, a noise): always in the spotlight. */
  crossZone: boolean;
  /** Short Thai summary for the director (~1 line). */
  summary: string;
}

export interface BotWorld {
  sceneMap: SceneMapState;
  /** castId → nodeId */
  positions: Record<string, string>;
  /** castId → items carried */
  inventories: Record<string, string[]>;
  /** castId → condition; missing means ok */
  conditions?: Record<string, CastCondition>;
}

export interface AdvanceBotsInput extends BotWorld {
  cast: PlayableCastMember[];
  assignments: CastAssignment[];
  /** Zone the story wants the party to reach (main objective). */
  goalNodeId?: string;
  /** Exit zones schemers lay traps toward; defaults to landmark nodes. */
  exitNodeIds?: string[];
  /** Items a schemer can turn into a trap. */
  trapItemPattern?: RegExp;
}

export interface AdvanceBotsResult extends BotWorld {
  events: BotEvent[];
  /** Events worth narrating to the human players this turn. */
  spotlight: BotEvent[];
}

const DEFAULT_TRAP_ITEMS = /กับดัก|เชือก|ลวด|ตาข่าย|กระดิ่ง|พลุ/;
const IN_TROUBLE: ReadonlySet<CastCondition> = new Set(['hurt', 'stunned', 'trapped']);

// ---------------------------------------------------------------------------
// Map helpers
// ---------------------------------------------------------------------------

/** Next node on the shortest unblocked path from `from` to any target, or undefined. */
function stepToward(map: SceneMapState, from: string, targets: ReadonlySet<string>): string | undefined {
  if (targets.size === 0 || targets.has(from)) return undefined;
  const firstStep = new Map<string, string>();
  const queue: string[] = [];
  for (const node of getAdjacentNodes(map, from)) {
    if (firstStep.has(node.id)) continue;
    firstStep.set(node.id, node.id);
    queue.push(node.id);
  }
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    if (targets.has(id)) return firstStep.get(id);
    for (const next of getAdjacentNodes(map, id)) {
      if (next.id === from || firstStep.has(next.id)) continue;
      firstStep.set(next.id, firstStep.get(id)!);
      queue.push(next.id);
    }
  }
  return undefined;
}

function distance(map: SceneMapState, from: string, to: string): number {
  if (from === to) return 0;
  const seen = new Set([from]);
  let frontier = [from];
  for (let d = 1; frontier.length > 0; d++) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const node of getAdjacentNodes(map, id)) {
        if (seen.has(node.id)) continue;
        if (node.id === to) return d;
        seen.add(node.id);
        next.push(node.id);
      }
    }
    frontier = next;
  }
  return Number.POSITIVE_INFINITY;
}

function label(map: SceneMapState, nodeId: string): string {
  return map.nodes.find((n) => n.id === nodeId)?.label ?? nodeId;
}

// ---------------------------------------------------------------------------
// One bot, one decision
// ---------------------------------------------------------------------------

type Decision =
  | { kind: 'move'; to: string; why?: 'flee' | 'lure' }
  | { kind: 'pick_up'; item: string }
  | { kind: 'arm_trap'; item: string }
  | { kind: 'unblock'; with: string }
  | { kind: 'rescue'; target: string }
  | { kind: 'catalyst' }
  | { kind: 'wait' };

function decide(
  archetype: BotArchetype,
  castId: string,
  here: string,
  world: BotWorld,
  input: AdvanceBotsInput,
  humanCastIds: ReadonlySet<string>
): Decision {
  const map = world.sceneMap;
  const spottedHere = map.items.find((item) => item.status === 'spotted' && item.nodeId === here);
  const spottedNodes = new Set(map.items.filter((i) => i.status === 'spotted').map((i) => i.nodeId));
  const threat = map.threatNodeId;
  const goal = input.goalNodeId;
  const conditions = world.conditions ?? {};
  const troubled = Object.entries(world.positions)
    .filter(([id]) => id !== castId && IN_TROUBLE.has(conditions[id] ?? 'ok'))
    .map(([id, nodeId]) => ({ id, nodeId }));
  const move = (targets: Iterable<string>, why?: 'flee' | 'lure'): Decision | undefined => {
    const to = stepToward(map, here, new Set(targets));
    return to ? { kind: 'move', to, ...(why ? { why } : {}) } : undefined;
  };

  switch (archetype) {
    case 'bold': {
      // A teammate in trouble first, then danger or the goal; draw the threat off
      const rescueHere = troubled.find((t) => t.nodeId === here);
      if (rescueHere) return { kind: 'rescue', target: rescueHere.id };
      if (threat && here === threat) return { kind: 'catalyst' };
      const dangerNodes = map.nodes.filter((n) => n.kind === 'danger').map((n) => n.id);
      return (
        move(troubled.map((t) => t.nodeId)) ??
        move(threat ? [threat] : [], 'lure') ??
        move(goal ? [goal] : dangerNodes) ?? { kind: 'wait' }
      );
    }
    case 'cautious': {
      if (threat && (here === threat || distance(map, here, threat) <= 1)) {
        const safest = getAdjacentNodes(map, here)
          .filter((n) => n.id !== threat && n.kind !== 'danger')
          .sort((a, b) => distance(map, b.id, threat) - distance(map, a.id, threat))[0];
        if (safest && distance(map, safest.id, threat) > distance(map, here, threat)) {
          return { kind: 'move', to: safest.id, why: 'flee' };
        }
      }
      if (spottedHere) return { kind: 'pick_up', item: spottedHere.name };
      return { kind: 'wait' };
    }
    case 'planner': {
      if (spottedHere) return { kind: 'pick_up', item: spottedHere.name };
      const carried = world.inventories[castId] ?? [];
      const blockedHere = map.edges.find((e) => e.blocked && (e.from === here || e.to === here));
      if (blockedHere && carried.length > 0) return { kind: 'unblock', with: carried[0] };
      const blockedEnds = map.edges.filter((e) => e.blocked).flatMap((e) => [e.from, e.to]);
      return move(spottedNodes) ?? (carried.length > 0 ? move(blockedEnds) : undefined) ?? { kind: 'wait' };
    }
    case 'schemer': {
      const pattern = input.trapItemPattern ?? DEFAULT_TRAP_ITEMS;
      const trapItem = (world.inventories[castId] ?? []).find((item) => pattern.test(item));
      const exits =
        input.exitNodeIds ?? map.nodes.filter((n) => n.kind === 'landmark').map((n) => n.id);
      if (trapItem) {
        const alreadyTrapped = map.traps?.some((t) => t.armed && t.nodeId === here);
        const onExitRoute = exits.some((exit) => exit === here || distance(map, here, exit) <= 1);
        if (onExitRoute && !alreadyTrapped) return { kind: 'arm_trap', item: trapItem };
        return move(exits) ?? (!alreadyTrapped ? { kind: 'arm_trap', item: trapItem } : { kind: 'wait' });
      }
      if (spottedHere && pattern.test(spottedHere.name)) return { kind: 'pick_up', item: spottedHere.name };
      const trapItemNodes = map.items
        .filter((i) => i.status === 'spotted' && pattern.test(i.name))
        .map((i) => i.nodeId);
      return move(trapItemNodes) ?? (spottedHere ? { kind: 'pick_up', item: spottedHere.name } : { kind: 'wait' });
    }
    case 'support': {
      const rescueHere = troubled.find((t) => t.nodeId === here);
      if (rescueHere) return { kind: 'rescue', target: rescueHere.id };
      const humanNodes = [...humanCastIds].map((id) => world.positions[id]).filter(Boolean);
      if (troubled.length > 0) return move(troubled.map((t) => t.nodeId)) ?? { kind: 'wait' };
      return (humanNodes.includes(here) ? undefined : move(humanNodes)) ?? { kind: 'wait' };
    }
  }
}

// ---------------------------------------------------------------------------
// Turn
// ---------------------------------------------------------------------------

/**
 * Advances every bot-controlled character by one decision. Bots act in cast
 * order and see each other's moves from earlier in the same turn. Stunned or
 * trapped bots lose their turn and recover to ok afterwards.
 */
export function advanceBotCastMembers(input: AdvanceBotsInput): AdvanceBotsResult {
  let sceneMap = input.sceneMap;
  const positions = { ...input.positions };
  const inventories = Object.fromEntries(
    Object.entries(input.inventories).map(([id, items]) => [id, [...items]])
  );
  const conditions: Record<string, CastCondition> = { ...(input.conditions ?? {}) };
  const events: BotEvent[] = [];
  const botIds = new Set(input.assignments.filter((a) => a.controller === 'bot').map((a) => a.castId));
  const humanIds = new Set(input.assignments.filter((a) => a.controller === 'human').map((a) => a.castId));
  const name = (id: string) => input.cast.find((c) => c.id === id)?.name ?? id;

  for (const member of input.cast) {
    if (!botIds.has(member.id)) continue;
    const here = positions[member.id] ?? member.startingNodeId;
    positions[member.id] = here;
    const condition = conditions[member.id] ?? 'ok';
    if (condition === 'stunned' || condition === 'trapped') {
      conditions[member.id] = 'ok';
      continue;
    }

    const world: BotWorld = { sceneMap, positions, inventories, conditions };
    const decision = decide(member.archetype, member.id, here, world, input, humanIds);
    const base = { castId: member.id, fromNodeId: here, nodeId: here, crossZone: false };

    switch (decision.kind) {
      case 'move': {
        positions[member.id] = decision.to;
        const lure = decision.why === 'lure';
        events.push({
          ...base,
          kind: 'move',
          nodeId: decision.to,
          crossZone: lure,
          summary: lure
            ? `${name(member.id)}ส่งเสียงดังล่อภัยออกไปทาง${label(sceneMap, decision.to)}`
            : `${name(member.id)}เดินไปที่${label(sceneMap, decision.to)}`,
        });
        const trap = checkTrapTrigger(sceneMap, decision.to, member.id);
        if (trap) {
          sceneMap = springTrap(sceneMap, trap.id);
          conditions[member.id] = 'trapped';
          events.push({
            ...base,
            kind: 'trap_triggered',
            nodeId: decision.to,
            trapId: trap.id,
            crossZone: trap.kind === 'alarm',
            summary: `${name(member.id)}เหยียบกับดักของ${name(trap.ownerCastId)}`,
          });
        }
        break;
      }
      case 'pick_up': {
        const item = sceneMap.items.find(
          (i) => i.status === 'spotted' && i.nodeId === here && i.name === decision.item
        );
        if (!item) break;
        sceneMap = {
          ...sceneMap,
          items: sceneMap.items.map((i) => (i === item ? { ...i, status: 'carried' } : i)),
        };
        (inventories[member.id] ??= []).push(item.name);
        events.push({ ...base, kind: 'pick_up', item: item.name, summary: `${name(member.id)}เก็บ${item.name}` });
        break;
      }
      case 'arm_trap': {
        const trap: SceneMapTrap = {
          id: `trap_${member.id}_${here}`,
          nodeId: here,
          ownerCastId: member.id,
          kind: 'snare',
          armed: true,
        };
        sceneMap = armTrap(sceneMap, trap);
        inventories[member.id] = (inventories[member.id] ?? []).filter((i) => i !== decision.item);
        events.push({
          ...base,
          kind: 'arm_trap',
          item: decision.item,
          trapId: trap.id,
          summary: `${name(member.id)}แอบวางกับดักไว้ที่${label(sceneMap, here)}`,
        });
        break;
      }
      case 'unblock': {
        sceneMap = {
          ...sceneMap,
          edges: sceneMap.edges.map((e) =>
            e.blocked && (e.from === here || e.to === here) ? { ...e, blocked: false } : e
          ),
        };
        events.push({
          ...base,
          kind: 'unblock',
          item: decision.with,
          crossZone: true,
          summary: `${name(member.id)}ใช้${decision.with}เปิดทางที่${label(sceneMap, here)}`,
        });
        break;
      }
      case 'rescue': {
        conditions[decision.target] = 'ok';
        events.push({
          ...base,
          kind: 'rescue',
          targetCastId: decision.target,
          summary: `${name(member.id)}เข้าไปช่วย${name(decision.target)}ไว้ได้ทัน`,
        });
        break;
      }
      case 'catalyst': {
        events.push({
          ...base,
          kind: 'catalyst',
          crossZone: true,
          summary: `${name(member.id)}เปิดศึกกับภัยที่${label(sceneMap, here)} ดึงความสนใจไว้ทั้งหมด`,
        });
        break;
      }
      case 'wait':
        break;
    }
  }

  const spotlight = spotlightBotEvents(events, humanIds, positions);
  return { sceneMap, positions, inventories, conditions, events, spotlight };
}

/**
 * Keeps only bot events a human can witness: in a zone where a human stands
 * (before or after the move), or a cross-zone catalyst everyone notices.
 */
export function spotlightBotEvents(
  events: BotEvent[],
  humanCastIds: ReadonlySet<string> | string[],
  positions: Record<string, string>
): BotEvent[] {
  const humans = new Set(humanCastIds);
  const watched = new Set([...humans].map((id) => positions[id]).filter(Boolean));
  return events.filter(
    (event) => event.crossZone || watched.has(event.nodeId) || watched.has(event.fromNodeId)
  );
}
