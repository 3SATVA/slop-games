// Synthesized sound effects (Web Audio API) — no audio files, no licensing.
let ctx = null, master = null;

export function initAudio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.7;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  // iOS unlock: play a silent buffer inside the gesture
  const b = ctx.createBuffer(1, 1, 22050);
  const s = ctx.createBufferSource(); s.buffer = b; s.connect(master); s.start(0);
}

function env(g, t, a, peak, d) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
}
function osc(type, f0, t, dur, peak, f1, dest) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t);
  if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  env(g, t, 0.008, peak, dur);
  o.connect(g); g.connect(dest || master);
  o.start(t); o.stop(t + dur + 0.05);
  return o;
}
function noise(t, dur, peak, freq = 1200, q = 1, type = 'bandpass') {
  const len = Math.ceil(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const s = ctx.createBufferSource(); s.buffer = buf;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain(); env(g, t, 0.004, peak, dur);
  s.connect(f); f.connect(g); g.connect(master); s.start(t);
}
const ok = () => ctx && ctx.state !== 'closed';

export const sfx = {
  ding(i = 0) { // correct pair
    if (!ok()) return; const t = ctx.currentTime; const k = Math.pow(1.122, i);
    osc('sine', 988 * k, t, 0.18, 0.35); osc('sine', 1480 * k, t + 0.07, 0.3, 0.25);
    osc('triangle', 1976 * k, t + 0.07, 0.25, 0.06);
  },
  squish() { // walk into goo
    if (!ok()) return; const t = ctx.currentTime;
    osc('sine', 260, t, 0.25, 0.4, 70); noise(t, 0.25, 0.25, 500, 2, 'lowpass');
  },
  snap() { // goo lets go: snap + boing
    if (!ok()) return; const t = ctx.currentTime;
    noise(t, 0.05, 0.6, 3000, 0.8, 'highpass');
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(140, t + 0.02);
    o.frequency.exponentialRampToValueAtTime(720, t + 0.12);
    o.frequency.exponentialRampToValueAtTime(260, t + 0.45);
    const lfo = ctx.createOscillator(), lg = ctx.createGain();
    lfo.frequency.value = 18; lg.gain.value = 40; lfo.connect(lg); lg.connect(o.frequency);
    env(g, t + 0.02, 0.01, 0.45, 0.5);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.6); lfo.start(t); lfo.stop(t + 0.6);
  },
  stuck() { // goo snaps back, trapped
    if (!ok()) return; const t = ctx.currentTime;
    osc('sawtooth', 420, t, 0.7, 0.25, 45);
    osc('square', 210, t + 0.05, 0.6, 0.1, 30);
    noise(t, 0.5, 0.3, 300, 3, 'lowpass');
  },
  growl() { // octopus roar
    if (!ok()) return; const t = ctx.currentTime;
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = 'sawtooth'; o.frequency.setValueAtTime(70, t); o.frequency.linearRampToValueAtTime(48, t + 1.2);
    o2.type = 'sawtooth'; o2.frequency.setValueAtTime(73, t); o2.frequency.linearRampToValueAtTime(50, t + 1.2);
    f.type = 'lowpass'; f.frequency.value = 500; f.Q.value = 6;
    const lfo = ctx.createOscillator(), lg = ctx.createGain();
    lfo.frequency.value = 11; lg.gain.value = 0.25; lfo.connect(lg); lg.connect(g.gain);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.45, t + 0.15); g.gain.linearRampToValueAtTime(0.0001, t + 1.3);
    o.connect(f); o2.connect(f); f.connect(g); g.connect(master);
    [o, o2, lfo].forEach((x) => { x.start(t); x.stop(t + 1.35); });
    noise(t, 1.0, 0.12, 250, 4, 'bandpass');
  },
  chomp() {
    if (!ok()) return; const t = ctx.currentTime;
    for (let i = 0; i < 3; i++) { noise(t + i * 0.13, 0.08, 0.6, 900, 1); osc('square', 120, t + i * 0.13, 0.08, 0.2, 60); }
    this.growl();
  },
  crunch(i = 0) { // metal crunch + wet squelch (tentacles squeezing the jet)
    if (!ok()) return; const t = ctx.currentTime;
    for (let k = 0; k < 5; k++) noise(t + k * 0.018 + Math.random() * 0.01, 0.035, 0.7, 2500 + Math.random() * 2500, 1.5, 'bandpass');
    osc('sine', 110 - i * 8, t, 0.18, 0.6, 38);
    noise(t + 0.06, 0.32, 0.5, 700, 6, 'lowpass');
    const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), gg = ctx.createGain();
    o.type = 'sawtooth'; o.frequency.setValueAtTime(320, t + 0.05); o.frequency.exponentialRampToValueAtTime(70, t + 0.35);
    f.type = 'lowpass'; f.Q.value = 14; f.frequency.setValueAtTime(1600, t + 0.05); f.frequency.exponentialRampToValueAtTime(180, t + 0.35);
    env(gg, t + 0.05, 0.01, 0.3, 0.3); o.connect(f); f.connect(gg); gg.connect(master); o.start(t); o.stop(t + 0.45);
    if (i === 0) this.growl();
  },
  tick() { if (!ok()) return; osc('square', 1800, ctx.currentTime, 0.03, 0.08); },
  levelUp() {
    if (!ok()) return; const t = ctx.currentTime;
    [523, 659, 784, 1047, 1319].forEach((f, i) => { osc('triangle', f, t + i * 0.11, 0.25, 0.3); osc('sine', f * 2, t + i * 0.11, 0.2, 0.08); });
  },
  step() { if (!ok()) return; noise(ctx.currentTime, 0.35, 0.035, 900, 0.7, 'lowpass'); }, // soft engine whoosh
  squirt() { // octopus ink squirt: wet gurgle + splat
    if (!ok()) return; const t = ctx.currentTime;
    noise(t, 0.25, 0.5, 600, 3, 'lowpass');
    const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), gg = ctx.createGain();
    o.type = 'sawtooth'; o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(260, t + 0.12); o.frequency.exponentialRampToValueAtTime(60, t + 0.4);
    f.type = 'lowpass'; f.Q.value = 12; f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(1400, t + 0.15); f.frequency.exponentialRampToValueAtTime(200, t + 0.4);
    env(gg, t, 0.01, 0.35, 0.4); o.connect(f); f.connect(gg); gg.connect(master); o.start(t); o.stop(t + 0.5);
  },
};
