import { factorPairs, pairKey, parsePairs, tierFor, pickLevelNumbers, GOO_TIERS, allProducts, applyAttempt, isMastered, LEARN } from './logic.js';
import { initAudio, sfx } from './audio.js';
import { Voice } from './speech.js';
import { initCloud, cloudRecord, cloudSync } from './cloud.js';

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
  STUCK_RAMP_PER_LEVEL: 0.25, // light difficulty ramp: a little less time per level…
  STUCK_MIN_SECONDS: 9,       // …but never below this
  GRACE_SECONDS: 1.5,         // after time-out / monster catch, keep listening this long for an answer already being spoken
  SPEECH_LATENCY: 0.7,        // seconds between starting to speak and the first recognised words
  LEARN,                      // adaptive selection tunables (FAST = 2.0 s "mastered" threshold, etc.)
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
  ansCard: $('answerCard'), ansBody: $('answerBody'), ansBar: $('answerBar'), ansBtn: $('gotIt'),
  slots: $('slots'), timer: $('timerFill'), overlay: $('overlay'), ovTitle: $('ovTitle'), ovBody: $('ovBody'),
  ovBtn: $('ovBtn'), monsterBtn: $('monsterBtn'), keypad: $('keypad'), typed: $('typed'), kbToggle: $('kbToggle'), legend: $('legend'),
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


// ---------- Monster preference (start-screen toggle; default ON) ----------
let monsterOn = store.get('monster', true) !== false; // only an explicit false turns it off
function syncMonsterBtn() {
  const b = ui.monsterBtn; if (!b) return;
  b.setAttribute('aria-checked', monsterOn ? 'true' : 'false');
  b.setAttribute('aria-label', monsterOn ? 'Skinwalker monster on' : 'Skinwalker monster off');
  b.textContent = monsterOn ? '👹 Skinwalker ON' : '👹 Skinwalker OFF';
  const hint = $('monsterHint');
  if (hint) hint.textContent = monsterOn ? '… and the skinwalker comes for you' : '';
}
function setMonsterOn(on) {
  monsterOn = !!on;
  store.set('monster', monsterOn);
  syncMonsterBtn();
}
syncMonsterBtn();
ui.monsterBtn.addEventListener('click', (e) => { e.stopPropagation(); setMonsterOn(!monsterOn); });

// ---------- Per-number stats (all attempts ever) ----------
function recordAttempt(n, secs, solved) {
  const st = store.get('stats', {});
  const round = store.get('rounds', 0), ts = Date.now();
  st[n] = applyAttempt(st[n], secs, solved ? 1 : 0, round, ts);
  store.set('stats', st);
  if (!solved) retryNext = n; // missed: gets a retry slot in the second half of the next try
  cloudRecord(n, secs, solved, round, ts);
}
export function statsHTML(highlight = new Set()) {
  const st = store.get('stats', {});
  const P = allProducts();
  const avgs = P.filter((n) => st[n] && st[n].count).map((n) => st[n].sum / st[n].count);
  const lo = Math.min(...avgs), hi = Math.max(...avgs);
  const color = (a) => { const t = hi > lo ? (a - lo) / (hi - lo) : 0; return `hsl(${Math.round(120 * (1 - t))}, 78%, ${48 + 6 * Math.sin(t * Math.PI)}%)`; };
  const tiles = P.map((n) => {
    const e = st[n];
    const hl = highlight.has(n) ? ' hl' : '';
    if (!e || !e.count) return `<div class="tile none${hl}"><b>${n}</b><span>—</span></div>`;
    const a = e.sum / e.count;
    const solvedN = e.solved ?? (e.count - (e.fails || 0));
    const mk = isMastered(e) ? '<em class="mst" title="mastered: last 3 under 2s">✓</em>' : '';
    if (solvedN <= 0) return `<div class="tile never${hl}" title="${e.count} tries, never solved yet"><b>${n}</b><span>✗ ${a.toFixed(1)}s</span><small>${e.count} ${e.count === 1 ? 'try' : 'tries'}</small></div>`;
    return `<div class="tile${hl}" style="background:${color(a)}" title="${e.count} tries, ${e.fails} stuck${mk ? ', mastered' : ''}">${mk}<b>${n}</b><span>${a.toFixed(1)}s</span><small>${e.count} ${e.count === 1 ? 'try' : 'tries'}</small></div>`;
  }).join('');
  const slow = P.filter((n) => st[n] && st[n].count).sort((a, b) => st[b].sum / st[b].count - st[a].sum / st[a].count).slice(0, 5);
  const practice = slow.length
    ? `<div class="practice"><b>Practice these:</b> ${slow.map((n) => `<span>${n} = ${factorPairs(n).map(([a, b]) => `${b}×${a}`).join(', ')} <i>(${(st[n].sum / st[n].count).toFixed(1)}s)</i></span>`).join('')}</div>`
    : '<div class="practice">Play a level to see your stats!</div>';
  return `<div class="statsgrid">${tiles}</div><div class="statlegend"><span class="sw" style="background:hsl(120,78%,48%)"></span>fast <span class="sw" style="background:hsl(60,78%,54%)"></span> <span class="sw" style="background:hsl(0,78%,48%)"></span>slow <span class="sw" style="background:#bbb"></span>not tried yet <span class="sw" style="background:#111"></span>never solved yet <b class="mstl">✓</b> mastered${highlight.size ? ' <span class="sw hlsw"></span>this level' : ''}</div>${practice}`;
}

