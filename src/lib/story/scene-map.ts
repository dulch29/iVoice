import type {
  SceneMapDelta,
  SceneMapEdge,
  SceneMapItem,
  SceneMapNode,
  SceneMapState,
  SceneMapTrap,
} from '@/stories/types';

export const MAX_SCENE_MAP_NODES = 16;

const RING1_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [0, -1],
  [1, 0],
  [-1, 0],
  [0, 1],
  [1, -1],
  [-1, -1],
  [1, 1],
  [-1, 1],
];

function normalizeName(value: string): string {
  return value.trim().toLowerCase();
}

function hasEdge(edges: SceneMapEdge[], a: string, b: string): boolean {
  return edges.some(
    (edge) =>
      (edge.from === a && edge.to === b) || (edge.from === b && edge.to === a)
  );
}

function isEdgeBlocked(edges: SceneMapEdge[], a: string, b: string): boolean {
  return edges.some(
    (edge) =>
      edge.blocked === true &&
      ((edge.from === a && edge.to === b) || (edge.from === b && edge.to === a))
  );
}

function ensureEdge(edges: SceneMapEdge[], a: string, b: string): void {
  if (!a || !b || a === b) return;
  if (!hasEdge(edges, a, b)) {
    edges.push({ from: a, to: b });
  }
}

export function cloneSceneMap(map: SceneMapState): SceneMapState {
  return {
    currentNodeId: map.currentNodeId,
    nodes: map.nodes.map((node) => ({ ...node })),
    edges: map.edges.map((edge) => ({ ...edge })),
    items: map.items.map((item) => ({ ...item })),
    ...(map.playerPositions !== undefined
      ? { playerPositions: { ...map.playerPositions } }
      : {}),
    ...(map.threatNodeId !== undefined ? { threatNodeId: map.threatNodeId } : {}),
    ...(map.scoutNodeId !== undefined ? { scoutNodeId: map.scoutNodeId } : {}),
    ...(map.scoutNote !== undefined ? { scoutNote: map.scoutNote } : {}),
    ...(map.traps !== undefined ? { traps: map.traps.map((trap) => ({ ...trap })) } : {}),
  };
}

export function placeNodeOnGrid(
  existingNodes: SceneMapNode[],
  anchorNode?: SceneMapNode
): { gridX: number; gridY: number } {
  const baseX = anchorNode?.gridX ?? 0;
  const baseY = anchorNode?.gridY ?? 0;
  const occupied = new Set(existingNodes.map((n) => `${n.gridX},${n.gridY}`));

  for (let radius = 1; radius <= 32; radius++) {
    if (radius === 1) {
      for (const [dx, dy] of RING1_OFFSETS) {
        const x = baseX + dx;
        const y = baseY + dy;
        if (!occupied.has(`${x},${y}`)) {
          return { gridX: x, gridY: y };
        }
      }
      continue;
    }

    // Check scaled cardinal & diagonal offsets first, then remaining perimeter cells
    const candidates: Array<[number, number]> = RING1_OFFSETS.map(([dx, dy]) => [
      dx * radius,
      dy * radius,
    ]);

    for (let dx = -radius; dx <= radius; dx++) {
      for (let dy = -radius; dy <= radius; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
        if (
          (dx === 0 || Math.abs(dx) === radius) &&
          (dy === 0 || Math.abs(dy) === radius)
        ) {
          continue;
        }
        candidates.push([dx, dy]);
      }
    }

    for (const [dx, dy] of candidates) {
      const x = baseX + dx;
      const y = baseY + dy;
      if (!occupied.has(`${x},${y}`)) {
        return { gridX: x, gridY: y };
      }
    }
  }

  return { gridX: baseX, gridY: baseY + existingNodes.length + 1 };
}

