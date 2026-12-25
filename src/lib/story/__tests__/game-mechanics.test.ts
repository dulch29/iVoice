import { describe, expect, it } from 'vitest';
import {
  assignPartySkills,
  detectForbiddenRuleBreak,
  evaluateQuestGate,
  formatMechanicsPromptBlock,
  isRiskyOrActionableInput,
  rollPartyOutcomes,
  sanitizeSceneSfx,
} from '@/lib/story/game-mechanics';
import type { SceneMapState } from '@/stories/types';

describe('game-mechanics', () => {
  it('assignPartySkills assigns 6 distinct roles tailored to horror vs casual themes', () => {
    const players = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6'];
    const horrorSkills = assignPartySkills(players, 'classic-horror');
    const casualSkills = assignPartySkills(players, 'panic-comedy');

    const horrorIds = new Set(Object.values(horrorSkills).map((s) => s.id));
    const casualIds = new Set(Object.values(casualSkills).map((s) => s.id));

    expect(horrorIds.size).toBe(6);
    expect(casualIds.size).toBe(6);
    expect(horrorIds).not.toEqual(casualIds);
    expect(horrorSkills.P1.keywords.length).toBeGreaterThan(0);
  });

  it('detectForbiddenRuleBreak catches quoted and direct forbidden phrases while ignoring meta-rules and negated actions', () => {
    const rules = [
      'ห้ามพูดคำว่า "ผี" เด็ดขาด',
      'ห้ามเฉลยว่ามิ้นต์ไม่มีเงาก่อนเทิร์น 3',
      'ห้ามเปิดประตูห้องใต้ดิน',
    ];

    expect(detectForbiddenRuleBreak('ฉันตะโกนว่า ผี หลอก!', rules)).toBe(rules[0]);
    expect(detectForbiddenRuleBreak('ฉันเดินไปเปิดประตูห้องใต้ดินทันที', rules)).toBe(rules[2]);
    expect(detectForbiddenRuleBreak('ฉันไม่เปิดประตูห้องใต้ดินและถอยออกมา', rules)).toBeNull();
    expect(detectForbiddenRuleBreak('มิ้นต์ไม่มีเงาเลยนะ', rules)).toBeNull();
  });

  it('rollPartyOutcomes applies combo (+3), skill (+2), rule break override, and all 4 outcome tiers', () => {
    const skills = assignPartySkills(['Mint', 'Knight'], 'classic-horror');

    // Roll 15 -> 15 + 3 (combo with Knight) + 2 (skill keyword 'ตรวจ') = 20 -> critical
    const criticalRes = rollPartyOutcomes({
      actions: [
        { playerName: 'Mint', text: 'ชวน Knight ช่วยตรวจเบาะแสที่โต๊ะ' },
        { playerName: 'Knight', text: 'ยืนรอ' },
      ],
      playerSkills: skills,
      rng: () => 0.7, // floor(0.7*20)+1 = 15
    });
    expect(criticalRes[0]).toMatchObject({
      playerName: 'Mint',
      roll: 15,
      bonus: 5,
      tier: 'critical',
      tag: 'สำเร็จสุดปั่น',
      comboWith: 'Knight',
    });

    // Roll 13 -> success
    const successRes = rollPartyOutcomes({
      actions: [{ playerName: 'Mint', text: 'เดินนิ่งๆ' }],
      rng: () => 0.6, // 13
    });
    expect(successRes[0]).toMatchObject({ tier: 'success', tag: 'สำเร็จ' });

    // Roll 9 -> mixed
    const mixedRes = rollPartyOutcomes({
      actions: [{ playerName: 'Mint', text: 'เดินนิ่งๆ' }],
      rng: () => 0.4, // 9
    });
    expect(mixedRes[0]).toMatchObject({ tier: 'mixed', tag: 'รอดแต่มีราคา' });

    // Roll 3 -> chaos_fail
    const failRes = rollPartyOutcomes({
      actions: [{ playerName: 'Mint', text: 'เดินนิ่งๆ' }],
      rng: () => 0.1, // 3
    });
    expect(failRes[0]).toMatchObject({ tier: 'chaos_fail', tag: 'โป๊ะแตก!' });

    // Rule break forces chaos_fail even on natural 20
    const ruleBreakRes = rollPartyOutcomes({
      actions: [{ playerName: 'Mint', text: 'พูดคำว่า "ผี" ออกมาดังๆ' }],
      specialRules: ['ห้ามพูดคำว่า "ผี"'],
      rng: () => 0.95, // 20
    });
    expect(ruleBreakRes[0]).toMatchObject({
      tier: 'chaos_fail',
      brokeRule: true,
      tag: 'หลุดคำต้องห้าม!',
    });

    // Unquoted Thai phrase with trailing context (no space before ต่อหน้าบอส)
    const thaiRuleBreakRes = rollPartyOutcomes({
      actions: [{ playerName: 'Mint', text: 'เผลอพูดว่า อร่อย ต่อหน้าบอส' }],
      specialRules: ['ห้ามเอ่ยคำว่าอร่อยต่อหน้าบอส ไม่งั้นโดนดูดพลัง'],
      rng: () => 0.95, // 20
    });
    expect(thaiRuleBreakRes[0]).toMatchObject({
      tier: 'chaos_fail',
      brokeRule: true,
      tag: 'หลุดคำต้องห้าม!',
    });
  });

  it('formatMechanicsPromptBlock formats outcomes and missing quest items cleanly', () => {
    const text = formatMechanicsPromptBlock(
      [
        {
          playerName: 'Mint',
          roll: 15,
          bonus: 5,
          tier: 'critical',
          tag: 'สำเร็จสุดปั่น',
          comboWith: 'Knight',
        },
      ],
      ['แผ่นยันต์', 'ขันน้ำมนต์']
    );
    expect(text).toContain('Mint');
    expect(text).toContain('15+5');
    expect(text).toContain('critical');
    expect(text).toContain('Knight');
    expect(text).toContain('แผ่นยันต์, ขันน้ำมนต์');
    expect(formatMechanicsPromptBlock([], [])).toBe('');
  });

  it('evaluateQuestGate blocks good ending when spotted/lost items remain and allows it once carried/used', () => {
    const mapWithMissing: SceneMapState = {
      currentNodeId: 'hub',
      nodes: [{ id: 'hub', label: 'หน้าบ้าน', kind: 'outdoor', status: 'visited', gridX: 0, gridY: 0 }],
      edges: [],
      items: [
        { id: 'talisman', name: 'แผ่นยันต์', nodeId: 'hub', status: 'spotted' },
        { id: 'holy_water', name: 'ขันน้ำมนต์', nodeId: 'hub', status: 'carried' },
      ],
    };

    expect(evaluateQuestGate(mapWithMissing, 'good', true)).toEqual({
      allowGoodEnding: false,
      missingItems: ['แผ่นยันต์'],
      forcedOutcome: 'neutral',
    });

    expect(evaluateQuestGate(mapWithMissing, 'bad', true)).toEqual({
      allowGoodEnding: false,
      missingItems: ['แผ่นยันต์'],
    });

    const mapComplete: SceneMapState = {
      ...mapWithMissing,
      items: [
        { id: 'talisman', name: 'แผ่นยันต์', nodeId: 'hub', status: 'used' },
        { id: 'holy_water', name: 'ขันน้ำมนต์', nodeId: 'hub', status: 'carried' },
      ],
    };
    expect(evaluateQuestGate(mapComplete, 'good', true)).toEqual({
      allowGoodEnding: true,
      missingItems: [],
    });
  });

  it('sanitizeSceneSfx maps indoor-only cues to none when outdoor or forest', () => {
    expect(sanitizeSceneSfx('door_lock', 'outdoor', 'room')).toBe('none');
    expect(sanitizeSceneSfx('door_creak', 'room', 'forest')).toBe('none');
    expect(sanitizeSceneSfx('elevator_ding', 'outdoor', 'condo')).toBe('none');
    expect(sanitizeSceneSfx('door_lock', 'room', 'condo')).toBe('door_lock');
    expect(sanitizeSceneSfx('jungle_wind', 'outdoor', 'forest')).toBe('jungle_wind');
    expect(sanitizeSceneSfx(undefined, 'outdoor', 'forest')).toBeUndefined();
  });

  it('skips rolling low-stakes dialogue when skipLowStakesDialogue is enabled while keeping risky actions and rule breaks', () => {
    expect(
      isRiskyOrActionableInput('ฉันเดินไปที่ตู้แช่แล้วถามแมวแคชเชียร์ว่ามีข้าวกะเพราไหม')
    ).toBe(false);
    expect(isRiskyOrActionableInput('แอบหยิบปลาทูมาล่อแมวแคชเชียร์')).toBe(true);

    const plainDialogue = rollPartyOutcomes({
      actions: [
        { playerName: 'คุณ', text: 'ฉันเดินไปที่ตู้แช่แล้วถามแมวแคชเชียร์ว่ามีข้าวกะเพราไหม' },
      ],
      skipLowStakesDialogue: true,
      rng: () => 0.1, // would have been roll 3 / chaos_fail
    });
    expect(plainDialogue).toEqual([]);

    const riskyAction = rollPartyOutcomes({
      actions: [{ playerName: 'มิน', text: 'แอบหยิบปลาทูมาล่อแมวแคชเชียร์' }],
      skipLowStakesDialogue: true,
      rng: () => 0.1,
    });
    expect(riskyAction).toHaveLength(1);
    expect(riskyAction[0]).toMatchObject({ playerName: 'มิน', tier: 'chaos_fail' });

    const ruleBreak = rollPartyOutcomes({
      actions: [{ playerName: 'คุณ', text: 'พูดคำว่า "ผี" เบาๆ' }],
      specialRules: ['ห้ามพูดคำว่า "ผี"'],
      skipLowStakesDialogue: true,
      rng: () => 0.95,
    });
    expect(ruleBreak).toHaveLength(1);
    expect(ruleBreak[0]).toMatchObject({ brokeRule: true, tag: 'หลุดคำต้องห้าม!' });
  });
});
