'use client';

import { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  getAdjacentNodes,
  getSpottedItemsAtNode,
} from '@/lib/story/scene-map';
import type {
  MapNodeKind,
  NpcArchetype,
  SceneMapItem,
  SceneMapNode,
  SceneMapState,
  SceneMapTrap,
  StoryNpc,
  StoryTheme,
  TrapKind,
} from '@/stories/types';

export interface MinimalMinimapProps {
  sceneMap: SceneMapState;
  theme?: StoryTheme;
  questText?: string;
  minutesLeft?: number;
  companionName?: string;
  npcs?: StoryNpc[];
  selfCastId?: string;
  onSelectNode?: (node: SceneMapNode) => void;
  onSelectItem?: (item: SceneMapItem) => void;
  disabled?: boolean;
  defaultExpanded?: boolean;
  embeddedInOverlay?: boolean;
}

const STEP_X = 212;
const STEP_Y = 104;
const PAD_X = 98;
const PAD_Y = 52;
const TILE_W = 168;
const TILE_H = 72;

const KIND_LABELS: Record<MapNodeKind, string> = {
  room: 'ห้อง',
  outdoor: 'กลางแจ้ง',
  landmark: 'จุดเด่น',
  danger: 'เขตอันตราย',
};

const NPC_ARCHETYPE_LABELS: Record<NpcArchetype, string> = {
  trader: 'พ่อค้า',
  informant: 'คนบอกใบ้',
  trickster: 'ตัวหลอก',
};

const TRAP_KIND_LABELS: Record<TrapKind, string> = {
  alarm: 'กับดักเสียง',
  snare: 'กับดักขัง',
  decoy: 'กับดักล่อ',
};

function getTileColors(
  kind: MapNodeKind,
  isCurrent: boolean,
  isVisited: boolean,
  isAdjacentReachable: boolean,
  isThreat: boolean
): { fill: string; stroke: string } {
  if (isCurrent) return { fill: '#1c120a', stroke: '#f97316' };
  if (isThreat || kind === 'danger') {
    return { fill: '#140a0b', stroke: '#991b1b' };
  }
  if (kind === 'outdoor') {
    return {
      fill: '#0b1410',
      stroke: isAdjacentReachable ? '#4ade80' : '#2f5a44',
    };
  }
  if (kind === 'landmark') {
    return {
      fill: '#16120a',
      stroke: isAdjacentReachable ? '#fbbf24' : '#785a28',
    };
  }
  return {
    fill: isVisited ? '#111114' : '#09090b',
    stroke: isAdjacentReachable
      ? '#a1a1aa'
      : isVisited
        ? '#52525b'
        : '#3f3f46',
  };
}

function truncateLabel(label: string, maxLen = 18): string {
  const trimmed = label.trim();
  if (trimmed.length <= maxLen) return trimmed;
  return `${trimmed.slice(0, maxLen - 1)}…`;
}

