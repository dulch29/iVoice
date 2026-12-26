import type { SfxCue } from '@/stories/types';

export type BackgroundFoleyCue =
  | 'dragging_footsteps'
  | 'gurney_creak'
  | 'glass_crunch'
  | 'heavy_breathing'
  | 'metal_door_slam'
  | 'water_drip'
  | 'distant_scream'
  | Exclude<SfxCue, 'none'>;

export interface TimedFoleyEvent {
  cue: BackgroundFoleyCue;
  /** Fraction (0.08..0.78) of the active voice clip duration when the foley should enter. */
  delayRatio: number;
  /** Stereo pan from -1 (left) to +1 (right). */
  pan: number;
}

const FOLEY_PATTERNS: ReadonlyArray<{
  pattern: RegExp;
  cue: BackgroundFoleyCue;
}> = [
  { pattern: /ลากขา|ลากเท้า|เท้าลาก/, cue: 'dragging_footsteps' },
  { pattern: /รถเข็น|เตียงเข็น/, cue: 'gurney_creak' },
  { pattern: /เศษกระจก|กระจกแตก|เหยียบกระจก/, cue: 'glass_crunch' },
  { pattern: /หอบหายใจ|หายใจถี่|หายใจรด/, cue: 'heavy_breathing' },
  { pattern: /ประตูเหล็ก|กระแทกประตู|ปิดตาย/, cue: 'metal_door_slam' },
  { pattern: /น้ำหยด|หยดน้ำ/, cue: 'water_drip' },
  { pattern: /กรีดร้อง/, cue: 'distant_scream' },
  { pattern: /ฝีเท้า|ส้นรองเท้า/, cue: 'footsteps' },
  { pattern: /เคาะประตู|เสียงเคาะ/, cue: 'knock' },
  { pattern: /ไฟดับ|ไฟกะพริบ/, cue: 'power_out' },
  { pattern: /แง้มประตู|เปิดประตู|บานพับ/, cue: 'door_creak' },
  { pattern: /คีย์การ์ด/, cue: 'smart_lock_beep' },
  { pattern: /ไฟฉาย/, cue: 'flashlight_click' },
  { pattern: /อินเตอร์คอม|ตามสาย/, cue: 'intercom_buzz' },
];

const MAX_BACKGROUND_FOLEY_PER_SEGMENT = 2;

function detectPan(text: string, matchIndex: number, fallbackIndex: number): number {
  const windowStart = Math.max(0, matchIndex - 20);
  const windowEnd = Math.min(text.length, matchIndex + 28);
  const slice = text.slice(windowStart, windowEnd);
  if (slice.includes('ซ้าย')) return -0.6;
  if (slice.includes('ขวา')) return 0.6;
  return fallbackIndex % 2 === 0 ? -0.35 : 0.35;
}

/**
 * Extracts up to 2 timed, non-blocking background foley cues directly from a
 * Thai narration line so ambient/action sounds (e.g. dragging footsteps) enter
 * naturally at the right moment without delaying voice playback.
 */
export function extractTimedFoleyCues(
  text: string,
  primarySfx?: SfxCue
): TimedFoleyEvent[] {
  if (!text || !text.trim()) return [];
  const seen = new Set<BackgroundFoleyCue>();
  if (primarySfx && primarySfx !== 'none') {
    seen.add(primarySfx);
  }

  const events: TimedFoleyEvent[] = [];
  const len = Math.max(1, text.length);

  for (const { pattern, cue } of FOLEY_PATTERNS) {
    if (events.length >= MAX_BACKGROUND_FOLEY_PER_SEGMENT) break;
    if (seen.has(cue)) continue;

    const match = pattern.exec(text);
    if (!match || typeof match.index !== 'number') continue;

    seen.add(cue);
    const delayRatio = Math.max(0.08, Math.min(0.78, match.index / len));
    events.push({
      cue,
      delayRatio,
      pan: detectPan(text, match.index, events.length),
    });
  }

  return events;
}
