import { normalizeThaiForTts } from '@/lib/ai/thai-tts-normalize';
import type { BackgroundFoleyCue } from '@/lib/audio/foley-triggers';
import type { MicroReactionKind } from '@/lib/audio/micro-reactions';
import type {
  AmbientProfile,
  MoodType,
  PvpStance,
  SfxCue,
  SpeakerId,
  VoiceDspProfile,
} from '@/stories/types';

export interface VoicePlaybackOptions {
  mood?: MoodType;
  dspProfile?: VoiceDspProfile;
  onPlaybackStart?: (durationMs: number) => void;
}

const SFX_URLS: Partial<Record<Exclude<SfxCue, 'none'>, string>> = {
  door_lock: '/audio/sfx/door_lock.mp3',
  tape_click: '/audio/sfx/tape_click.mp3',
  footsteps: '/audio/sfx/footsteps.mp3',
  knock: '/audio/sfx/knock.mp3',
  power_out: '/audio/sfx/power_out.mp3',
  phone_buzz: '/audio/sfx/phone_buzz.mp3',
  heartbeat_spike: '/audio/sfx/heartbeat_spike.mp3',
  whisper_sting: '/audio/sfx/whisper_sting.mp3',
  radio_static: '/audio/sfx/radio_static.mp3',
  car_horn_distant: '/audio/sfx/car_horn_distant.mp3',
  brakes_screech: '/audio/sfx/brakes_screech.mp3',
  // Forest cues: CC0 recordings from freesound.org (553563, 352899, 590171, 37873)
  water_splash: '/audio/sfx/water_splash.wav',
  bats_flutter: '/audio/sfx/bats_flutter.wav',
  wood_creak: '/audio/sfx/wood_creak.wav',
  jungle_wind: '/audio/sfx/jungle_wind.mp3',
};

const SFX_GAIN_SCALE: Record<Exclude<SfxCue, 'none'>, number> = {
  door_lock: 0.72,
  tape_click: 0.65,
  footsteps: 0.68,
  knock: 0.72,
  power_out: 0.7,
  phone_buzz: 0.65,
  heartbeat_spike: 0.75,
  whisper_sting: 0.58,
  radio_static: 0.5,
  car_horn_distant: 0.6,
  brakes_screech: 0.62,
  intercom_buzz: 0.62,
  smart_lock_beep: 0.6,
  door_creak: 0.68,
  gps_chime: 0.55,
  flashlight_click: 0.68,
  teacup_clink: 0.55,
  elevator_ding: 0.62,
  ending_sting_dark: 0.75,
  ending_sting_relief: 0.7,
  crisis_alarm: 0.66,
  water_splash: 0.62,
  bats_flutter: 0.6,
  wood_creak: 0.65,
  jungle_wind: 0.55,
};

// Keeps Thai voice-over on top: ambience and SFX both sit lower while a voice line plays
const SPEECH_AMBIENT_DUCK = 0.38;
const WHISPER_AMBIENT_DUCK = 0.14;
const SFX_LEVEL = 0.8;
const SFX_LEVEL_DUCKED = 0.5;
const VOICE_FADE_OUT_SEC = 0.025;
const AMBIENT_CROSSFADE_SEC = 0.25;

interface ActiveSfxEntry {
  source: AudioScheduledSourceNode;
  gain: GainNode;
}

interface CrossfadeLoopHandle {
  stop: () => void;
}

function applyLoopEdgeCrossfade(data: Float32Array, crossfadeSamples: number): void {
  const n = Math.min(crossfadeSamples, Math.floor(data.length / 4));
  if (n <= 1) return;
  const tailStart = data.length - n;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    // Blend tail smoothly into start so wrap-around has zero discontinuity
    const blended = data[i] * t + data[tailStart + i] * (1 - t);
    data[i] = blended;
  }
  // Match final sample to sample 0
  data[data.length - 1] = data[0];
}

export function computeVoiceMakeupGain(
  buffer: AudioBuffer,
  mood: MoodType | null,
  dspProfile: VoiceDspProfile
): number {
  const baseline =
    mood === 'whisper' ? 1.28 : dspProfile === 'intercom' ? 1.25 : 1.0;

  let data: Float32Array;
  try {
    data = buffer.getChannelData(0);
  } catch {
    return baseline;
  }
  const len = data.length;
  if (!len) return baseline;

  const step = Math.max(1, Math.floor(len / 4000));
  let peak = 0;
  let sumSq = 0;
  let activeCount = 0;
  for (let i = 0; i < len; i += step) {
    const s = data[i];
    const abs = Math.abs(s);
    if (abs > peak) peak = abs;
    if (abs > 0.004) {
      sumSq += s * s;
      activeCount += 1;
    }
  }

  if (peak === 0 || activeCount === 0) {
    return baseline;
  }

  const activeRms = Math.sqrt(sumSq / activeCount);
  if (!Number.isFinite(activeRms) || activeRms <= 0) {
    return baseline;
  }

  const targetRms =
    mood === 'whisper' ? 0.155 : dspProfile === 'intercom' ? 0.19 : 0.185;
  const rawGain = targetRms / activeRms;
  const clamped = Math.max(0.85, Math.min(1.75, rawGain));
  const peakSafe = 0.95 / peak;
  return Math.max(0.85, Math.min(clamped, peakSafe));
}

/**
 * Client-only Web Audio API soundscape, spatial voice DSP, dynamic ducking,
 * and layered analog foley engine for Project iVoice.
 */
