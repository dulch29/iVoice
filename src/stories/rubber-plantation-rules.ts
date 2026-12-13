import { placeNodeOnGrid } from '@/lib/story/scene-map';
import type {
  DirectorTurnResponse,
  NarrationSegment,
  SceneMapItem,
  SceneMapNode,
  SceneMapState,
  StoryChoice,
  StoryEnding,
  WorldState,
} from './types';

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

const SHRINE_NODE: Omit<SceneMapNode, 'gridX' | 'gridY'> = {
  id: 'floor1_shrine',
  label: 'หิ้งพระชั้นหนึ่ง',
  kind: 'room',
  status: 'visited',
  imageKey: 'floor1_shrine',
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
  'house_back',
  'latex_shed',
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

// Vowel signs and tone marks written above or below a consonant; leading vowels (เ แ ไ) are not marks
const THAI_MARK = '[\\u0E31\\u0E34-\\u0E3A\\u0E47-\\u0E4E]';

const RUDE_WORDS: ReadonlyArray<readonly [RegExp, string]> = [
  [/เอี๊ยดอ(?:าร์ด|าด|๊าร์ด)/g, 'เอี๊ยดอ๊าด'],
  [/(ไอ้|อี)?เหี้ย(เอ้ย)?/g, 'เฮ้ย'],
  [/ชิบหาย|ฉิบหาย/g, 'แย่แล้ว'],
  [/แม่ง/g, 'มัน'],
  [/สัส|ควย|เย็ด/g, ''],
  [/มึง/g, 'แก'],
  [new RegExp(`กู(?!${THAI_MARK})`, 'g'), 'เรา'],
];

/** Keeps the episode classroom-safe and drops stray non-Thai glyphs from the model. */
export function cleanRubberText(text: string): string {
  const readable = text.replace(/\[[a-z0-9]+_[a-z0-9_]+\]\s*/gi, '').replace(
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
  'บ่นหิวแล้วเอาของกินมาเปรียบกับสิ่งที่เห็น',
  'อวดว่าตัวเองกล้า ทั้งที่เสียงสั่นและแอบหลบหลังผู้เล่น',
  'รับมุกผู้เล่นแล้วเล่นต่อเหมือนเป็นแผนจริงจัง',
  'งอนผู้เล่นแบบเด็กๆ แล้วรีบกลับมาช่วยเพราะกลัวอยู่คนเดียว',
];

const DANGER_ZONES = ['floor1_shrine', 'floor2_hall', 'floor2_widow'];
const FLEEING = /หนี|วิ่ง|ถอย|รีบ/;

/**
 * A small gag every other calm turn. Forcing one each turn made Paimon joke
 * while fleeing and turned the gags into a new repeated pattern.
 */
const NO_RECAP =
  '\nประโยคแรกของไพม่อนต้องเป็นสิ่งที่เห็นหรือได้ยินหลังการกระทำของผู้เล่น ห้ามเริ่มด้วยการเล่าว่าผู้เล่นทำอะไร (เช่น "แกคว้า..." "แกปีน...")';

export function paimonGagDirective(turnCount: number, nodeId = '', playerInput = ''): string {
  return gagFor(turnCount, nodeId, playerInput) + NO_RECAP;
}

function gagFor(turnCount: number, nodeId: string, playerInput: string): string {
  if (turnCount % 2 === 0 || DANGER_ZONES.includes(nodeId) || FLEEING.test(playerInput)) {
    return '\nเทิร์นนี้ไพม่อนไม่ต้องเล่นมุก ให้กลัวหรือตื่นเต้นตามสถานการณ์จริง';
  }
  const gag = PAIMON_GAGS[Math.floor(turnCount / 2) % PAIMON_GAGS.length];
  return `\nถ้าเข้ากับสถานการณ์ ไพม่อนแทรกมุกนี้ได้สั้นๆ ครึ่งประโยค: ${gag} (ไม่ต้องขึ้นต้นด้วยมุก)`;
}

const MAX_PAIMON_LINE = 160;

/**
 * Long recaps cost voice credits and drain tension. Keep whole sentences up to
 * about 160 characters; the voice text follows the cut subtitle.
 */
/** Kong used to open almost every line with the same interjection. */
export function polishKongLine(text: string): string {
  const trimmed = text.replace(/^((?:\[[^\]]*\]\s*)*)เฮ้ย[ๆ!,.…\s]*/, '$1');
  return trimmed.replace(/^\s+/, '').length > 8 ? trimmed : text;
}

/** The player is "แก" throughout; the model sometimes switches to "คุณ" mid-scene. */
export function keepFriendlyAddress(text: string): string {
  return text
    .replace(/พวกคุณ/g, 'พวกเรา')
    .replace(/คุณ(?!ค่า|ภาพ|สมบัติ|ธรรม|ประโยชน์|ยาย|ตา|ป้า|ลุง|แม่|พ่อ|ครู|ภูมิ)/g, 'แก');
}

export function capPaimonLine(text: string, spokenText?: string): { text: string; spokenText?: string } {
  if (text.length <= MAX_PAIMON_LINE) return { text, spokenText };
  const ends = /(?:[!?…]|\.\.\.)+(?=\s)/g;
  let cut = -1;
  for (let m = ends.exec(text); m && m.index + m[0].length <= MAX_PAIMON_LINE; m = ends.exec(text)) {
    cut = m.index + m[0].length;
  }
  if (cut < 40) return { text, spokenText };
  const short = text.slice(0, cut).trim();
  if (spokenText === undefined) return { text: short };
  const leadTags = spokenText.match(/^(?:\[[^\]]+\]\s*)+/)?.[0] ?? '';
  return { text: short, spokenText: leadTags + short };
}

