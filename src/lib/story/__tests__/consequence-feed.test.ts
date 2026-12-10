import { describe, expect, it } from 'vitest';
import { diffTurnConsequences } from '@/lib/story/consequence-feed';
import { CLUBROOM_404_BLUEPRINT, createInitialGameState } from '@/stories/clubroom-404';

describe('diffTurnConsequences', () => {
  it('detects significant trust shifts (>= 8 / <= -8) and ignores tiny noise', () => {
    const prev = createInitialGameState();
    const tiny = {
      ...prev,
      trust: { mint: prev.trust.mint + 3, knight: prev.trust.knight - 4 },
    };
    expect(diffTurnConsequences(prev, tiny, CLUBROOM_404_BLUEPRINT)).toEqual([]);

    const major = {
      ...prev,
      trust: { mint: prev.trust.mint + 10, knight: prev.trust.knight - 12 },
    };
    const items = diffTurnConsequences(prev, major, CLUBROOM_404_BLUEPRINT);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      label: 'มิ้นต์ไว้ใจคุณมากขึ้น',
      tone: 'positive',
    });
    expect(items[1]).toMatchObject({
      label: 'ไนท์เริ่มระแวงคุณ',
      tone: 'warning',
    });
  });

  it('detects inventory add/use and world lights/door changes, capped at 2 items', () => {
    const prev = createInitialGameState();
    const next = {
      ...prev,
      worldState: {
        ...prev.worldState,
        lightsOn: false,
        doorState: 'barricaded' as const,
        inventory: [...prev.worldState.inventory.slice(1), 'ป้ายชื่อพี่พราว'],
      },
    };
    const items = diffTurnConsequences(prev, next, CLUBROOM_404_BLUEPRINT);
    expect(items).toHaveLength(2);
    expect(items[0].label).toContain('ได้ของ: ป้ายชื่อพี่พราว');
    expect(items[1].label).toContain('ใช้ของ:');
  });

  it('detects storyline -> diverged frame transition and escapeProgress milestones', () => {
    const prev = createInitialGameState();
    const diverged = {
      ...prev,
      worldState: {
        ...prev.worldState,
        narrativeFrame: 'diverged' as const,
        offScript: {
          situation: 'ทุบกระจกหนีออกมา',
          threatStatus: 'เงาไล่ตามมา',
          escapeProgress: 30,
          stakes: 'ต้องหนีให้ทัน',
        },
      },
    };
    const enterItems = diffTurnConsequences(prev, diverged, CLUBROOM_404_BLUEPRINT);
    expect(enterItems[0]).toMatchObject({
      id: 'frame-diverged',
      tone: 'warning',
    });

    const progressed = {
      ...diverged,
      worldState: {
        ...diverged.worldState,
        offScript: {
          ...diverged.worldState.offScript,
          escapeProgress: 65,
        },
      },
    };
    const progItems = diffTurnConsequences(
      diverged,
      progressed,
      CLUBROOM_404_BLUEPRINT
    );
    expect(progItems[0]).toMatchObject({
      id: 'escape-progress',
      label: 'ระยะหนีคืบหน้า 65%',
      tone: 'positive',
    });
  });
});
