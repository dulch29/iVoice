import { describe, expect, it } from 'vitest';
import { classifyMicroReaction } from '@/lib/audio/micro-reactions';

describe('classifyMicroReaction', () => {
  it('classifies casual, physical rush, stealth, intercom, urgent, and default inputs', () => {
    expect(classifyMicroReaction('คุยอะไรก็ได้', 'room', true).kind).toBe(
      'casual_banter'
    );
    expect(classifyMicroReaction('คว้าขวานวิ่งฝ่าออกไป', 'room', false).kind).toBe(
      'physical_rush'
    );
    expect(classifyMicroReaction('ย่องส่องไฟฉายดูหลังประตู', 'room', false).kind).toBe(
      'stealth_inspect'
    );
    expect(classifyMicroReaction('กดอินเตอร์คอมถามรปภ.', 'condo', false)).toEqual(
      expect.objectContaining({
        kind: 'intercom_talk',
        caption: expect.stringContaining('อินเตอร์คอม'),
      })
    );
    expect(classifyMicroReaction('รีบช่วยด่วน!', 'room', false).kind).toBe(
      'urgent_panic'
    );
    expect(classifyMicroReaction('ยืนนิ่งๆ รอดู', 'room', false, 0).kind).toBe(
      'tense_default'
    );
  });

  it('rotates default captions by seed and customizes car radio text', () => {
    const a = classifyMicroReaction('ยืนดูเฉยๆ', 'room', false, 0);
    const b = classifyMicroReaction('ยืนดูเฉยๆ', 'room', false, 1);
    expect(a.caption).not.toBe(b.caption);

    const car = classifyMicroReaction('ถามวิทยุหน่อย', 'car', false);
    expect(car.caption).toContain('วิทยุรถ');
  });
});
