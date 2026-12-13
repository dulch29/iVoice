import type { SceneMapNode, SceneMapState } from './types';

/**
 * Scene rules for the rubber plantation episode. The live AI does not reliably
 * pick artwork or follow the upstairs route, so the server enforces both.
 */

const BANISH_ENDING_ID = 'banish_widow_true';
const BOAT_ENDING_IDS = [BANISH_ENDING_ID, 'escape_rubber_grove'];

const HALL_NODE: Omit<SceneMapNode, 'gridX' | 'gridY'> = {
  id: 'floor2_hall',
  label: 'ทางเดินชั้นสอง',
  kind: 'danger',
  status: 'visited',
  imageKey: 'floor2_hall',
};

const BEDROOM_NODE: Omit<SceneMapNode, 'gridX' | 'gridY'> = {
  id: 'floor2_widow',
  label: 'ห้องนอนชั้นสอง (ผีแม่ม่าย)',
  kind: 'danger',
  status: 'visited',
  imageKey: 'floor2_widow',
};

const CANAL_RETURN_NODE: Omit<SceneMapNode, 'gridX' | 'gridY'> = {
  id: 'canal_return',
  label: 'คลองขากลับ',
  kind: 'outdoor',
  status: 'visited',
  imageKey: 'canal_return',
};

const FIXED_IMAGE_NODES = [
  'canal_boat',
  'canal_return',
  'house_front',
  'floor1_shrine',
  'floor2_hall',
  'floor2_widow',
];

/** The widow can only be banished face to face, in her bedroom. */
export function mustReachBedroomFirst(
  endingId: string | undefined,
  sceneMap: SceneMapState | undefined,
  minutesLeft: number
): boolean {
  return (
    endingId === BANISH_ENDING_ID &&
    minutesLeft > 0 &&
    sceneMap !== undefined &&
    sceneMap.currentNodeId !== BEDROOM_NODE.id
  );
}

function moveTo(
  map: SceneMapState,
  template: Omit<SceneMapNode, 'gridX' | 'gridY'>
): SceneMapState {
  const from = map.currentNodeId;
  const existing = map.nodes.find((node) => node.id === template.id);
  let nodes: SceneMapNode[];
  if (existing) {
    nodes = map.nodes.map((node) =>
      node.id === template.id ? { ...node, status: 'visited' } : node
    );
  } else {
    const anchor = map.nodes.find((node) => node.id === from);
    const gridX = anchor?.gridX ?? 0;
    let gridY = (anchor?.gridY ?? 0) - 1;
    while (map.nodes.some((n) => n.gridX === gridX && n.gridY === gridY)) gridY -= 1;
    nodes = [...map.nodes, { ...template, gridX, gridY }];
  }
  const linked = map.edges.some(
    (e) =>
      (e.from === from && e.to === template.id) || (e.to === from && e.from === template.id)
  );
  const edges =
    linked || from === template.id ? map.edges : [...map.edges, { from, to: template.id }];
  return { ...map, nodes, edges, currentNodeId: template.id };
}

export function applyRubberSceneRules(
  sceneMap: SceneMapState,
  opts: {
    previousNodeId?: string;
    inventory: string[];
    endingId?: string;
    forceBedroom?: boolean;
  }
): SceneMapState {
  let map = sceneMap;

  if (opts.forceBedroom) {
    map = moveTo(map, BEDROOM_NODE);
  } else if (
    map.currentNodeId === BEDROOM_NODE.id &&
    opts.previousNodeId !== BEDROOM_NODE.id &&
    !map.nodes.some((n) => n.id === HALL_NODE.id && n.status === 'visited')
  ) {
    // The hallway always comes before the bedroom
    map = moveTo(
      { ...map, currentNodeId: opts.previousNodeId ?? map.currentNodeId },
      HALL_NODE
    );
  }

  if (opts.endingId && BOAT_ENDING_IDS.includes(opts.endingId)) {
    map = moveTo(map, CANAL_RETURN_NODE);
  }

  const hasFlashlight = opts.inventory.some((item) => item.includes('ไฟฉาย'));
  return {
    ...map,
    nodes: map.nodes.map((node) => {
      if (node.id === 'riverbank') {
        return { ...node, imageKey: hasFlashlight ? 'riverbank' : 'riverbank_flashlight' };
      }
      return FIXED_IMAGE_NODES.includes(node.id) ? { ...node, imageKey: node.id } : node;
    }),
  };
}