export function MinimalMinimap({
  sceneMap,
  questText,
  minutesLeft,
  companionName,
  npcs,
  selfCastId,
  onSelectNode,
  onSelectItem,
  disabled = false,
  defaultExpanded,
  embeddedInOverlay = false,
}: MinimalMinimapProps) {
  const [expanded, setExpanded] = useState<boolean>(() => {
    if (embeddedInOverlay) return true;
    if (typeof defaultExpanded === 'boolean') return defaultExpanded;
    if (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function'
    ) {
      return !window.matchMedia('(max-width: 639px)').matches;
    }
    return true;
  });

  const currentNode = sceneMap.nodes.find(
    (node) => node.id === sceneMap.currentNodeId
  );
  const visitedCount = sceneMap.nodes.filter(
    (node) => node.status === 'visited'
  ).length;

  const adjacentNodes = getAdjacentNodes(sceneMap);
  const adjacentNodeIds = new Set(adjacentNodes.map((node) => node.id));
  const spottedItemsAtCurrent = getSpottedItemsAtNode(sceneMap);

  const spottedNodeIds = new Set(
    sceneMap.items
      .filter((item) => item.status === 'spotted')
      .map((item) => item.nodeId)
  );
  const totalItemCount = sceneMap.items.length;
  const collectedItemCount = sceneMap.items.filter(
    (item) => item.status === 'carried' || item.status === 'used'
  ).length;
  const playersByNodeId = new Map<string, string[]>();
  if (sceneMap.playerPositions) {
    for (const [playerName, nodeId] of Object.entries(
      sceneMap.playerPositions
    )) {
      const trimmed = playerName.trim();
      if (!trimmed || !nodeId) continue;
      const list = playersByNodeId.get(nodeId) ?? [];
      list.push(trimmed);
      playersByNodeId.set(nodeId, list);
    }
  }

  const npcsByNodeId = new Map<string, StoryNpc[]>();
  if (npcs) {
    for (const npc of npcs) {
      if (!npc.nodeId) continue;
      const list = npcsByNodeId.get(npc.nodeId) ?? [];
      list.push(npc);
      npcsByNodeId.set(npc.nodeId, list);
    }
  }
  const hasNpcs = Boolean(npcs && npcs.length > 0);

  const ownTrapsByNodeId = new Map<string, SceneMapTrap[]>();
  let hasOwnTraps = false;
  if (selfCastId && sceneMap.traps) {
    for (const trap of sceneMap.traps) {
      if (!trap.armed || trap.ownerCastId !== selfCastId || !trap.nodeId) {
        continue;
      }
      hasOwnTraps = true;
      const list = ownTrapsByNodeId.get(trap.nodeId) ?? [];
      list.push(trap);
      ownTrapsByNodeId.set(trap.nodeId, list);
    }
  }

  const nodeById = new Map(sceneMap.nodes.map((node) => [node.id, node]));
  const nodeNumberById = new Map(
    sceneMap.nodes.map((node, index) => [node.id, index + 1])
  );

  const gridXs = sceneMap.nodes.map((node) => node.gridX);
  const gridYs = sceneMap.nodes.map((node) => node.gridY);
  const minX = gridXs.length > 0 ? Math.min(...gridXs) : 0;
  const maxX = gridXs.length > 0 ? Math.max(...gridXs) : 0;
  const minY = gridYs.length > 0 ? Math.min(...gridYs) : 0;
  const maxY = gridYs.length > 0 ? Math.max(...gridYs) : 0;

  const spanX = (maxX - minX) * STEP_X;
  const spanY = (maxY - minY) * STEP_Y;
  const viewBoxWidth = Math.max(STEP_X, spanX) + PAD_X * 2;
  const viewBoxHeight = Math.max(STEP_Y, spanY) + PAD_Y * 2;
  const centerX = ((minX + maxX) / 2) * STEP_X;
  const centerY = ((minY + maxY) / 2) * STEP_Y;
  const viewBoxX = centerX - viewBoxWidth / 2;
  const viewBoxY = centerY - viewBoxHeight / 2;

  const scoutNoteText = sceneMap.scoutNote?.trim();
  const hasQuickActions =
    adjacentNodes.length > 0 || spottedItemsAtCurrent.length > 0;

  const isExpanded = embeddedInOverlay ? true : expanded;

  return (
    <section
      role="region"
      aria-label="แผนที่ย่อ"
      className={
        embeddedInOverlay
          ? 'flex flex-col gap-3'
          : 'rounded-lg border border-border bg-card/95'
      }
    >
      {embeddedInOverlay ? (
        <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-2">
          <span className="flex min-w-0 items-center gap-2">
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
            />
            <span className="truncate text-sm font-medium text-foreground">
              {currentNode?.label ?? sceneMap.currentNodeId}
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-2">
            {totalItemCount > 0 && (
              <Badge
                variant="muted"
                data-testid="minimap-quest-items-badge"
                className="font-mono text-[11px] tabular-nums"
              >
                ไอเทมเควส {collectedItemCount}/{totalItemCount}
              </Badge>
            )}
            <span className="font-mono text-xs text-muted-foreground tabular-nums">
              สำรวจแล้ว {visitedCount}/{sceneMap.nodes.length}
            </span>
          </span>
        </div>
      ) : (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          aria-label="เปิดหรือปิดแผนที่ย่อ"
          className="flex h-auto min-h-[44px] w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs text-foreground hover:bg-zinc-900"
        >
          <span className="flex min-w-0 items-center gap-2">
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-red-600"
            />
            <span className="truncate text-sm font-medium text-foreground">
              {currentNode?.label ?? sceneMap.currentNodeId}
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-2">
            {totalItemCount > 0 && (
              <Badge
                variant="muted"
                data-testid="minimap-quest-items-badge"
                className="font-mono text-[11px] tabular-nums"
              >
                ไอเทมเควส {collectedItemCount}/{totalItemCount}
              </Badge>
            )}
            <Badge variant="muted" className="font-mono tabular-nums">
              {visitedCount}/{sceneMap.nodes.length}
            </Badge>
            {expanded ? (
              <ChevronUp
                className="h-4 w-4 text-muted-foreground"
                aria-hidden="true"
              />
            ) : (
              <ChevronDown
                className="h-4 w-4 text-muted-foreground"
                aria-hidden="true"
              />
            )}
          </span>
        </Button>
      )}

      {isExpanded && (
        <div
          className={
            embeddedInOverlay
              ? 'flex flex-col gap-3'
              : 'flex flex-col gap-3 border-t border-border p-3'
          }
        >
          {questText && (
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-border bg-zinc-950 px-3 py-2.5 ${
                embeddedInOverlay ? 'text-sm' : 'text-xs sm:text-sm'
              }`}
            >
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <Badge variant="spotlight" className="shrink-0 font-mono">
                  QUEST
                </Badge>
                <span className="text-foreground">{questText}</span>
              </div>
              {typeof minutesLeft === 'number' && minutesLeft > 0 && (
                <span className="shrink-0 font-mono text-muted-foreground tabular-nums">
                  เหลือ {minutesLeft} นาที
                </span>
              )}
            </div>
          )}

          <div
            data-testid="minimap-zone-canvas"
            className="overflow-hidden rounded-[2px] border border-border bg-[#070709] p-3"
            style={{
              backgroundImage:
                'linear-gradient(to right, rgba(255,255,255,0.035) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.035) 1px, transparent 1px)',
              backgroundSize: '24px 24px',
            }}
          >
            <svg
              data-testid="minimap-svg"
              role="img"
              aria-label="แผนผังตำแหน่งและเส้นทางที่เชื่อมต่อ"
              viewBox={`${viewBoxX} ${viewBoxY} ${viewBoxWidth} ${viewBoxHeight}`}
              className={
                embeddedInOverlay
                  ? 'h-64 w-full select-none sm:h-80 lg:h-[380px]'
                  : 'h-48 w-full select-none sm:h-60'
              }
            >
              {/* Edges */}
              {sceneMap.edges.map((edge) => {
                const fromNode = nodeById.get(edge.from);
                const toNode = nodeById.get(edge.to);
                if (!fromNode || !toNode) return null;

                const connectsThreat =
                  sceneMap.threatNodeId !== undefined &&
                  (edge.from === sceneMap.threatNodeId ||
                    edge.to === sceneMap.threatNodeId);
                const x1 = fromNode.gridX * STEP_X;
                const y1 = fromNode.gridY * STEP_Y;
                const x2 = toNode.gridX * STEP_X;
                const y2 = toNode.gridY * STEP_Y;

                return (
                  <line
                    key={`${edge.from}-${edge.to}`}
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={connectsThreat ? '#991b1b' : '#52525b'}
                    strokeWidth={2.5}
                    strokeLinecap="round"
                    strokeDasharray={edge.blocked ? '5 4' : undefined}
                  />
                );
              })}

              {/* Dynamic Zone-Tile Nodes */}
              {sceneMap.nodes.map((node, index) => {
                const nodeNumber = index + 1;
                const cx = node.gridX * STEP_X;
                const cy = node.gridY * STEP_Y;
                const x = cx - TILE_W / 2;
                const y = cy - TILE_H / 2;
                const isCurrent = node.id === sceneMap.currentNodeId;
                const isVisited = node.status === 'visited';
                const isThreat = node.id === sceneMap.threatNodeId;
                const isScout = node.id === sceneMap.scoutNodeId;
                const hasSpottedItem = spottedNodeIds.has(node.id);
                const npcsHere = npcsByNodeId.get(node.id) ?? [];
                const ownTrapsHere = ownTrapsByNodeId.get(node.id) ?? [];
                const playersHere = playersByNodeId.get(node.id) ?? [];
                const isAdjacentReachable =
                  !disabled && adjacentNodeIds.has(node.id);

                const statusMarkers: Array<{
                  key: string;
                  fill: string;
                  r: number;
                }> = [];
                if (isThreat) {
                  statusMarkers.push({ key: 'threat', fill: '#dc2626', r: 3.75 });
                }
                if (isScout) {
                  statusMarkers.push({ key: 'scout', fill: '#f59e0b', r: 3.75 });
                }
                if (hasSpottedItem) {
                  statusMarkers.push({ key: 'item', fill: '#10b981', r: 3.5 });
                }
                if (npcsHere.length > 0) {
                  statusMarkers.push({ key: 'npc', fill: '#38bdf8', r: 3.5 });
                }
                if (ownTrapsHere.length > 0) {
                  statusMarkers.push({ key: 'own-trap', fill: '#a855f7', r: 3.5 });
                }

                const titleParts = [`${nodeNumber}. ${node.label}`];
                if (npcsHere.length > 0) {
                  titleParts.push(
                    `NPC: ${npcsHere.map((n) => `${n.name} (${NPC_ARCHETYPE_LABELS[n.archetype]})`).join(', ')}`
                  );
                }
                if (ownTrapsHere.length > 0) {
                  titleParts.push(
                    `กับดักของคุณ: ${ownTrapsHere.map((t) => TRAP_KIND_LABELS[t.kind]).join(', ')}`
                  );
                }

                const { fill, stroke } = getTileColors(
                  node.kind,
                  isCurrent,
                  isVisited,
                  isAdjacentReachable,
                  isThreat
                );

                return (
                  <g
                    key={node.id}
                    onClick={
                      isAdjacentReachable
                        ? () => onSelectNode?.(node)
                        : undefined
                    }
                    className={
                      isAdjacentReachable ? 'cursor-pointer' : undefined
                    }
                  >
                    <title>{titleParts.join(' · ')}</title>
                    <rect
                      x={x}
                      y={y}
                      width={TILE_W}
                      height={TILE_H}
                      rx={5}
                      fill={fill}
                      stroke={stroke}
                      strokeWidth={isCurrent ? 2.25 : 1.5}
                      strokeDasharray={isCurrent || isVisited ? undefined : '5 3'}
                    />
                    {/* Top-left numbered badge */}
                    <rect
                      x={x + 8}
                      y={y + 8}
                      width={22}
                      height={20}
                      rx={3}
                      fill={isCurrent ? '#f97316' : '#27272a'}
                    />
                    <text
                      x={x + 19}
                      y={y + 22}
                      textAnchor="middle"
                      fontSize={12}
                      fontWeight={700}
                      fill={isCurrent ? '#09090b' : '#ffffff'}
                    >
                      {nodeNumber}
                    </text>
                    {/* Zone kind label */}
                    <text
                      x={x + 36}
                      y={y + 21.5}
                      textAnchor="start"
                      fontSize={10.5}
                      fill="#a1a1aa"
                    >
                      {KIND_LABELS[node.kind]}
                    </text>
                    {/* Status indicators at top-right */}
                    {statusMarkers.map((marker, idx) => (
                      <circle
                        key={marker.key}
                        data-marker={marker.key}
                        cx={x + TILE_W - 12 - idx * 11}
                        cy={y + 18}
                        r={marker.r}
                        fill={marker.fill}
                      />
                    ))}
                    {/* Location name */}
                    <text
                      x={cx}
                      y={y + 44}
                      textAnchor="middle"
                      fontSize={13.5}
                      fontWeight={isCurrent ? 600 : 500}
                      fill={isCurrent ? '#ffffff' : '#e4e4e7'}
                    >
                      {truncateLabel(node.label, 20)}
                    </text>
                    {/* Per-player initial pins (no nested <g> to preserve node group indexing) */}
                    {playersHere.slice(0, 6).map((playerName, pIdx) => {
                      const pinX = x + 16 + pIdx * 18;
                      const pinY = y + 59;
                      return (
                        <circle
                          key={`pin-bg-${playerName}-${pIdx}`}
                          cx={pinX}
                          cy={pinY}
                          r={7}
                          fill="#121216"
                          stroke="#f97316"
                          strokeWidth={1.25}
                        />
                      );
                    })}
                    {playersHere.slice(0, 6).map((playerName, pIdx) => {
                      const pinX = x + 16 + pIdx * 18;
                      const pinY = y + 62.5;
                      const initial = playerName.slice(0, 1).toUpperCase();
                      return (
                        <text
                          key={`pin-txt-${playerName}-${pIdx}`}
                          x={pinX}
                          y={pinY}
                          textAnchor="middle"
                          fontSize={9.5}
                          fontWeight={700}
                          fill="#f97316"
                        >
                          {initial}
                        </text>
                      );
                    })}
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Compact Legend Strip */}
          <div
            aria-label="คำอธิบายสัญลักษณ์แผนที่"
            className="flex flex-wrap items-center gap-x-4 gap-y-1 px-0.5 text-xs text-muted-foreground"
          >
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-full bg-accent"
              />
              ตำแหน่งคุณ
            </span>
            {(companionName?.trim() || sceneMap.scoutNodeId) && (
              <span className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full bg-amber-500"
                />
                {companionName?.trim() || 'ไพม่อน'}
              </span>
            )}
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-full bg-red-600"
              />
              อันตราย
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-full bg-emerald-500"
              />
              ของที่พบ
            </span>
            {hasNpcs && (
              <span className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full bg-sky-400"
                />
                NPC
              </span>
            )}
            {hasOwnTraps && (
              <span className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full bg-purple-500"
                />
                กับดักของคุณ
              </span>
            )}
          </div>

          {scoutNoteText && (
            <p
              title={`${companionName ?? 'ไพม่อน'}: ${scoutNoteText}`}
              className={`line-clamp-2 rounded-md border border-border bg-zinc-950 px-2.5 py-2 leading-relaxed text-muted-foreground ${
                embeddedInOverlay ? 'text-sm' : 'text-xs'
              }`}
            >
              {`${companionName ?? 'ไพม่อน'}: ${scoutNoteText}`}
            </p>
          )}

          {hasQuickActions && (
            <div className="flex flex-wrap items-center gap-2">
              {adjacentNodes.map((node) => {
                const nodeNum = nodeNumberById.get(node.id);
                return (
                  <Button
                    key={node.id}
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={disabled}
                    data-testid={`minimap-move-${node.id}`}
                    aria-label={`เดินไป${node.label}`}
                    onClick={() => onSelectNode?.(node)}
                    className={`min-h-[44px] ${
                      embeddedInOverlay ? 'text-sm' : 'text-xs'
                    }`}
                  >
                    {nodeNum ? `จุด ${nodeNum} · ${node.label}` : node.label}
                  </Button>
                );
              })}
              {spottedItemsAtCurrent.map((item) => (
                <Button
                  key={item.id}
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={disabled}
                  data-testid={`minimap-item-${item.id}`}
                  onClick={() => onSelectItem?.(item)}
                  className="min-h-[44px] border-red-900/50 text-xs text-zinc-200 hover:border-red-700"
                >
                  {`เก็บ: ${item.name}`}
                </Button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
