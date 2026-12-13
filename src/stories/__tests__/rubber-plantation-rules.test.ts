import { describe, expect, it } from 'vitest';
import { RUBBER_PLANTATION_BLUEPRINT } from '@/stories/rubber-plantation';
import { applyRubberSceneRules, mustReachBedroomFirst } from '@/stories/rubber-plantation-rules';
import type { SceneMapState } from '@/stories/types';

const at = (id: string, imageKey = id): SceneMapState => ({
  currentNodeId: id,
  nodes: [
    { id, label: id, kind: 'room', status: 'visited', gridX: 0, gridY: 0, imageKey },
  ],
  edges: [],
  items: [],
});
const keyOf = (map: SceneMapState) =>
  map.nodes.find((n) => n.id === map.currentNodeId)?.imageKey;

describe('rubber plantation scene rules', () => {
  it('shows the flashlight on the riverbank until the player carries it', () => {
    expect(keyOf(applyRubberSceneRules(at('riverbank'), { inventory: [] }))).toBe(
      'riverbank_flashlight'
    );
    expect(
      keyOf(applyRubberSceneRules(at('riverbank'), { inventory: ['ไฟฉายกันน้ำ'] }))
    ).toBe('riverbank');
  });

  it('routes through the hallway before the bedroom', () => {
    const map = applyRubberSceneRules(at('floor2_widow'), {
      previousNodeId: 'floor1_shrine',
      inventory: [],
    });
    expect(map.currentNodeId).toBe('floor2_hall');
  });

  it('only allows banishing from the bedroom and then leaves by boat', () => {
    expect(mustReachBedroomFirst('banish_widow_true', at('floor2_hall'), 5)).toBe(true);
    expect(mustReachBedroomFirst('banish_widow_true', at('floor2_widow'), 5)).toBe(false);
    const end = applyRubberSceneRules(at('floor2_widow'), {
      previousNodeId: 'floor2_widow',
      inventory: [],
      endingId: 'banish_widow_true',
    });
    expect(keyOf(end)).toBe('canal_return');
    expect(RUBBER_PLANTATION_BLUEPRINT.locationImages?.[keyOf(end)!]).toBeDefined();
  });
});