const SCOLDING_OPENER =
  /^((?:\[[^\]]*\]\s*)*(?:เฮ้ย[ๆ!,. ]*)?)แก(?:จะ)?บ้า(?:ไปแล้ว)?(?:เหรอ|หรอ|หรือเปล่า|รึเปล่า|หรือไง|ป่าว)(?:วะ|เนี่ย)?[!?.… ]*/;

/** Drops Paimon's repeated scolding opener and keeps her referring to herself by name. */
export function polishPaimonLine(text: string): string {
  const trimmed = text.replace(SCOLDING_OPENER, '$1');
  const line = trimmed.trim() ? trimmed : text;
  return line.replace(new RegExp(`ฉัน(?!${THAI_MARK})`, 'g'), 'ไพม่อน');
}

// ---------------------------------------------------------------------------
// Map extras and difficulty rules, enforced on every turn (AI and fallback)
// ---------------------------------------------------------------------------

export const MAX_MISTAKES = 3;

const SIDE_ZONES: ReadonlyArray<Omit<SceneMapNode, 'gridX' | 'gridY'> & { item: SceneMapItem }> = [
  {
    id: 'house_back',
    label: 'หลังบ้านร้าง',
    kind: 'landmark',
    status: 'hinted',
    imageKey: 'house_back',
    item: {
      id: 'item_holy_water',
      name: 'ขันน้ำมนต์',
      nodeId: 'house_back',
      status: 'spotted',
      hint: 'วางอยู่บนแท่นไม้ข้างบันไดลิงหลังบ้าน',
    },
  },
  {
    id: 'latex_shed',
    label: 'โรงเก็บน้ำยาง',
    kind: 'room',
    status: 'hinted',
    imageKey: 'latex_shed',
    item: {
      id: 'item_lantern',
      name: 'ตะเกียงเจ้าพายุ',
      nodeId: 'latex_shed',
      status: 'spotted',
      hint: 'แขวนอยู่ที่เสา มีไม้ขีดอยู่ข้างๆ ใช้ส่องทางแทนไฟฉายได้',
    },
  },
];

const OFF_SCRIPT_ZONES: ReadonlyArray<{
  match: RegExp;
  node: Omit<SceneMapNode, 'gridX' | 'gridY'>;
}> = [
  {
    match: /ปีน.{0,6}ต้น(ยาง|ไม้)/,
    node: { id: 'rubber_treetop', label: 'บนยอดต้นยาง', kind: 'outdoor', status: 'visited' },
  },
  {
    match: /(ซ่อน|หลบ|หมอบ|มุด).{0,10}พุ่ม/,
    node: { id: 'bush_hide', label: 'พุ่มไม้ทึบข้างทาง', kind: 'outdoor', status: 'visited' },
  },
];

const UPSTAIRS = ['floor2_hall', 'floor2_widow'];
// Escalate in the scene instead of announcing a counter
const MISTAKE_WARNINGS = [
  'เสียงไม้ลั่นใกล้เข้ามาอีกแล้ว... ยิ่งเราอยู่ชั้นนี้นาน ผีแม่ม่ายยิ่งเข้าใกล้ ของขลังยังไม่ครบนะ!',
  'เขาอยู่ห่างแค่เอื้อมแล้ว! ไพม่อนรู้สึกได้ถึงลมหายใจเย็นๆ... อีกครั้งเดียวเราไม่รอดแน่!',
];
const STORY_ZONE_IDS = new Set([
  'canal_boat', 'canal_return', 'riverbank', 'house_front', 'house_back',
  'latex_shed', 'floor1_shrine', 'floor2_hall', 'floor2_widow',
]);

