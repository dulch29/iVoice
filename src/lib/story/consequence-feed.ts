import type { GameState, StoryBlueprint } from '@/stories/types';

export interface ConsequenceItem {
  id: string;
  label: string;
  tone: 'neutral' | 'positive' | 'warning';
}

const TRUST_DELTA_THRESHOLD = 8;
const ESCAPE_PROGRESS_MILESTONE = 20;
const MAX_CONSEQUENCES_PER_TURN = 2;

/**
 * Computes up to 2 high-signal diegetic consequence notices between turns
 * ("Will Remember That" / Butterfly Effect feedback) without duplicating clues.
 */
export function diffTurnConsequences(
  prevState: GameState,
  nextState: GameState,
  blueprint: StoryBlueprint
): ConsequenceItem[] {
  const items: ConsequenceItem[] = [];

  // 0. Narrative frame transitions & off-script escape milestones
  const prevFrame = prevState.worldState.narrativeFrame ?? 'storyline';
  const nextFrame = nextState.worldState.narrativeFrame ?? 'storyline';

  if (prevFrame !== 'diverged' && nextFrame === 'diverged') {
    items.push({
      id: 'frame-diverged',
      label: 'ออกนอกเส้นเรื่องหลัก — เข้าสู่สถานการณ์เฉพาะหน้า!',
      tone: 'warning',
    });
  } else if (prevFrame === 'diverged' && nextFrame === 'storyline') {
    items.push({
      id: 'frame-returned',
      label: 'กลับเข้าสู่เส้นเรื่องหลัก',
      tone: 'neutral',
    });
  } else if (nextFrame === 'diverged') {
    const prevEscape = prevState.worldState.offScript?.escapeProgress ?? 0;
    const nextEscape = nextState.worldState.offScript?.escapeProgress ?? 0;
    if (nextEscape - prevEscape >= ESCAPE_PROGRESS_MILESTONE) {
      items.push({
        id: 'escape-progress',
        label: `ระยะหนีคืบหน้า ${nextEscape}%`,
        tone: 'positive',
      });
    }
  }

  // 1. Significant trust shifts
  const mintDelta = nextState.trust.mint - prevState.trust.mint;
  if (mintDelta >= TRUST_DELTA_THRESHOLD) {
    items.push({
      id: 'trust-mint-up',
      label: `${blueprint.cast.mint.name}ไว้ใจคุณมากขึ้น`,
      tone: 'positive',
    });
  } else if (mintDelta <= -TRUST_DELTA_THRESHOLD) {
    items.push({
      id: 'trust-mint-down',
      label: `${blueprint.cast.mint.name}เริ่มระแวงคุณ`,
      tone: 'warning',
    });
  }

  const knightDelta = nextState.trust.knight - prevState.trust.knight;
  if (knightDelta >= TRUST_DELTA_THRESHOLD) {
    items.push({
      id: 'trust-knight-up',
      label: `${blueprint.cast.knight.name}ไว้ใจคุณมากขึ้น`,
      tone: 'positive',
    });
  } else if (knightDelta <= -TRUST_DELTA_THRESHOLD) {
    items.push({
      id: 'trust-knight-down',
      label: `${blueprint.cast.knight.name}เริ่มระแวงคุณ`,
      tone: 'warning',
    });
  }

  // 2. Inventory additions / removals
  const prevInv = new Set(prevState.worldState.inventory);
  const nextInv = new Set(nextState.worldState.inventory);

  for (const item of nextState.worldState.inventory) {
    if (!prevInv.has(item)) {
      items.push({
        id: `inv-add-${item}`,
        label: `ได้ของ: ${item}`,
        tone: 'positive',
      });
      break;
    }
  }

  for (const item of prevState.worldState.inventory) {
    if (!nextInv.has(item)) {
      items.push({
        id: `inv-use-${item}`,
        label: `ใช้ของ: ${item}`,
        tone: 'neutral',
      });
      break;
    }
  }

  // 3. Dramatic physical world shifts
  if (prevState.worldState.lightsOn && !nextState.worldState.lightsOn) {
    items.push({
      id: 'world-lights-out',
      label: 'ไฟในพื้นที่ดับลง',
      tone: 'warning',
    });
  } else if (!prevState.worldState.lightsOn && nextState.worldState.lightsOn) {
    items.push({
      id: 'world-lights-on',
      label: 'ไฟกลับมาติดแล้ว',
      tone: 'positive',
    });
  }

  if (prevState.worldState.doorState !== nextState.worldState.doorState) {
    if (nextState.worldState.doorState === 'barricaded') {
      items.push({
        id: 'world-door-barricaded',
        label: 'ประตูถูกขวางไว้แล้ว',
        tone: 'neutral',
      });
    } else if (nextState.worldState.doorState === 'forced_open') {
      items.push({
        id: 'world-door-open',
        label: 'ประตูถูกเปิดออกแล้ว',
        tone: 'positive',
      });
    }
  }

  // 4. Realtime sceneMap discoveries (new areas & spotted items)
  const nextMap = nextState.worldState.sceneMap;
  if (nextMap) {
    const prevMap = prevState.worldState.sceneMap;
    const prevNodeIds = new Set((prevMap?.nodes ?? []).map((node) => node.id));
    for (const node of nextMap.nodes) {
      if (!prevNodeIds.has(node.id)) {
        items.push({
          id: `map-node-${node.id}`,
          label: `พื้นที่ใหม่: ${node.label}`,
          tone: 'neutral',
        });
        break;
      }
    }

    const prevKnownItemIds = new Set(
      (prevMap?.items ?? [])
        .filter((item) => item.status === 'spotted' || item.status === 'carried')
        .map((item) => item.id)
    );
    for (const item of nextMap.items) {
      if (item.status === 'spotted' && !prevKnownItemIds.has(item.id)) {
        items.push({
          id: `map-item-${item.id}`,
          label: `พบไอเท็ม: ${item.name}`,
          tone: 'positive',
        });
        break;
      }
    }
  }

  return items.slice(0, MAX_CONSEQUENCES_PER_TURN);
}
