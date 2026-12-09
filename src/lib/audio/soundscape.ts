import { normalizeThaiForTts } from '@/lib/ai/thai-tts-normalize';
import type {
  AmbientProfile,
  MoodType,
  SfxCue,
  SpeakerId,
} from '@/stories/types';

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
};

const SFX_GAIN_SCALE: Partial<Record<Exclude<SfxCue, 'none'>, number>> = {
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
};

// Keeps Thai voice-over on top: ambience and SFX both sit lower while a voice line plays
const SPEECH_AMBIENT_DUCK = 0.38;
const SFX_LEVEL = 0.8;
const SFX_LEVEL_DUCKED = 0.5;

/**
 * Client-only Web Audio API soundscape, spatial voice playback, ducking,
 * and ElevenLabs SFX v3 playback engine for Project iVoice.
 */
export class HorrorAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private droneGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private voiceGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;

  private sfxBuffers = new Map<string, AudioBuffer>();
  private activeSource: AudioBufferSourceNode | null = null;
  private activeAuxSources: AudioScheduledSourceNode[] = [];
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private thinkingNodes: {
    osc: OscillatorNode;
    lfo: OscillatorNode;
    gain: GainNode;
  } | null = null;

  private ambientProfile: AmbientProfile = 'room';
  private rainBuffer: AudioBuffer | null = null;
  private carRainBuffer: AudioBuffer | null = null;
  private carRainRequested = false;
  private ambienceReady = false;
  private rainBed: {
    gain: GainNode;
    sources: AudioScheduledSourceNode[];
  } | null = null;

  private muted = false;
  private masterVolume = 0.88;
  private tension = 25;
  private speaking = false;
  private initialized = false;

  public async init(): Promise<void> {
    if (typeof window === 'undefined') return;

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      this.ctx = new AudioCtx();
    }

    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    if (this.initialized) return;
    this.initialized = true;

    const ctx = this.ctx;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : this.masterVolume;
    this.masterGain.connect(ctx.destination);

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

    this.ambientGain = ctx.createGain();
    this.ambientGain.gain.value = 0.34;
    this.ambientGain.connect(this.masterGain);

    this.droneGain = ctx.createGain();
    this.droneGain.gain.value = 0.14;
    this.droneGain.connect(this.ambientGain);

    void this.preloadAllAudio();
    this.setTension(this.tension);
  }

  private async loadAudioBuffer(url: string): Promise<AudioBuffer | null> {
    if (!this.ctx) return null;
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const arr = await res.arrayBuffer();
      return await this.ctx.decodeAudioData(arr);
    } catch {
      return null;
    }
  }

  private async preloadAllAudio(): Promise<void> {
    if (!this.ctx || !this.ambientGain || !this.droneGain) return;

    const [rainBuf, droneBuf] = await Promise.all([
      this.loadAudioBuffer('/audio/ambient/rain_loop.mp3'),
      this.loadAudioBuffer('/audio/ambient/drone_loop.mp3'),
    ]);

    this.rainBuffer = rainBuf;
    this.ambienceReady = true;
    await this.startRainBed();

    if (this.ctx && this.droneGain) {
      if (droneBuf) {
        const droneSrc = this.ctx.createBufferSource();
        droneSrc.buffer = droneBuf;
        droneSrc.loop = true;
        droneSrc.connect(this.droneGain);
        droneSrc.start();
      } else {
        this.startProceduralDroneFallback(this.ctx, this.droneGain);
      }
    }

    // Preload all 8 ElevenLabs SFX v3 cues in the background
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
    if (this.ambienceReady) void this.startRainBed();
  }

  private loopBuffer(
    ctx: AudioContext,
    buffer: AudioBuffer,
    destination: AudioNode
  ): AudioScheduledSourceNode {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.connect(destination);
    src.start();
    return src;
  }

  private async startRainBed(): Promise<void> {
    const profile = this.ambientProfile;

    if (profile === 'car' && !this.carRainRequested) {
      this.carRainRequested = true;
      this.carRainBuffer = await this.loadAudioBuffer(
        '/audio/ambient/car_rain_loop.mp3'
      );
    }
    if (profile !== this.ambientProfile) return;

    const ctx = this.ctx;
    const ambientGain = this.ambientGain;
    if (!ctx || !ambientGain) return;

    this.stopRainBed();

    const bed = ctx.createGain();
    bed.gain.value = 0;
    bed.connect(ambientGain);
    bed.gain.setTargetAtTime(profile === 'car' ? 0.7 : 0.72, ctx.currentTime, 0.4);

    const sources: AudioScheduledSourceNode[] = [];
    if (profile === 'car' && this.carRainBuffer) {
      sources.push(this.loopBuffer(ctx, this.carRainBuffer, bed));
    } else if (profile === 'car') {
      // car_rain_loop.mp3 not generated yet: muffle the room rain and add a low engine rumble
      const cabin = ctx.createBiquadFilter();
      cabin.type = 'lowpass';
      cabin.frequency.value = 800;
      cabin.connect(bed);
      sources.push(
        this.rainBuffer
          ? this.loopBuffer(ctx, this.rainBuffer, cabin)
          : this.startProceduralRainFallback(ctx, cabin)
      );
      sources.push(this.startProceduralEngineRumble(ctx, bed));
    } else {
      sources.push(
        this.rainBuffer
          ? this.loopBuffer(ctx, this.rainBuffer, bed)
          : this.startProceduralRainFallback(ctx, bed)
      );
    }

    this.rainBed = { gain: bed, sources };
  }

  private stopRainBed(): void {
    const bed = this.rainBed;
    if (!bed || !this.ctx) return;
    this.rainBed = null;

    const now = this.ctx.currentTime;
    bed.gain.gain.cancelScheduledValues(now);
    bed.gain.gain.setTargetAtTime(0, now, 0.25);
    setTimeout(() => {
      for (const source of bed.sources) {
        try {
          source.stop();
        } catch {
          // already stopped
        }
      }
      bed.gain.disconnect();
    }, 1800);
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
  ): void {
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
  }

  public setMasterVolume(volume: number): void {
    this.masterVolume = Math.max(0, Math.min(1, volume));
    if (this.ctx && this.masterGain && !this.muted) {
      this.masterGain.gain.setTargetAtTime(
        this.masterVolume,
        this.ctx.currentTime,
        0.05
      );
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(
        muted ? 0 : this.masterVolume,
        this.ctx.currentTime,
        0.05
      );
    }
    if (muted && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setSpeaking(isSpeaking: boolean): void {
    this.speaking = isSpeaking;
    if (!this.ctx || !this.ambientGain) return;
    const now = this.ctx.currentTime;
    const baseLevel = 0.28 + (this.tension / 100) * 0.2;
    const target = isSpeaking ? baseLevel * SPEECH_AMBIENT_DUCK : baseLevel;
    this.ambientGain.gain.setTargetAtTime(target, now, 0.18);
    this.sfxGain?.gain.setTargetAtTime(
      isSpeaking ? SFX_LEVEL_DUCKED : SFX_LEVEL,
      now,
      0.12
    );
  }

  public stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  public setTension(tension: number): void {
    this.tension = Math.max(0, Math.min(100, tension));
    if (this.ctx && this.droneGain && this.ambientGain) {
      const now = this.ctx.currentTime;
      const ratio = this.tension / 100;
      this.droneGain.gain.setTargetAtTime(0.1 + ratio * 0.36, now, 0.4);

      const baseLevel = 0.28 + ratio * 0.2;
      const target = this.speaking ? baseLevel * SPEECH_AMBIENT_DUCK : baseLevel;
      this.ambientGain.gain.setTargetAtTime(target, now, 0.3);
    }

    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }

    if (this.tension >= 65 && typeof window !== 'undefined') {
      const intervalMs = Math.max(1200, 2600 - (this.tension - 65) * 35);
      this.heartbeatTimer = setInterval(() => {
        if (!this.muted && this.ctx && this.ctx.state === 'running') {
          this.playSfx('heartbeat_spike');
        }
      }, intervalMs);
    }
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
      src.start();
      return;
    }

    // Emergency minimal fallback if audio file hasn't finished preloading
    if (cue === 'tape_click' || cue === 'door_lock') {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(160, now);
      osc.frequency.exponentialRampToValueAtTime(75, now + 0.06);
      gain.gain.setValueAtTime(0.15, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.08);
    } else if (cue === 'radio_static') {
      this.playProceduralRadioStatic();
    }
  }

  // Used until radio_static.mp3 has been generated, so the Highway opening isn't silent
  private playProceduralRadioStatic(): void {
    const ctx = this.ctx;
    const sfxGain = this.sfxGain;
    if (!ctx || !sfxGain) return;

    const now = ctx.currentTime;
    const duration = 1.6;
    const length = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;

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
    src.start(now);
  }

  public playClueChime(): void {
    const ctx = this.ctx;
    const sfxGain = this.sfxGain;
    if (!ctx || !sfxGain || this.muted) return;

    const now = ctx.currentTime;
    [659.25, 987.77].forEach((frequency, index) => {
      const start = now + index * 0.14;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = frequency;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.05, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.5);

      osc.connect(gain);
      gain.connect(sfxGain);
      osc.start(start);
      osc.stop(start + 0.55);
    });
  }

  public playReadyChime(): void {
    const ctx = this.ctx;
    const sfxGain = this.sfxGain;
    if (!ctx || !sfxGain || this.muted) return;

    const now = ctx.currentTime;
    [520, 660].forEach((frequency, index) => {
      const start = now + index * 0.08;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = frequency;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.09, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.14);

      osc.connect(gain);
      gain.connect(sfxGain);
      osc.start(start);
      osc.stop(start + 0.16);
    });
  }

  public startThinkingLoop(): void {
    const ctx = this.ctx;
    const sfxGain = this.sfxGain;
    if (!ctx || !sfxGain || this.muted || this.thinkingNodes) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = 110;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.4;

    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.015;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.032, now + 0.4);

    lfo.connect(lfoGain);
    lfoGain.connect(gain.gain);
    osc.connect(gain);
    gain.connect(sfxGain);

    osc.start(now);
    lfo.start(now);
    this.thinkingNodes = { osc, lfo, gain };
  }

  public stopThinkingLoop(): void {
    if (!this.thinkingNodes || !this.ctx) return;
    const { osc, lfo, gain } = this.thinkingNodes;
    this.thinkingNodes = null;
    const now = this.ctx.currentTime;
    try {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(Math.max(gain.gain.value, 0.0001), now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
      osc.stop(now + 0.2);
      lfo.stop(now + 0.2);
    } catch {
      // already stopped
    }
  }

  public playImmediateAck(ambience: AmbientProfile): void {
    if (this.muted) return;
    this.playSfx(ambience === 'car' ? 'radio_static' : 'tape_click');
  }

  /** Subtle mechanical VHS/tape-deck UI click for Fears-to-Fathom menu navigation. */
  public playUiClick(type: 'hover' | 'select' | 'back' = 'select'): void {
    if (this.muted || !this.ctx || !this.sfxGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    if (type === 'hover') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(340, now + 0.025);
      gain.gain.setValueAtTime(0.022, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.028);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.032);
      return;
    }

    osc.type = 'triangle';
    const startFreq = type === 'back' ? 240 : 320;
    const endFreq = type === 'back' ? 110 : 145;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + 0.045);
    gain.gain.setValueAtTime(0.075, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.052);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.058);
  }

  /** Walkie-talkie / tape recorder relay click when opening or closing mic. */
  public playMicClick(state: 'open' | 'close'): void {
    if (this.muted || !this.ctx || !this.sfxGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    if (state === 'open') {
      osc.frequency.setValueAtTime(680, now);
      osc.frequency.setValueAtTime(920, now + 0.018);
    } else {
      osc.frequency.setValueAtTime(760, now);
      osc.frequency.setValueAtTime(480, now + 0.018);
    }
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1400;
    filter.Q.value = 1.6;

    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.05);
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
    this.ambientGain.gain.setTargetAtTime(0.14, now, 0.45);
    this.droneGain.gain.setTargetAtTime(0.06, now, 0.45);
  }

  public stopMenuAmbience(): void {
    if (!this.ctx || !this.ambientGain || !this.droneGain) return;
    const now = this.ctx.currentTime;
    this.ambientGain.gain.setTargetAtTime(0.0001, now, 0.25);
    this.droneGain.gain.setTargetAtTime(0.0001, now, 0.25);
  }

  public playCrisisTick(urgent: boolean): void {
    const ctx = this.ctx;
    const sfxGain = this.sfxGain;
    if (!ctx || !sfxGain || this.muted) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = urgent ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(urgent ? 120 : 75, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.12);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(urgent ? 0.14 : 0.08, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);

    osc.connect(gain);
    gain.connect(sfxGain);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  public async playAudioUrl(
    url: string,
    isTapeEffect: boolean,
    speaker: SpeakerId = isTapeEffect ? 'tape' : 'narrator'
  ): Promise<boolean> {
    await this.init();
    if (!this.ctx || !this.voiceGain) return false;

    let audioBuffer = this.sfxBuffers.get(`voice:${url}`) ?? null;
    if (!audioBuffer) {
      audioBuffer = await this.loadAudioBuffer(url);
      if (audioBuffer) {
        this.sfxBuffers.set(`voice:${url}`, audioBuffer);
      }
    }
    if (!audioBuffer) return false;

    await this.playDecodedVoiceBuffer(audioBuffer, isTapeEffect, speaker);
    return true;
  }

  public async playAudioBase64(
    base64: string,
    isTapeEffect: boolean,
    speaker: SpeakerId = isTapeEffect ? 'tape' : 'narrator'
  ): Promise<void> {
    await this.init();
    if (!this.ctx || !this.voiceGain) return;

    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }

    const audioBuffer = await this.ctx.decodeAudioData(bytes.buffer.slice(0));
    await this.playDecodedVoiceBuffer(audioBuffer, isTapeEffect, speaker);
  }

  private playDecodedVoiceBuffer(
    audioBuffer: AudioBuffer,
    isTapeEffect: boolean,
    speaker: SpeakerId
  ): Promise<void> {
    return new Promise((resolve) => {
      if (!this.ctx || !this.voiceGain) {
        resolve();
        return;
      }

      const ctx = this.ctx;
      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      // Natural cadence per role (avoid speeding up voices which sounds metallic/chipmunky)
      source.playbackRate.value =
        speaker === 'narrator'
          ? 0.96
          : speaker === 'knight'
            ? 0.95
            : speaker === 'mint'
              ? 0.99
              : 0.88;
      this.activeSource = source;
      const auxSources: AudioScheduledSourceNode[] = [];
      this.activeAuxSources = auxSources;

      // Spatial stereo panning per character for headphone immersion
      const panner = ctx.createStereoPanner();
      const now = ctx.currentTime;
      const clipDuration = Math.max(1.2, audioBuffer.duration || 2.5);

      if (speaker === 'mint') {
        panner.pan.setValueAtTime(-0.35, now);
      } else if (speaker === 'knight') {
        panner.pan.setValueAtTime(0.35, now);
      } else if (speaker === 'tape' || isTapeEffect) {
        panner.pan.setValueAtTime(-0.55, now);
        panner.pan.linearRampToValueAtTime(0.55, now + clipDuration * 0.55);
        panner.pan.linearRampToValueAtTime(-0.3, now + clipDuration);
      } else {
        panner.pan.setValueAtTime(0, now);
      }

      panner.connect(this.voiceGain);

      if (isTapeEffect) {
        // 1. Cassette bandpass + eerie unstable tape flutter (LFO on playbackRate)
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
        flutterDepth.gain.value = 0.011;
        flutterLfo.connect(flutterDepth);
        flutterDepth.connect(source.playbackRate);
        flutterLfo.start(now);
        auxSources.push(flutterLfo);

        source.connect(hp);
        hp.connect(lp);
        lp.connect(panner);

        // 2. Haunted hallway slapback echo
        const delay = ctx.createDelay(0.5);
        delay.delayTime.value = 0.16;
        const echoFilter = ctx.createBiquadFilter();
        echoFilter.type = 'lowpass';
        echoFilter.frequency.value = 1350;
        const echoGain = ctx.createGain();
        echoGain.gain.value = 0.36;

        lp.connect(delay);
        delay.connect(echoFilter);
        echoFilter.connect(echoGain);
        echoGain.connect(panner);
        echoGain.connect(delay);

        // 3. Detuned ghostly shadow-whisper double voice in opposite ear
        const shadowSource = ctx.createBufferSource();
        shadowSource.buffer = audioBuffer;
        shadowSource.playbackRate.value = 0.82;
        const shadowFilter = ctx.createBiquadFilter();
        shadowFilter.type = 'lowpass';
        shadowFilter.frequency.value = 1500;
        const shadowGain = ctx.createGain();
        shadowGain.gain.value = 0.28;
        const shadowPan = ctx.createStereoPanner();
        shadowPan.pan.value = 0.55;

        shadowSource.connect(shadowFilter);
        shadowFilter.connect(shadowGain);
        shadowGain.connect(shadowPan);
        shadowPan.connect(this.voiceGain);
        shadowSource.start(now + 0.085);
        auxSources.push(shadowSource);

        // 4. Analog cassette hiss bed while tape voice plays
        const hissLen = Math.max(1, Math.floor(ctx.sampleRate * 1.5));
        const hissBuf = ctx.createBuffer(1, hissLen, ctx.sampleRate);
        const hissData = hissBuf.getChannelData(0);
        for (let i = 0; i < hissLen; i++) {
          hissData[i] = (Math.random() * 2 - 1) * 0.026;
        }
        const hissSource = ctx.createBufferSource();
        hissSource.buffer = hissBuf;
        hissSource.loop = true;

        const hissFilter = ctx.createBiquadFilter();
        hissFilter.type = 'bandpass';
        hissFilter.frequency.value = 1900;
        hissFilter.Q.value = 0.9;

        hissSource.connect(hissFilter);
        hissFilter.connect(panner);
        hissSource.start(now);
        auxSources.push(hissSource);
      } else if (speaker === 'knight' || speaker === 'mint' || speaker === 'narrator') {
        // Warm de-harshing vocal EQ per role to smooth metallic TTS sheen
        const warmth = ctx.createBiquadFilter();
        warmth.type = 'lowshelf';
        warmth.frequency.value =
          speaker === 'narrator' ? 150 : speaker === 'mint' ? 220 : 180;
        warmth.gain.value =
          speaker === 'narrator' ? 3.0 : speaker === 'mint' ? 2.5 : 3.5;

        const deharsh = ctx.createBiquadFilter();
        deharsh.type = 'highshelf';
        deharsh.frequency.value =
          speaker === 'narrator' ? 4200 : speaker === 'mint' ? 3400 : 3800;
        deharsh.gain.value =
          speaker === 'narrator' ? -3.0 : speaker === 'mint' ? -5.0 : -4.0;

        source.connect(warmth);
        warmth.connect(deharsh);
        deharsh.connect(panner);
      } else {
        source.connect(panner);
      }

      const stopAux = () => {
        for (const aux of auxSources) {
          try {
            aux.stop();
          } catch {
            // already stopped
          }
        }
        auxSources.length = 0;
      };

      this.setSpeaking(true);
      source.onended = () => {
        stopAux();
        if (this.activeSource === source) {
          this.activeSource = null;
        }
        this.setSpeaking(false);
        resolve();
      };

      source.start();
    });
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

  public playBrowserTtsFallback(
    text: string,
    speaker: SpeakerId,
    mood: MoodType
  ): Promise<void> {
    if (
      typeof window === 'undefined' ||
      !('speechSynthesis' in window) ||
      this.muted ||
      !this.canSpeakThaiInBrowser()
    ) {
      // Nothing can be spoken: hold the subtitle for roughly the time it takes to read
      const readingMs = Math.max(1800, Math.round(text.length * 85));
      return new Promise((resolve) => setTimeout(resolve, readingMs));
    }

    return new Promise((resolve) => {
      window.speechSynthesis.cancel();
      const spokenLine = normalizeThaiForTts(text) || text;
      const utterance = new SpeechSynthesisUtterance(spokenLine);
      utterance.lang = 'th-TH';

      let rate = 0.96;
      let pitch = 1.0;

      if (speaker === 'narrator') {
        rate = 0.88;
        pitch = 0.85;
      } else if (speaker === 'knight') {
        rate = 0.9;
        pitch = 0.82;
      } else if (speaker === 'mint') {
        rate = 1.06;
        pitch = 1.15;
      } else if (speaker === 'tape') {
        rate = 0.8;
        pitch = 1.18;
      }

      if (mood === 'panic') rate += 0.1;
      if (mood === 'whisper') rate -= 0.1;

      utterance.rate = Math.max(0.65, Math.min(1.3, rate));
      utterance.pitch = Math.max(0.6, Math.min(1.4, pitch));

      this.setSpeaking(true);
      const safetyTimeout = setTimeout(() => {
        this.setSpeaking(false);
        resolve();
      }, Math.max(3500, text.length * 140));

      utterance.onend = () => {
        clearTimeout(safetyTimeout);
        this.setSpeaking(false);
        resolve();
      };
      utterance.onerror = () => {
        clearTimeout(safetyTimeout);
        this.setSpeaking(false);
        resolve();
      };

      window.speechSynthesis.resume();
      window.speechSynthesis.speak(utterance);
    });
  }

  public stopSpeech(): void {
    if (this.activeSource) {
      try {
        this.activeSource.stop();
      } catch {
        // already stopped
      }
      this.activeSource = null;
    }
    for (const aux of this.activeAuxSources) {
      try {
        aux.stop();
      } catch {
        // already stopped
      }
    }
    this.activeAuxSources = [];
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
    this.stopSpeech();
    this.stopThinkingLoop();
    this.stopHeartbeat();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.rainBed = null;
    this.ambienceReady = false;
    this.initialized = false;
  }
}
