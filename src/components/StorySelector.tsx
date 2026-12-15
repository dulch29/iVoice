'use client';

import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { EndingsProgress } from '@/components/EndingsProgress';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { STORY_THEME_LABELS, type StorySummary } from '@/stories/registry';

export interface StorySelectorProps {
  stories: StorySummary[];
  selectedId: string;
  savedStoryIds?: Set<string>;
  customStoryIds?: Set<string>;
  onSelect: (id: string) => void;
  onHover?: (id: string) => void;
  onDeleteCustomStory?: (id: string) => void;
}

export function StorySelector({
  stories,
  selectedId,
  savedStoryIds,
  customStoryIds,
  onSelect,
  onHover,
  onDeleteCustomStory,
}: StorySelectorProps) {
  // First tap arms the delete button; a second tap within 4s actually deletes
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  useEffect(() => {
    if (!confirmingId) return;
    const timer = setTimeout(() => setConfirmingId(null), 4000);
    return () => clearTimeout(timer);
  }, [confirmingId]);

  return (
    <div
      role="radiogroup"
      aria-label="เลือกตลับเทป"
      className="flex flex-col gap-2"
    >
      <span className="text-xs text-muted-foreground">เลือกตลับเทป</span>
      {stories.map((story) => {
        const selected = story.id === selectedId;
        const hasSave = Boolean(savedStoryIds?.has(story.id));
        const isCustom = Boolean(customStoryIds?.has(story.id));
        const themeLabel = story.theme ? STORY_THEME_LABELS[story.theme] : null;
        return (
          <div key={story.id} className="flex items-stretch gap-2">
            <button
              type="button"
              role="radio"
              aria-checked={selected}
              onMouseEnter={() => onHover?.(story.id)}
              onFocus={() => onHover?.(story.id)}
              onClick={() => onSelect(story.id)}
              className={`min-h-[44px] min-w-0 flex-1 cursor-pointer rounded-r-md border-l-2 py-2 pl-3 pr-2 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
                selected
                  ? 'border-accent bg-zinc-900/60 text-foreground'
                  : 'border-border text-muted-foreground hover:border-zinc-600 hover:bg-zinc-900/30 hover:text-foreground'
              }`}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate text-sm font-medium leading-snug text-inherit">
                  {story.title}
                </span>
                {hasSave && (
                  <Badge variant="crimson" className="shrink-0">
                    เล่นต่อ
                  </Badge>
                )}
              </span>
              <span className="mt-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                {themeLabel ? (
                  <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                    {themeLabel}
                  </span>
                ) : (
                  <span />
                )}
                <EndingsProgress
                  storyId={story.id}
                  endingIds={story.endingIds}
                />
              </span>
              <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono text-xs leading-snug text-muted-foreground/90">
                {story.subtitle.split(' · ').map((part, idx, arr) => (
                  <span key={`${part}-${idx}`} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    <span>{part}</span>
                    {idx < arr.length - 1 && <span aria-hidden="true">·</span>}
                  </span>
                ))}
              </span>
            </button>
            {isCustom &&
              onDeleteCustomStory &&
              (confirmingId === story.id ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setConfirmingId(null);
                    onDeleteCustomStory(story.id);
                  }}
                  aria-label={`ยืนยันลบตอน ${story.title}`}
                  className="min-h-[44px] shrink-0 self-center border border-red-900/70 text-xs text-red-400 hover:text-red-300"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  ยืนยันลบ
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setConfirmingId(story.id)}
                  aria-label={`ลบตอน ${story.title}`}
                  className="min-h-[44px] min-w-[44px] shrink-0 self-center text-muted-foreground hover:text-red-400"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </Button>
              ))}
          </div>
        );
      })}
    </div>
  );
}
