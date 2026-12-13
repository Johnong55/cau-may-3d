import type { HitActionType, TimingQuality } from '@caumay/sim';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;

  unlock(): void {
    if (typeof window === 'undefined' || this.muted) {
      return;
    }
    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { readonly webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) {
      return;
    }
    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.noiseBuffer = this.buildNoiseBuffer(this.ctx);

      // Master bus: DynamicsCompressor -> MasterGain (peaks <= -3 dBFS)
      const compressor = this.ctx.createDynamicsCompressor();
      compressor.threshold.value = -6;
      compressor.knee.value = 12;
      compressor.ratio.value = 8;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.15;

      const gain = this.ctx.createGain();
      gain.gain.value = 0.78;
      compressor.connect(gain);
      gain.connect(this.ctx.destination);
      this.masterGain = compressor as unknown as GainNode;
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  private buildNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 0.45);
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  private panFromX(x: number): number {
    return Math.max(-0.85, Math.min(0.85, x / 3.4));
  }

  private createPanNode(ctx: AudioContext, x: number): AudioNode {
    const dest = this.masterGain ?? ctx.destination;
    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = this.panFromX(x);
      panner.connect(dest);
      return panner;
    }
    return dest;
  }

  playHit(x: number, actionType: HitActionType, timing: TimingQuality, superKick = false): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') {
      return;
    }
    const now = this.ctx.currentTime;
    const out = this.createPanNode(this.ctx, x);

    // Subtle airy pre-impact whoosh for spikes, serves & super kicks
    if ((actionType === 'spike' || actionType === 'serve' || superKick) && this.noiseBuffer) {
      const whoosh = this.ctx.createBufferSource();
      whoosh.buffer = this.noiseBuffer;
      const wFilter = this.ctx.createBiquadFilter();
      wFilter.type = 'bandpass';
      wFilter.frequency.setValueAtTime(superKick ? 720 : 520, now);
      wFilter.frequency.exponentialRampToValueAtTime(superKick ? 2100 : 1400, now + 0.05);
      wFilter.Q.value = 1.4;
      const wGain = this.ctx.createGain();
      wGain.gain.setValueAtTime(0.01, now);
      wGain.gain.linearRampToValueAtTime(superKick ? 0.22 : 0.14, now + 0.03);
      wGain.gain.exponentialRampToValueAtTime(0.001, now + (superKick ? 0.11 : 0.08));
      whoosh.connect(wFilter);
      wFilter.connect(wGain);
      wGain.connect(out);
      whoosh.start(now);
      whoosh.stop(now + 0.12);
    }

    // Rattan hollow percussive pop (+ deep sub-bass punch on Super Kick)
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const isHeavy = actionType === 'spike' || actionType === 'block' || superKick;
    osc.type = isHeavy ? 'triangle' : 'sine';
    const startFreq = superKick
      ? 150
      : actionType === 'block'
        ? 380
        : actionType === 'spike'
          ? 330
          : actionType === 'serve'
            ? 280
            : 225;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(superKick ? 42 : 88, now + 0.095);

    const vol = superKick ? 0.46 : isHeavy ? 0.36 : 0.24;
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (superKick ? 0.15 : 0.11));

    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + (superKick ? 0.16 : 0.12));

    // Crisp woven rattan snap
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = actionType === 'spike' ? 1850 : 1250;
      filter.Q.value = 1.6;
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.18, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      src.connect(filter);
      filter.connect(nGain);
      nGain.connect(out);
      src.start(now);
      src.stop(now + 0.07);
    }

    // Warm marimba chime on PERFECT timing
    if (timing === 'perfect') {
      const chime = this.ctx.createOscillator();
      const cGain = this.ctx.createGain();
      chime.type = 'sine';
      chime.frequency.setValueAtTime(880, now);
      chime.frequency.exponentialRampToValueAtTime(1320, now + 0.12);
      cGain.gain.setValueAtTime(0.09, now);
      cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      chime.connect(cGain);
      cGain.connect(out);
      chime.start(now);
      chime.stop(now + 0.17);
    }
  }

  playLand(x: number): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') {
      return;
    }
    const now = this.ctx.currentTime;
    const out = this.createPanNode(this.ctx, x);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.07);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  playBounce(x: number): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') {
      return;
    }
    const now = this.ctx.currentTime;
    const out = this.createPanNode(this.ctx, x);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.09);
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  playNet(x: number, isTape: boolean): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running' || !this.noiseBuffer) {
      return;
    }
    const now = this.ctx.currentTime;
    const out = this.createPanNode(this.ctx, x);
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = isTape ? 950 : 480;
    filter.Q.value = 3.0;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    src.start(now);
    src.stop(now + 0.15);
  }

  playJump(x: number): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') {
      return;
    }
    const now = this.ctx.currentTime;
    const out = this.createPanNode(this.ctx, x);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.08);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  playWhistle(isFault: boolean): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') {
      return;
    }
    const now = this.ctx.currentTime;
    const dest = this.masterGain ?? this.ctx.destination;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    const base = isFault ? 2350 : 2750;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.setValueAtTime(base + 140, now + 0.05);
    osc.frequency.setValueAtTime(base, now + 0.1);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.21);
  }

  playCheer(isSetWin: boolean): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running' || !this.noiseBuffer) {
      return;
    }
    const now = this.ctx.currentTime;
    const dest = this.masterGain ?? this.ctx.destination;
    const dur = isSetWin ? 0.45 : 0.26;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 780;
    filter.Q.value = 0.9;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(isSetWin ? 0.12 : 0.07, now + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(now);
    src.stop(now + dur + 0.02);
  }
}