export function applyMapDelta(
  prev: SceneMapState | undefined,
  delta: SceneMapDelta | undefined,
  opts?: { inventory?: string[]; prevInventory?: string[] }
): { sceneMap: SceneMapState | undefined; inventory: string[] } {
  const inventory = [...(opts?.inventory ?? [])];
  if (!prev) {
    return { sceneMap: undefined, inventory };
  }

  const next = cloneSceneMap(prev);
  const upsertedItemKeys = new Set<string>();

  // 1. Discover / update nodes
  if (delta?.discoverNodes && delta.discoverNodes.length > 0) {
    for (const candidate of delta.discoverNodes) {
      const id = candidate.id?.trim();
      const label = candidate.label?.trim();
      if (!id || !label) continue;

      const existing = next.nodes.find((n) => n.id === id);
      if (existing) {
        existing.label = label;
        if (candidate.description !== undefined) {
          existing.description = candidate.description;
        }
        if (candidate.imageKey !== undefined) {
          existing.imageKey = candidate.imageKey;
        }
        if (
          existing.status === 'hinted' &&
          (candidate.status ?? 'discovered') === 'discovered'
        ) {
          existing.status = 'discovered';
        }
      } else if (next.nodes.length < MAX_SCENE_MAP_NODES) {
        const anchorId = candidate.connectFromNodeId?.trim() || next.currentNodeId;
        const anchorNode =
          next.nodes.find((n) => n.id === anchorId) ??
          next.nodes.find((n) => n.id === next.currentNodeId);
        const { gridX, gridY } = placeNodeOnGrid(next.nodes, anchorNode);

        next.nodes.push({
          id,
          label,
          kind: candidate.kind,
          status: candidate.status ?? 'discovered',
          gridX,
          gridY,
          ...(candidate.imageKey !== undefined ? { imageKey: candidate.imageKey } : {}),
          ...(candidate.description !== undefined
            ? { description: candidate.description }
            : {}),
        });

        if (anchorNode) {
          ensureEdge(next.edges, anchorNode.id, id);
        }
      }
    }
  }

  const nodeIds = new Set(next.nodes.map((n) => n.id));
  const prevCurrentNodeId = prev.currentNodeId;

  // 2. Block / unblock edge BEFORE moving so unblocking + moving in the same turn works
  if (delta?.blockEdge) {
    const from = delta.blockEdge.from.trim();
    const to = delta.blockEdge.to.trim();
    const { blocked } = delta.blockEdge;
    if (nodeIds.has(from) && nodeIds.has(to)) {
      const edge = next.edges.find(
        (e) =>
          (e.from === from && e.to === to) || (e.from === to && e.to === from)
      );
      if (edge) {
        edge.blocked = blocked;
      }
    }
  }

  // 3. Move currentNodeId (reject if edge between currentNodeId and targetId is blocked)
  if (delta?.moveToNodeId) {
    const targetId = delta.moveToNodeId.trim();
    const targetNode = next.nodes.find((n) => n.id === targetId);
    if (targetNode) {
      const prevNodeId = next.currentNodeId;
      if (
        prevNodeId === targetNode.id ||
        !isEdgeBlocked(next.edges, prevNodeId, targetNode.id)
      ) {
        targetNode.status = 'visited';
        next.currentNodeId = targetNode.id;
        if (prevNodeId !== targetNode.id && nodeIds.has(prevNodeId)) {
          ensureEdge(next.edges, prevNodeId, targetNode.id);
        }
      }
    }
  }

  // 3b. Individual player moves
  if (delta?.playerMoves) {
    for (const [rawPlayer, rawTargetId] of Object.entries(delta.playerMoves)) {
      const player = rawPlayer.trim();
      const targetId = rawTargetId?.trim();
      if (!player || !targetId) continue;

      const targetNode = next.nodes.find((n) => n.id === targetId);
      if (!targetNode) continue;

      const fromNodeId = next.playerPositions?.[player] ?? prevCurrentNodeId;
      if (
        fromNodeId !== targetNode.id &&
        isEdgeBlocked(next.edges, fromNodeId, targetNode.id)
      ) {
        continue;
      }

      next.playerPositions = {
        ...(next.playerPositions ?? {}),
        [player]: targetNode.id,
      };
      targetNode.status = 'visited';
      if (fromNodeId !== targetNode.id && nodeIds.has(fromNodeId)) {
        ensureEdge(next.edges, fromNodeId, targetNode.id);
      }
    }
  }

  // 4. Upsert items & sync with inventory
  if (delta?.upsertItems && delta.upsertItems.length > 0) {
    for (const entry of delta.upsertItems) {
      const id = entry.id?.trim();
      const name = entry.name?.trim();
      if (!id || !name) continue;

      const normName = normalizeName(name);
      const existing = next.items.find(
        (item) => item.id === id || normalizeName(item.name) === normName
      );

      let effectiveName = name;
      const trimmedNodeId = entry.nodeId?.trim();
      if (existing) {
        existing.name = name;
        existing.status = entry.status;
        if (trimmedNodeId) {
          existing.nodeId = nodeIds.has(trimmedNodeId)
            ? trimmedNodeId
            : next.currentNodeId;
        } else if (!nodeIds.has(existing.nodeId)) {
          existing.nodeId = next.currentNodeId;
        }
        if (entry.hint !== undefined) {
          existing.hint = entry.hint;
        }
        effectiveName = existing.name;
        upsertedItemKeys.add(existing.id);
        upsertedItemKeys.add(normalizeName(existing.name));
      } else {
        const nodeId =
          trimmedNodeId && nodeIds.has(trimmedNodeId)
            ? trimmedNodeId
            : next.currentNodeId;
        next.items.push({
          id,
          name,
          nodeId,
          status: entry.status,
          ...(entry.hint !== undefined ? { hint: entry.hint } : {}),
        });
        upsertedItemKeys.add(id);
        upsertedItemKeys.add(normName);
      }

      const effectiveNorm = normalizeName(effectiveName);
      if (entry.status === 'carried') {
        const alreadyInInv = inventory.some(
          (invItem) => normalizeName(invItem) === effectiveNorm
        );
        if (!alreadyInInv) {
          inventory.push(effectiveName);
        }
      } else if (entry.status === 'used' || entry.status === 'lost') {
        for (let i = inventory.length - 1; i >= 0; i--) {
          if (normalizeName(inventory[i]) === effectiveNorm) {
            inventory.splice(i, 1);
          }
        }
      }
    }
  }

  // 5. Reconcile external inventory additions/removals
  if (opts?.prevInventory !== undefined && opts?.inventory !== undefined) {
    const prevInvNorm = new Set(opts.prevInventory.map(normalizeName));
    const currInvNorm = new Set(opts.inventory.map(normalizeName));

    const addedExternally = new Set<string>();
    for (const item of currInvNorm) {
      if (!prevInvNorm.has(item)) addedExternally.add(item);
    }

    const removedExternally = new Set<string>();
    for (const item of prevInvNorm) {
      if (!currInvNorm.has(item)) removedExternally.add(item);
    }

    for (const mapItem of next.items) {
      const norm = normalizeName(mapItem.name);
      if (upsertedItemKeys.has(mapItem.id) || upsertedItemKeys.has(norm)) {
        continue;
      }
      if (mapItem.status === 'spotted' && addedExternally.has(norm)) {
        mapItem.status = 'carried';
      } else if (mapItem.status === 'carried' && removedExternally.has(norm)) {
        mapItem.status = 'used';
      }
    }
  }

  // 6. Threat / scout markers
  if (delta?.threatNodeId === null) {
    delete next.threatNodeId;
  } else if (typeof delta?.threatNodeId === 'string') {
    const trimmedThreat = delta.threatNodeId.trim();
    if (nodeIds.has(trimmedThreat)) {
      next.threatNodeId = trimmedThreat;
    }
  }

  if (delta?.scoutNodeId === null) {
    delete next.scoutNodeId;
  } else if (typeof delta?.scoutNodeId === 'string') {
    const trimmedScout = delta.scoutNodeId.trim();
    if (nodeIds.has(trimmedScout)) {
      next.scoutNodeId = trimmedScout;
    }
  }

  if (delta?.scoutNote === null) {
    delete next.scoutNote;
  } else if (typeof delta?.scoutNote === 'string') {
    next.scoutNote = delta.scoutNote;
  }

  return { sceneMap: next, inventory };
}

