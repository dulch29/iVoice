import { describe, expect, it } from 'vitest';
import {
  bossPhase,
  createExorcist,
  createGhost,
  parseAction,
  refillAt,
  resolveRound,
  startFight,
  titleForBounty,
  type CombatState,
  type GhostKind,
  type RoundInput,
  type Telegraph,
} from '@/stories/ghost-bounty-combat';

const jay = () => createExorcist('jay', 'เจ', 'holy_water', false);
const mind = () => createExorcist('mind', 'มายด์', 'talisman', false);
const boss = () => createExorcist('boss', 'บอส', 'charm', false);

function fight(kind: GhostKind, exorcists = [jay(), mind(), boss()], telegraph?: Telegraph): CombatState {
  const state = startFight(exorcists, kind);
  return telegraph ? { ...state, telegraph } : state;
}

let clock = 0;
const say = (exorcistId: string, text: string): RoundInput => ({ exorcistId, text, submittedAt: ++clock });
const who = (state: CombatState, id: string) => state.exorcists.find((e) => e.id === id)!;

describe('setup', () => {
  it('scales ghost power with the number of exorcists', () => {
    expect(createGhost('phrai', 1).hp).toBe(4);
    expect(createGhost('phrai', 3).hp).toBe(8);
    expect(createGhost('krasue', 2).hp).toBe(8);
    expect(createGhost('bell_boss', 4).hp).toBe(18);
  });

  it('gives solo players an extra heart and schools an extra charge', () => {
    expect(createExorcist('a', 'เอ', 'fire', true).hearts).toBe(4);
    expect(createExorcist('a', 'เอ', 'fire', false).hearts).toBe(3);
    expect(jay().charges.holy_water).toBe(4);
    expect(createExorcist('a', 'เอ', 'fire', false).charges.fire).toBe(3);
  });

  it('hands out titles by bounty', () => {
    expect(titleForBounty(0)).toBe('หมอผีฝึกหัด');
    expect(titleForBounty(250)).toBe('หมอผีประจำวัด');
    expect(titleForBounty(800)).toBe('หมอผีอันดับหนึ่งแห่งคลองบางกอก');
  });
});

describe('reading what players say', () => {
  it.each([
    ['สาดน้ำมนต์ปิดงาน!', { type: 'tool', tool: 'holy_water' }],
    ['จุดไฟเผามันเลย', { type: 'tool', tool: 'fire' }],
    ['แปะยันต์ที่หน้าผากมัน', { type: 'tool', tool: 'talisman' }],
    ['ตะกรุดกันให้มายด์', { type: 'tool', tool: 'charm', charmMode: 'guard' }],
    ['ใช้เครื่องรางปลุกเจ', { type: 'tool', tool: 'charm', charmMode: 'revive' }],
    ['เขย่ากิ่งพุทรา!', { type: 'scene', object: 'jujube' }],
    ['ผลักเรือชนมัน', { type: 'scene', object: 'boat' }],
    ['กระโดดหลบ', { type: 'dodge' }],
    ['ขายประกันให้ผี', { type: 'idle' }],
  ])('%s', (text, expected) => {
    expect(parseAction(text)).toEqual(expected);
  });
});

describe('damage and weaknesses', () => {
  it('doubles damage on the weakness and adds the school bonus', () => {
    const state = fight('krasue', [jay(), mind(), boss()], { kind: 'single', targetId: 'boss' });
    const { events } = resolveRound(state, [say('jay', 'สาดน้ำมนต์')], 'fair_ground');
    expect(events).toContainEqual({ type: 'hit', by: 'jay', damage: 4, weakness: true });
  });

  it('fire cannot reach the floating krasue until the jujube is shaken', () => {
    const fire = createExorcist('fire', 'ไฟ', 'fire', true);
    let state = fight('krasue', [fire], { kind: 'single', targetId: 'fire' });
    let round = resolveRound(state, [say('fire', 'จุดไฟ')], 'fair_ground');
    expect(round.events).toContainEqual({ type: 'immune', by: 'fire', reason: 'airborne' });

    state = resolveRound(round.state, [say('fire', 'เขย่ากิ่งพุทรา')], 'fair_ground').state;
    round = resolveRound(state, [say('fire', 'จุดไฟ')], 'fair_ground');
    expect(round.events).toContainEqual({ type: 'hit', by: 'fire', damage: 3, weakness: false });
  });

  it('scene objects only work in their zone, and the ice only once', () => {
    const state = fight('krasue');
    expect(resolveRound(state, [say('jay', 'ผลักเรือ')], 'fair_ground').events).toContainEqual({
      type: 'object_missing',
      by: 'jay',
      object: 'boat',
    });
    const first = resolveRound(state, [say('jay', 'ขว้างน้ำแข็ง')], 'fair_ground');
    expect(first.events).toContainEqual({ type: 'hit', by: 'jay', damage: 2, weakness: true });
    const second = resolveRound(first.state, [say('mind', 'ขว้างน้ำแข็ง')], 'fair_ground');
    expect(second.events).toContainEqual({ type: 'object_missing', by: 'mind', object: 'ice' });
  });

  it('runs out of a tool', () => {
    const e = createExorcist('a', 'เอ', 'fire', true);
    e.charges.fire = 0;
    const { events } = resolveRound(fight('phrai', [e]), [say('a', 'จุดไฟ')], 'pier');
    expect(events).toContainEqual({ type: 'no_charge', by: 'a', tool: 'fire' });
  });
});

