import type {
  ActionOutcomeTier,
  AmbientProfile,
  EndingOutcome,
  MapNodeKind,
  PartySkill,
  PlayerActionOutcome,
  SceneMapState,
  SfxCue,
  StoryTheme,
} from '@/stories/types';

const HORROR_THEMES = new Set<StoryTheme>([
  'classic-horror',
  'psychological-horror',
  'mystery',
  'social-thriller',
]);

const HORROR_PARTY_SKILLS: readonly PartySkill[] = [
  {
    id: 'keen_observer',
    title: 'ตาเหยี่ยวช่างสังเกต',
    bonusHint: '+2 เมื่อตรวจค้น ส่องไฟ หรือสังเกตเบาะแส',
    keywords: ['ตรวจ', 'สังเกต', 'ส่อง', 'ค้น', 'มอง', 'ดู', 'หา', 'ร่องรอย', 'เบาะแส'],
  },
  {
    id: 'lock_breacher',
    title: 'มือเปิดทาง',
    bonusHint: '+2 เมื่องัดแงะ ปลดล็อก หรือเปิดประตูทางลับ',
    keywords: ['งัด', 'ปลดล็อก', 'เปิด', 'กุญแจ', 'ไข', 'ประตู', 'พัง', 'ปีน'],
  },
  {
    id: 'field_medic',
    title: 'หมอสนามใจนิ่ง',
    bonusHint: '+2 เมื่อปฐมพยาบาล ปลอบขวัญ หรือช่วยเพื่อน',
    keywords: ['ช่วย', 'ปฐมพยาบาล', 'รักษา', 'ปลอบ', 'ประคอง', 'ดึง', 'พา', 'ห้ามเลือด'],
  },
  {
    id: 'occult_reader',
    title: 'สายมูจับพิรุธ',
    bonusHint: '+2 เมื่ออ่านคำใบ้ จับโกหก หรือรับมือสิ่งลี้ลับ',
    keywords: ['ยันต์', 'สวด', 'มนต์', 'จับผิด', 'โกหก', 'ถาม', 'ซัก', 'พิรุธ', 'ฟัง'],
  },
  {
    id: 'decoy_runner',
    title: 'ตัวล่อสายสับตีนแตก',
    bonusHint: '+2 เมื่อหลบ หนี วิ่งล่อ หรือเบี่ยงความสนใจ',
    keywords: ['หลบ', 'ซ่อน', 'หนี', 'วิ่ง', 'ล่อ', 'ย่อง', 'ถอย', 'หมอบ'],
  },
  {
    id: 'signal_tech',
    title: 'ช่างเทคนิคฉุกเฉิน',
    bonusHint: '+2 เมื่อซ่อมอุปกรณ์ ใช้วิทยุ มือถือ หรือไฟฟ้า',
    keywords: ['ซ่อม', 'วิทยุ', 'มือถือ', 'ไฟ', 'ปลั๊ก', 'กล้อง', 'เทป', 'เครื่อง', 'ตัดไฟ'],
  },
];

