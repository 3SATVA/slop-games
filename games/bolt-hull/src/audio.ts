export class AudioBus {
  private ctx: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  private boostGain: GainNode | null = null;

  unlock(): void {
    if (!this.ctx) {
      const ctx = new AudioContext();
      this.ctx = ctx;
      const len = Math.floor(ctx.sampleRate);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noise = buf;

      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = 150;
      filter.Q.value = 0.6;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start();
      this.boostGain = gain;
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  setBoost(on: boolean, fuel: number): void {
    if (!this.ctx || !this.boostGain) return;
    const target = on ? 0.012 + (fuel / 100) * 0.02 : 0;
    this.boostGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.06);
  }

  fire(): void {
    this.noiseBurst(0.09, 2400, 0.05);
    this.tone(140, 90, 0.07, 0.03);
  }

  boom(close: boolean): void {
    this.noiseBurst(close ? 0.42 : 0.26, close ? 320 : 520, close ? 0.14 : 0.06);
  }

  jump(): void {
    this.tone(180, 320, 0.09, 0.025);
  }

  private noiseBurst(dur: number, startFreq: number, vol: number): void {
    if (!this.ctx || !this.noise) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(startFreq, t);
    filter.frequency.exponentialRampToValueAtTime(90, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.ctx.destination);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  private tone(a: number, b: number, dur: number, vol: number): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(a, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, b), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }
}
