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
  SceneMapItem,
  SceneMapNode,
  SceneMapState,
} from '@/stories/types';

export interface MinimalMinimapProps {
  sceneMap: SceneMapState;
  companionName?: string;
  onSelectNode?: (node: SceneMapNode) => void;
  onSelectItem?: (item: SceneMapItem) => void;
  disabled?: boolean;
  defaultExpanded?: boolean;
  embeddedInOverlay?: boolean;
}

const STEP_X = 76;
const STEP_Y = 58;
const PAD_X = 52;
const PAD_Y = 38;
const NODE_RADIUS = 11;

function truncateLabel(label: string, maxLen = 18): string {
  const trimmed = label.trim();
  if (trimmed.length <= maxLen) return trimmed;
  return `${trimmed.slice(0, maxLen - 1)}…`;
}

export function MinimalMinimap({
  sceneMap,
  companionName,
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

  const nodeById = new Map(sceneMap.nodes.map((node) => [node.id, node]));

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
          <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
            สำรวจแล้ว {visitedCount}/{sceneMap.nodes.length}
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
          <div className="overflow-hidden rounded-[2px] border border-border bg-[#060607] p-2">
            <svg
              data-testid="minimap-svg"
              role="img"
              aria-label="แผนผังตำแหน่งและเส้นทางที่เชื่อมต่อ"
              viewBox={`${viewBoxX} ${viewBoxY} ${viewBoxWidth} ${viewBoxHeight}`}
              className="h-44 w-full select-none sm:h-48 lg:h-56"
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

                return (
                  <line
                    key={`${edge.from}-${edge.to}`}
                    x1={fromNode.gridX * STEP_X}
                    y1={fromNode.gridY * STEP_Y}
                    x2={toNode.gridX * STEP_X}
                    y2={toNode.gridY * STEP_Y}
                    stroke={connectsThreat ? '#991b1b' : '#3f3f46'}
                    strokeWidth={1.75}
                    strokeDasharray={edge.blocked ? '4 3' : undefined}
                  />
                );
              })}

              {/* Nodes */}
              {sceneMap.nodes.map((node) => {
                const cx = node.gridX * STEP_X;
                const cy = node.gridY * STEP_Y;
                const isCurrent = node.id === sceneMap.currentNodeId;
                const isVisited = node.status === 'visited';
                const isThreat = node.id === sceneMap.threatNodeId;
                const isScout = node.id === sceneMap.scoutNodeId;
                const hasSpottedItem = spottedNodeIds.has(node.id);
                const isAdjacentReachable =
                  !disabled && adjacentNodeIds.has(node.id);

                const fill = isCurrent
                  ? '#1f0c0c'
                  : isVisited
                    ? '#18181b'
                    : '#09090b';
                const stroke = isCurrent
                  ? '#b91c1c'
                  : isVisited
                    ? '#71717a'
                    : '#52525b';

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
                    <title>{node.label}</title>
                    <circle
                      cx={cx}
                      cy={cy}
                      r={NODE_RADIUS}
                      fill={fill}
                      stroke={stroke}
                      strokeWidth={isCurrent ? 2.25 : 1.5}
                      strokeDasharray={isCurrent || isVisited ? undefined : '3 2'}
                    />
                    {isCurrent && (
                      <circle cx={cx} cy={cy} r={3.75} fill="#b91c1c" />
                    )}
                    {isThreat && (
                      <circle cx={cx + 9} cy={cy - 9} r={3.25} fill="#dc2626" />
                    )}
                    {isScout && (
                      <circle cx={cx - 9} cy={cy - 9} r={3} fill="#f59e0b" />
                    )}
                    {hasSpottedItem && (
                      <circle cx={cx + 9} cy={cy + 9} r={2.75} fill="#10b981" />
                    )}
                    <text
                      x={cx}
                      y={cy + 23}
                      textAnchor="middle"
                      fontSize={10}
                      fontWeight={isCurrent ? 600 : 400}
                      fill={
                        isCurrent
                          ? '#f4f4f5'
                          : isVisited
                            ? '#d4d4d8'
                            : '#a1a1aa'
                      }
                    >
                      {truncateLabel(node.label)}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Compact Legend Strip */}
          <div
            aria-label="คำอธิบายสัญลักษณ์แผนที่"
            className="flex flex-wrap items-center gap-x-3 gap-y-1 px-0.5 text-[11px] text-muted-foreground"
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
          </div>

          {scoutNoteText && (
            <p
              title={`${companionName ?? 'ไพม่อน'}: ${scoutNoteText}`}
              className="line-clamp-2 rounded-md border border-border bg-zinc-950 px-2 py-1.5 text-xs leading-relaxed text-muted-foreground"
            >
              {`${companionName ?? 'ไพม่อน'}: ${scoutNoteText}`}
            </p>
          )}

          {hasQuickActions && (
            <div className="flex flex-wrap items-center gap-2">
              {adjacentNodes.map((node) => (
                <Button
                  key={node.id}
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={disabled}
                  data-testid={`minimap-move-${node.id}`}
                  aria-label={`เดินไป${node.label}`}
                  onClick={() => onSelectNode?.(node)}
                  className="min-h-[44px] text-xs"
                >
                  {node.label}
                </Button>
              ))}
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