export function getAdjacentNodes(
  map: SceneMapState,
  nodeId?: string
): SceneMapNode[] {
  const targetId = nodeId ?? map.currentNodeId;
  const neighborIds = new Set<string>();

  for (const edge of map.edges) {
    if (edge.blocked) continue;
    if (edge.from === targetId) {
      neighborIds.add(edge.to);
    } else if (edge.to === targetId) {
      neighborIds.add(edge.from);
    }
  }

  return map.nodes.filter((node) => neighborIds.has(node.id));
}

export function getSpottedItemsAtNode(
  map: SceneMapState,
  nodeId?: string
): SceneMapItem[] {
  const targetId = nodeId ?? map.currentNodeId;
  return map.items.filter(
    (item) => item.status === 'spotted' && item.nodeId === targetId
  );
}

// ---------------------------------------------------------------------------
// Split-party zones and traps (Task 1.2, 0 token)
// ---------------------------------------------------------------------------

/**
 * Groups characters by the zone they stand in, so the director can run one
 * turn per zone. Keys are node ids; values keep the input order of castIds.
 */
export function getZoneGroups(
  playerPositions: Record<string, string> | undefined
): Record<string, string[]> {
  const groups: Record<string, string[]> = {};
  for (const [castId, nodeId] of Object.entries(playerPositions ?? {})) {
    const zone = nodeId?.trim();
    if (!castId.trim() || !zone) continue;
    (groups[zone] ??= []).push(castId);
  }
  return groups;
}

