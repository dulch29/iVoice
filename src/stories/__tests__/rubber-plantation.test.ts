import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { StoryBlueprintSchema } from '@/lib/ai/story-schema';
import {
  DEFAULT_STORY_ID,
  getSceneBackgroundImage,
  getStoryBackgroundImage,
  getStoryById,
  getStoryOrDefault,
  listStorySummaries,
} from '@/stories/registry';
import { RUBBER_PLANTATION_BLUEPRINT } from '@/stories/rubber-plantation';
import type { SceneMapState } from '@/stories/types';

describe('RUBBER_PLANTATION_BLUEPRINT & registry helpers', () => {
  it('validates cleanly with StoryBlueprintSchema.parse', () => {
    const parsed = StoryBlueprintSchema.parse(RUBBER_PLANTATION_BLUEPRINT);
    expect(parsed.id).toBe('rubber-plantation');
    expect(parsed.title).toBe('บ้านร้างในป่ายาง');
    expect(parsed.theme).toBe('panic-comedy');
    expect(parsed.ambience).toBe('forest');
    expect(parsed.companionMode?.enabled).toBe(true);
    expect(parsed.companionMode?.name).toBe('ไพม่อน');
    expect(parsed.beats).toHaveLength(5);
    expect(parsed.endings).toHaveLength(4);
  });

  it('has all 10 curated location artwork files on disk in public/', () => {
    const publicDir = join(process.cwd(), 'public');
    const images = RUBBER_PLANTATION_BLUEPRINT.locationImages ?? {};
    expect(Object.keys(images).sort()).toEqual([
      'canal_boat',
      'canal_return',
      'floor1_shrine',
      'floor2_hall',
      'floor2_widow',
      'house_back',
      'house_front',
      'latex_shed',
      'riverbank',
      'riverbank_flashlight',
    ]);
    for (const [key, url] of Object.entries(images)) {
      const fullPath = join(publicDir, url.replace(/^\//, ''));
      expect(existsSync(fullPath), `Missing image for ${key}: ${url}`).toBe(true);
    }
  });

  it('registers rubber-plantation as default and first while preserving existing episodes', () => {
    expect(DEFAULT_STORY_ID).toBe('rubber-plantation');
    expect(getStoryOrDefault()).toBe(RUBBER_PLANTATION_BLUEPRINT);
    expect(getStoryById('rubber-plantation')).toBe(RUBBER_PLANTATION_BLUEPRINT);
    const summaries = listStorySummaries();
    expect(summaries[0].id).toBe('rubber-plantation');

    for (const existingId of [
      'clubroom-404',
      'highway-2am',
      'apartment-904',
      'vault-b2',
    ]) {
      expect(getStoryById(existingId), `Expected ${existingId} to remain registered`).toBeDefined();
    }
  });

  it('resolves per-node imageKey via getSceneBackgroundImage and falls back cleanly', () => {
    const shrineMap: SceneMapState = {
      currentNodeId: 'floor1_shrine',
      nodes: [
        {
          id: 'floor1_shrine',
          label: 'ห้องพระชั้นหนึ่ง',
          kind: 'room',
          status: 'visited',
          gridX: 0,
          gridY: -3,
          imageKey: 'floor1_shrine',
        },
      ],
      edges: [],
      items: [],
    };

    expect(getSceneBackgroundImage(RUBBER_PLANTATION_BLUEPRINT, shrineMap)).toBe(
      '/images/rubber-house/floor1-shrine.jpg'
    );

    const unknownKeyMap: SceneMapState = {
      currentNodeId: 'secret_shed',
      nodes: [
        {
          id: 'secret_shed',
          label: 'โรงเก็บยางเก่า',
          kind: 'room',
          status: 'visited',
          gridX: 1,
          gridY: -2,
          imageKey: 'nonexistent_key',
        },
      ],
      edges: [],
      items: [],
    };
    expect(getSceneBackgroundImage(RUBBER_PLANTATION_BLUEPRINT, unknownKeyMap)).toBe(
      RUBBER_PLANTATION_BLUEPRINT.backgroundImage
    );

    const noKeyMap: SceneMapState = {
      currentNodeId: 'mystery_path',
      nodes: [
        {
          id: 'mystery_path',
          label: 'ทางเดินมืด',
          kind: 'outdoor',
          status: 'visited',
          gridX: 1,
          gridY: -1,
        },
      ],
      edges: [],
      items: [],
    };
    expect(getSceneBackgroundImage(RUBBER_PLANTATION_BLUEPRINT, noKeyMap)).toBe(
      RUBBER_PLANTATION_BLUEPRINT.backgroundImage
    );

    expect(getSceneBackgroundImage(RUBBER_PLANTATION_BLUEPRINT, null)).toBe(
      RUBBER_PLANTATION_BLUEPRINT.backgroundImage
    );

    expect(getStoryBackgroundImage({ ambience: 'forest' })).toBe(
      '/images/rubber-house/canal-boat.jpg'
    );
  });
});