describe('talisman', () => {
  it('pins the ghost next round: no attack and everyone hits +1', () => {
    let state = fight('phrai', [jay(), mind(), boss()], { kind: 'single', targetId: 'boss' });
    state = resolveRound(state, [say('mind', 'แปะยันต์'), say('boss', 'หลบ')], 'pier').state;
    expect(state.ghost.pinRounds).toBe(2); // talisman school pins for two rounds

    const pinned = resolveRound({ ...state, telegraph: { kind: 'single', targetId: 'boss' } }, [say('jay', 'สาดน้ำมนต์')], 'pier');
    expect(pinned.events).toContainEqual({ type: 'hit', by: 'jay', damage: 3, weakness: false });
    expect(pinned.events.some((e) => e.type === 'hurt')).toBe(false);
  });

  it('is the only way to hurt the boss in phase 3', () => {
    let state = fight('bell_boss');
    state = { ...state, ghost: { ...state.ghost, hp: 5 } };
    expect(bossPhase(state.ghost)).toBe(3);
    expect(resolveRound(state, [say('jay', 'สาดน้ำมนต์')], 'bell_yard').events).toContainEqual({
      type: 'immune',
      by: 'jay',
      reason: 'not_pinned',
    });
    state = resolveRound(state, [say('mind', 'แปะยันต์')], 'bell_yard').state;
    expect(resolveRound(state, [say('jay', 'สาดน้ำมนต์')], 'bell_yard').events).toContainEqual({
      type: 'hit',
      by: 'jay',
      damage: 3,
      weakness: false,
    });
  });
});

describe('ghost attacks', () => {
  it('hurts the target unless they dodge or are guarded', () => {
    const state = fight('phrai', [jay(), mind(), boss()], { kind: 'single', targetId: 'jay' });
    expect(who(resolveRound(state, [], 'pier').state, 'jay').hearts).toBe(2);
    expect(who(resolveRound(state, [say('jay', 'หลบ')], 'pier').state, 'jay').hearts).toBe(3);
    const guarded = resolveRound(state, [say('boss', 'ตะกรุดกันให้เจ')], 'pier');
    expect(who(guarded.state, 'jay').hearts).toBe(3);
    expect(who(guarded.state, 'boss').bounty).toBe(30);
  });

  it('the phi phrai drags its target, who misses the next round', () => {
    let state = fight('phrai', [jay(), mind()], { kind: 'single', targetId: 'jay' });
    const dragged = resolveRound(state, [], 'pier');
    expect(dragged.events).toContainEqual({ type: 'dragged', target: 'jay' });
    state = dragged.state;
    expect(resolveRound(state, [say('jay', 'สาดน้ำมนต์')], 'pier').events).toContainEqual({
      type: 'skipped',
      who: 'jay',
      reason: 'stunned',
    });
  });

  it('warns a round ahead of the big attack, which a talisman can stop', () => {
    let state = fight('krasue', [jay(), mind(), boss()]);
    state = resolveRound(state, [], 'fair_ground').state;
    expect(state.telegraph.kind).toBe('big_warning');
    const target = state.telegraph.kind === 'big_warning' ? state.telegraph.targetId : '';

    const hit = resolveRound(state, [], 'fair_ground');
    expect(hit.state.telegraph.kind).toBe('big');
    const hearts = who(hit.state, target).hearts;
    expect(who(resolveRound(hit.state, [], 'fair_ground').state, target).hearts).toBe(hearts - 2);

    const pinned = resolveRound(state, [say('mind', 'แปะยันต์')], 'fair_ground');
    expect(who(resolveRound(pinned.state, [], 'fair_ground').state, target).hearts).toBe(who(pinned.state, target).hearts);
  });

  it('the boss wave in phase 2 hits everyone unless the bell rope is pulled', () => {
    let state = fight('bell_boss', [jay(), mind()], { kind: 'all' });
    state = { ...state, ghost: { ...state.ghost, hp: 6 } };
    expect(bossPhase(state.ghost)).toBe(2);
    const wave = resolveRound(state, [], 'bell_yard');
    expect(wave.events.filter((e) => e.type === 'hurt')).toHaveLength(2);
    const pulled = resolveRound(state, [say('jay', 'ดึงเชือกระฆัง')], 'bell_yard');
    expect(pulled.events.some((e) => e.type === 'hurt')).toBe(false);
  });
});