/** Places (or re-arms) a trap; a zone holds at most one trap per owner. */
export function armTrap(map: SceneMapState, trap: SceneMapTrap): SceneMapState {
  const next = cloneSceneMap(map);
  const traps = (next.traps ?? []).filter(
    (t) => t.id !== trap.id && !(t.nodeId === trap.nodeId && t.ownerCastId === trap.ownerCastId)
  );
  next.traps = [...traps, { ...trap, armed: true }];
  return next;
}

/** The armed trap a character steps on in this zone, never their own. */
export function checkTrapTrigger(
  map: SceneMapState,
  nodeId: string,
  castId: string
): SceneMapTrap | undefined {
  return map.traps?.find(
    (trap) => trap.armed && trap.nodeId === nodeId && trap.ownerCastId !== castId
  );
}

/** Springs a trap: it stays on the map but is no longer armed. */
export function springTrap(map: SceneMapState, trapId: string): SceneMapState {
  const next = cloneSceneMap(map);
  next.traps = (next.traps ?? []).map((trap) =>
    trap.id === trapId ? { ...trap, armed: false } : trap
  );
  return next;
}

/**
 * Disarms a trap when the character carries its counter item. The item is
 * consumed. Traps without a counter item cannot be disarmed this way.
 */
export function disarmTrapWithItem(
  map: SceneMapState,
  trapId: string,
  inventory: string[]
): { sceneMap: SceneMapState; inventory: string[]; disarmed: boolean; usedItem?: string } {
  const trap = map.traps?.find((t) => t.id === trapId);
  const counter = trap?.counterItem ? normalizeName(trap.counterItem) : '';
  const index = counter ? inventory.findIndex((item) => normalizeName(item) === counter) : -1;
  if (!trap || !trap.armed || index < 0) {
    return { sceneMap: map, inventory, disarmed: false };
  }
  const usedItem = inventory[index];
  return {
    sceneMap: springTrap(map, trapId),
    inventory: inventory.filter((_, i) => i !== index),
    disarmed: true,
    usedItem,
  };
}

// ---------------------------------------------------------------------------
// Plain-Thai Spatial Anchors (zero token, human-memorable directions)
// ---------------------------------------------------------------------------

export interface NodeSpatialExit {
  nodeId: string;
  label: string;
  direction: string;
  blocked?: boolean;
}

export interface NodeSpatialAnchor {
  nodeLabel: string;
  quadrantLabel: string;
  exits: NodeSpatialExit[];
  summaryLine: string;
}

/**
 * Returns a plain-Thai position label based on the node's grid coordinate
 * relative to the entire map (e.g. "มุมบนซ้าย", "ห้องล่างซ้ายมือ" -> "มุมล่างซ้าย").
 */
