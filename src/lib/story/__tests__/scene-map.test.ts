import { describe, expect, it } from 'vitest';
import {
  MAX_SCENE_MAP_NODES,
  applyMapDelta,
  cloneSceneMap,
  describeGridQuadrantTh,
  describeNodeSpatialAnchor,
  describeRelativeDirectionTh,
  getAdjacentNodes,
  getSpottedItemsAtNode,
  placeNodeOnGrid,
} from '@/lib/story/scene-map';
import { diffTurnConsequences } from '@/lib/story/consequence-feed';
import { CLUBROOM_404_BLUEPRINT, createInitialGameState } from '@/stories/clubroom-404';
import { RUBBER_PLANTATION_BLUEPRINT } from '@/stories/rubber-plantation';
import { getSceneBackgroundImage, getStoryBackgroundImage } from '@/stories/registry';
import type { SceneMapState } from '@/stories/types';

function makeBaseMap(): SceneMapState {
  return {
    currentNodeId: 'hub',
    nodes: [
      {
        id: 'hub',
        label: 'ลานกลางป่า',
        kind: 'outdoor',
        status: 'visited',
        gridX: 0,
        gridY: 0,
      },
    ],
    edges: [],
    items: [],
  };
}

describe('scene-map reducer & helpers', () => {
  it('places 5 nodes branching from the same hub without grid collisions', () => {
    const base = makeBaseMap();
    const { sceneMap } = applyMapDelta(base, {
      discoverNodes: [
        { id: 'n1', label: 'ริมธาร', kind: 'outdoor', connectFromNodeId: 'hub' },
        { id: 'n2', label: 'ถ้ำค้างคาว', kind: 'danger', connectFromNodeId: 'hub' },
        { id: 'n3', label: 'กระท่อมร้าง', kind: 'room', connectFromNodeId: 'hub' },
        { id: 'n4', label: 'สะพานไม้', kind: 'landmark', connectFromNodeId: 'hub' },
        { id: 'n5', label: 'หอคอยเก่า', kind: 'landmark', connectFromNodeId: 'hub' },
      ],
    });

    expect(sceneMap).toBeDefined();
    expect(sceneMap!.nodes).toHaveLength(6);

    const coords = new Set(sceneMap!.nodes.map((n) => `${n.gridX},${n.gridY}`));
    expect(coords.size).toBe(6);

    // Deterministic neighbor order around (0,0): (0,-1), (1,0), (-1,0), (0,1), (1,-1)
    expect(sceneMap!.nodes.find((n) => n.id === 'n1')).toMatchObject({ gridX: 0, gridY: -1 });
    expect(sceneMap!.nodes.find((n) => n.id === 'n2')).toMatchObject({ gridX: 1, gridY: 0 });
    expect(sceneMap!.nodes.find((n) => n.id === 'n3')).toMatchObject({ gridX: -1, gridY: 0 });
    expect(sceneMap!.nodes.find((n) => n.id === 'n4')).toMatchObject({ gridX: 0, gridY: 1 });
    expect(sceneMap!.nodes.find((n) => n.id === 'n5')).toMatchObject({ gridX: 1, gridY: -1 });

    // Also verify placeNodeOnGrid expands outward when ring 1 is full
    const ring1Occupied = [
      { id: 'c', label: 'c', kind: 'outdoor' as const, status: 'visited' as const, gridX: 0, gridY: 0 },
      { id: 'a1', label: 'a1', kind: 'outdoor' as const, status: 'discovered' as const, gridX: 0, gridY: -1 },
      { id: 'a2', label: 'a2', kind: 'outdoor' as const, status: 'discovered' as const, gridX: 1, gridY: 0 },
      { id: 'a3', label: 'a3', kind: 'outdoor' as const, status: 'discovered' as const, gridX: -1, gridY: 0 },
      { id: 'a4', label: 'a4', kind: 'outdoor' as const, status: 'discovered' as const, gridX: 0, gridY: 1 },
      { id: 'a5', label: 'a5', kind: 'outdoor' as const, status: 'discovered' as const, gridX: 1, gridY: -1 },
      { id: 'a6', label: 'a6', kind: 'outdoor' as const, status: 'discovered' as const, gridX: -1, gridY: -1 },
      { id: 'a7', label: 'a7', kind: 'outdoor' as const, status: 'discovered' as const, gridX: 1, gridY: 1 },
      { id: 'a8', label: 'a8', kind: 'outdoor' as const, status: 'discovered' as const, gridX: -1, gridY: 1 },
    ];
    const nextPos = placeNodeOnGrid(ring1Occupied, ring1Occupied[0]);
    const occupiedSet = new Set(ring1Occupied.map((n) => `${n.gridX},${n.gridY}`));
    expect(occupiedSet.has(`${nextPos.gridX},${nextPos.gridY}`)).toBe(false);
  });

  it('enforces MAX_SCENE_MAP_NODES (16) cap', () => {
    expect(MAX_SCENE_MAP_NODES).toBe(16);
    const base = makeBaseMap();
    const discoverNodes = Array.from({ length: 20 }, (_, i) => ({
      id: `node-${i + 1}`,
      label: `จุดที่ ${i + 1}`,
      kind: 'outdoor' as const,
      connectFromNodeId: 'hub',
    }));

    const { sceneMap } = applyMapDelta(base, { discoverNodes });
    expect(sceneMap!.nodes).toHaveLength(MAX_SCENE_MAP_NODES);
  });

  it('moveToNodeId promotes node to visited and auto-connects missing edge', () => {
    const base: SceneMapState = {
      currentNodeId: 'hub',
      nodes: [
        { id: 'hub', label: 'ลานกลางป่า', kind: 'outdoor', status: 'visited', gridX: 0, gridY: 0 },
        { id: 'cave', label: 'ถ้ำลับ', kind: 'danger', status: 'hinted', gridX: 1, gridY: 0 },
      ],
      edges: [],
      items: [],
    };

    const { sceneMap } = applyMapDelta(base, { moveToNodeId: 'cave' });
    expect(sceneMap!.currentNodeId).toBe('cave');
    expect(sceneMap!.nodes.find((n) => n.id === 'cave')?.status).toBe('visited');
    expect(sceneMap!.edges).toEqual([{ from: 'hub', to: 'cave' }]);

    // Moving back does not duplicate the edge
    const { sceneMap: backMap } = applyMapDelta(sceneMap, { moveToNodeId: 'hub' });
    expect(backMap!.currentNodeId).toBe('hub');
    expect(backMap!.edges).toHaveLength(1);
  });

  it('safely ignores unknown moveToNodeId, threatNodeId, and scoutNodeId without corrupting state', () => {
    const base = makeBaseMap();
    const { sceneMap } = applyMapDelta(base, {
      moveToNodeId: 'non-existent',
      threatNodeId: 'ghost-node',
      scoutNodeId: 'missing-scout',
      scoutNote: 'ได้ยินเสียงแปลกๆ',
    });

    expect(sceneMap!.currentNodeId).toBe('hub');
    expect(sceneMap!.threatNodeId).toBeUndefined();
    expect(sceneMap!.scoutNodeId).toBeUndefined();
    expect(sceneMap!.scoutNote).toBe('ได้ยินเสียงแปลกๆ');

    // Valid threatNodeId/scoutNodeId apply, and null clears them
    const { sceneMap: withMarkers } = applyMapDelta(sceneMap, {
      threatNodeId: 'hub',
      scoutNodeId: 'hub',
    });
    expect(withMarkers!.threatNodeId).toBe('hub');
    expect(withMarkers!.scoutNodeId).toBe('hub');

    const { sceneMap: cleared } = applyMapDelta(withMarkers, {
      threatNodeId: null,
      scoutNodeId: null,
      scoutNote: null,
    });
    expect(cleared!.threatNodeId).toBeUndefined();
    expect(cleared!.scoutNodeId).toBeUndefined();
    expect(cleared!.scoutNote).toBeUndefined();
  });

  it('syncs inventory bidirectionally with map items', () => {
    const base: SceneMapState = {
      ...makeBaseMap(),
      items: [
        { id: 'torch', name: 'คบเพลิง', nodeId: 'hub', status: 'spotted' },
        { id: 'key', name: 'กุญแจทองเหลือง', nodeId: 'hub', status: 'spotted' },
      ],
    };

    // 1. upsertItems carried -> adds to inventory (deduped)
    const step1 = applyMapDelta(
      base,
      {
        upsertItems: [{ id: 'torch', name: 'คบเพลิง', status: 'carried' }],
      },
      { inventory: ['แผนที่เก่า'], prevInventory: ['แผนที่เก่า'] }
    );
    expect(step1.inventory).toEqual(['แผนที่เก่า', 'คบเพลิง']);
    expect(step1.sceneMap!.items.find((i) => i.id === 'torch')?.status).toBe('carried');

    // 2. upsertItems used -> removes from inventory
    const step2 = applyMapDelta(
      step1.sceneMap,
      {
        upsertItems: [{ id: 'torch', name: 'คบเพลิง', status: 'used' }],
      },
      { inventory: step1.inventory, prevInventory: step1.inventory }
    );
    expect(step2.inventory).toEqual(['แผนที่เก่า']);
    expect(step2.sceneMap!.items.find((i) => i.id === 'torch')?.status).toBe('used');

    // 3. External inventory add promotes spotted map item to carried
    const step3 = applyMapDelta(
      step2.sceneMap,
      undefined,
      {
        prevInventory: ['แผนที่เก่า'],
        inventory: ['แผนที่เก่า', 'กุญแจทองเหลือง'],
      }
    );
    expect(step3.sceneMap!.items.find((i) => i.id === 'key')?.status).toBe('carried');

    // 4. External inventory remove marks carried map item as used
    const step4 = applyMapDelta(
      step3.sceneMap,
      undefined,
      {
        prevInventory: ['แผนที่เก่า', 'กุญแจทองเหลือง'],
        inventory: ['แผนที่เก่า'],
      }
    );
    expect(step4.sceneMap!.items.find((i) => i.id === 'key')?.status).toBe('used');
  });

  it('supports blockEdge, getAdjacentNodes, getSpottedItemsAtNode, cloneSceneMap, and undefined prev', () => {
    const emptyRes = applyMapDelta(undefined, { moveToNodeId: 'hub' }, { inventory: ['มีด'] });
    expect(emptyRes).toEqual({ sceneMap: undefined, inventory: ['มีด'] });

    const base: SceneMapState = {
      currentNodeId: 'hub',
      nodes: [
        { id: 'hub', label: 'ลานกลางป่า', kind: 'outdoor', status: 'visited', gridX: 0, gridY: 0 },
        { id: 'bridge', label: 'สะพาน', kind: 'landmark', status: 'discovered', gridX: 1, gridY: 0 },
        { id: 'cave', label: 'ถ้ำ', kind: 'danger', status: 'discovered', gridX: 0, gridY: -1 },
      ],
      edges: [
        { from: 'hub', to: 'bridge' },
        { from: 'hub', to: 'cave' },
      ],
      items: [
        { id: 'rope', name: 'เชือก', nodeId: 'hub', status: 'spotted' },
        { id: 'flint', name: 'หินเหล็กไฟ', nodeId: 'hub', status: 'carried' },
      ],
    };

    const cloned = cloneSceneMap(base);
    cloned.nodes[0].label = 'mutated';
    expect(base.nodes[0].label).toBe('ลานกลางป่า');

    expect(getAdjacentNodes(base).map((n) => n.id)).toEqual(['bridge', 'cave']);
    expect(getSpottedItemsAtNode(base).map((i) => i.id)).toEqual(['rope']);

    const { sceneMap: blocked } = applyMapDelta(base, {
      blockEdge: { from: 'bridge', to: 'hub', blocked: true },
    });
    expect(getAdjacentNodes(blocked!).map((n) => n.id)).toEqual(['cave']);
  });

  it('diffTurnConsequences surfaces newly discovered map node and newly spotted item', () => {
    const prev = createInitialGameState();
    prev.worldState.sceneMap = makeBaseMap();

    const next = {
      ...prev,
      worldState: {
        ...prev.worldState,
        sceneMap: {
          ...cloneSceneMap(prev.worldState.sceneMap),
          nodes: [
            ...cloneSceneMap(prev.worldState.sceneMap).nodes,
            {
              id: 'waterfall',
              label: 'น้ำตกซ่อนเร้น',
              kind: 'landmark' as const,
              status: 'discovered' as const,
              gridX: 0,
              gridY: -1,
            },
          ],
          items: [
            {
              id: 'compass',
              name: 'เข็มทิศทองแดง',
              nodeId: 'waterfall',
              status: 'spotted' as const,
            },
          ],
        },
      },
    };

    const consequences = diffTurnConsequences(prev, next, CLUBROOM_404_BLUEPRINT);
    expect(consequences).toContainEqual({
      id: 'map-node-waterfall',
      label: 'พื้นที่ใหม่: น้ำตกซ่อนเร้น',
      tone: 'neutral',
    });
    expect(consequences).toContainEqual({
      id: 'map-item-compass',
      label: 'พบไอเท็ม: เข็มทิศทองแดง',
      tone: 'positive',
    });
  });

  it('validates upsertItems nodeId against known nodes and trims blockEdge, threatNodeId, and scoutNodeId', () => {
    const base: SceneMapState = {
      currentNodeId: 'hub',
      nodes: [
        { id: 'hub', label: 'ลานกลางป่า', kind: 'outdoor', status: 'visited', gridX: 0, gridY: 0 },
        { id: 'shrine', label: 'หิ้งพระ', kind: 'room', status: 'discovered', gridX: 0, gridY: -1 },
      ],
      edges: [{ from: 'hub', to: 'shrine' }],
      items: [{ id: 'old_key', name: 'กุญแจเก่า', nodeId: 'shrine', status: 'spotted' }],
    };

    const { sceneMap } = applyMapDelta(base, {
      blockEdge: { from: ' hub ', to: ' shrine ', blocked: true },
      threatNodeId: ' shrine ',
      scoutNodeId: ' hub ',
      upsertItems: [
        { id: 'talisman', name: 'แผ่นยันต์', nodeId: 'unknown_room', status: 'spotted' },
        { id: 'candle', name: 'เทียนไข', nodeId: ' shrine ', status: 'spotted' },
        { id: 'old_key', name: 'กุญแจเก่า', nodeId: 'nonexistent', status: 'spotted' },
      ],
    });

    expect(sceneMap!.edges[0].blocked).toBe(true);
    expect(sceneMap!.threatNodeId).toBe('shrine');
    expect(sceneMap!.scoutNodeId).toBe('hub');
    expect(sceneMap!.items.find((i) => i.id === 'talisman')?.nodeId).toBe('hub');
    expect(sceneMap!.items.find((i) => i.id === 'candle')?.nodeId).toBe('shrine');
    expect(sceneMap!.items.find((i) => i.id === 'old_key')?.nodeId).toBe('hub');
  });

  it('getSceneBackgroundImage falls back to currentNode.id when imageKey is omitted and guards unknown keys', () => {
    const mapWithIdOnly: SceneMapState = {
      currentNodeId: 'house_front',
      nodes: [
        {
          id: 'house_front',
          label: 'หน้าบ้านร้าง',
          kind: 'landmark',
          status: 'visited',
          gridX: 0,
          gridY: 0,
        },
      ],
      edges: [],
      items: [],
    };
    expect(getSceneBackgroundImage(RUBBER_PLANTATION_BLUEPRINT, mapWithIdOnly)).toBe(
      '/images/rubber-house/house-front.jpg'
    );

    const mapWithUnknownImageKey: SceneMapState = {
      ...mapWithIdOnly,
      nodes: [{ ...mapWithIdOnly.nodes[0], imageKey: 'unknownKey' }],
    };
    expect(
      getSceneBackgroundImage(RUBBER_PLANTATION_BLUEPRINT, mapWithUnknownImageKey)
    ).toBe(getStoryBackgroundImage(RUBBER_PLANTATION_BLUEPRINT));

    const mapWithUnknownNodeId: SceneMapState = {
      currentNodeId: 'mystery_path',
      nodes: [
        {
          id: 'mystery_path',
          label: 'ทางลับในสวนยาง',
          kind: 'outdoor',
          status: 'visited',
          gridX: 1,
          gridY: 0,
        },
      ],
      edges: [],
      items: [],
    };
    expect(
      getSceneBackgroundImage(RUBBER_PLANTATION_BLUEPRINT, mapWithUnknownNodeId)
    ).toBe(getStoryBackgroundImage(RUBBER_PLANTATION_BLUEPRINT));
  });

  it('rejects moveToNodeId when edge is blocked, and allows unblocking + moving in the same turn', () => {
    const base: SceneMapState = {
      currentNodeId: 'hub',
      nodes: [
        { id: 'hub', label: 'หน้าบ้าน', kind: 'outdoor', status: 'visited', gridX: 0, gridY: 0 },
        { id: 'attic', label: 'ห้องใต้หลังคา', kind: 'room', status: 'discovered', gridX: 0, gridY: -1 },
      ],
      edges: [{ from: 'hub', to: 'attic', blocked: true }],
      items: [],
    };

    const { sceneMap: blockedMove } = applyMapDelta(base, { moveToNodeId: 'attic' });
    expect(blockedMove!.currentNodeId).toBe('hub');
    expect(blockedMove!.nodes.find((n) => n.id === 'attic')?.status).toBe('discovered');

    const { sceneMap: unblockedAndMoved } = applyMapDelta(base, {
      blockEdge: { from: 'hub', to: 'attic', blocked: false },
      moveToNodeId: 'attic',
    });
    expect(unblockedAndMoved!.edges[0].blocked).toBe(false);
    expect(unblockedAndMoved!.currentNodeId).toBe('attic');
    expect(unblockedAndMoved!.nodes.find((n) => n.id === 'attic')?.status).toBe('visited');
  });

  it('preserves playerPositions in cloneSceneMap and validates playerMoves against nodes and blocked edges', () => {
    const base: SceneMapState = {
      currentNodeId: 'hub',
      nodes: [
        { id: 'hub', label: 'ลานกลาง', kind: 'outdoor', status: 'visited', gridX: 0, gridY: 0 },
        { id: 'kitchen', label: 'ครัว', kind: 'room', status: 'discovered', gridX: 1, gridY: 0 },
        { id: 'basement', label: 'ห้องใต้ดิน', kind: 'danger', status: 'discovered', gridX: 0, gridY: 1 },
      ],
      edges: [
        { from: 'hub', to: 'kitchen' },
        { from: 'hub', to: 'basement', blocked: true },
      ],
      items: [],
      playerPositions: { Alice: 'hub', Bob: 'hub' },
    };

    const cloned = cloneSceneMap(base);
    cloned.playerPositions!.Alice = 'kitchen';
    expect(base.playerPositions!.Alice).toBe('hub');

    const { sceneMap: moved } = applyMapDelta(base, {
      playerMoves: {
        Alice: 'kitchen',
        Bob: 'basement', // blocked edge from hub -> basement
        Charlie: 'nonexistent', // unknown node
      },
    });

    expect(moved!.playerPositions).toEqual({ Alice: 'kitchen', Bob: 'hub' });
    expect(moved!.nodes.find((n) => n.id === 'kitchen')?.status).toBe('visited');
    expect(moved!.nodes.find((n) => n.id === 'basement')?.status).toBe('discovered');
  });

  it('builds plain-Thai quadrant labels, relative directions, and summaryLine via describeNodeSpatialAnchor', () => {
    const map: SceneMapState = {
      currentNodeId: 'er_room',
      nodes: [
        { id: 'er_room', label: 'ห้อง ER', kind: 'room', status: 'visited', gridX: 0, gridY: 0 },
        { id: 'or_room_2', label: 'ห้องผ่าตัด 2', kind: 'danger', status: 'discovered', gridX: 1, gridY: 0 },
        { id: 'dr_koson', label: 'ห้องหมอโกศล', kind: 'room', status: 'hinted', gridX: 0, gridY: 1 },
        { id: 'exit', label: 'ทางออกฉุกเฉิน', kind: 'outdoor', status: 'hinted', gridX: 2, gridY: 1 },
      ],
      edges: [
        { from: 'er_room', to: 'or_room_2' },
        { from: 'er_room', to: 'dr_koson', blocked: true },
        { from: 'or_room_2', to: 'exit' },
      ],
      items: [],
    };

    expect(describeGridQuadrantTh(map.nodes[0], map.nodes)).toBe('มุมบนซ้าย');
    expect(describeGridQuadrantTh(map.nodes[1], map.nodes)).toBe('ด้านบนกลาง');
    expect(describeGridQuadrantTh(map.nodes[2], map.nodes)).toBe('มุมล่างซ้าย');
    expect(describeGridQuadrantTh(map.nodes[3], map.nodes)).toBe('มุมล่างขวา');

    expect(describeRelativeDirectionTh(map.nodes[0], map.nodes[1])).toBe('ทางขวา');
    expect(describeRelativeDirectionTh(map.nodes[0], map.nodes[2])).toBe('ด้านล่าง');
    expect(describeRelativeDirectionTh(map.nodes[1], map.nodes[3])).toBe('เฉียงล่างขวา');

    const anchor = describeNodeSpatialAnchor(map, 'er_room');
    expect(anchor).not.toBeNull();
    expect(anchor!.nodeLabel).toBe('ห้อง ER');
    expect(anchor!.quadrantLabel).toBe('มุมบนซ้าย');
    expect(anchor!.exits).toEqual([
      { nodeId: 'or_room_2', label: 'ห้องผ่าตัด 2', direction: 'ทางขวา' },
      { nodeId: 'dr_koson', label: 'ห้องหมอโกศล', direction: 'ด้านล่าง', blocked: true },
    ]);
    expect(anchor!.summaryLine).toBe('คุณอยู่ที่ ห้อง ER (มุมบนซ้าย) · ไปต่อได้: ทางขวา → ห้องผ่าตัด 2');

    // Single-row fallback
    const rowMap: SceneMapState = {
      currentNodeId: 'a',
      nodes: [
        { id: 'a', label: 'ซ้าย', kind: 'room', status: 'visited', gridX: 0, gridY: 0 },
        { id: 'b', label: 'กลาง', kind: 'room', status: 'visited', gridX: 1, gridY: 0 },
        { id: 'c', label: 'ขวา', kind: 'room', status: 'visited', gridX: 2, gridY: 0 },
      ],
      edges: [],
      items: [],
    };
    expect(describeGridQuadrantTh(rowMap.nodes[0], rowMap.nodes)).toBe('ฝั่งซ้ายสุด');
    expect(describeGridQuadrantTh(rowMap.nodes[1], rowMap.nodes)).toBe('ตรงกลาง');
    expect(describeGridQuadrantTh(rowMap.nodes[2], rowMap.nodes)).toBe('ฝั่งขวาสุด');

    expect(describeNodeSpatialAnchor(map, 'missing')).toBeNull();
  });
});
