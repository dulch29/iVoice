import { describe, expect, it } from 'vitest';
import {
  CastMemberSchema,
  CastRegisterSchema,
  SegmentSchema,
  SfxCueSchema,
  StoryBeatSchema,
  StoryBlueprintSchema,
  StoryEndingSchema,
  StoryThemeSchema,
  VoiceDspProfileSchema,
} from '@/lib/ai/story-schema';
import { CLUBROOM_404_BLUEPRINT } from '@/stories/clubroom-404';

const validSegment = {
  speaker: 'narrator' as const,
  mood: 'eerie' as const,
  deliveryNote: 'whispered slowly',
  text: 'The corridor lights flicker.',
  spokenText: 'The corridor lights flicker.',
  pauseMs: 500,
};

describe('story-schema security & validation', () => {
  describe('audioUrl and backgroundImage validation', () => {
    it('accepts safe relative /audio/... URLs', () => {
      for (const audioUrl of [
        '/audio/sfx/knock.mp3',
        '/audio/voices/mint-01.wav',
        '/audio/ambient/condo_hum.ogg',
        '/audio/line-2.opus',
      ]) {
        const res = SegmentSchema.safeParse({ ...validSegment, audioUrl });
        expect(res.success).toBe(true);
      }
    });

    it('rejects remote http/https URLs and path traversal in audioUrl', () => {
      for (const audioUrl of [
        'http://evil.com/x.mp3',
        'https://evil.com/x.mp3',
        '/audio/../secrets.mp3',
        '/audio/sub/../../etc/passwd.mp3',
        '//evil.com/audio/x.mp3',
        '/images/not-audio.mp3',
        '/audio/bad.exe',
      ]) {
        const res = SegmentSchema.safeParse({ ...validSegment, audioUrl });
        expect(res.success).toBe(false);
      }
    });

    it('accepts safe relative /images/... URLs in StoryBlueprintSchema', () => {
      for (const backgroundImage of [
        '/images/bg-apartment-904.jpg',
        '/images/bg-highway-2am.jpeg',
        '/images/scenes/room_1.png',
        '/images/cover.webp',
      ]) {
        const res = StoryBlueprintSchema.safeParse({
          ...CLUBROOM_404_BLUEPRINT,
          backgroundImage,
        });
        expect(res.success).toBe(true);
      }
    });

    it('rejects remote URLs and path traversal in backgroundImage', () => {
      for (const backgroundImage of [
        'http://evil.com/bg.jpg',
        'https://evil.com/bg.png',
        '/images/../secret.jpg',
        '/images/../../etc/passwd.png',
        '//evil.com/images/bg.jpg',
        '/audio/bg.jpg',
        '/images/bg.svg',
      ]) {
        const res = StoryBlueprintSchema.safeParse({
          ...CLUBROOM_404_BLUEPRINT,
          backgroundImage,
        });
        expect(res.success).toBe(false);
      }
    });
  });

  describe('new ambience, SFX cues, DSP profiles, cast registers, and prePauseMs', () => {
    it('validates condo ambience on StoryBlueprintSchema', () => {
      const res = StoryBlueprintSchema.safeParse({
        ...CLUBROOM_404_BLUEPRINT,
        ambience: 'condo',
      });
      expect(res.success).toBe(true);
    });

    it('validates all 10 new SFX cues and existing cues', () => {
      const newCues = [
        'intercom_buzz',
        'smart_lock_beep',
        'door_creak',
        'gps_chime',
        'flashlight_click',
        'teacup_clink',
        'elevator_ding',
        'ending_sting_dark',
        'ending_sting_relief',
        'crisis_alarm',
      ];
      for (const cue of newCues) {
        expect(SfxCueSchema.safeParse(cue).success).toBe(true);
      }
      expect(SfxCueSchema.safeParse('tape_click').success).toBe(true);
      expect(SfxCueSchema.safeParse('unknown_sfx').success).toBe(false);
    });

    it('validates VoiceDspProfileSchema and CastRegisterSchema', () => {
      for (const dsp of [
        'room_human',
        'haunted_tape',
        'digital_recorder',
        'car_radio',
        'intercom',
        'phone_call',
      ]) {
        expect(VoiceDspProfileSchema.safeParse(dsp).success).toBe(true);
      }
      for (const reg of [
        'peer',
        'senior_polite',
        'formal_guard',
        'mysterious',
        'narrator',
      ]) {
        expect(CastRegisterSchema.safeParse(reg).success).toBe(true);
      }
    });

    it('validates SegmentSchema.prePauseMs bounds (0..2000)', () => {
      expect(SegmentSchema.safeParse({ ...validSegment, prePauseMs: 0 }).success).toBe(true);
      expect(SegmentSchema.safeParse({ ...validSegment, prePauseMs: 2000 }).success).toBe(true);
      expect(SegmentSchema.safeParse({ ...validSegment, prePauseMs: -1 }).success).toBe(false);
      expect(SegmentSchema.safeParse({ ...validSegment, prePauseMs: 2001 }).success).toBe(false);
      expect(SegmentSchema.safeParse({ ...validSegment, prePauseMs: 12.5 }).success).toBe(false);
    });
  });

  describe('size bounds (.max())', () => {
    it('enforces SegmentSchema text, spokenText, and deliveryNote max bounds', () => {
      expect(
        SegmentSchema.safeParse({ ...validSegment, text: 'a'.repeat(601) }).success
      ).toBe(false);
      expect(
        SegmentSchema.safeParse({ ...validSegment, spokenText: 'a'.repeat(801) }).success
      ).toBe(false);
      expect(
        SegmentSchema.safeParse({ ...validSegment, deliveryNote: 'a'.repeat(251) }).success
      ).toBe(false);
    });

    it('enforces CastMemberSchema max bounds and optional register/dspProfile', () => {
      const baseCast = {
        id: 'mint' as const,
        name: 'Mint',
        gender: 'female' as const,
        role: 'Friend',
        voiceName: 'Aoede',
        voiceDescription: 'Warm voice',
        register: 'peer' as const,
        dspProfile: 'room_human' as const,
      };
      expect(CastMemberSchema.safeParse(baseCast).success).toBe(true);
      expect(CastMemberSchema.safeParse({ ...baseCast, name: 'a'.repeat(81) }).success).toBe(false);
      expect(CastMemberSchema.safeParse({ ...baseCast, role: 'a'.repeat(201) }).success).toBe(false);
      expect(CastMemberSchema.safeParse({ ...baseCast, voiceName: 'a'.repeat(61) }).success).toBe(false);
      expect(
        CastMemberSchema.safeParse({ ...baseCast, voiceDescription: 'a'.repeat(301) }).success
      ).toBe(false);
    });

    it('enforces StoryBeatSchema and StoryEndingSchema max bounds', () => {
      const baseBeat = { beat: 1, clockTime: '00:00', title: 'Opening', goal: 'Start' };
      expect(StoryBeatSchema.safeParse(baseBeat).success).toBe(true);
      expect(StoryBeatSchema.safeParse({ ...baseBeat, clockTime: 'a'.repeat(21) }).success).toBe(false);
      expect(StoryBeatSchema.safeParse({ ...baseBeat, title: 'a'.repeat(121) }).success).toBe(false);
      expect(StoryBeatSchema.safeParse({ ...baseBeat, goal: 'a'.repeat(301) }).success).toBe(false);

      const baseEnding = { id: 'end-1', title: 'Ending', conditionSummary: 'Survive' };
      expect(StoryEndingSchema.safeParse(baseEnding).success).toBe(true);
      expect(StoryEndingSchema.safeParse({ ...baseEnding, id: 'a'.repeat(81) }).success).toBe(false);
      expect(StoryEndingSchema.safeParse({ ...baseEnding, title: 'a'.repeat(161) }).success).toBe(false);
      expect(
        StoryEndingSchema.safeParse({ ...baseEnding, conditionSummary: 'a'.repeat(401) }).success
      ).toBe(false);
    });

    it('enforces beats.max(8) and endings.max(6) on StoryBlueprintSchema', () => {
      const nineBeats = Array.from({ length: 9 }, (_, i) => ({
        beat: i + 1,
        clockTime: `00:0${i}`,
        title: `Beat ${i + 1}`,
        goal: `Goal ${i + 1}`,
      }));
      expect(
        StoryBlueprintSchema.safeParse({ ...CLUBROOM_404_BLUEPRINT, beats: nineBeats }).success
      ).toBe(false);

      const sevenEndings = Array.from({ length: 7 }, (_, i) => ({
        id: `end-${i + 1}`,
        title: `Ending ${i + 1}`,
        conditionSummary: `Condition ${i + 1}`,
      }));
      expect(
        StoryBlueprintSchema.safeParse({ ...CLUBROOM_404_BLUEPRINT, endings: sevenEndings }).success
      ).toBe(false);
    });

    it('accepts all 5 StoryThemeSchema values including social-thriller and panic-comedy', () => {
      for (const theme of [
        'classic-horror',
        'psychological-horror',
        'mystery',
        'social-thriller',
        'panic-comedy',
      ]) {
        expect(StoryThemeSchema.safeParse(theme).success).toBe(true);
        expect(
          StoryBlueprintSchema.safeParse({ ...CLUBROOM_404_BLUEPRINT, theme }).success
        ).toBe(true);
      }
      expect(StoryThemeSchema.safeParse('unknown-theme').success).toBe(false);
    });
  });
});
