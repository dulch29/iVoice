import { describe, expect, it } from 'vitest';
import { extractTimedFoleyCues } from '@/lib/audio/foley-triggers';

describe('extractTimedFoleyCues', () => {
  it('detects dragging footsteps, gurney creak, and glass crunch with bounded timing', () => {
    const events = extractTimedFoleyCues(
      'ข้างล่างมีเสียงลากขาเดินขึ้นมา ตามด้วยเสียงรถเข็นเหล็ก'
    );
    expect(events).toHaveLength(2);
    expect(events[0].cue).toBe('dragging_footsteps');
    expect(events[0].delayRatio).toBeGreaterThanOrEqual(0.08);
    expect(events[0].delayRatio).toBeLessThanOrEqual(0.78);
    expect(events[1].cue).toBe('gurney_creak');

    const glass = extractTimedFoleyCues('เธอเหยียบเศษกระจกดังกร๊อบตรงประตู');
    expect(glass[0].cue).toBe('glass_crunch');
  });

  it('applies directional stereo pan from left/right Thai keywords', () => {
    const left = extractTimedFoleyCues('ทางซ้ายมีเสียงลากเท้าเข้ามาใกล้');
    const right = extractTimedFoleyCues('ทางขวามีเสียงเคาะประตูเบาๆ');
    expect(left[0].pan).toBeLessThan(0);
    expect(right[0].pan).toBeGreaterThan(0);
  });

  it('deduplicates against primarySfx and caps at 2 background foley cues', () => {
    const deduped = extractTimedFoleyCues(
      'เสียงเคาะประตูดังขึ้นก่อนไฟดับและมีเสียงลากขาพร้อมรถเข็น',
      'knock'
    );
    expect(deduped.some((e) => e.cue === 'knock')).toBe(false);
    expect(deduped).toHaveLength(2);
  });
});
