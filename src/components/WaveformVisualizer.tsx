'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';

export interface WaveformVisualizerProps {
  getWaveformData: (target: Uint8Array<ArrayBuffer>) => boolean;
  isSpeaking: boolean;
  isListening?: boolean;
  isProcessing?: boolean;
  isBuffering?: boolean;
  micLevel?: number;
  isTape: boolean;
  tension: number;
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

const LOGICAL_WIDTH = 640;
const LOGICAL_HEIGHT = 72;

export function WaveformVisualizer({
  getWaveformData,
  isSpeaking,
  isListening = false,
  isProcessing = false,
  isBuffering = false,
  micLevel,
  isTape,
  tension,
}: WaveformVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const micLevelRef = useRef<number | undefined>(micLevel);
  const prefersReducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    getReducedMotionServerSnapshot
  );

  useEffect(() => {
    micLevelRef.current = micLevel;
  }, [micLevel]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr =
      typeof window !== 'undefined'
        ? Math.min(window.devicePixelRatio || 1, 2)
        : 1;
    const width = Math.max(1, Math.round(canvas.clientWidth || LOGICAL_WIDTH));
    const height = Math.max(1, Math.round(canvas.clientHeight || LOGICAL_HEIGHT));

    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const midY = height / 2;
    const showProcessingWave =
      (isProcessing || isBuffering) && !isListening && !isSpeaking;
    const useCrimson =
      isTape || isListening || showProcessingWave || tension >= 75;
    const strokeColor = useCrimson ? '#b91c1c' : '#a1a1aa';

    // Reduced motion: render clean static subtle bars once without 60fps loop
    if (prefersReducedMotion) {
      ctx.clearRect(0, 0, width, height);
      ctx.strokeStyle = '#18181b';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(width, midY);
      ctx.stroke();

      const barCount = 32;
      const spacing = width / barCount;
      const activeAmp = isListening
        ? 4 + Math.max(0, Math.min(1, micLevelRef.current ?? 0.5)) * 16
        : isBuffering
          ? 2
          : isSpeaking
            ? 12
            : isProcessing
              ? 6
              : 2;

      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < barCount; i++) {
        const x = (i + 0.5) * spacing;
        const env = Math.sin(((i + 0.5) / barCount) * Math.PI);
        const h = Math.max(1.5, activeAmp * env);
        ctx.moveTo(x, midY - h);
        ctx.lineTo(x, midY + h);
      }
      ctx.stroke();
      return;
    }

    let rafId = 0;
    const buffer = new Uint8Array(64);
    let phase = 0;

    const render = () => {
      ctx.clearRect(0, 0, width, height);

      // Subtle 1px baseline hairline
      ctx.strokeStyle = '#18181b';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(width, midY);
      ctx.stroke();

      const hasAudio = isSpeaking && !isBuffering ? getWaveformData(buffer) : false;
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 1.5;

      ctx.beginPath();

      if (isListening) {
        phase += 0.2;
        const hasRealLevel =
          typeof micLevelRef.current === 'number' &&
          Number.isFinite(micLevelRef.current);
        const level = hasRealLevel
          ? Math.max(0, Math.min(1, micLevelRef.current as number))
          : 0.65;
        const primaryAmp = 3 + level * 20;
        const secondaryAmp = 1.5 + level * 8;
        for (let x = 0; x <= width; x += 4) {
          const env = Math.sin((x / width) * Math.PI);
          const y =
            midY +
            Math.sin(x * 0.055 + phase) * primaryAmp * env +
            Math.cos(x * 0.11 - phase * 1.4) * secondaryAmp * env;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      } else if (isBuffering) {
        // Calm standby line during audio buffering (never fake speech waves)
        phase += 0.035;
        for (let x = 0; x <= width; x += 6) {
          const env = Math.sin((x / width) * Math.PI);
          const y = midY + Math.sin(x * 0.025 + phase) * 2 * env;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      } else if (hasAudio) {
        let maxDeviation = 0;
        for (let i = 0; i < buffer.length; i++) {
          const dev = Math.abs(buffer[i] - 128);
          if (dev > maxDeviation) maxDeviation = dev;
        }

        if (maxDeviation < 2) {
          phase += 0.16;
          for (let x = 0; x <= width; x += 4) {
            const env = Math.sin((x / width) * Math.PI);
            const y =
              midY +
              Math.sin(x * 0.045 + phase) * 14 * env +
              Math.cos(x * 0.09 - phase * 1.3) * 6 * env;
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
        } else {
          const slice = width / buffer.length;
          for (let i = 0; i < buffer.length; i++) {
            const v = (buffer[i] - 128) / 128;
            const y = midY + v * (height * 0.42);
            const x = i * slice;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
        }
      } else if (showProcessingWave) {
        phase += 0.11;
        for (let x = 0; x <= width; x += 4) {
          const env = Math.sin((x / width) * Math.PI);
          const y =
            midY +
            Math.sin(x * 0.04 + phase) * 8 * env +
            Math.sin(x * 0.13 - phase * 1.7) * 2.5 * env +
            Math.cos(x * 0.085 + phase * 2.3) * 1.5 * env;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      } else {
        // Subtle organic analog room-tone noise floor so idle channel feels alive
        phase += 0.032;
        const idleAmp = tension >= 60 ? 2.6 : 1.9;
        for (let x = 0; x <= width; x += 5) {
          const env = 0.25 + 0.75 * Math.sin((x / width) * Math.PI);
          const y =
            midY +
            Math.sin(x * 0.028 + phase) * idleAmp * env +
            Math.cos(x * 0.073 - phase * 1.4) * (idleAmp * 0.45) * env;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      }

      ctx.stroke();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [
    getWaveformData,
    isSpeaking,
    isListening,
    isProcessing,
    isBuffering,
    isTape,
    tension,
    prefersReducedMotion,
  ]);

  return (
    <div className="w-full py-1">
      <canvas
        ref={canvasRef}
        width={LOGICAL_WIDTH}
        height={LOGICAL_HEIGHT}
        className="h-12 w-full sm:h-14"
        aria-label="กราฟคลื่นเสียง"
      />
    </div>
  );
}
