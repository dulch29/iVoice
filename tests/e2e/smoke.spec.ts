import path from 'node:path';
import { expect, test, type Page, type Route } from '@playwright/test';
import { CLUBROOM_404_BLUEPRINT, createInitialGameState } from '../../src/stories/clubroom-404';
import { RUBBER_PLANTATION_BLUEPRINT } from '../../src/stories/rubber-plantation';
import { createGameState } from '../../src/stories/state';
import type { RoomPublicView } from '../../src/lib/multiplayer/types';
import type { DirectorTurnResponse } from '../../src/stories/types';

const SCREENSHOT_DIR = process.env.IVOICE_E2E_SCREENSHOT_DIR || '';

/** Generates a tiny ~40ms silent 8kHz 16-bit mono PCM WAV encoded as base64. */
function buildSilentWavBase64(durationMs = 40): string {
  const sampleRate = 8000;
  const numSamples = Math.max(80, Math.floor((sampleRate * durationMs) / 1000));
  const dataSize = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20); // PCM format
  buffer.writeUInt16LE(1, 22); // mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28); // byte rate
  buffer.writeUInt16LE(2, 32); // block align
  buffer.writeUInt16LE(16, 34); // bits per sample
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);
  return buffer.toString('base64');
}

const SILENT_WAV_BUFFER = Buffer.from(buildSilentWavBase64(40), 'base64');
const SILENT_WAV_BASE64 = SILENT_WAV_BUFFER.toString('base64');

async function stubVoiceTts(page: Page): Promise<void> {
  await page.route('**/api/voice/tts', async (route: Route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        audioBase64: SILENT_WAV_BASE64,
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

async function maybeScreenshot(page: Page, filename: string): Promise<void> {
  if (!SCREENSHOT_DIR) return;
  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, filename),
    fullPage: false,
  });
}

