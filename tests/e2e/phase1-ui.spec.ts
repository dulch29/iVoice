import { expect, test, type Page, type Route } from '@playwright/test';
import { RUBBER_PLANTATION_BLUEPRINT } from '../../src/stories/rubber-plantation';
import { createGameState } from '../../src/stories/state';
import type { RoomPublicView } from '../../src/lib/multiplayer/types';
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

async function stubAudioAndTts(page: Page, ttsDurationMs = 40): Promise<void> {
  const wavBuffer = Buffer.from(buildSilentWavBase64(ttsDurationMs), 'base64');
  const wavBase64 = wavBuffer.toString('base64');
  const shortBuffer = Buffer.from(buildSilentWavBase64(40), 'base64');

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
      body: shortBuffer,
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

test.describe('Phase 1 UI Overhaul E2E Suite (Zero Paid API Spend)', () => {
  test('Desktop 1280x800: Cinema HUD vs audio-only layout, StageHeader map & bag buttons, ActionBar timing, Diegetic Pause Overlay Minimap + input focus', async ({
    page,
  }) => {
    const errors = attachErrorCollector(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await stubAudioAndTts(page, 3000);

    await page.goto('/');

    // Toggle audio-only first, verify StartScreen option persists, then switch back to visual-minimap
    await page.getByRole('button', { name: 'เสียงล้วน' }).click();
    await page.getByRole('button', { name: 'เริ่มฟังเทป' }).click();

    // Wait for StageHeader to appear
    const backBtn = page.getByRole('button', { name: 'กลับไปหน้าเมนู' });
    await expect(backBtn).toBeVisible();

    // Audio-only mode: narrow single-column layout (no map button, no minimap, no stage-scene-bg, narrow max-w-2xl)
    await expect(page.getByRole('button', { name: 'เปิดหรือปิดแผนที่' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'แผนที่ย่อ' })).toHaveCount(0);
    await expect(page.getByTestId('stage-scene-bg')).toHaveCount(0);
    const audioOnlyMainWidth = await page
      .locator('main')
      .evaluate((el) => el.getBoundingClientRect().width);
    expect(audioOnlyMainWidth).toBeLessThanOrEqual(680);

    // Go back to menu (auto-saves run, so StartScreen now shows เล่นต่อ / เริ่มเรื่องใหม่)
    await backBtn.click();
    await page.getByRole('button', { name: 'ภาพ + แผนที่' }).click();
    await page.getByRole('button', { name: 'เริ่มเรื่องใหม่' }).click();

    // 1. Verify StageHeader overhaul: Back on left, Map + Notes + single Audio popover on right, no legacy buttons
    const header = page.locator('main > header');
    await expect(header).toBeVisible();
    const headerButtons = header.locator('button');
    await expect(headerButtons).toHaveCount(4);

    const headerBackBox = await headerButtons.nth(0).boundingBox();
    const headerMapBox = await headerButtons.nth(1).boundingBox();
    const headerNotesBox = await headerButtons.nth(2).boundingBox();
    const headerAudioBox = await headerButtons.nth(3).boundingBox();
    expect(headerBackBox).not.toBeNull();
    expect(headerMapBox).not.toBeNull();
    expect(headerNotesBox).not.toBeNull();
    expect(headerAudioBox).not.toBeNull();
    expect(headerBackBox!.x).toBeLessThan(headerMapBox!.x);
    expect(headerMapBox!.x).toBeLessThan(headerNotesBox!.x);
    expect(headerNotesBox!.x).toBeLessThan(headerAudioBox!.x);

    await expect(header.getByText(/ภาพ\+แมพ/)).toHaveCount(0);
    await expect(header.getByText(/โหมดขับรถ/)).toHaveCount(0);

    // Open Audio popover and verify slider + Mute button
    await page.getByRole('button', { name: 'ปรับระดับเสียง' }).click();
    const audioPopover = page.getByRole('dialog', { name: 'ปรับระดับเสียงหลัก' });
    await expect(audioPopover).toBeVisible();
    await expect(
      audioPopover.getByRole('slider', { name: 'ระดับเสียงหลัก' })
    ).toBeVisible();
    await expect(
      audioPopover.getByRole('button', { name: 'ปิดเสียง' })
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(audioPopover).toBeHidden();

    // 2. Verify full-bleed Cinema backdrop visible while minimap & inventory stay tucked inside Diegetic Pause Overlay
    await expect(page.getByTestId('stage-scene-bg')).toBeVisible();
    await expect(page.getByRole('region', { name: 'แผนที่ย่อ' })).toHaveCount(0);

    // 3. Verify StageActionBar is hidden during Beat 1 audio playback, and appears after clicking Skip
    const actionInput = page.getByLabel('พิมพ์สิ่งที่คุณจะพูดหรือทำ');
    await expect(actionInput).toHaveCount(0);
    await expect(page.getByText('กำลังเล่าเรื่อง')).toBeVisible();

    const skipBtn = page.getByRole('button', { name: 'ข้ามเสียงพากย์ปัจจุบัน' });
    await expect(skipBtn).toBeVisible();
    await skipBtn.click();

    await expect(actionInput).toBeVisible();

    // 4. Open Diegetic Pause Overlay via header Map button, verify Bag tab + Map tab + Legend, click item/node to prefill & close
    const mapHeaderBtn = page.getByRole('button', { name: 'เปิดหรือปิดแผนที่' });
    await mapHeaderBtn.click();

    const pauseOverlay = page.getByRole('dialog', {
      name: 'บันทึก เบาะแส และสถานการณ์',
    });
    await expect(pauseOverlay).toBeVisible();
    await expect(
      pauseOverlay.getByRole('region', { name: 'แผนที่ย่อ' })
    ).toBeVisible();

    const legend = pauseOverlay.getByLabel('คำอธิบายสัญลักษณ์แผนที่');
    await expect(legend).toBeVisible();
    await expect(legend.getByText('ตำแหน่งคุณ')).toBeVisible();
    await expect(legend.getByText('ไพม่อน')).toBeVisible();
    await expect(legend.getByText('อันตราย')).toBeVisible();
    await expect(legend.getByText('ของที่พบ')).toBeVisible();

    // Switch to Bag & Objective tab to verify Inventory region, then back to Map tab
    await pauseOverlay.getByRole('tab', { name: 'กระเป๋าและเป้าหมาย' }).click();
    await expect(
      pauseOverlay.getByRole('region', { name: 'ของติดตัว' })
    ).toBeVisible();
    await pauseOverlay.getByRole('tab', { name: 'แผนที่พื้นที่' }).click();
    await expect(
      pauseOverlay.getByRole('region', { name: 'แผนที่ย่อ' })
    ).toBeVisible();

    await pauseOverlay.getByTestId('minimap-item-item_flashlight').click();
    await expect(pauseOverlay).toBeHidden();
    await expect(actionInput).toHaveValue('เก็บไฟฉายกันน้ำ');
    await expect(actionInput).toBeFocused();

    await actionInput.blur();
    await mapHeaderBtn.click();
    await expect(pauseOverlay).toBeVisible();
    await pauseOverlay.getByTestId('minimap-move-riverbank').click();
    await expect(pauseOverlay).toBeHidden();
    await expect(actionInput).toHaveValue('เดินไปที่ริมตลิ่งป่ายาง');
    await expect(actionInput).toBeFocused();

    expect(errors).toEqual([]);
  });

  test('Desktop 1280x800 Co-op: SecretRoleReveal modal opens & dismisses cleanly, and POST /action survives stale GET poll', async ({
    page,
  }) => {
    const errors = attachErrorCollector(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await stubAudioAndTts(page, 40);

    const ROOM_CODE = 'P1QA';
    const HOST_ID = 'player-host-qa-0001';
    const baseState = createGameState(RUBBER_PLANTATION_BLUEPRINT);
    let hasSubmitted = false;
    let submittedText: string | null = null;
    let getPollCount = 0;

    const buildRoom = (overrideSubmitted?: boolean): RoomPublicView => {
      const sub = overrideSubmitted ?? hasSubmitted;
      return {
        code: ROOM_CODE,
        storyId: RUBBER_PLANTATION_BLUEPRINT.id,
        storyTitle: RUBBER_PLANTATION_BLUEPRINT.title,
        storySubtitle: RUBBER_PLANTATION_BLUEPRINT.subtitle,
        blueprint: RUBBER_PLANTATION_BLUEPRINT,
        status: 'playing',
        turnVersion: 1,
        maxPlayers: 4,
        players: [
          {
            publicId: HOST_ID,
            name: 'นัท',
            isHost: true,
            isSelf: true,
            hasSubmitted: sub,
          },
          {
            publicId: 'pub-guest',
            name: 'พิม',
            isHost: false,
            isSelf: false,
            hasSubmitted: false,
          },
        ],
        isHost: true,
        selfPublicId: HOST_ID,
        selfHasSubmitted: sub,
        selfSubmittedText: sub ? submittedText : null,
        selfSecretRole: {
          id: 'saboteur',
          title: 'ผู้สมรู้ร่วมคิดกับผีแม่ม่าย',
          objective: 'ล่อเพื่อนเข้าบ้านร้างโดยไม่ให้จับได้',
          intel: 'แผ่นยันต์ซ่อนอยู่หลังรูปบนหิ้งพระ',
        },
        selfSecretWhisper: null,
        readyCount: sub ? 1 : 0,
        totalPlayers: 2,
        pendingActionSummaries: [],
        gameState: baseState,
        currentTurn: {
          ...RUBBER_PLANTATION_BLUEPRINT.openingTurn,
          segments: [
            {
              speaker: 'narrator',
              mood: 'calm',
              text: 'เรือคว่ำกลางคลองมืดในป่ายาง',
              deliveryNote: '',
              sfx: 'none',
              pauseMs: 0,
            },
          ],
        } as DirectorTurnResponse,
        transcript: [],
        lastTurnActions: [],
        peakTension: 25,
        updatedAt: Date.now(),
      };
    };

    const delayedPollControl: { release: (() => void) | null } = {
      release: null,
    };

    await page.route('**/api/rooms**', async (route: Route) => {
      const req = route.request();
      const url = new URL(req.url());
      const method = req.method();

      if (url.pathname === '/api/rooms' && method === 'POST') {
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({
            playerId: HOST_ID,
            room: { ...buildRoom(false), status: 'lobby' },
          }),
        });
        return;
      }

      if (url.pathname === `/api/rooms/${ROOM_CODE}` && method === 'POST') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ room: buildRoom(false) }),
        });
        return;
      }

      if (url.pathname === `/api/rooms/${ROOM_CODE}/action` && method === 'POST') {
        const body = req.postDataJSON() as { text: string };
        hasSubmitted = true;
        submittedText = body.text;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ room: buildRoom(true) }),
        });
        return;
      }

      if (url.pathname === `/api/rooms/${ROOM_CODE}` && method === 'GET') {
        getPollCount += 1;
        // On poll #1 in stage (after lobby), hold an in-flight stale response until POST /action finishes
        if (getPollCount === 1) {
          await new Promise<void>((resolve) => {
            delayedPollControl.release = resolve;
            setTimeout(resolve, 4000);
          });
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ room: buildRoom(false) }),
          });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ room: buildRoom() }),
        });
        return;
      }

      await route.continue();
    });

    await page.goto('/');
    await page.getByRole('button', { name: /Co-op/i }).click();
    await page.locator('#mp-host-name').fill('นัท');
    await page.getByRole('button', { name: 'สร้างห้อง' }).click();

    await expect(page.getByTestId('room-code')).toHaveText(ROOM_CODE);
    await page.getByRole('button', { name: 'เริ่มฟังเทปพร้อมกัน' }).click();

    // SecretRoleReveal modal appears immediately on entry
    const roleDialog = page.getByRole('dialog');
    await expect(roleDialog).toBeVisible();
    await expect(roleDialog.getByText('ผู้บ่อนทำลาย')).toBeVisible();
    await expect(roleDialog.getByText('ผู้สมรู้ร่วมคิดกับผีแม่ม่าย')).toBeVisible();

    await page.getByRole('button', { name: 'รับทราบและซ่อนบทบาท' }).click();
    await expect(roleDialog).toBeHidden();

    // Wait for poll #1 to be in-flight (~2s), then submit action
    await page.waitForTimeout(2200);
    const input = page.getByLabel('พิมพ์การกระทำของคุณในเทิร์นนี้');
    await expect(input).toBeVisible();
    await input.fill('หยิบไฟฉายส่องไปที่ริมตลิ่ง');
    await page.getByRole('button', { name: 'ส่งการกระทำ' }).click();

    await expect(page.getByText('ส่งการกระทำของคุณแล้ว')).toBeVisible();

    // Release delayed stale GET poll (selfHasSubmitted: false) and confirm UI stays submitted
    delayedPollControl.release?.();
    await page.waitForTimeout(500);
    await expect(page.getByText('ส่งการกระทำของคุณแล้ว')).toBeVisible();
    await expect(roleDialog).toBeHidden();

    expect(errors).toEqual([]);
  });

  for (const viewport of [
    { width: 375, height: 667 },
    { width: 390, height: 844 },
  ]) {
    test(`Mobile ${viewport.width}x${viewport.height}: minimap auto-collapsed, expands on tap, visualMode reload persistence, zero overflow, >=44px tap targets`, async ({
      page,
    }) => {
      const errors = attachErrorCollector(page);
      await page.setViewportSize(viewport);
      await stubAudioAndTts(page, 40);

      await page.goto('/');

      // Check StartScreen visualMode toggle persistence across reload
      const audioOnlyBtn = page.getByRole('button', { name: 'เสียงล้วน' });
      const visualBtn = page.getByRole('button', { name: 'ภาพ + แผนที่' });
      await audioOnlyBtn.click();
      await expect(audioOnlyBtn).toHaveAttribute('aria-pressed', 'true');

      await page.reload();
      await expect(
        page.getByRole('button', { name: 'เสียงล้วน' })
      ).toHaveAttribute('aria-pressed', 'true');

      // Switch back to visual-minimap and reload again to confirm persistence
      await page.getByRole('button', { name: 'ภาพ + แผนที่' }).click();
      await page.reload();
      await expect(visualBtn).toHaveAttribute('aria-pressed', 'true');

      // Start game
      await page.getByRole('button', { name: 'เริ่มฟังเทป' }).click();

      // Wait briefly for opening audio to settle
      await page.waitForTimeout(450);

      // Cinema HUD keeps minimap off the main stage and reveals it immediately inside Pause Overlay
      await expect(page.getByTestId('minimap-svg')).toHaveCount(0);
      const mapHeaderBtn = page.getByRole('button', { name: 'เปิดหรือปิดแผนที่' });
      await expect(mapHeaderBtn).toBeVisible();

      // Zero horizontal overflow on Cinema Stage
      const scrollWidth = await page.evaluate(
        () => document.documentElement.scrollWidth
      );
      expect(scrollWidth).toBeLessThanOrEqual(viewport.width);

      // Primary interactive buttons height >= 44px
      const buttonsToCheck = [
        page.getByRole('button', { name: 'กลับไปหน้าเมนู' }),
        mapHeaderBtn,
        page.getByRole('button', { name: 'เปิดหรือปิดบันทึกและเบาะแส' }),
        page.getByRole('button', { name: 'ปรับระดับเสียง' }),
        page.getByRole('button', {
          name: RUBBER_PLANTATION_BLUEPRINT.openingTurn.choices[0].label,
        }),
        page.getByRole('button', { name: 'ส่งคำสั่ง' }),
      ];

      for (const btn of buttonsToCheck) {
        await expect(btn).toBeVisible();
        const box = await btn.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.height).toBeGreaterThanOrEqual(44);
      }

      // Open Pause Overlay via Map button -> minimap SVG + mobile tabs are visible and expanded immediately
      await mapHeaderBtn.click();
      const pauseOverlay = page.getByRole('dialog', {
        name: 'บันทึก เบาะแส และสถานการณ์',
      });
      await expect(pauseOverlay).toBeVisible();
      await expect(pauseOverlay.getByTestId('minimap-svg')).toBeVisible();

      const overlayScrollWidth = await page.evaluate(
        () => document.documentElement.scrollWidth
      );
      expect(overlayScrollWidth).toBeLessThanOrEqual(viewport.width);

      await pauseOverlay.getByRole('button', { name: 'ปิดหน้าต่างบันทึก' }).click();
      await expect(pauseOverlay).toBeHidden();

      expect(errors).toEqual([]);
    });
  }
});
