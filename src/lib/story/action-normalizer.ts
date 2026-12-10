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
};

/**
 * Cleans filler punctuation/whitespace from spoken or typed player input and
 * conservatively repairs standalone short Thai ASR homophone slips.
 */
export function normalizeVoiceActionText(raw: string): string {
  const collapsed = raw
    .replace(/\s+/g, ' ')
    .replace(/^[\s"'`.,!?…-]+|[\s"'`.,…-]+$/g, '')
    .trim();

  if (!collapsed) return '';

  const exactFix = STANDALONE_ASR_CORRECTIONS[collapsed];
  if (exactFix) return exactFix;

  return collapsed;
}

/**
 * Given SpeechRecognition alternatives (top-N), prefers an alternative that
 * contains a clear Thai physical/game action verb; otherwise falls back to the
 * first non-empty alternative.
 */
export function pickBestSpeechAlternative(alternatives: string[]): string {
  const cleaned = alternatives
    .map((alt) => normalizeVoiceActionText(alt))
    .filter(Boolean);

  if (cleaned.length === 0) return '';
  if (cleaned.length === 1) return cleaned[0];

  const exactActionMatch = cleaned.find((candidate) =>
    THAI_ACTION_VERBS.some((verb) => candidate === verb)
  );
  if (exactActionMatch) return exactActionMatch;

  const actionMatch = cleaned.find((candidate) =>
    THAI_ACTION_VERBS.some((verb) => candidate.includes(verb))
  );

  return actionMatch ?? cleaned[0];
}
