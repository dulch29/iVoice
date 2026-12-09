import { describe, expect, it } from 'vitest';
import { CLUBROOM_404_BLUEPRINT } from '@/stories/clubroom-404';
import { applyTurnToGameState, createGameState } from '@/stories/state';
import type { DirectorTurnResponse } from '@/stories/types';

function makeTurn(overrides: Partial<DirectorTurnResponse> = {}): DirectorTurnResponse {
  return {
    clockTime: '00:15',
    currentBeat: 2,
    tensionDelta: 5,
    trustDelta: { mint: 2, knight: -3 },
    newClues: [],
    segments: [
      {
        speaker: 'narrator',
        mood: 'eerie',
        deliveryNote: 'low and measured',
        text: 'The tape hums louder in the dark.',
        spokenText: 'The tape hums louder in the dark.',
        pauseMs: 400,
      },
    ],
    choices: [{ id: 'c1', label: 'Listen closely' }],
    ended: false,
    mode: 'demo',
    ...overrides,
  };
}

describe('createGameState', () => {
  it('initializes crisisCount and whisperCount to 0', () => {
    const state = createGameState(CLUBROOM_404_BLUEPRINT);
    expect(state.crisisCount).toBe(0);
    expect(state.whisperCount).toBe(0);
    expect(state.history.length).toBe(1);
  });
});

describe('applyTurnToGameState', () => {
  it('never exceeds history, summary, or clue caps over 35+ turns and preserves history[0] anchor', () => {
    const initial = createGameState(CLUBROOM_404_BLUEPRINT);
    const openingAnchor = initial.history[0];

    let state = initial;
    for (let i = 1; i <= 40; i++) {
      const longUserSummary = `Turn ${i} player action: ${'a'.repeat(1200)}`;
      const longDirectorText = `Turn ${i} director narration: ${'b'.repeat(1200)}`;
      state = applyTurnToGameState(
        state,
        makeTurn({
          clockTime: `00:${String(i).padStart(2, '0')}`,
          newClues: [`clue-${i}`, `clue-${i}`, `shared-clue`],
          segments: [
            {
              speaker: 'narrator',
              mood: 'tense',
              deliveryNote: 'urgent',
              text: longDirectorText,
              spokenText: longDirectorText,
              pauseMs: 300,
            },
          ],
        }),
        longUserSummary
      );
    }

    expect(state.turnCount).toBe(41);
    expect(state.history.length).toBeLessThanOrEqual(50);
    expect(state.history[0]).toEqual(openingAnchor);
    for (const entry of state.history) {
      expect(entry.summary.length).toBeLessThanOrEqual(800);
    }

    // Latest turn entries should be at the tail of history
    expect(state.history[state.history.length - 1].role).toBe('director');
    expect(state.history[state.history.length - 1].summary).toContain('Turn 40 director narration:');
    expect(state.history[state.history.length - 2].role).toBe('user');
    expect(state.history[state.history.length - 2].summary).toContain('Turn 40 player action:');

    // Clues deduplicated and capped at 40
    expect(state.cluesFound.length).toBe(40);
    expect(new Set(state.cluesFound).size).toBe(state.cluesFound.length);
  });

  it('respects custom cap options', () => {
    let state = createGameState(CLUBROOM_404_BLUEPRINT);
    const anchor = state.history[0];

    for (let i = 1; i <= 10; i++) {
      state = applyTurnToGameState(
        state,
        makeTurn({
          newClues: [`c-${i}`],
          segments: [
            {
              speaker: 'mint',
              mood: 'panic',
              deliveryNote: 'fast',
              text: 'x'.repeat(200),
              spokenText: 'x'.repeat(200),
              pauseMs: 200,
            },
          ],
        }),
        'y'.repeat(200),
        { maxHistory: 6, maxClues: 5, maxSummaryChars: 50 }
      );
    }

    expect(state.history.length).toBe(6);
    expect(state.history[0]).toEqual(anchor);
    for (const entry of state.history.slice(1)) {
      expect(entry.summary.length).toBeLessThanOrEqual(50);
    }
    expect(state.cluesFound.length).toBe(5);
  });

  it('clamps tension and trust between 0 and 100', () => {
    const initial = createGameState(CLUBROOM_404_BLUEPRINT);

    const maxed = applyTurnToGameState(
      initial,
      makeTurn({
        tensionDelta: 999,
        trustDelta: { mint: 500, knight: -500 },
      }),
      'Push hard'
    );
    expect(maxed.tension).toBe(100);
    expect(maxed.trust.mint).toBe(100);
    expect(maxed.trust.knight).toBe(0);

    const floored = applyTurnToGameState(
      maxed,
      makeTurn({
        tensionDelta: -999,
        trustDelta: { mint: -999, knight: 999 },
      }),
      'Calm down'
    );
    expect(floored.tension).toBe(0);
    expect(floored.trust.mint).toBe(0);
    expect(floored.trust.knight).toBe(100);
  });

  it('increments crisisCount and whisperCount when present', () => {
    let state = createGameState(CLUBROOM_404_BLUEPRINT);

    state = applyTurnToGameState(
      state,
      makeTurn({
        crisis: {
          seconds: 12,
          prompt: 'Hold the door!',
          timeoutAction: 'The door bursts open.',
        },
      }),
      'Brace the door'
    );
    expect(state.crisisCount).toBe(1);
    expect(state.whisperCount).toBe(0);

    state = applyTurnToGameState(
      state,
      makeTurn({
        secretWhisper: {
          targetPlayerName: 'Player 1',
          text: 'Mint is hiding a key.',
        },
      }),
      'Look at Mint'
    );
    expect(state.crisisCount).toBe(1);
    expect(state.whisperCount).toBe(1);

    state = applyTurnToGameState(
      state,
      makeTurn({
        crisis: {
          seconds: 10,
          prompt: 'Cut the power!',
          timeoutAction: 'The tape rewinds.',
        },
        secretWhisper: {
          targetPlayerName: 'Player 2',
          text: 'Do not trust Knight.',
        },
      }),
      'Check the breaker'
    );
    expect(state.crisisCount).toBe(2);
    expect(state.whisperCount).toBe(2);
  });

  it('preserves worldState, inkStateJson, and ending fields', () => {
    const initial = createGameState(CLUBROOM_404_BLUEPRINT);
    const updatedWorld = {
      ...initial.worldState,
      location: 'hallway',
      locationLabel: 'Hallway',
      lightsOn: false,
      inventory: ['cassette'],
      activeThreads: ['escape'],
    };

    const mid = applyTurnToGameState(
      initial,
      makeTurn({
        worldState: updatedWorld,
        inkStateJson: '{"inkVersion":21}',
      }),
      'Step outside'
    );
    expect(mid.worldState.location).toBe('hallway');
    expect(mid.inkStateJson).toBe('{"inkVersion":21}');
    expect(mid.ended).toBe(false);

    const final = applyTurnToGameState(
      mid,
      makeTurn({
        ended: true,
        endingId: 'escaped',
        endingTitle: 'Dawn Escape',
        endingSummary: 'You made it out before 01:00.',
      }),
      'Run to the stairs'
    );
    expect(final.worldState.location).toBe('hallway');
    expect(final.inkStateJson).toBe('{"inkVersion":21}');
    expect(final.ended).toBe(true);
    expect(final.endingId).toBe('escaped');
    expect(final.endingTitle).toBe('Dawn Escape');
    expect(final.endingSummary).toBe('You made it out before 01:00.');
  });
});
