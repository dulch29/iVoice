'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { cn } from '@/lib/utils';
import type { MoodType } from '@/stories/types';

export interface TypewriterSubtitleProps {
  text: string;
  isPlaying: boolean;
  mood?: MoodType;
  instant?: boolean;
}

function segmentWords(text: string): string[] {
  if (!text) return [];
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const segmenter = new Intl.Segmenter('th', { granularity: 'word' });
    const parts: string[] = [];
    for (const seg of segmenter.segment(text)) {
      parts.push(seg.segment);
    }
    return parts;
  }
  return text.split(/(\s+)/).filter((part) => part.length > 0);
}

function subscribeReducedMotion(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  mq.addEventListener('change', onStoreChange);
  return () => mq.removeEventListener('change', onStoreChange);
}

function getReducedMotionSnapshot(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function getReducedMotionServerSnapshot(): boolean {
  return false;
}

export function TypewriterSubtitle({
  text,
  isPlaying,
  mood,
  instant = false,
}: TypewriterSubtitleProps) {
  const prefersReducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    getReducedMotionServerSnapshot
  );

  const segments = useMemo(() => segmentWords(text), [text]);
  const [progress, setProgress] = useState<{ text: string; count: number }>({
    text,
    count: 1,
  });

  const showFull = !isPlaying || instant || prefersReducedMotion;

  useEffect(() => {
    if (showFull || segments.length <= 1) return;

    const msPerWord = mood === 'panic' ? 80 : mood === 'whisper' ? 150 : 110;
    const timer = window.setInterval(() => {
      setProgress((prev) => {
        const currentCount = prev.text === text ? prev.count : 1;
        const nextCount = currentCount + 1;
        if (nextCount >= segments.length) {
          window.clearInterval(timer);
          return { text, count: segments.length };
        }
        return { text, count: nextCount };
      });
    }, msPerWord);

    return () => window.clearInterval(timer);
  }, [text, segments.length, showFull, mood]);

  const visibleText = useMemo(() => {
    if (showFull || segments.length <= 1) return text;
    const count =
      progress.text === text
        ? Math.min(segments.length, Math.max(1, progress.count))
        : 1;
    return segments.slice(0, count).join('');
  }, [showFull, segments, text, progress]);

  const moodClass =
    mood === 'whisper'
      ? 'italic text-zinc-200'
      : mood === 'panic'
        ? 'text-zinc-50'
        : 'text-zinc-100';

  return (
    <p className={cn('text-base leading-relaxed', moodClass)}>
      {visibleText}
    </p>
  );
}
