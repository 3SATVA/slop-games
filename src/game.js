import { factorPairs, pairKey, parsePairs, tierFor, pickLevelNumbers, GOO_TIERS } from './logic.js';
import { initAudio, sfx } from './audio.js';
import { Voice } from './speech.js';

// ---------- Tunables ----------
export const CONFIG = {
  STUCK_SECONDS: 12,          // time allowed while stuck in goo (base)
  EXTRA_SECONDS_PER_PAIR: 3,  // extra time per additional required pair (set 0 for a flat limit)
  BALLS_PER_LEVEL: 10,
  BASE_SPEED: 150,            // px/s march speed
  MAX_STRETCH: 230,           // px of goo stretch at which the pineapple stops
  BALL_SPACING: [520, 720],
  MONSTER_CLOSE_RATE: 0.12,   // fraction of the gap closed per second when slower than benchmark
  MONSTER_OPEN_RATE: 0.22,
};
const H = 540;
let W = 960;
const GROUND = H - 105;

// ---------- DOM ----------
const $ = (id) => document.getElementById(id);
const canvas = $('game'), g = canvas.getContext('2d');
const ui = {
  level: $('hLevel'), balls: $('hBalls'), score: $('hScore'), avg: $('hAvg'), best: $('hBest'),
  mic: $('mic'), transcript: $('transcript'), stuck: $('stuckPanel'), stuckNum: $('stuckNum'),
  slots: $('slots'), timer: $('timerFill'), overlay: $('overlay'), ovTitle: $('ovTitle'), ovBody: $('ovBody'),
  ovBtn: $('ovBtn'), keypad: $('keypad'), typed: $('typed'), kbToggle: $('kbToggle'), legend: $('legend'),
  hint: $('hint'),
};

// ---------- Persistence ----------
const store = {
  get(k, d) { try { const v = localStorage.getItem('pm_' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('pm_' + k, JSON.stringify(v)); } catch {} },
};
function benchmarkFor(level) {
  const best = store.get('bestAvg', {});
  return best[level] ?? store.get('lastAvg', null);
}

// ---------- State ----------
let S = null;
let mode = 'title'; // title | play | over
let level = store.get('level', 1);
let totalScore = 0;
const voice = new Voice(onHeard, onMicStatus);

function newLevel() {
  const nums = pickLevelNumbers(level, CONFIG.BALLS_PER_LEVEL);
  let x = 700;
  const balls = nums.map((n) => {
    const pairs = factorPairs(n);
    const b = { n, pairs, tier: tierFor(pairs.length), x, done: false, wob: Math.random() * 10 };
    x += CONFIG.BALL_SPACING[0] + Math.random() * (CONFIG.BALL_SPACING[1] - CONFIG.BALL_SPACING[0]);
    return b;
  });
  S = {
    px: 0, v: CONFIG.BASE_SPEED, t: 0, walk: 0, phase: 'walk', balls, cur: null,
    found: new Set(), stuckT: 0, limit: 0, anchor: 0, solvedTimes: [], score: 0,
    bench: benchmarkFor(level), gap: 1, monsterSeen: false, growlCd: 0, particles: [], floaters: [],
    endX: x + 250, phaseT: 0, shake: 0, lastTick: 0,
  };
  ui.stuck.hidden = true;
  updateHud();
}

// ---------- Input: voice + typing ----------
function onMicStatus(st) {
  const m = ui.mic;
  if (st === 'listening') { m.textContent = '🎤 Listening'; m.className = 'mic on'; }
  else if (st === 'denied') { m.textContent = '🎤 Mic blocked – use keypad'; m.className = 'mic off'; showKeypad(true); }
  else if (st.startsWith('error')) { m.textContent = '🎤 ' + st.slice(6) + ' (retrying)'; m.className = 'mic warn'; }
  else { m.textContent = '🎤 Off'; m.className = 'mic off'; }
}
function onHeard(fullText, display) {
  ui.transcript.textContent = display ? `“${display}”` : '';
  if (S && S.phase === 'stuck') tryAnswer(fullText);
}
function tryAnswer(text) {
  const b = S.cur; if (!b) return;
  const got = parsePairs(text, b.n);
  for (const [a, c] of got) {
    const k = pairKey(a, c);
    if (S.found.has(k)) continue;
    S.found.add(k);
    sfx.ding(S.found.size - 1);
    floater(`${Math.max(a, c)} × ${Math.min(a, c)} ✓`, '#fff');
  }
  renderSlots();
  if (S.found.size >= b.pairs.length) release();
}
function submitTyped() {
  const v = ui.typed.value.trim();
  if (!v) return;
  ui.transcript.textContent = `⌨️ ${v}`;
  if (S && S.phase === 'stuck') tryAnswer(v.replace(/(\d+)\s*[x×*]\s*(\d+)/gi, '$1 x $2 .'));
  ui.typed.value = '';
}
function showKeypad(on) { ui.keypad.hidden = !on; ui.kbToggle.classList.toggle('active', on); requestAnimationFrame(resize); }
ui.kbToggle.addEventListener('click', (e) => { e.stopPropagation(); showKeypad(ui.keypad.hidden); });
ui.keypad.addEventListener('click', (e) => {
  const k = e.target.closest('button')?.dataset.k; if (!k) return;
  e.preventDefault();
  if (k === 'go') submitTyped();
  else if (k === 'del') ui.typed.value = ui.typed.value.slice(0, -1);
  else if (k === 'x') ui.typed.value += ' x ';
  else if (k === 'sp') ui.typed.value += ' ';
  else ui.typed.value += k;
});
ui.typed.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submitTyped(); } });
window.addEventListener('keydown', (e) => {
  if (document.activeElement === ui.typed) return;
  if (/^[0-9xX*]$/.test(e.key)) { showKeypad(true); ui.typed.focus(); }
  if (e.key === 'Enter' && mode !== 'play') ui.ovBtn.click();
});

