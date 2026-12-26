import type { AmbientProfile } from '@/stories/types';

export type MicroReactionKind =
  | 'physical_rush'
  | 'stealth_inspect'
  | 'intercom_talk'
  | 'urgent_panic'
  | 'casual_banter'
  | 'tense_default';

export interface MicroReactionResult {
  kind: MicroReactionKind;
  caption: string;
}

const CAPTIONS: Record<MicroReactionKind, readonly string[]> = {
  casual_banter: [
    'คู่หูหันขวับมาทางคุณทันที...',
    'บรรยากาศตรงหน้าเริ่มปั่นขึ้นทันตา...',
  ],
  physical_rush: [
    'เสียงพื้นลั่นและแรงกระแทกดังขึ้นทันที...',
    'จังหวะขยับตัวพุ่งไปข้างหน้าทำให้อีกฝั่งชะงัก...',
  ],
  stealth_inspect: [
    'คุณชะลอลมหายใจลง—เสียงรอบข้างเงียบกริบ...',
    'แสงและเสียงขยับเบาๆ เผยบางอย่างตรงหน้า...',
  ],
  intercom_talk: [
    'อีกฝั่งเงียบไปเสี้ยววินาทีก่อนเริ่มขยับปาก...',
    'สัญญาณปลายสายซ่าขึ้นเหมือนมีคนกำลังจะตอบ...',
  ],
  urgent_panic: [
    'ชีพจรเต้นแรงขึ้นทันที—บางอย่างกำลังขยับเข้ามา...',
    'เสียงหายใจสะดุ้งดังขึ้นจากความมืด...',
  ],
  tense_default: [
    'เสียงหายใจสะดุ้งดังขึ้นจากตรงหน้า...',
    'ความเงียบรอบตัวขาดผึงเหมือนมีคนขยับ...',
    'เงาตรงหน้าชะงักตามคำพูดของคุณ...',
  ],
};

function pickCaption(kind: MicroReactionKind, seed: number): string {
  const list = CAPTIONS[kind];
  return list[Math.abs(seed) % list.length];
}

/**
 * Classifies player input in 0ms to pick a diegetic micro-reaction sound and
 * subtitle cue that fills the LLM + TTS wait window without extra API calls.
 */
export function classifyMicroReaction(
  input: string,
  ambience: AmbientProfile,
  isCasual: boolean,
  seed = 0
): MicroReactionResult {
  const trimmed = input.trim();

  if (isCasual) {
    return {
      kind: 'casual_banter',
      caption: pickCaption('casual_banter', seed),
    };
  }
  if (/ต่อย|ชก|ถีบ|พัง|วิ่ง|หนี|กระโดด|ฝ่า|ขวาน|ฟัน|ทุบ|พุ่ง/.test(trimmed)) {
    return {
      kind: 'physical_rush',
      caption: pickCaption('physical_rush', seed),
    };
  }
  if (/ย่อง|แอบ|หลบ|ซ่อน|ส่อง|ไฟฉาย|แง้ม|ตรวจ|ค้น|ฟัง|สังเกต/.test(trimmed)) {
    return {
      kind: 'stealth_inspect',
      caption: pickCaption('stealth_inspect', seed),
    };
  }
  if (/ถาม|เรียก|คุย|ตอบ|บอก|โทร|อินเตอร์คอม|รปภ|วิทยุ|ตะโกน/.test(trimmed)) {
    const caption =
      ambience === 'car'
        ? 'สัญญาณวิทยุรถซ่าขึ้นเหมือนมีคนกำลังจะตอบ...'
        : ambience === 'condo'
          ? 'สัญญาณอินเตอร์คอมซ่าขึ้นก่อนปลายสายจะขยับ...'
          : pickCaption('intercom_talk', seed);
    return {
      kind: 'intercom_talk',
      caption,
    };
  }
  if (/ช่วย|รีบ|ระวัง|อย่า|กลัว/.test(trimmed)) {
    return {
      kind: 'urgent_panic',
      caption: pickCaption('urgent_panic', seed),
    };
  }

  return {
    kind: 'tense_default',
    caption: pickCaption('tense_default', seed),
  };
}
