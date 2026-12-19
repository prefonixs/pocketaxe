import type { TonePreset } from '../types/guitar';

interface VoiceOscillator {
  osc: OscillatorNode;
  baseDetune: number;
}

interface ActiveVoice {
  gainNode: GainNode;
  oscillators: VoiceOscillator[];
  cleanup: () => void;
  timeoutId: number;
}

function createOverdriveCurve(drive: number): Float32Array<ArrayBuffer> {
  const samples = 44100;
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  const norm = Math.tanh(drive);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    curve[i] = Math.tanh(drive * x) / norm;
  }
  return curve;
}

function createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    // Slightly decaying white noise for a crisp pick attack transient
    const env = 1 - i / length;
    data[i] = (Math.random() * 2 - 1) * env;
  }
  return buffer;
}

export class GuitarSynth {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private preset: TonePreset = 'acoustic';
  private activeVoices = new Map<number, ActiveVoice>();
  private overdriveCurve: Float32Array<ArrayBuffer> = createOverdriveCurve(6.5);
  private noiseBuffer: AudioBuffer | null = null;
  private currentBendSemitones = 0;

  public async unlock(): Promise<boolean> {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        return false;
      }

      const ctx = new AudioCtx({ latencyHint: 'interactive' });
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-14, ctx.currentTime);
      compressor.knee.setValueAtTime(18, ctx.currentTime);
      compressor.ratio.setValueAtTime(6, ctx.currentTime);
      compressor.attack.setValueAtTime(0.003, ctx.currentTime);
      compressor.release.setValueAtTime(0.14, ctx.currentTime);

      const masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(0.85, ctx.currentTime);

      compressor.connect(masterGain);
      masterGain.connect(ctx.destination);

      this.ctx = ctx;
      this.compressor = compressor;
      this.masterGain = masterGain;
      this.noiseBuffer = createNoiseBuffer(ctx, 0.02);
    }

    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    // Play a tiny silent buffer on unlock to reliably wake audio hardware on Android Chrome.
    if (this.ctx.state === 'running') {
      const silent = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
      const src = this.ctx.createBufferSource();
      src.buffer = silent;
      src.connect(this.ctx.destination);
      src.start(this.ctx.currentTime);
    }

    return this.ctx.state === 'running';
  }

  public isUnlocked(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  public setPreset(preset: TonePreset): void {
    this.preset = preset;
  }

  public getPreset(): TonePreset {
    return this.preset;
  }

  public setBend(semitones: number): void {
    const clamped = Math.min(2, Math.max(-2, semitones));
    this.currentBendSemitones = clamped;
    if (!this.ctx || this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    const bendCents = clamped * 100;
    for (const voice of this.activeVoices.values()) {
      for (const { osc, baseDetune } of voice.oscillators) {
        try {
          osc.detune.setTargetAtTime(baseDetune + bendCents, now, 0.02);
        } catch {
          // Ignore stopped oscillators
        }
      }
    }
  }

  public dampAll(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const dampTime = 0.05;

    for (const [stringIndex, voice] of this.activeVoices.entries()) {
      window.clearTimeout(voice.timeoutId);
      try {
        voice.gainNode.gain.cancelScheduledValues(now);
        const currentVal = Math.max(0.0001, voice.gainNode.gain.value);
        voice.gainNode.gain.setValueAtTime(currentVal, now);
        voice.gainNode.gain.exponentialRampToValueAtTime(0.0001, now + dampTime);
      } catch {
        // Ignore nodes already torn down
      }
      const cleanupTimer = window.setTimeout(() => {
        voice.cleanup();
      }, (dampTime + 0.025) * 1000);
      this.activeVoices.set(stringIndex, {
        ...voice,
        timeoutId: cleanupTimer,
      });
    }
  }

  public pluckString(
    stringIndex: number,
    freq: number,
    rawVelocity: number,
    palmMuted: boolean,
  ): void {
    if (!this.ctx || !this.compressor || this.ctx.state !== 'running') {
      return;
    }

    const velocity = Math.min(1.0, Math.max(0.2, rawVelocity));
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Choke any currently ringing note on the same string
    this.chokeString(stringIndex, now);

    const nodesToDisconnect: AudioNode[] = [];
    const sourcesToStop: (OscillatorNode | AudioBufferSourceNode)[] = [];
    const oscillators: VoiceOscillator[] = [];

    const voiceGain = ctx.createGain();
    voiceGain.gain.setValueAtTime(0.0001, now);
    voiceGain.connect(this.compressor);
    nodesToDisconnect.push(voiceGain);

    const peakGain = this.preset === 'acoustic' ? 0.34 * velocity : 0.28 * velocity;
    const decaySec =
      this.preset === 'acoustic'
        ? palmMuted
          ? 0.14
          : 2.0
        : palmMuted
          ? 0.12
          : 2.4;

    voiceGain.gain.linearRampToValueAtTime(peakGain, now + 0.004);
    voiceGain.gain.exponentialRampToValueAtTime(0.0001, now + decaySec);

    if (this.preset === 'acoustic') {
      this.buildAcousticChain(
        ctx,
        now,
        freq,
        velocity,
        palmMuted,
        decaySec,
        voiceGain,
        nodesToDisconnect,
        sourcesToStop,
        oscillators,
      );
    } else {
      this.buildElectricChain(
        ctx,
        now,
        freq,
        velocity,
        palmMuted,
        decaySec,
        voiceGain,
        nodesToDisconnect,
        sourcesToStop,
        oscillators,
      );
    }

    // Crisp pick-transient noise burst
    if (this.noiseBuffer) {
      const pickSrc = ctx.createBufferSource();
      pickSrc.buffer = this.noiseBuffer;

      const pickFilter = ctx.createBiquadFilter();
      pickFilter.type = 'bandpass';
      pickFilter.frequency.setValueAtTime(
        palmMuted ? Math.min(1200, freq * 3) : Math.min(3600, Math.max(900, freq * 6)),
        now,
      );
      pickFilter.Q.setValueAtTime(1.2, now);

      const pickGain = ctx.createGain();
      const pickAmp = (this.preset === 'acoustic' ? 0.24 : 0.18) * velocity;
      pickGain.gain.setValueAtTime(pickAmp, now);
      pickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.018);

      pickSrc.connect(pickFilter);
      pickFilter.connect(pickGain);
      pickGain.connect(voiceGain);

      pickSrc.start(now);
      pickSrc.stop(now + 0.02);

      sourcesToStop.push(pickSrc);
      nodesToDisconnect.push(pickSrc, pickFilter, pickGain);
    }

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      for (const src of sourcesToStop) {
        try {
          src.stop();
        } catch {
          // Already stopped
        }
      }
      for (const node of nodesToDisconnect) {
        try {
          node.disconnect();
        } catch {
          // Already disconnected
        }
      }
      if (this.activeVoices.get(stringIndex)?.cleanup === cleanup) {
        this.activeVoices.delete(stringIndex);
      }
    };

    const stopAt = now + decaySec + 0.04;
    for (const src of sourcesToStop) {
      if (src instanceof OscillatorNode) {
        src.start(now);
        src.stop(stopAt);
      }
    }

    const timeoutId = window.setTimeout(cleanup, (decaySec + 0.08) * 1000);
    this.activeVoices.set(stringIndex, { gainNode: voiceGain, oscillators, cleanup, timeoutId });
  }

  private buildAcousticChain(
    ctx: AudioContext,
    now: number,
    freq: number,
    velocity: number,
    palmMuted: boolean,
    decaySec: number,
    dest: AudioNode,
    nodesToDisconnect: AudioNode[],
    sourcesToStop: (OscillatorNode | AudioBufferSourceNode)[],
    oscillators: VoiceOscillator[],
  ): void {
    const bendCents = this.currentBendSemitones * 100;

    const oscTri = ctx.createOscillator();
    oscTri.type = 'triangle';
    oscTri.frequency.setValueAtTime(freq, now);
    oscTri.detune.setValueAtTime(bendCents, now);

    const oscSaw = ctx.createOscillator();
    oscSaw.type = 'sawtooth';
    oscSaw.frequency.setValueAtTime(freq, now);
    oscSaw.detune.setValueAtTime(2.5 + bendCents, now);

    const triGain = ctx.createGain();
    triGain.gain.setValueAtTime(0.75, now);

    const sawGain = ctx.createGain();
    sawGain.gain.setValueAtTime(0.28, now);

    const pluckFilter = ctx.createBiquadFilter();
    pluckFilter.type = 'lowpass';
    const startCutoff = palmMuted
      ? Math.min(600, Math.max(260, freq * 2.5))
      : Math.min(6000, Math.max(freq * 2.5, freq * 7 * velocity));
    const endCutoff = palmMuted
      ? Math.min(340, startCutoff)
      : Math.min(2800, Math.max(220, freq * 2.2));
    pluckFilter.frequency.setValueAtTime(startCutoff, now);
    pluckFilter.frequency.exponentialRampToValueAtTime(endCutoff, now + Math.min(decaySec, 0.45));
    pluckFilter.Q.setValueAtTime(palmMuted ? 0.9 : 1.1, now);

    const bodyResonance = ctx.createBiquadFilter();
    bodyResonance.type = 'peaking';
    bodyResonance.frequency.setValueAtTime(200, now);
    bodyResonance.Q.setValueAtTime(1.6, now);
    bodyResonance.gain.setValueAtTime(3.5, now);

    oscTri.connect(triGain);
    oscSaw.connect(sawGain);
    triGain.connect(pluckFilter);
    sawGain.connect(pluckFilter);
    pluckFilter.connect(bodyResonance);
    bodyResonance.connect(dest);

    oscillators.push(
      { osc: oscTri, baseDetune: 0 },
      { osc: oscSaw, baseDetune: 2.5 },
    );
    sourcesToStop.push(oscTri, oscSaw);
    nodesToDisconnect.push(oscTri, oscSaw, triGain, sawGain, pluckFilter, bodyResonance);
  }

  private buildElectricChain(
    ctx: AudioContext,
    now: number,
    freq: number,
    velocity: number,
    palmMuted: boolean,
    decaySec: number,
    dest: AudioNode,
    nodesToDisconnect: AudioNode[],
    sourcesToStop: (OscillatorNode | AudioBufferSourceNode)[],
    oscillators: VoiceOscillator[],
  ): void {
    const bendCents = this.currentBendSemitones * 100;

    const oscMain = ctx.createOscillator();
    oscMain.type = 'sawtooth';
    oscMain.frequency.setValueAtTime(freq, now);
    oscMain.detune.setValueAtTime(bendCents, now);

    const oscDetuned = ctx.createOscillator();
    oscDetuned.type = 'sawtooth';
    oscDetuned.frequency.setValueAtTime(freq, now);
    oscDetuned.detune.setValueAtTime(7 + bendCents, now);

    const oscMix = ctx.createGain();
    oscMix.gain.setValueAtTime(0.65 * (0.65 + 0.35 * velocity), now);

    const secondGain = ctx.createGain();
    secondGain.gain.setValueAtTime(0.45, now);

    const shaper = ctx.createWaveShaper();
    shaper.curve = this.overdriveCurve;
    shaper.oversample = '2x';

    const midBoost = ctx.createBiquadFilter();
    midBoost.type = 'peaking';
    midBoost.frequency.setValueAtTime(900, now);
    midBoost.Q.setValueAtTime(1.3, now);
    midBoost.gain.setValueAtTime(palmMuted ? 2.0 : 5.0, now);

    const cabFilter = ctx.createBiquadFilter();
    cabFilter.type = 'lowpass';
    const startCutoff = palmMuted ? 550 : 3000;
    const endCutoff = palmMuted ? 320 : 2100;
    cabFilter.frequency.setValueAtTime(startCutoff, now);
    cabFilter.frequency.exponentialRampToValueAtTime(endCutoff, now + Math.min(decaySec, 0.6));
    cabFilter.Q.setValueAtTime(palmMuted ? 1.8 : 0.9, now);

    oscMain.connect(oscMix);
    oscDetuned.connect(secondGain);
    secondGain.connect(oscMix);
    oscMix.connect(shaper);
    shaper.connect(midBoost);
    midBoost.connect(cabFilter);
    cabFilter.connect(dest);

    oscillators.push(
      { osc: oscMain, baseDetune: 0 },
      { osc: oscDetuned, baseDetune: 7 },
    );
    sourcesToStop.push(oscMain, oscDetuned);
    nodesToDisconnect.push(oscMain, oscDetuned, secondGain, oscMix, shaper, midBoost, cabFilter);
  }

  private chokeString(stringIndex: number, now: number): void {
    const existing = this.activeVoices.get(stringIndex);
    if (!existing) return;

    window.clearTimeout(existing.timeoutId);
    try {
      existing.gainNode.gain.cancelScheduledValues(now);
      const val = Math.max(0.0001, existing.gainNode.gain.value);
      existing.gainNode.gain.setValueAtTime(val, now);
      existing.gainNode.gain.exponentialRampToValueAtTime(0.0001, now + 0.015);
    } catch {
      // Ignore if node already stopped
    }
    const timer = window.setTimeout(existing.cleanup, 25);
    this.activeVoices.set(stringIndex, {
      ...existing,
      timeoutId: timer,
    });
  }

  public dispose(): void {
    for (const voice of this.activeVoices.values()) {
      window.clearTimeout(voice.timeoutId);
      voice.cleanup();
    }
    this.activeVoices.clear();

    if (this.masterGain) {
      try {
        this.masterGain.disconnect();
      } catch {
        // Ignore
      }
      this.masterGain = null;
    }

    if (this.compressor) {
      try {
        this.compressor.disconnect();
      } catch {
        // Ignore
      }
      this.compressor = null;
    }

    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