// ---------- Game flow ----------
function startPlay() {
  initAudio();
  if (!voice.supported) { onMicStatus('denied'); ui.mic.textContent = '🎤 No speech support – use keypad'; }
  else voice.start();
  newLevel();
  mode = 'play';
  ui.overlay.hidden = true;
}
ui.ovBtn.addEventListener('click', (e) => { e.stopPropagation(); startPlay(); });

function grab(b) {
  S.phase = 'stuck'; S.cur = b; S.found = new Set(); S.stuckT = 0; S.anchor = b.x; S.lastTick = 0;
  S.limit = CONFIG.STUCK_SECONDS + CONFIG.EXTRA_SECONDS_PER_PAIR * (b.pairs.length - 1);
  voice.mark();
  ui.transcript.textContent = '';
  sfx.squish();
  ui.stuckNum.textContent = b.n;
  ui.stuckNum.style.color = b.tier.fill;
  ui.stuck.hidden = false;
  renderSlots();
}
function renderSlots() {
  const b = S.cur; if (!b) return;
  ui.slots.innerHTML = '';
  // found pairs first, then empty slots (don't reveal the answers)
  const found = [...S.found].map((k) => k.split('x').map(Number));
  for (let i = 0; i < b.pairs.length; i++) {
    const d = document.createElement('div');
    d.className = 'slot' + (found[i] ? ' got' : '');
    d.textContent = found[i] ? `${found[i][1]} × ${found[i][0]}` : '? × ?';
    if (found[i]) d.style.background = b.tier.fill;
    ui.slots.appendChild(d);
  }
}
function release() {
  const b = S.cur;
  S.solvedTimes.push(S.stuckT);
  const bonus = Math.max(0, Math.round((S.limit - S.stuckT) * 10));
  const pts = 100 * b.pairs.length + bonus;
  S.score += pts;
  b.done = true; b.popX = S.anchor;
  S.phase = 'walk'; S.cur = null;
  ui.stuck.hidden = true;
  sfx.snap();
  burst(screenX(S.anchor), GROUND - b.tier.r, b.tier.fill, 26);
  burst(PX(), GROUND - 30, b.tier.fill, 14);
  floater(`+${pts}`, '#ffe14d');
  updateHud();
}
function trapped() {
  S.phase = 'trapped'; S.phaseT = 0; S.trapFrom = S.px;
  sfx.stuck(); S.shake = 0.4;
  ui.stuck.hidden = true;
}
function eaten() {
  S.phase = 'eaten'; S.phaseT = 0; sfx.chomp(); S.shake = 0.6; ui.stuck.hidden = true;
}
function fail(title, body) {
  mode = 'over';
  ui.ovTitle.textContent = title;
  ui.ovBody.innerHTML = body;
  ui.ovBtn.textContent = 'Try level ' + level + ' again';
  ui.overlay.hidden = false;
}
function levelComplete() {
  mode = 'over';
  sfx.levelUp();
  const avg = S.solvedTimes.reduce((a, b) => a + b, 0) / S.solvedTimes.length;
  const bestMap = store.get('bestAvg', {});
  const prevBest = bestMap[level];
  const isBest = prevBest == null || avg < prevBest;
  if (isBest) bestMap[level] = +avg.toFixed(2);
  store.set('bestAvg', bestMap);
  store.set('lastAvg', +avg.toFixed(2));
  totalScore += S.score;
  const doneLevel = level;
  level++;
  store.set('level', level);
  store.set('maxLevel', Math.max(level, store.get('maxLevel', 1)));
  ui.ovTitle.textContent = `Level ${doneLevel} complete! 🍍`;
  ui.ovBody.innerHTML = `Average: <b>${avg.toFixed(1)}s</b> per goo ball` +
    (isBest ? ' — <b>new best!</b>' : ` (best ${prevBest.toFixed(1)}s)`) +
    `<br>Score: <b>${S.score}</b><br><small>The masked creeper will chase you if you're slower than your best.</small>`;
  ui.ovBtn.textContent = `Start level ${level} ▶`;
  ui.overlay.hidden = false;
}