test.describe('iVoice E2E Smoke Suite (Zero Paid API Spend)', () => {
  test('1. Desktop 1280x800 StartScreen: Tab focus-visible, Mode active episode, Options open/close, zero console errors', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      consoleErrors.push(err.message);
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await stubVoiceTts(page);
    await page.goto('/');

    await expect(page.getByRole('heading', { name: 'iVoice' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'เริ่มเล่น' })).toBeVisible();

    await maybeScreenshot(page, 'desktop-start.png');

    // Press Tab until an interactive element receives keyboard focus-visible
    await page.keyboard.press('Tab');
    const focusInfo = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el) return null;
      const style = window.getComputedStyle(el);
      return {
        tag: el.tagName,
        matchesFocusVisible: el.matches(':focus-visible'),
        boxShadow: style.boxShadow,
        outlineStyle: style.outlineStyle,
      };
    });
    expect(focusInfo).not.toBeNull();
    expect(focusInfo?.matchesFocusVisible).toBe(true);
    expect(
      focusInfo?.boxShadow !== 'none' || focusInfo?.outlineStyle !== 'none'
    ).toBe(true);

    // Direct Co-op and Driving Mode controls on Title Screen + Episodes overlay open/close
    await expect(
      page.getByRole('button', { name: /Co-op/i })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: /Driving Mode/i })
    ).toBeVisible();

    await page.getByRole('button', { name: /Episodes/i }).click();
    const episodesRegion = page.getByRole('region', { name: /Episodes/i });
    await expect(episodesRegion).toBeVisible();
    await episodesRegion.getByRole('button', { name: 'กลับ' }).click();
    await expect(episodesRegion).toBeHidden();

    // Open Options panel and close cleanly via Escape
    await page.getByRole('button', { name: /Options/i }).click();
    const optionsRegion = page.getByRole('region', { name: /Options/i });
    await expect(optionsRegion).toBeVisible();
    await expect(optionsRegion.locator('#opt-volume')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(optionsRegion).toBeHidden();
    await expect(page.getByRole('button', { name: 'เริ่มเล่น' })).toBeVisible();

    expect(consoleErrors).toEqual([]);
  });

  test('2. Mobile 390x844 StartScreen & Gameplay: zero horizontal overflow, choice buttons >= 44px, primary CTA reachable', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await stubVoiceTts(page);
    await page.goto('/');

    const startOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth
    );
    expect(startOverflow).toBeLessThanOrEqual(390);

    const startBtn = page.getByRole('button', { name: 'เริ่มเล่น' });
    await expect(startBtn).toBeVisible();
    const startBox = await startBtn.boundingBox();
    expect(startBox).not.toBeNull();
    expect(startBox!.height).toBeGreaterThanOrEqual(44);
    expect(startBox!.y + startBox!.height).toBeLessThanOrEqual(844);

    await maybeScreenshot(page, 'mobile-start.png');

    // Enter gameplay
    await startBtn.click();

    // Wait for opening turn choice buttons to appear
    const firstChoiceLabel = RUBBER_PLANTATION_BLUEPRINT.openingTurn.choices[0].label;
    await expect(
      page.getByRole('button', { name: firstChoiceLabel })
    ).toBeVisible();

    // Wait briefly for silent audio playback to settle
    await page.waitForTimeout(450);

    const stageOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth
    );
    expect(stageOverflow).toBeLessThanOrEqual(390);

    // Measure every rendered choice button height >= 44px
    for (const choice of RUBBER_PLANTATION_BLUEPRINT.openingTurn.choices) {
      const btn = page.getByRole('button', { name: choice.label });
      await expect(btn).toBeVisible();
      const box = await btn.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }

    await maybeScreenshot(page, 'mobile-gameplay.png');
  });

  test('3. Solo gameplay flow: start -> submit action -> turn progression -> reload resume -> ending CaseTapeSummary', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await stubVoiceTts(page);

    let turnCallCount = 0;
    await page.route('**/api/story/turn', async (route: Route) => {
      turnCallCount += 1;

      if (turnCallCount === 1) {
        const turn1: DirectorTurnResponse = {
          mode: 'demo',
          clockTime: '23:50',
          currentBeat: 2,
          tensionDelta: 15,
          trustDelta: { mint: 10, knight: 0 },
          newClues: ['ชื่อที่ถูกขูดบนตลับเทปคือ "นลิน"'],
          worldState: {
            ...createGameState(RUBBER_PLANTATION_BLUEPRINT).worldState,
            locationLabel: 'โต๊ะเครื่องเล่นเทป 404',
            tapeState: 'playing',
            lightsOn: true,
          },
          segments: [
            {
              speaker: 'mint',
              mood: 'revelation',
              text: 'ฉันเห็นรอยขูดชื่อบนตลับเทปแล้ว — มันเขียนว่า "นลิน"',
              deliveryNote: '',
              sfx: 'none',
              pauseMs: 0,
            },
          ],
          choices: [
            { id: 'final_truth', label: 'เปิดเผยความจริงของเทปม้วนนี้' },
          ],
          ended: false,
        };
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(turn1),
        });
        return;
      }

      const endingTurn: DirectorTurnResponse = {
        mode: 'demo',
        clockTime: '00:00',
        currentBeat: 5,
        tensionDelta: -10,
        trustDelta: { mint: 20, knight: 15 },
        newClues: [],
        worldState: {
          ...createGameState(RUBBER_PLANTATION_BLUEPRINT).worldState,
          locationLabel: 'ห้องชมรมวิทยุ 404',
          tapeState: 'stopped',
          lightsOn: true,
        },
        segments: [
          {
            speaker: 'narrator',
            mood: 'calm',
            text: 'เครื่องเล่นเทปหยุดหมุนลงพร้อมเสียงคลิกสุดท้าย ความเงียบที่อบอุ่นกลับคืนสู่ห้อง 404',
            deliveryNote: '',
            sfx: 'none',
            pauseMs: 0,
          },
        ],
        choices: [],
        ended: true,
        endingId: 'ending_release',
        endingTitle: 'แสงแรกในห้องชมรม',
        endingSummary: 'เสียงเทปหยุดลงพร้อมความจริงที่ถูกเปิดเผย',
      };

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(endingTurn),
      });
    });

    await page.goto('/');
    await page.getByRole('button', { name: 'เริ่มเล่น' }).click();

    const firstChoiceLabel = RUBBER_PLANTATION_BLUEPRINT.openingTurn.choices[0].label;
    await expect(
      page.getByRole('button', { name: firstChoiceLabel })
    ).toBeVisible();

    // Let opening audio queue finish (or skip if still playing) before screenshot
    const skipBtn = page.getByRole('button', { name: 'ข้ามเสียงพากย์ปัจจุบัน' });
    if (await skipBtn.isVisible().catch(() => false)) {
      await skipBtn.click();
    }
    await expect(
      page.getByRole('button', { name: 'ฟังเสียงเทิร์นนี้ซ้ำทั้งหมด' })
    ).toBeVisible();
    await maybeScreenshot(page, 'desktop-gameplay.png');

    // Submit Turn 1 choice
    await page.getByRole('button', { name: firstChoiceLabel }).click();
    await expect(
      page
        .locator('p[aria-live="polite"]')
        .filter({ hasText: 'ฉันเห็นรอยขูดชื่อบนตลับเทปแล้ว — มันเขียนว่า "นลิน"' })
    ).toBeVisible();
    await expect(page.getByText('23:50')).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'เปิดเผยความจริงของเทปม้วนนี้' })
    ).toBeVisible();

    // Wait for auto-save to flush, then reload page and resume
    await page.waitForTimeout(200);
    await page.reload();

    const resumeBtn = page.getByRole('button', {
      name: 'เล่นต่อ',
      exact: true,
    });
    await expect(resumeBtn).toBeVisible();
    await resumeBtn.click();

    await expect(page.getByText('23:50')).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'เปิดเผยความจริงของเทปม้วนนี้' })
    ).toBeVisible();

    // Submit Turn 2 -> ending CaseTapeSummary
    await page
      .getByRole('button', { name: 'เปิดเผยความจริงของเทปม้วนนี้' })
      .click();

    const summary = page.getByRole('region', { name: 'สรุปเหตุการณ์' });
    await expect(summary).toBeVisible();
    await expect(
      summary.getByRole('heading', { name: 'แสงแรกในห้องชมรม' })
    ).toBeVisible();
    await expect(
      summary.getByRole('button', { name: 'แชร์ผลลัพธ์' })
    ).toBeVisible();
  });

  test('4. Co-op 2-player flow: create & join -> both submit -> TurnProcessingBeat -> Crisis timer survives 2s polls -> private secretWhisper only for target player', async ({
    browser,
  }) => {
    const hostContext = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    const guestContext = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    const hostPage = await hostContext.newPage();
    const guestPage = await guestContext.newPage();

    try {
      await stubVoiceTts(hostPage);
      await stubVoiceTts(guestPage);

      // Shared deterministic in-memory Co-op room mock across both browser contexts (0 paid API spend)
      const ROOM_CODE = 'Q4Z9';
      const HOST_ID = 'player-host-0001';
      const GUEST_ID = 'player-guest-0002';
      const SECRET_WHISPER = 'เสียงในหูฟังกระซิบว่าอย่าเชื่อสิ่งที่เพื่อนกำลังจะเปิด';

      interface MockPlayer {
        id: string;
        publicId: string;
        name: string;
        isHost: boolean;
        action: string | null;
      }

      const state = {
        status: 'lobby' as 'lobby' | 'playing' | 'resolving' | 'ended',
        turnVersion: 1,
        players: [] as MockPlayer[],
        gameState: createInitialGameState(),
        currentTurn: {
          ...CLUBROOM_404_BLUEPRINT.openingTurn,
          segments: [
            {
              speaker: 'narrator' as const,
              mood: 'calm' as const,
              text: 'เทปในห้องชมรม 404 เริ่มหมุนช้าๆ ท่ามกลางความเงียบ',
              deliveryNote: '',
              sfx: 'none' as const,
              pauseMs: 0,
            },
          ],
        } as DirectorTurnResponse,
        lastTurnActions: [] as { playerName: string; text: string }[],
        whisperTargetId: null as string | null,
        readyIds: new Set<string>(),
      };

      const buildView = (viewerId: string): RoomPublicView => {
        const viewer = state.players.find((p) => p.id === viewerId);
        const readyCount = state.players.filter((p) => p.action !== null).length;
        return {
          code: ROOM_CODE,
          storyId: CLUBROOM_404_BLUEPRINT.id,
          storyTitle: CLUBROOM_404_BLUEPRINT.title,
          storySubtitle: CLUBROOM_404_BLUEPRINT.subtitle,
          blueprint: CLUBROOM_404_BLUEPRINT,
          status: state.status,
          turnVersion: state.turnVersion,
          maxPlayers: 12,
          players: state.players.map((p) => ({
            publicId: p.publicId,
            name: p.name,
            isHost: p.isHost,
            isSelf: p.id === viewerId,
            hasSubmitted: p.action !== null,
            isLobbyReady: state.readyIds.has(p.id),
          })),
          isHost: Boolean(viewer?.isHost),
          selfPublicId: viewer?.publicId ?? null,
          selfHasSubmitted: Boolean(viewer?.action),
          selfSubmittedText: viewer?.action ?? null,
          selfSecretWhisper:
            state.whisperTargetId && state.whisperTargetId === viewerId
              ? SECRET_WHISPER
              : null,
          readyCount,
          lobbyReadyCount: state.readyIds.size,
          selfLobbyReady: state.readyIds.has(viewerId),
          totalPlayers: state.players.length,
          pendingActionSummaries:
            state.status === 'resolving'
              ? state.players
                  .filter((p) => p.action !== null)
                  .map((p) => ({ playerName: p.name, text: p.action! }))
              : [],
          gameState: state.gameState,
          currentTurn: state.currentTurn,
          transcript: [],
          lastTurnActions: state.lastTurnActions,
          peakTension: state.gameState.tension,
          updatedAt: Date.now(),
        };
      };

      const attachRoomRoutes = async (page: Page) => {
        await page.route('**/api/rooms**', async (route: Route) => {
          const req = route.request();
          const url = new URL(req.url());
          const method = req.method();
          const playerId = req.headers()['x-ivoice-player'] || '';

          // POST /api/rooms -> create room
          if (url.pathname === '/api/rooms' && method === 'POST') {
            const body = req.postDataJSON() as { hostName: string };
            state.players = [
              {
                id: HOST_ID,
                publicId: 'pub-host',
                name: body.hostName || 'นัท',
                isHost: true,
                action: null,
              },
            ];
            await route.fulfill({
              status: 201,
              contentType: 'application/json',
              body: JSON.stringify({
                playerId: HOST_ID,
                room: buildView(HOST_ID),
              }),
            });
            return;
          }

          // POST /api/rooms/:code/join -> guest joins
          if (url.pathname === `/api/rooms/${ROOM_CODE}/join` && method === 'POST') {
            const body = req.postDataJSON() as { playerName: string };
            if (!state.players.some((p) => p.id === GUEST_ID)) {
              state.players.push({
                id: GUEST_ID,
                publicId: 'pub-guest',
                name: body.playerName || 'พิม',
                isHost: false,
                action: null,
              });
            }
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({
                playerId: GUEST_ID,
                room: buildView(GUEST_ID),
              }),
            });
            return;
          }

          // POST /api/rooms/:code/action -> submit action
          if (url.pathname === `/api/rooms/${ROOM_CODE}/action` && method === 'POST') {
            const body = req.postDataJSON() as { text: string };
            const actor = state.players.find((p) => p.id === playerId);
            if (actor) {
              actor.action = body.text;
            }
            const allSubmitted =
              state.players.length >= 2 &&
              state.players.every((p) => p.action !== null);
            if (allSubmitted && state.status === 'playing') {
              state.status = 'resolving';
              // Stay in resolving state long enough for both clients to show TurnProcessingBeat
              setTimeout(() => {
                state.lastTurnActions = state.players.map((p) => ({
                  playerName: p.name,
                  text: p.action ?? '',
                }));
                state.players.forEach((p) => {
                  p.action = null;
                });
                state.turnVersion = 2;
                state.status = 'playing';
                state.whisperTargetId = HOST_ID;
                state.gameState = {
                  ...state.gameState,
                  turnCount: 2,
                  clockTime: '23:51',
                  tension: 78,
                };
                state.currentTurn = {
                  mode: 'demo',
                  clockTime: '23:51',
                  currentBeat: 2,
                  tensionDelta: 25,
                  trustDelta: { mint: 5, knight: 0 },
                  newClues: [],
                  worldState: state.gameState.worldState,
                  segments: [
                    {
                      speaker: 'tape',
                      mood: 'panic',
                      text: 'เสียงเคาะประตูดังถี่ขึ้นทุกวินาที!',
                      deliveryNote: '',
                      sfx: 'none',
                      pauseMs: 0,
                    },
                  ],
                  choices: [
                    { id: 'hold_door', label: 'ช่วยกันดันประตูไว้' },
                  ],
                  crisis: {
                    prompt: 'บางอย่างกำลังบิดลูกบิดประตู — รีบตัดสินใจ!',
                    seconds: 15,
                    timeoutAction: 'ยืนนิ่งไม่ทันทำอะไร',
                  },
                  ended: false,
                };
              }, 1600);
            }
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({ room: buildView(playerId) }),
            });
            return;
          }

          // POST /api/rooms/:code -> start / ready / leave
          if (url.pathname === `/api/rooms/${ROOM_CODE}` && method === 'POST') {
            const body = req.postDataJSON() as { action: string };
            if (body.action === 'start') {
              state.status = 'playing';
              state.readyIds.clear();
            } else if (body.action === 'ready' && state.status === 'lobby') {
              if (state.readyIds.has(playerId)) {
                state.readyIds.delete(playerId);
              } else {
                state.readyIds.add(playerId);
              }
              if (
                state.players.length >= 2 &&
                state.players.every((p) => state.readyIds.has(p.id))
              ) {
                state.status = 'playing';
                state.readyIds.clear();
              }
            }
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({ room: buildView(playerId) }),
            });
            return;
          }

          // GET /api/rooms/:code -> poll
          if (url.pathname === `/api/rooms/${ROOM_CODE}` && method === 'GET') {
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({ room: buildView(playerId) }),
            });
            return;
          }

          await route.continue();
        });
      };

      await attachRoomRoutes(hostPage);
      await attachRoomRoutes(guestPage);

      // Host opens Co-op -> creates room
      await hostPage.goto('/');
      await hostPage.getByRole('button', { name: /Co-op/i }).click();
      await hostPage.locator('#mp-host-name').fill('นัท');
      await hostPage.getByRole('button', { name: 'สร้างห้อง' }).click();

      await expect(hostPage.getByTestId('room-code')).toHaveText(ROOM_CODE);

      // Guest joins directly via invite URL (?room=Q4Z9)
      await guestPage.goto(`/?room=${ROOM_CODE}`);
      await guestPage.locator('#mp-join-name').fill('พิม');
      await guestPage.getByRole('button', { name: 'เข้าร่วมห้อง' }).click();

      // Both see 2/6 players in waiting room
      await expect(hostPage.getByText('พิม')).toBeVisible();
      await expect(guestPage.getByText('นัท')).toBeVisible();

      // Both players press Ready; room auto-starts and transitions to MultiplayerStage
      await hostPage.getByRole('button', { name: /พร้อมแล้ว/ }).click();
      await guestPage.getByRole('button', { name: /พร้อมแล้ว/ }).click();
      await expect(
        hostPage.getByLabel('พิมพ์การกระทำของคุณในเทิร์นนี้')
      ).toBeVisible();
      await expect(
        guestPage.getByLabel('พิมพ์การกระทำของคุณในเทิร์นนี้')
      ).toBeVisible();

      // Host submits action first
      await hostPage
        .getByLabel('พิมพ์การกระทำของคุณในเทิร์นนี้')
        .fill('เปิดไฟฉายส่องไปที่ประตู');
      await hostPage.getByRole('button', { name: 'ส่งการกระทำ' }).click();
      await expect(hostPage.getByText('ส่งการกระทำของคุณแล้ว')).toBeVisible();

      // Guest submits action second -> triggers resolving state (TurnProcessingBeat)
      await guestPage
        .getByLabel('พิมพ์การกระทำของคุณในเทิร์นนี้')
        .fill('ลองกดหยุดเครื่องเล่นเทป');
      await guestPage.getByRole('button', { name: 'ส่งการกระทำ' }).click();

      // Verify TurnProcessingBeat renders during resolution
      await expect(
        guestPage.getByRole('status').filter({ hasText: 'รับคำสั่งแล้ว' })
      ).toBeVisible();

      // Verify turn resolves to turnVersion 2 on both players
      await expect(
        hostPage
          .locator('p[aria-live="polite"]')
          .filter({ hasText: 'เสียงเคาะประตูดังถี่ขึ้นทุกวินาที!' })
      ).toBeVisible();
      await expect(
        guestPage
          .locator('p[aria-live="polite"]')
          .filter({ hasText: 'เสียงเคาะประตูดังถี่ขึ้นทุกวินาที!' })
      ).toBeVisible();

      // Verify Crisis timer appears and counts down cleanly across >= 2s polling without resetting
      const hostCrisisAlert = hostPage.getByRole('alert').filter({
        hasText: 'บางอย่างกำลังบิดลูกบิดประตู',
      });
      await expect(hostCrisisAlert).toBeVisible();
      const readSeconds = async () => {
        const text = (await hostCrisisAlert.textContent()) ?? '';
        const match = /(\d+)s/.exec(text);
        return match ? Number(match[1]) : null;
      };

      const initialSec = await readSeconds();
      expect(initialSec).not.toBeNull();
      expect(initialSec!).toBeGreaterThanOrEqual(12);

      // Wait 3.2 seconds (spans at least one 2000ms room poll!)
      await hostPage.waitForTimeout(3200);
      const laterSec = await readSeconds();
      expect(laterSec).not.toBeNull();
      expect(laterSec!).toBeLessThan(initialSec! - 1);

      // Verify private secretWhisper is shown ONLY to Host (target player) and NEVER to Guest
      await expect(
        hostPage.getByText('เสียงกระซิบถึงคุณคนเดียว')
      ).toBeVisible();
      await expect(hostPage.getByText(SECRET_WHISPER)).toBeVisible();
      await expect(
        guestPage.getByText('เสียงกระซิบถึงคุณคนเดียว')
      ).toHaveCount(0);
      await expect(guestPage.getByText(SECRET_WHISPER)).toHaveCount(0);
    } finally {
      await hostContext.close();
      await guestContext.close();
    }
  });
});
