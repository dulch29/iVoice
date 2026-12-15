import { expect, test, type Page, type Route } from '@playwright/test';
import { CLUBROOM_404_BLUEPRINT } from '../../src/stories/clubroom-404';
import { RUBBER_PLANTATION_BLUEPRINT } from '../../src/stories/rubber-plantation';
import { createGameState } from '../../src/stories/state';
import type { DirectorTurnResponse } from '../../src/stories/types';

function buildSilentWavBase64(durationMs = 40): string {
  const sampleRate = 8000;
  const numSamples = Math.max(80, Math.floor((sampleRate * durationMs) / 1000));
  const dataSize = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);
  return buffer.toString('base64');
}

const SILENT_WAV_BUFFER = Buffer.from(buildSilentWavBase64(40), 'base64');
const SILENT_WAV_BASE64 = SILENT_WAV_BUFFER.toString('base64');

async function stubAudioAndTts(page: Page, ttsDurationMs = 40): Promise<void> {
  const wavBuffer = Buffer.from(buildSilentWavBase64(ttsDurationMs), 'base64');
  const wavBase64 = wavBuffer.toString('base64');

  await page.route('**/api/voice/tts', async (route: Route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        audioBase64: wavBase64,
        mimeType: 'audio/wav',
        provider: 'edge',
        fallback: false,
      }),
    });
  });

  await page.route('**/audio/**', async (route: Route) => {
    await route.fulfill({
      status: 200,
      contentType: 'audio/wav',
      body: SILENT_WAV_BUFFER,
    });
  });
}

function attachErrorCollector(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      errors.push(`console.error: ${msg.text()}`);
    }
  });
  page.on('pageerror', (err) => {
    errors.push(`pageerror: ${err.message}`);
  });
  return errors;
}