// ---------- Update ----------
const PX = () => W * 0.42;
const screenX = (wx) => PX() + (wx - S.px);
function currentAvg() {
  const n = S.solvedTimes.length + (S.phase === 'stuck' ? 1 : 0);
  if (!n) return null;
  return (S.solvedTimes.reduce((a, b) => a + b, 0) + (S.phase === 'stuck' ? S.stuckT : 0)) / n;
}
function update(dt) {
  S.t += dt;
  if (S.shake > 0) S.shake -= dt;
  const C = CONFIG;
  if (S.phase === 'walk') {
    S.v += (C.BASE_SPEED - S.v) * Math.min(1, dt * 5);
    S.px += S.v * dt;
    const next = S.balls.find((b) => !b.done);
    if (next && next.x - S.px < next.tier.r * 0.6 + 18) grab(next);
    if (!next && S.px > S.endX) levelComplete();
  } else if (S.phase === 'stuck') {
    S.stuckT += dt;
    const stretch = S.px - S.anchor;
    const f = Math.max(0, 1 - stretch / C.MAX_STRETCH);
    S.v = C.BASE_SPEED * f * f;
    S.px += S.v * dt;
    const left = S.limit - S.stuckT;
    ui.timer.style.width = Math.max(0, (left / S.limit) * 100) + '%';
    ui.timer.style.background = left < 3 ? '#ff3b3b' : left < 6 ? '#ffb02e' : '#4cd964';
    if (left < 3 && Math.ceil(left) !== S.lastTick) { S.lastTick = Math.ceil(left); sfx.tick(); }
    if (left <= 0) trapped();
  } else if (S.phase === 'trapped') {
    S.phaseT += dt;
    const k = Math.min(1, S.phaseT / 0.25);
    S.px = S.trapFrom + (S.anchor - S.trapFrom) * (1 - Math.pow(1 - k, 3));
    if (S.phaseT > 1.6) fail('Stuck in the goo! 🫠', `Time ran out on <b>${S.cur.n}</b>.<br>Answer: ${S.cur.pairs.map(([a, b]) => `${b} × ${a}`).join(', ')}`);
  } else if (S.phase === 'eaten') {
    S.phaseT += dt;
    if (S.phaseT > 1.6) fail('The creeper got you! 😱', `You were slower than your best average (${S.bench.toFixed(1)}s).<br>Be quick and it stays away!`);
  }

  // Monster pacing vs. benchmark
  if (S.bench != null && (S.phase === 'walk' || S.phase === 'stuck')) {
    const avg = currentAvg();
    const slow = avg != null && avg > S.bench;
    if (slow) {
      const sev = Math.min(2.2, Math.max(0.6, ((avg - S.bench) / S.bench) * 4));
      if (S.phase === 'stuck') S.gap -= C.MONSTER_CLOSE_RATE * sev * dt; // creeps closer while you're slow
      if (!S.monsterSeen && S.gap < 0.85) { S.monsterSeen = true; sfx.growl(); S.growlCd = 4; }
    } else S.gap = Math.min(1, S.gap + C.MONSTER_OPEN_RATE * dt);
    S.growlCd -= dt;
    if (S.gap < 0.5 && S.growlCd <= 0) { sfx.growl(); S.growlCd = 3 + S.gap * 6; }
    if (S.gap >= 0.95) S.monsterSeen = false;
    if (S.gap <= 0) { S.gap = 0; eaten(); }
  }
  if (S.phase !== 'stuck' && S.phase !== 'trapped' && S.phase !== 'eaten') {
    const ph = S.walk; S.walk += (S.v / 60) * dt * 2.2;
    if (Math.floor(ph) !== Math.floor(S.walk) && S.v > 40) sfx.step();
  } else if (S.phase === 'stuck') S.walk += (S.v / 60) * dt * 2.2 + dt * 3; // straining legs
  for (const p of S.particles) { p.vy += 900 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; if (p.y > GROUND + 8) { p.y = GROUND + 8; p.vy *= -0.3; p.vx *= 0.7; } }
  S.particles = S.particles.filter((p) => p.life > 0);
  for (const f of S.floaters) { f.y -= 50 * dt; f.life -= dt; }
  S.floaters = S.floaters.filter((f) => f.life > 0);
  if (Math.random() < dt * 4) updateHud();
}
function burst(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = 150 + Math.random() * 350;
    S.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 250, r: 4 + Math.random() * 8, color, life: 0.8 + Math.random() * 0.6 });
  }
}
function floater(text, color) { S.floaters.push({ text, color, x: PX(), y: GROUND - 150, life: 1.2 }); }
function updateHud() {
  if (!S) return;
  const done = S.balls.filter((b) => b.done).length;
  ui.level.textContent = level;
  ui.balls.textContent = `${done}/${S.balls.length}`;
  ui.score.textContent = totalScore + S.score;
  const a = currentAvg();
  ui.avg.textContent = a == null ? '–' : a.toFixed(1) + 's';
  ui.best.textContent = S.bench == null ? '–' : S.bench.toFixed(1) + 's';
  ui.avg.parentElement.classList.toggle('slow', S.bench != null && a != null && a > S.bench);
}

