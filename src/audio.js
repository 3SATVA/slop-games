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

// Sci-fi / military synth palette: lock-on tones, confirmations, threat alarms, EMP.
function sweep(type, f0, f1, t, dur, peak, q = 8, cut0 = 2000, cut1 = 400) {
  const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  f.type = 'lowpass'; f.Q.value = q; f.frequency.setValueAtTime(cut0, t); f.frequency.exponentialRampToValueAtTime(cut1, t + dur);
  env(g, t, 0.006, peak, dur); o.connect(f); f.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
}
export const sfx = {
  ding(i = 0) { // word confirmed: crisp two-blip chirp, rising with progress
    if (!ok()) return; const t = ctx.currentTime; const k = Math.pow(1.122, i);
    osc('square', 1320 * k, t, 0.05, 0.08); osc('square', 1760 * k, t + 0.06, 0.07, 0.08);
    osc('sine', 3520 * k, t + 0.06, 0.09, 0.05);
  },
  squish() { // field contact: target-lock tone (fast beeps) + low impact thump
    if (!ok()) return; const t = ctx.currentTime;
    osc('sine', 120, t, 0.3, 0.5, 45); noise(t, 0.18, 0.25, 600, 1.5, 'lowpass');
    for (let i = 0; i < 4; i++) osc('square', 1050, t + 0.08 + i * 0.075, 0.035, 0.07);
    osc('square', 1400, t + 0.4, 0.22, 0.07);
  },
  snap() { // lock broken: field-collapse whoosh + confirmation chord
    if (!ok()) return; const t = ctx.currentTime;
    noise(t, 0.35, 0.35, 2500, 0.7, 'highpass');
    sweep('sawtooth', 220, 1200, t, 0.18, 0.18, 6, 600, 4000);
    osc('triangle', 880, t + 0.08, 0.2, 0.15); osc('triangle', 1320, t + 0.14, 0.28, 0.13);
  },
  stuck() { // containment sealed: two-tone alarm + heavy buzz
    if (!ok()) return; const t = ctx.currentTime;
    for (let i = 0; i < 3; i++) { osc('square', 740, t + i * 0.22, 0.1, 0.12); osc('square', 520, t + i * 0.22 + 0.11, 0.1, 0.12); }
    sweep('sawtooth', 160, 40, t, 0.9, 0.3, 4, 900, 120);
  },
  growl() { // THREAT INBOUND: missile-warning warble over a sub drone
    if (!ok()) return; const t = ctx.currentTime;
    for (let i = 0; i < 6; i++) osc('square', i % 2 ? 640 : 980, t + i * 0.09, 0.08, 0.06);
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = 'sawtooth'; o.frequency.setValueAtTime(55, t); o.frequency.linearRampToValueAtTime(42, t + 1.1);
    o2.type = 'sawtooth'; o2.frequency.setValueAtTime(56.5, t); o2.frequency.linearRampToValueAtTime(43, t + 1.1);
    f.type = 'lowpass'; f.frequency.value = 380; f.Q.value = 8;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.35, t + 0.12); g.gain.linearRampToValueAtTime(0.0001, t + 1.2);
    o.connect(f); o2.connect(f); f.connect(g); g.connect(master);
    [o, o2].forEach((x) => { x.start(t); x.stop(t + 1.25); });
  },
  chomp() { this.crunch(0); },
  crunch(i = 0) { // hull impact: metallic crush + electrical zap
    if (!ok()) return; const t = ctx.currentTime;
    for (let k = 0; k < 5; k++) noise(t + k * 0.018 + Math.random() * 0.01, 0.035, 0.6, 2500 + Math.random() * 2500, 1.5, 'bandpass');
    osc('sine', 90 - i * 8, t, 0.25, 0.6, 30);
    sweep('square', 2400, 120, t + 0.03, 0.3, 0.12, 10, 5000, 300);
    if (i === 0) this.growl();
  },
  tick() { if (!ok()) return; osc('square', 2000, ctx.currentTime, 0.025, 0.07); osc('square', 2000, ctx.currentTime + 0.05, 0.025, 0.05); },
  levelUp() { // mission complete: rising synth stabs
    if (!ok()) return; const t = ctx.currentTime;
    [[392, 0], [523, 0.12], [587, 0.24], [784, 0.4]].forEach(([f, d]) => { sweep('sawtooth', f, f * 1.001, t + d, 0.32, 0.16, 3, 3000, 900); osc('sine', f * 2, t + d, 0.25, 0.05); });
    noise(t + 0.4, 0.5, 0.08, 6000, 0.5, 'highpass');
  },
  step() { if (!ok()) return; noise(ctx.currentTime, 0.35, 0.03, 700, 0.7, 'lowpass'); }, // engine rumble
  squirt() { // EMP discharge: downward sweep + static crackle
    if (!ok()) return; const t = ctx.currentTime;
    sweep('sawtooth', 1800, 60, t, 0.5, 0.3, 12, 6000, 200);
    for (let k = 0; k < 10; k++) noise(t + k * 0.04 + Math.random() * 0.02, 0.02, 0.35, 4000 + Math.random() * 3000, 2, 'bandpass');
    noise(t, 0.6, 0.25, 300, 2, 'lowpass');
  },
};
