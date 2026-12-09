import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { generateNextTurn } from '@/lib/ai/director';
import { StoryBlueprintSchema } from '@/lib/ai/story-schema';
import { getCurrentInkChoices, advanceInkStory } from '@/lib/narrative/ink-engine';
import { APARTMENT_904_BLUEPRINT } from '@/stories/apartment-904';
import { CLUBROOM_404_BLUEPRINT } from '@/stories/clubroom-404';
import { HIGHWAY_2AM_BLUEPRINT } from '@/stories/highway-2am';
import { VAULT_B2_BLUEPRINT } from '@/stories/vault-b2';
import { applyTurnToGameState, createGameState } from '@/stories/state';

const ALL_BLUEPRINTS = [
  CLUBROOM_404_BLUEPRINT,
  HIGHWAY_2AM_BLUEPRINT,
  APARTMENT_904_BLUEPRINT,
  VAULT_B2_BLUEPRINT,
];

describe('Story Blueprints validation & consistency', () => {
  it('validates all 3 blueprints against StoryBlueprintSchema', () => {
    for (const bp of ALL_BLUEPRINTS) {
      const result = StoryBlueprintSchema.safeParse(bp);
      expect(result.success, `${bp.id}: ${result.success ? '' : result.error.message}`).toBe(true);
    }
  });

  it('verifies every audioUrl and backgroundImage exists in public/', () => {
    const publicDir = join(process.cwd(), 'public');
    for (const bp of ALL_BLUEPRINTS) {
      if (bp.backgroundImage) {
        const imgPath = join(publicDir, bp.backgroundImage.replace(/^\//, ''));
        expect(existsSync(imgPath), `Missing backgroundImage for ${bp.id}: ${bp.backgroundImage}`).toBe(true);
      }
      for (const seg of bp.openingTurn.segments) {
        if (seg.audioUrl) {
          const audioPath = join(publicDir, seg.audioUrl.replace(/^\//, ''));
          expect(existsSync(audioPath), `Missing audioUrl for ${bp.id}: ${seg.audioUrl}`).toBe(true);
          const buf = readFileSync(audioPath);
          expect(buf.length, `Empty audio file: ${seg.audioUrl}`).toBeGreaterThan(1000);
          const isWav = buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE';
          const isMp3 =
            buf.toString('ascii', 0, 3) === 'ID3' ||
            (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0);
          if (seg.audioUrl.endsWith('.wav')) {
            expect(isWav, `Expected RIFF/WAVE header for ${seg.audioUrl}`).toBe(true);
            const byteRate = buf.readUInt32LE(28);
            const dataLen = buf.readUInt32LE(40);
            const durSec = byteRate > 0 ? dataLen / byteRate : 0;
            expect(durSec, `Sluggish WAV duration (${durSec.toFixed(2)}s) for ${seg.audioUrl}`).toBeLessThanOrEqual(20);
          } else if (seg.audioUrl.endsWith('.mp3')) {
            expect(isMp3, `Expected MP3 header for ${seg.audioUrl}`).toBe(true);
          }
        }
      }
    }
  });

  it('sets proper dspProfile, register, ambience, and SFX across all 3 blueprints', () => {
    // Ep 1: Clubroom 404
    expect(CLUBROOM_404_BLUEPRINT.cast.tape.dspProfile).toBe('haunted_tape');
    expect(CLUBROOM_404_BLUEPRINT.cast.mint.dspProfile).toBe('room_human');
    expect(CLUBROOM_404_BLUEPRINT.cast.knight.dspProfile).toBe('room_human');
    expect(CLUBROOM_404_BLUEPRINT.cast.mint.register).toBe('peer');
    expect(CLUBROOM_404_BLUEPRINT.cast.knight.register).toBe('peer');
    expect(CLUBROOM_404_BLUEPRINT.truthSheet).toContain('เทปม้วนเดิม');
    expect(CLUBROOM_404_BLUEPRINT.truthSheet).not.toContain('เพิ่งเข้าชมรมปีนี้');
    expect(
      CLUBROOM_404_BLUEPRINT.openingTurn.segments.map((s) => s.text).join(' ')
    ).toMatch(/เที่ยงคืน|00:00/);

    // Ep 2: Highway 2 AM
    expect(HIGHWAY_2AM_BLUEPRINT.cast.tape.dspProfile).toBe('car_radio');
    expect(HIGHWAY_2AM_BLUEPRINT.cast.knight.dspProfile).toBe('phone_call');
    expect(HIGHWAY_2AM_BLUEPRINT.cast.knight.register).toBe('senior_polite');
    expect(HIGHWAY_2AM_BLUEPRINT.openingSummary).not.toMatch(/สายเรียกเข้า|โทร/);
    expect(
      HIGHWAY_2AM_BLUEPRINT.openingTurn.segments.map((s) => s.text).join(' ')
    ).toMatch(/02:15|ตีสองสิบห้า/);
    expect(
      HIGHWAY_2AM_BLUEPRINT.openingTurn.segments.some((s) => s.sfx === 'gps_chime')
    ).toBe(true);

    // Ep 3: Apartment 904
    expect(APARTMENT_904_BLUEPRINT.ambience).toBe('condo');
    expect(APARTMENT_904_BLUEPRINT.cast.tape.dspProfile).toBe('digital_recorder');
    expect(APARTMENT_904_BLUEPRINT.cast.knight.dspProfile).toBe('intercom');
    expect(APARTMENT_904_BLUEPRINT.cast.knight.register).toBe('formal_guard');
    expect(APARTMENT_904_BLUEPRINT.truthSheet).toContain('00:55');
    expect(APARTMENT_904_BLUEPRINT.truthSheet).not.toContain('00:40');
    const ep3OpeningSfx = APARTMENT_904_BLUEPRINT.openingTurn.segments.map((s) => s.sfx);
    expect(ep3OpeningSfx).not.toContain('footsteps');
    expect(ep3OpeningSfx).not.toContain('phone_buzz');
    expect(ep3OpeningSfx).toContain('teacup_clink');
    expect(ep3OpeningSfx).toContain('intercom_buzz');

    // Ep 4: Vault B2 (Social Thriller, no ghosts)
    expect(VAULT_B2_BLUEPRINT.theme).toBe('social-thriller');
    expect(VAULT_B2_BLUEPRINT.cast.knight.dspProfile).toBe('car_radio');
    expect(VAULT_B2_BLUEPRINT.cast.tape.dspProfile).toBe('intercom');
    expect(VAULT_B2_BLUEPRINT.truthSheet).toContain('ไม่มีผี');
  });

  it('aligns Clubroom 404 Turn-1 choices with Ink Beat 1 and matches freeform keywords cleanly', () => {
    const blueprintChoices = CLUBROOM_404_BLUEPRINT.openingTurn.choices.map((c) => c.label);
    const inkChoices = getCurrentInkChoices();
    expect(inkChoices).toEqual(blueprintChoices);

    // Asking about Knight should trigger checked_knight path (index 2)
    const askKnightRes = advanceInkStory(undefined, 'ถามไนท์ตรงๆ');
    expect(askKnightRes.newClues[0]).toContain('ไนท์');
    expect(askKnightRes.newClues[0]).not.toContain('เพิ่งเข้าชมรมปีนี้');

    // Checking the door should trigger door path (index 0)
    const checkDoorRes = advanceInkStory(undefined, 'ลองบิดลูกบิดประตู');
    expect(checkDoorRes.newClues[0]).toContain('กลอนประตู');
  });

  it('plays ending_no_shadow audio/segments without splicing ending_same_tape in Clubroom 404 demo', async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    const prevKeys = process.env.GEMINI_API_KEYS;
    const prevLocal = process.env.IVOICE_OPENAI_BASE_URL;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEYS;
    delete process.env.IVOICE_OPENAI_BASE_URL;

    try {
      let state = createGameState(CLUBROOM_404_BLUEPRINT);
      // Dark twist path: Beat 1 -> Beat 2 -> Beat 3 -> Beat 4 -> Beat 5 (ending_no_shadow)
      const choiceIndices = [0, 2, 1, 1];
      let lastTurn;
      for (const idx of choiceIndices) {
        lastTurn = await generateNextTurn(CLUBROOM_404_BLUEPRINT, state, `choice ${idx}`, idx);
        state = applyTurnToGameState(state, lastTurn, `choice ${idx}`);
      }
      expect(lastTurn?.ended).toBe(true);
      expect(lastTurn?.endingId).toBe('ending_no_shadow');
      const fullText = lastTurn?.segments.map((s) => s.text).join(' ') ?? '';
      expect(fullText).toContain('เงา');
      expect(fullText).not.toContain('ม้วนเทปหมุนย้อนกลับ');
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
      if (prevKeys !== undefined) process.env.GEMINI_API_KEYS = prevKeys;
      if (prevLocal !== undefined) process.env.IVOICE_OPENAI_BASE_URL = prevLocal;
    }
  });

  it('Demo fallback for Ep 2 and Ep 3 awards real clues, avoids ghosts in Ep 3, and never auto-awards Secret Endings', async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    const prevKeys = process.env.GEMINI_API_KEYS;
    const prevLocal = process.env.IVOICE_OPENAI_BASE_URL;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEYS;
    delete process.env.IVOICE_OPENAI_BASE_URL;

    try {
      // Ep 2: Highway 2 AM
      let state2 = createGameState(HIGHWAY_2AM_BLUEPRINT);
      let turn2;
      for (let i = 0; i < 6 && !state2.ended; i++) {
        turn2 = await generateNextTurn(HIGHWAY_2AM_BLUEPRINT, state2, 'สำรวจวิทยุและถามฟ้า');
        state2 = applyTurnToGameState(state2, turn2, 'สำรวจวิทยุและถามฟ้า');
      }
      expect(state2.cluesFound.length).toBeGreaterThan(0);
      expect(HIGHWAY_2AM_BLUEPRINT.keyClues).toContain(state2.cluesFound[0]);
      expect(state2.ended).toBe(true);
      expect(state2.endingId).not.toBe('ending_second_two_am');

      // Ep 3: Apartment 904 (psychological-horror -> ZERO ghosts)
      let state3 = createGameState(APARTMENT_904_BLUEPRINT);
      const allEp3Segments: string[] = [];
      const allEp3Sfx: string[] = [];
      let turn3;
      for (let i = 0; i < 6 && !state3.ended; i++) {
        turn3 = await generateNextTurn(APARTMENT_904_BLUEPRINT, state3, 'ตรวจรองเท้าและถามเมย์');
        for (const seg of turn3.segments) {
          allEp3Segments.push(seg.text, seg.spokenText ?? '');
          if (seg.sfx) allEp3Sfx.push(seg.sfx);
          // No raw 3rd-person stage directions inside character dialogue
          if (seg.speaker !== 'narrator') {
            expect(seg.text).not.toContain('หันมามองคุณ');
          }
        }
        state3 = applyTurnToGameState(state3, turn3, 'ตรวจรองเท้าและถามเมย์');
      }
      expect(state3.cluesFound.length).toBeGreaterThan(0);
      expect(APARTMENT_904_BLUEPRINT.keyClues).toContain(state3.cluesFound[0]);
      expect(state3.ended).toBe(true);
      expect(state3.endingId).not.toBe('ending_both_watching');
      const combinedText = allEp3Segments.join(' ');
      expect(combinedText).not.toMatch(/ผี|วิญญาณ|อาถรรพ์|ยืนอยู่ด้านหลัง/);
      expect(allEp3Sfx).not.toContain('whisper_sting');
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
      if (prevKeys !== undefined) process.env.GEMINI_API_KEYS = prevKeys;
      if (prevLocal !== undefined) process.env.IVOICE_OPENAI_BASE_URL = prevLocal;
    }
  });
});