const CASUAL_PARTY_SKILLS: readonly PartySkill[] = [
  {
    id: 'smooth_talker',
    title: 'ตัวตึงเจรจา',
    bonusHint: '+2 เมื่อต่อรอง ปั่นหัว พูดโน้มน้าว หรือตบมุก',
    keywords: ['คุย', 'พูด', 'เจรจา', 'ต่อรอง', 'ถาม', 'อ้อน', 'บลัฟ', 'หลอก', 'ทัก'],
  },
  {
    id: 'chaotic_improviser',
    title: 'สายด้นสดแก้หน้างาน',
    bonusHint: '+2 เมื่อหยิบของใกล้ตัวมาประยุกต์หรือทำแผนแหวกแนว',
    keywords: ['โยน', 'ปา', 'ใช้', 'หยิบ', 'คว้า', 'แปลง', 'ประดิษฐ์', 'มั่ว', 'พุ่ง'],
  },
  {
    id: 'master_planner',
    title: 'จอมวางแผน',
    bonusHint: '+2 เมื่อสำรวจ วางแผน แบ่งหน้าที่ หรือเช็กเส้นทาง',
    keywords: ['วางแผน', 'สำรวจ', 'ตรวจ', 'เช็ก', 'ดู', 'หา', 'แผนที่', 'แบ่ง', 'นัด'],
  },
  {
    id: 'speed_hands',
    title: 'มือไวใจเร็ว',
    bonusHint: '+2 เมื่อคว้าของ หลบหลีก แอบหยิบ หรือเปิดทาง',
    keywords: ['แอบ', 'ฉก', 'คว้า', 'หลบ', 'ย่อง', 'เปิด', 'ปลด', 'ปีน', 'กระโดด'],
  },
  {
    id: 'party_healer',
    title: 'สายซัพใจฟู',
    bonusHint: '+2 เมื่อช่วยเหลือ ปลอบใจ หรือซัพพอร์ตเพื่อน',
    keywords: ['ช่วย', 'ปลอบ', 'ซัพ', 'ดึง', 'แบก', 'กอด', 'ชง', 'แจก', 'ปกป้อง'],
  },
  {
    id: 'lucky_wildcard',
    title: 'เทพดวงมหาโชค',
    bonusHint: '+2 เมื่อเสี่ยงดวง กดปุ่ม หรือท้าทายสถานการณ์',
    keywords: ['เสี่ยง', 'ลอง', 'กด', 'ท้า', 'เปิด', 'สุ่ม', 'ลุย', 'ตะโกน', 'ทัก'],
  },
];

const INDOOR_ONLY_SFX = new Set<SfxCue>([
  'door_lock',
  'door_creak',
  'elevator_ding',
]);

const QUOTED_TOKEN_REGEX = /["'“”‘’«»]([^"'“”‘’«»]{1,80})["'“”‘’«»]/g;

function normalizeText(value: string): string {
  return value.trim().toLowerCase();
}

