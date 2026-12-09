'use client';

import { useUnlockedEndingIds } from '@/lib/storage/progress';

export function EndingsProgress({
  storyId,
  endingIds,
}: {
  storyId: string;
  endingIds: string[];
}) {
  const unlockedIds = useUnlockedEndingIds(storyId);
  const unlockedCount = unlockedIds.filter((id) => endingIds.includes(id)).length;

  return (
    <span className="shrink-0 whitespace-nowrap font-mono">
      ปลดล็อก {unlockedCount} / {endingIds.length} แบบ
    </span>
  );
}
