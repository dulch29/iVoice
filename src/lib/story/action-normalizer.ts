import type { BotArchetype, PvpStance } from '@/stories/types';

export interface SttContextHints {
  storyTitle?: string;
  location?: string;
  castNames?: string[];
  items?: string[];
  choices?: string[];
  recentLine?: string;
}

const THAI_ACTION_VERBS = [
  'ต่อย',
  'ชก',
  'ถีบ',
  'ทุบ',
  'พัง',
  'วิ่ง',
  'หนี',
  'ปีน',
  'ซ่อน',
  'หลบ',
  'ล็อก',
  'เปิด',
  'ปิด',
  'ส่อง',
  'คว้า',
  'หยิบ',
  'โยน',
  'ใช้',
  'ถาม',
  'จี้',
  'ฟัง',
  'กรอ',
  'โทร',
  'ตะโกน',
  'กระซิบ',
  'ขวาง',
  'ตี',
  'ฟาด',
  'ดัน',
  'ดึง',
  'ซ้าย',
  'ขวา',
  'ตรงไป',
  'เร่ง',
  'ชะลอ',
  'ก้ม',
  'หมอบ',
  'กระโดด',
  'แง้ม',
  'สอดแนม',
  'ตรวจ',
  'สำรวจ',
  'รักษา',
  'พันแผล',
  'ช่วย',
  'พยุง',
  'เรียก',
  'คุย',
  'ตอบ',
  'บอก',
  'ปลดล็อก',
  'กด',
  'แตะ',
  'ล่อ',
  'ปา',
  'สาด',
  'แปะ',
  'จุด',
  'ดับ',
  'ถอย',
  'ย่อง',
  'หา',
  'เก็บ',
  'อ่านตัวเลือก',
  'ฟังซ้ำ',
  'ขอคำใบ้',
  'หยุดก่อน',
  'พักก่อน',
  'ข้อหนึ่ง',
  'ข้อสอง',
  'ข้อสาม',
  'เลือกหนึ่ง',
  'เลือกสอง',
  'เลือกสาม',
] as const;

/**
 * Conservative standalone ASR slip corrections for short Thai imperative verbs.
 * Only applied when the entire trimmed utterance matches a known slip so normal
 * Thai sentences are never corrupted.
 */
const STANDALONE_ASR_CORRECTIONS: Record<string, string> = {
  ตอย: 'ต่อย',
  ต้อย: 'ต่อย',
  ทุป: 'ทุบ',
  ถีป: 'ถีบ',
  วิง: 'วิ่ง',
  ลอค: 'ล็อก',
  ลอก: 'ล็อก',
  ซอน: 'ซ่อน',
  ควา: 'คว้า',
  ชกมัน: 'ชกมัน',
  รอปอพอ: 'รปภ.',
  คีการ์ด: 'คีย์การ์ด',
  คีย์กาด: 'คีย์การ์ด',
  ไฟชาย: 'ไฟฉาย',
  ฟัังซ้ำ: 'ฟังซ้ำ',
};

const THAI_GAME_TERM_REPAIRS: ReadonlyArray<[RegExp, string]> = [
  [/รอ\s*ปอ\s*พอ|ร\.ป\.ภ\./g, 'รปภ.'],
  [/คีย์\s*กาด|คี\s*การ์ด|คี\s*กาด/g, 'คีย์การ์ด'],
  [/อิน\s*เตอ\s*คอม/g, 'อินเตอร์คอม'],
  [/ไฟ\s*ชาย(?=\s|$|ไป|ส่อง|มา|ที่)/g, 'ไฟฉาย'],
  [/ผ้า\s*พัน\s*แผ(?=\s|$|ให้|ที่)/g, 'ผ้าพันแผล'],
  [/บัน\s*ได\s*นี\s*ไฟ/g, 'บันไดหนีไฟ'],
  [/ขวาน\s*ดับ\s*เพิง/g, 'ขวานดับเพลิง'],
];

