import { describe, expect, it } from 'vitest';
import { RUBBER_PLANTATION_BLUEPRINT } from '@/stories/rubber-plantation';
import {
  applyRubberSceneRules,
  cleanRubberText,
  finalizeRubberTurn,
  hasBanishItems,
  mustReachBedroomFirst,
  polishPaimonLine,
  capPaimonLine,
  keepFriendlyAddress,
  polishKongLine,
  paimonGagDirective,
} from '@/stories/rubber-plantation-rules';
import type { DirectorTurnResponse, SceneMapState, WorldState } from '@/stories/types';

const at = (id: string, imageKey = id): SceneMapState => ({
  currentNodeId: id,
  nodes: [
    { id, label: id, kind: 'room', status: 'visited', gridX: 0, gridY: 0, imageKey },
  ],
  edges: [],
  items: [],
});
const keyOf = (map: SceneMapState) =>
  map.nodes.find((n) => n.id === map.currentNodeId)?.imageKey;

describe('rubber plantation scene rules', () => {
  it('shows the flashlight on the riverbank until the player carries it', () => {
    expect(keyOf(applyRubberSceneRules(at('riverbank'), { inventory: [] }))).toBe(
      'riverbank_flashlight'
    );
    expect(
      keyOf(applyRubberSceneRules(at('riverbank'), { inventory: ['ไฟฉายกันน้ำ'] }))
    ).toBe('riverbank');
  });

  it('routes through the hallway before the bedroom', () => {
    const map = applyRubberSceneRules(at('floor2_widow'), {
      previousNodeId: 'floor1_shrine',
      inventory: [],
    });
    expect(map.currentNodeId).toBe('floor2_hall');
  });

  it('requires both holy items and counts a winning turn that leaves the bedroom', () => {
    expect(hasBanishItems(['แผ่นยันต์'])).toBe(false);
    expect(hasBanishItems(['แผ่นยันต์', 'ขันน้ำมนต์'])).toBe(true);
    expect(
      mustReachBedroomFirst('banish_widow_true', at('canal_return'), 5, 'floor2_widow')
    ).toBe(false);
  });

  it('removes swearing and stray glyphs without touching normal Thai', () => {
    expect(cleanRubberText('เหี้ยเอ้ย! กูบอกมึงแล้ว')).toBe('เฮ้ย! เราบอกแกแล้ว');
    expect(cleanRubberText('สะذورรากยาง')).toBe('สะรากยาง');
    const plain = '[gasps] กู้ภัยอยู่ไหน... ไพม่อนหิวแล้ว! “ขันน้ำมนต์”';
    expect(cleanRubberText(plain)).toBe(plain);
  });

  it('drops the scolding opener and keeps Paimon naming herself', () => {
    expect(polishPaimonLine('แกบ้าไปแล้วเหรอ! ไปขอผีแต่งงานเนี่ยนะ')).toBe('ไปขอผีแต่งงานเนี่ยนะ');
    expect(polishPaimonLine('[gasps] เฮ้ย แกจะบ้าเหรอ โยนฉันมาทำไม')).toBe(
      '[gasps] เฮ้ย โยนไพม่อนมาทำไม'
    );
    expect(polishPaimonLine('แกบ้าไปแล้วเหรอ!')).toBe('แกบ้าไปแล้วเหรอ!');
  });

  it('keeps gags out of danger and fleeing, strips sound ids, and trims long lines', () => {
    expect(paimonGagDirective(1, 'floor2_hall', 'ปลอบก้อง')).toContain('ไม่ต้องเล่นมุก');
    expect(paimonGagDirective(1, 'riverbank', 'วิ่งหนี')).toContain('ไม่ต้องเล่นมุก');
    expect(paimonGagDirective(1, 'riverbank', 'เดินต่อ')).toContain('แทรกมุก');
    expect(paimonGagDirective(2, 'riverbank', 'เดินต่อ')).toContain('ห้ามเริ่มด้วยการเล่า');
    expect(cleanRubberText('ดูสิ... [bats_flutter] ค้างคาว [gasps] บิน')).toBe('ดูสิ... ค้างคาว [gasps] บิน');

    const long = 'ท่านผู้ชมครับ! '.repeat(4) + 'ก'.repeat(150);
    const cut = capPaimonLine(long, '[gasps] ' + long);
    expect(cut.text.length).toBeLessThanOrEqual(160);
    expect(cut.spokenText).toBe('[gasps] ' + cut.text);
    expect(capPaimonLine('สั้นๆ', '[gasps] สั้นๆ')).toEqual({ text: 'สั้นๆ', spokenText: '[gasps] สั้นๆ' });
  });

  it('catches swearing before leading vowels and keeps Paimon and Kong in voice', () => {
    expect(cleanRubberText('กูเสียวสันหลัง กู้ภัยมาแล้ว')).toBe('เราเสียวสันหลัง กู้ภัยมาแล้ว');
    expect(polishPaimonLine('ฉันเริ่มไม่ไหวแล้ว')).toBe('ไพม่อนเริ่มไม่ไหวแล้ว');
    expect(polishKongLine('เฮ้ย... ได้ยินเสียงอะไรไหม')).toBe('ได้ยินเสียงอะไรไหม');
    expect(polishKongLine('[gasps] เฮ้ย! ลงมาเถอะแก')).toBe('[gasps] ลงมาเถอะแก');
    expect(polishKongLine('เฮ้ย!')).toBe('เฮ้ย!');
    expect(keepFriendlyAddress('พวกคุณช่วยกันพลิกเรือ คุณค่าของชีวิต')).toBe('พวกเราช่วยกันพลิกเรือ คุณค่าของชีวิต');
  });

  it('walks the player into the shrine when the AI blocks the door', () => {
    const at = (id: string, inv: string[] = ['ไฟฉายกันน้ำ']) => ({
      ...RUBBER_PLANTATION_BLUEPRINT.initialWorldState,
      inventory: inv,
      minutesLeft: 8,
      sceneMap: { currentNodeId: id, nodes: [{ id, label: id, kind: 'landmark' as const, status: 'visited' as const, gridX: 0, gridY: 0 }], edges: [], items: [] },
    });
    const turn = {
      clockTime: '00:07', currentBeat: 3, tensionDelta: 0, newClues: [], segments: [], choices: [],
      worldState: at('house_front'), ended: false, mode: 'demo' as const,
    };
    const out = finalizeRubberTurn(turn, {
      prevWorld: at('house_front'),
      playerInput: 'เข้าไปห้องพระ หยิบแผ่นยันต์กับไม้หน้าสาม',
      endings: RUBBER_PLANTATION_BLUEPRINT.endings,
    });
    expect(out.worldState?.sceneMap?.currentNodeId).toBe('floor1_shrine');
    expect(out.worldState?.inventory).toEqual(expect.arrayContaining(['แผ่นยันต์', 'ไม้หน้าสาม']));
  });

  it('only allows banishing from the bedroom and then leaves by boat', () => {
    expect(mustReachBedroomFirst('banish_widow_true', at('floor2_hall'), 5)).toBe(true);
    expect(mustReachBedroomFirst('banish_widow_true', at('floor2_widow'), 5)).toBe(false);
    const end = applyRubberSceneRules(at('floor2_widow'), {
      previousNodeId: 'floor2_widow',
      inventory: [],
      endingId: 'banish_widow_true',
    });
    expect(keyOf(end)).toBe('canal_return');
    expect(RUBBER_PLANTATION_BLUEPRINT.locationImages?.[keyOf(end)!]).toBeDefined();
  });
});

