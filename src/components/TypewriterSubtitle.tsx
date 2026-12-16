'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { cn } from '@/lib/utils';
import type { MoodType } from '@/stories/types';

export interface TypewriterSubtitleProps {
  text: string;
  isPlaying: boolean;
  mood?: MoodType;
  instant?: boolean;
  durationMs?: number;
  isAudioActive?: boolean;
  className?: string;
}

// Thai combining marks (mai han-akat, sara i..u, tone marks, thanthakhat, etc.)
const THAI_CLUSTER_RE = /(\s+|[^\s][\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]*)/g;

function segmentThaiFallback(text: string): string[] {
  const clusters = text.match(THAI_CLUSTER_RE);
  if (!clusters || clusters.length === 0) return [text];

  const chunks: string[] = [];
  let current = '';
  let clusterCount = 0;

  for (const cluster of clusters) {
    if (/^\s+$/.test(cluster)) {
      if (current) {
        chunks.push(current);
        current = '';
        clusterCount = 0;
      }
      chunks.push(cluster);
      continue;
    }
    current += cluster;
    clusterCount += 1;
    if (clusterCount >= 3) {
      chunks.push(current);
      current = '';
      clusterCount = 0;
    }
  }
  if (current) chunks.push(current);
  return chunks;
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
  return segmentThaiFallback(text);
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
  durationMs,
  isAudioActive = true,
  className,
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
    if (!isAudioActive || showFull || segments.length <= 1) return;

    const fallbackMs = mood === 'panic' ? 80 : mood === 'whisper' ? 150 : 110;
    const msPerWord =
      typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs > 0
        ? Math.max(25, Math.min(260, Math.floor((durationMs * 0.88) / segments.length)))
        : fallbackMs;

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
  }, [text, segments.length, showFull, mood, durationMs, isAudioActive]);

  const visibleText = useMemo(() => {
    if (!isAudioActive) return '';
    if (showFull || segments.length <= 1) return text;
    const count =
      progress.text === text
        ? Math.min(segments.length, Math.max(1, progress.count))
        : 1;
    return segments.slice(0, count).join('');
  }, [isAudioActive, showFull, segments, text, progress]);

  const moodClass =
    mood === 'whisper'
      ? 'italic text-zinc-200'
      : mood === 'panic'
        ? 'text-zinc-50'
        : 'text-zinc-100';

  if (!isAudioActive) {
    return (
      <p
        aria-live="polite"
        className="text-sm text-muted-foreground"
      >
        กำลังเตรียมเสียง...
      </p>
    );
  }

  return (
    <div className={cn('relative text-base leading-relaxed', moodClass, className)}>
      <p aria-hidden="true" className="invisible select-none">
        {text}
      </p>
      <p aria-hidden="true" className="absolute inset-0">
        {visibleText}
      </p>
      <p aria-live="polite" aria-atomic="true" className="sr-only">
        {text}
      </p>
    </div>
  );
}
