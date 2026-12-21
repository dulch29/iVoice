/**
 * Combat rules for the "หมอผีล่าค่าหัว" episode (tasks/plan-ep-loykrathong-combat.md).
 *
 * Pure functions only: the server resolves each round here BEFORE asking the AI
 * to narrate, so the story can never contradict the numbers. Solo and
 * multiplayer share one ruleset; only the number of exorcists changes.
 */

export type Tool = 'holy_water' | 'fire' | 'talisman' | 'charm';
export type School = Tool;
export type GhostKind = 'phrai' | 'krasue' | 'bell_boss';
export type ZoneId = 'pier' | 'krathong_stall' | 'holy_well' | 'fair_ground' | 'sala' | 'bell_yard';
export type SceneObject = 'boat' | 'jujube' | 'ice' | 'bell_rope';

export interface Exorcist {
  id: string;
  name: string;
  school: School;
  hearts: number;
  maxHearts: number;
  charges: Record<Tool, number>;
  bounty: number;
  exhausted: boolean;
  /** Rounds this exorcist cannot act (dragged into the water by the phi phrai). */
  stunnedRounds: number;
}

export interface Ghost {
  kind: GhostKind;
  hp: number;
  maxHp: number;
  bounty: number;
  /** Rounds left in which the ghost is pinned by a talisman (counts the current round). */
  pinRounds: number;
  /** Rounds left in which the krasue hangs low enough for fire to reach it. */
  loweredRounds: number;
}

export type Telegraph =
  | { kind: 'single'; targetId: string }
  | { kind: 'all' }
  | { kind: 'big_warning'; targetId: string }
  | { kind: 'big'; targetId: string };

export interface CombatState {
  exorcists: Exorcist[];
  ghost: Ghost;
  telegraph: Telegraph;
  round: number;
  /** Scene objects already used up (ice, bell rope). */
  usedObjects: SceneObject[];
  /** The sala refill can only happen once per night. */
  salaUsed: boolean;
}

export interface RoundInput {
  exorcistId: string;
  text: string;
  /** When the player finished speaking; earlier acts first and wins a kill race. */
  submittedAt: number;
}

export type ParsedAction =
  | { type: 'tool'; tool: Tool; charmMode?: 'guard' | 'heal' | 'revive' }
  | { type: 'scene'; object: SceneObject }
  | { type: 'dodge' }
  | { type: 'idle' };

export type CombatEvent =
  | { type: 'hit'; by: string; damage: number; weakness: boolean }
  | { type: 'immune'; by: string; reason: 'airborne' | 'not_pinned' }
  | { type: 'pinned'; by: string; rounds: number }
  | { type: 'guarded'; by: string; target: string }
  | { type: 'healed'; by: string; target: string; amount: number }
  | { type: 'revived'; by: string; target: string }
  | { type: 'lowered'; by: string }
  | { type: 'wave_cancelled'; by: string }
  | { type: 'no_charge'; by: string; tool: Tool }
  | { type: 'object_missing'; by: string; object: SceneObject }
  | { type: 'skipped'; who: string; reason: 'exhausted' | 'stunned' }
  | { type: 'dodged'; target: string }
  | { type: 'blocked'; target: string }
  | { type: 'hurt'; target: string; amount: number }
  | { type: 'dragged'; target: string }
  | { type: 'exhausted'; target: string }
  | { type: 'ghost_sent'; by: string; bounty: number; styleBonus: boolean }
  | { type: 'ghost_phase'; phase: number };

export interface RoundResult {
  state: CombatState;
  events: CombatEvent[];
  outcome: 'continue' | 'ghost_sent' | 'all_exhausted';
}

// ---------------------------------------------------------------------------
// Numbers from the plan (section 2–4)
// ---------------------------------------------------------------------------

