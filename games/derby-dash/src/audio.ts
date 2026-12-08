/** All sounds are synthesized with WebAudio, so there are no audio files to load. */
export class Audio {
  ctx: AudioContext | null = null
  master: GainNode | null = null
  muted = false
  private noiseBuf: AudioBuffer | null = null
  private beepClock = 0
  /** True while the backup beeper is sounding (exposed for tests). */
  beeping = false
  beepCount = 0
  private hoofClock = 0

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      if (!AC) return
      this.ctx = new AC()
      this.master = this.ctx.createGain()
      this.master.gain.value = this.muted ? 0 : 0.8
      this.master.connect(this.ctx.destination)
      const len = this.ctx.sampleRate * 1.2
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate)
      const d = this.noiseBuf.getChannelData(0)
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume()
  }

  setMuted(m: boolean) {
    this.muted = m
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.02)
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, when = 0, slideTo?: number) {
    if (!this.ctx || !this.master) return
    const t = this.ctx.currentTime + when
    const o = this.ctx.createOscillator(), g = this.ctx.createGain()
    o.type = type
    o.frequency.setValueAtTime(freq, t)
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur)
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01)
    g.gain.setValueAtTime(vol, t + Math.max(0.01, dur - 0.03))
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    o.connect(g).connect(this.master)
    o.start(t); o.stop(t + dur + 0.02)
  }

  private noise(dur: number, vol: number, from: number, to: number) {
    if (!this.ctx || !this.master || !this.noiseBuf) return
    const t = this.ctx.currentTime
    const src = this.ctx.createBufferSource()
    src.buffer = this.noiseBuf
    const f = this.ctx.createBiquadFilter()
    f.type = 'lowpass'
    f.frequency.setValueAtTime(from, t)
    f.frequency.exponentialRampToValueAtTime(to, t + dur)
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(vol, t)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    src.connect(f).connect(g).connect(this.master)
    src.start(t); src.stop(t + dur)
  }

  countdown(go: boolean) { go ? this.tone(1046, 0.45, 'square', 0.12) : this.tone(523, 0.18, 'square', 0.1) }

  explosion(near = 1) {
    this.noise(1.1, 0.55 * near, 4000, 120)
    this.tone(120, 0.5, 'sine', 0.5 * near, 0, 38)
  }

  zap() { this.tone(900, 0.25, 'sawtooth', 0.08, 0, 200); this.noise(0.2, 0.08, 3000, 800) }
  boing() { this.tone(300, 0.18, 'sine', 0.14, 0, 600) }
  sizzle() { this.noise(0.6, 0.14, 5000, 1500); this.tone(200, 0.3, 'sawtooth', 0.05, 0, 90) }
  slip() { this.tone(700, 0.45, 'triangle', 0.12, 0, 160) }
  /** Gacha orb charging: a rising shimmer, longer for rarer pulls. */
  gachaCharge(r: string) {
    const n = { C: 4, R: 5, SR: 7, SSR: 10 }[r] ?? 4
    for (let i = 0; i < n; i++) this.tone(520 + i * 90, 0.12, 'triangle', 0.05, i * 0.13)
    this.noise(0.15 * n, 0.04, 6000, 2500)
  }
  /** Gacha reveal fanfare by rarity. */
  gachaReveal(r: string) {
    const notes: Record<string, number[]> = { C: [784, 988], R: [784, 988, 1175], SR: [659, 880, 1109, 1319], SSR: [523, 659, 784, 1047, 1319, 1568, 2093] }
    ;(notes[r] ?? notes.C).forEach((f, i) => { this.tone(f, 0.28, 'sine', 0.11, i * 0.08); if (r === 'SSR') this.tone(f / 2, 0.4, 'triangle', 0.06, i * 0.08) })
    if (r === 'SSR') { this.tone(110, 0.9, 'sawtooth', 0.08, 0, 55); this.noise(0.9, 0.12, 7000, 900) }
    else if (r === 'SR') this.noise(0.4, 0.07, 6000, 1500)
  }
  chime() { [880, 1175, 1568].forEach((f, i) => this.tone(f, 0.16, 'sine', 0.1, i * 0.07)) }
  coin() { this.tone(988, 0.08, 'square', 0.07); this.tone(1319, 0.2, 'square', 0.07, 0.08) }
  /** Meteor Storm cast: a low rumble and falling whistles. */
  meteorStorm() {
    this.tone(70, 1.4, 'sawtooth', 0.07, 0, 40); this.noise(1.4, 0.1, 1200, 200)
    for (let i = 0; i < 4; i++) this.tone(1800 - i * 120, 0.5, 'sine', 0.05, 0.15 + i * 0.25, 500)
  }
  /** One meteor landing (quieter than a horse explosion). */
  meteorHit(near = 1) { this.noise(0.45, 0.3 * near, 3000, 150); this.tone(90, 0.3, 'sine', 0.3 * near, 0, 40) }
  whoosh() { this.noise(0.35, 0.18, 2500, 600) }
  bump(s: number) { this.tone(160, 0.12, 'triangle', 0.12 + 0.2 * s, 0, 70) }
  scrape() { this.noise(0.12, 0.06, 1800, 500) }

  fanfare(won: boolean) {
    const notes = won ? [523, 659, 784, 1046] : [392, 440, 494]
    notes.forEach((f, i) => this.tone(f, 0.22, 'square', 0.09, i * 0.15))
  }

  /**
   * Call every frame. While reversing, plays a truck-style
   * "beep ... beep ..." (on 0.45 s, off 0.45 s).
   */
  updateBackup(reversing: boolean, dt: number) {
    if (!reversing) { this.beepClock = 0; this.beeping = false; return }
    const period = 0.9
    const before = this.beepClock
    this.beepClock += dt
    if (before === 0 || Math.floor(before / period) !== Math.floor(this.beepClock / period)) {
      this.tone(1040, 0.42, 'square', 0.07)
      this.beepCount++
    }
    this.beeping = (this.beepClock % period) < 0.45
  }

  /** Soft hoof clicks that speed up with the player's pace. */
  updateHooves(speedFrac: number, dt: number) {
    if (speedFrac < 0.05) { this.hoofClock = 0; return }
    this.hoofClock += dt * (2 + speedFrac * 9)
    if (this.hoofClock >= 1) {
      this.hoofClock -= 1
      this.tone(220 + Math.random() * 60, 0.04, 'triangle', 0.035)
    }
  }
}
