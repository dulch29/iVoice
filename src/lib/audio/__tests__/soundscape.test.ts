// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  computeVoiceMakeupGain,
  HorrorAudioEngine,
} from '@/lib/audio/soundscape';
import type { SfxCue, VoiceDspProfile } from '@/stories/types';

type ParamCall =
  | { method: 'setValueAtTime'; value: number; time: number }
  | { method: 'linearRampToValueAtTime'; value: number; time: number }
  | { method: 'exponentialRampToValueAtTime'; value: number; time: number }
  | { method: 'setTargetAtTime'; target: number; startTime: number; timeConstant: number }
  | { method: 'cancelScheduledValues'; cancelTime: number };

class MockAudioParam {
  public value: number;
  public calls: ParamCall[] = [];

  constructor(initial = 0) {
    this.value = initial;
  }

  setValueAtTime(value: number, time: number) {
    this.value = value;
    this.calls.push({ method: 'setValueAtTime', value, time });
    return this;
  }

  linearRampToValueAtTime(value: number, time: number) {
    this.value = value;
    this.calls.push({ method: 'linearRampToValueAtTime', value, time });
    return this;
  }

  exponentialRampToValueAtTime(value: number, time: number) {
    this.value = value;
    this.calls.push({ method: 'exponentialRampToValueAtTime', value, time });
    return this;
  }

  setTargetAtTime(target: number, startTime: number, timeConstant: number) {
    this.value = target;
    this.calls.push({ method: 'setTargetAtTime', target, startTime, timeConstant });
    return this;
  }

  cancelScheduledValues(cancelTime: number) {
    this.calls.push({ method: 'cancelScheduledValues', cancelTime });
    return this;
  }
}

class MockAudioNode {
  public connections: unknown[] = [];
  public disconnected = false;
  public disconnectedTargets: unknown[] = [];

  connect(dest: unknown) {
    this.connections.push(dest);
    return dest;
  }

  disconnect(dest?: unknown) {
    if (dest !== undefined) {
      this.disconnectedTargets.push(dest);
      this.connections = this.connections.filter((c) => c !== dest);
    } else {
      this.disconnected = true;
      this.connections = [];
    }
  }
}

class MockGainNode extends MockAudioNode {
  public gain = new MockAudioParam(1);
}

class MockBiquadFilterNode extends MockAudioNode {
  public type: BiquadFilterType = 'lowpass';
  public frequency = new MockAudioParam(350);
  public Q = new MockAudioParam(1);
  public gain = new MockAudioParam(0);
}

class MockStereoPannerNode extends MockAudioNode {
  public pan = new MockAudioParam(0);
}

class MockDelayNode extends MockAudioNode {
  public delayTime = new MockAudioParam(0);
}

class MockWaveShaperNode extends MockAudioNode {
  public curve: Float32Array | null = null;
  public oversample: OverSampleType = 'none';
}

class MockDynamicsCompressorNode extends MockAudioNode {
  public threshold = new MockAudioParam(-24);
  public knee = new MockAudioParam(30);
  public ratio = new MockAudioParam(12);
  public attack = new MockAudioParam(0.003);
  public release = new MockAudioParam(0.25);
}

class MockAnalyserNode extends MockAudioNode {
  public fftSize = 2048;
  public smoothingTimeConstant = 0.8;
  getByteTimeDomainData(target: Uint8Array) {
    target.fill(128);
  }
}

class MockAudioBuffer {
  public readonly numberOfChannels: number;
  public readonly length: number;
  public readonly sampleRate: number;
  public readonly duration: number;
  private channels: Float32Array[];

  constructor(numberOfChannels: number, length: number, sampleRate: number) {
    this.numberOfChannels = numberOfChannels;
    this.length = length;
    this.sampleRate = sampleRate;
    this.duration = length / sampleRate;
    this.channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }

  getChannelData(channel: number) {
    return this.channels[channel] ?? this.channels[0];
  }
}

class MockOscillatorNode extends MockAudioNode {
  public type: OscillatorType = 'sine';
  public frequency = new MockAudioParam(440);
  public detune = new MockAudioParam(0);
  public started = false;
  public stopped = false;
  public startTime?: number;
  public stopTime?: number;
  public onended: (() => void) | null = null;

  start(when = 0) {
    this.started = true;
    this.startTime = when;
  }

  stop(when = 0) {
    this.stopped = true;
    this.stopTime = when;
  }
}

class MockAudioBufferSourceNode extends MockAudioNode {
  public buffer: MockAudioBuffer | null = null;
  public loop = false;
  public playbackRate = new MockAudioParam(1);
  public started = false;
  public stopped = false;
  public startTime?: number;
  public stopTime?: number;
  public onended: (() => void) | null = null;

  start(when = 0) {
    this.started = true;
    this.startTime = when;
  }

  stop(when = 0) {
    this.stopped = true;
    this.stopTime = when;
  }

  triggerEnded() {
    this.onended?.();
  }
}

class MockAudioContext {
  public state: AudioContextState | 'interrupted' = 'running';
  public currentTime = 1.0;
  public sampleRate = 44100;
  public destination = new MockAudioNode();