const BASE_CHARGES: Record<Tool, number> = { holy_water: 3, fire: 3, talisman: 2, charm: 2 };
const TOOL_DAMAGE: Record<'holy_water' | 'fire', number> = { holy_water: 1, fire: 2 };
const GHOSTS: Record<GhostKind, { hp: number; perExtra: number; bounty: number }> = {
  phrai: { hp: 4, perExtra: 2, bounty: 100 },
  krasue: { hp: 6, perExtra: 2, bounty: 200 },
  bell_boss: { hp: 9, perExtra: 3, bounty: 500 },
};
const STYLE_BONUS = 50;
const HELP_BONUS = 30;
const EXHAUSTED_PENALTY = 50;
const BIG_ATTACK_DAMAGE = 2;

const SCENE_OBJECTS: Record<SceneObject, { zone: ZoneId; once: boolean }> = {
  boat: { zone: 'pier', once: false },
  jujube: { zone: 'fair_ground', once: false },
  ice: { zone: 'fair_ground', once: true },
  bell_rope: { zone: 'bell_yard', once: true },
};

export const BOUNTY_TITLES: ReadonlyArray<{ min: number; title: string }> = [
  { min: 800, title: 'หมอผีอันดับหนึ่งแห่งคลองบางกอก' },
  { min: 500, title: 'หมอผีมือฉมัง' },
  { min: 200, title: 'หมอผีประจำวัด' },
  { min: 0, title: 'หมอผีฝึกหัด' },
];

