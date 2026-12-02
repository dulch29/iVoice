import type { GameState, StoryBlueprint } from './types';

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
    },
    ended: false,
  };
}