// ---------- State ----------
let S = null;
let mode = 'title'; // title | play | over
let level = store.get('level', 1);
let totalScore = 0;
let retryNext = null;
const voice = new Voice(onHeard, onMicStatus);

function newLevel() {
  const round = store.get('rounds', 0) + 1; store.set('rounds', round);
  const nums = pickLevelNumbers({ stats: store.get('stats', {}), round, count: CONFIG.BALLS_PER_LEVEL, retry: retryNext });
  retryNext = null;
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
    bench: benchmarkFor(level), gap: 1, monsterOn, monsterSeen: false, growlCd: 0, particles: [], floaters: [], chunks: [], decals: [], splats: [], pool: 0, eatX: 0, torn: false,
    endX: x + 250, phaseT: 0, shake: 0, lastTick: 0,
  };
  ui.stuck.hidden = true;
  updateHud();
}

// ---------- Input: voice + typing ----------
const ERR_TEXT = {
  'network': 'speech service unreachable', 'audio-capture': 'no microphone found',
  'not-allowed': 'permission needed', 'service-not-allowed': 'speech service not allowed',
  'language-not-supported': 'language not supported',
};
function onMicStatus(st, err) {
  const m = ui.mic; const why = err ? (ERR_TEXT[err] || err) : '';
  m.title = err ? 'Speech error: ' + err : '';
  if (st === 'listening') { m.textContent = '🎤 Listening'; m.className = 'mic on'; }
  else if (st === 'blocked') { m.textContent = '🎤 Mic blocked – allow it in the address bar, then tap here'; m.className = 'mic off'; showKeypad(true); }
  else if (st === 'needs-tap') { m.textContent = `🎤 Not listening (${why}) – tap to turn on`; m.className = 'mic off'; }
  else if (st === 'unsupported') { m.textContent = '🎤 No speech support in this browser – use Chrome or Safari, or the keypad'; m.className = 'mic off'; showKeypad(true); }
  else if (st === 'paused') { m.textContent = '🔊 Reading the answer…'; m.className = 'mic warn'; }
  else if (st === 'error') { m.textContent = `🎤 ${why} – retrying… (tap to retry now)`; m.className = 'mic warn'; }
  else { m.textContent = '🎤 Not listening – tap to turn on'; m.className = 'mic off'; }
}
ui.mic.addEventListener('click', (e) => { e.stopPropagation(); initAudio(); voice.restart(); });
// any tap/click is a user gesture: use it to revive the recogniser if it's down (Safari needs gestures)
window.addEventListener('pointerdown', () => { if (voice.wanted && !voice.running && !voice.starting) { voice.needsTap ? voice.restart() : voice.ensure(); } }, true);
function onHeard(fullText, display, meta) {
  ui.transcript.textContent = display ? `“${display}”` : '';
  if (!S || S.phase !== 'stuck') return;
  if (S.grace) {
    // grace window: only accept speech that started before the deadline
    const started = meta && meta.startedAt != null ? meta.startedAt - CONFIG.SPEECH_LATENCY * 1000 : Infinity;
    if (started > S.grace.deadline) return;
  }
  tryAnswer(fullText);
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
  if (S && S.phase === 'stuck' && !S.grace) tryAnswer(v.replace(/(\d+)\s*[x×*]\s*(\d+)/gi, '$1 x $2 .'));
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
  if ((e.key === 'Enter' || e.key === ' ') && S && S.answerUp) { e.preventDefault(); answerDone(); return; }
  if (e.key === 'Enter' && mode !== 'play' && !(document.activeElement && document.activeElement.tagName === 'BUTTON')) ui.ovBtn.click();
});

// ---------- Game flow ----------
function startPlay() {
  initAudio();
  try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch (_) {}
  clearTimeout(speakSafety); voice.resume();
  ui.ansCard.hidden = true;
  if (!voice.supported) onMicStatus('unsupported');
  else if (!voice.wanted || voice.needsTap || voice.blocked) voice.start();
  else voice.ensure();
  newLevel();
  mode = 'play';
  ui.overlay.hidden = true;
}
ui.ovBtn.addEventListener('click', (e) => { e.stopPropagation(); startPlay(); });
ui.ansCard.addEventListener('click', (e) => { e.stopPropagation(); answerDone(); });

