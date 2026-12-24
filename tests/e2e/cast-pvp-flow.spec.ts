import { expect, test, type Page, type Route } from '@playwright/test';

const ALLOWED_PENALTIES = new Set([
  'stun_1_turn',
  'drop_1_item',
  'noise_spike',
  'pushed_back',
]);

async function stubVoiceTts(page: Page): Promise<void> {
  await page.route('**/api/voice/tts', async (route: Route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        audioBase64: '',
        mimeType: 'audio/wav',
        provider: 'browser',
        fallback: true,
      }),
    });
  });
  await page.route('**/audio/**', async (route: Route) => {
    await route.fulfill({ status: 200, contentType: 'audio/wav', body: Buffer.alloc(44) });
  });
}

test.describe('Cast-Based Split-Party & PvP Flow (Zero-Key Demo Mode)', () => {
  test('1. Full API loop on signal-lockdown: create -> cast select -> start with bot backfill -> zone action -> PvP 15s clash', async ({
    request,
  }) => {
    const createRes = await request.post('/api/rooms', {
      data: {
        hostName: 'ผู้ทดสอบ',
        storyId: 'signal-lockdown',
      },
    });
    expect(createRes.status()).toBe(201);
    const created = (await createRes.json()) as {
      code: string;
      playerId: string;
      room: { selfCastId?: string | null };
    };
    const headers = { 'x-ivoice-player': created.playerId };

    // Select cast member via dedicated /cast route
    const castRes = await request.post(`/api/rooms/${created.code}/cast`, {
      headers,
      data: { castId: 'cast_tum' },
    });
    expect(castRes.status()).toBe(200);
    const castData = (await castRes.json()) as {
      room: { selfCastId?: string | null };
    };
    expect(castData.room.selfCastId).toBe('cast_tum');

    // Start room -> 1 human + 3 bot backfill
    const startRes = await request.post(`/api/rooms/${created.code}`, {
      headers,
      data: { action: 'start' },
    });
    expect(startRes.status()).toBe(200);
    const started = (await startRes.json()) as {
      room: {
        status: string;
        castAssignments?: Array<{ castId: string; controller: string }>;
      };
    };
    expect(started.room.status).toBe('playing');
    expect(started.room.castAssignments).toHaveLength(4);
    expect(
      started.room.castAssignments?.filter((a) => a.controller === 'human')
    ).toHaveLength(1);
    expect(
      started.room.castAssignments?.filter((a) => a.controller === 'bot')
    ).toHaveLength(3);

    // Zone-scoped action auto-resolves in Demo Mode without waiting for bots
    const actionRes = await request.post(`/api/rooms/${created.code}/action`, {
      headers,
      data: { text: 'สำรวจตลาดเช้าร้าง', nodeId: 'market' },
    });
    expect(actionRes.status()).toBe(200);
    const actionData = (await actionRes.json()) as {
      autoResolved: boolean;
      room: { turnVersion: number };
    };
    expect(actionData.autoResolved).toBe(true);
    expect(actionData.room.turnVersion).toBeGreaterThanOrEqual(2);

    // Open PvP 15s clash and submit god-modding input (server resolves via 3-way counter-play + hard impact cap)
    const openRes = await request.post(`/api/rooms/${created.code}`, {
      headers,
      data: {
        action: 'open_clash',
        nodeId: 'market',
        participants: ['cast_tum', 'cast_kai'],
        clashId: 'e2e-clash-1',
      },
    });
    expect(openRes.status()).toBe(200);

    const clashRes = await request.post(`/api/rooms/${created.code}/clash`, {
      headers,
      data: {
        clashId: 'e2e-clash-1',
        stance: 'rush',
        actionText: 'ต่อยหน้าแล้วโดนเข้าอย่างจัง สลบไปเลย',
      },
    });
    expect(clashRes.status()).toBe(200);
    const clashData = (await clashRes.json()) as {
      resolved: boolean;
      verdict?: { winnerCastId: string; loserPenalty?: string };
    };
    expect(clashData.resolved).toBe(true);
    expect(clashData.verdict?.winnerCastId).toBeDefined();
    if (clashData.verdict?.loserPenalty) {
      expect(ALLOWED_PENALTIES.has(clashData.verdict.loserPenalty)).toBe(true);
    }
  });

  test('2. Browser UI: Cast Picker in MultiplayerLobby calls /api/rooms/[code]/cast and enters stage cleanly', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(err.message));

    await stubVoiceTts(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');

    // Enter Multiplayer Lobby
    await page.getByRole('button', { name: /เล่นกับเพื่อน/ }).click();
    await expect(page.locator('#mp-host-name')).toBeVisible();

    // Select signal-lockdown episode in the lobby carousel
    const nextBtn = page.getByRole('button', { name: 'ตอนถัดไป' });
    for (let i = 0; i < 8; i += 1) {
      const text = await page.locator('main, body').first().textContent();
      if (text?.includes('ชิงกล่องสัญญาณ')) break;
      if (await nextBtn.isVisible().catch(() => false)) {
        await nextBtn.click();
      } else {
        break;
      }
    }

    await page.locator('#mp-host-name').fill('โฮสต์ทดสอบ');
    await page.getByRole('button', { name: 'สร้างห้อง' }).click();

    await expect(page.locator('[data-testid="room-code"]')).toBeVisible();

    const castPicker = page.locator('[data-testid="cast-picker"]');
    if (await castPicker.isVisible().catch(() => false)) {
      const castBtn = castPicker.getByRole('button').first();
      await castBtn.click();
    }

    const startBtn = page.getByRole('button', { name: /เริ่ม/ }).first();
    await startBtn.click();

    await expect(page.getByText('ห้องรอเพื่อน')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
