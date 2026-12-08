'use client';

import { useEffect, useRef } from 'react';

interface WaveformVisualizerProps {
  getWaveformData: (target: Uint8Array<ArrayBuffer>) => boolean;
  isSpeaking: boolean;
  isListening?: boolean;
  isProcessing?: boolean;
  isTape: boolean;
  tension: number;
}

export function WaveformVisualizer({
  getWaveformData,
  isSpeaking,
  isListening = false,
  isProcessing = false,
  isTape,
  tension,
}: WaveformVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const buffer = new Uint8Array(64);
    let phase = 0;

    const render = () => {
      const width = canvas.width;
      const height = canvas.height;
      ctx.clearRect(0, 0, width, height);

      const midY = height / 2;

      // Subtle 1px baseline hairline
      ctx.strokeStyle = '#18181b';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(width, midY);
      ctx.stroke();

      const hasAudio = isSpeaking ? getWaveformData(buffer) : false;
      const showProcessingWave = isProcessing && !isListening && !isSpeaking;
      const useCrimson =
        isTape || isListening || showProcessingWave || tension >= 75;
      ctx.strokeStyle = useCrimson ? '#b91c1c' : '#a1a1aa';
      ctx.lineWidth = 1.5;

      ctx.beginPath();

      if (isListening) {
        phase += 0.2;
        for (let x = 0; x <= width; x += 4) {
          const env = Math.sin((x / width) * Math.PI);
          const y =
            midY +
            Math.sin(x * 0.055 + phase) * 16 * env +
            Math.cos(x * 0.11 - phase * 1.4) * 7 * env;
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
        phase += 0.025;
        for (let x = 0; x <= width; x += 6) {
          const y = midY + Math.sin(x * 0.02 + phase) * 1.25;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      }

      ctx.stroke();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [getWaveformData, isSpeaking, isListening, isProcessing, isTape, tension]);

  return (
    <div className="w-full py-2">
      <canvas
        ref={canvasRef}
        width={640}
        height={72}
        className="h-16 w-full"
        aria-label="Audio waveform visualizer"
      />
    </div>
  );
}
