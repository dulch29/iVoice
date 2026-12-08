'use client';

import { EndingsProgress } from '@/components/EndingsProgress';
import { STORY_THEME_LABELS, type StorySummary } from '@/stories/registry';

export function StorySelector({
  stories,
  selectedId,
  onSelect,
}: {
  stories: StorySummary[];
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  return (
    <div role="radiogroup" aria-label="เลือกตลับเทป" className="flex flex-col gap-2">
      <span className="text-xs text-zinc-600">เลือกตลับเทป</span>
      {stories.map((story) => {
        const selected = story.id === selectedId;
        const themeLabel = story.theme ? STORY_THEME_LABELS[story.theme] : null;
        return (
          <button
            key={story.id}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onSelect(story.id)}
            className={`cursor-pointer border-l py-1.5 pl-3 text-left transition-colors duration-150 ${
              selected
                ? 'border-red-700 text-zinc-100'
                : 'border-zinc-800 text-zinc-500 hover:border-zinc-600 hover:text-zinc-300'
            }`}
          >
            <span className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium">{story.title}</span>
              {themeLabel && (
                <span className="shrink-0 font-mono text-xs text-zinc-500">
                  {themeLabel}
                </span>
              )}
            </span>
            <span className="mt-0.5 flex items-center justify-between gap-3 text-xs text-zinc-500">
              <span className="font-mono">{story.subtitle}</span>
              <EndingsProgress storyId={story.id} endingIds={story.endingIds} />
            </span>
          </button>
        );
      })}
    </div>
  );
}