export function titleForBounty(bounty: number): string {
  return BOUNTY_TITLES.find((t) => bounty >= t.min)?.title ?? 'หมอผีฝึกหัด';
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

export function createExorcist(id: string, name: string, school: School, solo: boolean): Exorcist {
  const charges = { ...BASE_CHARGES };
  if (school !== 'fire') charges[school] += 1;
  const hearts = solo ? 4 : 3;
  return { id, name, school, hearts, maxHearts: hearts, charges, bounty: 0, exhausted: false, stunnedRounds: 0 };
}

export function createGhost(kind: GhostKind, exorcistCount: number): Ghost {
  const spec = GHOSTS[kind];
  const hp = spec.hp + spec.perExtra * Math.max(0, exorcistCount - 1);
  return { kind, hp, maxHp: hp, bounty: spec.bounty, pinRounds: 0, loweredRounds: 0 };
}

export function startFight(exorcists: Exorcist[], kind: GhostKind, state?: Pick<CombatState, 'usedObjects' | 'salaUsed'>): CombatState {
  const fresh: CombatState = {
    exorcists: exorcists.map((e) => ({ ...e, charges: { ...e.charges }, stunnedRounds: 0 })),
    ghost: createGhost(kind, exorcists.length),
    telegraph: { kind: 'all' },
    round: 0,
    usedObjects: [...(state?.usedObjects ?? [])],
    salaUsed: state?.salaUsed ?? false,
  };
  return { ...fresh, telegraph: nextTelegraph(fresh) };
}

/** Boss phase from remaining power: 1 → weak to fire, 2 → holy water, 3 → only hurt while pinned. */
export function bossPhase(ghost: Ghost): 1 | 2 | 3 {
  if (ghost.kind !== 'bell_boss') return 1;
  if (ghost.hp > (ghost.maxHp * 2) / 3) return 1;
  if (ghost.hp > ghost.maxHp / 3) return 2;
  return 3;
}

// ---------------------------------------------------------------------------
// Reading what a player said
// ---------------------------------------------------------------------------

const SCENE_WORDS: ReadonlyArray<readonly [SceneObject, RegExp]> = [
  ['bell_rope', /เชือก/],
  ['jujube', /พุทรา|เขย่า/],
  ['ice', /น้ำแข็ง/],
  ['boat', /เรือ/],
];

export function parseAction(text: string): ParsedAction {
  const t = text.trim();
  for (const [object, words] of SCENE_WORDS) {
    if (words.test(t)) return { type: 'scene', object };
  }
  if (/ยันต์|แปะ/.test(t)) return { type: 'tool', tool: 'talisman' };
  if (/ตะกรุด|เครื่องราง|ระฆังมือ/.test(t) || /^(?:ช่วย)?กัน(?:ให้|ไว้)?/.test(t)) {
    const charmMode = /ปลุก|ฟื้น/.test(t) ? 'revive' : /ฮีล|รักษา|เติมพลัง/.test(t) ? 'heal' : 'guard';
    return { type: 'tool', tool: 'charm', charmMode };
  }
  if (/น้ำมนต์|สาด/.test(t)) return { type: 'tool', tool: 'holy_water' };
  if (/คบเพลิง|ธูป|เผา|จุดไฟ|ไฟ(?!ฉาย)/.test(t)) return { type: 'tool', tool: 'fire' };
  if (/หลบ|กระโดด|ถอย|หนี|หมอบ/.test(t)) return { type: 'dodge' };
  return { type: 'idle' };
}

/** Other exorcists named in the line, in the order they appear. */
function namedTargets(text: string, exorcists: Exorcist[], selfId: string): Exorcist[] {
  return exorcists
    .filter((e) => e.id !== selfId && text.includes(e.name))
    .sort((a, b) => text.indexOf(a.name) - text.indexOf(b.name));
}

// ---------------------------------------------------------------------------
// Telegraphs: what Paimon announces for the next round
// ---------------------------------------------------------------------------

export function nextTelegraph(state: CombatState): Telegraph {
  const active = state.exorcists.filter((e) => !e.exhausted);
  const pick = (offset = 0) =>
    (active.length ? active : state.exorcists)[(state.round + offset) % Math.max(1, (active.length || state.exorcists.length))].id;

  if (state.telegraph.kind === 'big_warning') {
    return { kind: 'big', targetId: state.telegraph.targetId };
  }
  const { ghost } = state;
  const hasBigAttack = ghost.kind !== 'phrai';
  // Every third round the krasue and the boss wind up a big attack
  if (hasBigAttack && state.round % 3 === 1) return { kind: 'big_warning', targetId: pick() };
  if (ghost.kind === 'bell_boss' && bossPhase(ghost) === 2) return { kind: 'all' };
  return { kind: 'single', targetId: pick() };
}

// ---------------------------------------------------------------------------
// One round
// ---------------------------------------------------------------------------

export function resolveRound(prev: CombatState, inputs: RoundInput[], zone: ZoneId): RoundResult {
  const state: CombatState = structuredClone(prev);
  const events: CombatEvent[] = [];
  const { ghost } = state;
  const byId = new Map(state.exorcists.map((e) => [e.id, e]));
  const pinnedNow = ghost.pinRounds > 0;
  const loweredNow = ghost.loweredRounds > 0;
  const phase = bossPhase(ghost);
  let newPinRounds = 0;
  let newLoweredRounds = 0;
  let waveCancelled = false;
  const dodging = new Set<string>();
  const guarded = new Set<string>();
  let killedBy: { id: string; weakness: boolean } | undefined;

  const ordered = [...inputs].sort((a, b) => a.submittedAt - b.submittedAt);
  const acted = new Set<string>();

  for (const input of ordered) {
    const me = byId.get(input.exorcistId);
    if (!me || acted.has(me.id)) continue;
    acted.add(me.id);
    if (me.exhausted) {
      events.push({ type: 'skipped', who: me.id, reason: 'exhausted' });
      continue;
    }
    if (me.stunnedRounds > 0) {
      events.push({ type: 'skipped', who: me.id, reason: 'stunned' });
      continue;
    }

    const action = parseAction(input.text);
    if (action.type === 'idle') continue;
    if (action.type === 'dodge') {
      dodging.add(me.id);
      continue;
    }

    if (action.type === 'scene') {
      const spec = SCENE_OBJECTS[action.object];
      if (spec.zone !== zone || state.usedObjects.includes(action.object)) {
        events.push({ type: 'object_missing', by: me.id, object: action.object });
        continue;
      }
      if (spec.once) state.usedObjects.push(action.object);
      if (action.object === 'jujube') {
        if (ghost.kind === 'krasue') {
          newLoweredRounds = 2;
          events.push({ type: 'lowered', by: me.id });
        }
        continue;
      }
      if (action.object === 'bell_rope') {
        waveCancelled = true;
        events.push({ type: 'wave_cancelled', by: me.id });
        continue;
      }
      // Boat hits like fire-strength, ice counts as holy water
      const element = action.object === 'ice' ? 'water' : 'none';
      const base = action.object === 'boat' ? 2 : 1;
      if (!killedBy) killedBy = strike(me, base, element);
      continue;
    }

    // Tools
    const tool = action.tool;
    if (me.charges[tool] <= 0) {
      events.push({ type: 'no_charge', by: me.id, tool });
      continue;
    }

    if (tool === 'talisman') {
      me.charges.talisman -= 1;
      const rounds = me.school === 'talisman' ? 2 : 1;
      newPinRounds = Math.max(newPinRounds, rounds);
      events.push({ type: 'pinned', by: me.id, rounds });
      continue;
    }

    if (tool === 'charm') {
      const others = namedTargets(input.text, state.exorcists, me.id);
      const mode = action.charmMode ?? 'guard';
      const strong = me.school === 'charm';
      if (mode === 'revive') {
        const target = others.find((o) => o.exhausted) ?? state.exorcists.find((o) => o.exhausted && o.id !== me.id);
        if (!target) continue;
        me.charges.charm -= 1;
        target.exhausted = false;
        target.hearts = 1;
        me.bounty += HELP_BONUS;
        events.push({ type: 'revived', by: me.id, target: target.id });
        continue;
      }
      if (mode === 'heal') {
        const target = others[0] ?? me;
        me.charges.charm -= 1;
        const amount = Math.min(strong ? 2 : 1, target.maxHearts - target.hearts);
        target.hearts += amount;
        if (target.id !== me.id) me.bounty += HELP_BONUS;
        events.push({ type: 'healed', by: me.id, target: target.id, amount });
        continue;
      }
      // Guard: self unless someone is named; the charm school covers two people
      me.charges.charm -= 1;
      const targets = others.length ? others : [me];
      if (strong && targets.length === 1 && targets[0].id !== me.id) targets.push(me);
      for (const target of targets.slice(0, strong ? 2 : 1)) {
        guarded.add(target.id);
        if (target.id !== me.id) me.bounty += HELP_BONUS;
        events.push({ type: 'guarded', by: me.id, target: target.id });
      }
      continue;
    }

    // Damage tools
    me.charges[tool] -= 1;
    const base = TOOL_DAMAGE[tool] + (me.school === tool ? 1 : 0);
    if (!killedBy) killedBy = strike(me, base, tool === 'fire' ? 'fire' : 'water');
  }

  function strike(me: Exorcist, base: number, element: 'fire' | 'water' | 'none') {
    if (ghost.hp <= 0) return undefined;
    if (ghost.kind === 'krasue' && element === 'fire' && !loweredNow) {
      events.push({ type: 'immune', by: me.id, reason: 'airborne' });
      return undefined;
    }
    if (ghost.kind === 'bell_boss' && phase === 3 && !pinnedNow) {
      events.push({ type: 'immune', by: me.id, reason: 'not_pinned' });
      return undefined;
    }
    const weakness =
      (ghost.kind === 'phrai' && element === 'fire') ||
      (ghost.kind === 'krasue' && element === 'water') ||
      (ghost.kind === 'bell_boss' && ((phase === 1 && element === 'fire') || (phase === 2 && element === 'water')));
    const damage = (base + (pinnedNow ? 1 : 0)) * (weakness ? 2 : 1);
    ghost.hp = Math.max(0, ghost.hp - damage);
    events.push({ type: 'hit', by: me.id, damage, weakness });
    return ghost.hp === 0 ? { id: me.id, weakness } : undefined;
  }

  if (killedBy) {
    const winner = byId.get(killedBy.id)!;
    const bonus = killedBy.weakness ? STYLE_BONUS : 0;
    winner.bounty += ghost.bounty + bonus;
    events.push({ type: 'ghost_sent', by: winner.id, bounty: ghost.bounty, styleBonus: killedBy.weakness });
    for (const e of state.exorcists) e.stunnedRounds = 0;
    state.round += 1;
    return { state, events, outcome: 'ghost_sent' };
  }

  if (ghost.kind === 'bell_boss' && bossPhase(ghost) !== phase) {
    events.push({ type: 'ghost_phase', phase: bossPhase(ghost) });
  }

  // The ghost answers, unless a talisman holds it this round
  if (!pinnedNow) {
    const hurt = (target: Exorcist, amount: number, canDodge: boolean) => {
      if (target.exhausted) return false;
      if (guarded.has(target.id)) {
        events.push({ type: 'blocked', target: target.id });
        return false;
      }
      if (canDodge && dodging.has(target.id)) {
        events.push({ type: 'dodged', target: target.id });
        return false;
      }
      target.hearts = Math.max(0, target.hearts - amount);
      events.push({ type: 'hurt', target: target.id, amount });
      if (target.hearts === 0) {
        target.exhausted = true;
        target.bounty = Math.max(0, target.bounty - EXHAUSTED_PENALTY);
        events.push({ type: 'exhausted', target: target.id });
      }
      return true;
    };
    const t = state.telegraph;
    if (t.kind === 'single') {
      const target = byId.get(t.targetId);
      if (target && hurt(target, 1, true) && ghost.kind === 'phrai' && !target.exhausted) {
        target.stunnedRounds = 2; // counts down to 1 at round end: misses the next round
        events.push({ type: 'dragged', target: target.id });
      }
    } else if (t.kind === 'all' && !waveCancelled) {
      for (const target of state.exorcists) hurt(target, 1, true);
    } else if (t.kind === 'big') {
      const target = byId.get(t.targetId);
      if (target) hurt(target, BIG_ATTACK_DAMAGE, false);
    }
  }

  for (const e of state.exorcists) e.stunnedRounds = Math.max(0, e.stunnedRounds - 1);
  ghost.pinRounds = Math.max(pinnedNow ? ghost.pinRounds - 1 : 0, newPinRounds);
  ghost.loweredRounds = Math.max(loweredNow ? ghost.loweredRounds - 1 : 0, newLoweredRounds);
  state.round += 1;

  const allDown = state.exorcists.every((e) => e.exhausted);
  if (!allDown) state.telegraph = nextTelegraph(state);
  return { state, events, outcome: allDown ? 'all_exhausted' : 'continue' };
}

// ---------------------------------------------------------------------------
// Refill stops between fights
// ---------------------------------------------------------------------------

export function refillAt(state: Pick<CombatState, 'exorcists' | 'salaUsed'>, zone: ZoneId): { exorcists: Exorcist[]; salaUsed: boolean; refilled: boolean } {
  const full = (e: Exorcist, tool: Tool) =>
    BASE_CHARGES[tool] + (e.school === tool && tool !== 'fire' ? 1 : 0);
  const tools: Tool[] =
    zone === 'krathong_stall' ? ['fire'] : zone === 'holy_well' ? ['holy_water'] : zone === 'sala' && !state.salaUsed ? ['talisman', 'charm'] : [];
  const exorcists = state.exorcists.map((e) => {
    const charges = { ...e.charges };
    for (const tool of tools) charges[tool] = full(e, tool);
    return { ...e, charges };
  });
  return { exorcists, salaUsed: state.salaUsed || (zone === 'sala' && tools.length > 0), refilled: tools.length > 0 };
}