test.describe('iVoice Extended E2E Coverage (Zero Paid API Spend)', () => {
  test('1. Custom Episode Studio (Mobile 390x844): error alert, mocked generation preview, enter Stage, zero overflow', async ({
    page,
  }) => {
    const errors = attachErrorCollector(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await stubAudioAndTts(page, 40);

    let generateCalls = 0;
    const customBlueprint = {
      ...CLUBROOM_404_BLUEPRINT,
      id: 'custom-e2e-station',
      title: 'สถานีวิทยุใต้ดิน 99',
      subtitle: 'ตอนพิเศษทดสอบ E2E',
      openingTurn: {
        ...CLUBROOM_404_BLUEPRINT.openingTurn,
        segments: [
          {
            speaker: 'narrator' as const,
            mood: 'calm' as const,
            text: 'คลื่นรบกวนดังมาจากอุโมงค์ใต้ดินของสถานีเก่า',
            deliveryNote: '',
            sfx: 'none' as const,
            pauseMs: 0,
          },
        ],
      },
    };

    await page.route('**/api/story/generate', async (route: Route) => {
      generateCalls += 1;
      if (generateCalls === 1) {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'ระบบจำลองขัดข้องชั่วคราว' }),
        });
        return;
      }

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          blueprint: customBlueprint,
          mode: 'gemini',
        }),
      });
    });

    await page.goto('/');

    await page.getByRole('button', { name: /Episodes/i }).click();
    const studioToggle = page.getByRole('button', { name: 'สร้างตอนใหม่ตามใจคุณ' });
    await expect(studioToggle).toBeVisible();
    await studioToggle.click();

    await page
      .getByRole('textbox', { name: 'ธีมเรื่องใหม่' })
      .fill('หนีออกจากสถานีวิทยุใต้ดิน');

    // First generate call fails -> inline role="alert" must display
    const generateBtn = page.getByRole('button', { name: 'สร้างตอนด้วย AI' });
    await generateBtn.click();
    const errorAlert = page.locator('[role="alert"]:not(#__next-route-announcer__)');
    await expect(errorAlert).toBeVisible();
    await expect(errorAlert).toContainText('ระบบจำลองขัดข้องชั่วคราว');

    // Second generate call succeeds -> preview displays and mobile viewport has zero horizontal overflow
    await generateBtn.click();
    const previewRegion = page.getByRole('region', { name: 'พรีวิวตอนที่สร้าง' });
    await expect(previewRegion).toBeVisible();
    await expect(previewRegion.getByText('สถานีวิทยุใต้ดิน 99')).toBeVisible();
    await expect(previewRegion.getByText('AI Generated')).toBeVisible();

    const previewOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth
    );
    expect(previewOverflow).toBeLessThanOrEqual(390);

    // Enter Stage directly from CustomEpisodeStudio preview
    await previewRegion.getByRole('button', { name: 'เริ่มเล่นเดี่ยว' }).click();
    await expect(page.getByRole('button', { name: 'กลับไปหน้าเมนู' })).toBeVisible();
    await expect(
      page
        .locator('p.sr-only')
        .filter({ hasText: 'คลื่นรบกวนดังมาจากอุโมงค์ใต้ดินของสถานีเก่า' })
    ).toBeAttached();

    const unexpectedErrors = errors.filter(
      (msg) => !msg.includes('status of 500')
    );
    expect(unexpectedErrors).toEqual([]);
  });

  test('2. Driving Mode Hands-Free Flow (Mock SpeechRecognition): auto-listen, voice turn submission, and voice pause command', async ({
    page,
  }) => {
    const errors = attachErrorCollector(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await stubAudioAndTts(page, 40);

    await page.addInitScript(() => {
      type RecInstance = {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((e: unknown) => void) | null;
        onerror: ((e: unknown) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };

      const win = window as unknown as {
        __mockSpeechRec?: RecInstance;
        __mockSpeechStartCount: number;
        __emitSpeech: (text: string) => void;
        SpeechRecognition: new () => RecInstance;
        webkitSpeechRecognition: new () => RecInstance;
      };

      win.__mockSpeechStartCount = 0;

      class MockSpeechRecognition {
        lang = 'th-TH';
        interimResults = true;
        maxAlternatives = 3;
        onresult: ((e: unknown) => void) | null = null;
        onerror: ((e: unknown) => void) | null = null;
        onend: (() => void) | null = null;

        start() {
          win.__mockSpeechStartCount += 1;
          win.__mockSpeechRec = this;
        }

        stop() {
          this.onend?.();
        }
      }

      win.SpeechRecognition = MockSpeechRecognition;
      win.webkitSpeechRecognition = MockSpeechRecognition;
      win.__emitSpeech = (text: string) => {
        const rec = win.__mockSpeechRec;
        if (!rec) throw new Error('MockSpeechRecognition was not started');
        const result = Object.assign([{ transcript: text }], { isFinal: true });
        rec.onresult?.({ results: [result] });
        rec.onend?.();
      };
    });

    const submittedInputs: string[] = [];
    await page.route('**/api/story/turn', async (route: Route) => {
      const payload = route.request().postDataJSON() as { playerInput?: string };
      if (payload?.playerInput) {
        submittedInputs.push(payload.playerInput);
      }

      const nextTurn: DirectorTurnResponse = {
        mode: 'demo',
        clockTime: '23:25',
        currentBeat: 2,
        tensionDelta: 10,
        trustDelta: { mint: 5, knight: 0 },
        newClues: [],
        worldState: {
          ...createGameState(RUBBER_PLANTATION_BLUEPRINT).worldState,
          locationLabel: 'ริมตลิ่งป่ายาง',
        },
        segments: [
          {
            speaker: 'narrator',
            mood: 'calm',
            text: 'เสียงพายกระทบน้ำดังแว่วมาจากอีกฟากของคลองมืด',
            deliveryNote: '',
            sfx: 'none',
            pauseMs: 0,
          },
        ],
        choices: RUBBER_PLANTATION_BLUEPRINT.openingTurn.choices,
        ended: false,
      };

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(nextTurn),
      });
    });

    await page.goto('/');

    // Open Mode panel and launch Driving Mode
    await page.getByRole('button', { name: /Mode/i }).click();
    const modeRegion = page.getByRole('region', { name: /Mode/i });
    const drivingBtn = modeRegion.getByRole('button', {
      name: /Driving Mode/i,
    });
    await expect(drivingBtn).toBeEnabled();
    await drivingBtn.click();

    const tapMicBtn = page.getByRole('button', {
      name: 'แตะเพื่อพูดหรือแทรกเสียงในโหมดขับรถ',
    });
    await expect(tapMicBtn).toBeVisible();
    await expect(tapMicBtn).toContainText('โหมดขับรถเปิดอยู่');

    // Wait for auto-listen to open the mock SpeechRecognition mic after opening audio
    await expect
      .poll(
        () =>
          page.evaluate(
            () => (window as unknown as { __mockSpeechStartCount: number }).__mockSpeechStartCount
          ),
        { timeout: 10_000 }
      )
      .toBeGreaterThanOrEqual(1);

    // Emit voice command -> triggers /api/story/turn
    await page.evaluate(() => {
      (window as unknown as { __emitSpeech: (t: string) => void }).__emitSpeech(
        'สำรวจรอบคลอง'
      );
    });

    await expect
      .poll(() => submittedInputs[0], { timeout: 10_000 })
      .toBe('สำรวจรอบคลอง');
    await expect(
      page
        .locator('p.sr-only')
        .filter({ hasText: 'เสียงพายกระทบน้ำดังแว่วมาจากอีกฟากของคลองมืด' })
    ).toBeAttached();

    // Wait for second auto-listen cycle after turn response audio completes
    await expect
      .poll(
        () =>
          page.evaluate(
            () => (window as unknown as { __mockSpeechStartCount: number }).__mockSpeechStartCount
          ),
        { timeout: 10_000 }
      )
      .toBeGreaterThanOrEqual(2);

    // Emit Thai pause command ("หยุดก่อน") -> pauses Driving Mode cleanly
    await page.evaluate(() => {
      (window as unknown as { __emitSpeech: (t: string) => void }).__emitSpeech(
        'หยุดก่อน'
      );
    });

    await expect(tapMicBtn).toContainText('พักโหมดขับรถแล้ว · แตะที่นี่เพื่อฟังต่อ');

    const pausedCount = await page.evaluate(
      () => (window as unknown as { __mockSpeechStartCount: number }).__mockSpeechStartCount
    );
    await page.waitForTimeout(500);
    const afterWaitCount = await page.evaluate(
      () => (window as unknown as { __mockSpeechStartCount: number }).__mockSpeechStartCount
    );
    expect(afterWaitCount).toBe(pausedCount);
    expect(errors).toEqual([]);
  });

  test('3. /sdk Playground (Desktop 1280x800 + Mobile 390x844): select story, start session, send turn, sync clue, play TTS, zero overflow', async ({
    page,
  }) => {
    const errors = attachErrorCollector(page);
    await page.setViewportSize({ width: 1280, height: 800 });

    let ttsCalled = false;

    await page.route('**/api/v1/stories', async (route: Route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          stories: [
            {
              id: 'vault-b2',
              title: 'ห้องนิรภัยชั้น B2',
              subtitle: 'หนอนในสายวิทยุ',
            },
            {
              id: 'clubroom-404',
              title: CLUBROOM_404_BLUEPRINT.title,
              subtitle: CLUBROOM_404_BLUEPRINT.subtitle,
            },
          ],
        }),
      });
    });

    await page.route('**/api/v1/sessions/start', async (route: Route) => {
      const state = createGameState(CLUBROOM_404_BLUEPRINT);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          state,
          turn: {
            ...CLUBROOM_404_BLUEPRINT.openingTurn,
            segments: [
              {
                speaker: 'narrator',
                mood: 'calm',
                text: 'เครื่องเล่นเทปในห้องชมรม 404 เริ่มหมุนช้าๆ',
                deliveryNote: '',
                sfx: 'none',
                pauseMs: 0,
              },
            ],
          },
          events: [
            {
              type: 'SESSION_STARTED',
              storyId: 'clubroom-404',
              title: CLUBROOM_404_BLUEPRINT.title,
            },
          ],
        }),
      });
    });

    await page.route('**/api/v1/sessions/turn', async (route: Route) => {
      const base = createGameState(CLUBROOM_404_BLUEPRINT);
      const nextState = {
        ...base,
        turnCount: 1,
        clockTime: '23:52',
        cluesFound: ['รหัสลับจากเกมหลัก'],
      };
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          state: nextState,
          turn: {
            mode: 'demo',
            clockTime: '23:52',
            currentBeat: 2,
            tensionDelta: 10,
            trustDelta: { mint: 10, knight: 0 },
            newClues: ['รหัสลับจากเกมหลัก'],
            worldState: {
              ...base.worldState,
              locationLabel: 'แผงควบคุมเสียง',
            },
            segments: [
              {
                speaker: 'mint',
                mood: 'revelation',
                text: 'เจอรหัสสลักอยู่ใต้แผงควบคุมแล้ว!',
                deliveryNote: '',
                sfx: 'none',
                pauseMs: 0,
              },
            ],
            choices: CLUBROOM_404_BLUEPRINT.openingTurn.choices,
            ended: false,
          },
          events: [{ type: 'CLUE_FOUND', clue: 'รหัสลับจากเกมหลัก' }],
        }),
      });
    });

    await page.route('**/api/v1/tts', async (route: Route) => {
      ttsCalled = true;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          audioBase64: SILENT_WAV_BASE64,
          mimeType: 'audio/wav',
          fallback: false,
        }),
      });
    });

    await page.goto('/sdk');

    const storySelect = page.locator('#sdk-story');
    await expect(storySelect).toBeVisible();
    await expect(storySelect.locator('option[value="clubroom-404"]')).toHaveCount(1);
    await storySelect.selectOption('clubroom-404');

    await page.getByRole('button', { name: /เริ่มเซสชัน/ }).click();
    await expect(
      page.getByText('เครื่องเล่นเทปในห้องชมรม 404 เริ่มหมุนช้าๆ', { exact: true })
    ).toBeVisible();

    await page.locator('details summary', { hasText: 'ดู Raw JSON Response ล่าสุด' }).click();
    await expect(page.locator('details pre')).toContainText('SESSION_STARTED');

    await page.getByLabel('พิมพ์คำสั่งส่งเข้า API').fill('ตรวจสอบแผงควบคุม');
    await page.getByRole('button', { name: 'ส่งคำสั่ง' }).click();

    await expect(
      page.getByText('เจอรหัสสลักอยู่ใต้แผงควบคุมแล้ว!', { exact: true })
    ).toBeVisible();
    await expect(page.getByText('ปลดล็อกแล้ว')).toBeVisible();
    await expect(page.getByText('1 ชิ้น')).toBeVisible();
    await expect(page.getByText('CLUE_FOUND', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'เล่นเสียงจาก /api/v1/tts' }).first().click();
    await expect.poll(() => ttsCalled).toBe(true);
    await expect(
      page.locator('[role="alert"]:not(#__next-route-announcer__)')
    ).toHaveCount(0);

    // Check Mobile responsiveness & zero horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth
    );
    expect(mobileOverflow).toBeLessThanOrEqual(390);
    expect(errors).toEqual([]);
  });

  test('4. Volume Popover Non-Occlusion + Strict Minimal StageHeader Guard', async ({
    page,
  }) => {
    const errors = attachErrorCollector(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await stubAudioAndTts(page, 40);

    await page.goto('/');
    await page.getByRole('button', { name: 'ภาพ + แผนที่' }).click();
    await page.getByRole('button', { name: 'เริ่มฟังเทป' }).click();

    const header = page.locator('main > header');
    await expect(header).toBeVisible();

    // Strict Design Polish guard: no progressbar tracks in StageHeader
    await expect(header.getByRole('progressbar')).toHaveCount(0);

    await page.getByRole('button', { name: 'ปรับระดับเสียง' }).click();
    const audioPopover = page.getByRole('dialog', { name: 'ปรับระดับเสียงหลัก' });
    await expect(audioPopover).toBeVisible();

    const slider = audioPopover.getByRole('slider', { name: 'ระดับเสียงหลัก' });
    const muteBtn = audioPopover.getByRole('button', { name: 'ปิดเสียง' });
    await expect(slider).toBeVisible();
    await expect(muteBtn).toBeVisible();

    // Hit-test centers of slider & mute button via document.elementFromPoint to prove zero occlusion by Minimap/Cards
    const sliderBox = await slider.boundingBox();
    const muteBox = await muteBtn.boundingBox();
    expect(sliderBox).not.toBeNull();
    expect(muteBox).not.toBeNull();

    const sliderHitInsidePopover = await page.evaluate(
      ({ x, y }) => {
        const hit = document.elementFromPoint(x, y);
        const dialog = document.querySelector('[role="dialog"][aria-label="ปรับระดับเสียงหลัก"]');
        return Boolean(hit && dialog && dialog.contains(hit));
      },
      { x: sliderBox!.x + sliderBox!.width / 2, y: sliderBox!.y + sliderBox!.height / 2 }
    );
    expect(sliderHitInsidePopover).toBe(true);

    const muteHitInsidePopover = await page.evaluate(
      ({ x, y }) => {
        const hit = document.elementFromPoint(x, y);
        const dialog = document.querySelector('[role="dialog"][aria-label="ปรับระดับเสียงหลัก"]');
        return Boolean(hit && dialog && dialog.contains(hit));
      },
      { x: muteBox!.x + muteBox!.width / 2, y: muteBox!.y + muteBox!.height / 2 }
    );
    expect(muteHitInsidePopover).toBe(true);

    await muteBtn.click();
    await expect(
      audioPopover.getByRole('button', { name: 'เปิดเสียง' })
    ).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(audioPopover).toBeHidden();
    expect(errors).toEqual([]);
  });

  test('5. Notes Drawer Keyboard Focus Trap & Focus Restore', async ({ page }) => {
    const errors = attachErrorCollector(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await stubAudioAndTts(page, 40);

    await page.goto('/');
    await page.getByRole('button', { name: 'เริ่มฟังเทป' }).click();

    const notesBtn = page.getByRole('button', { name: 'เปิดหรือปิดบันทึกและเบาะแส' });
    await expect(notesBtn).toBeVisible();
    await notesBtn.focus();
    await notesBtn.click();

    const drawer = page.getByRole('dialog', { name: 'บันทึก เบาะแส และสถานการณ์' });
    await expect(drawer).toBeVisible();

    const assertFocusInsideDrawer = async () => {
      const isInside = await page.evaluate(() => {
        const dlg = document.querySelector(
          '[role="dialog"][aria-label="บันทึก เบาะแส และสถานการณ์"]'
        );
        return Boolean(dlg && document.activeElement && dlg.contains(document.activeElement));
      });
      expect(isInside).toBe(true);
    };

    await assertFocusInsideDrawer();

    for (let i = 0; i < 6; i += 1) {
      await page.keyboard.press('Tab');
      await assertFocusInsideDrawer();
    }

    for (let i = 0; i < 6; i += 1) {
      await page.keyboard.press('Shift+Tab');
      await assertFocusInsideDrawer();
    }

    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(notesBtn).toBeFocused();
    expect(errors).toEqual([]);
  });
});
