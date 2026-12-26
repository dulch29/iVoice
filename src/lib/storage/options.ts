'use client';

import { useSyncExternalStore } from 'react';

const OPTIONS_KEY = 'ivoice:options:v1';

export type VisualMode = 'audio-only' | 'visual-minimap';

export interface GameOptions {
  masterVolume: number; // 0 to 1
  vhsEffects: boolean;
  defaultDrivingMode: boolean;
  defaultRunningMode: boolean;
  enhancedStt: boolean;
  menuAmbience: boolean;
  visualMode: VisualMode;
  voiceOnlyMode: boolean;
}

const DEFAULT_OPTIONS: GameOptions = {
  masterVolume: 0.88,
  vhsEffects: false,
  defaultDrivingMode: false,
  defaultRunningMode: false,
  enhancedStt: false,
  menuAmbience: true,
  visualMode: 'visual-minimap',
  voiceOnlyMode: false,
};

let cachedRaw: string | null | undefined = undefined;
let cachedOptions: GameOptions = DEFAULT_OPTIONS;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function getGameOptions(): GameOptions {
  if (typeof window === 'undefined') return DEFAULT_OPTIONS;
  try {
    const raw = window.localStorage.getItem(OPTIONS_KEY);
    if (raw === cachedRaw) return cachedOptions;
    cachedRaw = raw;
    if (!raw) {
      cachedOptions = DEFAULT_OPTIONS;
      return cachedOptions;
    }
    const parsed = JSON.parse(raw) as Partial<GameOptions>;
    cachedOptions = {
      masterVolume:
        typeof parsed.masterVolume === 'number' &&
        Number.isFinite(parsed.masterVolume)
          ? Math.max(0, Math.min(1, parsed.masterVolume))
          : DEFAULT_OPTIONS.masterVolume,
      vhsEffects:
        typeof parsed.vhsEffects === 'boolean'
          ? parsed.vhsEffects
          : DEFAULT_OPTIONS.vhsEffects,
      defaultDrivingMode:
        typeof parsed.defaultDrivingMode === 'boolean'
          ? parsed.defaultDrivingMode
          : DEFAULT_OPTIONS.defaultDrivingMode,
      defaultRunningMode:
        typeof parsed.defaultRunningMode === 'boolean'
          ? parsed.defaultRunningMode
          : DEFAULT_OPTIONS.defaultRunningMode,
      enhancedStt:
        typeof parsed.enhancedStt === 'boolean'
          ? parsed.enhancedStt
          : DEFAULT_OPTIONS.enhancedStt,
      menuAmbience:
        typeof parsed.menuAmbience === 'boolean'
          ? parsed.menuAmbience
          : DEFAULT_OPTIONS.menuAmbience,
      visualMode:
        parsed.visualMode === 'audio-only' ||
        parsed.visualMode === 'visual-minimap'
          ? parsed.visualMode
          : DEFAULT_OPTIONS.visualMode,
      voiceOnlyMode:
        typeof parsed.voiceOnlyMode === 'boolean'
          ? parsed.voiceOnlyMode
          : DEFAULT_OPTIONS.voiceOnlyMode,
    };
    return cachedOptions;
  } catch {
    return DEFAULT_OPTIONS;
  }
}

export function updateGameOptions(partial: Partial<GameOptions>): GameOptions {
  const next: GameOptions = {
    ...getGameOptions(),
    ...partial,
  };
  next.masterVolume = Math.max(0, Math.min(1, next.masterVolume));
  if (typeof window !== 'undefined') {
    try {
      const raw = JSON.stringify(next);
      window.localStorage.setItem(OPTIONS_KEY, raw);
      cachedRaw = raw;
      cachedOptions = next;
    } catch {
      cachedOptions = next;
    }
  }
  notify();
  return next;
}

function subscribe(callback: () => void): () => void {
  listeners.add(callback);
  const onStorage = (e: StorageEvent) => {
    if (e.key === OPTIONS_KEY) {
      cachedRaw = undefined;
      callback();
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }
  return () => {
    listeners.delete(callback);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}

export function useGameOptions(): GameOptions {
  return useSyncExternalStore(
    subscribe,
    getGameOptions,
    () => DEFAULT_OPTIONS
  );
}
