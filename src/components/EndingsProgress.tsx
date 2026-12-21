'use client';

import { useUnlockedEndingIds } from '@/lib/storage/progress';

export function EndingsProgress({
  storyId,
  endingIds,
  compact = false,
}: {
  storyId: string;
  endingIds: string[];
  compact?: boolean;
}) {
  const unlockedIds = useUnlockedEndingIds(storyId);
  const unlockedCount = unlockedIds.filter((id) => endingIds.includes(id)).length;

  return (
    <span
      className="shrink-0 whitespace-nowrap font-mono tabular-nums"
      aria-label={compact ? `ปลดล็อก ${unlockedCount} จาก ${endingIds.length} แบบ` : undefined}
    >
      {compact
        ? `${unlockedCount}/${endingIds.length}`
        : `ปลดล็อก ${unlockedCount} / ${endingIds.length} แบบ`}
    </span>
  );
}