export function repairThaiGameTerms(text: string): string {
  let out = text;
  for (const [pattern, replacement] of THAI_GAME_TERM_REPAIRS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

/**
 * Cleans filler punctuation/whitespace from spoken or typed player input and
 * conservatively repairs standalone short Thai ASR homophone slips.
 */
export function normalizeVoiceActionText(
  raw: string
): string {
  const collapsed = raw
    .replace(/\s+/g, ' ')
    .replace(/^[\s"'`.,!?…-]+|[\s"'`.,…-]+$/g, '')
    .trim();

  if (!collapsed) return '';

  const exactFix = STANDALONE_ASR_CORRECTIONS[collapsed];
  if (exactFix) return exactFix;

  return repairThaiGameTerms(collapsed);
}

function collectHintKeywords(hints?: SttContextHints): string[] {
  if (!hints) return [];
  const rawTerms = [
    hints.location ?? '',
    ...(hints.castNames ?? []),
    ...(hints.items ?? []),
    ...(hints.choices ?? []).flatMap((c) =>
      c
        .split(/\s+/)
        .map((w) => w.trim())
        .filter((w) => w.length >= 2)
    ),
  ];
  return Array.from(
    new Set(
      rawTerms
        .map((t) => t.replace(/[()·]/g, ' ').trim())
        .filter((t) => t.length >= 2)
    )
  ).slice(0, 40);
}

/**
 * Given SpeechRecognition alternatives (top-N), scores each alternative using
 * contextual story terms (cast, items, location, choices) and Thai action verbs;
 * breaks ties in favor of earlier (higher-confidence) alternatives.
 */
export function pickBestSpeechAlternative(
  alternatives: string[],
  hints?: SttContextHints
): string {
  const cleaned = alternatives
    .map((alt) => normalizeVoiceActionText(alt))
    .filter(Boolean);

  if (cleaned.length === 0) return '';
  if (cleaned.length === 1) return cleaned[0];

  const hintKeywords = collectHintKeywords(hints);
  let best = cleaned[0];
  let bestScore = -1;

  for (let i = 0; i < cleaned.length; i++) {
    const candidate = cleaned[i];
    let score = 0;

    for (const term of hintKeywords) {
      if (candidate === term || candidate.includes(term)) {
        score += 4;
      }
    }

    if (THAI_ACTION_VERBS.some((verb) => candidate === verb)) {
      score += 2;
    } else if (THAI_ACTION_VERBS.some((verb) => candidate.includes(verb))) {
      score += 1;
    }

    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }

  return best;
}

// ---------------------------------------------------------------------------
// Anti-God-Modding Layer 1 (Task 1.3): players state intent, the engine rules
// ---------------------------------------------------------------------------

export const MAX_ACTION_LENGTH = 120;

/** Keeps player input short so it cannot smuggle in an essay of instructions. */
export function capActionLength(text: string, max = MAX_ACTION_LENGTH): string {
  const chars = Array.from(text);
  return chars.length <= max ? text : chars.slice(0, max).join('').trimEnd();
}

/**
 * Words that describe a result rather than an attempt. Matching starts a
 * "claim" clause that is dropped from what the engine judges.
 */
const OUTCOME_CLAIM =
  /โดนเข้า|โดนเต็ม|โดนจัง|เข้าเป้า|กระเด็น|สลบ|หมดสติ|ตายทันที|ตายคาที่|ตายเลย|ตายไป|ล้มลง|ล้มคว่ำ|ล้มหงาย|ชนะเลย|ชนะแล้ว|ชนะทันที|แพ้ไป|แพ้เลย|ยอมแพ้|ของ(?:หล่น|ร่วง)|ทำอะไรไม่ได้|ขยับไม่ได้|เจ็บหนัก|บาดเจ็บสาหัส|หนีไม่รอด|ไม่รอด|สำเร็จ(?:เลย|แล้ว|ทันที)/;
/** Clause connectors that usually introduce the claimed result. */
const CLAIM_CONNECTOR = /(?:แล้ว(?:ก็)?|จน(?:ทำให้)?|ทำให้|และ|ซึ่ง)/g;

/**
 * Splits off clauses that claim an outcome. "ต่อยหน้า A แล้วโดนเข้าอย่างจัง
 * A กระเด็นไปเลย" keeps "ต่อยหน้า A" as the intent; the rest is returned as
 * claims for logging. Intent is empty when the whole line was a claim.
 */
export function stripOutcomeClaims(text: string): { intent: string; claims: string[] } {
  const trimmed = text.trim();
  const match = OUTCOME_CLAIM.exec(trimmed);
  if (!match) return { intent: trimmed, claims: [] };

  // Back up to the start of the clause that holds the claim: the last
  // connector before it, otherwise the last space, otherwise the whole line
  const before = trimmed.slice(0, match.index);
  const connectors = [...before.matchAll(CLAIM_CONNECTOR)];
  const lastConnector = connectors.at(-1)?.index;
  const lastSpace = before.search(/\s\S*$/);
  let cut = lastConnector ?? (lastSpace >= 0 ? lastSpace : 0);
  // "หยิบไม้แล้วตีหัวมันสลบ": the clause after the connector is still an
  // action, so only the claim word itself is dropped
  const clause = before.slice(cut);
  if (THAI_ACTION_VERBS.some((verb) => clause.includes(verb)) || RUSH_WORDS.test(clause)) {
    cut = match.index;
  }

  const intent = trimmed.slice(0, cut).trim();
  return { intent, claims: [trimmed.slice(cut).trim()] };
}

const TRAP_WORDS = /กับดัก|วางดัก|ดักรอ|ดักไว้|ดักทาง|ซุ่ม|ล่อให้|ล่อมัน|วางเชือก|ขึงเชือก/;
const STEALTH_WORDS = /ย่อง|อ้อม|แอบ|ลอบ|หลบ|ซ่อน|หมอบ|เงียบ|ถอย|หนี|เลี่ยง/;
const RUSH_WORDS = /ต่อย|ชก|ถีบ|เตะ|ทุบ|ตี|ฟาด|บุก|พุ่ง|ชาร์จ|ทะลวง|กระแทก|ผลัก|ดัน|ปล้ำ|จู่โจม|โจมตี|วิ่งเข้า|ฝ่า/;

/**
 * Reads a PvP stance from what the player said. Trap words win over stealth
 * ("แอบวางกับดัก" is a trap), stealth over rush. Null when nothing matches.
 */
export function classifyPvpStance(text: string): PvpStance | null {
  if (TRAP_WORDS.test(text)) return 'trap';
  if (STEALTH_WORDS.test(text)) return 'stealth';
  if (RUSH_WORDS.test(text)) return 'rush';
  return null;
}

/** Stance used when a character does not answer a clash in time. */
export function defaultStanceFor(archetype?: BotArchetype): PvpStance {
  if (archetype === 'bold') return 'rush';
  if (archetype === 'schemer') return 'trap';
  return 'stealth';
}

function escapeTagValue(value: string): string {
  return value.replace(/[<>&"]/g, (ch) =>
    ch === '<' ? '‹' : ch === '>' ? '›' : ch === '&' ? 'และ' : "'"
  );
}

/**
 * Wraps a player's intent for the director. Angle brackets are neutralised so
 * a player cannot close the tag or forge an <engine_verdict>.
 */
export function formatPlayerAttemptTag(
  actor: string,
  stance: PvpStance | null,
  intentText: string
): string {
  const stanceAttr = stance ? ` stance="${stance}"` : '';
  return `<player_attempt actor="${escapeTagValue(actor)}"${stanceAttr}>${escapeTagValue(intentText)}</player_attempt>`;
}

/** Full Layer 1 pass: clean, cap, strip claims, classify and tag. */
export function normalizePlayerIntent(
  actor: string,
  raw: string
): { intent: string; claims: string[]; stance: PvpStance | null; tag: string } {
  const cleaned = capActionLength(normalizeVoiceActionText(raw));
  const { intent, claims } = stripOutcomeClaims(cleaned);
  const stance = classifyPvpStance(intent);
  return { intent, claims, stance, tag: formatPlayerAttemptTag(actor, stance, intent) };
}
