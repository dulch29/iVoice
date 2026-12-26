'use client';

import { Fragment, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  describeGridQuadrantTh,
  describeRelativeDirectionTh,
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

const STEP_X = 196;
const STEP_Y = 98;
const PAD_X = 94;
const PAD_Y = 44;
const NODE_W = 158;
const NODE_H = 64;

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
  if (isCurrent) return { fill: '#1a130d', stroke: '#f97316' };
  if (isThreat || kind === 'danger') {
    return { fill: '#180b0c', stroke: '#dc2626' };
  }
  return {
    fill: isAdjacentReachable ? '#141418' : isVisited ? '#101014' : '#0c0c0f',
    stroke: isAdjacentReachable
      ? '#71717a'
      : isVisited
        ? '#3f3f46'
        : '#2e2e36',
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
  const currentQuadrant = currentNode
    ? describeGridQuadrantTh(currentNode, sceneMap.nodes)
    : null;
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
          : 'rounded-[4px] border border-border/50 bg-zinc-950/65 px-4 py-1'
      }
    >
      {embeddedInOverlay ? (
        <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-2">
          <span className="flex min-w-0 items-center gap-2 truncate text-sm font-medium text-foreground">
            <span className="truncate">
              {currentNode?.label ?? sceneMap.currentNodeId}
            </span>
            {currentQuadrant && (
              <span className="shrink-0 text-xs font-normal text-muted-foreground">
                ({currentQuadrant})
              </span>
            )}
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
          className="flex h-auto min-h-[44px] w-full items-center justify-between rounded-none px-0 py-2 text-left text-xs text-foreground hover:bg-transparent"
        >
          <span className="flex min-w-0 items-center gap-2 truncate text-sm font-medium text-foreground">
            <span className="truncate">
              {currentNode?.label ?? sceneMap.currentNodeId}
            </span>
            {currentQuadrant && (
              <span className="shrink-0 text-xs font-normal text-muted-foreground">
                ({currentQuadrant})
              </span>
            )}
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
              : 'flex flex-col gap-3 border-t border-border/40 pt-3 pb-3'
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
            className="overflow-hidden bg-transparent py-2"
          >
            <svg
              data-testid="minimap-svg"
              role="img"
              aria-label="แผนผังตำแหน่งและเส้นทางที่เชื่อมต่อ"
              viewBox={`${viewBoxX} ${viewBoxY} ${viewBoxWidth} ${viewBoxHeight}`}
              className={
                embeddedInOverlay
                  ? 'h-72 w-full select-none sm:h-80 lg:h-[400px]'
                  : 'h-60 w-full select-none sm:h-72 lg:h-[310px]'
              }
            >
              {/* Route Vectors */}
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
                const mx = (x1 + x2) / 2;
                const my = (y1 + y2) / 2;

                return (
                  <Fragment key={`${edge.from}-${edge.to}`}>
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={connectsThreat ? '#991b1b' : '#3f3f46'}
                      strokeWidth={1.75}
                      strokeLinecap="round"
                      strokeDasharray={edge.blocked ? '4 4' : undefined}
                    />
                    {!edge.blocked && (
                      <circle
                        cx={mx}
                        cy={my}
                        r={2}
                        fill={connectsThreat ? '#dc2626' : '#71717a'}
                      />
                    )}
                  </Fragment>
                );
              })}

              {/* Tactical Coordinate Beacons */}
              {sceneMap.nodes.map((node, index) => {
                const nodeNumber = index + 1;
                const cx = node.gridX * STEP_X;
                const cy = node.gridY * STEP_Y;
                const isCurrent = node.id === sceneMap.currentNodeId;
                const isVisited = node.status === 'visited';
                const isThreat = node.id === sceneMap.threatNodeId;
                const isScout = node.id === sceneMap.scoutNodeId;
                const isDanger = isThreat || node.kind === 'danger';
                const hasSpottedItem = spottedNodeIds.has(node.id);
                const npcsHere = npcsByNodeId.get(node.id) ?? [];
                const ownTrapsHere = ownTrapsByNodeId.get(node.id) ?? [];
                const playersHere = playersByNodeId.get(node.id) ?? [];
                const isAdjacentReachable =
                  !disabled && adjacentNodeIds.has(node.id);

                const statusMarkers: Array<{
                  key: string;
                  fill: string;
                  stroke?: string;
                  strokeWidth?: number;
                  r: number;
                }> = [];
                if (isThreat) {
                  statusMarkers.push({ key: 'threat', fill: '#dc2626', r: 3.75 });
                }
                if (isScout) {
                  statusMarkers.push({ key: 'scout', fill: '#fde68a', r: 3.75 });
                }
                if (hasSpottedItem) {
                  statusMarkers.push({ key: 'item', fill: '#e4e4e7', r: 3.5 });
                }
                if (npcsHere.length > 0) {
                  statusMarkers.push({
                    key: 'npc',
                    fill: 'none',
                    stroke: '#d4d4d8',
                    strokeWidth: 1.6,
                    r: 3.5,
                  });
                }
                if (ownTrapsHere.length > 0) {
                  statusMarkers.push({
                    key: 'own-trap',
                    fill: 'none',
                    stroke: '#ef4444',
                    strokeWidth: 1.75,
                    r: 3.5,
                  });
                }

                const titleParts = [
                  `${nodeNumber}. ${node.label} (${KIND_LABELS[node.kind]})`,
                ];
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

                const x = cx - NODE_W / 2;
                const y = cy - NODE_H / 2;

                return (
                  <g
                    key={node.id}
                    onClick={
                      isAdjacentReachable
                        ? () => onSelectNode?.(node)
                        : undefined
                    }
                    className={
                      isAdjacentReachable
                        ? 'cursor-pointer transition-opacity hover:opacity-90'
                        : undefined
                    }
                  >
                    <title>{titleParts.join(' · ')}</title>

                    {/* Clean Interactive Zone Card */}
                    <rect
                      x={x}
                      y={y}
                      width={NODE_W}
                      height={NODE_H}
                      rx={4}
                      fill={fill}
                      stroke={stroke}
                      strokeWidth={isCurrent ? 2 : isAdjacentReachable || isDanger ? 1.5 : 1.25}
                      strokeDasharray={isCurrent || isVisited || isAdjacentReachable || isDanger ? undefined : '4 3'}
                    />

                    {/* Top-left Number Pill */}
                    <rect
                      x={x + 10}
                      y={y + 9}
                      width={20}
                      height={18}
                      rx={2}
                      fill={isCurrent ? '#f97316' : isDanger ? '#7f1d1d' : '#27272a'}
                    />
                    <text
                      x={x + 20}
                      y={y + 22}
                      textAnchor="middle"
                      fontSize={11}
                      fontWeight={700}
                      fill={isCurrent ? '#09090b' : isDanger ? '#fecaca' : '#e4e4e7'}
                    >
                      {nodeNumber}
                    </text>

                    {/* Top-right Status Indicators */}
                    {statusMarkers.map((marker, idx) => (
                      <circle
                        key={marker.key}
                        data-marker={marker.key}
                        cx={x + NODE_W - 13 - idx * 13}
                        cy={y + 18}
                        r={4}
                        fill={marker.fill}
                        stroke={marker.stroke}
                        strokeWidth={marker.strokeWidth}
                      />
                    ))}

                    {/* Large, Scannable Location Name */}
                    <text
                      x={x + 12}
                      y={y + 47}
                      textAnchor="start"
                      fontSize={14}
                      fontWeight={isCurrent ? 600 : 500}
                      fill={isCurrent ? '#f5f4f0' : isAdjacentReachable ? '#e4e4e7' : '#a1a1aa'}
                    >
                      {truncateLabel(node.label, playersHere.length > 0 ? 12 : 17)}
                    </text>

                    {/* Bottom-right Player Initial Chips */}
                    {playersHere.slice(0, 3).map((playerName, pIdx) => {
                      const pinX = x + NODE_W - 14 - pIdx * 17;
                      const pinY = y + NODE_H - 15;
                      return (
                        <circle
                          key={`pin-bg-${playerName}-${pIdx}`}
                          cx={pinX}
                          cy={pinY}
                          r={7.5}
                          fill="#09090b"
                          stroke="#f97316"
                          strokeWidth={1.3}
                        />
                      );
                    })}
                    {playersHere.slice(0, 3).map((playerName, pIdx) => {
                      const pinX = x + NODE_W - 14 - pIdx * 17;
                      const pinY = y + NODE_H - 11.5;
                      const initial =
                        playerName.replace(/^[เแโใไ]+/, '').slice(0, 1).toUpperCase() ||
                        playerName.slice(0, 1).toUpperCase();
                      return (
                        <text
                          key={`pin-txt-${playerName}-${pIdx}`}
                          x={pinX}
                          y={pinY}
                          textAnchor="middle"
                          fontSize={9.5}
                          fontWeight={700}
                          fill="#f5f4f0"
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
                  className="h-2 w-2 rounded-full bg-amber-200"
                />
                {companionName?.trim() || 'ไพม่อน'}
              </span>
            )}
            {Boolean(sceneMap.threatNodeId) && (
              <span className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full bg-red-600"
                />
                อันตราย
              </span>
            )}
            {spottedNodeIds.size > 0 && (
              <span className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full bg-zinc-200"
                />
                ของที่พบ
              </span>
            )}
            {hasNpcs && (
              <span className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full border border-zinc-300"
                />
                NPC
              </span>
            )}
            {hasOwnTraps && (
              <span className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full border border-red-500"
                />
                กับดักของคุณ
              </span>
            )}
          </div>

          {scoutNoteText && (
            <p
              title={`${companionName ?? 'ไพม่อน'}: ${scoutNoteText}`}
              className={`line-clamp-2 rounded-[2px] border border-border bg-zinc-950 px-2.5 py-2 leading-relaxed text-muted-foreground ${
                embeddedInOverlay ? 'text-sm' : 'text-xs'
              }`}
            >
              {`${companionName ?? 'ไพม่อน'}: ${scoutNoteText}`}
            </p>
          )}

          {hasQuickActions && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border/40 pt-2">
              {adjacentNodes.map((node) => {
                const nodeNum = nodeNumberById.get(node.id);
                const direction = currentNode
                  ? describeRelativeDirectionTh(currentNode, node)
                  : null;
                return (
                  <button
                    key={node.id}
                    type="button"
                    disabled={disabled}
                    data-testid={`minimap-move-${node.id}`}
                    aria-label={`เดินไป${node.label}${direction ? ` (${direction})` : ''}`}
                    onClick={() => onSelectNode?.(node)}
                    className={`min-h-[44px] border-b border-border/70 bg-transparent px-1 text-zinc-200 transition-colors hover:border-accent hover:bg-white/[0.03] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-45 ${
                      embeddedInOverlay ? 'text-sm' : 'text-xs'
                    }`}
                  >
                    {direction
                      ? `${direction} → ${node.label}`
                      : nodeNum
                        ? `จุด ${nodeNum} · ${node.label}`
                        : node.label}
                  </button>
                );
              })}
              {spottedItemsAtCurrent.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  disabled={disabled}
                  data-testid={`minimap-item-${item.id}`}
                  onClick={() => onSelectItem?.(item)}
                  className="min-h-[44px] border-b border-accent/60 bg-transparent px-1 text-xs text-accent transition-colors hover:border-accent hover:bg-accent/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {`เก็บ: ${item.name}`}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