  public gains: MockGainNode[] = [];
  public filters: MockBiquadFilterNode[] = [];
  public panners: MockStereoPannerNode[] = [];
  public delays: MockDelayNode[] = [];
  public compressors: MockDynamicsCompressorNode[] = [];
  public waveShapers: MockWaveShaperNode[] = [];
  public analysers: MockAnalyserNode[] = [];
  public oscillators: MockOscillatorNode[] = [];
  public bufferSources: MockAudioBufferSourceNode[] = [];
  public buffers: MockAudioBuffer[] = [];

  public resumeCalls = 0;
  public closeCalls = 0;
  public resumeImpl: () => Promise<void> = async () => {
    this.state = 'running';
  };
  public decodeImpl: (arr: ArrayBuffer) => Promise<MockAudioBuffer> = async () =>
    new MockAudioBuffer(1, 44100 * 2, 44100);

  resume() {
    this.resumeCalls += 1;
    return this.resumeImpl();
  }

  close() {
    this.closeCalls += 1;
    this.state = 'closed';
    return Promise.resolve();
  }

  createGain() {
    const node = new MockGainNode();
    this.gains.push(node);
    return node;
  }

  createBiquadFilter() {
    const node = new MockBiquadFilterNode();
    this.filters.push(node);
    return node;
  }

  createStereoPanner() {
    const node = new MockStereoPannerNode();
    this.panners.push(node);
    return node;
  }

  createDelay() {
    const node = new MockDelayNode();
    this.delays.push(node);
    return node;
  }

  createWaveShaper() {
    const node = new MockWaveShaperNode();
    this.waveShapers.push(node);
    return node;
  }

  createDynamicsCompressor() {
    const node = new MockDynamicsCompressorNode();
    this.compressors.push(node);
    return node;
  }

  createAnalyser() {
    const node = new MockAnalyserNode();
    this.analysers.push(node);
    return node;
  }

  createOscillator() {
    const node = new MockOscillatorNode();
    this.oscillators.push(node);
    return node;
  }

  createBufferSource() {
    const node = new MockAudioBufferSourceNode();
    this.bufferSources.push(node);
    return node;
  }

  createBuffer(channels: number, length: number, sampleRate: number) {
    const buf = new MockAudioBuffer(channels, length, sampleRate);
    this.buffers.push(buf);
    return buf;
  }

  decodeAudioData(arr: ArrayBuffer) {
    return this.decodeImpl(arr);
  }
}

let activeCtx: MockAudioContext;

function makeAudioBuffer(durationSec = 2.0, sampleRate = 44100) {
  return new MockAudioBuffer(1, Math.round(durationSec * sampleRate), sampleRate);
}