export function describeGridQuadrantTh(
  node: SceneMapNode,
  allNodes: SceneMapNode[]
): string {
  if (allNodes.length <= 1) return 'ตรงกลาง';

  let minX = node.gridX;
  let maxX = node.gridX;
  let minY = node.gridY;
  let maxY = node.gridY;
  for (const n of allNodes) {
    if (n.gridX < minX) minX = n.gridX;
    if (n.gridX > maxX) maxX = n.gridX;
    if (n.gridY < minY) minY = n.gridY;
    if (n.gridY > maxY) maxY = n.gridY;
  }

  const spanX = maxX - minX;
  const spanY = maxY - minY;

  const col: 'left' | 'mid' | 'right' =
    spanX === 0
      ? 'mid'
      : node.gridX <= minX + spanX / 3
        ? 'left'
        : node.gridX >= maxX - spanX / 3
          ? 'right'
          : 'mid';

  if (spanY === 0) {
    if (col === 'left') return 'ฝั่งซ้ายสุด';
    if (col === 'right') return 'ฝั่งขวาสุด';
    return 'ตรงกลาง';
  }

  const row: 'top' | 'mid' | 'bottom' =
    spanY === 1
      ? node.gridY === minY
        ? 'top'
        : 'bottom'
      : node.gridY <= minY + spanY / 3
        ? 'top'
        : node.gridY >= maxY - spanY / 3
          ? 'bottom'
          : 'mid';

  if (row === 'top') {
    if (col === 'left') return 'มุมบนซ้าย';
    if (col === 'right') return 'มุมบนขวา';
    return 'ด้านบนกลาง';
  }
  if (row === 'bottom') {
    if (col === 'left') return 'มุมล่างซ้าย';
    if (col === 'right') return 'มุมล่างขวา';
    return 'ด้านล่างกลาง';
  }
  if (col === 'left') return 'แถวกลางซ้าย';
  if (col === 'right') return 'แถวกลางขวา';
  return 'ตรงกลาง';
}

/** Returns a simple plain-Thai directional cue from `from` to `to`. */
export function describeRelativeDirectionTh(
  from: SceneMapNode,
  to: SceneMapNode
): string {
  const dx = to.gridX - from.gridX;
  const dy = to.gridY - from.gridY;

  if (dx === 0 && dy === 0) return 'จุดเดียวกัน';
  if (dy === 0) return dx > 0 ? 'ทางขวา' : 'ทางซ้าย';
  if (dx === 0) return dy > 0 ? 'ด้านล่าง' : 'ด้านบน';
  if (dy > 0 && dx > 0) return 'เฉียงล่างขวา';
  if (dy > 0 && dx < 0) return 'เฉียงล่างซ้าย';
  if (dy < 0 && dx > 0) return 'เฉียงบนขวา';
  return 'เฉียงบนซ้าย';
}

/**
 * Builds a concise plain-Thai spatial anchor for a given node (or currentNodeId)
 * so both the AI Director and the UI speak in the same easy-to-remember directions.
 */
export function describeNodeSpatialAnchor(
  sceneMap: SceneMapState,
  nodeId?: string
): NodeSpatialAnchor | null {
  const targetId = nodeId ?? sceneMap.currentNodeId;
  const node = sceneMap.nodes.find((n) => n.id === targetId);
  if (!node) return null;

  const quadrantLabel = describeGridQuadrantTh(node, sceneMap.nodes);
  const seen = new Set<string>();
  const exits: NodeSpatialExit[] = [];

  for (const edge of sceneMap.edges) {
    let neighborId: string | null = null;
    if (edge.from === node.id) neighborId = edge.to;
    else if (edge.to === node.id) neighborId = edge.from;
    if (!neighborId || seen.has(neighborId)) continue;
    const neighbor = sceneMap.nodes.find((n) => n.id === neighborId);
    if (!neighbor) continue;
    seen.add(neighborId);
    exits.push({
      nodeId: neighbor.id,
      label: neighbor.label,
      direction: describeRelativeDirectionTh(node, neighbor),
      ...(edge.blocked ? { blocked: true } : {}),
    });
  }

  const openExits = exits.filter((e) => !e.blocked);
  const exitText =
    openExits.length > 0
      ? ` · ไปต่อได้: ${openExits.map((e) => `${e.direction} → ${e.label}`).join(', ')}`
      : '';
  const summaryLine = `คุณอยู่ที่ ${node.label} (${quadrantLabel})${exitText}`;

  return {
    nodeLabel: node.label,
    quadrantLabel,
    exits,
    summaryLine,
  };
}