const ITEM_WORDS = ['ไฟฉาย', 'ตะเกียง', 'ยันต์', 'น้ำมนต์', 'ไม้หน้าสาม', 'ไม้พาย'];
const PICK_UP = /หยิบ|เก็บ|คว้า|ค้น|หา|ไปเอา|เอามา|ดึงมา/;
const SPARE_CHOICES = [
  'มองหาของที่พอใช้ได้รอบตัว',
  'ถอยกลับไปตั้งหลักทางที่มา',
  'ถามไพม่อนว่าเห็นอะไรบ้าง',
];

// Items the player can take by saying so while standing in the zone
const ZONE_ITEMS: ReadonlyArray<{ nodeId: string; word: string; name: string }> = [
  { nodeId: 'house_back', word: 'น้ำมนต์', name: 'ขันน้ำมนต์' },
  { nodeId: 'latex_shed', word: 'ตะเกียง', name: 'ตะเกียงเจ้าพายุ' },
  { nodeId: 'floor1_shrine', word: 'ยันต์', name: 'แผ่นยันต์' },
  { nodeId: 'floor1_shrine', word: 'ไม้หน้าสาม', name: 'ไม้หน้าสาม' },
];
const GO_UPSTAIRS = /ชั้นสอง|ชั้นบน|ขึ้นบันได(?!ลิง)/;
const GO_BEDROOM = /ห้องนอน/;
const ANY_MOVE = /ไป|กลับ|หนี|วิ่ง|เดิน|อ้อม|ลง|ขึ้น|เข้า|ออก|ปีน|พาย|ถอย|แวะ/;
const GO_SHRINE = /ห้องพระ|หิ้งพระ|เข้า(?:ไป)?(?:ใน)?บ้าน|เข้าไปข้างใน|ชั้นล่าง|ชั้นหนึ่ง|ผลักประตู/;

const has = (inventory: string[], word: string) => inventory.some((item) => item.includes(word));
const hasLight = (inventory: string[]) => has(inventory, 'ไฟฉาย') || has(inventory, 'ตะเกียง');

function paimon(text: string, mood: NarrationSegment['mood'], sfx: NarrationSegment['sfx'] = 'none'): NarrationSegment {
  return {
    speaker: 'narrator',
    mood,
    deliveryNote: 'พูดเร็ว ตื่นตระหนกแบบไพม่อน',
    text,
    spokenText: text,
    pauseMs: 450,
    sfx,
  };
}

function addZone(
  map: SceneMapState,
  zone: Omit<SceneMapNode, 'gridX' | 'gridY'>,
  fromId: string
): SceneMapState {
  if (map.nodes.some((n) => n.id === zone.id)) return map;
  const anchor = map.nodes.find((n) => n.id === fromId);
  const { gridX, gridY } = placeNodeOnGrid(map.nodes, anchor);
  return {
    ...map,
    nodes: [...map.nodes, { ...zone, gridX, gridY }],
    edges: anchor ? [...map.edges, { from: anchor.id, to: zone.id }] : map.edges,
  };
}

function link(map: SceneMapState, a: string, b: string): SceneMapState {
  const ids = new Set(map.nodes.map((n) => n.id));
  const linked = map.edges.some(
    (e) => (e.from === a && e.to === b) || (e.from === b && e.to === a)
  );
  if (linked || !ids.has(a) || !ids.has(b)) return map;
  return { ...map, edges: [...map.edges, { from: a, to: b }] };
}

function setItemStatus(map: SceneMapState, word: string, status: SceneMapItem['status']): SceneMapState {
  return {
    ...map,
    items: map.items.map((item) => (item.name.includes(word) ? { ...item, status } : item)),
  };
}

/** Choices may only use items the player carries; picking things up is still allowed. */
export function filterRubberChoices(choices: StoryChoice[], inventory: string[]): StoryChoice[] {
  const usable = choices.filter(
    (choice) =>
      PICK_UP.test(choice.label) ||
      ITEM_WORDS.every((word) => !choice.label.includes(word) || has(inventory, word))
  );
  if (usable.length === 0 && choices.length === 0) return choices;
  const spare = SPARE_CHOICES.filter((label) => !usable.some((c) => c.label === label));
  while (usable.length < Math.min(3, choices.length) && spare.length > 0) {
    usable.push({ id: `spare_${usable.length + 1}`, label: spare.shift()! });
  }
  return usable;
}

