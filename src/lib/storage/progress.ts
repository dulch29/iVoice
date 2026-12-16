import { useMemo, useSyncExternalStore } from 'react';
import type {
  DirectorTurnResponse,
  GameState,
  StoryBlueprint,
} from '@/stories/types';

const SAVE_VERSION = 1;
const MAX_SAVED_TRANSCRIPT = 40;
const MAX_CUSTOM_STORIES = 10;
const CHANGE_EVENT = 'ivoice:progress-change';
const CUSTOM_STORIES_KEY = 'ivoice:custom-stories';

export interface TranscriptItem {
  id: string;
  speakerLabel: string;
  text: string;
  isPlayer?: boolean;
}

export interface SavedRun {
  version: number;
  savedAt: number;
  gameState: GameState;
  currentTurn: DirectorTurnResponse;
  transcript: TranscriptItem[];
}

const saveKey = (storyId: string) => `ivoice:save:${storyId}`;
const endingsKey = (storyId: string) => `ivoice:endings:${storyId}`;
const memoryKey = (storyId: string) => `ivoice:memory:${storyId}`;
const MAX_RUN_MEMORY_LENGTH = 240;

function readRaw(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeRaw(key: string, value: string | null): void {
  if (typeof window === 'undefined') return;
  if (readRaw(key) === value) return;
  try {
    if (value === null) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, value);
    }
  } catch {
    return;
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribeProgress(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

function parseSavedRun(raw: string | null, storyId: string): SavedRun | null {
  if (!raw) return null;
  try {
    const run = JSON.parse(raw) as Partial<SavedRun> | null;
    if (
      !run ||
      run.version !== SAVE_VERSION ||
      !run.gameState ||
      run.gameState.storyId !== storyId ||
      run.gameState.ended ||
      typeof run.gameState.clockTime !== 'string' ||
      !run.gameState.worldState ||
      !run.currentTurn ||
      !Array.isArray(run.currentTurn.segments) ||
      !Array.isArray(run.currentTurn.choices) ||
      !Array.isArray(run.transcript)
    ) {
      return null;
    }
    return run as SavedRun;
  } catch {
    return null;
  }
}

function parseEndingIds(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const ids = JSON.parse(raw) as unknown;
    return Array.isArray(ids)
      ? ids.filter((id): id is string => typeof id === 'string')
      : [];
  } catch {
    return [];
  }
}

export function saveRun(
  gameState: GameState,
  currentTurn: DirectorTurnResponse,
  transcript: TranscriptItem[]
): void {
  const run: SavedRun = {
    version: SAVE_VERSION,
    savedAt: Date.now(),
    gameState,
    currentTurn,
    transcript: transcript.slice(-MAX_SAVED_TRANSCRIPT),
  };
  writeRaw(saveKey(gameState.storyId), JSON.stringify(run));
}

export function clearSavedRun(storyId: string): void {
  writeRaw(saveKey(storyId), null);
}

export function unlockEnding(storyId: string, endingId: string): void {
  const ids = parseEndingIds(readRaw(endingsKey(storyId)));
  if (ids.includes(endingId)) return;
  writeRaw(endingsKey(storyId), JSON.stringify([...ids, endingId]));
}

export function saveLastRunMemory(storyId: string, summary: string): void {
  const cleaned = summary.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_RUN_MEMORY_LENGTH);
  if (!cleaned) return;
  writeRaw(memoryKey(storyId), cleaned);
}

export function getLastRunMemory(storyId: string): string | null {
  const raw = readRaw(memoryKey(storyId));
  if (!raw) return null;
  const cleaned = raw.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_RUN_MEMORY_LENGTH);
  return cleaned || null;
}

export function useSavedRun(storyId: string): SavedRun | null {
  const raw = useSyncExternalStore(
    subscribeProgress,
    () => readRaw(saveKey(storyId)),
    () => null
  );
  return useMemo(() => parseSavedRun(raw, storyId), [raw, storyId]);
}

export function useSavedStoryIds(storyIds: string[]): Set<string> {
  const keyList = storyIds.join('|');
  const snapshot = useSyncExternalStore(
    subscribeProgress,
    () => {
      const saved: string[] = [];
      for (const id of storyIds) {
        if (parseSavedRun(readRaw(saveKey(id)), id)) {
          saved.push(id);
        }
      }
      return saved.join('|');
    },
    () => ''
  );
  return useMemo(
    () => new Set(snapshot ? snapshot.split('|') : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [snapshot, keyList]
  );
}

export function useUnlockedEndingIds(storyId: string): string[] {
  const raw = useSyncExternalStore(
    subscribeProgress,
    () => readRaw(endingsKey(storyId)),
    () => null
  );
  return useMemo(() => parseEndingIds(raw), [raw]);
}

function parseCustomStories(raw: string | null): StoryBlueprint[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter(
          (item): item is StoryBlueprint =>
            Boolean(item) &&
            typeof item === 'object' &&
            typeof (item as StoryBlueprint).id === 'string' &&
            typeof (item as StoryBlueprint).title === 'string'
        )
      : [];
  } catch {
    return [];
  }
}

export function saveCustomStory(blueprint: StoryBlueprint): void {
  const existing = parseCustomStories(readRaw(CUSTOM_STORIES_KEY)).filter(
    (s) => s.id !== blueprint.id
  );
  const next = [blueprint, ...existing].slice(0, MAX_CUSTOM_STORIES);
  writeRaw(CUSTOM_STORIES_KEY, JSON.stringify(next));
}

export function deleteCustomStory(id: string): void {
  const existing = parseCustomStories(readRaw(CUSTOM_STORIES_KEY));
  const next = existing.filter((s) => s.id !== id);
  if (next.length !== existing.length) {
    writeRaw(CUSTOM_STORIES_KEY, JSON.stringify(next));
  }
  clearSavedRun(id);
}

export function getCustomStoryById(id: string): StoryBlueprint | undefined {
  return parseCustomStories(readRaw(CUSTOM_STORIES_KEY)).find(
    (s) => s.id === id
  );
}

export function useCustomStories(): StoryBlueprint[] {
  const raw = useSyncExternalStore(
    subscribeProgress,
    () => readRaw(CUSTOM_STORIES_KEY),
    () => null
  );
  return useMemo(() => parseCustomStories(raw), [raw]);
}
