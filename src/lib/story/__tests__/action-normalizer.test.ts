import { describe, expect, it } from 'vitest';
import {
  normalizeVoiceActionText,
  pickBestSpeechAlternative,
  repairThaiGameTerms,
} from '@/lib/story/action-normalizer';

describe('action-normalizer', () => {
  it('cleans whitespace/punctuation and preserves short Thai physical verbs', () => {
    expect(normalizeVoiceActionText('  ต่อย  ')).toBe('ต่อย');
    expect(normalizeVoiceActionText('ทุบกระจก!')).toBe('ทุบกระจก!');
    expect(normalizeVoiceActionText('...วิ่งหนีลงบันได...')).toBe(
      'วิ่งหนีลงบันได'
    );
  });

  it('conservatively fixes known standalone ASR slips without corrupting normal sentences', () => {
    expect(normalizeVoiceActionText('ตอย')).toBe('ต่อย');
    expect(normalizeVoiceActionText('ทุป')).toBe('ทุบ');
    expect(normalizeVoiceActionText('ลอค')).toBe('ล็อก');
    expect(normalizeVoiceActionText('ฉันกำลังตอยคำถามอยู่')).toBe(
      'ฉันกำลังตอยคำถามอยู่'
    );
  });

  it('prefers SpeechRecognition alternative containing a Thai action verb', () => {
    expect(
      pickBestSpeechAlternative(['ต่อยอด', 'ต่อย', 'ตอย'])
    ).toBe('ต่อย');
    expect(
      pickBestSpeechAlternative(['ทุบกระจกหนี', 'ทบกระจกนี้'])
    ).toBe('ทุบกระจกหนี');
    expect(
      pickBestSpeechAlternative(['', '  ', 'ฉันไม่เชื่อเธอ'])
    ).toBe('ฉันไม่เชื่อเธอ');
  });

  it('repairs Thai game terms and scores SpeechRecognition alternatives using contextHints', () => {
    expect(repairThaiGameTerms('ถามรอปอพอเรื่องคีการ์ด')).toBe(
      'ถามรปภ.เรื่องคีย์การ์ด'
    );
    expect(
      pickBestSpeechAlternative(
        ['คุยกับบัวเรื่องคีย์กาด', 'คุยกับบัวเรื่องคีย์การ์ด'],
        { castNames: ['บัว'], items: ['คีย์การ์ด'] }
      )
    ).toBe('คุยกับบัวเรื่องคีย์การ์ด');
    expect(
      pickBestSpeechAlternative(
        ['เดินไปหาอะไรสักอย่าง', 'เดินไปที่ห้องหมอโกศล'],
        { choices: ['เดินไปที่ห้องหมอโกศล'] }
      )
    ).toBe('เดินไปที่ห้องหมอโกศล');
  });
});
