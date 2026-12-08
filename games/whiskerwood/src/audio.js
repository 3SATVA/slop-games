export class AudioBus {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  ensure() {
    if (this.muted) return;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  toggle() {
    this.muted = !this.muted;
    if (!this.muted) this.ensure();
  }

  tone(freq, dur, type, gain, slide) {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, slide), t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.ctx.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  noise(dur, gain, freq = 800) {
    if (this.muted || !this.ctx) return;
    const n = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < n; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const src = this.ctx.createBufferSource();
    const filter = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    src.buffer = buf;
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    g.gain.value = gain;
    src.connect(filter);
    filter.connect(g);
    g.connect(this.ctx.destination);
    src.start();
  }

  shoot(kind) {
    if (kind === 'shotgun') this.noise(0.12, 0.22, 420);
    else if (kind === 'rifle') this.noise(0.07, 0.16, 1400);
    else if (kind === 'smg') this.noise(0.035, 0.07, 1800);
    else this.noise(0.05, 0.1, 1200);
  }

  hit() {
    this.tone(220, 0.06, 'square', 0.03, 90);
  }

  hurt() {
    this.tone(140, 0.14, 'sawtooth', 0.05, 60);
  }

  coin() {
    this.tone(660, 0.07, 'triangle', 0.04, 990);
  }

  place() {
    this.tone(180, 0.08, 'square', 0.03, 90);
  }

  buy() {
    this.tone(520, 0.08, 'triangle', 0.04, 780);
  }

  wave() {
    this.tone(240, 0.18, 'triangle', 0.04, 360);
  }

  boom() {
    this.noise(0.18, 0.12, 180);
  }

  boss() {
    this.tone(90, 0.4, 'sawtooth', 0.05, 50);
  }
}