describe('bounty race', () => {
  it('the first to speak lands the finishing blow and takes the bounty', () => {
    let state = fight('phrai');
    state = { ...state, ghost: { ...state.ghost, hp: 1 } };
    const result = resolveRound(
      state,
      [
        { exorcistId: 'jay', text: 'สาดน้ำมนต์', submittedAt: 20 },
        { exorcistId: 'boss', text: 'จุดไฟ', submittedAt: 10 },
      ],
      'pier'
    );
    expect(result.outcome).toBe('ghost_sent');
    expect(result.events).toContainEqual({ type: 'ghost_sent', by: 'boss', bounty: 100, styleBonus: true });
    expect(who(result.state, 'boss').bounty).toBe(150);
    expect(who(result.state, 'jay').bounty).toBe(0);
  });

  it('exhausted exorcists lose 50, can be revived, and everyone down loses the fight', () => {
    const solo = createExorcist('a', 'เอ', 'fire', true);
    solo.hearts = 1;
    solo.bounty = 100;
    const lost = resolveRound(fight('phrai', [solo], { kind: 'single', targetId: 'a' }), [], 'pier');
    expect(lost.outcome).toBe('all_exhausted');
    expect(who(lost.state, 'a').bounty).toBe(50);

    const team = [jay(), boss()];
    team[0].exhausted = true;
    team[0].hearts = 0;
    const revived = resolveRound(fight('phrai', team, { kind: 'single', targetId: 'boss' }), [say('boss', 'ใช้ตะกรุดปลุกเจ')], 'pier');
    expect(who(revived.state, 'jay')).toMatchObject({ exhausted: false, hearts: 1 });
    expect(revived.events).toContainEqual({ type: 'revived', by: 'boss', target: 'jay' });
  });
});

describe('refill stops', () => {
  it('fills the matching tool, and the sala only once', () => {
    const e = jay();
    e.charges = { holy_water: 0, fire: 0, talisman: 0, charm: 0 };
    expect(refillAt({ exorcists: [e], salaUsed: false }, 'holy_well').exorcists[0].charges.holy_water).toBe(4);
    expect(refillAt({ exorcists: [e], salaUsed: false }, 'krathong_stall').exorcists[0].charges.fire).toBe(3);
    const sala = refillAt({ exorcists: [e], salaUsed: false }, 'sala');
    expect(sala.exorcists[0].charges).toMatchObject({ talisman: 2, charm: 2 });
    expect(refillAt({ exorcists: [e], salaUsed: sala.salaUsed }, 'sala').refilled).toBe(false);
  });
});

describe('a full solo fight is winnable', () => {
  it('beats the phi phrai with fire and dodging', () => {
    const me = createExorcist('me', 'ฉัน', 'fire', true);
    let state = fight('phrai', [me]);
    let outcome = 'continue';
    for (let i = 0; i < 6 && outcome === 'continue'; i++) {
      const result = resolveRound(state, [say('me', 'จุดไฟ')], 'pier');
      state = result.state;
      outcome = result.outcome;
    }
    expect(outcome).toBe('ghost_sent');
    expect(who(state, 'me').bounty).toBe(150);
  });
});
