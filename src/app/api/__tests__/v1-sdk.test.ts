import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/ai/director', () => ({
  generateNextTurn: vi.fn(),
}));

vi.mock('@/lib/ai/recap-generator', async () => {
  const actual = await vi.importActual<typeof import('@/lib/ai/recap-generator')>(
    '@/lib/ai/recap-generator'
  );
  return {
    ...actual,
    generateStoryRecap: vi.fn(),
  };
});

vi.mock('@/lib/ai/episode-generator', () => ({
  generateCustomEpisode: vi.fn(),
}));

import { generateNextTurn } from '@/lib/ai/director';
import { generateCustomEpisode } from '@/lib/ai/episode-generator';
import { generateStoryRecap } from '@/lib/ai/recap-generator';
import {
  GET as storiesGet,
  OPTIONS as storiesOptions,
} from '@/app/api/v1/stories/route';
import {
  OPTIONS as generateOptions,
  POST as generatePost,
} from '@/app/api/v1/stories/generate/route';
import { POST as startPost } from '@/app/api/v1/sessions/start/route';
import { POST as turnPost } from '@/app/api/v1/sessions/turn/route';
import {
  OPTIONS as recapOptions,
  POST as recapPost,
} from '@/app/api/v1/sessions/recap/route';
import { resetRateLimitStoreForTests } from '@/lib/security/rate-limit';
import { VAULT_B2_BLUEPRINT } from '@/stories/vault-b2';

const mockedGenerateNextTurn = vi.mocked(generateNextTurn);
const mockedGenerateStoryRecap = vi.mocked(generateStoryRecap);
const mockedGenerateCustomEpisode = vi.mocked(generateCustomEpisode);