describe('rubber plantation map and difficulty', () => {
  const zone = (id: string, kind: 'outdoor' | 'room' | 'danger' | 'landmark' = 'room') => ({
    id, label: id, kind, status: 'visited' as const, gridX: 0, gridY: 0,
  });
  const world = (nodeId: string, inventory: string[], extra: Partial<WorldState> = {}): WorldState => ({
    ...RUBBER_PLANTATION_BLUEPRINT.initialWorldState,
    inventory,
    minutesLeft: 8,
    sceneMap: { currentNodeId: nodeId, nodes: [zone('riverbank', 'outdoor'), zone(nodeId)], edges: [], items: [] },
    ...extra,
  });
  const turnAt = (w: WorldState, choices: string[] = []): DirectorTurnResponse => ({
    clockTime: '00:07', currentBeat: 3, tensionDelta: 0, newClues: [], segments: [],
    choices: choices.map((label, i) => ({ id: `c${i}`, label })), worldState: w, ended: false, mode: 'demo',
  });
  const run = (prev: WorldState, next: WorldState, input = '', choices: string[] = []) =>
    finalizeRubberTurn(turnAt(next, choices), {
      prevWorld: prev, playerInput: input, endings: RUBBER_PLANTATION_BLUEPRINT.endings,
    });

  it('cannot take shrine items in the dark', () => {
    const out = run(world('floor1_shrine', []), world('floor1_shrine', ['แผ่นยันต์', 'ไม้หน้าสาม']));
    expect(out.worldState?.inventory).toEqual([]);
    const lit = run(world('floor1_shrine', ['ตะเกียงเจ้าพายุ']), world('floor1_shrine', ['ตะเกียงเจ้าพายุ', 'แผ่นยันต์']));
    expect(lit.worldState?.inventory).toContain('แผ่นยันต์');
  });

  it('opens the back yard and latex shed with their items after the riverbank', () => {
    const out = run(world('riverbank', []), world('riverbank', []));
    const ids = out.worldState?.sceneMap?.nodes.map((n) => n.id);
    expect(ids).toEqual(expect.arrayContaining(['house_back', 'latex_shed']));
    expect(out.worldState?.sceneMap?.items.map((i) => i.name)).toEqual(
      expect.arrayContaining(['ขันน้ำมนต์', 'ตะเกียงเจ้าพายุ'])
    );
  });

  it('adds a treetop spot when the player climbs a rubber tree', () => {
    const at = world('riverbank', []);
    const out = run(at, { ...at, sceneMap: { ...at.sceneMap!, currentNodeId: 'riverbank' } }, 'ปีนต้นยางขึ้นไปดู');
    expect(out.worldState?.sceneMap?.currentNodeId).toBe('rubber_treetop');
  });

  it('counts mistakes upstairs, lets the plank absorb one, and ends at three', () => {
    const plank = run(world('floor2_hall', ['ไม้หน้าสาม']), world('floor2_hall', ['ไม้หน้าสาม']));
    expect(plank.worldState?.mistakes).toBe(0);
    expect(plank.worldState?.inventory).not.toContain('ไม้หน้าสาม');

    const second = run(world('floor2_hall', [], { mistakes: 1 }), world('floor2_hall', []));
    expect(second.worldState?.mistakes).toBe(2);
    expect(second.ended).toBe(false);

    const third = run(world('floor2_widow', [], { mistakes: 2 }), world('floor2_widow', []));
    expect(third.ended).toBe(true);
    expect(third.endingId).toBe('claimed_by_widow');

    const early = finalizeRubberTurn(
      { ...turnAt(world('floor2_hall', [])), ended: true, endingId: 'claimed_by_widow', choices: [] },
      { prevWorld: world('floor2_hall', []), playerInput: 'ปลอบก้อง', endings: RUBBER_PLANTATION_BLUEPRINT.endings }
    );
    expect(early.ended).toBe(false);
    expect(early.worldState?.mistakes).toBe(1);
    expect(early.choices.length).toBe(3);

    const twoZones = (id: string): WorldState => ({
      ...world(id, ['แผ่นยันต์', 'ขันน้ำมนต์']),
      sceneMap: { currentNodeId: id, nodes: [zone('riverbank', 'outdoor'), zone('floor2_hall')], edges: [], items: [] },
    });
    const comfort = run(twoZones('floor2_hall'), twoZones('riverbank'), 'ปลอบก้องหน่อย');
    expect(comfort.worldState?.sceneMap?.currentNodeId).toBe('floor2_hall');

    const rowed = run(world('canal_boat', []), world('canal_return', []), 'พายหนี');
    expect(rowed.ended).toBe(true);
    expect(rowed.endingId).toBe('escape_rubber_grove');

    const ready = run(world('floor2_widow', ['แผ่นยันต์', 'ขันน้ำมนต์']), world('floor2_widow', ['แผ่นยันต์', 'ขันน้ำมนต์']));
    expect(ready.worldState?.mistakes).toBe(0);
  });

  it('takes items the player asks for and follows them upstairs', () => {
    const took = run(world('house_back', ['ไฟฉายกันน้ำ']), world('house_back', ['ไฟฉายกันน้ำ']), 'เก็บขันน้ำมนต์');
    expect(took.worldState?.inventory).toContain('ขันน้ำมนต์');

    const up = run(world('floor1_shrine', ['ไฟฉายกันน้ำ']), world('floor1_shrine', ['ไฟฉายกันน้ำ']), 'ขึ้นบันไดไปชั้นสอง');
    expect(up.worldState?.sceneMap?.currentNodeId).toBe('floor2_hall');
    expect(up.worldState?.mistakes).toBe(1);

    const ladder = run(world('house_back', []), world('house_back', []), 'ปีนบันไดลิงเข้าห้องพระ');
    // The back ladder leads into the shrine room, never straight upstairs
    expect(ladder.worldState?.sceneMap?.currentNodeId).toBe('floor1_shrine');

    const bed = run(world('floor2_hall', []), world('floor2_hall', []), 'เดินเข้าห้องนอน');
    expect(bed.worldState?.sceneMap?.currentNodeId).toBe('floor2_widow');
  });

  it('drops choices that use items the player does not carry', () => {
    const out = run(world('floor2_widow', ['แผ่นยันต์', 'ขันน้ำมนต์']), world('floor2_widow', ['แผ่นยันต์', 'ขันน้ำมนต์']), '', [
      'ส่องไฟฉายใส่ผี', 'คว้าไม้หน้าสามมาถือ', 'สาดน้ำมนต์แล้วแปะยันต์',
    ]);
    const labels = out.choices.map((c) => c.label);
    expect(labels).not.toContain('ส่องไฟฉายใส่ผี');
    expect(labels).toContain('คว้าไม้หน้าสามมาถือ');
    expect(labels).toHaveLength(3);
  });
});