export class HorrorAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private ambientFilter: BiquadFilterNode | null = null;
  private ambientGain: GainNode | null = null;
  private droneGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private voiceGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;

  private sfxBuffers = new Map<string, AudioBuffer>();
  private activeSfx = new Set<ActiveSfxEntry>();
  private pendingFoleyTimers = new Set<ReturnType<typeof setTimeout>>();
  private activeSource: AudioBufferSourceNode | null = null;
  private activeVoiceCleanup: ((immediate?: boolean) => void) | null = null;
  private activeSpeechResolve: (() => void) | null = null;
  private speechRunId = 0;

  private heartbeatTimer: ReturnType<typeof setTimeout> | null = null;
  private thinkingNodes: {
    osc1: OscillatorNode;
    osc2: OscillatorNode;
    lfo: OscillatorNode;
    envGain: GainNode;
  } | null = null;

  private ambientProfile: AmbientProfile = 'room';
  private rainBuffer: AudioBuffer | null = null;
  private carRainBuffer: AudioBuffer | null = null;
  private carRainLoading = false;
  private condoBuffer: AudioBuffer | null = null;
  private condoLoading = false;
  private ambienceReady = false;
  private rainBed: {
    gain: GainNode;
    sources: AudioScheduledSourceNode[];
    loops: CrossfadeLoopHandle[];
  } | null = null;
  private droneLoop: CrossfadeLoopHandle | null = null;
  private droneOscs: OscillatorNode[] = [];

  private muted = false;
  private masterVolume = 0.88;
  private tension = 25;
  private lightsOn = true;
  private speaking = false;
  private listening = false;
  private currentMood: MoodType | null = null;
  private initialized = false;
  private pendingTtsTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingTtsSafetyTimer: ReturnType<typeof setTimeout> | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    return this.ctx;
  }

  private smoothParam(
    param: AudioParam,
    target: number,
    timeConstant: number,
    now?: number
  ): void {
    const t = now ?? this.ctx?.currentTime ?? 0;
    param.cancelScheduledValues(t);
    param.setValueAtTime(param.value, t);
    param.setTargetAtTime(target, t, timeConstant);
  }

  public async resumeWithTimeout(ms = 1200): Promise<boolean> {
    const ctx = this.ensureContext();
    if (!ctx) return false;
    if (ctx.state === 'running') return true;

    return new Promise<boolean>((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve(false);
        }
      }, ms);

      ctx
        .resume()
        .then(() => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve(ctx.state === 'running');
          }
        })
        .catch(() => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve(false);
          }
        });
    });
  }

  public async init(): Promise<void> {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const state = ctx.state as string;
    if (state === 'suspended' || state === 'interrupted') {
      await ctx.resume();
    }

    if (this.initialized) return;
    this.initialized = true;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : this.masterVolume;

    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -3;
    this.limiter.knee.value = 6;
    this.limiter.ratio.value = 12;
    this.limiter.attack.value = 0.003;
    this.limiter.release.value = 0.15;

    this.masterGain.connect(this.limiter);
    this.limiter.connect(ctx.destination);

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 128;
    this.analyser.smoothingTimeConstant = 0.78;
    this.analyser.connect(this.masterGain);

    this.voiceGain = ctx.createGain();
    this.voiceGain.gain.value = 1.0;
    this.voiceGain.connect(this.analyser);

    this.sfxGain = ctx.createGain();
    this.sfxGain.gain.value = SFX_LEVEL;
    this.sfxGain.connect(this.masterGain);

    this.ambientFilter = ctx.createBiquadFilter();
    this.ambientFilter.type = 'lowpass';
    this.ambientFilter.frequency.value = this.lightsOn ? 18000 : 950;
    this.ambientFilter.Q.value = 0.7;
    this.ambientFilter.connect(this.masterGain);

    this.ambientGain = ctx.createGain();
    this.ambientGain.gain.value = 0.34;
    this.ambientGain.connect(this.ambientFilter);

    this.droneGain = ctx.createGain();
    this.droneGain.gain.value =
      this.ambientProfile === 'condo'
        ? 0.02
        : this.ambientProfile === 'forest'
          ? 0.1
          : 0.14;
    this.droneGain.connect(this.ambientGain);

    void this.preloadAllAudio();
    this.setWorldAtmosphere({ lightsOn: this.lightsOn, tension: this.tension });
  }

  private async loadAudioBuffer(url: string): Promise<AudioBuffer | null> {
    if (!this.ctx) return null;
    try {
      const res = await fetch(url);
      if (!res.ok) {
        if (res.status !== 404) {
          console.warn(`[HorrorAudioEngine] Failed to fetch ${url}: HTTP ${res.status}`);
        }
        return null;
      }
      const arr = await res.arrayBuffer();
      return await this.ctx.decodeAudioData(arr);
    } catch (err) {
      console.warn(`[HorrorAudioEngine] Failed to load audio buffer ${url}:`, err);
      return null;
    }
  }

  private async preloadAllAudio(): Promise<void> {
    if (!this.ctx || !this.ambientGain || !this.droneGain) return;

    const [rainBuf, droneBuf] = await Promise.all([
      this.loadAudioBuffer('/audio/ambient/rain_loop.mp3'),
      this.loadAudioBuffer('/audio/ambient/drone_loop.mp3'),
    ]);

    if (!this.ctx || !this.ambientGain || !this.droneGain) return;

    this.rainBuffer = rainBuf;
    this.ambienceReady = true;
    await this.startRainBed();

    if (this.ctx && this.droneGain) {
      if (droneBuf) {
        this.droneLoop = this.startCrossfadeLoop(
          this.ctx,
          droneBuf,
          this.droneGain,
          AMBIENT_CROSSFADE_SEC
        );
      } else {
        this.droneOscs = this.startProceduralDroneFallback(this.ctx, this.droneGain);
      }
    }

    // Preload available SFX buffers in the background
    await Promise.all(
      (Object.entries(SFX_URLS) as [Exclude<SfxCue, 'none'>, string][]).map(
        async ([cue, url]) => {
          const buf = await this.loadAudioBuffer(url);
          if (buf) this.sfxBuffers.set(cue, buf);
        }
      )
    );
  }

  public setAmbientProfile(profile: AmbientProfile): void {
    if (this.ambientProfile === profile) return;
    this.ambientProfile = profile;
    this.applyAtmosphereLevels();
    if (profile === 'silent') {
      this.stopRainBed();
      this.stopHeartbeat();
      return;
    }
    if (this.ambienceReady) void this.startRainBed();
  }

  private startCrossfadeLoop(
    ctx: AudioContext,
    buffer: AudioBuffer,
    destination: AudioNode,
    overlapSec = AMBIENT_CROSSFADE_SEC
  ): CrossfadeLoopHandle {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const activeSources = new Set<AudioBufferSourceNode>();
    const effectiveOverlap = Math.min(overlapSec, Math.max(0.05, buffer.duration * 0.25));
    const cycleSec = Math.max(0.15, buffer.duration - effectiveOverlap);

    const scheduleCycle = (isFirst: boolean) => {
      if (stopped || !this.ctx || this.ctx.state === 'closed') return;
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = false;

      const gain = ctx.createGain();
      if (isFirst) {
        gain.gain.setValueAtTime(1, now);
      } else {
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(1, now + effectiveOverlap);
      }

      const fadeOutStart = now + cycleSec;
      gain.gain.setValueAtTime(1, fadeOutStart);
      gain.gain.linearRampToValueAtTime(0.0001, fadeOutStart + effectiveOverlap);

      src.connect(gain);
      gain.connect(destination);
      activeSources.add(src);
      src.onended = () => {
        activeSources.delete(src);
        try {
          gain.disconnect();
        } catch {
          // ignore
        }
      };

      src.start(now);
      src.stop(fadeOutStart + effectiveOverlap + 0.05);

      timer = setTimeout(() => {
        scheduleCycle(false);
      }, Math.round(cycleSec * 1000));
    };

    scheduleCycle(true);

    return {
      stop: () => {
        stopped = true;
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        for (const src of activeSources) {
          try {
            src.stop();
          } catch {
            // already stopped
          }
        }
        activeSources.clear();
      },
    };
  }

  private async startRainBed(): Promise<void> {
    const profile = this.ambientProfile;

    if (profile === 'car' && !this.carRainBuffer && !this.carRainLoading) {
      this.carRainLoading = true;
      try {
        this.carRainBuffer = await this.loadAudioBuffer('/audio/ambient/car_rain_loop.mp3');
      } finally {
        this.carRainLoading = false;
      }
    }
    // Condo ambience uses warm muffled rain + procedural condo AC/fridge hum directly
    // (avoids guaranteed 404 on unshipped /audio/ambient/condo_night_loop.mp3).

    if (profile !== this.ambientProfile) return;

    const ctx = this.ctx;
    const ambientGain = this.ambientGain;
    if (!ctx || !ambientGain) return;

    this.stopRainBed();

    const bed = ctx.createGain();
    bed.gain.value = 0;
    bed.connect(ambientGain);
    const targetLevel =
      profile === 'condo'
        ? 0.55
        : profile === 'car'
          ? 0.68
          : profile === 'forest'
            ? 0.66
            : 0.72;
    this.smoothParam(bed.gain, targetLevel, 0.4, ctx.currentTime);

    const sources: AudioScheduledSourceNode[] = [];
    const loops: CrossfadeLoopHandle[] = [];

    if (profile === 'car' && this.carRainBuffer) {
      loops.push(this.startCrossfadeLoop(ctx, this.carRainBuffer, bed, AMBIENT_CROSSFADE_SEC));
    } else if (profile === 'car') {
      const cabin = ctx.createBiquadFilter();
      cabin.type = 'lowpass';
      cabin.frequency.value = 800;
      cabin.connect(bed);
      if (this.rainBuffer) {
        loops.push(this.startCrossfadeLoop(ctx, this.rainBuffer, cabin, AMBIENT_CROSSFADE_SEC));
      } else {
        sources.push(this.startProceduralRainFallback(ctx, cabin));
      }
      sources.push(this.startProceduralEngineRumble(ctx, bed));
    } else if (profile === 'condo' && this.condoBuffer) {
      loops.push(this.startCrossfadeLoop(ctx, this.condoBuffer, bed, AMBIENT_CROSSFADE_SEC));
    } else if (profile === 'condo') {
      // Condo night room tone: distant muffled city rain + warm subtle AC/fridge hum
      const glassMuffle = ctx.createBiquadFilter();
      glassMuffle.type = 'lowpass';
      glassMuffle.frequency.value = 550;
      glassMuffle.Q.value = 0.6;
      const rainSubGain = ctx.createGain();
      rainSubGain.gain.value = 0.35;
      glassMuffle.connect(rainSubGain);
      rainSubGain.connect(bed);

      if (this.rainBuffer) {
        loops.push(this.startCrossfadeLoop(ctx, this.rainBuffer, glassMuffle, AMBIENT_CROSSFADE_SEC));
      } else {
        sources.push(this.startProceduralRainFallback(ctx, glassMuffle));
      }
      sources.push(...this.startProceduralCondoHum(ctx, bed));
    } else if (profile === 'forest') {
      sources.push(...this.startProceduralForestAmbience(ctx, bed));
    } else {
      if (this.rainBuffer) {
        loops.push(this.startCrossfadeLoop(ctx, this.rainBuffer, bed, AMBIENT_CROSSFADE_SEC));
      } else {
        sources.push(this.startProceduralRainFallback(ctx, bed));
      }
    }

    this.rainBed = { gain: bed, sources, loops };
  }

  private stopRainBed(): void {
    const bed = this.rainBed;
    if (!bed || !this.ctx) return;
    this.rainBed = null;

    const now = this.ctx.currentTime;
    this.smoothParam(bed.gain.gain, 0, 0.25, now);
    setTimeout(() => {
      for (const loop of bed.loops) {
        loop.stop();
      }
      for (const source of bed.sources) {
        try {
          source.stop();
        } catch {
          // already stopped
        }
      }
      try {
        bed.gain.disconnect();
      } catch {
        // already disconnected
      }
    }, 1800);
  }

  private startProceduralCondoHum(
    ctx: AudioContext,
    destination: AudioNode
  ): AudioScheduledSourceNode[] {
    // Warm subtle AC/fridge hum (~60Hz + 120Hz) + gentle air vent whisper
    const humFilter = ctx.createBiquadFilter();
    humFilter.type = 'lowpass';
    humFilter.frequency.value = 220;

    const humGain = ctx.createGain();
    humGain.gain.value = 0.045;
    humFilter.connect(humGain);
    humGain.connect(destination);

    const osc60 = ctx.createOscillator();
    osc60.type = 'sine';
    osc60.frequency.value = 60;
    osc60.connect(humFilter);
    osc60.start();

    const osc120 = ctx.createOscillator();
    osc120.type = 'triangle';
    osc120.frequency.value = 120;
    const h2Gain = ctx.createGain();
    h2Gain.gain.value = 0.25;
    osc120.connect(h2Gain);
    h2Gain.connect(humFilter);
    osc120.start();

    // Soft filtered air-vent pink bed with crossfaded edges
    const len = ctx.sampleRate * 2;
    const ventBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = ventBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.03 * white) / 1.03;
      data[i] = last * 1.4;
    }
    applyLoopEdgeCrossfade(data, Math.floor(ctx.sampleRate * 0.15));

    const ventSrc = ctx.createBufferSource();
    ventSrc.buffer = ventBuf;
    ventSrc.loop = true;

    const ventFilter = ctx.createBiquadFilter();
    ventFilter.type = 'bandpass';
    ventFilter.frequency.value = 340;
    ventFilter.Q.value = 0.8;

    const ventGain = ctx.createGain();
    ventGain.gain.value = 0.07;

    ventSrc.connect(ventFilter);
    ventFilter.connect(ventGain);
    ventGain.connect(destination);
    ventSrc.start();

    return [osc60, osc120, ventSrc];
  }

  private startProceduralForestAmbience(
    ctx: AudioContext,
    destination: AudioNode
  ): AudioScheduledSourceNode[] {
    // 1. Soft filtered night wind / breeze bed through a gently breathing lowpass filter
    const breezeLen = ctx.sampleRate * 3;
    const breezeBuf = ctx.createBuffer(1, breezeLen, ctx.sampleRate);
    const breezeData = breezeBuf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < breezeLen; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      breezeData[i] = (b0 + b1 + b2 + white * 0.1848) * 0.045;
    }
    applyLoopEdgeCrossfade(breezeData, Math.floor(ctx.sampleRate * 0.18));

    const breezeSrc = ctx.createBufferSource();
    breezeSrc.buffer = breezeBuf;
    breezeSrc.loop = true;

    const breezeFilter = ctx.createBiquadFilter();
    breezeFilter.type = 'lowpass';
    breezeFilter.frequency.value = 460;
    breezeFilter.Q.value = 0.75;

    const breezeLfo = ctx.createOscillator();
    breezeLfo.type = 'sine';
    breezeLfo.frequency.value = 0.11;
    const breezeLfoGain = ctx.createGain();
    breezeLfoGain.gain.value = 140;
    breezeLfo.connect(breezeLfoGain);
    breezeLfoGain.connect(breezeFilter.frequency);

    const breezeGain = ctx.createGain();
    breezeGain.gain.value = 0.34;

    breezeSrc.connect(breezeFilter);
    breezeFilter.connect(breezeGain);
    breezeGain.connect(destination);
    breezeSrc.start();
    breezeLfo.start();

    // 2. Subtle high-canopy leaf rustle bed
    const rustleLen = ctx.sampleRate * 2;
    const rustleBuf = ctx.createBuffer(1, rustleLen, ctx.sampleRate);
    const rustleData = rustleBuf.getChannelData(0);
    let lastRustle = 0;
    for (let i = 0; i < rustleLen; i++) {
      const white = Math.random() * 2 - 1;
      lastRustle = (lastRustle + 0.08 * white) / 1.08;
      rustleData[i] = lastRustle * 0.45;
    }
    applyLoopEdgeCrossfade(rustleData, Math.floor(ctx.sampleRate * 0.15));

    const rustleSrc = ctx.createBufferSource();
    rustleSrc.buffer = rustleBuf;
    rustleSrc.loop = true;

    const rustleFilter = ctx.createBiquadFilter();
    rustleFilter.type = 'bandpass';
    rustleFilter.frequency.value = 1650;
    rustleFilter.Q.value = 1.1;

    const rustleGain = ctx.createGain();
    rustleGain.gain.value = 0.055;

    rustleSrc.connect(rustleFilter);
    rustleFilter.connect(rustleGain);
    rustleGain.connect(destination);
    rustleSrc.start();

    // 3. Subtle low-level nocturnal insect/cricket shimmer (offset >= depth so gain stays positive)
    const cricketFilter = ctx.createBiquadFilter();
    cricketFilter.type = 'bandpass';
    cricketFilter.frequency.value = 4150;
    cricketFilter.Q.value = 2.4;

    const cricketModGain = ctx.createGain();
    cricketModGain.gain.value = 0.55;

    const cricketLfo = ctx.createOscillator();
    cricketLfo.type = 'sine';
    cricketLfo.frequency.value = 6.5;
    const cricketLfoGain = ctx.createGain();
    cricketLfoGain.gain.value = 0.42;
    cricketLfo.connect(cricketLfoGain);
    cricketLfoGain.connect(cricketModGain.gain);

    const cricketLevel = ctx.createGain();
    cricketLevel.gain.value = 0.015;

    const cricketOsc1 = ctx.createOscillator();
    cricketOsc1.type = 'sine';
    cricketOsc1.frequency.value = 4100;

    const cricketOsc2 = ctx.createOscillator();
    cricketOsc2.type = 'sine';
    cricketOsc2.frequency.value = 4185;

    cricketOsc1.connect(cricketFilter);
    cricketOsc2.connect(cricketFilter);
    cricketFilter.connect(cricketModGain);
    cricketModGain.connect(cricketLevel);
    cricketLevel.connect(destination);

    cricketOsc1.start();
    cricketOsc2.start();
    cricketLfo.start();

    return [breezeSrc, breezeLfo, rustleSrc, cricketOsc1, cricketOsc2, cricketLfo];
  }

  private startProceduralEngineRumble(
    ctx: AudioContext,
    destination: AudioNode
  ): AudioScheduledSourceNode {
    const length = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.2;
    }
    applyLoopEdgeCrossfade(data, Math.floor(ctx.sampleRate * 0.15));

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 120;

    const level = ctx.createGain();
    level.gain.value = 0.5;

    src.connect(lowpass);
    lowpass.connect(level);
    level.connect(destination);
    src.start();
    return src;
  }

  private startProceduralRainFallback(
    ctx: AudioContext,
    destination: AudioNode
  ): AudioScheduledSourceNode {
    const bufferSize = ctx.sampleRate * 3;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.04;
    }
    applyLoopEdgeCrossfade(data, Math.floor(ctx.sampleRate * 0.18));

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = 'bandpass';
    rainFilter.frequency.value = 1150;
    rainFilter.Q.value = 0.65;

    noise.connect(rainFilter);
    rainFilter.connect(destination);
    noise.start();
    return noise;
  }

  private startProceduralDroneFallback(
    ctx: AudioContext,
    destination: AudioNode
  ): OscillatorNode[] {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 180;

    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.value = 55;

    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = 82.41;
    osc2.detune.value = -7;

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(destination);
    osc1.start();
    osc2.start();
    return [osc1, osc2];
  }

  public setMasterVolume(volume: number): void {
    this.masterVolume = Math.max(0, Math.min(1, volume));
    if (this.ctx && this.masterGain && !this.muted) {
      this.smoothParam(this.masterGain.gain, this.masterVolume, 0.05);
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.masterGain) {
      this.smoothParam(this.masterGain.gain, muted ? 0 : this.masterVolume, 0.05);
    }
    if (muted && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private applyAtmosphereLevels(): void {
    if (!this.ctx || !this.ambientGain || !this.droneGain) return;
    const now = this.ctx.currentTime;
    const ratio = this.tension / 100;

    // Silent profile (casual/comedy/fantasy stories) mutes horror drone & ambient bed
    if (this.ambientProfile === 'silent') {
      this.smoothParam(this.droneGain.gain, 0, 0.25, now);
      this.smoothParam(this.ambientGain.gain, 0, 0.25, now);
      if (this.ambientFilter) {
        this.smoothParam(this.ambientFilter.frequency, 18000, 0.25, now);
      }
      return;
    }

    // Condo uses subtle room tone; forest uses gentle nocturnal drone; room/car build eerie sub-bass contrast
    const droneTarget =
      this.ambientProfile === 'condo'
        ? 0.015 + ratio * 0.09
        : this.ambientProfile === 'forest'
          ? 0.06 + ratio * 0.24
          : 0.08 + ratio * 0.34;
    this.smoothParam(this.droneGain.gain, droneTarget, 0.4, now);

    // High tension builds hush contrast instead of loud masking rain
    const baseLevel =
      this.ambientProfile === 'condo'
        ? 0.22 + ratio * 0.06
        : this.ambientProfile === 'forest'
          ? 0.26 + ratio * 0.1
          : 0.28 + ratio * 0.1;
    const duckFactor =
      this.currentMood === 'whisper' || this.currentMood === 'revelation'
        ? WHISPER_AMBIENT_DUCK
        : SPEECH_AMBIENT_DUCK;
    const target = this.speaking ? baseLevel * duckFactor : baseLevel;
    this.smoothParam(this.ambientGain.gain, target, this.speaking ? 0.18 : 0.3, now);

    if (this.ambientFilter) {
      const targetFreq = this.lightsOn ? 18000 : 950;
      this.smoothParam(this.ambientFilter.frequency, targetFreq, 0.45, now);
    }
  }

  public setWorldAtmosphere(state: { lightsOn: boolean; tension: number }): void {
    this.lightsOn = state.lightsOn;
    this.setTension(state.tension);
  }

  public setSpeaking(isSpeaking: boolean): void {
    this.speaking = isSpeaking;
    if (!isSpeaking) {
      this.currentMood = null;
    }
    if (!this.ctx || !this.ambientGain) return;
    const now = this.ctx.currentTime;
    this.applyAtmosphereLevels();
    if (this.sfxGain) {
      this.smoothParam(
        this.sfxGain.gain,
        isSpeaking ? SFX_LEVEL_DUCKED : SFX_LEVEL,
        0.12,
        now
      );
    }
    this.syncHeartbeatSchedule();
  }

  public setListening(isListening: boolean): void {
    this.listening = isListening;
    this.syncHeartbeatSchedule();
  }

  public stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearTimeout(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private syncHeartbeatSchedule(): void {
    if (
      this.ambientProfile === 'silent' ||
      this.tension < 65 ||
      typeof window === 'undefined' ||
      this.speaking ||
      this.listening
    ) {
      this.stopHeartbeat();
      return;
    }
    if (!this.heartbeatTimer) {
      this.scheduleNextHeartbeat();
    }
  }

  private scheduleNextHeartbeat(): void {
    this.stopHeartbeat();
    if (this.tension < 65 || typeof window === 'undefined' || this.speaking || this.listening) {
      return;
    }
    // Non-overlapping single lub-dub cycle (~550ms pulse) spaced 950ms–2200ms apart
    const intervalMs = Math.max(950, Math.round(2200 - (this.tension - 65) * 35));
    this.heartbeatTimer = setTimeout(() => {
      this.heartbeatTimer = null;
      if (
        !this.muted &&
        !this.speaking &&
        !this.listening &&
        this.ctx &&
        this.ctx.state === 'running' &&
        this.tension >= 65
      ) {
        this.playWarmHeartbeatPulse();
      }
      this.scheduleNextHeartbeat();
    }, intervalMs);
  }

  private playWarmHeartbeatPulse(): void {
    const ctx = this.ctx;
    const sfxGain = this.sfxGain;
    if (!ctx || !sfxGain) return;

    const now = ctx.currentTime;
    const beats = [
      { offset: 0, startFreq: 68, endFreq: 42, peak: 0.24, dur: 0.16 },
      { offset: 0.22, startFreq: 56, endFreq: 36, peak: 0.17, dur: 0.18 },
    ];

    for (const beat of beats) {
      const start = now + beat.offset;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(beat.startFreq, start);
      osc.frequency.exponentialRampToValueAtTime(beat.endFreq, start + beat.dur);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 110;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(beat.peak, start + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + beat.dur);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(sfxGain);

      this.registerSfxNode(osc, gain);
      osc.start(start);
      osc.stop(start + beat.dur + 0.02);
    }
  }

  public setTension(tension: number): void {
    this.tension = Math.max(0, Math.min(100, tension));
    this.applyAtmosphereLevels();
    this.stopHeartbeat();
    this.syncHeartbeatSchedule();
  }

  public clearPendingFoley(): void {
    for (const timer of this.pendingFoleyTimers) {
      clearTimeout(timer);
    }
    this.pendingFoleyTimers.clear();
  }

  public playBackgroundFoley(
    cue: BackgroundFoleyCue,
    opts?: { delayMs?: number; pan?: number; volume?: number }
  ): () => void {
    const runId = this.speechRunId;
    const delayMs = Math.max(0, Math.min(15000, Math.round(opts?.delayMs ?? 0)));
    const pan = Math.max(-1, Math.min(1, opts?.pan ?? 0));
    const volume = Math.max(0.05, Math.min(1.0, opts?.volume ?? 0.65));

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const triggerNow = () => {
      if (cancelled || runId !== this.speechRunId) return;
      if (this.muted || !this.ctx || !this.sfxGain) return;
      const ctx = this.ctx;
      const sfxGain = this.sfxGain;
      const now = ctx.currentTime;

      const sfxUrl = (SFX_URLS as Record<string, string | undefined>)[cue];
      if (sfxUrl) {
        const cached = this.sfxBuffers.get(cue);
        const playBuf = (buf: AudioBuffer) => {
          if (cancelled || runId !== this.speechRunId || this.muted || !this.ctx || !this.sfxGain) {
            return;
          }
          const src = this.ctx.createBufferSource();
          src.buffer = buf;
          const panner = this.ctx.createStereoPanner();
          panner.pan.setValueAtTime(pan, this.ctx.currentTime);
          const gain = this.ctx.createGain();
          gain.gain.value = volume * 0.72;
          src.connect(panner);
          panner.connect(gain);
          gain.connect(this.sfxGain);
          this.registerSfxNode(src, gain);
          src.start(this.ctx.currentTime);
        };
        if (cached) {
          playBuf(cached);
          return;
        }
        // Load asynchronously in the background without blocking voice playback
        void this.loadAudioBuffer(sfxUrl).then((buf) => {
          if (buf) {
            this.sfxBuffers.set(cue, buf);
            playBuf(buf);
          }
        });
        return;
      }

      const bus = ctx.createGain();
      bus.gain.value = volume;
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(pan, now);
      bus.connect(panner);
      panner.connect(sfxGain);

      const playToneOn = (
        start: number,
        duration: number,
        type: OscillatorType,
        startFreq: number,
        endFreq: number,
        peakGain: number,
        attack = 0.01,
        filterFreq?: number
      ) => {
        const osc = ctx.createOscillator();
        osc.type = type;
        osc.frequency.setValueAtTime(startFreq, start);
        if (endFreq !== startFreq) {
          osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + duration);
        }
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(peakGain, start + Math.min(attack, duration * 0.4));
        gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
        if (filterFreq) {
          const filter = ctx.createBiquadFilter();
          filter.type = 'lowpass';
          filter.frequency.value = filterFreq;
          osc.connect(filter);
          filter.connect(gain);
        } else {
          osc.connect(gain);
        }
        gain.connect(bus);
        this.registerSfxNode(osc, gain);
        osc.start(start);
        osc.stop(start + duration + 0.02);
      };

      const playNoiseOn = (
        start: number,
        duration: number,
        filterType: BiquadFilterType,
        freq: number,
        q: number,
        peakGain: number,
        color: 'white' | 'pink' | 'brown' = 'pink',
        attack = 0.01
      ) => {
        const src = ctx.createBufferSource();
        src.buffer = this.createNoiseBuffer(ctx, duration + 0.02, color);
        const filter = ctx.createBiquadFilter();
        filter.type = filterType;
        filter.frequency.setValueAtTime(freq, start);
        filter.Q.value = q;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(peakGain, start + Math.min(attack, duration * 0.4));
        gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(bus);
        this.registerSfxNode(src, gain);
        src.start(start);
        src.stop(start + duration + 0.02);
      };

      switch (cue) {
        case 'dragging_footsteps': {
          // 3 slow heavy steps paired with gritty floor-drag friction sweeping across stereo field
          const steps = [0, 0.72, 1.48];
          steps.forEach((offset, idx) => {
            const t = now + offset;
            // Heavy heel thud
            playToneOn(t, 0.14, 'triangle', 74 - idx * 3, 34, 0.22, 0.006, 260);
            playNoiseOn(t, 0.09, 'lowpass', 320, 0.9, 0.14, 'brown', 0.006);
            // Dragging foot scrape trailing behind
            playNoiseOn(t + 0.14, 0.42, 'bandpass', 560 + idx * 70, 1.8, 0.13, 'pink', 0.05);
            playNoiseOn(t + 0.18, 0.34, 'bandpass', 1120, 2.2, 0.045, 'white', 0.06);
          });
          panner.pan.setValueAtTime(pan, now);
          panner.pan.linearRampToValueAtTime(Math.max(-1, Math.min(1, pan + 0.28)), now + 2.0);
          break;
        }
        case 'gurney_creak': {
          playToneOn(now, 0.55, 'triangle', 980, 1420, 0.045, 0.06, 2400);
          playToneOn(now + 0.5, 0.55, 'triangle', 1420, 860, 0.04, 0.05, 2200);
          playNoiseOn(now, 1.1, 'lowpass', 240, 1.1, 0.11, 'brown', 0.08);
          break;
        }
        case 'glass_crunch': {
          [0, 0.07, 0.16, 0.26].forEach((offset, idx) => {
            playNoiseOn(
              now + offset,
              0.045,
              'bandpass',
              3000 + idx * 550,
              2.6,
              0.12 - idx * 0.015,
              'white',
              0.002
            );
          });
          break;
        }
        case 'heavy_breathing': {
          playNoiseOn(now, 0.48, 'bandpass', 620, 1.4, 0.09, 'pink', 0.14);
          playNoiseOn(now + 0.62, 0.55, 'bandpass', 540, 1.5, 0.08, 'pink', 0.16);
          break;
        }
        case 'metal_door_slam': {
          playToneOn(now, 0.22, 'triangle', 120, 38, 0.3, 0.003, 420);
          playToneOn(now + 0.01, 0.65, 'sine', 410, 392, 0.07, 0.004, 1600);
          playToneOn(now + 0.01, 0.48, 'sine', 690, 665, 0.045, 0.004, 1800);
          playNoiseOn(now, 0.18, 'bandpass', 1200, 1.5, 0.2, 'white', 0.002);
          break;
        }
        case 'water_drip': {
          playToneOn(now, 0.14, 'sine', 900, 1550, 0.07, 0.004);
          playToneOn(now + 0.55, 0.14, 'sine', 960, 1620, 0.055, 0.004);
          break;
        }
        case 'distant_scream': {
          playToneOn(now, 0.85, 'sine', 620, 980, 0.035, 0.18, 1600);
          playToneOn(now + 0.25, 0.8, 'sine', 980, 540, 0.025, 0.16, 1400);
          playNoiseOn(now, 1.0, 'bandpass', 1100, 2.2, 0.03, 'pink', 0.22);
          break;
        }
        default:
          this.playSfx(cue);
          break;
      }
    };

    if (delayMs === 0) {
      triggerNow();
    } else {
      timer = setTimeout(() => {
        if (timer) this.pendingFoleyTimers.delete(timer);
        triggerNow();
      }, delayMs);
      this.pendingFoleyTimers.add(timer);
    }

    return () => {
      cancelled = true;
      if (timer) {
        clearTimeout(timer);
        this.pendingFoleyTimers.delete(timer);
        timer = null;
      }
    };
  }

  public enterMenuMode(menuAmbienceEnabled: boolean): void {
    this.stopSpeech();
    this.clearPendingFoley();
    this.stopAllSfx(80);
    this.stopHeartbeat();
    this.stopThinkingLoop();
    this.listening = false;
    this.lightsOn = true;
    this.setAmbientProfile('room');
    this.setTension(15);

    if (menuAmbienceEnabled) {
      void this.startMenuAmbience(true);
    } else {
      this.stopMenuAmbience();
    }
  }

  private registerSfxNode(source: AudioScheduledSourceNode, gain: GainNode): void {
    const entry: ActiveSfxEntry = { source, gain };
    this.activeSfx.add(entry);
    const prevOnEnded = source.onended;
    source.onended = (ev: Event) => {
      this.activeSfx.delete(entry);
      if (typeof prevOnEnded === 'function') {
        prevOnEnded.call(source, ev);
      }
    };
  }

  public stopAllSfx(fadeMs = 80): void {
    const ctx = this.ctx;
    const entries = Array.from(this.activeSfx);
    this.activeSfx.clear();

    const fadeSec = Math.max(0.005, fadeMs / 1000);
    for (const { source, gain } of entries) {
      try {
        if (ctx) {
          const now = ctx.currentTime;
          gain.gain.cancelScheduledValues(now);
          gain.gain.setValueAtTime(gain.gain.value, now);
          gain.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
          source.stop(now + fadeSec + 0.005);
        } else {
          source.stop();
        }
      } catch {
        // already stopped
      }
    }
  }

  private createNoiseBuffer(
    ctx: AudioContext,
    durationSec: number,
    color: 'white' | 'pink' | 'brown' = 'white'
  ): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    if (color === 'white') {
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    } else if (color === 'pink') {
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < length; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + w * 0.099046;
        b1 = 0.963 * b1 + w * 0.2965164;
        b2 = 0.57 * b2 + w * 1.0526913;
        data[i] = (b0 + b1 + b2 + w * 0.1848) * 0.18;
      }
    } else {
      let last = 0;
      for (let i = 0; i < length; i++) {
        const w = Math.random() * 2 - 1;
        last = (last + 0.03 * w) / 1.03;
        data[i] = last * 2.8;
      }
    }
    return buffer;
  }

  private playNoiseBurst(
    start: number,
    duration: number,
    filterType: BiquadFilterType,
    freq: number,
    q: number,
    peakGain: number,
    color: 'white' | 'pink' | 'brown' = 'white',
    attack = 0.004
  ): void {
    const ctx = this.ctx;
    const sfxGain = this.sfxGain;
    if (!ctx || !sfxGain) return;

    const src = ctx.createBufferSource();
    src.buffer = this.createNoiseBuffer(ctx, duration + 0.02, color);

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, start);
    filter.Q.value = q;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(peakGain, start + Math.min(attack, duration * 0.4));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(sfxGain);

    this.registerSfxNode(src, gain);
    src.start(start);
    src.stop(start + duration + 0.015);
  }

  private playTone(
    start: number,
    duration: number,
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    peakGain: number,
    attack = 0.008,
    filterFreq?: number
  ): void {
    const ctx = this.ctx;
    const sfxGain = this.sfxGain;
    if (!ctx || !sfxGain) return;

    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, start);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + duration);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(peakGain, start + Math.min(attack, duration * 0.4));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    if (filterFreq) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = filterFreq;
      osc.connect(lp);
      lp.connect(gain);
    } else {
      osc.connect(gain);
    }
    gain.connect(sfxGain);

    this.registerSfxNode(osc, gain);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  public playSfx(cue?: SfxCue): void {
    if (!cue || cue === 'none' || !this.ctx || !this.sfxGain || this.muted) {
      return;
    }

    const realBuffer = this.sfxBuffers.get(cue);
    if (realBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = realBuffer;
      const gain = this.ctx.createGain();
      gain.gain.value = SFX_GAIN_SCALE[cue] ?? 0.65;
      src.connect(gain);
      gain.connect(this.sfxGain);
      this.registerSfxNode(src, gain);
      src.start();
      return;
    }

    this.playProceduralSfx(cue);
  }

  private playProceduralSfx(cue: Exclude<SfxCue, 'none'>): void {
    const ctx = this.ctx;
    const sfxGain = this.sfxGain;
    if (!ctx || !sfxGain) return;
    const now = ctx.currentTime;

    switch (cue) {
      case 'door_lock': {
        // Metallic deadbolt snap + resonant body clunk
        this.playNoiseBurst(now, 0.04, 'bandpass', 2400, 3.2, 0.22, 'white', 0.002);
        this.playTone(now, 0.09, 'triangle', 190, 72, 0.2, 0.004, 650);
        this.playNoiseBurst(now + 0.055, 0.06, 'bandpass', 1100, 2.0, 0.16, 'pink', 0.003);
        break;
      }
      case 'tape_click': {
        // Vintage VHS/cassette mechanical transport clunk + brief hiss
        this.playNoiseBurst(now, 0.028, 'bandpass', 1800, 2.4, 0.2, 'white', 0.002);
        this.playTone(now + 0.01, 0.055, 'triangle', 260, 95, 0.14, 0.003, 900);
        this.playNoiseBurst(now + 0.05, 0.28, 'bandpass', 2100, 0.9, 0.04, 'pink', 0.02);
        break;
      }
      case 'footsteps': {
        // Three cautious hallway footsteps with wet scuff + low thud
        [0, 0.58, 1.18].forEach((offset, idx) => {
          const level = 0.14 + idx * 0.03;
          this.playTone(now + offset, 0.12, 'sine', 95, 42, level, 0.006, 220);
          this.playNoiseBurst(now + offset + 0.015, 0.09, 'bandpass', 950 + idx * 120, 1.4, level * 0.7, 'pink', 0.01);
        });
        break;
      }
      case 'knock': {
        // Three deliberate hollow knocks on frosted glass/wood door
        [0, 0.42, 0.86].forEach((offset) => {
          this.playTone(now + offset, 0.11, 'triangle', 185, 92, 0.24, 0.003, 520);
          this.playNoiseBurst(now + offset, 0.045, 'bandpass', 820, 3.0, 0.22, 'pink', 0.002);
        });
        break;
      }
      case 'power_out': {
        // Fluorescent hum dying + heavy breaker snap
        this.playTone(now, 0.55, 'sawtooth', 120, 38, 0.11, 0.02, 420);
        this.playNoiseBurst(now + 0.14, 0.05, 'bandpass', 2600, 2.2, 0.26, 'white', 0.002);
        this.playTone(now + 0.14, 0.14, 'triangle', 160, 48, 0.22, 0.003, 400);
        break;
      }
      case 'phone_buzz': {
        // Double muffled desk vibration pulse
        [0, 0.55].forEach((offset) => {
          this.playTone(now + offset, 0.34, 'sawtooth', 145, 140, 0.08, 0.015, 360);
          this.playNoiseBurst(now + offset, 0.34, 'bandpass', 320, 2.8, 0.09, 'brown', 0.02);
        });
        break;
      }
      case 'heartbeat_spike': {
        this.playWarmHeartbeatPulse();
        break;
      }
      case 'whisper_sting': {
        // Cold breathy shimmer + dissonant minor second swell
        this.playNoiseBurst(now, 1.4, 'bandpass', 2600, 2.2, 0.09, 'pink', 0.25);
        this.playTone(now, 1.5, 'sine', 523.25, 493.88, 0.055, 0.25, 1600);
        this.playTone(now + 0.05, 1.45, 'sine', 554.37, 523.25, 0.04, 0.3, 1400);
        break;
      }
      case 'radio_static': {
        this.playProceduralRadioStatic();
        break;
      }
      case 'car_horn_distant': {
        // Dual-tone distant highway horn with low-pass atmospheric distance
        this.playTone(now, 1.35, 'sawtooth', 392, 386, 0.09, 0.08, 950);
        this.playTone(now, 1.35, 'sawtooth', 493.88, 488, 0.07, 0.08, 950);
        break;
      }
      case 'brakes_screech': {
        // Tire lock screech on wet asphalt
        this.playNoiseBurst(now, 0.95, 'bandpass', 2400, 4.5, 0.16, 'white', 0.04);
        this.playTone(now, 0.9, 'sawtooth', 1850, 1280, 0.06, 0.05, 2800);
        break;
      }
      case 'intercom_buzz': {
        // Wall intercom AC buzzer + relay click open
        this.playTone(now, 0.42, 'sawtooth', 110, 108, 0.11, 0.01, 1400);
        this.playTone(now, 0.42, 'triangle', 220, 218, 0.08, 0.01, 1600);
        this.playNoiseBurst(now + 0.46, 0.035, 'bandpass', 2200, 2.5, 0.18, 'white', 0.002);
        break;
      }
      case 'smart_lock_beep': {
        // Modern keypad dual confirmation chirp + motorized deadbolt slide
        this.playTone(now, 0.07, 'sine', 1760, 1760, 0.09, 0.004);
        this.playTone(now + 0.09, 0.09, 'sine', 2349.32, 2349.32, 0.09, 0.004);
        this.playNoiseBurst(now + 0.22, 0.24, 'bandpass', 720, 2.2, 0.13, 'brown', 0.02);
        this.playTone(now + 0.22, 0.22, 'triangle', 165, 110, 0.09, 0.015, 420);
        break;
      }
      case 'door_creak': {
        // Slow wooden hinge creak with resonant pitch bend
        this.playTone(now, 0.95, 'sawtooth', 310, 520, 0.065, 0.08, 1200);
        this.playTone(now + 0.2, 0.75, 'triangle', 420, 290, 0.05, 0.08, 950);
        this.playNoiseBurst(now, 0.9, 'bandpass', 1400, 5.0, 0.06, 'pink', 0.12);
        break;
      }
      case 'gps_chime': {
        // Soft car dashboard two-tone rerouting chime
        this.playTone(now, 0.18, 'sine', 880, 880, 0.08, 0.008, 2400);
        this.playTone(now + 0.14, 0.28, 'sine', 1174.66, 1174.66, 0.075, 0.008, 2400);
        break;
      }
      case 'flashlight_click': {
        // Crisp tactical tail-cap double transient click
        this.playNoiseBurst(now, 0.018, 'highpass', 2400, 1.2, 0.24, 'white', 0.001);
        this.playNoiseBurst(now + 0.026, 0.024, 'bandpass', 3200, 2.0, 0.28, 'white', 0.001);
        this.playTone(now + 0.026, 0.035, 'triangle', 420, 160, 0.12, 0.002);
        break;
      }
      case 'teacup_clink': {
        // Porcelain teacup on ceramic saucer resonant ring
        this.playTone(now, 0.22, 'sine', 2680, 2640, 0.08, 0.002);
        this.playTone(now, 0.16, 'sine', 4120, 4080, 0.05, 0.002);
        this.playNoiseBurst(now, 0.02, 'highpass', 3500, 1.5, 0.12, 'white', 0.001);
        break;
      }
      case 'elevator_ding': {
        // Condo hallway brass bell ding + soft door slide
        this.playTone(now, 0.95, 'sine', 1318.51, 1318.51, 0.11, 0.003);
        this.playTone(now, 0.55, 'sine', 2637.02, 2637.02, 0.04, 0.003);
        this.playNoiseBurst(now + 0.35, 0.65, 'bandpass', 480, 1.5, 0.05, 'brown', 0.08);
        break;
      }
      case 'ending_sting_dark': {
        // Deep cello dissonance + sub-bass swell
        this.playTone(now, 2.4, 'sawtooth', 65.41, 61.74, 0.14, 0.18, 320);
        this.playTone(now + 0.05, 2.3, 'sawtooth', 98.0, 92.5, 0.09, 0.22, 480);
        this.playTone(now + 0.1, 2.2, 'triangle', 138.59, 130.81, 0.07, 0.25, 650);
        this.playNoiseBurst(now, 2.0, 'lowpass', 420, 1.0, 0.07, 'brown', 0.3);
        break;
      }
      case 'ending_sting_relief': {
        // Warm bittersweet major-9 resolution pad exhale
        [220, 277.18, 329.63, 493.88].forEach((freq, idx) => {
          this.playTone(now + idx * 0.06, 2.2, 'sine', freq, freq, 0.055, 0.28, 1800);
        });
        this.playNoiseBurst(now, 1.8, 'bandpass', 900, 0.8, 0.03, 'pink', 0.35);
        break;
      }
      case 'crisis_alarm': {
        // Urgent low-frequency muffled thriller pulse alarm
        [0, 0.38, 0.76].forEach((offset) => {
          this.playTone(now + offset, 0.22, 'triangle', 180, 135, 0.15, 0.01, 520);
          this.playTone(now + offset, 0.22, 'sine', 360, 270, 0.07, 0.01, 900);
          this.playNoiseBurst(now + offset, 0.12, 'bandpass', 1100, 2.5, 0.06, 'pink', 0.008);
        });
        break;
      }
      case 'water_splash': {
        // Low-end boat/water impact thump + sweeping bandpass splash burst (~1200Hz -> 260Hz)
        this.playTone(now, 0.26, 'sine', 110, 38, 0.24, 0.005, 220);

        const splashDur = 0.72;
        const splashSrc = ctx.createBufferSource();
        splashSrc.buffer = this.createNoiseBuffer(ctx, splashDur + 0.04, 'pink');

        const splashFilter = ctx.createBiquadFilter();
        splashFilter.type = 'bandpass';
        splashFilter.Q.value = 1.4;
        splashFilter.frequency.setValueAtTime(1200, now);
        splashFilter.frequency.exponentialRampToValueAtTime(260, now + splashDur * 0.9);

        const splashGain = ctx.createGain();
        splashGain.gain.setValueAtTime(0.0001, now);
        splashGain.gain.linearRampToValueAtTime(0.22, now + 0.025);
        splashGain.gain.exponentialRampToValueAtTime(0.0001, now + splashDur);

        splashSrc.connect(splashFilter);
        splashFilter.connect(splashGain);
        splashGain.connect(sfxGain);

        this.registerSfxNode(splashSrc, splashGain);
        splashSrc.start(now);
        splashSrc.stop(now + splashDur + 0.02);

        this.playNoiseBurst(now + 0.14, 0.42, 'bandpass', 680, 1.1, 0.1, 'white', 0.03);
        break;
      }
      case 'bats_flutter': {
        // Rapid staggered high-frequency sine chirps (2.2kHz-3.8kHz) + short wing flutter pulses
        const chirps = [
          { offset: 0, startFreq: 2400, endFreq: 3450, dur: 0.075 },
          { offset: 0.065, startFreq: 3150, endFreq: 2250, dur: 0.065 },
          { offset: 0.13, startFreq: 2700, endFreq: 3750, dur: 0.08 },
          { offset: 0.21, startFreq: 3550, endFreq: 2450, dur: 0.07 },
          { offset: 0.29, startFreq: 2300, endFreq: 3300, dur: 0.085 },
        ];
        for (const c of chirps) {
          this.playTone(now + c.offset, c.dur, 'sine', c.startFreq, c.endFreq, 0.07, 0.005);
        }
        [0.02, 0.09, 0.16, 0.24, 0.33, 0.43].forEach((offset, idx) => {
          this.playNoiseBurst(
            now + offset,
            0.055,
            'bandpass',
            1450 + idx * 140,
            2.2,
            0.12 - idx * 0.012,
            'pink',
            0.006
          );
        });
        break;
      }
      case 'wood_creak': {
        // Dual detuned oscillators with slow pitch bend through a resonant bandpass filter (~320Hz-680Hz)
        const creakDur = 1.05;
        const creakFilter = ctx.createBiquadFilter();
        creakFilter.type = 'bandpass';
        creakFilter.Q.value = 4.2;
        creakFilter.frequency.setValueAtTime(340, now);
        creakFilter.frequency.linearRampToValueAtTime(660, now + 0.52);
        creakFilter.frequency.linearRampToValueAtTime(360, now + creakDur);
        creakFilter.connect(sfxGain);

        const voices = [
          { type: 'sawtooth' as OscillatorType, f0: 145, f1: 215, f2: 130, detune: -6, peak: 0.085 },
          { type: 'triangle' as OscillatorType, f0: 151, f1: 224, f2: 136, detune: 14, peak: 0.07 },
        ];
        for (const v of voices) {
          const osc = ctx.createOscillator();
          osc.type = v.type;
          osc.detune.value = v.detune;
          osc.frequency.setValueAtTime(v.f0, now);
          osc.frequency.linearRampToValueAtTime(v.f1, now + 0.48);
          osc.frequency.linearRampToValueAtTime(v.f2, now + creakDur);

          const gain = ctx.createGain();
          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.linearRampToValueAtTime(v.peak, now + 0.09);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + creakDur);

          osc.connect(gain);
          gain.connect(creakFilter);

          this.registerSfxNode(osc, gain);
          osc.start(now);
          osc.stop(now + creakDur + 0.02);
        }

        this.playNoiseBurst(now + 0.04, 0.85, 'bandpass', 510, 3.6, 0.05, 'brown', 0.12);
        break;
      }
      case 'jungle_wind': {
        // Slow pink-noise swell through sweeping lowpass filter (~180Hz -> 620Hz -> 200Hz)
        const windDur = 2.6;
        const windSrc = ctx.createBufferSource();
        windSrc.buffer = this.createNoiseBuffer(ctx, windDur + 0.05, 'pink');

        const windFilter = ctx.createBiquadFilter();
        windFilter.type = 'lowpass';
        windFilter.Q.value = 1.4;
        windFilter.frequency.setValueAtTime(180, now);
        windFilter.frequency.exponentialRampToValueAtTime(620, now + windDur * 0.48);
        windFilter.frequency.exponentialRampToValueAtTime(200, now + windDur);

        const windGain = ctx.createGain();
        windGain.gain.setValueAtTime(0.0001, now);
        windGain.gain.linearRampToValueAtTime(0.18, now + windDur * 0.42);
        windGain.gain.exponentialRampToValueAtTime(0.0001, now + windDur);

        windSrc.connect(windFilter);
        windFilter.connect(windGain);
        windGain.connect(sfxGain);

        this.registerSfxNode(windSrc, windGain);
        windSrc.start(now);
        windSrc.stop(now + windDur + 0.02);
        break;
      }
    }
  }

  private playProceduralRadioStatic(): void {
    const ctx = this.ctx;
    const sfxGain = this.sfxGain;
    if (!ctx || !sfxGain) return;

    const now = ctx.currentTime;
    const duration = 1.6;
    const src = ctx.createBufferSource();
    src.buffer = this.createNoiseBuffer(ctx, duration, 'white');

    const bandpass = ctx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.Q.value = 0.9;
    bandpass.frequency.setValueAtTime(900, now);
    bandpass.frequency.exponentialRampToValueAtTime(2600, now + duration * 0.6);
    bandpass.frequency.exponentialRampToValueAtTime(1200, now + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.18, now + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(bandpass);
    bandpass.connect(gain);
    gain.connect(sfxGain);

    this.registerSfxNode(src, gain);
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  public playClueChime(): void {
    const ctx = this.ctx;
    const sfxGain = this.sfxGain;
    if (!ctx || !sfxGain || this.muted) return;

    // Dark minor-interval analog bell chime + subtle airy shimmer
    const now = ctx.currentTime;
    this.playNoiseBurst(now, 0.18, 'bandpass', 2400, 2.0, 0.022, 'pink', 0.02);
    [440, 523.25, 659.25].forEach((frequency, index) => {
      const start = now + index * 0.11;
      this.playTone(start, 0.52, 'sine', frequency, frequency * 0.996, 0.055, 0.015, 2200);
      this.playTone(start, 0.28, 'triangle', frequency * 2, frequency * 1.99, 0.016, 0.01, 2600);
    });
  }

  public playRunnerCue(kind: 'listen' | 'sprint' | 'reward'): void {
    const ctx = this.ctx;
    const sfxGain = this.sfxGain;
    if (!ctx || !sfxGain || this.muted) return;

    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    if (kind === 'listen') {
      // Crisp upbeat two-note chime signaling hands-free runner mic open
      this.playTone(now, 0.12, 'sine', 587.33, 587.33, 0.085, 0.008, 2600);
      this.playTone(now + 0.075, 0.16, 'sine', 880, 880, 0.09, 0.008, 3000);
      return;
    }
    if (kind === 'sprint') {
      // Rhythmic low double-pulse + rising tension sweep for chase/sprint beats
      this.playTone(now, 0.13, 'triangle', 110, 58, 0.24, 0.004, 480);
      this.playTone(now + 0.16, 0.13, 'triangle', 124, 62, 0.26, 0.004, 520);
      this.playTone(now + 0.04, 0.42, 'sine', 220, 440, 0.06, 0.03, 1400);
      return;
    }
    // reward: bright tactile major triad flourish for clutch dodges/clues/progress
    [523.25, 659.25, 783.99].forEach((freq, idx) => {
      const start = now + idx * 0.065;
      this.playTone(start, 0.22, 'sine', freq, freq, 0.075, 0.008, 3200);
    });
  }

  public playReadyChime(): void {
    const ctx = this.ctx;
    const sfxGain = this.sfxGain;
    if (!ctx || !sfxGain || this.muted) return;

    // Warm resonant two-note analog confirmation + soft transient click
    const now = ctx.currentTime;
    this.playNoiseBurst(now, 0.02, 'bandpass', 1800, 1.8, 0.035, 'pink', 0.002);
    [493.88, 659.25].forEach((frequency, index) => {
      const start = now + index * 0.075;
      this.playTone(start, 0.19, 'sine', frequency, frequency, 0.075, 0.012, 2200);
    });
  }

  public startThinkingLoop(): void {
    const ctx = this.ctx;
    const sfxGain = this.sfxGain;
    if (!ctx || !sfxGain || this.muted || this.thinkingNodes) return;

    const now = ctx.currentTime;

    // Warm analog thinking pulse: detuned low triangle + sine through warm lowpass
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 340;
    filter.Q.value = 0.9;

    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.value = 110;

    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = 164.81;
    osc2.detune.value = -5;

    const osc2Gain = ctx.createGain();
    osc2Gain.gain.value = 0.25;

    // Dedicated LFO modulation stage with offset >= depth (0.60 +/- 0.25 => [0.35, 0.85], never negative!)
    const modGain = ctx.createGain();
    modGain.gain.setValueAtTime(0.6, now);

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.45;

    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.25;

    // Outer smooth envelope gain
    const envGain = ctx.createGain();
    envGain.gain.setValueAtTime(0.0001, now);
    envGain.gain.linearRampToValueAtTime(0.042, now + 0.4);

    osc1.connect(filter);
    osc2.connect(osc2Gain);
    osc2Gain.connect(filter);
    filter.connect(modGain);
    lfo.connect(lfoGain);
    lfoGain.connect(modGain.gain);
    modGain.connect(envGain);
    envGain.connect(sfxGain);

    osc1.start(now);
    osc2.start(now);
    lfo.start(now);
    this.thinkingNodes = { osc1, osc2, lfo, envGain };
  }

  public stopThinkingLoop(): void {
    if (!this.thinkingNodes || !this.ctx) return;
    const { osc1, osc2, lfo, envGain } = this.thinkingNodes;
    this.thinkingNodes = null;
    const now = this.ctx.currentTime;
    try {
      envGain.gain.cancelScheduledValues(now);
      envGain.gain.setValueAtTime(envGain.gain.value, now);
      envGain.gain.linearRampToValueAtTime(0, now + 0.18);
      osc1.stop(now + 0.2);
      osc2.stop(now + 0.2);
      lfo.stop(now + 0.2);
    } catch {
      // already stopped
    }
  }

  /** Instant <200ms diegetic micro-reaction to kill dead air while LLM + TTS load. */
  public playMicroReaction(kind: MicroReactionKind, seed = 0): void {
    const ctx = this.ctx;
    const sfxGain = this.sfxGain;
    if (this.muted || !ctx || !sfxGain) return;

    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    switch (kind) {
      case 'physical_rush':
        this.playTone(now, 0.14, 'triangle', 110, 48, 0.18, 0.004, 380);
        this.playNoiseBurst(now + 0.02, 0.24, 'bandpass', 680, 1.3, 0.1, 'pink', 0.02);
        break;
      case 'stealth_inspect':
        this.playNoiseBurst(now, 0.022, 'bandpass', 2200, 2.2, 0.055, 'white', 0.002);
        this.playNoiseBurst(now + 0.04, 0.34, 'bandpass', 620, 1.5, 0.055, 'pink', 0.1);
        break;
      case 'intercom_talk':
        this.playNoiseBurst(now, 0.028, 'bandpass', 1900, 2.0, 0.06, 'white', 0.002);
        this.playTone(now + 0.01, 0.06, 'triangle', 620, 480, 0.04, 0.004, 1600);
        this.playNoiseBurst(now + 0.04, 0.28, 'bandpass', 1450, 1.2, 0.045, 'white', 0.03);
        break;
      case 'urgent_panic':
        this.playTone(now, 0.13, 'sine', 72, 40, 0.16, 0.008, 160);
        this.playTone(now + 0.18, 0.13, 'sine', 66, 38, 0.14, 0.008, 160);
        this.playNoiseBurst(now + 0.05, 0.28, 'bandpass', 900, 1.6, 0.065, 'pink', 0.06);
        break;
      case 'casual_banter':
        this.playTone(now, 0.09, 'sine', 440, 520, 0.055, 0.006, 2200);
        this.playTone(now + 0.075, 0.12, 'sine', 660, 660, 0.06, 0.006, 2600);
        break;
      case 'tense_default':
      default: {
        const variant = Math.abs(seed) % 3;
        if (variant === 0) {
          // Subtle startled breath
          this.playNoiseBurst(now, 0.34, 'bandpass', 740, 1.4, 0.06, 'pink', 0.08);
        } else if (variant === 1) {
          // Soft distant floor creak
          this.playTone(now, 0.36, 'triangle', 290, 210, 0.035, 0.05, 920);
        } else {
          // Quiet room air shift + low pulse
          this.playTone(now, 0.24, 'sine', 92, 54, 0.08, 0.02, 220);
          this.playNoiseBurst(now, 0.28, 'bandpass', 520, 1.2, 0.04, 'brown', 0.06);
        }
        break;
      }
    }
  }

  /** Subtle 0ms tactile relay acknowledgement when the player submits an action. */
  public playImmediateAck(ambience: AmbientProfile): void {
    const ctx = this.ctx;
    const sfxGain = this.sfxGain;
    if (this.muted || !ctx || !sfxGain) return;

    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    if (ambience === 'car') {
      // Crisp walkie/radio squelch tap
      this.playNoiseBurst(now, 0.032, 'bandpass', 1750, 1.8, 0.052, 'pink', 0.002);
      this.playTone(now + 0.008, 0.055, 'triangle', 520, 390, 0.032, 0.003, 1500);
      return;
    }
    if (ambience === 'condo') {
      // Soft intercom relay tap
      this.playNoiseBurst(now, 0.02, 'bandpass', 2100, 2.2, 0.042, 'pink', 0.002);
      this.playTone(now + 0.006, 0.065, 'sine', 640, 510, 0.036, 0.004, 1800);
      return;
    }
    if (ambience === 'forest') {
      // Tactile flashlight/gear switch click
      this.playNoiseBurst(now, 0.024, 'bandpass', 2350, 2.4, 0.058, 'white', 0.002);
      this.playTone(now + 0.005, 0.046, 'triangle', 340, 170, 0.038, 0.003, 950);
      return;
    }
    // Default room: crisp analog tape-deck transport click
    this.playNoiseBurst(now, 0.024, 'bandpass', 1850, 2.2, 0.056, 'pink', 0.002);
    this.playTone(now + 0.006, 0.052, 'triangle', 280, 145, 0.04, 0.003, 900);
  }

  /** Instant multi-layered procedural foley when locking in a PvP blind-action stance. */
  public playPvpStanceCue(stance: PvpStance): void {
    const ctx = this.ctx;
    const sfxGain = this.sfxGain;
    if (this.muted || !ctx || !sfxGain) return;

    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime + 0.01;
    if (stance === 'rush') {
      // Rapid heavy sprint steps -> door/body collision slam
      this.playTone(now, 0.065, 'triangle', 125, 55, 0.24, 0.002, 520);
      this.playNoiseBurst(now, 0.04, 'lowpass', 480, 1.0, 0.16, 'pink', 0.002);
      this.playTone(now + 0.08, 0.065, 'triangle', 130, 52, 0.26, 0.002, 560);
      this.playNoiseBurst(now + 0.08, 0.045, 'lowpass', 520, 1.0, 0.18, 'pink', 0.002);
      // Impact slam
      this.playTone(now + 0.15, 0.16, 'triangle', 180, 42, 0.36, 0.002, 720);
      this.playNoiseBurst(now + 0.15, 0.14, 'bandpass', 820, 0.9, 0.3, 'pink', 0.002);
      this.playNoiseBurst(now + 0.17, 0.11, 'bandpass', 1600, 1.4, 0.16, 'white', 0.004);
      return;
    }
    if (stance === 'stealth') {
      // Soft cloak/air glide + two quiet tiptoe steps
      this.playNoiseBurst(now, 0.24, 'bandpass', 1100, 0.9, 0.18, 'pink', 0.05);
      // Tiptoe step 1
      this.playNoiseBurst(now + 0.08, 0.045, 'lowpass', 340, 0.9, 0.14, 'pink', 0.008);
      this.playTone(now + 0.08, 0.04, 'sine', 95, 60, 0.12, 0.006, 260);
      // Tiptoe step 2
      this.playNoiseBurst(now + 0.2, 0.045, 'lowpass', 340, 0.9, 0.14, 'pink', 0.008);
      this.playTone(now + 0.2, 0.04, 'sine', 95, 60, 0.12, 0.006, 260);
      return;
    }
    // trap: spring ratchet clicks -> sharp metallic bear-trap latch snap
    this.playNoiseBurst(now, 0.022, 'bandpass', 2400, 2.8, 0.22, 'white', 0.001);
    this.playNoiseBurst(now + 0.055, 0.022, 'bandpass', 3100, 3.0, 0.22, 'white', 0.001);
    this.playNoiseBurst(now + 0.12, 0.035, 'bandpass', 3800, 2.2, 0.3, 'white', 0.001);
    this.playTone(now + 0.12, 0.13, 'triangle', 1720, 1580, 0.18, 0.001, 4200);
    this.playTone(now + 0.12, 0.095, 'sine', 2690, 2480, 0.12, 0.001, 5200);
  }

  /** Crisp analog VHS/tape-deck mechanical UI click for menu navigation. */
  public playUiClick(type: 'hover' | 'select' | 'back' = 'select'): void {
    if (this.muted || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;

    if (type === 'hover') {
      this.playNoiseBurst(now, 0.018, 'bandpass', 2200, 2.2, 0.032, 'pink', 0.002);
      this.playTone(now, 0.024, 'sine', 480, 320, 0.018, 0.002);
      return;
    }

    const freq = type === 'back' ? 1400 : 1950;
    const startPitch = type === 'back' ? 210 : 290;
    const endPitch = type === 'back' ? 95 : 130;
    this.playNoiseBurst(now, 0.026, 'bandpass', freq, 2.4, 0.085, 'white', 0.002);
    this.playTone(now, 0.048, 'triangle', startPitch, endPitch, 0.06, 0.003, 850);
  }

  /** Realistic walkie-talkie / tape recorder relay squelch when opening or closing mic. */
  public playMicClick(state: 'open' | 'close'): void {
    if (this.muted || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;

    if (state === 'open') {
      // Mechanical relay transient + short squelch burst + subtle rising chirp
      this.playNoiseBurst(now, 0.022, 'bandpass', 2400, 2.6, 0.09, 'white', 0.002);
      this.playNoiseBurst(now + 0.018, 0.045, 'bandpass', 1550, 1.4, 0.055, 'pink', 0.004);
      this.playTone(now + 0.012, 0.045, 'triangle', 640, 880, 0.045, 0.004, 1800);
    } else {
      // Closing squelch tail + falling relay thump
      this.playNoiseBurst(now, 0.04, 'bandpass', 1400, 1.5, 0.06, 'pink', 0.003);
      this.playTone(now, 0.048, 'triangle', 720, 440, 0.042, 0.004, 1600);
      this.playNoiseBurst(now + 0.028, 0.02, 'bandpass', 1900, 2.5, 0.075, 'white', 0.002);
    }
  }

  /** Low-level night ambience for the main menu (35% of normal in-game level). */
  public async startMenuAmbience(enabled: boolean): Promise<void> {
    if (!enabled) {
      this.stopMenuAmbience();
      return;
    }
    await this.init();
    if (!this.ctx || !this.ambientGain || !this.droneGain) return;
    const now = this.ctx.currentTime;
    this.smoothParam(this.ambientGain.gain, 0.14, 0.45, now);
    this.smoothParam(this.droneGain.gain, 0.06, 0.45, now);
  }

  public stopMenuAmbience(): void {
    if (!this.ctx || !this.ambientGain || !this.droneGain) return;
    const now = this.ctx.currentTime;
    this.smoothParam(this.ambientGain.gain, 0.0001, 0.25, now);
    this.smoothParam(this.droneGain.gain, 0.0001, 0.25, now);
  }

  public playCrisisTick(urgent: boolean): void {
    const ctx = this.ctx;
    const sfxGain = this.sfxGain;
    if (!ctx || !sfxGain || this.muted) return;

    const now = ctx.currentTime;
    // Tactile analog clock/sub-pulse tick (filtered noise transient + warm sub drop)
    this.playNoiseBurst(
      now,
      urgent ? 0.028 : 0.02,
      'bandpass',
      urgent ? 2200 : 1400,
      2.6,
      urgent ? 0.095 : 0.055,
      'pink',
      0.002
    );
    this.playTone(
      now,
      0.13,
      urgent ? 'triangle' : 'sine',
      urgent ? 128 : 78,
      42,
      urgent ? 0.15 : 0.085,
      0.008,
      urgent ? 420 : 220
    );
  }

  private stopActiveVoice(immediate = false): void {
    const cleanup = this.activeVoiceCleanup;
    this.activeVoiceCleanup = null;
    this.activeSource = null;

    if (cleanup) {
      cleanup(immediate);
    }

    const resolve = this.activeSpeechResolve;
    this.activeSpeechResolve = null;
    if (resolve) {
      resolve();
    }
  }

  public async playAudioUrl(
    url: string,
    isTapeEffect: boolean,
    speaker: SpeakerId = isTapeEffect ? 'tape' : 'narrator',
    options?: VoicePlaybackOptions
  ): Promise<boolean> {
    const runId = ++this.speechRunId;
    this.stopActiveVoice(false);

    await this.init();
    if (runId !== this.speechRunId || !this.ctx || !this.voiceGain) return false;

    let audioBuffer = this.sfxBuffers.get(`voice:${url}`) ?? null;
    if (!audioBuffer) {
      audioBuffer = await this.loadAudioBuffer(url);
      if (audioBuffer) {
        this.sfxBuffers.set(`voice:${url}`, audioBuffer);
      }
    }
    if (runId !== this.speechRunId || !audioBuffer || !this.ctx || !this.voiceGain) {
      return false;
    }

    const state = this.ctx.state as string;
    if (state === 'suspended' || state === 'interrupted') {
      await this.ctx.resume();
      if (runId !== this.speechRunId) return false;
    }

    await this.playDecodedVoiceBuffer(audioBuffer, isTapeEffect, speaker, runId, options);
    return runId === this.speechRunId;
  }

  public async playAudioBase64(
    base64: string,
    isTapeEffect: boolean,
    speaker: SpeakerId = isTapeEffect ? 'tape' : 'narrator',
    options?: VoicePlaybackOptions
  ): Promise<void> {
    const runId = ++this.speechRunId;
    this.stopActiveVoice(false);

    await this.init();
    if (runId !== this.speechRunId || !this.ctx || !this.voiceGain) return;

    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }

    const audioBuffer = await this.ctx.decodeAudioData(bytes.buffer.slice(0));
    if (runId !== this.speechRunId || !this.ctx || !this.voiceGain) return;

    const state = this.ctx.state as string;
    if (state === 'suspended' || state === 'interrupted') {
      await this.ctx.resume();
      if (runId !== this.speechRunId || !this.ctx || !this.voiceGain) return;
    }

    await this.playDecodedVoiceBuffer(audioBuffer, isTapeEffect, speaker, runId, options);
  }

  private playDecodedVoiceBuffer(
    audioBuffer: AudioBuffer,
    isTapeEffect: boolean,
    speaker: SpeakerId,
    runId: number,
    options?: VoicePlaybackOptions
  ): Promise<void> {
    return new Promise((resolve) => {
      if (runId !== this.speechRunId || !this.ctx || !this.voiceGain) {
        resolve();
        return;
      }

      const ctx = this.ctx;
      const now = ctx.currentTime;
      const dspProfile: VoiceDspProfile =
        options?.dspProfile ?? (isTapeEffect ? 'haunted_tape' : 'room_human');
      const mood = options?.mood ?? null;

      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.playbackRate.value = dspProfile === 'haunted_tape' ? 0.97 : 1.0;
      this.activeSource = source;

      const auxSources: AudioScheduledSourceNode[] = [];
      const auxFadeGains: GainNode[] = [];
      let feedbackDisconnect: (() => void) | null = null;

      const makeupGain = computeVoiceMakeupGain(audioBuffer, mood, dspProfile);
      const voiceEnvelope = ctx.createGain();
      voiceEnvelope.gain.setValueAtTime(makeupGain, now);

      const panner = ctx.createStereoPanner();
      const clipDuration = Math.max(
        0.5,
        (audioBuffer.duration || 2.5) / source.playbackRate.value
      );

      if (
        dspProfile === 'car_radio' ||
        dspProfile === 'intercom' ||
        dspProfile === 'phone_call'
      ) {
        panner.pan.setValueAtTime(0, now);
      } else if (dspProfile === 'haunted_tape') {
        panner.pan.setValueAtTime(-0.45, now);
        panner.pan.linearRampToValueAtTime(0.45, now + clipDuration * 0.55);
        panner.pan.linearRampToValueAtTime(-0.2, now + clipDuration);
      } else if (speaker === 'mint') {
        panner.pan.setValueAtTime(-0.32, now);
      } else if (speaker === 'knight') {
        panner.pan.setValueAtTime(0.32, now);
      } else {
        panner.pan.setValueAtTime(0, now);
      }

      voiceEnvelope.connect(panner);
      panner.connect(this.voiceGain);

      // Optional panic vocal presence boost
      let chainTail: AudioNode = voiceEnvelope;
      if (mood === 'panic') {
        const presence = ctx.createBiquadFilter();
        presence.type = 'peaking';
        presence.frequency.value = 2800;
        presence.Q.value = 1.1;
        presence.gain.value = 2.5;
        presence.connect(voiceEnvelope);
        chainTail = presence;
      }

      if (dspProfile === 'haunted_tape') {
        // 1. Cassette bandpass + subtle unstable tape flutter
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 320;

        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 2400;

        const flutterLfo = ctx.createOscillator();
        flutterLfo.type = 'sine';
        flutterLfo.frequency.value = 0.85;
        const flutterDepth = ctx.createGain();
        flutterDepth.gain.value = 0.003;
        flutterLfo.connect(flutterDepth);
        flutterDepth.connect(source.playbackRate);
        flutterLfo.start(now);
        auxSources.push(flutterLfo);

        source.connect(hp);
        hp.connect(lp);
        lp.connect(chainTail);

        // 2. Controlled haunted whisper slapback echo (cleanly disconnected on stop/end)
        const delay = ctx.createDelay(0.5);
        delay.delayTime.value = 0.16;
        const echoFilter = ctx.createBiquadFilter();
        echoFilter.type = 'lowpass';
        echoFilter.frequency.value = 1350;
        const echoGain = ctx.createGain();
        echoGain.gain.value = 0.28;

        lp.connect(delay);
        delay.connect(echoFilter);
        echoFilter.connect(echoGain);
        echoGain.connect(chainTail);
        echoGain.connect(delay);
        auxFadeGains.push(echoGain);
        feedbackDisconnect = () => {
          try {
            echoGain.disconnect(delay);
          } catch {
            // already disconnected
          }
        };

        // 3. Subtle detuned shadow-whisper in opposite ear
        const shadowSource = ctx.createBufferSource();
        shadowSource.buffer = audioBuffer;
        shadowSource.playbackRate.value = 0.86;
        const shadowFilter = ctx.createBiquadFilter();
        shadowFilter.type = 'lowpass';
        shadowFilter.frequency.value = 1500;
        const shadowGain = ctx.createGain();
        shadowGain.gain.value = 0.11;
        const shadowPan = ctx.createStereoPanner();
        shadowPan.pan.value = 0.5;

        shadowSource.connect(shadowFilter);
        shadowFilter.connect(shadowGain);
        shadowGain.connect(shadowPan);
        shadowPan.connect(this.voiceGain);
        shadowSource.start(now + 0.085);
        auxSources.push(shadowSource);
        auxFadeGains.push(shadowGain);

        // 4. Analog cassette hiss bed
        const hissSource = ctx.createBufferSource();
        hissSource.buffer = this.createNoiseBuffer(ctx, 1.5, 'white');
        hissSource.loop = true;

        const hissFilter = ctx.createBiquadFilter();
        hissFilter.type = 'bandpass';
        hissFilter.frequency.value = 1900;
        hissFilter.Q.value = 0.9;

        const hissGain = ctx.createGain();
        hissGain.gain.value = 0.022;

        hissSource.connect(hissFilter);
        hissFilter.connect(hissGain);
        hissGain.connect(panner);
        hissSource.start(now);
        auxSources.push(hissSource);
        auxFadeGains.push(hissGain);
      } else if (dspProfile === 'digital_recorder') {
        // Crisp digital voice-memo bandpass (280Hz–4.8kHz) + subtle room presence, ZERO ghost double-voice
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 280;

        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 4800;

        const presence = ctx.createBiquadFilter();
        presence.type = 'peaking';
        presence.frequency.value = 2200;
        presence.Q.value = 1.0;
        presence.gain.value = 1.5;

        source.connect(hp);
        hp.connect(lp);
        lp.connect(presence);
        presence.connect(chainTail);
      } else if (dspProfile === 'car_radio') {
        // AM/FM dash speaker bandpass (350Hz–3.8kHz) + faint radio static bed, NO hallway echo
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 350;

        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 3800;

        source.connect(hp);
        hp.connect(lp);
        lp.connect(chainTail);

        const staticSrc = ctx.createBufferSource();
        staticSrc.buffer = this.createNoiseBuffer(ctx, 1.5, 'white');
        staticSrc.loop = true;

        const staticFilter = ctx.createBiquadFilter();
        staticFilter.type = 'bandpass';
        staticFilter.frequency.value = 1800;
        staticFilter.Q.value = 0.8;

        const staticGain = ctx.createGain();
        staticGain.gain.value = 0.016;

        staticSrc.connect(staticFilter);
        staticFilter.connect(staticGain);
        staticGain.connect(panner);
        staticSrc.start(now);
        auxSources.push(staticSrc);
        auxFadeGains.push(staticGain);
      } else if (dspProfile === 'intercom') {
        // Clean wall-intercom bandpass (240Hz–3.8kHz) + gentle compression (no harsh clipping) + subtle relay click
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 240;

        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 3800;

        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -16;
        comp.knee.value = 12;
        comp.ratio.value = 2.5;
        comp.attack.value = 0.006;
        comp.release.value = 0.1;

        source.connect(hp);
        hp.connect(lp);
        lp.connect(comp);
        comp.connect(chainTail);

        // Subtle relay click at start
        this.playNoiseBurst(now, 0.022, 'bandpass', 2100, 2.2, 0.08, 'white', 0.002);
      } else if (dspProfile === 'phone_call') {
        // Narrowband cellular bandpass (320Hz–3.2kHz)
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 320;

        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 3200;

        source.connect(hp);
        hp.connect(lp);
        lp.connect(chainTail);
      } else if (mood === 'whisper') {
        // Natural close-mic whisper: warm proximity low-shelf + breath clarity + gentle compressor
        const rumbleCut = ctx.createBiquadFilter();
        rumbleCut.type = 'highpass';
        rumbleCut.frequency.value = 75;

        const warmth = ctx.createBiquadFilter();
        warmth.type = 'lowshelf';
        warmth.frequency.value = 200;
        warmth.gain.value = 2.5;

        const clarity = ctx.createBiquadFilter();
        clarity.type = 'peaking';
        clarity.frequency.value = 3200;
        clarity.Q.value = 1.0;
        clarity.gain.value = 2.0;

        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -22;
        comp.knee.value = 12;
        comp.ratio.value = 3;
        comp.attack.value = 0.008;
        comp.release.value = 0.12;

        source.connect(rumbleCut);
        rumbleCut.connect(warmth);
        warmth.connect(clarity);
        clarity.connect(comp);
        comp.connect(chainTail);
      } else {
        // room_human: natural clean voice (no -5dB highshelf muffling, no 0.95x pitch slowdown)
        const rumbleCut = ctx.createBiquadFilter();
        rumbleCut.type = 'highpass';
        rumbleCut.frequency.value = 75;

        source.connect(rumbleCut);
        rumbleCut.connect(chainTail);
      }

      let cleaned = false;
      const cleanupVoice = (immediate = false) => {
        if (cleaned) return;
        cleaned = true;

        feedbackDisconnect?.();

        const stopNow = this.ctx?.currentTime ?? now;
        const fadeSec = immediate ? 0 : VOICE_FADE_OUT_SEC;

        try {
          voiceEnvelope.gain.cancelScheduledValues(stopNow);
          voiceEnvelope.gain.setValueAtTime(voiceEnvelope.gain.value, stopNow);
          if (fadeSec > 0) {
            voiceEnvelope.gain.linearRampToValueAtTime(0, stopNow + fadeSec);
          } else {
            voiceEnvelope.gain.setValueAtTime(0, stopNow);
          }
        } catch {
          // ignore
        }

        for (const g of auxFadeGains) {
          try {
            g.gain.cancelScheduledValues(stopNow);
            g.gain.setValueAtTime(g.gain.value, stopNow);
            if (fadeSec > 0) {
              g.gain.linearRampToValueAtTime(0, stopNow + fadeSec);
            } else {
              g.gain.setValueAtTime(0, stopNow);
            }
          } catch {
            // ignore
          }
        }

        const stopAt = stopNow + fadeSec;
        try {
          source.stop(stopAt);
        } catch {
          // already stopped
        }
        for (const aux of auxSources) {
          try {
            aux.stop(stopAt);
          } catch {
            // already stopped
          }
        }
        auxSources.length = 0;
      };

      let resolved = false;
      const finish = () => {
        if (resolved) return;
        resolved = true;
        resolve();
      };

      this.activeVoiceCleanup = cleanupVoice;
      this.activeSpeechResolve = finish;

      this.currentMood = mood;
      this.setSpeaking(true);

      source.onended = () => {
        cleanupVoice(false);
        if (runId === this.speechRunId) {
          if (this.activeSource === source) {
            this.activeSource = null;
          }
          if (this.activeVoiceCleanup === cleanupVoice) {
            this.activeVoiceCleanup = null;
          }
          if (this.activeSpeechResolve === finish) {
            this.activeSpeechResolve = null;
          }
          this.setSpeaking(false);
        }
        finish();
      };

      const durationMs = Math.round(
        ((audioBuffer.duration || 0) / source.playbackRate.value) * 1000
      );
      source.start(now);
      options?.onPlaybackStart?.(durationMs);
    });
  }

  /** Replays a RAM-only player voice clip through a quiet haunted tape / phone DSP chain. */
  public async playPlayerVoiceEcho(
    blob: Blob,
    dspProfile: 'haunted_tape' | 'phone_call' = 'haunted_tape'
  ): Promise<boolean> {
    if (this.muted || !this.ctx || !this.sfxGain || blob.size < 100) {
      return false;
    }

    const ctx = this.ctx;
    const sfxGain = this.sfxGain;
    let audioBuffer: AudioBuffer;
    try {
      const arr = await blob.arrayBuffer();
      audioBuffer = await ctx.decodeAudioData(arr);
    } catch {
      return false;
    }

    if (this.muted || this.ctx !== ctx || this.sfxGain !== sfxGain) {
      return false;
    }

    const now = ctx.currentTime;
    const playDuration = Math.min(audioBuffer.duration || 0, 4.0);
    if (playDuration <= 0.05) return false;

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.playbackRate.value = dspProfile === 'haunted_tape' ? 0.92 : 0.98;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 320;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2400;

    const delay = ctx.createDelay(0.5);
    delay.delayTime.value = 0.18;

    const echoGain = ctx.createGain();
    echoGain.gain.value = 0.24;

    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(-0.45, now);
    panner.pan.linearRampToValueAtTime(0.45, now + playDuration);

    const outGain = ctx.createGain();
    outGain.gain.setValueAtTime(0.22, now);
    outGain.gain.setValueAtTime(0.22, now + Math.max(0.05, playDuration - 0.18));
    outGain.gain.linearRampToValueAtTime(0.0001, now + playDuration);

    source.connect(hp);
    hp.connect(lp);
    lp.connect(panner);
    lp.connect(delay);
    delay.connect(echoGain);
    echoGain.connect(panner);
    panner.connect(outGain);
    outGain.connect(sfxGain);

    const entry: ActiveSfxEntry = { source, gain: outGain };
    this.activeSfx.add(entry);
    source.onended = () => {
      this.activeSfx.delete(entry);
      try {
        outGain.disconnect();
      } catch {
        // already disconnected
      }
    };

    source.start(now, 0, playDuration);
    return true;
  }

  public async playWavBase64(
    base64: string,
    isTapeEffect: boolean
  ): Promise<void> {
    return this.playAudioBase64(base64, isTapeEffect);
  }

  // False only when the browser has loaded its voice list and none of them is Thai
  public canSpeakThaiInBrowser(): boolean {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return false;
    }
    const voices = window.speechSynthesis.getVoices();
    if (voices.length === 0) return true;
    return voices.some((voice) =>
      voice.lang.toLowerCase().replace('_', '-').startsWith('th')
    );
  }

  private pickThaiVoice(): SpeechSynthesisVoice | null {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return null;
    }
    const voices = window.speechSynthesis.getVoices();
    const thaiVoices = voices.filter((v) =>
      v.lang.toLowerCase().replace('_', '-').startsWith('th')
    );
    if (thaiVoices.length === 0) return null;
    return (
      thaiVoices.find((v) => v.lang.toLowerCase().replace('_', '-') === 'th-th') ??
      thaiVoices[0]
    );
  }

  private clearPendingTtsTimers(): void {
    if (this.pendingTtsTimer) {
      clearTimeout(this.pendingTtsTimer);
      this.pendingTtsTimer = null;
    }
    if (this.pendingTtsSafetyTimer) {
      clearTimeout(this.pendingTtsSafetyTimer);
      this.pendingTtsSafetyTimer = null;
    }
  }

  public playBrowserTtsFallback(
    text: string,
    speaker: SpeakerId,
    mood: MoodType,
    options?: { onPlaybackStart?: (durationMs: number) => void }
  ): Promise<void> {
    const runId = ++this.speechRunId;
    this.stopActiveVoice(false);
    this.clearPendingTtsTimers();

    const readingMs = Math.max(1800, Math.round(text.length * 85));

    if (
      typeof window === 'undefined' ||
      !('speechSynthesis' in window) ||
      this.muted ||
      !this.canSpeakThaiInBrowser()
    ) {
      options?.onPlaybackStart?.(readingMs);
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          resolve();
        }, readingMs);
        this.activeSpeechResolve = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    }

    return new Promise((resolve) => {
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        this.clearPendingTtsTimers();
        if (this.activeSpeechResolve === finish) {
          this.activeSpeechResolve = null;
        }
        resolve();
      };
      this.activeSpeechResolve = finish;

      window.speechSynthesis.cancel();

      const startSpeaking = () => {
        if (runId !== this.speechRunId) {
          finish();
          return;
        }

        const spokenLine = normalizeThaiForTts(text) || text;
        const utterance = new SpeechSynthesisUtterance(spokenLine);
        utterance.lang = 'th-TH';
        utterance.volume = this.masterVolume;

        const thaiVoice = this.pickThaiVoice();
        if (thaiVoice) {
          utterance.voice = thaiVoice;
        }

        let rate = 0.96;
        let pitch = 1.0;

        if (speaker === 'narrator') {
          rate = 0.94;
          pitch = 0.95;
        } else if (speaker === 'knight') {
          rate = 0.95;
          pitch = 0.92;
        } else if (speaker === 'mint') {
          rate = 1.0;
          pitch = 1.04;
        } else if (speaker === 'tape') {
          rate = 0.92;
          pitch = 1.0;
        }

        if (mood === 'panic') rate += 0.08;
        if (mood === 'whisper') rate -= 0.04;

        utterance.rate = Math.max(0.65, Math.min(1.3, rate));
        utterance.pitch = Math.max(0.6, Math.min(1.4, pitch));

        this.currentMood = mood;
        this.setSpeaking(true);

        const safetyMs = Math.max(3500, text.length * 140);
        this.pendingTtsSafetyTimer = setTimeout(() => {
          window.speechSynthesis.cancel();
          if (runId === this.speechRunId) {
            this.setSpeaking(false);
          }
          finish();
        }, safetyMs);

        utterance.onend = () => {
          if (runId === this.speechRunId) {
            this.setSpeaking(false);
          }
          finish();
        };
        utterance.onerror = () => {
          if (runId === this.speechRunId) {
            this.setSpeaking(false);
          }
          finish();
        };

        options?.onPlaybackStart?.(readingMs);
        window.speechSynthesis.resume();
        window.speechSynthesis.speak(utterance);
      };

      const launchWithVoices = () => {
        if (runId !== this.speechRunId) {
          finish();
          return;
        }
        const voices = window.speechSynthesis.getVoices();
        if (voices.length === 0 && typeof window.speechSynthesis.addEventListener === 'function') {
          let started = false;
          const onVoicesChanged = () => {
            if (started) return;
            started = true;
            window.speechSynthesis.removeEventListener('voiceschanged', onVoicesChanged);
            startSpeaking();
          };
          window.speechSynthesis.addEventListener('voiceschanged', onVoicesChanged);
          // Fallback if voiceschanged never fires
          this.pendingTtsTimer = setTimeout(() => {
            if (started) return;
            started = true;
            window.speechSynthesis.removeEventListener('voiceschanged', onVoicesChanged);
            startSpeaking();
          }, 150);
        } else {
          startSpeaking();
        }
      };

      // Defer speak() by 20ms after cancel() to avoid Chrome/Safari silent-drop bug
      this.pendingTtsTimer = setTimeout(launchWithVoices, 20);
    });
  }

  public stopSpeech(): void {
    this.speechRunId += 1;
    this.clearPendingFoley();
    this.clearPendingTtsTimers();
    this.stopActiveVoice(false);
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    this.setSpeaking(false);
  }

  public getWaveformData(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyser) return false;
    this.analyser.getByteTimeDomainData(target);
    return true;
  }

  public dispose(): void {
    this.speechRunId += 1;
    this.clearPendingFoley();
    this.clearPendingTtsTimers();
    this.stopActiveVoice(true);
    this.stopAllSfx(10);
    this.stopThinkingLoop();
    this.stopHeartbeat();
    if (this.droneLoop) {
      this.droneLoop.stop();
      this.droneLoop = null;
    }
    for (const osc of this.droneOscs) {
      try {
        osc.stop();
      } catch {
        // already stopped
      }
    }
    this.droneOscs = [];
    if (this.rainBed) {
      for (const loop of this.rainBed.loops) loop.stop();
      for (const src of this.rainBed.sources) {
        try {
          src.stop();
        } catch {
          // already stopped
        }
      }
      this.rainBed = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.ambienceReady = false;
    this.initialized = false;
  }
}