describe('HorrorAudioEngine', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    activeCtx = new MockAudioContext();

    class AudioContextStub {
      constructor() {
        return activeCtx as unknown as AudioContext;
      }
    }
    vi.stubGlobal('AudioContext', AudioContextStub);

    // Default fetch returns 404 so preload falls back cleanly without network calls
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 404,
        arrayBuffer: async () => new ArrayBuffer(0),
      }))
    );

    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe('P0 Master Limiter, iOS Resume & Lifecycle', () => {
    it('inserts a master DynamicsCompressorNode limiter between masterGain and destination', async () => {
      const engine = new HorrorAudioEngine();
      await engine.init();

      expect(activeCtx.compressors.length).toBeGreaterThanOrEqual(1);
      const limiter = activeCtx.compressors[0];
      expect(limiter.threshold.value).toBe(-3);
      expect(limiter.knee.value).toBe(6);
      expect(limiter.ratio.value).toBe(12);
      expect(limiter.attack.value).toBeCloseTo(0.003, 5);
      expect(limiter.release.value).toBeCloseTo(0.15, 5);
      expect(limiter.connections).toContain(activeCtx.destination);

      // masterGain connects to limiter, not directly to destination
      const masterGain = activeCtx.gains[0];
      expect(masterGain.connections).toContain(limiter);
      expect(masterGain.connections).not.toContain(activeCtx.destination);

      engine.dispose();
    });

    it('resumes interrupted AudioContext on iOS/Safari inside init()', async () => {
      activeCtx.state = 'interrupted';
      const engine = new HorrorAudioEngine();
      await engine.init();

      expect(activeCtx.resumeCalls).toBe(1);
      expect(activeCtx.state).toBe('running');
      engine.dispose();
    });

    it('resumeWithTimeout returns false if ctx.resume() hangs past timeout and true when it resolves', async () => {
      activeCtx.state = 'suspended';
      activeCtx.resumeImpl = () => new Promise(() => {}); // hangs forever
      const engine = new HorrorAudioEngine();

      const promise = engine.resumeWithTimeout(500);
      await vi.advanceTimersByTimeAsync(500);
      await expect(promise).resolves.toBe(false);

      // Now allow resume to succeed
      activeCtx.resumeImpl = async () => {
        activeCtx.state = 'running';
      };
      await expect(engine.resumeWithTimeout(500)).resolves.toBe(true);
      engine.dispose();
    });

    it('applies pre-configured ambientProfile and tension automatically inside init()', async () => {
      const fetchMock = vi.fn(async (url: string) => {
        if (url.includes('car_rain_loop.mp3')) {
          return {
            ok: true,
            status: 200,
            arrayBuffer: async () => new ArrayBuffer(16),
          };
        }
        return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
      });
      vi.stubGlobal('fetch', fetchMock);

      const engine = new HorrorAudioEngine();
      engine.setAmbientProfile('car');
      engine.setTension(55);

      await engine.init();
      await vi.advanceTimersByTimeAsync(50);

      expect(fetchMock).toHaveBeenCalledWith('/audio/ambient/car_rain_loop.mp3');
      engine.dispose();
    });

    it('enterMenuMode stops speech/SFX/heartbeat, resets profile to room and tension to 15', async () => {
      const engine = new HorrorAudioEngine();
      await engine.init();
      engine.setAmbientProfile('car');
      engine.setTension(80);
      engine.playSfx('knock');

      engine.enterMenuMode(false);
      await vi.advanceTimersByTimeAsync(150);

      // After resetting tension to 15, advancing time should not trigger heartbeat beats
      const sourcesBefore = activeCtx.oscillators.length;
      await vi.advanceTimersByTimeAsync(4000);
      expect(activeCtx.oscillators.length).toBe(sourcesBefore);

      engine.dispose();
    });
  });

  describe('P0 Speech Cancellation (speechRunId), Overlap Fade & Tape Cleanup', () => {
    it('cancels in-flight playAudioUrl when stopSpeech() is called before fetch finishes', async () => {
      let resolveFetch!: (val: unknown) => void;
      vi.stubGlobal(
        'fetch',
        vi.fn((url: string) => {
          if (url.includes('line1.mp3')) {
            return new Promise((resolve) => {
              resolveFetch = resolve;
            });
          }
          return Promise.resolve({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) });
        })
      );

      const engine = new HorrorAudioEngine();
      await engine.init();
      await vi.advanceTimersByTimeAsync(20);
      const sourcesBefore = activeCtx.bufferSources.length;

      const playPromise = engine.playAudioUrl('/audio/voices/line1.mp3', false, 'mint');
      await Promise.resolve();
      await Promise.resolve();
      engine.stopSpeech();

      resolveFetch({
        ok: true,
        status: 200,
        arrayBuffer: async () => new ArrayBuffer(16),
      });

      const played = await playPromise;
      expect(played).toBe(false);
      expect(activeCtx.bufferSources.length).toBe(sourcesBefore);
      engine.dispose();
    });

    it('prevents zombie overlapping voices when a second playAudioUrl supersedes the first', async () => {
      let resolveFirst!: (val: unknown) => void;
      vi.stubGlobal(
        'fetch',
        vi.fn((url: string) => {
          if (url.includes('slow.mp3')) {
            return new Promise((resolve) => {
              resolveFirst = resolve;
            });
          }
          if (url.includes('fast.mp3')) {
            return Promise.resolve({
              ok: true,
              status: 200,
              arrayBuffer: async () => new ArrayBuffer(16),
            });
          }
          return Promise.resolve({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) });
        })
      );

      const engine = new HorrorAudioEngine();
      await engine.init();
      await vi.advanceTimersByTimeAsync(20);

      const p1 = engine.playAudioUrl('/audio/voices/slow.mp3', false, 'mint');
      await Promise.resolve();
      await Promise.resolve();
      const p2 = engine.playAudioUrl('/audio/voices/fast.mp3', false, 'knight');

      // Let p2 start playing
      await vi.advanceTimersByTimeAsync(10);
      const voiceSources = activeCtx.bufferSources.filter((s) => !s.loop);
      expect(voiceSources.length).toBe(1);

      // Now p1 resolves late — must NOT start a second source
      resolveFirst({
        ok: true,
        status: 200,
        arrayBuffer: async () => new ArrayBuffer(16),
      });
      await expect(p1).resolves.toBe(false);
      expect(activeCtx.bufferSources.filter((s) => !s.loop).length).toBe(1);

      // End p2
      voiceSources[0].triggerEnded();
      await expect(p2).resolves.toBe(true);
      engine.dispose();
    });

    it('fades out previous activeSource linearly over 25ms before starting a new voice and ignores stale onended', async () => {
      const engine = new HorrorAudioEngine();
      await engine.init();

      const p1 = engine.playAudioBase64('AAAA', false, 'mint');
      await vi.advanceTimersByTimeAsync(5);
      const firstSource = activeCtx.bufferSources.find((s) => !s.loop)!;
      expect(firstSource).toBeDefined();

      // Start second voice while first is still active
      const p2 = engine.playAudioBase64('AAAA', false, 'knight');
      await vi.advanceTimersByTimeAsync(5);

      // First voice should have been scheduled to stop after ~25ms fade
      expect(firstSource.stopped).toBe(true);
      expect((firstSource.stopTime ?? 0) - activeCtx.currentTime).toBeCloseTo(0.025, 2);

      // Stale onended from first source must NOT unduck speaking while second voice is playing
      const setSpeakingSpy = vi.spyOn(engine, 'setSpeaking');
      firstSource.triggerEnded();
      expect(setSpeakingSpy).not.toHaveBeenCalledWith(false);

      const secondSource = activeCtx.bufferSources.filter((s) => !s.loop)[1];
      secondSource.triggerEnded();
      await Promise.all([p1, p2]);
      engine.dispose();
    });

    it('disconnects haunted_tape feedback delay loop and ramps shadow/hiss down smoothly on stopSpeech', async () => {
      const engine = new HorrorAudioEngine();
      await engine.init();

      const playPromise = engine.playAudioBase64('AAAA', true, 'tape', {
        dspProfile: 'haunted_tape',
      });
      await vi.advanceTimersByTimeAsync(5);

      expect(activeCtx.delays.length).toBeGreaterThanOrEqual(1);
      const delay = activeCtx.delays[0];
      // Find the echoGain connected back into delay
      const feedbackGain = activeCtx.gains.find((g) => g.connections.includes(delay));
      expect(feedbackGain).toBeDefined();

      engine.stopSpeech();
      await playPromise;

      // Feedback connection must be broken
      expect(
        feedbackGain!.disconnected || feedbackGain!.disconnectedTargets.includes(delay)
      ).toBe(true);
      engine.dispose();
    });
  });

  describe('P0 Active SFX Tracking, Automation Safety, Thinking Loop & Heartbeat', () => {
    it('tracks active SFX sources and stopAllSfx(80) fades and stops them', async () => {
      const engine = new HorrorAudioEngine();
      await engine.init();

      // Play procedural SFX cues
      engine.playSfx('radio_static');
      engine.playSfx('power_out');

      const sfxSourcesBefore = activeCtx.bufferSources.filter((s) => !s.loop);
      expect(sfxSourcesBefore.length).toBeGreaterThanOrEqual(1);

      engine.stopAllSfx(80);
      for (const src of sfxSourcesBefore) {
        expect(src.stopped).toBe(true);
      }
      engine.dispose();
    });

    it('calls cancelScheduledValues and setValueAtTime before setTargetAtTime on gain ramps', async () => {
      const engine = new HorrorAudioEngine();
      await engine.init();

      const masterGain = activeCtx.gains[0];
      masterGain.gain.calls.length = 0;

      engine.setMasterVolume(0.5);
      const methods = masterGain.gain.calls.map((c) => c.method);
      expect(methods).toEqual(['cancelScheduledValues', 'setValueAtTime', 'setTargetAtTime']);
      engine.dispose();
    });

    it('startThinkingLoop never drives gain negative (offset >= depth) and ramps smoothly to silence on stop', async () => {
      const engine = new HorrorAudioEngine();
      await engine.init();

      const gainsBefore = activeCtx.gains.length;
      engine.startThinkingLoop();
      const newGains = activeCtx.gains.slice(gainsBefore);

      // Find the LFO depth gain (connected to an AudioParam, i.e., a MockAudioParam)
      const lfoDepthGain = newGains.find((g) =>
        g.connections.some((c) => c instanceof MockAudioParam)
      );
      expect(lfoDepthGain).toBeDefined();
      const targetParam = lfoDepthGain!.connections.find(
        (c) => c instanceof MockAudioParam
      ) as MockAudioParam;

      // The modulated param's base value must be >= lfoDepthGain.gain.value so gain never goes negative
      expect(targetParam.value).toBeGreaterThanOrEqual(lfoDepthGain!.gain.value);

      engine.stopThinkingLoop();
      engine.dispose();
    });

    it('heartbeat pauses automatically while speaking or listening is true and does not overlap', async () => {
      const engine = new HorrorAudioEngine();
      await engine.init();
      await vi.advanceTimersByTimeAsync(20);

      engine.setTension(85);
      const oscCountStart = activeCtx.oscillators.length;

      // Speaking is true -> heartbeat must NOT fire
      engine.setSpeaking(true);
      await vi.advanceTimersByTimeAsync(4000);
      expect(activeCtx.oscillators.length).toBe(oscCountStart);

      // Speaking false, Listening true -> heartbeat must NOT fire
      engine.setSpeaking(false);
      engine.setListening(true);
      await vi.advanceTimersByTimeAsync(4000);
      expect(activeCtx.oscillators.length).toBe(oscCountStart);

      // Both false -> heartbeat fires!
      engine.setListening(false);
      await vi.advanceTimersByTimeAsync(2500);
      expect(activeCtx.oscillators.length).toBeGreaterThan(oscCountStart);

      engine.dispose();
    });
  });

  describe('Gapless Ambient Looping, Condo Profile & Error Handling', () => {
    it('uses dual-buffer crossfade looping (250ms overlap) for ambient MP3s instead of raw loop=true', async () => {
      activeCtx.decodeImpl = async () => makeAudioBuffer(4.0);
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => {
          if (url.includes('rain_loop.mp3')) {
            return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(16) };
          }
          return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
        })
      );

      const engine = new HorrorAudioEngine();
      await engine.init();
      await vi.advanceTimersByTimeAsync(20);

      const rainSource1 = activeCtx.bufferSources.find((s) => s.buffer?.duration === 4.0);
      expect(rainSource1).toBeDefined();
      expect(rainSource1!.loop).toBe(false);

      // Advance to crossfade boundary (4.0s - 0.25s = 3.75s) -> second overlapping source spawns
      await vi.advanceTimersByTimeAsync(3800);
      const rainSources = activeCtx.bufferSources.filter((s) => s.buffer?.duration === 4.0);
      expect(rainSources.length).toBeGreaterThanOrEqual(2);
      engine.dispose();
    });

    it('crossfades loop edges on procedural buffers to eliminate DC pop', async () => {
      const engine = new HorrorAudioEngine();
      await engine.init();
      await vi.advanceTimersByTimeAsync(20);

      // Procedural rain buffer should have smooth boundary between start and end
      const procBuf = activeCtx.buffers.find((b) => b.length >= 44100 * 2);
      expect(procBuf).toBeDefined();
      const data = procBuf!.getChannelData(0);
      const diff = Math.abs(data[0] - data[data.length - 1]);
      expect(diff).toBeLessThan(0.05);
      engine.dispose();
    });

    it('logs console.warn on loadAudioBuffer failure and allows carRainRequested retry', async () => {
      let attempt = 0;
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => {
          if (url.includes('car_rain_loop.mp3')) {
            attempt += 1;
            if (attempt === 1) {
              throw new Error('Transient network error');
            }
            return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(16) };
          }
          return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
        })
      );

      const engine = new HorrorAudioEngine();
      await engine.init();
      await vi.advanceTimersByTimeAsync(20);

      // First switch to car fails transiently
      engine.setAmbientProfile('car');
      await vi.advanceTimersByTimeAsync(20);
      expect(console.warn).toHaveBeenCalled();

      // Switch back to room and then car again -> should retry fetching car_rain_loop.mp3
      engine.setAmbientProfile('room');
      await vi.advanceTimersByTimeAsync(20);
      engine.setAmbientProfile('car');
      await vi.advanceTimersByTimeAsync(20);

      expect(attempt).toBe(2);
      engine.dispose();
    });

    it('supports condo ambient profile with subtle AC hum + muffled city rain and quiet horror drone', async () => {
      const engine = new HorrorAudioEngine();
      engine.setAmbientProfile('condo');
      await engine.init();
      await vi.advanceTimersByTimeAsync(20);

      // Condo uses low-pass filtered city rain (~550Hz) and subtle AC hum
      const muffledFilter = activeCtx.filters.find(
        (f) => f.type === 'lowpass' && f.frequency.value <= 700 && f.frequency.value >= 350
      );
      expect(muffledFilter).toBeDefined();
      engine.dispose();
    });

    it('setWorldAtmosphere darkens ambient lowpass filter when lightsOn is false', async () => {
      const engine = new HorrorAudioEngine();
      await engine.init();

      engine.setWorldAtmosphere({ lightsOn: false, tension: 70 });
      const darkFilter = activeCtx.filters.find(
        (f) => f.type === 'lowpass' && f.frequency.value <= 1500
      );
      expect(darkFilter).toBeDefined();

      engine.setWorldAtmosphere({ lightsOn: true, tension: 30 });
      const brightFilter = activeCtx.filters.find(
        (f) => f.type === 'lowpass' && f.frequency.value >= 10000
      );
      expect(brightFilter).toBeDefined();
      engine.dispose();
    });
  });

  describe('Emotion (mood), VoiceDspProfile & onPlaybackStart', () => {
    it('room_human uses natural 1.0x playbackRate without destructive -5dB highshelf muffling', async () => {
      const engine = new HorrorAudioEngine();
      await engine.init();

      const onPlaybackStart = vi.fn();
      const filtersBefore = activeCtx.filters.length;
      const p = engine.playAudioBase64('AAAA', false, 'mint', {
        dspProfile: 'room_human',
        mood: 'calm',
        onPlaybackStart,
      });
      await vi.advanceTimersByTimeAsync(5);

      const voiceSrc = activeCtx.bufferSources.find((s) => !s.loop)!;
      expect(voiceSrc.playbackRate.value).toBe(1.0);
      expect(onPlaybackStart).toHaveBeenCalledWith(2000);

      const voiceFilters = activeCtx.filters.slice(filtersBefore);
      const muffledShelf = voiceFilters.find(
        (f) => f.type === 'highshelf' && f.gain.value <= -3
      );
      expect(muffledShelf).toBeUndefined();

      voiceSrc.triggerEnded();
      await p;
      engine.dispose();
    });

    it('implements distinct DSP chains for digital_recorder, car_radio, intercom, phone_call, and haunted_tape', async () => {
      const profiles: VoiceDspProfile[] = [
        'haunted_tape',
        'digital_recorder',
        'car_radio',
        'intercom',
        'phone_call',
      ];

      for (const profile of profiles) {
        const engine = new HorrorAudioEngine();
        await engine.init();
        await vi.advanceTimersByTimeAsync(20);

        const sourcesBefore = activeCtx.bufferSources.length;
        const delaysBefore = activeCtx.delays.length;
        const shapersBefore = activeCtx.waveShapers.length;
        const pannersBefore = activeCtx.panners.length;

        const p = engine.playAudioBase64('AAAA', profile === 'haunted_tape', 'tape', {
          dspProfile: profile,
        });
        await vi.advanceTimersByTimeAsync(5);

        const newSources = activeCtx.bufferSources.slice(sourcesBefore);
        const voiceSrc = newSources[0];
        const panner = activeCtx.panners[pannersBefore];

        if (profile === 'haunted_tape') {
          expect(voiceSrc.playbackRate.value).toBeCloseTo(0.97, 2);
          expect(activeCtx.delays.length).toBeGreaterThan(delaysBefore);
        } else if (profile === 'digital_recorder') {
          expect(voiceSrc.playbackRate.value).toBe(1.0);
          // ZERO ghost double-voice and ZERO hallway delay
          expect(newSources.length).toBe(1);
          expect(activeCtx.delays.length).toBe(delaysBefore);
        } else if (profile === 'car_radio') {
          expect(voiceSrc.playbackRate.value).toBe(1.0);
          expect(panner.pan.value).toBe(0);
          expect(activeCtx.delays.length).toBe(delaysBefore);
          // Includes radio static bed source
          expect(newSources.length).toBeGreaterThanOrEqual(2);
        } else if (profile === 'intercom') {
          expect(voiceSrc.playbackRate.value).toBe(1.0);
          expect(activeCtx.waveShapers.length).toBe(shapersBefore);
        } else if (profile === 'phone_call') {
          expect(voiceSrc.playbackRate.value).toBe(1.0);
          expect(panner.pan.value).toBe(0);
        }

        voiceSrc.triggerEnded();
        await p;
        engine.dispose();
      }
    });

    it('ducks ambient deeper (0.14x) for whisper/revelation and boosts presence for panic', async () => {
      const engine = new HorrorAudioEngine();
      await engine.init();

      const pWhisper = engine.playAudioBase64('AAAA', false, 'mint', {
        dspProfile: 'room_human',
        mood: 'whisper',
      });
      await vi.advanceTimersByTimeAsync(5);
      // ambientGain is gains[3] (masterGain=0, voiceGain=1, sfxGain=2, ambientGain=3)
      const ambientGain = activeCtx.gains[3];
      const whisperLevel = ambientGain.gain.value;
      const whisperSrc = activeCtx.bufferSources.find((s) => !s.loop)!;
      whisperSrc.triggerEnded();
      await pWhisper;

      const filtersBeforePanic = activeCtx.filters.length;
      const pPanic = engine.playAudioBase64('AAAA', false, 'mint', {
        dspProfile: 'room_human',
        mood: 'panic',
      });
      await vi.advanceTimersByTimeAsync(5);
      const panicLevel = ambientGain.gain.value;
      expect(whisperLevel).toBeLessThan(panicLevel);

      const panicPresence = activeCtx.filters
        .slice(filtersBeforePanic)
        .find((f) => f.type === 'peaking' && f.gain.value > 0);
      expect(panicPresence).toBeDefined();

      const panicSrc = activeCtx.bufferSources.filter((s) => !s.loop)[1];
      panicSrc.triggerEnded();
      await pPanic;
      engine.dispose();
    });
  });

  describe('Complete Procedural Foley Fallbacks & Upgraded UI SFX', () => {
    const ALL_CUES: Exclude<SfxCue, 'none'>[] = [
      'door_lock',
      'tape_click',
      'footsteps',
      'knock',
      'power_out',
      'phone_buzz',
      'heartbeat_spike',
      'whisper_sting',
      'radio_static',
      'car_horn_distant',
      'brakes_screech',
      'intercom_buzz',
      'smart_lock_beep',
      'door_creak',
      'gps_chime',
      'flashlight_click',
      'teacup_clink',
      'elevator_ding',
      'ending_sting_dark',
      'ending_sting_relief',
      'crisis_alarm',
      'water_splash',
      'bats_flutter',
      'wood_creak',
      'jungle_wind',
    ];

    it('provides procedural foley fallbacks for ALL 25 SFX cues when buffers are absent', async () => {
      const engine = new HorrorAudioEngine();
      await engine.init();

      for (const cue of ALL_CUES) {
        const oscBefore = activeCtx.oscillators.length;
        const srcBefore = activeCtx.bufferSources.length;

        engine.playSfx(cue);

        const createdNodes =
          activeCtx.oscillators.length - oscBefore + (activeCtx.bufferSources.length - srcBefore);
        expect(createdNodes, `cue "${cue}" should produce procedural audio`).toBeGreaterThan(0);
      }

      engine.dispose();
    });

    it('tracks and cleanly stops water_splash, bats_flutter, wood_creak, and jungle_wind via stopAllSfx', async () => {
      const engine = new HorrorAudioEngine();
      await engine.init();

      const oscBefore = activeCtx.oscillators.length;
      const srcBefore = activeCtx.bufferSources.length;

      engine.playSfx('water_splash');
      engine.playSfx('bats_flutter');
      engine.playSfx('wood_creak');
      engine.playSfx('jungle_wind');

      const newOscs = activeCtx.oscillators.slice(oscBefore);
      const newSrcs = activeCtx.bufferSources.slice(srcBefore);
      expect(newOscs.length).toBeGreaterThanOrEqual(7);
      expect(newSrcs.length).toBeGreaterThanOrEqual(4);

      engine.stopAllSfx(80);
      for (const osc of newOscs) {
        expect(osc.stopped).toBe(true);
      }
      for (const src of newSrcs) {
        expect(src.stopped).toBe(true);
      }
      engine.dispose();
    });

    it('upgrades UI/micro-SFX without bare square-wave beeps', async () => {
      const engine = new HorrorAudioEngine();
      await engine.init();

      const oscBefore = activeCtx.oscillators.length;
      const srcBefore = activeCtx.bufferSources.length;

      engine.playUiClick('hover');
      engine.playUiClick('select');
      engine.playUiClick('back');
      engine.playMicClick('open');
      engine.playMicClick('close');
      engine.playClueChime();
      engine.playReadyChime();
      engine.playCrisisTick(false);
      engine.playCrisisTick(true);

      const newOscs = activeCtx.oscillators.slice(oscBefore);
      const newSrcs = activeCtx.bufferSources.slice(srcBefore);

      // Should use filtered noise bursts (bufferSources) + shaped oscillators, no bare square waves
      expect(newSrcs.length).toBeGreaterThan(0);
      expect(newOscs.every((o) => o.type !== 'square')).toBe(true);
      engine.dispose();
    });
  });

  describe('Browser TTS Fallback', () => {
    it('sets utterance.volume, selects th-TH voice, defers speak() by 20ms, and cancels in safetyTimeout', async () => {
      const spokenUtterances: Array<{
        text: string;
        lang: string;
        volume: number;
        voice: { lang: string; name: string } | null;
        onend: (() => void) | null;
        onerror: (() => void) | null;
      }> = [];

      class MockSpeechSynthesisUtterance {
        public text: string;
        public lang = '';
        public rate = 1;
        public pitch = 1;
        public volume = 1;
        public voice: { lang: string; name: string } | null = null;
        public onend: (() => void) | null = null;
        public onerror: (() => void) | null = null;
        constructor(text: string) {
          this.text = text;
        }
      }
      vi.stubGlobal('SpeechSynthesisUtterance', MockSpeechSynthesisUtterance);

      const thaiVoice = { lang: 'th-TH', name: 'Thai Premium' };
      const cancel = vi.fn();
      const resume = vi.fn();
      const speak = vi.fn((u) => {
        spokenUtterances.push(u);
      });
      const speechSynthesisMock = {
        getVoices: vi.fn(() => [{ lang: 'en-US', name: 'English' }, thaiVoice]),
        cancel,
        resume,
        speak,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      };
      Object.defineProperty(window, 'speechSynthesis', {
        value: speechSynthesisMock,
        configurable: true,
      });

      const engine = new HorrorAudioEngine();
      engine.setMasterVolume(0.62);

      const p = engine.playBrowserTtsFallback('ได้ยินไหม', 'mint', 'tense');
      // Immediately after cancel(), speak() must NOT be called synchronously (deferred 20ms)
      expect(cancel).toHaveBeenCalledTimes(1);
      expect(speak).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(25);
      expect(speak).toHaveBeenCalledTimes(1);
      expect(spokenUtterances[0].volume).toBeCloseTo(0.62, 2);
      expect(spokenUtterances[0].voice).toEqual(thaiVoice);

      // Let safetyTimeout fire without onend -> must call speechSynthesis.cancel()
      await vi.advanceTimersByTimeAsync(5000);
      await p;
      expect(cancel).toHaveBeenCalledTimes(2);
      engine.dispose();
    });
  });

  describe('Condo ambient asset hygiene', () => {
    it('does not fetch unshipped /audio/ambient/condo_night_loop.mp3 (avoids 404)', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        arrayBuffer: async () => new ArrayBuffer(16),
      });
      vi.stubGlobal('fetch', fetchMock);

      const engine = new HorrorAudioEngine();
      engine.setAmbientProfile('condo');
      await engine.init();
      await vi.advanceTimersByTimeAsync(50);

      const fetchedUrls = fetchMock.mock.calls.map((c) => String(c[0]));
      expect(fetchedUrls).not.toContain('/audio/ambient/condo_night_loop.mp3');
      engine.dispose();
    });

    it('supports forest ambient profile procedurally without external forest audio fetches', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        arrayBuffer: async () => new ArrayBuffer(0),
      });
      vi.stubGlobal('fetch', fetchMock);

      const engine = new HorrorAudioEngine();
      engine.setAmbientProfile('forest');
      await engine.init();
      await vi.advanceTimersByTimeAsync(20);

      // Should build soft breeze + cricket shimmer filters without fetching external forest MP3s
      const fetchedUrls = fetchMock.mock.calls.map((c) => String(c[0]));
      expect(fetchedUrls.some((u) => u.includes('forest'))).toBe(false);

      const breezeFilter = activeCtx.filters.find(
        (f) => f.type === 'lowpass' && f.frequency.value >= 350 && f.frequency.value <= 600
      );
      const cricketFilter = activeCtx.filters.find(
        (f) => f.type === 'bandpass' && f.frequency.value >= 3800 && f.frequency.value <= 4500
      );
      expect(breezeFilter).toBeDefined();
      expect(cricketFilter).toBeDefined();

      // Switching away or disposing stops all forest procedural sources
      const forestSources = activeCtx.bufferSources.filter((s) => s.loop);
      expect(forestSources.length).toBeGreaterThanOrEqual(2);
      engine.dispose();
      for (const src of forestSources) {
        expect(src.stopped).toBe(true);
      }
    });
  });

  describe('playPvpStanceCue', () => {
    it('synthesizes distinct instant cues for rush, stealth, and trap and respects muted', async () => {
      const engine = new HorrorAudioEngine();
      await engine.init();

      const beforeSources = activeCtx.bufferSources.length;
      const beforeOsc = activeCtx.oscillators.length;

      engine.playPvpStanceCue('rush');
      expect(activeCtx.bufferSources.length).toBeGreaterThan(beforeSources);
      expect(activeCtx.oscillators.length).toBeGreaterThan(beforeOsc);

      const afterRushSources = activeCtx.bufferSources.length;
      engine.playPvpStanceCue('stealth');
      expect(activeCtx.bufferSources.length).toBeGreaterThan(afterRushSources);

      const afterStealthSources = activeCtx.bufferSources.length;
      const afterStealthOsc = activeCtx.oscillators.length;
      engine.playPvpStanceCue('trap');
      expect(activeCtx.bufferSources.length).toBeGreaterThan(afterStealthSources);
      expect(activeCtx.oscillators.length).toBeGreaterThan(afterStealthOsc);

      const mutedSources = activeCtx.bufferSources.length;
      const mutedOsc = activeCtx.oscillators.length;
      engine.setMuted(true);
      engine.playPvpStanceCue('rush');
      engine.playPvpStanceCue('stealth');
      engine.playPvpStanceCue('trap');
      expect(activeCtx.bufferSources.length).toBe(mutedSources);
      expect(activeCtx.oscillators.length).toBe(mutedOsc);

      engine.dispose();
    });
  });

  describe('playPlayerVoiceEcho', () => {
    it('returns false when muted or blob is too small, and plays decoded echo through DSP when ready', async () => {
      const engine = new HorrorAudioEngine();
      await engine.init();

      const tinyBlob = new Blob([new Uint8Array(10)], { type: 'audio/webm' });
      expect(await engine.playPlayerVoiceEcho(tinyBlob)).toBe(false);

      const validBlob = new Blob([new Uint8Array(256)], { type: 'audio/webm' });
      engine.setMuted(true);
      expect(await engine.playPlayerVoiceEcho(validBlob)).toBe(false);

      engine.setMuted(false);
      const beforeSources = activeCtx.bufferSources.length;
      const played = await engine.playPlayerVoiceEcho(validBlob, 'haunted_tape');
      expect(played).toBe(true);
      expect(activeCtx.bufferSources.length).toBe(beforeSources + 1);

      engine.dispose();
    });
  });

  describe('whisper loudness normalization, runner cues & intercom resume', () => {
    it('boosts quiet whisper buffers safely and guards zero-filled buffers', () => {
      const silentBuf = new MockAudioBuffer(1, 2000, 24000) as unknown as AudioBuffer;
      expect(computeVoiceMakeupGain(silentBuf, 'whisper', 'room_human')).toBe(1.28);
      expect(computeVoiceMakeupGain(silentBuf, 'tense', 'intercom')).toBe(1.25);

      const quietBuf = new MockAudioBuffer(1, 2000, 24000);
      const data = quietBuf.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        data[i] = Math.sin(i * 0.1) * 0.05;
      }
      const boost = computeVoiceMakeupGain(
        quietBuf as unknown as AudioBuffer,
        'whisper',
        'room_human'
      );
      expect(boost).toBeGreaterThan(1.5);
      expect(boost).toBeLessThanOrEqual(1.75);
    });

    it('plays dragging_footsteps background foley asynchronously and cancels pending timers on stopSpeech', async () => {
      vi.useFakeTimers();
      try {
        const engine = new HorrorAudioEngine();
        await engine.init();

        const beforeOsc = activeCtx.oscillators.length;
        const beforeSrc = activeCtx.bufferSources.length;

        engine.playBackgroundFoley('dragging_footsteps', {
          delayMs: 0,
          pan: -0.5,
        });
        expect(activeCtx.oscillators.length).toBeGreaterThan(beforeOsc);
        expect(activeCtx.bufferSources.length).toBeGreaterThan(beforeSrc);

        await vi.advanceTimersByTimeAsync(50);
        const beforeDelayedSrc = activeCtx.bufferSources.length;
        const beforeDelayedOsc = activeCtx.oscillators.length;
        const clearSpy = vi.spyOn(globalThis, 'clearTimeout');
        engine.playBackgroundFoley('metal_door_slam', {
          delayMs: 500,
          pan: 0.4,
        });
        engine.stopSpeech();
        expect(clearSpy).toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(700);
        expect(activeCtx.oscillators.length).toBe(beforeDelayedOsc);
        expect(activeCtx.bufferSources.length).toBe(beforeDelayedSrc);

        engine.dispose();
      } finally {
        vi.useRealTimers();
      }
    });

    it('synthesizes distinct playRunnerCue tones and respects muted', async () => {
      const engine = new HorrorAudioEngine();
      await engine.init();

      const beforeOsc = activeCtx.oscillators.length;
      engine.playRunnerCue('listen');
      engine.playRunnerCue('sprint');
      engine.playRunnerCue('reward');
      expect(activeCtx.oscillators.length).toBeGreaterThan(beforeOsc + 5);

      const mutedOsc = activeCtx.oscillators.length;
      engine.setMuted(true);
      engine.playRunnerCue('listen');
      engine.playRunnerCue('sprint');
      engine.playRunnerCue('reward');
      expect(activeCtx.oscillators.length).toBe(mutedOsc);

      engine.dispose();
    });

    it('synthesizes instant playMicroReaction audio across all kinds and respects muted', async () => {
      const engine = new HorrorAudioEngine();
      await engine.init();

      const beforeOsc = activeCtx.oscillators.length;
      const beforeSrc = activeCtx.bufferSources.length;
      engine.playMicroReaction('physical_rush', 0);
      engine.playMicroReaction('stealth_inspect', 0);
      engine.playMicroReaction('intercom_talk', 0);
      engine.playMicroReaction('urgent_panic', 0);
      engine.playMicroReaction('casual_banter', 0);
      engine.playMicroReaction('tense_default', 1);
      expect(activeCtx.oscillators.length).toBeGreaterThan(beforeOsc);
      expect(activeCtx.bufferSources.length).toBeGreaterThan(beforeSrc);

      const mutedOsc = activeCtx.oscillators.length;
      const mutedSrc = activeCtx.bufferSources.length;
      engine.setMuted(true);
      engine.playMicroReaction('physical_rush', 0);
      engine.playMicroReaction('tense_default', 2);
      expect(activeCtx.oscillators.length).toBe(mutedOsc);
      expect(activeCtx.bufferSources.length).toBe(mutedSrc);

      engine.dispose();
    });
  });
});
