'use client';

import { useState } from 'react';
import { Headphones } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { StorySelector } from '@/components/StorySelector';
import { useSavedRun, type SavedRun } from '@/lib/storage/progress';
import {
  getStoryById,
  listStorySummaries,
  STORIES,
} from '@/stories/registry';
import type { StoryBlueprint } from '@/stories/types';

const STORY_SUMMARIES = listStorySummaries();

export function StartScreen({
  initialStoryId,
  onNewGame,
  onResume,
}: {
  initialStoryId: string;
  onNewGame: (blueprint: StoryBlueprint) => void;
  onResume: (run: SavedRun, blueprint: StoryBlueprint) => void;
}) {
  const [selectedId, setSelectedId] = useState(initialStoryId);
  const blueprint = getStoryById(selectedId) ?? Object.values(STORIES)[0];
  const savedRun = useSavedRun(blueprint.id);

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6 py-12">
      <section className="flex flex-col gap-6">
        <div className="flex items-center gap-3 font-mono text-xs text-muted-foreground">
          <span className="h-1.5 w-1.5 rounded-full bg-red-700" />
          <span>{blueprint.openingTurn.clockTime} · PROJECT IVOICE</span>
        </div>

        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground md:text-3xl">
            {blueprint.title}
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-zinc-400">
            {blueprint.premise}
          </p>
        </div>

        <div className="flex flex-col gap-5 border-t border-zinc-900 pt-6">
          <StorySelector
            stories={STORY_SUMMARIES}
            selectedId={blueprint.id}
            onSelect={setSelectedId}
          />

          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Headphones className="h-4 w-4 text-zinc-500" aria-hidden="true" />
            <span>ใส่หูฟังและใช้เสียงพูดโต้ตอบได้</span>
          </div>

          {savedRun ? (
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button
                variant="default"
                size="lg"
                className="flex-1"
                onClick={() => onResume(savedRun, blueprint)}
              >
                เล่นต่อ ({savedRun.gameState.clockTime})
              </Button>
              <Button
                variant="secondary"
                size="lg"
                className="flex-1"
                onClick={() => onNewGame(blueprint)}
              >
                เริ่มเรื่องใหม่
              </Button>
            </div>
          ) : (
            <Button variant="default" size="lg" onClick={() => onNewGame(blueprint)}>
              เริ่มฟังเทป
            </Button>
          )}
        </div>
      </section>
    </main>
  );
}
