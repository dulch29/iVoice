import { describe, expect, it } from 'vitest';
import { normalizeThaiForTts, splitThaiForGtts } from '../thai-tts-normalize';

describe('normalizeThaiForTts', () => {
  describe('ellipsis & stray period handling', () => {
    it('preserves ... after Thai letters when keepAudioTags is true and normalizes … to ...', () => {
      const out = normalizeThaiForTts('อย่าเพิ่งกลับ... นอก… ไฟดับแล้ว.', {
        keepAudioTags: true,
      });
      expect(out).toContain('อย่าเพิ่งกลับ...');
      expect(out).toContain('นอก...');
      expect(out).not.toContain('…');
      // Stray single period after Thai letter must be stripped
      expect(out).not.toMatch(/ไฟดับแล้ว\./);
      expect(out).toContain('ไฟดับแล้ว');
    });

    it('preserves ... after Thai letters when keepEllipsis is true while stripping audio tags', () => {
      const out = normalizeThaiForTts(
        '[whispers] อย่าเพิ่งกลับ... เสียงมาจากข้างนอก… นอก.',
        { keepEllipsis: true }
      );
      expect(out).not.toContain('[whispers]');
      expect(out).toContain('อย่าเพิ่งกลับ...');
      expect(out).toContain('ข้างนอก...');
      expect(out).not.toMatch(/นอก\.(?!\.)/);
    });

    it('replaces ... with comma pauses when neither keepAudioTags nor keepEllipsis is set', () => {
      const out = normalizeThaiForTts('อย่าเพิ่งกลับ... นอก.');
      expect(out).not.toContain('...');
      expect(out).not.toContain('.');
      expect(out).toContain('อย่าเพิ่งกลับ, นอก');
    });
  });

  describe('ElevenLabs audio tag allowlist', () => {
    it('keeps allowlisted ElevenLabs acting tags and strips unknown/Thai bracketed tags', () => {
      const input =
        '[whispers] เบาๆ นะ [nervous] [กระซิบ] ได้ยินไหม [gasps] [unknown_tag] [sighs] [pauses] [scared] [quietly] [breathes] [trembling] [laughs] [หัวเราะเบาๆ]';
      const out = normalizeThaiForTts(input, { keepAudioTags: true });
      for (const tag of [
        '[whispers]',
        '[nervous]',
        '[gasps]',
        '[sighs]',
        '[pauses]',
        '[scared]',
        '[quietly]',
        '[breathes]',
        '[trembling]',
        '[laughs]',
      ]) {
        expect(out).toContain(tag);
      }
      expect(out).not.toContain('[กระซิบ]');
      expect(out).not.toContain('[unknown_tag]');
      expect(out).not.toContain('[หัวเราะเบาๆ]');
      expect(out).not.toContain('กระซิบ');
      expect(out).not.toContain('unknown_tag');
    });

    it('preserves [panicked] and expressive v3 acting tags with clean spacing, and strips them when keepAudioTags is false', () => {
      const input =
        '[whispers]อย่าเพิ่งกลับ... [gasps][panicked]ไฟดับแล้ว! [nervous] [sighs] [laughs] [excited]';
      const v3Out = normalizeThaiForTts(input, { keepAudioTags: true });
      for (const tag of [
        '[whispers]',
        '[gasps]',
        '[panicked]',
        '[nervous]',
        '[sighs]',
        '[laughs]',
        '[excited]',
      ]) {
        expect(v3Out).toContain(tag);
      }
      expect(v3Out).toContain('[whispers] อย่าเพิ่งกลับ...');
      expect(v3Out).toContain('[panicked] ไฟดับแล้ว!');

      const nonV3Out = normalizeThaiForTts(input, { keepAudioTags: false });
      expect(nonV3Out).not.toMatch(/\[[^\]]+\]/);
      expect(nonV3Out).toContain('อย่าเพิ่งกลับ');
      expect(nonV3Out).toContain('ไฟดับแล้ว!');
    });
  });

  describe('Thai abbreviations & regex boundaries', () => {
    it('expands รปภ., standalone กม., standalone น. after time, ซ., ถ., ชม.', () => {
      expect(normalizeThaiForTts('ถาม รปภ. หน้าตึก')).toMatch(
        /รอปอพอ|เจ้าหน้าที่รักษาความปลอดภัย/
      );
      expect(normalizeThaiForTts('ขับมาอีก 5 กม. ก็ถึง')).toContain('กิโลเมตร');
      expect(normalizeThaiForTts('นัดไว้ 20 น. ตรง')).toContain('นาฬิกา');
      expect(normalizeThaiForTts('เข้า ซ. อารีย์ จาก ถ. พหลโยธิน')).toContain(
        'ซอย'
      );
      expect(normalizeThaiForTts('เข้า ซ. อารีย์ จาก ถ. พหลโยธิน')).toContain(
        'ถนน'
      );
      expect(normalizeThaiForTts('รอมา 2 ชม. แล้ว')).toContain('ชั่วโมง');
    });

    it('never turns ซม.5, ตร.ม.4, or ชม.2 into มัธยม, while still expanding ม.6', () => {
      expect(normalizeThaiForTts('ยาว ซม.5')).not.toContain('มัธยม');
      expect(normalizeThaiForTts('พื้นที่ ตร.ม.4')).not.toContain('มัธยม');
      expect(normalizeThaiForTts('รอ ชม.2')).not.toContain('มัธยม');
      expect(normalizeThaiForTts('เด็ก ม.6 ห้องสี่')).toContain('มัธยม');
    });
  });

  describe('Thai clock formatting', () => {
    it('formats Thai clocks fully in Thai words with no raw ASCII digits', () => {
      const t1 = normalizeThaiForTts('ตอน 00:40 น. ไฟดับ');
      expect(t1).toContain('เที่ยงคืนสี่สิบนาที');
      expect(t1).not.toMatch(/\d/);

      const t2 = normalizeThaiForTts('เวลา 23:45 น. แล้ว');
      expect(t2).toContain('ห้าทุ่มสี่สิบห้า');
      expect(t2).not.toMatch(/\d/);

      const t3 = normalizeThaiForTts('ตื่นตอน 01:15 น.');
      expect(t3).toContain('ตีหนึ่งสิบห้านาที');
      expect(t3).not.toMatch(/\d/);

      const t4 = normalizeThaiForTts('02:00 น.');
      expect(t4).toBe('ตีสอง');
    });
  });

  describe('numerals, decimals, ranges, and English acronyms', () => {
    it('expands episode numerals, decimals, and numeric ranges cleanly', () => {
      expect(normalizeThaiForTts('คอนโดห้อง 904')).toContain('เก้าศูนย์สี่');
      expect(normalizeThaiForTts('คลื่น 91.5')).toContain('เก้าสิบเอ็ดจุดห้า');
      expect(normalizeThaiForTts('เลขที่ 38')).toContain('สามสิบแปด');
      const range = normalizeThaiForTts('รออีก 3-4 นาที');
      expect(range).toContain('ถึง');
      expect(range).not.toContain('ลบ');
      expect(range).not.toContain('-');
    });

    it('pads spaces around expanded English acronyms GPS, LINE, LED, CCTV, VHS', () => {
      expect(normalizeThaiForTts('ดูGPSหน่อย')).toContain('ดู จีพีเอส หน่อย');
      expect(normalizeThaiForTts('ส่งLINEมา')).toContain('ส่ง ไลน์ มา');
      expect(normalizeThaiForTts('ไฟLEDกะพริบ')).toContain('ไฟ แอลอีดี กะพริบ');
      expect(normalizeThaiForTts('เช็กCCTVด่วน')).toContain(
        'เช็ก กล้องวงจรปิด ด่วน'
      );
      expect(normalizeThaiForTts('ม้วนVHSเก่า')).toContain('ม้วน วีเอชเอส เก่า');
    });
  });
});

describe('splitThaiForGtts', () => {
  it('does not orphan Thai final particles into tiny standalone chunks', () => {
    const longSentence =
      'พวกเราต้องรีบออกจากห้องชมรมถ่ายภาพชั้นสี่ก่อนที่ตึกจะปิดสนิทและฝนจะตกลงมาหนักกว่านี้เพราะพรุ่งนี้เขาจะรื้อห้องนี้ทิ้งหมดแล้วจริงๆ นะ';
    const chunks = splitThaiForGtts(longSentence, 125);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(['นะ', 'ครับ', 'ค่ะ', 'ป่ะ', 'วะ', 'สิ', 'เหรอ']).not.toContain(
        chunk.trim()
      );
      expect(chunk.trim().length).toBeGreaterThan(4);
    }
  });
});