function grab(b) {
  S.phase = 'stuck'; S.cur = b; S.found = new Set(); S.stuckT = 0; S.anchor = b.x; S.lastTick = 0;
  const base = Math.max(Math.min(CONFIG.STUCK_MIN_SECONDS, CONFIG.STUCK_SECONDS), CONFIG.STUCK_SECONDS - CONFIG.STUCK_RAMP_PER_LEVEL * (level - 1));
  S.limit = base + CONFIG.EXTRA_SECONDS_PER_PAIR * (b.pairs.length - 1);
  S.grace = null;
  voice.mark();
  voice.ensure();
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
  recordAttempt(b.n, S.stuckT, true);
  const bonus = Math.max(0, Math.round((S.limit - S.stuckT) * 10));
  const pts = 100 * b.pairs.length + bonus;
  S.score += pts;
  b.done = true; b.popX = S.anchor;
  if (S.grace) {
    floater(S.grace.kind === 'monster' ? 'Just in time! 😅' : 'Phew – just in time!', '#fff', -55);
    if (S.grace.kind === 'monster') { S.gap = 0.45; S.monsterSeen = false; S.shake = 0.25; sfx.growl(); } // skinwalker recoils
    S.grace = null;
  }
  S.phase = 'walk'; S.cur = null;
  ui.stuck.hidden = true;
  sfx.snap();
  burst(screenX(S.anchor), GROUND - b.tier.r, b.tier.fill, 26);
  burst(PX(), GROUND - 30, b.tier.fill, 14);
  floater(`+${pts}`, '#ffe14d');
  updateHud();
}
// ---------- Show the real answer when stuck ----------
const SAY = ['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve'];
function sortedPairs(b) { return b.pairs.map(([a, c]) => [Math.min(a, c), Math.max(a, c)]).sort((x, y) => x[0] - y[0]); }
function answerHTML(b, found, cls = '') {
  const chips = sortedPairs(b).map(([a, c]) => {
    const got = found && found.has(pairKey(a, c));
    return `<span class="pair ${got ? 'got' : 'miss'}">${c} × ${a}${got ? ' <i>✓</i>' : ''}</span>`;
  }).join('<span class="dot">·</span>');
  return `<div class="answer ${cls}"><span class="ansn">${b.n}</span><span class="eq">=</span>${chips}</div>`;
}
let answerTimer = null, speakSafety = null;
function speakAnswer(b) {
  const ss = window.speechSynthesis; if (!ss || !window.SpeechSynthesisUtterance) return;
  const text = `${b.n} is ` + sortedPairs(b).map(([a, c]) => `${SAY[c]} times ${SAY[a]}`).join(', ');
  try {
    ss.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 0.9; u.lang = 'en-US';
    const done = () => { clearTimeout(speakSafety); setTimeout(() => voice.resume(), 350); }; // small gap: avoid hearing the tail
    u.onend = done; u.onerror = done;
    voice.pause();
    clearTimeout(speakSafety); speakSafety = setTimeout(done, 9000); // some browsers never fire onend
    ss.speak(u);
  } catch (_) { voice.resume(); }
}
function showAnswerCard(b, found) {
  ui.ansBody.innerHTML = answerHTML(b, found);
  ui.ansCard.hidden = false;
  S.answerUp = true; S.answerT = 0;
  ui.ansBar.style.width = '100%';
  speakAnswer(b);
}
function answerDone() {
  if (!S || !S.answerUp || S.answerT < 1.2) return; // avoid instant accidental skip
  S.answerUp = false; ui.ansCard.hidden = true;
  fail('Stuck in the goo! 🫠', `Time ran out on <b>${S.cur.n}</b>. Here's the answer to learn:` + answerHTML(S.cur, S.found, 'small'));
}
const ANSWER_SECONDS = 6;