// ---------- Drawing ----------
function draw() {
  g.save();
  if (S && S.shake > 0) g.translate((Math.random() - 0.5) * 14 * S.shake, (Math.random() - 0.5) * 10 * S.shake);
  const cam = S ? S.px : performance.now() / 1000 * 60;
  drawBackground(cam);
  if (S) {
    for (const b of S.balls) if (!b.done) drawGooBall(b);
    drawPineapple();
    drawMonster();
    for (const p of S.particles) { g.fillStyle = p.color; g.globalAlpha = Math.min(1, p.life * 2); blob(p.x, p.y, p.r); }
    g.globalAlpha = 1;
    for (const f of S.floaters) {
      g.globalAlpha = Math.min(1, f.life * 2); g.font = 'bold 30px "Baloo 2", system-ui, sans-serif'; g.textAlign = 'center';
      g.lineWidth = 6; g.strokeStyle = '#3a2a00'; g.strokeText(f.text, f.x, f.y); g.fillStyle = f.color; g.fillText(f.text, f.x, f.y);
    }
    g.globalAlpha = 1;
  } else {
    drawPineappleAt(W * 0.5, GROUND, performance.now() / 300, 1.6, 'happy', 0);
  }
  g.restore();
}
function blob(x, y, r) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }

function drawBackground(cam) {
  const sky = g.createLinearGradient(0, 0, 0, GROUND);
  sky.addColorStop(0, '#5ec8ff'); sky.addColorStop(1, '#c9f1ff');
  g.fillStyle = sky; g.fillRect(-20, -20, W + 40, H + 40);
  // sun
  g.fillStyle = '#fff3a0'; blob(W - 110, 85, 48); g.fillStyle = '#ffe14d'; blob(W - 110, 85, 38);
  // clouds
  g.fillStyle = 'rgba(255,255,255,0.95)';
  for (let i = 0; i < 6; i++) {
    const span = W + 300, x = ((i * 290 - cam * 0.08) % span + span) % span - 150, y = 60 + (i * 53) % 110;
    blob(x, y, 26); blob(x + 28, y - 12, 30); blob(x + 60, y, 24); g.fillRect(x, y, 60, 24);
  }
  hills(cam * 0.2, '#8fd694', 150, 0.004, 70);
  hills(cam * 0.45, '#5fbf5f', 95, 0.007, 45);
  // bushes / palm-ish trees
  for (let i = -1; i < W / 220 + 2; i++) {
    const off = ((cam * 0.7) % 220);
    const x = i * 220 - off + 60;
    g.fillStyle = '#7a4a22'; g.fillRect(x - 5, GROUND - 90, 10, 90);
    g.fillStyle = '#2f9e44';
    for (let k = 0; k < 5; k++) { g.save(); g.translate(x, GROUND - 92); g.rotate(-1.3 + k * 0.65); g.beginPath(); g.ellipse(26, 0, 30, 9, 0, 0, Math.PI * 2); g.fill(); g.restore(); }
  }
  // ground
  g.fillStyle = '#6ad04d'; g.fillRect(-20, GROUND, W + 40, 16);
  g.fillStyle = '#c98a4b'; g.fillRect(-20, GROUND + 16, W + 40, H - GROUND);
  g.fillStyle = '#b07538';
  const o = cam % 80;
  for (let x = -o - 80; x < W + 80; x += 80) { g.fillRect(x, GROUND + 40, 36, 8); g.fillRect(x + 40, GROUND + 72, 30, 7); }
  g.fillStyle = '#4fb83a';
  for (let x = -(cam % 24) - 24; x < W + 24; x += 24) { g.beginPath(); g.moveTo(x, GROUND); g.lineTo(x + 6, GROUND - 9); g.lineTo(x + 12, GROUND); g.fill(); }
}
function hills(off, color, h, freq, amp) {
  g.fillStyle = color; g.beginPath(); g.moveTo(-20, GROUND);
  for (let x = -20; x <= W + 20; x += 10) {
    const wx = x + off;
    g.lineTo(x, GROUND - h + Math.sin(wx * freq) * amp + Math.sin(wx * freq * 2.7) * amp * 0.3);
  }
  g.lineTo(W + 20, GROUND); g.fill();
}