function isProhibitionRule(rule: string): boolean {
  const lower = rule.toLowerCase();
  if (lower.includes('ห้ามเฉลย')) return false;
  return (
    rule.includes('ห้าม') ||
    rule.includes('อย่า') ||
    /\b(forbidden|do not|don't|never|must not)\b/i.test(lower)
  );
}

function extractForbiddenPhrases(rule: string): string[] {
  const phrases: string[] = [];

  for (const match of rule.matchAll(QUOTED_TOKEN_REGEX)) {
    const token = match[1]?.trim();
    if (token) phrases.push(token);
  }
  if (phrases.length > 0) return phrases;

  const patterns = [
    /(?:ห้าม(?:เอ่ย|พูด|ใช้|พิมพ์|บอก)?คำว่า|ห้าม(?:เอ่ย|พูด|บอก)ว่า)\s*["'“”‘’«»]?(.+?)(?=["'“”‘’«»]|\s|ต่อหน้า|เด็ดขาด|มิฉะนั้น|ไม่งั้น|ใน|กับ|ให้|[,.;—\-()]|$)/i,
    /(?:ห้าม|อย่า)\s*([^\s,.;—\-()]{2,30})/,
    /(?:do not|don't|never|forbidden:?)\s+([a-z0-9\s]{2,40})/i,
  ];

  for (const pattern of patterns) {
    const match = rule.match(pattern);
    const candidate = match?.[1]?.trim();
    if (candidate && candidate.length >= 2) {
      phrases.push(candidate);
      break;
    }
  }

  return phrases;
}

function isNegatedInAction(actionLower: string, phraseLower: string): boolean {
  const idx = actionLower.indexOf(phraseLower);
  if (idx <= 0) return false;
  const prefix = actionLower.slice(Math.max(0, idx - 12), idx);
  return /(?:ไม่|ไม่ได้|ไม่ยอม|อย่า|ปฏิเสธ|not\s+|never\s+|don't\s+)$/i.test(prefix);
}

export function assignPartySkills(
  playerNames: string[],
  theme?: StoryTheme
): Record<string, PartySkill> {
  const pool =
    theme && HORROR_THEMES.has(theme) ? HORROR_PARTY_SKILLS : CASUAL_PARTY_SKILLS;
  const result: Record<string, PartySkill> = {};

  let idx = 0;
  for (const rawName of playerNames) {
    const name = rawName.trim();
    if (!name || result[name]) continue;
    const skill = pool[idx % pool.length];
    result[name] = { ...skill, keywords: [...skill.keywords] };
    idx++;
  }

  return result;
}

export function detectForbiddenRuleBreak(
  actionText: string,
  specialRules?: string[]
): string | null {
  if (!actionText.trim() || !specialRules || specialRules.length === 0) {
    return null;
  }

  const actionLower = normalizeText(actionText);

  for (const rule of specialRules) {
    if (!rule || !isProhibitionRule(rule)) continue;
    const phrases = extractForbiddenPhrases(rule);
    for (const phrase of phrases) {
      const phraseLower = normalizeText(phrase);
      if (!phraseLower) continue;
      if (actionLower.includes(phraseLower) && !isNegatedInAction(actionLower, phraseLower)) {
        return rule;
      }
    }
  }

  return null;
}

function resolveTierAndTag(total: number): { tier: ActionOutcomeTier; tag: string } {
  if (total >= 18) return { tier: 'critical', tag: 'สำเร็จสุดปั่น' };
  if (total >= 12) return { tier: 'success', tag: 'สำเร็จ' };
  if (total >= 7) return { tier: 'mixed', tag: 'รอดแต่มีราคา' };
  return { tier: 'chaos_fail', tag: 'โป๊ะแตก!' };
}

const RISKY_OR_ACTIONABLE_REGEX =
  /แอบ|ล่อ|หลอก|บลัฟ|งัด|พัง|ทุบ|ชก|ต่อย|ถีบ|วิ่ง|หนี|กระโดด|ปีน|โยน|ปา|ฉก|ขโมย|ปลดล็อก|ไข|สาด|แปะ|กด|ลูบ|จับ|คว้า|หยิบ|ใช้|เสี่ยง|ท้า|ซ่อน|ย่อง|ลัก|เบี่ยง|บุก|ฝ่า|สู้|โจมตี|ร่าย|เสก|steal|sneak|run|fight|break|kick|punch|throw|grab|bluff|hack|lockpick/i;

export function isRiskyOrActionableInput(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  return RISKY_OR_ACTIONABLE_REGEX.test(trimmed);
}

export function rollPartyOutcomes(params: {
  actions: Array<{ playerName: string; text: string }>;
  specialRules?: string[];
  playerSkills?: Record<string, PartySkill>;
  playerPositions?: Record<string, string>;
  rng?: () => number;
  skipLowStakesDialogue?: boolean;
}): PlayerActionOutcome[] {
  const {
    actions,
    specialRules,
    playerSkills,
    playerPositions,
    rng = Math.random,
    skipLowStakesDialogue = false,
  } = params;

  const knownNames = Array.from(
    new Set([
      ...actions.map((a) => a.playerName.trim()).filter(Boolean),
      ...Object.keys(playerSkills ?? {}).map((n) => n.trim()).filter(Boolean),
      ...Object.keys(playerPositions ?? {}).map((n) => n.trim()).filter(Boolean),
    ])
  );

  const outcomes: PlayerActionOutcome[] = [];
  for (const { playerName, text } of actions) {
    const trimmedName = playerName.trim();
    const actionLower = normalizeText(text);

    const comboWith = knownNames.find(
      (other) =>
        other.toLowerCase() !== trimmedName.toLowerCase() &&
        actionLower.includes(other.toLowerCase())
    );

    const skill = playerSkills?.[trimmedName] ?? playerSkills?.[playerName];
    const hasSkillMatch = Boolean(
      skill?.keywords.some((kw) => actionLower.includes(normalizeText(kw)))
    );

    const bonus = (comboWith ? 3 : 0) + (hasSkillMatch ? 2 : 0);
    const rawRoll = Math.min(20, Math.max(1, Math.floor(rng() * 20) + 1));

    const brokenRule = detectForbiddenRuleBreak(text, specialRules);
    if (brokenRule) {
      outcomes.push({
        playerName: trimmedName || playerName,
        roll: rawRoll,
        ...(bonus > 0 ? { bonus } : {}),
        tier: 'chaos_fail',
        tag: 'หลุดคำต้องห้าม!',
        brokeRule: true,
        ...(comboWith ? { comboWith } : {}),
      });
      continue;
    }

    if (skipLowStakesDialogue && !isRiskyOrActionableInput(text) && !comboWith) {
      continue;
    }

    const total = rawRoll + bonus;
    const { tier, tag } = resolveTierAndTag(total);

    outcomes.push({
      playerName: trimmedName || playerName,
      roll: rawRoll,
      ...(bonus > 0 ? { bonus } : {}),
      tier,
      tag,
      ...(comboWith ? { comboWith } : {}),
    });
  }
  return outcomes;
}

export function formatMechanicsPromptBlock(
  outcomes: PlayerActionOutcome[],
  missingQuestItems: string[]
): string {
  const lines: string[] = [];

  if (outcomes.length > 0) {
    lines.push('ผลทอยเต๋าระบบปาร์ตี้ (ใช้ผลนี้กำกับความสำเร็จ/ความปั่นของแต่ละคนตามจริง):');
    for (const outcome of outcomes) {
      const bonusText = outcome.bonus ? `+${outcome.bonus}` : '';
      const comboText = outcome.comboWith ? `, คอมโบกับ ${outcome.comboWith}` : '';
      const ruleText = outcome.brokeRule ? ', ละเมิดกฎต้องห้าม!' : '';
      lines.push(
        `- ${outcome.playerName}: ทอย ${outcome.roll}${bonusText} -> ${outcome.tier} (${outcome.tag}${comboText}${ruleText})`
      );
    }
  }

  if (missingQuestItems.length > 0) {
    lines.push(
      `ไอเท็มภารกิจที่ยังขาดอยู่ (ห้ามให้จบแบบ good จนกว่าจะเก็บ/ใช้ครบ): ${missingQuestItems.join(', ')}`
    );
  }

  return lines.join('\n');
}

export function evaluateQuestGate(
  sceneMap: SceneMapState | undefined,
  proposedOutcome: EndingOutcome | undefined,
  isFinalTurn: boolean
): {
  allowGoodEnding: boolean;
  missingItems: string[];
  forcedOutcome?: EndingOutcome;
} {
  const missingItems = sceneMap
    ? sceneMap.items
        .filter((item) => item.status === 'spotted' || item.status === 'lost')
        .map((item) => item.name)
    : [];

  const allowGoodEnding = missingItems.length === 0;
  const shouldForceNeutral =
    !allowGoodEnding && (proposedOutcome === 'good' || (isFinalTurn && !proposedOutcome));

  return {
    allowGoodEnding,
    missingItems,
    ...(shouldForceNeutral ? { forcedOutcome: 'neutral' as const } : {}),
  };
}

export function sanitizeSceneSfx(
  sfx: SfxCue | undefined,
  currentNodeKind?: MapNodeKind,
  ambience?: AmbientProfile
): SfxCue | undefined {
  if (!sfx) return sfx;
  if (
    (currentNodeKind === 'outdoor' || ambience === 'forest') &&
    INDOOR_ONLY_SFX.has(sfx)
  ) {
    return 'none';
  }
  return sfx;
}
