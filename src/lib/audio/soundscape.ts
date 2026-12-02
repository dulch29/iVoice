import type { MoodType, SfxCue, SpeakerId } from '@/stories/types';

/**
 * Client-only Web Audio API procedural soundscape, ducking, SFX,
 * and voice playback engine for Project iVoice.
 */
export class HorrorAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private droneGain: GainNode | null = null;
  private droneFilter: BiquadFilterNode | null = null;
  private voiceGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;

  private activeSource: AudioBufferSourceNode | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  private muted = false;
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
    this.masterGain.gain.value = this.muted ? 0 : 0.85;
    this.masterGain.connect(ctx.destination);

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 128;
    this.analyser.smoothingTimeConstant = 0.78;
    this.analyser.connect(this.masterGain);

    this.voiceGain = ctx.createGain();
    this.voiceGain.gain.value = 1.0;
    this.voiceGain.connect(this.analyser);

    this.ambientGain = ctx.createGain();
    this.ambientGain.gain.value = 0.22;
    this.ambientGain.connect(this.masterGain);

    this.startRainBed(ctx, this.ambientGain);
    this.startDroneBed(ctx, this.ambientGain);
    this.setTension(this.tension);
  }

  private startRainBed(ctx: AudioContext, destination: AudioNode): void {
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
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.045;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = 'bandpass';
    rainFilter.frequency.value = 1150;
    rainFilter.Q.value = 0.65;

    const rainGain = ctx.createGain();
    rainGain.gain.value = 0.55;

    noise.connect(rainFilter);
    rainFilter.connect(rainGain);
    rainGain.connect(destination);
    noise.start();
  }

  private startDroneBed(ctx: AudioContext, destination: AudioNode): void {
    this.droneFilter = ctx.createBiquadFilter();
    this.droneFilter.type = 'lowpass';
    this.droneFilter.frequency.value = 180;

    this.droneGain = ctx.createGain();
    this.droneGain.gain.value = 0.08;

    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.value = 55;

    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = 82.41;
    osc2.detune.value = -7;

    osc1.connect(this.droneFilter);
    osc2.connect(this.droneFilter);
    this.droneFilter.connect(this.droneGain);
    this.droneGain.connect(destination);

    osc1.start();
    osc2.start();
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(
        muted ? 0 : 0.85,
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
    const baseLevel = 0.16 + (this.tension / 100) * 0.16;
    const target = isSpeaking ? baseLevel * 0.42 : baseLevel;
    this.ambientGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.18);
  }

  public setTension(tension: number): void {
    this.tension = Math.max(0, Math.min(100, tension));
    if (this.ctx && this.droneGain && this.droneFilter && this.ambientGain) {
      const now = this.ctx.currentTime;
      const ratio = this.tension / 100;
      this.droneGain.gain.setTargetAtTime(0.05 + ratio * 0.22, now, 0.4);
      this.droneFilter.frequency.setTargetAtTime(140 + ratio * 260, now, 0.4);

      const baseLevel = 0.16 + ratio * 0.16;
      const target = this.speaking ? baseLevel * 0.42 : baseLevel;
      this.ambientGain.gain.setTargetAtTime(target, now, 0.3);
    }

    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }

    if (this.tension >= 55 && typeof window !== 'undefined') {
      const intervalMs = Math.max(620, 1250 - (this.tension - 55) * 12);
      this.heartbeatTimer = setInterval(() => {
        if (!this.muted && this.ctx && this.ctx.state === 'running') {
          this.triggerHeartbeat(0.14 + (this.tension / 100) * 0.15);
        }
      }, intervalMs);
    }
  }

  private triggerHeartbeat(volume = 0.22): void {
    if (!this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const thump = (offset: number, peak: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(68, now + offset);
      osc.frequency.exponentialRampToValueAtTime(34, now + offset + 0.14);

      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.exponentialRampToValueAtTime(peak, now + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.18);

      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(now + offset);
      osc.stop(now + offset + 0.2);
    };

    thump(0, volume);
    thump(0.19, volume * 0.65);
  }

  public playSfx(cue?: SfxCue): void {
    if (!cue || cue === 'none' || !this.ctx || !this.masterGain || this.muted) {
      return;
    }
    const ctx = this.ctx;
    const now = ctx.currentTime;

    switch (cue) {
      case 'tape_click': {
        this.noiseBurst(0.04, 1800, 0.25, 0);
        this.toneBurst(320, 140, 0.05, 'square', 0.12, 0.02);
        break;
      }
      case 'door_lock': {
        this.toneBurst(180, 90, 0.07, 'triangle', 0.28, 0);
        this.noiseBurst(0.05, 900, 0.22, 0.03);
        break;
      }
      case 'knock': {
        this.toneBurst(130, 55, 0.12, 'sine', 0.3, 0);
        this.toneBurst(125, 52, 0.12, 'sine', 0.26, 0.24);
        this.toneBurst(120, 50, 0.14, 'sine', 0.28, 0.48);
        break;
      }
      case 'footsteps': {
        this.noiseBurst(0.07, 420, 0.18, 0);
        this.noiseBurst(0.07, 380, 0.15, 0.36);
        this.noiseBurst(0.07, 410, 0.17, 0.72);
        break;
      }
      case 'power_out': {
        this.toneBurst(240, 42, 0.55, 'sawtooth', 0.2, 0);
        this.noiseBurst(0.18, 700, 0.16, 0.05);
        break;
      }
      case 'phone_buzz': {
        this.toneBurst(145, 142, 0.22, 'sawtooth', 0.12, 0);
        this.toneBurst(145, 142, 0.22, 'sawtooth', 0.12, 0.34);
        break;
      }
      case 'heartbeat_spike': {
        this.triggerHeartbeat(0.36);
        break;
      }
      case 'whisper_sting': {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(520, now);
        osc.frequency.exponentialRampToValueAtTime(210, now + 0.9);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.11, now + 0.15);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
        osc.connect(gain);
        gain.connect(this.masterGain);
        osc.start(now);
        osc.stop(now + 1.0);
        break;
      }
    }
  }

  private toneBurst(
    startFreq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay: number
  ): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);

    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  private noiseBurst(
    duration: number,
    centerFreq: number,
    volume: number,
    delay: number
  ): void {
    if (!this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = centerFreq;
    filter.Q.value = 1.4;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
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

    return new Promise((resolve) => {
      if (!this.ctx || !this.voiceGain) {
        resolve();
        return;
      }

      const ctx = this.ctx;
      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      this.activeSource = source;

      // Spatial stereo panning per character for headphone immersion
      const panner = ctx.createStereoPanner();
      const now = ctx.currentTime;
      const clipDuration = Math.max(1.2, audioBuffer.duration || 2.5);

      if (speaker === 'mint') {
        panner.pan.setValueAtTime(-0.35, now);
      } else if (speaker === 'knight') {
        panner.pan.setValueAtTime(0.35, now);
      } else if (speaker === 'tape' || isTapeEffect) {
        panner.pan.setValueAtTime(-0.45, now);
        panner.pan.linearRampToValueAtTime(0.45, now + clipDuration * 0.55);
        panner.pan.linearRampToValueAtTime(-0.25, now + clipDuration);
      } else {
        panner.pan.setValueAtTime(0, now);
      }

      panner.connect(this.voiceGain);

      let hissSource: AudioBufferSourceNode | null = null;

      if (isTapeEffect) {
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 350;

        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 2600;

        source.connect(hp);
        hp.connect(lp);
        lp.connect(panner);

        // Subtle cassette hiss layer while tape voice plays
        const hissLen = Math.max(1, Math.floor(ctx.sampleRate * 1.5));
        const hissBuf = ctx.createBuffer(1, hissLen, ctx.sampleRate);
        const hissData = hissBuf.getChannelData(0);
        for (let i = 0; i < hissLen; i++) {
          hissData[i] = (Math.random() * 2 - 1) * 0.012;
        }
        hissSource = ctx.createBufferSource();
        hissSource.buffer = hissBuf;
        hissSource.loop = true;

        const hissFilter = ctx.createBiquadFilter();
        hissFilter.type = 'bandpass';
        hissFilter.frequency.value = 2200;
        hissFilter.Q.value = 0.8;

        hissSource.connect(hissFilter);
        hissFilter.connect(panner);
        hissSource.start();
      } else {
        source.connect(panner);
      }

      this.setSpeaking(true);
      source.onended = () => {
        if (hissSource) {
          try {
            hissSource.stop();
          } catch {
            // already stopped
          }
        }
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

  public playBrowserTtsFallback(
    text: string,
    speaker: SpeakerId,
    mood: MoodType
  ): Promise<void> {
    if (
      typeof window === 'undefined' ||
      !('speechSynthesis' in window) ||
      this.muted
    ) {
      return new Promise((resolve) => setTimeout(resolve, 1400));
    }

    return new Promise((resolve) => {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'th-TH';

      // Mood & speaker modulation for Thai Web Speech fallback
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
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.initialized = false;
  }
}