function wobblyPath(x, y, r, t, k = 0.07) {
  g.beginPath();
  for (let i = 0; i <= 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    const rr = r * (1 + Math.sin(a * 3 + t * 3) * k + Math.sin(a * 5 - t * 2) * k * 0.6);
    const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr * 0.92;
    i ? g.lineTo(px, py) : g.moveTo(px, py);
  }
  g.closePath();
}
function drawGooBall(b) {
  const r = b.tier.r, t = S.t + b.wob;
  const stuck = S.cur === b;
  const x = screenX(stuck ? S.anchor : b.x), y = GROUND - r * 0.85;
  if (x < -150 || x > W + 150) return;
  if (stuck) drawStrands(b, x, y);
  // puddle
  g.fillStyle = b.tier.dark; g.globalAlpha = 0.5; g.beginPath(); g.ellipse(x, GROUND + 4, r * 1.2, 8, 0, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
  const grad = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r * 1.1);
  grad.addColorStop(0, '#ffffff'); grad.addColorStop(0.25, b.tier.fill); grad.addColorStop(1, b.tier.dark);
  g.fillStyle = grad; wobblyPath(x, y, r, t); g.fill();
  g.lineWidth = 3; g.strokeStyle = b.tier.dark; g.stroke();
  // drips
  g.fillStyle = b.tier.fill;
  for (let i = 0; i < 3; i++) { const dx = (i - 1) * r * 0.5; const dl = 6 + Math.sin(t * 2 + i) * 4; g.beginPath(); g.ellipse(x + dx, y + r * 0.8 + dl / 2, 5, dl, 0, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = 'rgba(255,255,255,0.7)'; g.beginPath(); g.ellipse(x - r * 0.4, y - r * 0.45, r * 0.18, r * 0.1, -0.6, 0, Math.PI * 2); g.fill();
  // number
  g.font = `bold ${Math.round(r * 0.85)}px "Baloo 2", system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 7; g.strokeStyle = 'rgba(0,0,0,0.55)'; g.strokeText(b.n, x, y + 2);
  g.fillStyle = '#fff'; g.fillText(b.n, x, y + 2);
  // pair-count pips
  for (let i = 0; i < b.pairs.length; i++) { g.fillStyle = '#fff'; blob(x - (b.pairs.length - 1) * 7 + i * 14, y - r - 10, 4); }
}
function drawStrands(b, bx, by) {
  const px = PX(), py = GROUND - 40;
  const stretch = Math.max(1, px - bx);
  const thick = Math.max(3, 22 - stretch / 14);
  g.fillStyle = b.tier.fill; g.strokeStyle = b.tier.fill; g.globalAlpha = 0.85; g.lineCap = 'round';
  const ends = [[-28, -30], [-30, 0], [-22, 28]];
  ends.forEach(([ex, ey], i) => {
    const sag = 18 + Math.sin(S.t * 6 + i) * 6;
    g.lineWidth = thick * (i === 1 ? 1 : 0.7);
    g.beginPath(); g.moveTo(bx + 10, by + ey * 0.6);
    g.quadraticCurveTo((bx + px) / 2, (by + py) / 2 + ey * 0.4 + sag, px + ex * 0.4, py + ey);
    g.stroke();
  });
  // goo stuck on pineapple
  for (let i = 0; i < 5; i++) blob(px - 14 + Math.sin(i * 2.1) * 14, py + 10 + Math.cos(i * 1.7) * 18, 9 + (i % 2) * 4);
  g.globalAlpha = 1;
}
function drawPineapple() {
  const ph = S.phase;
  const mood = ph === 'stuck' ? 'strain' : ph === 'trapped' || ph === 'eaten' ? 'scared' : S.gap < 0.6 ? 'scared' : 'happy';
  if (ph === 'eaten' && S.phaseT > 0.35) return;
  drawPineappleAt(PX(), GROUND, S.walk, 1, mood, ph === 'stuck' ? -0.12 : 0);
  if (ph === 'trapped') { // encased in goo
    const b = S.cur;
    g.globalAlpha = Math.min(0.85, S.phaseT * 3);
    g.fillStyle = b.tier.fill; wobblyPath(PX(), GROUND - 55, 75, S.t, 0.05); g.fill();
    g.globalAlpha = 1;
  }
}
function drawPineappleAt(x, gy, walk, s, mood, lean) {
  g.save(); g.translate(x, gy); g.scale(s, s); g.rotate(lean);
  const sw = Math.sin(walk * Math.PI);
  const bob = Math.abs(sw) * 3;
  // legs
  g.strokeStyle = '#7a5a1a'; g.lineWidth = 6; g.lineCap = 'round';
  [[-9, sw], [9, -sw]].forEach(([lx, a]) => {
    g.beginPath(); g.moveTo(lx, -28); g.lineTo(lx + a * 12, -10); g.lineTo(lx + a * 16, -2); g.stroke();
    g.fillStyle = '#e8543c'; g.beginPath(); g.ellipse(lx + a * 16 + 5, -2, 10, 6, 0, 0, Math.PI * 2); g.fill();
  });
  g.translate(0, -bob);
  // crown
  g.fillStyle = '#2fae4a';
  for (let i = -2; i <= 2; i++) {
    g.save(); g.translate(0, -88); g.rotate(i * 0.38 + Math.sin(walk * 2) * 0.05);
    g.beginPath(); g.moveTo(-7, 6); g.quadraticCurveTo(-4, -26 - (2 - Math.abs(i)) * 6, 0, -34 - (2 - Math.abs(i)) * 8); g.quadraticCurveTo(4, -26, 7, 6); g.fill();
    g.restore();
  }
  g.fillStyle = '#1f8a38'; g.beginPath(); g.ellipse(0, -86, 16, 7, 0, 0, Math.PI * 2); g.fill();
  // body
  const bodyGrad = g.createRadialGradient(-10, -65, 6, 0, -55, 42);
  bodyGrad.addColorStop(0, '#ffe680'); bodyGrad.addColorStop(1, '#f2a91c');
  g.fillStyle = bodyGrad; g.beginPath(); g.ellipse(0, -55, 30, 37, 0, 0, Math.PI * 2); g.fill();
  g.save(); g.clip();
  g.strokeStyle = 'rgba(176,110,10,0.55)'; g.lineWidth = 2;
  for (let k = -80; k < 80; k += 13) { g.beginPath(); g.moveTo(k, -100); g.lineTo(k + 60, 0); g.stroke(); g.beginPath(); g.moveTo(k + 60, -100); g.lineTo(k, 0); g.stroke(); }
  g.restore();
  g.strokeStyle = '#c47d0e'; g.lineWidth = 3; g.beginPath(); g.ellipse(0, -55, 30, 37, 0, 0, Math.PI * 2); g.stroke();
  // arms
  g.strokeStyle = '#7a5a1a'; g.lineWidth = 5;
  const arm = mood === 'scared' ? -1 : sw;
  g.beginPath(); g.moveTo(-27, -52); g.lineTo(-40, -42 + arm * 8); g.stroke();
  g.beginPath(); g.moveTo(27, -52); g.lineTo(40, -42 - arm * 8 - (mood === 'scared' ? 16 : 0)); g.stroke();
  // face
  const ex = 6; // looking forward
  g.fillStyle = '#fff'; blob(-8 + ex, -64, 9); blob(12 + ex, -64, 9);
  g.fillStyle = '#222';
  const pupil = mood === 'scared' ? -4 : 2;
  blob(-8 + ex + pupil, -63, mood === 'scared' ? 3 : 4.5); blob(12 + ex + pupil, -63, mood === 'scared' ? 3 : 4.5);
  g.fillStyle = '#fff'; blob(-6 + ex + pupil, -65, 1.5); blob(14 + ex + pupil, -65, 1.5);
  g.fillStyle = 'rgba(255,110,110,0.55)'; blob(-14 + ex, -50, 5); blob(22 + ex, -50, 5);
  g.strokeStyle = '#5a2a00'; g.lineWidth = 3; g.beginPath();
  if (mood === 'happy') g.arc(3 + ex, -50, 8, 0.15 * Math.PI, 0.85 * Math.PI);
  else if (mood === 'strain') { g.moveTo(-4 + ex, -46); g.lineTo(10 + ex, -46); g.moveTo(-6 + ex, -76); g.lineTo(-1 + ex, -73); g.moveTo(17 + ex, -76); g.lineTo(12 + ex, -73); }
  else { g.ellipse(3 + ex, -46, 5, 6, 0, 0, Math.PI * 2); }
  g.stroke();
  g.restore();
}
function drawMonster() {
  if (S.bench == null) return;
  let gap = S.gap;
  if (S.phase === 'eaten') gap = Math.max(-0.05, -S.phaseT);
  if (gap >= 0.999) return;
  const px = PX();
  const x = px - 70 - gap * (px + 120);
  const t = S.t * (S.phase === 'stuck' ? 5 : 8);
  g.save(); g.translate(x, GROUND);
  // shadow
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(0, 6, 80, 9, 0, 0, Math.PI * 2); g.fill();
  // 4 long creepy legs (back to front)
  g.strokeStyle = '#2b1f3a'; g.lineCap = 'round'; g.lineJoin = 'round';
  const legs = [[-50, 0], [-30, Math.PI], [25, Math.PI / 2], [45, Math.PI * 1.5]];
  legs.forEach(([hx, p], i) => {
    const s = Math.sin(t + p);
    const footX = hx + s * 18 + (hx > 0 ? 20 : -10);
    const kneeX = hx + (hx > 0 ? 28 : -26) + s * 6, kneeY = -105 - Math.max(0, Math.cos(t + p)) * 12;
    g.lineWidth = i < 2 ? 7 : 8;
    g.beginPath(); g.moveTo(hx, -62); g.lineTo(kneeX, kneeY); g.lineTo(footX, -Math.max(0, Math.cos(t + p)) * 10); g.stroke();
    g.fillStyle = '#2b1f3a'; g.beginPath(); g.moveTo(footX - 6, 0); g.lineTo(footX + 10, 2); g.lineTo(footX + 2, -6); g.fill();
  });
  // hunched body
  const bg = g.createLinearGradient(0, -100, 0, -40);
  bg.addColorStop(0, '#3d2b55'); bg.addColorStop(1, '#1a1226');
  g.fillStyle = bg; g.beginPath();
  g.moveTo(-70, -55); g.quadraticCurveTo(-40, -110, 20, -88); g.quadraticCurveTo(60, -80, 70, -62); g.quadraticCurveTo(10, -40, -70, -55); g.fill();
  // spiky back
  g.fillStyle = '#1a1226';
  for (let i = 0; i < 5; i++) { const sx = -50 + i * 18; g.beginPath(); g.moveTo(sx, -86 + i * 2); g.lineTo(sx + 6, -104 + i * 3); g.lineTo(sx + 12, -86 + i * 2); g.fill(); }
  // head + white mask
  g.save(); g.translate(78, -70 + Math.sin(t * 0.5) * 3); g.rotate(0.15);
  g.fillStyle = '#1a1226'; g.beginPath(); g.ellipse(-6, 0, 24, 22, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#f4f1ea'; g.beginPath();
  g.moveTo(0, -26); g.quadraticCurveTo(26, -24, 26, 0); g.quadraticCurveTo(24, 26, 4, 30); g.quadraticCurveTo(-12, 20, -8, 0); g.quadraticCurveTo(-8, -22, 0, -26); g.fill();
  g.strokeStyle = '#c9c2b4'; g.lineWidth = 2; g.stroke();
  // slanted evil eye holes
  g.fillStyle = '#111';
  g.beginPath(); g.moveTo(-2, -12); g.lineTo(10, -6); g.lineTo(0, -3); g.fill();
  g.beginPath(); g.moveTo(24, -12); g.lineTo(13, -6); g.lineTo(22, -3); g.fill();
  g.fillStyle = '#ff2a2a'; blob(3, -6, 1.8); blob(20, -6, 1.8);
  // jagged grin
  g.fillStyle = '#111'; g.beginPath(); g.moveTo(0, 10);
  for (let i = 0; i <= 6; i++) g.lineTo(2 + i * 3.4, 10 + (i % 2 ? 6 : 1));
  g.lineTo(22, 10); g.quadraticCurveTo(12, 22, 0, 10); g.fill();
  g.restore();
  g.restore();
}

// ---------- Layout ----------
function resize() {
  const wrap = canvas.parentElement.getBoundingClientRect();
  W = Math.round(Math.max(640, Math.min(1280, (H * wrap.width) / Math.max(1, wrap.height))));
  const scale = Math.min(wrap.width / W, wrap.height / H);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(W * scale * dpr); canvas.height = Math.round(H * scale * dpr);
  canvas.style.width = W * scale + 'px'; canvas.style.height = H * scale + 'px';
  g.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 200));

// legend
ui.legend.innerHTML = GOO_TIERS.slice(0, 3).map((t) => `<span><i style="background:${t.fill};width:${t.r / 3}px;height:${t.r / 3}px"></i>${t.pairs} pair${t.pairs > 1 ? 's' : ''}</span>`).join('');

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (mode === 'play' && S) update(dt);
  else if (S && (mode === 'over')) { S.t += dt; }
  draw();
  requestAnimationFrame(frame);
}
resize();
requestAnimationFrame(frame);
document.addEventListener('visibilitychange', () => { if (!document.hidden) last = performance.now(); });
window.__pm = { CONFIG, get state() { return S; }, get mode() { return mode; }, startPlay, tryAnswer: (t) => S && S.phase === 'stuck' && tryAnswer(t) };