function startGrace(kind) {
  if (kind === 'monster' && !monsterOn) return;
  S.grace = { kind, t: 0, deadline: performance.now() };
  ui.timer.style.width = '0%';
}
function trapped() {
  S.phase = 'trapped'; S.phaseT = 0; S.trapFrom = S.px;
  recordAttempt(S.cur.n, S.limit, false);
  sfx.stuck(); S.shake = 0.4;
  ui.stuck.hidden = true;
}
try { localStorage.removeItem('pm_blood'); } catch {}
const JUICE = { main: '#ffc61a', bright: '#fff066', dark: '#d99a00', pool: '#f2b705' }; // pineapple juice (the only mode)
const gore = () => JUICE;
const BITES = [0.42, 0.85, 1.25, 1.65];
const statsOv = $('statsOverlay');
// ---------- Cloud sync indicator ----------
const cloudEl = $('cloud');
function onCloud(st, err) {
  const t = { syncing: '☁️ syncing…', synced: '☁️ synced', offline: '☁️ offline – saved here' }[st] || st;
  cloudEl.textContent = t; cloudEl.className = 'cloud ' + st;
  cloudEl.title = st === 'offline' ? 'Will retry automatically. ' + (err || '') : 'Stats are saved online';
  if (st === 'synced' && !statsOv.hidden) $('statsBody').innerHTML = statsHTML();
}
cloudEl.addEventListener('click', (e) => { e.stopPropagation(); cloudSync(); });
initCloud(onCloud);
$('statsBtn').addEventListener('click', (e) => { e.stopPropagation(); $('statsBody').innerHTML = statsHTML(); statsOv.hidden = false; });
$('statsClose').addEventListener('click', (e) => { e.stopPropagation(); statsOv.hidden = true; voice.ensure(); });
function eaten() {
  if (!monsterOn) return; // Skinwalker OFF: never eat / never record an eat-fail
  S.eatenOn = S.phase === 'stuck' && S.cur ? { b: S.cur, found: new Set(S.found) } : null;
  if (S.eatenOn) recordAttempt(S.cur.n, S.stuckT, false); // eaten while stuck = failed try
  S.phase = 'eaten'; S.phaseT = 0; S.bitesDone = 0; S.torn = false; S.eatX = S.px;
  sfx.growl(); S.shake = 0.3; ui.stuck.hidden = true;
}
function spray(x, y, n, power = 1) {
  const c = gore();
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.6, sp = (200 + Math.random() * 650) * power;
    S.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: 2 + Math.random() * 6,
      color: Math.random() < 0.3 ? c.dark : Math.random() < 0.5 ? c.bright : c.main, life: 1.2 + Math.random(), juice: true });
  }
}
function screenSplat(n) {
  for (let i = 0; i < n; i++) {
    const x = W * (0.15 + Math.random() * 0.7), y = H * (0.08 + Math.random() * 0.55);
    const r = 18 + Math.random() * 45;
    const drips = [];
    const nd = 1 + Math.floor(Math.random() * 4);
    for (let k = 0; k < nd; k++) drips.push({ dx: (Math.random() - 0.5) * r * 1.4, len: 0, speed: 25 + Math.random() * 70, max: 60 + Math.random() * 260, w: 4 + Math.random() * 7 });
    const lobes = []; for (let k = 0; k < 9; k++) lobes.push([Math.random() * Math.PI * 2, r * (0.3 + Math.random() * 0.7), r * (0.15 + Math.random() * 0.35)]);
    S.splats.push({ x, y, r, drips, lobes, a: 0.92 });
  }
}
function tearPineapple() {
  const x = PX(), y = GROUND - 55;
  const pieces = [['crown', 0, -40], ['chunk', -16, -15], ['chunk', 16, -15], ['chunk', -14, 15], ['chunk', 14, 15], ['chunk', 0, 0], ['leg', -9, 30], ['leg', 9, 30], ['eye', -2, -10], ['eye', 18, -10]];
  for (const [kind, dx, dy] of pieces) {
    const a = Math.atan2(dy - 10, dx + (Math.random() - 0.5) * 20);
    const sp = 260 + Math.random() * 320;
    S.chunks.push({ kind, x: x + dx, y: y + dy, vx: Math.cos(a) * sp + 80, vy: Math.sin(a) * sp - 260, rot: 0, vr: (Math.random() - 0.5) * 14, r: kind === 'chunk' ? 14 + Math.random() * 6 : 10, rest: false });
  }
}
function updateGore(dt) {
  if (!S) return;
  if (S.torn) S.pool = Math.min(1, S.pool + dt * 0.35);
  for (const c of S.chunks) {
    if (c.rest) continue;
    c.vy += 1100 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.rot += c.vr * dt;
    if (c.x < 10 || c.x > W - 10) c.vx *= -0.6;
    if (c.y > GROUND - 6) { c.y = GROUND - 6; c.vy *= -0.3; c.vx *= 0.55; c.vr *= 0.5; if (Math.abs(c.vy) < 40) { c.rest = true; c.vy = 0; } addDecal(c.x, 10 + Math.random() * 12); }
  }
  for (const sp of S.splats) for (const d of sp.drips) if (d.len < d.max) d.len += d.speed * dt * (1 - d.len / (d.max * 1.15));
}
function addDecal(sx, r) { if (S.decals.length < 220) S.decals.push({ wx: S.px + (sx - PX()), r, k: Math.random() }); }
function fail(title, body) {
  mode = 'over';
  ui.overlay.querySelector('.card').classList.remove('wide');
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
  S.bench = bestMap[level]; // HUD "Best" shows the (new) best for the level just finished
  updateHud();
  store.set('bestAvg', bestMap);
  store.set('lastAvg', +avg.toFixed(2)); store.set('lastAvgT', Date.now());
  totalScore += S.score;
  const doneLevel = level;
  level++;
  store.set('level', level);
  store.set('maxLevel', Math.max(level, store.get('maxLevel', 1)));
  cloudSync();
  ui.ovTitle.textContent = `Level ${doneLevel} complete! 🍍`;
  ui.ovBody.innerHTML = `Average: <b>${avg.toFixed(1)}s</b> per goo ball` +
    (isBest ? ' — <b>new best!</b>' : ` (best ${prevBest.toFixed(1)}s)`) +
    `<br>Score: <b>${S.score}</b> <small>— the skinwalker chases you if you're slower than your best.</small>` +
    `<h2>Your times for every number</h2>` + statsHTML(new Set(S.balls.map((b) => b.n)));
  ui.overlay.querySelector('.card').classList.add('wide');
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
  } else if (S.phase === 'stuck' && S.grace) {
    // grace: everything frozen at the deadline while a last-second answer can still land
    S.grace.t += dt;
    if (S.grace.t >= CONFIG.GRACE_SECONDS) { const k = S.grace.kind; S.grace = null; k === 'monster' ? eaten() : trapped(); }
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
    if (left <= 0) startGrace('time');
  } else if (S.phase === 'trapped') {
    S.phaseT += dt;
    const k = Math.min(1, S.phaseT / 0.25);
    S.px = S.trapFrom + (S.anchor - S.trapFrom) * (1 - Math.pow(1 - k, 3));
    if (S.phaseT > 0.7 && !S.answerUp && !S.answerShown) { S.answerShown = true; showAnswerCard(S.cur, S.found); }
    if (S.answerUp) {
      S.answerT += dt;
      ui.ansBar.style.width = Math.max(0, 100 * (1 - S.answerT / ANSWER_SECONDS)) + '%';
      if (S.answerT >= ANSWER_SECONDS) answerDone();
    }
  } else if (S.phase === 'eaten') {
    S.phaseT += dt;
    while (S.bitesDone < BITES.length && S.phaseT >= BITES[S.bitesDone]) {
      const i = S.bitesDone++;
      sfx.crunch(i); S.shake = 0.5;
      const hx = PX() + 6, hy = GROUND - 60;
      if (i === 0) { tearPineapple(); S.torn = true; spray(hx, hy, 90, 1.1); screenSplat(4); }
      else { spray(hx, hy, 55, 0.9); screenSplat(2 + (i % 2)); }
      for (let k = 0; k < 6; k++) addDecal(PX() + (Math.random() - 0.3) * 140, 6 + Math.random() * 16);
    }
    if (S.torn && Math.random() < dt * 25) spray(PX() + 10, GROUND - 40, 3, 0.45); // dripping from the jaws
    if (S.phaseT > 3.1) {
      const eo = S.eatenOn;
      fail('The skinwalker got you! 😱', `You were slower than your best average (${S.bench.toFixed(1)}s). Be quick and it stays away!` +
        (eo ? `<br>You were stuck on <b>${eo.b.n}</b>. Here's the answer to learn:` + answerHTML(eo.b, eo.found, 'small') : ''));
      if (eo) speakAnswer(eo.b);
    }
  }

  // Monster pacing vs. benchmark (fully disabled when Skinwalker is OFF)
  if (monsterOn && S.bench != null && (S.phase === 'walk' || S.phase === 'stuck') && !S.grace) {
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
    if (S.gap <= 0) { S.gap = 0; S.phase === 'stuck' ? startGrace('monster') : eaten(); }
  }
  if (S.phase !== 'stuck' && S.phase !== 'trapped' && S.phase !== 'eaten') {
    const ph = S.walk; S.walk += (S.v / 60) * dt * 2.2;
    if (Math.floor(ph) !== Math.floor(S.walk) && S.v > 40) sfx.step();
  } else if (S.phase === 'stuck') S.walk += (S.v / 60) * dt * 2.2 + dt * 3; // straining legs
  for (const p of S.particles) {
    p.vy += 900 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
    if (p.y > GROUND + 8) { if (p.juice) { if (Math.random() < 0.35) addDecal(p.x, p.r * 1.6); p.life = 0; } else { p.y = GROUND + 8; p.vy *= -0.3; p.vx *= 0.7; } }
  }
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
function floater(text, color, dy = 0) { S.floaters.push({ text, color, x: PX(), y: GROUND - 150 + dy, life: 1.2 }); }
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
    drawGroundGore();
    for (const b of S.balls) if (!b.done) drawGooBall(b);
    drawPineapple();
    drawChunks();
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
  if (S) drawScreenSplats();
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
  const mood = ph === 'stuck' ? 'strain' : ph === 'trapped' || ph === 'eaten' ? 'scared' : (monsterOn && S.gap < 0.6) ? 'scared' : 'happy';
  if (ph === 'eaten' && S.torn) return;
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
// ---------- Skinwalker (original design) ----------
function ik(hx, hy, fx, fy, l1, l2, bend) {
  const dx = fx - hx, dy = fy - hy;
  let d = Math.hypot(dx, dy);
  d = Math.min(d, l1 + l2 - 0.01);
  const a = Math.atan2(dy, dx);
  const c = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))));
  const ang = a + c * bend;
  return [hx + Math.cos(ang) * l1, hy + Math.sin(ang) * l1];
}
const rand = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
function monsterX() {
  const px = PX();
  if (S.phase === 'eaten') {
    const from = px - 135, to = px - 118;
    const k = Math.min(1, S.phaseT / 0.3);
    return from + (to - from) * k;
  }
  return px - 135 - S.gap * (px + 170);
}
function drawMonster() {
  if (!monsterOn || S.bench == null) return;
  if (S.phase !== 'eaten' && S.gap >= 0.999) return;
  const eating = S.phase === 'eaten';
  const x = monsterX();
  const t = eating ? S.phaseT * 2 : S.t * (S.phase === 'stuck' ? 2.4 : 3.4);
  // bite animation: head dips + jaw
  let dip = 0, jaw = 0.08 + Math.max(0, Math.sin(S.t * 1.3)) * 0.12;
  if (eating) {
    for (const bt of BITES) {
      const u = (S.phaseT - (bt - 0.28)) / 0.4;
      if (u > 0 && u < 1) { jaw = u < 0.7 ? 0.75 * (u / 0.7) : 0.75 * (1 - (u - 0.7) / 0.3); dip = Math.sin(u * Math.PI) * 22; }
    }
    if (S.phaseT < 0.15) jaw = 0.7;
  }
  g.save(); g.translate(x, GROUND);
  g.fillStyle = 'rgba(0,0,0,0.28)'; g.beginPath(); g.ellipse(0, 6, 110, 10, 0, 0, Math.PI * 2); g.fill();
  const bob = Math.sin(t * 2) * 3;
  const rearHip = [-60, -150 + bob], shoulder = [48, -168 + bob];
  // legs: [hip, phase, front?, far?]
  const legs = [[rearHip, 0.5, false, true], [shoulder, 0.0, true, true], [rearHip, 0.0, false, false], [shoulder, 0.5, true, false]];
  const drawLeg = ([hip, ph, front, far]) => {
    const p = (t / (Math.PI * 2) + ph) % 1;
    const swing = p < 0.35; // slow creeping gait: short swing, long stance
    const stride = 46;
    const fxo = swing ? -stride / 2 + (p / 0.35) * stride : stride / 2 - ((p - 0.35) / 0.65) * stride;
    const lift = swing ? Math.sin((p / 0.35) * Math.PI) * 26 : 0;
    const baseX = hip[0] + (front ? 28 : -6) + (far ? 10 : 0);
    const footX = eating ? baseX + (front ? 22 : -10) : baseX + fxo, footY = -lift;
    g.strokeStyle = far ? '#15110f' : '#2b2420';
    g.lineCap = 'round'; g.lineJoin = 'round';
    if (front) {
      const wrist = [footX, footY - 10];
      const elbow = ik(hip[0], hip[1], wrist[0], wrist[1], 88, 84, -1); // elbow bends back
      g.lineWidth = 8; g.beginPath(); g.moveTo(hip[0], hip[1]); g.lineTo(elbow[0], elbow[1]); g.stroke();
      g.lineWidth = 4.5; g.beginPath(); g.moveTo(elbow[0], elbow[1]); g.lineTo(wrist[0], wrist[1]); g.stroke();
      g.fillStyle = g.strokeStyle; blob(elbow[0], elbow[1], 5);
      // long claw fingers
      g.lineWidth = 2; g.strokeStyle = '#d9d2c3';
      for (let k = -1; k <= 1; k++) { g.beginPath(); g.moveTo(wrist[0], wrist[1]); g.quadraticCurveTo(wrist[0] + 8 + k * 3, wrist[1] + 4, wrist[0] + 16 + k * 5, footY + 1); g.stroke(); }
    } else {
      const hock = [footX - 14, footY - 34];
      const knee = ik(hip[0], hip[1], hock[0], hock[1], 72, 78, 1); // knee forward, hock back
      g.lineWidth = 10; g.beginPath(); g.moveTo(hip[0], hip[1]); g.lineTo(knee[0], knee[1]); g.stroke();
      g.lineWidth = 5; g.beginPath(); g.moveTo(knee[0], knee[1]); g.lineTo(hock[0], hock[1]); g.lineTo(footX, footY); g.stroke();
      g.fillStyle = g.strokeStyle; blob(knee[0], knee[1], 6); blob(hock[0], hock[1], 4);
      g.lineWidth = 2; g.strokeStyle = '#d9d2c3';
      g.beginPath(); g.moveTo(footX, footY); g.lineTo(footX + 12, footY + 1); g.moveTo(footX, footY); g.lineTo(footX + 9, footY - 4); g.stroke();
    }
  };
  legs.filter((l) => l[3]).forEach(drawLeg);
  // gaunt torso with sunken belly
  const bg = g.createLinearGradient(0, -200, 0, -125);
  bg.addColorStop(0, '#3a312b'); bg.addColorStop(1, '#16110e');
  g.fillStyle = bg; g.beginPath();
  g.moveTo(-82, -158 + bob);
  g.quadraticCurveTo(-40, -186 + bob, 10, -186 + bob);
  g.quadraticCurveTo(50, -200 + bob, 66, -178 + bob);
  g.quadraticCurveTo(74, -150 + bob, 52, -140 + bob);
  g.quadraticCurveTo(10, -150 + bob, -20, -132 + bob);
  g.quadraticCurveTo(-55, -128 + bob, -82, -158 + bob);
  g.fill();
  // ribs
  g.strokeStyle = 'rgba(150,130,112,0.55)'; g.lineWidth = 2;
  for (let k = 0; k < 6; k++) { const rx = -6 + k * 9; g.beginPath(); g.moveTo(rx, -178 + bob); g.quadraticCurveTo(rx + 8, -160 + bob, rx + 2, -146 + bob + k * 0.5); g.stroke(); }
  // hip bones + spine knobs
  g.fillStyle = '#4a3f36'; blob(-60, -165 + bob, 6);
  for (let k = 0; k < 9; k++) blob(-70 + k * 15, -182 + bob - Math.sin((k / 8) * Math.PI) * 8 + (k > 6 ? -6 : 0), 3.2);
  // matted fur tufts along the back and belly
  for (let i = 0; i < 46; i++) {
    const u = i / 45, bx = -82 + u * 148;
    const top = -160 - Math.sin(u * Math.PI) * 30 - (u > 0.8 ? 8 : 0) + bob;
    const len = 8 + rand(i) * 14, ang = -2.1 + rand(i + 9) * 1.2 + Math.sin(S.t * 2 + i) * 0.06;
    g.strokeStyle = rand(i + 3) < 0.5 ? '#120e0c' : '#4b4038'; g.lineWidth = 2 + rand(i + 5) * 2;
    g.beginPath(); g.moveTo(bx, top + 4); g.lineTo(bx + Math.cos(ang) * len, top + 4 + Math.sin(ang) * len); g.stroke();
    if (i % 3 === 0) { const by = -138 + bob + Math.sin(u * Math.PI) * 4; g.beginPath(); g.moveTo(bx, by); g.lineTo(bx - 3, by + 7 + rand(i) * 9); g.stroke(); }
  }
  // neck reaching forward and low
  const head = [118 + (eating ? 8 : 0), -168 + bob + dip];
  g.strokeStyle = '#231c18'; g.lineWidth = 16; g.lineCap = 'round';
  g.beginPath(); g.moveTo(52, -176 + bob); g.quadraticCurveTo(92, -196 + bob, head[0] - 8, head[1] - 6); g.stroke();
  for (let i = 0; i < 10; i++) { const u = i / 9; const nx = 52 + u * (head[0] - 60), ny = -186 + bob - Math.sin(u * Math.PI) * 10 + u * (head[1] + 180 - bob); g.strokeStyle = '#120e0c'; g.lineWidth = 2; g.beginPath(); g.moveTo(nx, ny - 4); g.lineTo(nx - 6, ny - 12 - rand(i + 40) * 6); g.stroke(); }
  legs.filter((l) => !l[3]).forEach(drawLeg);
  drawSkull(head[0], head[1], jaw, eating && S.torn);
  g.restore();
}
function drawSkull(hx, hy, jaw, juicy) {
  g.save(); g.translate(hx, hy); g.rotate(0.35);
  const bone = '#ece6d6', shade = '#b8ad98';
  // broken, twisted antlers
  g.strokeStyle = '#d8cfbc'; g.lineWidth = 3.5; g.lineCap = 'round';
  g.beginPath(); g.moveTo(-6, -16); g.quadraticCurveTo(-18, -38, -10, -56); g.moveTo(-14, -34); g.lineTo(-26, -42); g.moveTo(-11, -48); g.lineTo(-2, -60); g.stroke();
  g.lineWidth = 3; g.beginPath(); g.moveTo(4, -16); g.quadraticCurveTo(10, -34, 22, -40); g.moveTo(12, -30); g.lineTo(14, -44); g.stroke();
  // lower jaw (opens)
  g.save(); g.translate(6, 8); g.rotate(jaw);
  g.fillStyle = shade; g.beginPath(); g.moveTo(0, 0); g.lineTo(40, 6); g.quadraticCurveTo(44, 10, 38, 12); g.lineTo(2, 10); g.closePath(); g.fill();
  g.fillStyle = '#fffaf0'; for (let k = 0; k < 6; k++) g.fillRect(10 + k * 5, 2, 3, 5 - (k % 2));
  if (juicy) { g.fillStyle = gore().main; g.beginPath(); g.ellipse(26, 8, 14, 5, 0.1, 0, Math.PI * 2); g.fill(); g.fillRect(20, 10, 3, 9); g.fillRect(31, 11, 2.5, 6); }
  g.restore();
  // cranium + long snout
  const sk = g.createLinearGradient(0, -20, 0, 14); sk.addColorStop(0, '#fbf8ef'); sk.addColorStop(1, shade);
  g.fillStyle = sk; g.beginPath();
  g.moveTo(-18, -2); g.quadraticCurveTo(-18, -22, 2, -20); g.quadraticCurveTo(18, -18, 26, -6);
  g.quadraticCurveTo(40, -2, 50, 4); g.quadraticCurveTo(52, 10, 44, 11); g.lineTo(8, 10); g.quadraticCurveTo(-16, 12, -18, -2); g.fill();
  g.strokeStyle = '#9d927e'; g.lineWidth = 1.5; g.stroke();
  // cracks
  g.beginPath(); g.moveTo(-6, -19); g.lineTo(-3, -12); g.lineTo(-7, -7); g.stroke();
  // upper teeth
  g.fillStyle = '#fffaf0'; for (let k = 0; k < 6; k++) g.fillRect(14 + k * 5, 9, 3, 5 + (k % 2));
  // hollow eye socket + glowing pinpoint
  g.fillStyle = '#0b0807'; g.beginPath(); g.ellipse(4, -6, 9, 7, -0.25, 0, Math.PI * 2); g.fill();
  const fl = 0.75 + Math.sin(S.t * 9) * 0.15 + rand(Math.floor(S.t * 12)) * 0.1;
  const gl = g.createRadialGradient(6, -5, 0, 6, -5, 8); gl.addColorStop(0, `rgba(255,248,215,${fl})`); gl.addColorStop(0.3, `rgba(255,220,150,${fl * 0.45})`); gl.addColorStop(1, 'rgba(255,200,120,0)');
  g.fillStyle = gl; blob(6, -5, 8); g.fillStyle = '#fffbe8'; blob(6, -5, 1.4);
  // nasal cavity
  g.fillStyle = '#1a1310'; g.beginPath(); g.ellipse(42, 2, 4, 2.2, 0.3, 0, Math.PI * 2); g.fill();
  if (juicy) { g.fillStyle = gore().main; g.beginPath(); g.ellipse(36, 10, 12, 4, 0, 0, Math.PI * 2); g.fill(); g.fillRect(30, 10, 3, 10 + Math.sin(S.t * 3) * 3); g.fillRect(40, 10, 2.5, 7); }
  g.restore();
}
// ---------- Gore rendering ----------
function drawGroundGore() {
  const c = gore();
  if (S.pool > 0) {
    const x = screenX(S.eatX);
    g.fillStyle = c.pool; g.globalAlpha = 0.9;
    g.beginPath(); g.ellipse(x + 10, GROUND + 8, 130 * S.pool, 14 * S.pool + 2, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = c.dark; g.beginPath(); g.ellipse(x + 4, GROUND + 9, 70 * S.pool, 7 * S.pool + 1, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.25)'; g.beginPath(); g.ellipse(x - 30 * S.pool, GROUND + 5, 20 * S.pool, 2.5 * S.pool, 0, 0, Math.PI * 2); g.fill();
    g.globalAlpha = 1;
  }
  for (const d of S.decals) {
    const x = screenX(d.wx); if (x < -50 || x > W + 50) continue;
    g.fillStyle = d.k < 0.5 ? c.main : c.dark; g.globalAlpha = 0.85;
    g.beginPath(); g.ellipse(x, GROUND + 4 + d.k * 8, d.r, d.r * 0.28, 0, 0, Math.PI * 2); g.fill();
  }
  g.globalAlpha = 1;
}
function drawChunks() {
  const c = gore();
  for (const ch of S.chunks) {
    g.save(); g.translate(ch.x, ch.y); g.rotate(ch.rot);
    if (ch.kind === 'chunk') {
      g.fillStyle = '#f5b424'; g.beginPath();
      for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2, r = ch.r * (0.65 + rand(i + ch.r) * 0.45); i ? g.lineTo(Math.cos(a) * r, Math.sin(a) * r) : g.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
      g.closePath(); g.fill();
      g.strokeStyle = 'rgba(176,110,10,0.7)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(-ch.r * 0.6, -ch.r * 0.5); g.lineTo(ch.r * 0.5, ch.r * 0.6); g.moveTo(ch.r * 0.5, -ch.r * 0.5); g.lineTo(-ch.r * 0.6, ch.r * 0.6); g.stroke();
      g.fillStyle = '#fff2b0'; g.beginPath(); g.ellipse(ch.r * 0.25, -ch.r * 0.1, ch.r * 0.35, ch.r * 0.25, 0.4, 0, Math.PI * 2); g.fill(); // juicy flesh
      g.fillStyle = c.main; g.beginPath(); g.ellipse(-ch.r * 0.2, ch.r * 0.45, ch.r * 0.55, ch.r * 0.25, 0.2, 0, Math.PI * 2); g.fill();
    } else if (ch.kind === 'crown') {
      g.fillStyle = '#2fae4a';
      for (let i = -2; i <= 2; i++) { g.save(); g.rotate(i * 0.38); g.beginPath(); g.moveTo(-6, 6); g.quadraticCurveTo(-3, -20, 0, -28); g.quadraticCurveTo(3, -20, 6, 6); g.fill(); g.restore(); }
      g.fillStyle = c.main; g.beginPath(); g.ellipse(0, 7, 13, 5, 0, 0, Math.PI * 2); g.fill();
    } else if (ch.kind === 'leg') {
      g.strokeStyle = '#7a5a1a'; g.lineWidth = 6; g.lineCap = 'round'; g.beginPath(); g.moveTo(0, -12); g.lineTo(0, 10); g.stroke();
      g.fillStyle = '#e8543c'; g.beginPath(); g.ellipse(5, 12, 10, 6, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = c.main; blob(0, -13, 5);
    } else {
      g.fillStyle = '#fff'; blob(0, 0, 8); g.fillStyle = '#222'; blob(2, 0, 3.5);
    }
    g.restore();
  }
}
function drawScreenSplats() {
  const c = gore();
  for (const sp of S.splats) {
    g.globalAlpha = sp.a;
    g.fillStyle = c.main;
    for (const d of sp.drips) {
      g.fillRect(sp.x + d.dx - d.w / 2, sp.y, d.w, d.len);
      blob(sp.x + d.dx, sp.y + d.len, d.w * 0.75);
    }
    blob(sp.x, sp.y, sp.r * 0.6);
    for (const [a, dist, r] of sp.lobes) blob(sp.x + Math.cos(a) * dist, sp.y + Math.sin(a) * dist, r);
    g.fillStyle = c.dark; g.globalAlpha = sp.a * 0.5; blob(sp.x + sp.r * 0.1, sp.y + sp.r * 0.12, sp.r * 0.35);
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.globalAlpha = sp.a; g.beginPath(); g.ellipse(sp.x - sp.r * 0.25, sp.y - sp.r * 0.25, sp.r * 0.15, sp.r * 0.08, -0.6, 0, Math.PI * 2); g.fill();
  }
  g.globalAlpha = 1;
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
  else if (S && (mode === 'over')) { S.t += dt; for (const p of S.particles) { p.vy += 900 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; if (p.y > GROUND + 8) p.life = 0; } S.particles = S.particles.filter((p) => p.life > 0); }
  if (mode !== 'title') updateGore(dt);
  draw();
  requestAnimationFrame(frame);
}
resize();
requestAnimationFrame(frame);
document.addEventListener('visibilitychange', () => { if (!document.hidden) last = performance.now(); });
window.__pm = { store, pickLevelNumbers, CONFIG, voice, statsHTML, recordAttempt, get state() { return S; }, get mode() { return mode; }, get monsterOn() { return monsterOn; }, setMonsterOn, startPlay, tryAnswer: (t) => S && S.phase === 'stuck' && tryAnswer(t) };
