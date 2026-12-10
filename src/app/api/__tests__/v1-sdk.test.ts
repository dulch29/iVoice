import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/ai/director', () => ({
  generateNextTurn: vi.fn(),
}));

import { generateNextTurn } from '@/lib/ai/director';
import {
  GET as storiesGet,
  OPTIONS as storiesOptions,
} from '@/app/api/v1/stories/route';
import { POST as startPost } from '@/app/api/v1/sessions/start/route';
import { POST as turnPost } from '@/app/api/v1/sessions/turn/route';
import { resetRateLimitStoreForTests } from '@/lib/security/rate-limit';
import { VAULT_B2_BLUEPRINT } from '@/stories/vault-b2';

const mockedGenerateNextTurn = vi.mocked(generateNextTurn);

describe('Headless Plug-in Engine API (/api/v1/*)', () => {
  const origAccessCode = process.env.IVOICE_ACCESS_CODE;

  beforeEach(() => {
    resetRateLimitStoreForTests();
    mockedGenerateNextTurn.mockReset();
    delete process.env.IVOICE_ACCESS_CODE;
  });

  afterEach(() => {
    resetRateLimitStoreForTests();
    if (origAccessCode === undefined) {
      delete process.env.IVOICE_ACCESS_CODE;
    } else {
      process.env.IVOICE_ACCESS_CODE = origAccessCode;
    }
  });

  it('serves CORS preflight and public story catalog without leaking truthSheet', async () => {
    const preflight = await storiesOptions(
      new Request('http://localhost/api/v1/stories', { method: 'OPTIONS' })
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe('*');

    const res = await storiesGet(new Request('http://localhost/api/v1/stories'));
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    const data = (await res.json()) as {
      version: string;
      count: number;
      stories: Array<Record<string, unknown>>;
    };
    expect(data.version).toBe('1');
    expect(data.count).toBeGreaterThanOrEqual(4);
    expect(data.stories.some((s) => s.id === 'vault-b2')).toBe(true);
    expect(data.stories.every((s) => !('truthSheet' in s))).toBe(true);
  });

  it('starts a session with hostContext and resolves a turn returning structured events[]', async () => {
    const startRes = await startPost(
      new Request('http://localhost/api/v1/sessions/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storyId: 'vault-b2',
          hostContext: {
            playerName: 'Alex',
            items: ['คีย์การ์ดลับ'],
          },
        }),
      })
    );
    expect(startRes.status).toBe(200);
    expect(startRes.headers.get('access-control-allow-origin')).toBe('*');
    const started = (await startRes.json()) as {
      state: Record<string, unknown> & {
        worldState: { inventory: string[] };
      };
      events: Array<{ type: string }>;
    };
    expect(started.state.worldState.inventory).toContain('คีย์การ์ดลับ');
    expect(started.events[0].type).toBe('SESSION_STARTED');

    mockedGenerateNextTurn.mockResolvedValueOnce({
      clockTime: '01:49',
      currentBeat: 2,
      tensionDelta: 12,
      trustDelta: { mint: 10, knight: -10 },
      newClues: ['เสียงไฟเลี้ยวในคลิปแจ้งตำรวจตรงกับวิทยุพี่คิง'],
      segments: [
        {
          speaker: 'mint',
          mood: 'revelation',
          deliveryNote: 'ตื่นเต้น',
          text: 'ฟังเสียงไฟเลี้ยวข้างหลังคลิปนั่นสิ!',
          spokenText: 'ฟังเสียงไฟเลี้ยวข้างหลังคลิปนั่นสิ!',
          pauseMs: 400,
          sfx: 'radio_static',
        },
      ],
      choices: [{ id: 'c1', label: 'จี้ถามพี่คิง' }],
      ended: false,
      mode: 'demo',
    });

    const turnRes = await turnPost(
      new Request('http://localhost/api/v1/sessions/turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storyId: VAULT_B2_BLUEPRINT.id,
          state: started.state,
          playerInput: 'เปิดคลิปเสียงตำรวจซ้ำ',
        }),
      })
    );

    expect(turnRes.status).toBe(200);
    expect(turnRes.headers.get('access-control-allow-origin')).toBe('*');
    const turnData = (await turnRes.json()) as {
      events: Array<{ type: string }>;
    };
    expect(turnData.events.map((e) => e.type)).toContain('CLUE_FOUND');
    expect(turnData.events.map((e) => e.type)).toContain('TRUST_CHANGED');
  });

  it('enforces IVOICE_ACCESS_CODE with CORS headers on /api/v1/sessions/start', async () => {
    process.env.IVOICE_ACCESS_CODE = '404TEST';
    const res = await startPost(
      new Request('http://localhost/api/v1/sessions/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ storyId: 'vault-b2' }),
      })
    );
    expect(res.status).toBe(401);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
  });
});