describe('Headless Plug-in Engine API (/api/v1/*)', () => {
  const origAccessCode = process.env.IVOICE_ACCESS_CODE;
  const origPluginApiKeys = process.env.IVOICE_PLUGIN_API_KEYS;

  beforeEach(() => {
    resetRateLimitStoreForTests();
    mockedGenerateNextTurn.mockReset();
    mockedGenerateStoryRecap.mockReset();
    mockedGenerateCustomEpisode.mockReset();
    delete process.env.IVOICE_ACCESS_CODE;
    delete process.env.IVOICE_PLUGIN_API_KEYS;
  });

  afterEach(() => {
    resetRateLimitStoreForTests();
    if (origAccessCode === undefined) {
      delete process.env.IVOICE_ACCESS_CODE;
    } else {
      process.env.IVOICE_ACCESS_CODE = origAccessCode;
    }
    if (origPluginApiKeys === undefined) {
      delete process.env.IVOICE_PLUGIN_API_KEYS;
    } else {
      process.env.IVOICE_PLUGIN_API_KEYS = origPluginApiKeys;
    }
  });

  it('serves CORS preflight and public story catalog without leaking truthSheet', async () => {
    const preflight = await storiesOptions(
      new Request('http://localhost/api/v1/stories', { method: 'OPTIONS' })
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe('*');
    expect(preflight.headers.get('access-control-allow-headers')).toContain(
      'x-ivoice-api-key'
    );
    expect(preflight.headers.get('access-control-allow-headers')).toContain(
      'Authorization'
    );
    expect(preflight.headers.get('access-control-expose-headers')).toContain(
      'X-iVoice-Tenant'
    );
    expect(preflight.headers.get('access-control-expose-headers')).toContain(
      'X-iVoice-Metered-Units'
    );

    const res = await storiesGet(new Request('http://localhost/api/v1/stories'));
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('x-ivoice-tenant')).toBe('dev-open');
    expect(res.headers.get('x-ivoice-metered-units')).toBe('0');
    const data = (await res.json()) as {
      version: string;
      count: number;
      stories: Array<Record<string, unknown>>;
    };
    expect(data.version).toBe('1');
    expect(data.count).toBeGreaterThanOrEqual(4);
    expect(data.stories.some((s) => s.id === 'vault-b2')).toBe(true);
    expect(data.stories.every((s) => !('truthSheet' in s))).toBe(true);
    expect(
      data.stories.every((s) => typeof s.hasRealtimeMap === 'boolean')
    ).toBe(true);
    expect(
      data.stories.some(
        (s) =>
          s.hasRealtimeMap === true &&
          typeof s.companionMode === 'object' &&
          s.companionMode !== null &&
          'enabled' in s.companionMode &&
          'name' in s.companionMode
      )
    ).toBe(true);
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
    expect(turnRes.headers.get('x-ivoice-tenant')).toBe('dev-open');
    expect(turnRes.headers.get('x-ivoice-metered-units')).toBe('1');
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

  it('enforces IVOICE_PLUGIN_API_KEYS on /api/v1/stories and attaches tenant metering headers', async () => {
    process.env.IVOICE_PLUGIN_API_KEYS = 'studio-x:sk_live_studio_x';

    const denied = await storiesGet(
      new Request('http://localhost/api/v1/stories')
    );
    expect(denied.status).toBe(401);
    expect(denied.headers.get('access-control-allow-origin')).toBe('*');
    const deniedBody = (await denied.json()) as { error: { code: string } };
    expect(deniedBody.error.code).toBe('PLUGIN_LICENSE_REQUIRED');

    const allowed = await storiesGet(
      new Request('http://localhost/api/v1/stories', {
        headers: { 'x-ivoice-api-key': 'sk_live_studio_x' },
      })
    );
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get('x-ivoice-tenant')).toBe('studio-x');
    expect(allowed.headers.get('x-ivoice-metered-units')).toBe('0');
  });

  it('serves /api/v1/sessions/recap with Zod validation, license gate, and metering headers', async () => {
    const preflight = await recapOptions(
      new Request('http://localhost/api/v1/sessions/recap', {
        method: 'OPTIONS',
      })
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe('*');

    process.env.IVOICE_PLUGIN_API_KEYS = 'partner-a:sk_partner_a';

    const unauth = await recapPost(
      new Request('http://localhost/api/v1/sessions/recap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ storyTitle: 'The Vault B2' }),
      })
    );
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get('access-control-allow-origin')).toBe('*');
    const unauthBody = (await unauth.json()) as { error: { code: string } };
    expect(unauthBody.error.code).toBe('PLUGIN_LICENSE_REQUIRED');

    const invalid = await recapPost(
      new Request('http://localhost/api/v1/sessions/recap', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          authorization: 'Bearer sk_partner_a',
        },
        body: JSON.stringify({ storyTitle: '' }),
      })
    );
    expect(invalid.status).toBe(400);
    const invalidBody = (await invalid.json()) as { error: { code: string } };
    expect(invalidBody.error.code).toBe('VALIDATION_ERROR');

    mockedGenerateStoryRecap.mockResolvedValueOnce({
      headline: 'รอดพ้นจากห้องนิรภัย B2',
      logline: 'ทีมไขปริศนาเสียงไฟเลี้ยวจนจับคนร้ายได้ทันเวลา',
      narrativeRecap: 'คืนนี้จบลงด้วยการเปิดโปงความจริงในห้องนิรภัยชั้น B2',
      highlights: [{ moment: 'จับพิรุธเสียงไฟเลี้ยวในคลิป', actor: 'Alex' }],
      mvpTag: 'Alex · นักสืบหูทอง',
      shareText: '🎬 รอดพ้นจากห้องนิรภัย B2',
      mode: 'demo',
    });

    const okRes = await recapPost(
      new Request('http://localhost/api/v1/sessions/recap', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          authorization: 'Bearer sk_partner_a',
        },
        body: JSON.stringify({
          storyId: 'vault-b2',
          storyTitle: 'The Vault B2',
          clockTime: '02:05',
          cluesCount: 3,
          peakTension: 82,
        }),
      })
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('access-control-allow-origin')).toBe('*');
    expect(okRes.headers.get('x-ivoice-tenant')).toBe('partner-a');
    expect(okRes.headers.get('x-ivoice-metered-units')).toBe('1');
    const okData = (await okRes.json()) as {
      version: string;
      recap: { headline: string; mode: string };
    };
    expect(okData.version).toBe('1');
    expect(okData.recap.headline).toBe('รอดพ้นจากห้องนิรภัย B2');
    expect(okData.recap.mode).toBe('demo');
  });

  it('defaults /api/v1/sessions/start to rubber-plantation with realtime map metadata', async () => {
    const startRes = await startPost(
      new Request('http://localhost/api/v1/sessions/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
    );
    expect(startRes.status).toBe(200);
    const data = (await startRes.json()) as {
      story: { id: string; hasRealtimeMap: boolean; companionName?: string };
      state: { storyId: string; worldState: { sceneMap?: { nodes: Array<{ id: string }> } } };
    };
    expect(data.story.id).toBe('rubber-plantation');
    expect(data.story.hasRealtimeMap).toBe(true);
    expect(data.story.companionName).toBeTruthy();
    expect(data.state.storyId).toBe('rubber-plantation');
    expect(data.state.worldState.sceneMap?.nodes.length).toBeGreaterThan(0);
  });

  it('emits LOCATION_CHANGED, MAP_NODE_DISCOVERED, FRAME_CHANGED, CRISIS_TRIGGERED and accepts up to 12 playerNames', async () => {
    const startRes = await startPost(
      new Request('http://localhost/api/v1/sessions/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ storyId: 'rubber-plantation' }),
      })
    );
    const started = (await startRes.json()) as {
      state: {
        storyId: string;
        worldState: {
          location: string;
          locationLabel: string;
          narrativeFrame?: string;
          sceneMap?: {
            currentNodeId: string;
            nodes: Array<Record<string, unknown>>;
            edges: Array<Record<string, unknown>>;
            items: Array<Record<string, unknown>>;
          };
        };
      };
    };

    const baseMap = started.state.worldState.sceneMap!;
    mockedGenerateNextTurn.mockResolvedValueOnce({
      clockTime: '00:15',
      currentBeat: 2,
      tensionDelta: 15,
      trustDelta: { mint: 5, knight: 0 },
      newClues: [],
      worldState: {
        ...started.state.worldState,
        location: 'secret_shed',
        locationLabel: 'เพิงเก็บยางหลังบ้าน',
        narrativeFrame: 'diverged',
        sceneMap: {
          ...baseMap,
          currentNodeId: 'secret_shed',
          nodes: [
            ...baseMap.nodes,
            {
              id: 'secret_shed',
              label: 'เพิงเก็บยางหลังบ้าน',
              kind: 'room',
              status: 'discovered',
              gridX: 4,
              gridY: 2,
            },
          ],
        },
      } as never,
      crisis: {
        seconds: 15,
        prompt: 'เสียงฝีเท้าวิ่งมาที่เพิงเก็บยาง!',
        timeoutAction: 'ยืนนิ่งจนโดนจับได้',
      },
      segments: [
        {
          speaker: 'mint',
          mood: 'panic',
          deliveryNote: 'เร่ง',
          text: 'รีบซ่อนเร็ว!',
          spokenText: 'รีบซ่อนเร็ว!',
          pauseMs: 300,
          sfx: 'footsteps',
        },
      ],
      choices: [{ id: 'c1', label: 'หลบหลังถังน้ำยาง' }],
      ended: false,
      mode: 'demo',
    });

    const players = Array.from({ length: 12 }, (_, i) => `Player${i + 1}`);
    const turnRes = await turnPost(
      new Request('http://localhost/api/v1/sessions/turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storyId: 'rubber-plantation',
          state: started.state,
          playerNames: players,
          playerInput: 'อ้อมไปเปิดเพิงเก็บยางหลังบ้าน',
        }),
      })
    );

    expect(turnRes.status).toBe(200);
    expect(mockedGenerateNextTurn).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.any(String),
      undefined,
      players
    );
    const turnData = (await turnRes.json()) as {
      events: Array<{ type: string }>;
    };
    const types = turnData.events.map((e) => e.type);
    expect(types).toContain('LOCATION_CHANGED');
    expect(types).toContain('MAP_NODE_DISCOVERED');
    expect(types).toContain('FRAME_CHANGED');
    expect(types).toContain('CRISIS_TRIGGERED');
  });

  it('serves /api/v1/stories/generate with CORS, license gate, validation, and metering headers', async () => {
    const preflight = await generateOptions(
      new Request('http://localhost/api/v1/stories/generate', {
        method: 'OPTIONS',
      })
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe('*');

    process.env.IVOICE_PLUGIN_API_KEYS = 'studio-y:sk_studio_y';

    const denied = await generatePost(
      new Request('http://localhost/api/v1/stories/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: 'ยานร้างอวกาศ' }),
      })
    );
    expect(denied.status).toBe(401);
    expect(denied.headers.get('access-control-allow-origin')).toBe('*');
    const deniedBody = (await denied.json()) as { error: { code: string } };
    expect(deniedBody.error.code).toBe('PLUGIN_LICENSE_REQUIRED');

    const invalid = await generatePost(
      new Request('http://localhost/api/v1/stories/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-ivoice-api-key': 'sk_studio_y',
        },
        body: JSON.stringify({ prompt: '' }),
      })
    );
    expect(invalid.status).toBe(400);
    const invalidBody = (await invalid.json()) as { error: { code: string } };
    expect(invalidBody.error.code).toBe('VALIDATION_ERROR');

    mockedGenerateCustomEpisode.mockResolvedValueOnce({
      blueprint: { ...VAULT_B2_BLUEPRINT, id: 'custom-space-1', title: 'ยานร้าง B9' },
      mode: 'demo',
    });

    const okRes = await generatePost(
      new Request('http://localhost/api/v1/stories/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-ivoice-api-key': 'sk_studio_y',
        },
        body: JSON.stringify({
          prompt: 'เกม RPG อวกาศ หลุดเข้าไปในยานร้างที่ AI โกหกเรื่องออกซิเจน',
          theme: 'sci-fi-cyberpunk',
          durationMinutes: 10,
        }),
      })
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('access-control-allow-origin')).toBe('*');
    expect(okRes.headers.get('x-ivoice-tenant')).toBe('studio-y');
    expect(okRes.headers.get('x-ivoice-metered-units')).toBe('1');
    const okData = (await okRes.json()) as {
      version: string;
      mode: string;
      blueprint: { id: string; title: string };
    };
    expect(okData.version).toBe('1');
    expect(okData.mode).toBe('demo');
    expect(okData.blueprint.id).toBe('custom-space-1');
    expect(okData.blueprint.title).toBe('ยานร้าง B9');
  });
});
