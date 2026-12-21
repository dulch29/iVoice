'use client';

import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { EndingsProgress } from '@/components/EndingsProgress';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CornerBrackets } from '@/components/ui/game-frame';
import {
  DEFAULT_MENU_BACKGROUND,
  STORY_THEME_LABELS,
  type StorySummary,
} from '@/stories/registry';

export interface StorySelectorProps {
  stories: StorySummary[];
  selectedId: string;
  savedStoryIds?: Set<string>;
  customStoryIds?: Set<string>;
  onSelect: (id: string) => void;
  onHover?: (id: string) => void;
  onDeleteCustomStory?: (id: string) => void;
  hideHeading?: boolean;
  compact?: boolean;
  layout?: 'list' | 'strip';
}

export function StorySelector({
  stories,
  selectedId,
  savedStoryIds,
  customStoryIds,
  onSelect,
  onHover,
  onDeleteCustomStory,
  hideHeading = false,
  compact = false,
  layout = 'list',
}: StorySelectorProps) {
  // First tap arms the delete button; a second tap within 4s actually deletes
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  useEffect(() => {
    if (!confirmingId) return;
    const timer = setTimeout(() => setConfirmingId(null), 4000);
    return () => clearTimeout(timer);
  }, [confirmingId]);

  const isStrip = layout === 'strip';

  return (
    <div
      role="radiogroup"
      aria-label="เลือกเรื่องราว"
      className={
        isStrip
          ? 'flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 py-1.5 lg:grid lg:grid-cols-5 lg:overflow-visible'
          : 'flex flex-col gap-2'
      }
    >
      {!hideHeading && !isStrip && (
        <span className="text-xs text-muted-foreground">เลือกเรื่องราว</span>
      )}
      {stories.map((story) => {
        const selected = story.id === selectedId;
        const hasSave = Boolean(savedStoryIds?.has(story.id));
        const isCustom = Boolean(customStoryIds?.has(story.id));
        const themeLabel = story.theme ? STORY_THEME_LABELS[story.theme] : null;
        const deleteButton =
          isCustom && onDeleteCustomStory ? (
            confirmingId === story.id ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setConfirmingId(null);
                  onDeleteCustomStory(story.id);
                }}
                aria-label={`ยืนยันลบตอน ${story.title}`}
                className={`min-h-[44px] shrink-0 border border-red-900/70 bg-[#060607]/90 text-xs text-red-400 hover:text-red-300 ${
                  isStrip ? 'px-2' : 'self-center'
                }`}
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
                className={`min-h-[44px] min-w-[44px] shrink-0 text-muted-foreground hover:text-red-400 ${
                  isStrip ? 'bg-[#060607]/75' : 'self-center'
                }`}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </Button>
            )
          ) : null;

        if (isStrip) {
          const coverUrl = story.backgroundImage || DEFAULT_MENU_BACKGROUND;
          return (
            <div
              key={story.id}
              className="relative w-[164px] shrink-0 snap-start sm:w-[196px] lg:w-auto"
            >
              <button
                type="button"
                role="radio"
                aria-checked={selected}
                onMouseEnter={() => onHover?.(story.id)}
                onFocus={() => onHover?.(story.id)}
                onClick={() => onSelect(story.id)}
                className={`group relative block aspect-[16/9] min-h-[44px] w-full cursor-pointer overflow-hidden rounded-[2px] bg-[#0E0E10] text-left transition-[transform,opacity,border-color] duration-150 [transition-timing-function:var(--ease-out)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
                  selected
                    ? 'z-10 scale-[1.03] border-2 border-accent opacity-100'
                    : 'border border-border/80 opacity-75 hover:scale-[1.02] hover:border-foreground/50 hover:opacity-100'
                }`}
              >
                {selected && <CornerBrackets size="sm" />}
                <span
                  aria-hidden="true"
                  className="absolute inset-0 bg-cover bg-center"
                  style={{ backgroundImage: `url('${coverUrl}')` }}
                />
                <span
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-[#060607]/95 via-[#060607]/45 via-50% to-transparent"
                />
                {hasSave && (
                  <Badge
                    variant="spotlight"
                    className="absolute left-2 top-2"
                  >
                    เล่นต่อ
                  </Badge>
                )}
                <span className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 p-2.5">
                  <span className="min-w-0 truncate text-xs font-medium leading-snug text-foreground sm:text-sm">
                    {story.title}
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    <EndingsProgress
                      compact
                      storyId={story.id}
                      endingIds={story.endingIds}
                    />
                  </span>
                </span>
              </button>
              {deleteButton && (
                <div className="absolute right-1 top-1 z-10">{deleteButton}</div>
              )}
            </div>
          );
        }

        return (
          <div key={story.id} className="flex items-stretch gap-2">
            <button
              type="button"
              role="radio"
              aria-checked={selected}
              onMouseEnter={() => onHover?.(story.id)}
              onFocus={() => onHover?.(story.id)}
              onClick={() => onSelect(story.id)}
              className={`min-h-[44px] min-w-0 flex-1 cursor-pointer rounded-[2px] border-l-2 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
                compact
                  ? selected
                    ? 'border-accent bg-[#0E0E10]/70 px-3 py-2.5 text-foreground'
                    : 'border-transparent px-3 py-2.5 text-muted-foreground/85 hover:border-foreground/30 hover:text-foreground'
                  : selected
                    ? 'border-accent bg-[#141418] py-2.5 pl-3 pr-2.5 text-foreground'
                    : 'border-border/70 py-2.5 pl-3 pr-2.5 text-muted-foreground hover:border-foreground/30 hover:bg-[#0E0E10]/80 hover:text-foreground'
              }`}
            >
              {compact ? (
                <span className="flex items-center justify-between gap-3">
                  <span className="min-w-0 truncate text-sm font-medium leading-snug text-inherit sm:text-base">
                    {story.title}
                  </span>
                  <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                    {hasSave && <Badge variant="spotlight">เล่นต่อ</Badge>}
                    <EndingsProgress
                      compact
                      storyId={story.id}
                      endingIds={story.endingIds}
                    />
                  </span>
                </span>
              ) : (
                <>
                  <span className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-sm font-medium leading-snug text-inherit">
                      {story.title}
                    </span>
                    {hasSave && (
                      <Badge variant="spotlight" className="shrink-0">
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
                </>
              )}
            </button>
            {deleteButton}
          </div>
        );
      })}
    </div>
  );
}
