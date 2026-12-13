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

export function isBanishEnding(endingId: string | undefined): boolean {
  return endingId === BANISH_ENDING_ID;
}

/**
 * The widow can only be banished face to face, in her bedroom. The winning turn
 * may already move the party out, so the previous zone counts too.
 */
export function mustReachBedroomFirst(
  endingId: string | undefined,
  sceneMap: SceneMapState | undefined,
  minutesLeft: number,
  previousNodeId?: string
): boolean {
  return (
    isBanishEnding(endingId) &&
    minutesLeft > 0 &&
    sceneMap !== undefined &&
    sceneMap.currentNodeId !== BEDROOM_NODE.id &&
    previousNodeId !== BEDROOM_NODE.id
  );
}

/**
 * Both holy items are needed. Pass the inventory from before and after the turn,
 * since using an item removes it.
 */
export function hasBanishItems(inventory: string[]): boolean {
  return ['ยันต์', 'น้ำมนต์'].every((name) => inventory.some((item) => item.includes(name)));
}

const RUDE_WORDS: ReadonlyArray<readonly [RegExp, string]> = [
  [/(ไอ้|อี)?เหี้ย(เอ้ย)?/g, 'เฮ้ย'],
  [/ชิบหาย|ฉิบหาย/g, 'แย่แล้ว'],
  [/แม่ง/g, 'มัน'],
  [/สัส|ควย|เย็ด/g, ''],
  [/มึง/g, 'แก'],
  [/กู(?![\u0E30-\u0E4E])/g, 'เรา'],
];

/** Keeps the episode classroom-safe and drops stray non-Thai glyphs from the model. */
export function cleanRubberText(text: string): string {
  const readable = text.replace(
    /[A-Za-z]*[^\x00-\x7F\u0E00-\u0E7F\u2000-\u206F]+[A-Za-z]*/g,
    ''
  );
  return RUDE_WORDS.reduce((out, [word, polite]) => out.replace(word, polite), readable);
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

const PAIMON_GAGS = [
  'โอดครวญว่าหิว แล้วเอาของกินมาเปรียบกับสิ่งที่เจอ',
  'ทวงค่าจ้างสอดแนมเป็นขนม ก่อนจะบอกสิ่งที่เห็น',
  'อวดว่าตัวเองกล้ามาก ทั้งที่เสียงสั่นและแอบหลบหลังผู้เล่น',
  'รับมุกผู้เล่นแล้วเล่นต่อให้สุด ทำเหมือนเป็นแผนจริงจัง',
  'พากย์เหตุการณ์แบบพิธีกรถ่ายทอดสด',
  'งอนผู้เล่นแบบเด็กๆ แล้วรีบกลับมาช่วยเพราะกลัวอยู่คนเดียว',
];

/** The model repeats one scolding opener unless each turn is told which gag to use. */
export function paimonGagDirective(turnCount: number): string {
  const gag = PAIMON_GAGS[Math.abs(turnCount) % PAIMON_GAGS.length];
  return `\nมุกของไพม่อนเทิร์นนี้: ${gag} — เปิดประโยคแรกของไพม่อนด้วยมุกนี้เลย ไม่ใช่การดุผู้เล่น`;
}

const SCOLDING_OPENER =
  /^((?:\[[^\]]*\]\s*)*(?:เฮ้ย[ๆ!,. ]*)?)แก(?:จะ)?บ้า(?:ไปแล้ว)?(?:เหรอ|หรอ|หรือเปล่า|รึเปล่า|หรือไง|ป่าว)(?:วะ|เนี่ย)?[!?.… ]*/;

/** Drops Paimon's repeated scolding opener and keeps her referring to herself by name. */
export function polishPaimonLine(text: string): string {
  const trimmed = text.replace(SCOLDING_OPENER, '$1');
  const line = trimmed.trim() ? trimmed : text;
  return line.replace(/ฉัน(?![\u0E30-\u0E4E])/g, 'ไพม่อน');
}
