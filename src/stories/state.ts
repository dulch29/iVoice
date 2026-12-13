import { cloneSceneMap } from '@/lib/story/scene-map';
import type {
  DirectorTurnResponse,
  GameState,
  HistoryEntry,
  StoryBlueprint,
} from './types';

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function truncate(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return text.slice(0, maxChars);
}

export function createGameState(blueprint: StoryBlueprint): GameState {
  const opening = blueprint.openingTurn;
  return {
    storyId: blueprint.id,
    clockTime: opening.clockTime,
    currentBeat: opening.currentBeat,
    turnCount: 1,
    tension: 25,
    trust: { mint: 50, knight: 50 },
    cluesFound: [],
    history: [
      {
        role: 'director',
        summary:
          blueprint.openingSummary ??
          opening.segments.map((segment) => segment.text).join(' '),
      },
    ],
    worldState: {
      ...blueprint.initialWorldState,
      inventory: [...blueprint.initialWorldState.inventory],
      activeThreads: [...blueprint.initialWorldState.activeThreads],
      narrativeFrame: blueprint.initialWorldState.narrativeFrame ?? 'storyline',
      ...(blueprint.initialWorldState.offScript
        ? { offScript: { ...blueprint.initialWorldState.offScript } }
        : {}),
      ...(blueprint.initialWorldState.sceneMap
        ? { sceneMap: cloneSceneMap(blueprint.initialWorldState.sceneMap) }
        : {}),
    },
    crisisCount: 0,
    whisperCount: 0,
    ended: false,
  };
}

export function applyTurnToGameState(
  prev: GameState,
  turn: DirectorTurnResponse,
  playerSummary: string,
  opts?: { maxHistory?: number; maxClues?: number; maxSummaryChars?: number }
): GameState {
  const maxHistory = opts?.maxHistory ?? 50;
  const maxClues = opts?.maxClues ?? 40;
  const maxSummaryChars = opts?.maxSummaryChars ?? 800;

  const tension = clamp(prev.tension + (turn.tensionDelta ?? 0), 0, 100);
  const trust = {
    mint: clamp(prev.trust.mint + (turn.trustDelta?.mint ?? 0), 0, 100),
    knight: clamp(prev.trust.knight + (turn.trustDelta?.knight ?? 0), 0, 100),
  };

  const cluesFound = Array.from(
    new Set([...prev.cluesFound, ...(turn.newClues ?? [])])
  ).slice(0, maxClues);

  const directorSummary = turn.segments.map((segment) => segment.text).join(' ');
  const appendedHistory: HistoryEntry[] = [
    ...prev.history,
    { role: 'user', summary: truncate(playerSummary, maxSummaryChars) },
    { role: 'director', summary: truncate(directorSummary, maxSummaryChars) },
  ];

  let history: HistoryEntry[];
  if (appendedHistory.length <= maxHistory) {
    history = appendedHistory;
  } else if (maxHistory <= 1) {
    history = appendedHistory.slice(0, maxHistory);
  } else {
    history = [
      appendedHistory[0],
      ...appendedHistory.slice(-(maxHistory - 1)),
    ];
  }

  const worldState = turn.worldState
    ? {
        ...turn.worldState,
        inventory: [...turn.worldState.inventory],
        activeThreads: [...turn.worldState.activeThreads],
        ...(turn.worldState.offScript
          ? { offScript: { ...turn.worldState.offScript } }
          : {}),
        ...(turn.worldState.sceneMap
          ? { sceneMap: cloneSceneMap(turn.worldState.sceneMap) }
          : {}),
      }
    : prev.worldState;

  return {
    ...prev,
    clockTime: turn.clockTime,
    currentBeat: turn.currentBeat,
    turnCount: prev.turnCount + 1,
    tension,
    trust,
    cluesFound,
    history,
    worldState,
    inkStateJson: turn.inkStateJson ?? prev.inkStateJson,
    crisisCount: (prev.crisisCount ?? 0) + (turn.crisis ? 1 : 0),
    whisperCount: (prev.whisperCount ?? 0) + (turn.secretWhisper ? 1 : 0),
    ended: turn.ended,
    endingId: turn.endingId ?? prev.endingId,
    endingTitle: turn.endingTitle ?? prev.endingTitle,
    endingSummary: turn.endingSummary ?? prev.endingSummary,
    endingOutcome: turn.endingOutcome ?? prev.endingOutcome,
  };
}