export function finalizeRubberTurn(
  turn: DirectorTurnResponse,
  ctx: { prevWorld: WorldState; playerInput: string; endings: StoryEnding[] }
): DirectorTurnResponse {
  if (!turn.worldState?.sceneMap) return turn;
  const prev = ctx.prevWorld;
  let map = turn.worldState.sceneMap;
  let inventory = [...turn.worldState.inventory];
  let mistakes = prev.mistakes ?? 0;
  const segments = [...turn.segments];
  let ended = turn.ended;
  let forcedEnd = false;

  // Being caught upstairs is decided by the mistake counter, not by the AI ending early
  const earlyCapture =
    turn.ended &&
    turn.endingId === 'claimed_by_widow' &&
    turn.worldState.minutesLeft > 0 &&
    UPSTAIRS.includes(map.currentNodeId);
  if (earlyCapture) ended = false;

  const prevNodeId = prev.sceneMap?.currentNodeId;

  // The AI may not teleport the player when they did not ask to move anywhere
  const jumped =
    !ended &&
    prevNodeId !== undefined &&
    map.currentNodeId !== prevNodeId &&
    prev.sceneMap?.nodes.some((n) => n.id === map.currentNodeId) &&
    !ANY_MOVE.test(ctx.playerInput);
  if (jumped) map = { ...map, currentNodeId: prevNodeId };
  const aiMoved = map.currentNodeId !== prevNodeId;

  // Follow the player upstairs when the AI narrates it but leaves the map behind
  if (!ended && !aiMoved && prevNodeId) {
    if (GO_BEDROOM.test(ctx.playerInput) && prevNodeId === 'floor2_hall') {
      map = moveTo(map, BEDROOM_NODE);
    } else if (
      GO_SHRINE.test(ctx.playerInput) &&
      !GO_UPSTAIRS.test(ctx.playerInput) &&
      ['house_front', 'house_back'].includes(prevNodeId)
    ) {
      map = moveTo(map, SHRINE_NODE);
      if (segments.some((seg) => /ล็อก|ล็อค|กลอน|เปิดไม่ออก|ติดตาย|พังลง/.test(seg.text))) {
        segments.push(paimon('ดันแรงอีกทีประตูก็ยอมเปิด... เข้ามาในห้องพระชั้นหนึ่งแล้ว ฝุ่นคลุ้งเต็มเลย!', 'tense', 'wood_creak'));
      }
    } else if (
      GO_UPSTAIRS.test(ctx.playerInput) &&
      ['house_front', 'house_back', 'floor1_shrine'].includes(prevNodeId)
    ) {
      map = moveTo(map, HALL_NODE);
    }
  }

  // Take what the player asked for when the AI only described it
  if (!ended && PICK_UP.test(ctx.playerInput)) {
    for (const spot of ZONE_ITEMS) {
      const here = spot.nodeId === prevNodeId || spot.nodeId === map.currentNodeId;
      if (!here || !ctx.playerInput.includes(spot.word) || has(inventory, spot.word)) continue;
      inventory.push(spot.name);
      map = setItemStatus(map, spot.word, 'carried');
    }
  }

  // No light, no taking things off the shrine
  if (!hasLight(inventory)) {
    const unseen = ['ยันต์', 'ไม้หน้าสาม'].filter(
      (word) => has(inventory, word) && !has(prev.inventory, word)
    );
    if (unseen.length > 0) {
      inventory = inventory.filter((item) => !unseen.some((word) => item.includes(word)));
      for (const word of unseen) map = setItemStatus(map, word, 'spotted');
      segments.push(
        paimon(
          'ไม่ได้... มืดจนไพม่อนมองไม่เห็นอะไรบนหิ้งเลย คลำไปโดนแต่ฝุ่น ต้องมีไฟฉายหรือตะเกียงก่อน!',
          'tense'
        )
      );
    }
  }

  // Side zones open up once the riverbank is reached
  if (map.nodes.some((n) => n.id === 'riverbank' && n.status === 'visited')) {
    for (const zone of SIDE_ZONES) {
      const { item, ...node } = zone;
      map = addZone(map, node, 'riverbank');
      const known = map.items.some((i) => i.id === item.id || i.name.includes(item.name));
      if (!known && !has(inventory, item.name)) map = { ...map, items: [...map.items, item] };
    }
    // Back stairs lead straight into the shrine room
    if (map.nodes.some((n) => n.id === 'floor1_shrine')) map = link(map, 'house_back', 'floor1_shrine');
  }

  // Off-script spots the AI forgot to put on the map
  const current = map.nodes.find((n) => n.id === map.currentNodeId);
  const prevIds = new Set(prev.sceneMap?.nodes.map((n) => n.id) ?? []);
  const aiAddedNode = turn.worldState.sceneMap.nodes.some(
    (n) => !prevIds.has(n.id) && !STORY_ZONE_IDS.has(n.id)
  );
  if (!ended && current?.kind === 'outdoor' && !current.id.startsWith('canal') && !aiAddedNode) {
    const spot = OFF_SCRIPT_ZONES.find((z) => z.match.test(ctx.playerInput));
    if (spot && !map.nodes.some((n) => n.id === spot.node.id)) {
      map = { ...addZone(map, spot.node, current.id), currentNodeId: spot.node.id };
    }
  }

  // Upstairs without both holy items costs a mistake; the plank absorbs one
  if (!ended && turn.worldState.minutesLeft > 0 && UPSTAIRS.includes(map.currentNodeId) && !hasBanishItems(inventory)) {
    if (has(inventory, 'ไม้หน้าสาม')) {
      inventory = inventory.filter((item) => !item.includes('ไม้หน้าสาม'));
      map = setItemStatus(map, 'ไม้หน้าสาม', 'used');
      segments.push(
        paimon(
          'ผีแม่ม่ายพุ่งเข้ามา! ทันพอดีที่เอาไม้หน้าสามขวางไว้... มันหักครึ่งเลย คราวหน้าไม่มีอะไรกันแล้วนะ!',
          'panic',
          'wood_creak'
        )
      );
    } else {
      mistakes += 1;
      if (mistakes >= MAX_MISTAKES) {
        forcedEnd = true;
        ended = true;
        segments.push(
          paimon(
            'ไม่ไหวแล้ว! ผีแม่ม่ายต้อนเราจนมุม ประตูห้องปิดดังปังข้างหลัง... ไพม่อนบินหนีไม่ทันแล้ว!',
            'panic',
            'ending_sting_dark'
          )
        );
      } else {
        segments.push(paimon(MISTAKE_WARNINGS[mistakes - 1] ?? MISTAKE_WARNINGS[0], 'panic', 'wood_creak'));
      }
    }
  }

  // Only relabel the location when these rules moved the player
  const moved = map.currentNodeId !== turn.worldState.sceneMap.currentNodeId;
  const location = moved ? map.nodes.find((n) => n.id === map.currentNodeId) : undefined;
  const worldState: WorldState = {
    ...turn.worldState,
    inventory,
    mistakes,
    sceneMap: forcedEnd ? { ...map, threatNodeId: map.currentNodeId } : map,
    ...(location ? { location: location.id, locationLabel: location.label } : {}),
  };

  // Rowing away on the canal is always the end of the night
  if (!ended && !forcedEnd && map.currentNodeId === 'canal_return') {
    const escape = ctx.endings.find((e) => e.id === 'escape_rubber_grove');
    return {
      ...turn,
      segments,
      choices: [],
      crisis: undefined,
      worldState,
      ended: true,
      endingId: escape?.id ?? 'escape_rubber_grove',
      endingTitle: escape?.title ?? 'หนีรอดจากป่ายาง',
      endingSummary: 'คุณกับก้องพลิกเรือขึ้นมาได้แล้วพายหนีออกจากสวนยาง ทิ้งบ้านร้างและผีแม่ม่ายไว้เบื้องหลัง',
      endingOutcome: 'good',
    };
  }

  if (earlyCapture && !forcedEnd) {
    return {
      ...turn,
      segments,
      choices: [
        { id: 'flee_down', label: 'ถอยลงบันไดไปตั้งหลักที่ชั้นล่าง' },
        { id: 'flee_boat', label: 'วิ่งหนีกลับไปพลิกเรือที่คลอง' },
        { id: 'look_around', label: 'มองหาของที่พอใช้ได้รอบตัว' },
      ],
      worldState,
      ended: false,
      endingId: undefined,
      endingTitle: undefined,
      endingSummary: undefined,
      endingOutcome: undefined,
    };
  }

  if (forcedEnd) {
    const ending = ctx.endings.find((e) => e.id === 'claimed_by_widow');
    return {
      ...turn,
      segments,
      choices: [],
      crisis: undefined,
      worldState,
      ended: true,
      endingId: ending?.id ?? 'claimed_by_widow',
      endingTitle: ending?.title ?? 'แขกประจำชั้นสอง',
      endingSummary:
        'คุณพลาดซ้ำจนผีแม่ม่ายต้อนจนมุม ประตูห้องนอนปิดลงตามหลัง ชั้นสองของบ้านร้างมีแขกประจำเพิ่มอีกคน',
      endingOutcome: 'bad',
    };
  }

  return {
    ...turn,
    segments,
    choices: ended ? turn.choices : filterRubberChoices(turn.choices, inventory),
    worldState,
  };
}
