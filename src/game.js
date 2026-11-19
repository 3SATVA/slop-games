import { allItems, itemById, checkAnswer, NOTES, unitInfo, tierName, MAX_TIER } from './lang.js';
import { pickLevelItems, applyAttempt, isMastered, isLearned, status, ewmaRatio, tierStats, unlockedTier, LEARN } from './learn.js';
import { UNITS, TIERS } from './curriculum.js';
import { initAudio, sfx } from './audio.js';
import { Voice } from './speech.js';
import { initCloud, cloudRecord, cloudSync } from './cloud.js';

// ---------- Tunables ----------
export const CONFIG = {
  STUCK_SECONDS: 12,          // time allowed while stuck in goo (base)
  EXTRA_SECONDS_PER_WORD: 1,  // extra time per answer word beyond two (sentences take longer to say)
  BALLS_PER_LEVEL: 10,
  BASE_SPEED: 170,            // px/s flying speed
  MAX_STRETCH: 230,           // px of goo stretch at which the jet stops
  BALL_SPACING: [600, 820],
  MONSTER_CLOSE_RATE: 0.12,   // fraction of the gap closed per second when slower than benchmark
  MONSTER_OPEN_RATE: 0.22,
  STUCK_RAMP_PER_LEVEL: 0.25, // light difficulty ramp: a little less time per level…
  STUCK_MIN_SECONDS: 9,       // …but never below this
  GRACE_SECONDS: 1.5,         // after time-out / octopus catch, keep listening this long for an answer already being spoken
  SPEECH_LATENCY: 0.7,        // seconds between starting to speak and the first recognised words
  LEARN,                      // adaptive selection tunables
};
const H = 540;
let W = 960;
const GROUND = H - 34;
const JET_Y = 372;

// ---------- DOM ----------
const $ = (id) => document.getElementById(id);
const canvas = $('game'), g = canvas.getContext('2d');
const ui = {
  level: $('hLevel'), balls: $('hBalls'), score: $('hScore'), avg: $('hAvg'), best: $('hBest'), tier: $('hTier'),
  mic: $('mic'), transcript: $('transcript'), stuck: $('stuckPanel'), stuckNum: $('stuckNum'), note: $('stuckNote'),
  ansCard: $('answerCard'), ansBody: $('answerBody'), ansBar: $('answerBar'), ansBtn: $('gotIt'),
  slots: $('slots'), timer: $('timerFill'), overlay: $('overlay'), ovTitle: $('ovTitle'), ovBody: $('ovBody'),
  ovBtn: $('ovBtn'), monsterBtn: $('monsterBtn'), keypad: $('keypad'), typed: $('typed'), kbToggle: $('kbToggle'), legend: $('legend'),
  progress: $('progressLine'),
};

// ---------- Persistence ----------
const store = {
  get(k, d) { try { const v = localStorage.getItem('sj_' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('sj_' + k, JSON.stringify(v)); } catch {} },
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
  b.setAttribute('aria-label', monsterOn ? 'Flying octopus on' : 'Flying octopus off');
  b.textContent = monsterOn ? '🐙 Octopus ON' : '🐙 Octopus OFF';
  const hint = $('monsterHint');
  if (hint) hint.textContent = monsterOn ? '… and the flying octopus comes for you' : '';
}
function setMonsterOn(on) {
  monsterOn = !!on;
  store.set('monster', monsterOn);
  syncMonsterBtn();
}
syncMonsterBtn();
ui.monsterBtn.addEventListener('click', (e) => { e.stopPropagation(); setMonsterOn(!monsterOn); });

// ---------- Per-item stats (all attempts ever) ----------
function recordAttempt(id, secs, solved) {
  const st = store.get('stats', {});
  const round = store.get('rounds', 0), ts = Date.now();
  st[id] = applyAttempt(st[id], secs, solved ? 1 : 0, round, ts);
  store.set('stats', st);
  if (!solved) retryNext = id; // missed: gets a retry slot in the second half of the next try
  cloudRecord(id, secs, solved, round, ts);
}
const escH = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ratioColor = (r) => { const t = Math.max(0, Math.min(1, (r - 1) / 2.5)); return `hsl(${Math.round(120 * (1 - t))}, 78%, ${48 + 6 * Math.sin(t * Math.PI)}%)`; };
function tileHTML(it, e, hl = false) {
  const h = hl ? ' hl' : '';
  const label = `<b>${escH(it.display)}</b><span class="en">${escH(it.en)}</span>`;
  if (!e || !e.count) return `<div class="tile none${h}">${label}<small>not tried yet</small></div>`;
  const a = e.sum / e.count; const st = status(e, it);
  const tries = `${e.count} ${e.count === 1 ? 'try' : 'tries'}`;
  if (st === 'never') return `<div class="tile never${h}" title="${tries}, never right yet">${label}<small>✗ ${a.toFixed(1)}s · ${tries}</small></div>`;
  const mk = st === 'mastered' ? '<em class="mst" title="mastered: right twice in a row, both fast">✓</em>' : st === 'learned' ? '<em class="mst lrn" title="learned: right twice in a row">✓</em>' : '';
  return `<div class="tile${h}" style="background:${ratioColor(ewmaRatio(e, it))}" title="${tries}, ${e.fails || 0} stuck">${mk}${label}<small>${a.toFixed(1)}s · ${tries}</small></div>`;
}
function practiceHTML(st) {
  const seen = allItems().filter((it) => st[it.id] && st[it.id].count && !isLearned(st[it.id]));
  const rank = (it) => (status(st[it.id], it) === 'never' ? 100 : 0) + ewmaRatio(st[it.id], it);
  const worst = seen.sort((a, b) => rank(b) - rank(a)).slice(0, 6);
  if (!worst.length) return '<div class="practice">Play a level to see what to practise!</div>';
  return `<div class="practice"><b>Practice these:</b> ${worst.map((it) => `<span>${escH(it.en)} → <b>${escH(it.display)}</b> <i>(${(st[it.id].sum / st[it.id].count).toFixed(1)}s)</i></span>`).join('')}</div>`;
}
const LEGEND = `<div class="statlegend"><span class="sw" style="background:hsl(120,78%,48%)"></span>fast <span class="sw" style="background:hsl(60,78%,54%)"></span> <span class="sw" style="background:hsl(0,78%,48%)"></span>slow <span class="sw" style="background:#bbb"></span>not tried yet <span class="sw" style="background:#111"></span>never right yet <b class="mstl">✓</b> mastered (right twice, fast) <b class="mstl lrn">✓</b> learned (right twice)</div>`;
function unitBar(items, st) {
  const n = items.length; const c = { mastered: 0, learned: 0, once: 0, missed: 0, never: 0, new: 0 };
  for (const it of items) c[status(st[it.id], it)]++;
  const seg = (k, col) => (c[k] ? `<i style="width:${(100 * c[k]) / n}%;background:${col}"></i>` : '');
  return { c, html: `<span class="bar">${seg('mastered', '#1fae4b')}${seg('learned', '#8fdc6a')}${seg('once', '#ffd34d')}${seg('missed', '#ff8a3d')}${seg('never', '#111')}</span>` };
}
/** Stats: this level's tiles (if given), practice list, then tier/unit progress with every item (units expand on tap). */
export function statsHTML(levelIds = null, compact = false) {
  const st = store.get('stats', {});
  const items = allItems();
  const top = unlockedTier(st, store.get('tier', 1));
  const all = unitBar(items, st);
  let html = `<div class="sumrow"><span><b>${all.c.mastered + all.c.learned}</b> of ${items.length} learned</span><span>✓ ${all.c.mastered} mastered</span><span>${all.c.once + all.c.missed} practising</span><span>${all.c.never} never right</span><span>Tier ${top} of ${MAX_TIER} unlocked</span></div>`;
  if (levelIds) html += `<div class="statsgrid">${levelIds.map((id) => tileHTML(itemById(id), st[id], true)).join('')}</div>`;
  html += LEGEND + practiceHTML(st);
  html += '<h2>Progress by tier</h2><div class="tiers">';
  for (const T of TIERS) {
    const units = UNITS.filter((u) => u[1] === T.tier);
    const tItems = items.filter((it) => it.tier === T.tier);
    const tb = unitBar(tItems, st);
    const locked = T.tier > top;
    html += `<div class="tierrow${locked ? ' locked' : ''}"><div class="tierhead">${locked ? '🔒' : '🔓'} <b>Tier ${T.tier}</b> ${escH(T.name)} ${tb.html}<small>${tb.c.mastered + tb.c.learned}/${tItems.length}</small></div>`;
    if (!compact) for (const u of units) {
      const uItems = tItems.filter((it) => it.unit === u[0]);
      const ub = unitBar(uItems, st);
      html += `<details class="unit" data-unit="${u[0]}"><summary>${escH(u[3])} ${ub.html}<small>${ub.c.mastered + ub.c.learned}/${uItems.length}</small></summary><div class="statsgrid"></div></details>`;
    }
    html += '</div>';
  }
  return html + '</div>';
}
document.addEventListener('toggle', (e) => { // fill a unit's tiles only when it's opened
  const d = e.target; if (!d || d.tagName !== 'DETAILS' || !d.open || d.dataset.filled) return;
  const st = store.get('stats', {});
  d.querySelector('.statsgrid').innerHTML = allItems().filter((it) => it.unit === d.dataset.unit).map((it) => tileHTML(it, st[it.id])).join('');
  d.dataset.filled = '1';
}, true);

// ---------- State ----------
let S = null;
let mode = 'title'; // title | play | over
let level = store.get('level', 1);
let totalScore = 0;
let retryNext = null;
const voice = new Voice(onHeard, onMicStatus);

// goo colours by answer type
export const GOO = {
  word: { key: 'word', label: 'word', fill: '#3fa9ff', dark: '#1769c2' },
  phrase: { key: 'phrase', label: 'phrase', fill: '#5fdc5a', dark: '#2a9a2c' },
  sentence: { key: 'sentence', label: 'sentence', fill: '#ff9a2e', dark: '#d0600a' },
  past: { key: 'past', label: 'past tense', fill: '#b25cff', dark: '#6f22c4' },
};
const BALL_FONT = 17, BALL_LINE = 20, BALL_MAXW = 190;
function wrapText(text, maxW) {
  g.save(); g.font = `bold ${BALL_FONT}px "Baloo 2", system-ui, sans-serif`;
  const words = text.split(/\s+/); const lines = []; let cur = '';
  for (const w of words) { const t = cur ? cur + ' ' + w : w; if (g.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
  if (cur) lines.push(cur);
  const width = Math.max(...lines.map((l) => g.measureText(l).width)); g.restore();
  return { lines, width };
}
function newLevel() {
  const round = store.get('rounds', 0) + 1; store.set('rounds', round);
  const pick = pickLevelItems({ stats: store.get('stats', {}), round, count: CONFIG.BALLS_PER_LEVEL, retry: retryNext, tier: store.get('tier', 1) });
  store.set('tier', Math.max(pick.tier, store.get('tier', 1)));
  retryNext = null;
  let x = 760;
  const balls = pick.ids.map((id) => {
    const it = itemById(id);
    const { lines, width } = wrapText(it.en, BALL_MAXW);
    const rx = Math.max(46, width / 2 + 22), ry = Math.max(40, (lines.length * BALL_LINE) / 2 + 20);
    const b = { id, it, lines, rx, ry, tier: GOO[it.goo], x: x + rx, done: false, wob: Math.random() * 10 };
    x += rx * 2 + CONFIG.BALL_SPACING[0] + Math.random() * (CONFIG.BALL_SPACING[1] - CONFIG.BALL_SPACING[0]);
    return b;
  });
  S = {
    px: 0, v: CONFIG.BASE_SPEED, t: 0, walk: 0, phase: 'walk', balls, cur: null,
    slotState: [], stuckT: 0, limit: 0, anchor: 0, solvedTimes: [], score: 0,
    bench: benchmarkFor(level), gap: 1, monsterOn, monsterSeen: false, growlCd: 0, particles: [], floaters: [], chunks: [], decals: [], splats: [], pool: 0, eatX: 0, torn: false,
    endX: x + 250, phaseT: 0, shake: 0, lastTick: 0, placement: pick.placement,
  };
  ui.stuck.hidden = true;
  updateHud();
}

// ---------- Input: voice + typing ----------
const ERR_TEXT = {
  'network': 'speech service unreachable', 'audio-capture': 'no microphone found',
  'not-allowed': 'permission needed', 'service-not-allowed': 'speech service not allowed',
  'language-not-supported': 'Spanish not supported here',
};
function onMicStatus(st, err) {
  const m = ui.mic; const why = err ? (ERR_TEXT[err] || err) : '';
  m.title = err ? 'Speech error: ' + err : '';
  if (st === 'listening') { m.textContent = '🎤 Escuchando'; m.className = 'mic on'; }
  else if (st === 'blocked') { m.textContent = '🎤 Mic blocked – allow it in the address bar, then tap here'; m.className = 'mic off'; showKeypad(true); }
  else if (st === 'needs-tap') { m.textContent = `🎤 Not listening (${why}) – tap to turn on`; m.className = 'mic off'; }
  else if (st === 'unsupported') { m.textContent = '🎤 No speech support in this browser – use Chrome or Safari, or type'; m.className = 'mic off'; showKeypad(true); }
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
const RANK = { miss: 0, close: 1, got: 2 };
function tryAnswer(text) {
  const b = S.cur; if (!b) return;
  const r = checkAnswer(b.it, text);
  const before = S.slotState.filter((s) => s.state === 'got').length;
  r.slots.forEach((s, i) => { if (!S.slotState[i] || RANK[s.state] > RANK[S.slotState[i].state]) S.slotState[i] = s; });
  const after = S.slotState.filter((s) => s.state === 'got').length;
  if (!r.ok && after > before) sfx.ding(Math.min(5, after - 1));
  ui.note.textContent = r.ok ? '' : NOTES[r.note] || '';
  renderSlots();
  if (r.ok) { S.slotState = r.slots; renderSlots(); sfx.ding(3); release(); }
}
function submitTyped() {
  const v = ui.typed.value.trim();
  if (!v) return;
  ui.transcript.textContent = `⌨️ ${v}`;
  if (S && S.phase === 'stuck' && !S.grace) tryAnswer(v);
  ui.typed.value = '';
}
function showKeypad(on, focus = false) {
  ui.keypad.hidden = !on; ui.kbToggle.classList.toggle('active', on); requestAnimationFrame(resize);
  if (on && focus) ui.typed.focus();
}
ui.kbToggle.addEventListener('click', (e) => { e.stopPropagation(); showKeypad(ui.keypad.hidden, true); });
ui.keypad.addEventListener('click', (e) => {
  const k = e.target.closest('button')?.dataset.k; if (!k) return;
  e.preventDefault();
  if (k === 'go') submitTyped();
  else { ui.typed.value += k; ui.typed.focus(); }
});
ui.keypad.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) e.preventDefault(); }); // keep the phone keyboard open
ui.typed.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submitTyped(); } });
window.addEventListener('keydown', (e) => {
  if (document.activeElement === ui.typed) return;
  if (mode === 'play' && /^[a-zA-ZñÑáéíóúü¿¡]$/.test(e.key)) { showKeypad(true); ui.typed.focus(); }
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
  S.phase = 'stuck'; S.cur = b; S.slotState = b.it.slots.map(() => ({ state: 'miss', text: '' })); S.stuckT = 0; S.anchor = b.x; S.lastTick = 0;
  const base = Math.max(Math.min(CONFIG.STUCK_MIN_SECONDS, CONFIG.STUCK_SECONDS), CONFIG.STUCK_SECONDS - CONFIG.STUCK_RAMP_PER_LEVEL * (level - 1));
  S.limit = base + CONFIG.EXTRA_SECONDS_PER_WORD * Math.max(0, b.it.nWords - 2);
  S.grace = null;
  voice.mark();
  voice.ensure();
  ui.transcript.textContent = ''; ui.note.textContent = '';
  sfx.squish();
  ui.stuckNum.textContent = b.it.en;
  ui.stuckNum.style.color = b.tier.fill;
  ui.stuck.hidden = false;
  renderSlots();
}
function renderSlots() {
  const b = S.cur; if (!b) return;
  ui.slots.innerHTML = '';
  // one box per word/part of the answer; filled as you say them (empty boxes don't reveal the answer)
  S.slotState.forEach((s) => {
    const d = document.createElement('div');
    d.className = 'slot' + (s.state === 'got' ? ' got' : s.state === 'close' ? ' close' : '');
    d.textContent = s.state === 'got' ? s.text : s.state === 'close' ? s.text : '＿＿';
    if (s.state === 'got') d.style.background = b.tier.fill;
    ui.slots.appendChild(d);
  });
}
function release() {
  const b = S.cur;
  S.solvedTimes.push(S.stuckT);
  recordAttempt(b.id, S.stuckT, true);
  const bonus = Math.max(0, Math.round((S.limit - S.stuckT) * 10));
  const pts = 100 + 50 * (b.it.nWords - 1) + bonus;
  S.score += pts;
  b.done = true; b.popX = S.anchor;
  if (S.grace) {
    floater(S.grace.kind === 'monster' ? '¡Justo a tiempo! 😅' : '¡Uf! Just in time!', '#fff', -55);
    if (S.grace.kind === 'monster') { S.gap = 0.45; S.monsterSeen = false; S.shake = 0.25; sfx.growl(); } // octopus recoils
    S.grace = null;
  }
  S.phase = 'walk'; S.cur = null;
  ui.stuck.hidden = true;
  sfx.snap();
  burst(screenX(S.anchor), JET_Y, b.tier.fill, 26);
  burst(PX(), JET_Y, b.tier.fill, 14);
  floater(`✓ ${b.it.display}`, '#fff', -28);
  floater(`+${pts}`, '#ffe14d');
  updateHud();
}
// ---------- Show the real answer when stuck ----------
function answerHTML(b, slotState, cls = '') {
  const it = b.it;
  const words = it.display.split(' ');
  const heard = new Set((slotState || []).filter((s) => s.state === 'got').flatMap((s) => s.text.split(' ').map((w) => w.toLowerCase())));
  const clean = (w) => w.toLowerCase().replace(/[¿?¡!.,]/g, '');
  const chips = words.map((w) => `<span class="pair ${heard.has(clean(w)) ? 'got' : 'miss'}">${escH(w)}</span>`).join(' ');
  const also = it.also.length ? `<div class="also">also OK: ${it.also.map(escH).join(' · ')}</div>` : '';
  return `<div class="answer ${cls}"><div class="ansen">${escH(it.en)}</div><div class="anses">${chips}</div>${also}</div>`;
}
let speakSafety = null;
let esVoice = null;
function pickVoice() {
  try {
    const vs = window.speechSynthesis.getVoices() || [];
    esVoice = ['es-MX', 'es-US', 'es-419', 'es-ES'].map((l) => vs.find((v) => v.lang && v.lang.replace('_', '-').toLowerCase() === l.toLowerCase())).find(Boolean)
      || vs.find((v) => /^es/i.test(v.lang)) || null;
  } catch (_) {}
}
try { pickVoice(); window.speechSynthesis && window.speechSynthesis.addEventListener('voiceschanged', pickVoice); } catch (_) {}
function speakAnswer(b) {
  const ss = window.speechSynthesis; if (!ss || !window.SpeechSynthesisUtterance) return;
  try {
    ss.cancel();
    const u = new SpeechSynthesisUtterance(b.it.display.replace(/[()]/g, ''));
    u.rate = 0.85; u.lang = esVoice ? esVoice.lang : 'es-MX'; if (esVoice) u.voice = esVoice;
    const done = () => { clearTimeout(speakSafety); setTimeout(() => voice.resume(), 350); }; // small gap: avoid hearing the tail
    u.onend = done; u.onerror = done;
    voice.pause();
    clearTimeout(speakSafety); speakSafety = setTimeout(done, 9000); // some browsers never fire onend
    ss.speak(u);
  } catch (_) { voice.resume(); }
}
function showAnswerCard(b, slotState) {
  ui.ansBody.innerHTML = answerHTML(b, slotState);
  ui.ansCard.hidden = false;
  S.answerUp = true; S.answerT = 0;
  ui.ansBar.style.width = '100%';
  speakAnswer(b);
}
function answerDone() {
  if (!S || !S.answerUp || S.answerT < 1.2) return; // avoid instant accidental skip
  S.answerUp = false; ui.ansCard.hidden = true;
  fail('Stuck in the goo! 🫠', `Time ran out on <b>${escH(S.cur.it.en)}</b>. Here's the answer to learn:` + answerHTML(S.cur, S.slotState, 'small'));
}
const ANSWER_SECONDS = 6;

function startGrace(kind) {
  if (kind === 'monster' && !monsterOn) return;
  S.grace = { kind, t: 0, deadline: performance.now() };
  ui.timer.style.width = '0%';
}
function trapped() {
  S.phase = 'trapped'; S.phaseT = 0; S.trapFrom = S.px;
  recordAttempt(S.cur.id, S.limit, false);
  sfx.stuck(); S.shake = 0.4;
  ui.stuck.hidden = true;
}
const INK = { main: '#3b1f5c', bright: '#7a4fb0', dark: '#160a26', pool: '#2a1544' }; // octopus ink (no blood)
const gore = () => INK;
const BITES = [0.42, 0.85, 1.25, 1.65];
const statsOv = $('statsOverlay');
// ---------- Cloud sync indicator ----------
const cloudEl = $('cloud');
function onCloud(st, err) {
  const t = { syncing: '☁️ syncing…', synced: '☁️ synced', offline: '☁️ offline – saved here' }[st] || st;
  cloudEl.textContent = t; cloudEl.className = 'cloud ' + st;
  cloudEl.title = st === 'offline' ? 'Will retry automatically. ' + (err || '') : 'Stats are saved online';
  if (st === 'synced' && !statsOv.hidden) $('statsBody').innerHTML = statsHTML();
  if (st === 'synced' && mode === 'title') updateProgressLine();
}
cloudEl.addEventListener('click', (e) => { e.stopPropagation(); cloudSync(); });
initCloud(onCloud);
$('statsBtn').addEventListener('click', (e) => { e.stopPropagation(); $('statsBody').innerHTML = statsHTML(); statsOv.hidden = false; });
$('statsClose').addEventListener('click', (e) => { e.stopPropagation(); statsOv.hidden = true; voice.ensure(); });
function updateProgressLine() {
  if (!ui.progress) return;
  const st = store.get('stats', {});
  const top = unlockedTier(st, store.get('tier', 1));
  const learned = allItems().filter((it) => isLearned(st[it.id])).length;
  ui.progress.innerHTML = learned || Object.keys(st).length
    ? `Tier ${top}: <b>${escH(tierName(top))}</b> · ${learned} of ${allItems().length} learned`
    : `${allItems().length} words &amp; sentences to master · the first levels check what you already know`;
}
updateProgressLine();
function eaten() {
  if (!monsterOn) return; // Octopus OFF: never eat / never record an eat-fail
  S.eatenOn = S.phase === 'stuck' && S.cur ? { b: S.cur, slots: S.slotState.slice() } : null;
  if (S.eatenOn) recordAttempt(S.cur.id, S.stuckT, false); // caught while stuck = failed try
  S.phase = 'eaten'; S.phaseT = 0; S.bitesDone = 0; S.torn = false; S.eatX = S.px;
  sfx.growl(); S.shake = 0.3; ui.stuck.hidden = true;
}
function spray(x, y, n, power = 1) {
  const c = gore();
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * 3.4, sp = (200 + Math.random() * 600) * power;
    S.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: 2 + Math.random() * 6,
      color: Math.random() < 0.3 ? c.dark : Math.random() < 0.5 ? c.bright : c.main, life: 1.4 + Math.random(), juice: true });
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
function tearJet() {
  const x = PX(), y = JET_Y;
  const pieces = [['wing', -6, 10], ['wing', 4, -12], ['fin', -48, -22], ['canopy', 20, -14], ['nose', 58, 0], ['bolt', 0, 0], ['bolt', -20, 6], ['bolt', 30, 4], ['eye', 34, -12], ['eye', 46, -12], ['panel', -24, -2], ['panel', 10, 6]];
  for (const [kind, dx, dy] of pieces) {
    const a = Math.atan2(dy - 10, dx + (Math.random() - 0.5) * 20);
    const sp = 220 + Math.random() * 320;
    S.chunks.push({ kind, x: x + dx, y: y + dy, vx: Math.cos(a) * sp + 60, vy: Math.sin(a) * sp - 220, rot: 0, vr: (Math.random() - 0.5) * 12, r: 12, rest: false });
  }
}
function updateGore(dt) {
  if (!S) return;
  if (S.torn) S.pool = Math.min(1, S.pool + dt * 0.35);
  for (const c of S.chunks) {
    if (c.rest) continue;
    c.vy += 900 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.rot += c.vr * dt;
    if (c.x < 10 || c.x > W - 10) c.vx *= -0.6;
    if (c.y > GROUND - 6) { c.y = GROUND - 6; c.vy *= -0.3; c.vx *= 0.55; c.vr *= 0.5; if (Math.abs(c.vy) < 40) { c.rest = true; c.vy = 0; } addDecal(c.x, 8 + Math.random() * 10); }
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
  const st = store.get('stats', {});
  const prevTier = store.get('tier', 1), newTier = unlockedTier(st, prevTier);
  store.set('tier', newTier);
  cloudSync();
  ui.ovTitle.textContent = `¡Nivel ${doneLevel} completo! ✈️`;
  ui.ovBody.innerHTML = `Average: <b>${avg.toFixed(1)}s</b> per goo ball` +
    (isBest ? ' — <b>new best!</b>' : ` (best ${prevBest.toFixed(1)}s)`) +
    `<br>Score: <b>${S.score}</b> <small>— the octopus chases you if you're slower than your best.</small>` +
    (newTier > prevTier ? `<div class="unlock">🔓 Tier ${newTier} unlocked: <b>${escH(tierName(newTier))}</b>!</div>` : '') +
    `<h2>This level</h2>` + statsHTML(S.balls.map((b) => b.id), true);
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
const NOSE = 62; // jet nose distance from its centre
function update(dt) {
  S.t += dt;
  if (S.shake > 0) S.shake -= dt;
  const C = CONFIG;
  if (S.phase === 'walk') {
    S.v += (C.BASE_SPEED - S.v) * Math.min(1, dt * 5);
    S.px += S.v * dt;
    const next = S.balls.find((b) => !b.done);
    if (next && next.x - next.rx * 0.8 - S.px < NOSE) grab(next);
    if (!next && S.px > S.endX) levelComplete();
  } else if (S.phase === 'stuck' && S.grace) {
    // grace: everything frozen at the deadline while a last-second answer can still land
    S.grace.t += dt;
    if (S.grace.t >= CONFIG.GRACE_SECONDS) { const k = S.grace.kind; S.grace = null; k === 'monster' ? eaten() : trapped(); }
  } else if (S.phase === 'stuck') {
    S.stuckT += dt;
    const stretch = Math.max(0, S.px - S.anchor);
    const f = Math.max(0, 1 - stretch / C.MAX_STRETCH);
    S.v = C.BASE_SPEED * Math.max(f * f, S.px < S.anchor ? 0.6 : 0); // glide into the goo, then the rubber band holds you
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
    if (S.phaseT > 0.7 && !S.answerUp && !S.answerShown) { S.answerShown = true; showAnswerCard(S.cur, S.slotState); }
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
      const hx = PX() + 6, hy = JET_Y;
      if (i === 0) { tearJet(); S.torn = true; spray(hx, hy, 90, 1.1); screenSplat(4); sfx.squirt(); }
      else { spray(hx - 40, hy, 55, 0.9); screenSplat(2 + (i % 2)); if (i % 2) sfx.squirt(); }
    }
    if (S.torn && Math.random() < dt * 25) spray(PX() - 60, JET_Y + 30, 3, 0.45); // ink dripping from the tentacles
    if (S.phaseT > 3.1) {
      const eo = S.eatenOn;
      fail('The octopus got you! 🐙', `You were slower than your best average (${S.bench.toFixed(1)}s). Be quick and it stays away!` +
        (eo ? `<br>You were stuck on <b>${escH(eo.b.it.en)}</b>. Here's the answer to learn:` + answerHTML(eo.b, eo.slots, 'small') : ''));
      if (eo) speakAnswer(eo.b);
    }
  }

  // Monster pacing vs. benchmark (fully disabled when the octopus is OFF)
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
    if (Math.floor(ph / 3) !== Math.floor(S.walk / 3) && S.v > 40) sfx.step();
    if (Math.random() < dt * 30) exhaust(1);
  } else if (S.phase === 'stuck') { S.walk += (S.v / 60) * dt * 2.2 + dt * 3; if (Math.random() < dt * 60) exhaust(1.8); } // afterburner straining
  for (const p of S.particles) {
    if (p.smoke) { p.x += p.vx * dt; p.y += p.vy * dt; p.r += dt * 14; p.life -= dt; continue; }
    p.vy += 900 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
    if (p.y > GROUND + 8) { if (p.juice) { if (Math.random() < 0.35) addDecal(p.x, p.r * 1.6); p.life = 0; } else { p.y = GROUND + 8; p.vy *= -0.3; p.vx *= 0.7; } }
  }
  S.particles = S.particles.filter((p) => p.life > 0);
  for (const f of S.floaters) { f.y -= 50 * dt; f.life -= dt; }
  S.floaters = S.floaters.filter((f) => f.life > 0);
  if (Math.random() < dt * 4) updateHud();
}
function exhaust(power) {
  if (S.particles.length > 400) return;
  S.particles.push({ x: PX() - 66, y: JET_Y + 2 + (Math.random() - 0.5) * 6, vx: -120 - Math.random() * 80 * power, vy: (Math.random() - 0.5) * 20, r: 3 + Math.random() * 3, color: 'rgba(255,255,255,0.55)', life: 0.5 + Math.random() * 0.3, smoke: true });
}
function burst(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = 150 + Math.random() * 350;
    S.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 250, r: 4 + Math.random() * 8, color, life: 0.8 + Math.random() * 0.6 });
  }
}
function floater(text, color, dy = 0) { S.floaters.push({ text, color, x: PX(), y: JET_Y - 80 + dy, life: 1.4 }); }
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
  if (ui.tier) ui.tier.textContent = S.placement ? `${store.get('tier', 1)} · placement` : store.get('tier', 1);
}

// ---------- Drawing ----------
function draw() {
  g.save();
  if (S && S.shake > 0) g.translate((Math.random() - 0.5) * 14 * S.shake, (Math.random() - 0.5) * 10 * S.shake);
  const cam = S ? S.px : performance.now() / 1000 * 90;
  drawBackground(cam);
  if (S) {
    drawGroundGore();
    const curInside = S.cur && S.phase === 'stuck' && Math.abs(PX() - screenX(S.anchor)) < S.cur.rx + 40;
    for (const b of S.balls) if (!b.done && !(b === S.cur && curInside)) drawGooBall(b);
    for (const p of S.particles) if (p.smoke) { g.fillStyle = p.color; g.globalAlpha = Math.min(1, p.life * 1.6) * 0.8; blob(p.x, p.y, p.r); }
    g.globalAlpha = 1;
    drawJet();
    if (curInside) drawGooBall(S.cur); // the jet is still inside this goo: draw it see-through on top
    drawMonster();
    drawChunks();
    for (const p of S.particles) if (!p.smoke) { g.fillStyle = p.color; g.globalAlpha = Math.min(1, p.life * 2); blob(p.x, p.y, p.r); }
    g.globalAlpha = 1;
    for (const f of S.floaters) {
      g.globalAlpha = Math.min(1, f.life * 2); g.font = 'bold 28px "Baloo 2", system-ui, sans-serif'; g.textAlign = 'center';
      g.lineWidth = 6; g.strokeStyle = '#1a2a4a'; g.strokeText(f.text, f.x, f.y); g.fillStyle = f.color; g.fillText(f.text, f.x, f.y);
    }
    g.globalAlpha = 1;
  } else {
    drawJetAt(W * 0.5, JET_Y + Math.sin(performance.now() / 500) * 10, performance.now() / 300, 1.5, 'happy', Math.sin(performance.now() / 700) * 0.05);
  }
  g.restore();
  if (S) drawScreenSplats();
}
function blob(x, y, r) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }

function drawBackground(cam) {
  const sky = g.createLinearGradient(0, 0, 0, GROUND);
  sky.addColorStop(0, '#2f8fe0'); sky.addColorStop(0.6, '#7fd0ff'); sky.addColorStop(1, '#ffe2b0');
  g.fillStyle = sky; g.fillRect(-20, -20, W + 40, H + 40);
  // sun
  g.fillStyle = '#fff3a0'; blob(W - 110, 80, 48); g.fillStyle = '#ffe14d'; blob(W - 110, 80, 38);
  // far clouds
  g.fillStyle = 'rgba(255,255,255,0.7)';
  for (let i = 0; i < 6; i++) {
    const span = W + 300, x = ((i * 310 - cam * 0.15) % span + span) % span - 150, y = 50 + (i * 61) % 120;
    blob(x, y, 18); blob(x + 22, y - 8, 22); blob(x + 46, y, 17); g.fillRect(x, y, 46, 17);
  }
  // mesas & mountains
  mesas(cam * 0.12, '#c98b6b', 150, 0.0035);
  mesas(cam * 0.3, '#b06a4e', 95, 0.006);
  // desert ground with cacti
  g.fillStyle = '#e8b878'; g.fillRect(-20, GROUND - 6, W + 40, H - GROUND + 26);
  g.fillStyle = '#d49d5c';
  const o = cam % 90;
  for (let x = -o - 90; x < W + 90; x += 90) { g.fillRect(x, GROUND + 6, 40, 5); g.fillRect(x + 50, GROUND + 18, 28, 4); }
  for (let i = -1; i < W / 260 + 2; i++) {
    const x = i * 260 - (cam * 0.9) % 260 + 80;
    cactus(x, GROUND - 4, 0.8 + ((i + 100) % 3) * 0.15);
  }
  // near clouds rushing past (speed)
  g.fillStyle = 'rgba(255,255,255,0.9)';
  for (let i = 0; i < 4; i++) {
    const span = W + 500, x = ((i * 420 - cam * 1.4) % span + span) % span - 250, y = 120 + (i * 97) % 260;
    blob(x, y, 24); blob(x + 30, y - 12, 30); blob(x + 64, y, 22); g.fillRect(x, y, 64, 22);
  }
  // speed lines
  g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 2;
  for (let i = 0; i < 7; i++) {
    const span = W + 200, x = ((i * 233 - cam * 2.2) % span + span) % span - 100, y = 70 + (i * 71) % 330;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + 60 + (i % 3) * 30, y); g.stroke();
  }
}
function mesas(off, color, h, freq) {
  g.fillStyle = color; g.beginPath(); g.moveTo(-20, GROUND);
  for (let x = -20; x <= W + 20; x += 8) {
    const wx = x + off;
    const s = Math.sin(wx * freq) + 0.5 * Math.sin(wx * freq * 2.3 + 1);
    const flat = Math.max(-0.2, Math.min(0.8, s)); // flat-topped mesas
    g.lineTo(x, GROUND - h * (0.35 + 0.65 * (flat + 0.2)));
  }
  g.lineTo(W + 20, GROUND); g.fill();
}
function cactus(x, gy, s) {
  g.save(); g.translate(x, gy); g.scale(s, s);
  g.fillStyle = '#3f9a4a';
  g.beginPath(); g.roundRect ? g.roundRect(-7, -60, 14, 60, 7) : g.rect(-7, -60, 14, 60); g.fill();
  g.beginPath(); g.roundRect ? g.roundRect(-22, -40, 8, 24, 4) : g.rect(-22, -40, 8, 24); g.fill(); g.fillRect(-22, -22, 16, 7);
  g.beginPath(); g.roundRect ? g.roundRect(14, -50, 8, 26, 4) : g.rect(14, -50, 8, 26); g.fill(); g.fillRect(6, -30, 16, 7);
  g.restore();
}

function wobblyEllipse(x, y, rx, ry, t, k = 0.07) {
  g.beginPath();
  for (let i = 0; i <= 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    const m = 1 + Math.sin(a * 3 + t * 3) * k + Math.sin(a * 5 - t * 2) * k * 0.6;
    const px = x + Math.cos(a) * rx * m, py = y + Math.sin(a) * ry * m;
    i ? g.lineTo(px, py) : g.moveTo(px, py);
  }
  g.closePath();
}
function drawGooBall(b) {
  const t = S.t + b.wob;
  const stuck = S.cur === b;
  const x = screenX(stuck ? S.anchor : b.x), y = JET_Y + (stuck ? 0 : Math.sin(t * 1.5) * 6);
  if (x < -b.rx - 150 || x > W + b.rx + 150) return;
  if (stuck) drawStrands(b, x, y);
  const inside = stuck && Math.abs(PX() - x) < b.rx + 40; // jet still inside the goo: see-through
  g.globalAlpha = inside ? 0.72 : 1;
  const grad = g.createRadialGradient(x - b.rx * 0.35, y - b.ry * 0.4, 6, x, y, Math.max(b.rx, b.ry) * 1.1);
  grad.addColorStop(0, '#ffffff'); grad.addColorStop(0.25, b.tier.fill); grad.addColorStop(1, b.tier.dark);
  g.fillStyle = grad; wobblyEllipse(x, y, b.rx, b.ry, t); g.fill();
  g.lineWidth = 3; g.strokeStyle = b.tier.dark; g.stroke();
  // drips
  g.fillStyle = b.tier.fill;
  for (let i = 0; i < 3; i++) { const dx = (i - 1) * b.rx * 0.5; const dl = 6 + Math.sin(t * 2 + i) * 4; g.beginPath(); g.ellipse(x + dx, y + b.ry * 0.9 + dl / 2, 5, dl, 0, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = 'rgba(255,255,255,0.7)'; g.beginPath(); g.ellipse(x - b.rx * 0.45, y - b.ry * 0.5, b.rx * 0.14, b.ry * 0.1, -0.6, 0, Math.PI * 2); g.fill();
  // English prompt
  g.font = `bold ${BALL_FONT}px "Baloo 2", system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  const y0 = y - ((b.lines.length - 1) * BALL_LINE) / 2 + 1;
  b.lines.forEach((ln, i) => {
    g.lineWidth = 5; g.strokeStyle = 'rgba(0,0,0,0.55)'; g.strokeText(ln, x, y0 + i * BALL_LINE);
    g.fillStyle = '#fff'; g.fillText(ln, x, y0 + i * BALL_LINE);
  });
  g.globalAlpha = 1;
}
function drawStrands(b, bx, by) {
  const px = PX() - 50, py = JET_Y;
  if (px - bx < 10) return;
  const stretch = Math.max(1, px - bx);
  const thick = Math.max(3, 22 - stretch / 14);
  g.fillStyle = b.tier.fill; g.strokeStyle = b.tier.fill; g.globalAlpha = 0.85; g.lineCap = 'round';
  const ends = [[0, -16], [-10, 0], [0, 14]];
  ends.forEach(([ex, ey], i) => {
    const sag = 14 + Math.sin(S.t * 6 + i) * 6;
    g.lineWidth = thick * (i === 1 ? 1 : 0.7);
    g.beginPath(); g.moveTo(bx + b.rx * 0.6, by + ey * 0.8);
    g.quadraticCurveTo((bx + px) / 2, (by + py) / 2 + ey * 0.4 + sag, px + ex, py + ey);
    g.stroke();
  });
  // goo stuck on the jet's tail
  for (let i = 0; i < 5; i++) blob(px + 4 + Math.sin(i * 2.1) * 10, py + Math.cos(i * 1.7) * 14, 7 + (i % 2) * 4);
  g.globalAlpha = 1;
}
function drawJet() {
  const ph = S.phase;
  const mood = ph === 'stuck' ? 'strain' : ph === 'trapped' || ph === 'eaten' ? 'scared' : (monsterOn && S.gap < 0.6) ? 'scared' : 'happy';
  if (ph === 'eaten' && S.torn) return;
  const bob = ph === 'walk' ? Math.sin(S.t * 2.2) * 5 : ph === 'stuck' ? Math.sin(S.t * 30) * 1.5 : 0;
  drawJetAt(PX(), JET_Y + bob, S.walk, 1, mood, ph === 'stuck' ? 0.06 : Math.sin(S.t * 1.3) * 0.03, ph === 'stuck');
  if (ph === 'trapped') { // encased in goo
    const b = S.cur;
    g.globalAlpha = Math.min(0.85, S.phaseT * 3);
    g.fillStyle = b.tier.fill; wobblyEllipse(PX(), JET_Y, 95, 55, S.t, 0.05); g.fill();
    g.globalAlpha = 1;
  }
}
function drawJetAt(x, y, t, s, mood, tilt, burn = false) {
  g.save(); g.translate(x, y); g.scale(s, s); g.rotate(tilt);
  // afterburner flame
  const fl = 0.8 + Math.sin(t * 9) * 0.2 + (burn ? 0.6 : 0);
  const fg = g.createLinearGradient(-66 - 50 * fl, 0, -62, 0); fg.addColorStop(0, 'rgba(255,90,0,0)'); fg.addColorStop(0.5, '#ff8a00'); fg.addColorStop(1, '#fff3a0');
  g.fillStyle = fg; g.beginPath(); g.moveTo(-62, -7); g.quadraticCurveTo(-66 - 40 * fl, -3, -66 - 52 * fl, 0); g.quadraticCurveTo(-66 - 40 * fl, 3, -62, 7); g.fill();
  g.fillStyle = '#9fe8ff'; g.beginPath(); g.ellipse(-64, 0, 5 + 3 * fl, 4, 0, 0, Math.PI * 2); g.fill();
  // far wing + tail plane
  g.fillStyle = '#7d8fa3';
  g.beginPath(); g.moveTo(-6, -4); g.lineTo(-34, -30); g.lineTo(-22, -30); g.lineTo(18, -4); g.fill();
  g.beginPath(); g.moveTo(-48, -2); g.lineTo(-62, -14); g.lineTo(-54, -14); g.lineTo(-38, -2); g.fill();
  // fuselage
  const body = g.createLinearGradient(0, -16, 0, 16); body.addColorStop(0, '#d8e3ee'); body.addColorStop(0.55, '#9fb2c6'); body.addColorStop(1, '#6d8096');
  g.fillStyle = body; g.beginPath();
  g.moveTo(-62, -9); g.lineTo(30, -12); g.quadraticCurveTo(58, -10, 74, 0); g.quadraticCurveTo(58, 10, 30, 12); g.lineTo(-62, 9); g.closePath(); g.fill();
  g.strokeStyle = '#4b5c70'; g.lineWidth = 1.5; g.stroke();
  // nose cone
  g.fillStyle = '#5b6b7e'; g.beginPath(); g.moveTo(60, -6); g.quadraticCurveTo(72, -3, 76, 0); g.quadraticCurveTo(72, 3, 60, 6); g.closePath(); g.fill();
  // tail fin
  g.fillStyle = '#8ea1b6'; g.beginPath(); g.moveTo(-58, -8); g.lineTo(-66, -36); g.lineTo(-52, -36); g.lineTo(-34, -10); g.closePath(); g.fill(); g.stroke();
  g.fillStyle = '#e8543c'; g.beginPath(); g.moveTo(-62, -30); g.lineTo(-64, -36); g.lineTo(-54, -36); g.lineTo(-52, -30); g.closePath(); g.fill();
  // stripe + star
  g.fillStyle = '#2f6fd0'; g.fillRect(-40, -3, 52, 6);
  g.fillStyle = '#fff'; star(-14, 0, 5);
  // near wing
  g.fillStyle = '#a9bacb'; g.beginPath(); g.moveTo(-14, 4); g.lineTo(-40, 34); g.lineTo(-24, 34); g.lineTo(20, 6); g.closePath(); g.fill(); g.stroke();
  // canopy (eyes painted on the windshield)
  const cg = g.createLinearGradient(20, -22, 50, -6); cg.addColorStop(0, '#bdf3ff'); cg.addColorStop(1, '#3fa9d8');
  g.fillStyle = cg; g.beginPath(); g.moveTo(14, -11); g.quadraticCurveTo(26, -26, 44, -18); g.quadraticCurveTo(54, -13, 56, -9); g.closePath(); g.fill();
  g.strokeStyle = '#2b4a63'; g.stroke();
  const pupil = mood === 'scared' ? -2.5 : 1.5;
  g.fillStyle = '#fff'; blob(30, -15, 5.5); blob(42, -14, 5);
  g.fillStyle = '#1a1a2a'; blob(30 + pupil, -15, mood === 'scared' ? 2 : 3); blob(42 + pupil, -14, mood === 'scared' ? 2 : 2.8);
  g.strokeStyle = '#1a1a2a'; g.lineWidth = 2; g.beginPath();
  if (mood === 'strain') { g.moveTo(25, -23); g.lineTo(34, -20); g.moveTo(38, -21); g.lineTo(46, -22); }
  else if (mood === 'scared') { g.moveTo(25, -22); g.lineTo(33, -24); g.moveTo(39, -24); g.lineTo(46, -21); }
  g.stroke();
  // mouth on the nose
  g.strokeStyle = '#2b3442'; g.lineWidth = 2.2; g.beginPath();
  if (mood === 'happy') g.arc(58, 2, 7, 0.1 * Math.PI, 0.75 * Math.PI);
  else if (mood === 'strain') { g.moveTo(50, 5); g.lineTo(64, 5); }
  else g.ellipse(57, 5, 3.5, 4, 0, 0, Math.PI * 2);
  g.stroke();
  g.restore();
}
function star(x, y, r) {
  g.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r; i ? g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr) : g.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  g.closePath(); g.fill();
}
// ---------- Flying octopus (original design) ----------
const rand = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
function monsterX() {
  const px = PX();
  if (S.phase === 'eaten') {
    const from = px - 170, to = px - 110;
    const k = Math.min(1, S.phaseT / 0.3);
    return from + (to - from) * k;
  }
  return px - 170 - S.gap * (px + 220);
}
function drawMonster() {
  if (!monsterOn || S.bench == null) return;
  if (S.phase !== 'eaten' && S.gap >= 0.999) return;
  const eating = S.phase === 'eaten';
  const x = monsterX();
  const t = S.t;
  const y = JET_Y - 10 + (eating ? 0 : Math.sin(t * 1.8) * 14);
  let squeeze = 0;
  if (eating) for (const bt of BITES) { const u = (S.phaseT - (bt - 0.2)) / 0.4; if (u > 0 && u < 1) squeeze = Math.sin(u * Math.PI); }
  g.save(); g.translate(x, y);
  // tentacles: trailing behind while flying, wrapping the jet when it catches it
  for (let k = 0; k < 8; k++) {
    const far = k % 2 === 0;
    const base = [-10 + (k - 3.5) * 9, 34];
    g.strokeStyle = far ? '#7a1f4d' : '#a8306a'; g.lineCap = 'round';
    const pts = [];
    for (let i = 0; i <= 14; i++) {
      const u = i / 14;
      let px, py;
      if (eating) {
        // reach forward to the jet (at +110..+170) and curl around it
        const tx = 110 + (k - 3.5) * 14, ty = 10 + Math.sin(k * 1.7) * 18;
        const curl = u > 0.6 ? (u - 0.6) / 0.4 : 0;
        px = base[0] + (tx - base[0]) * Math.min(1, u * 1.4) + Math.cos(k + curl * 5) * curl * (26 - squeeze * 8);
        py = base[1] + (ty - base[1]) * Math.min(1, u * 1.4) + Math.sin(k + curl * 5) * curl * (22 - squeeze * 8) + Math.sin(u * 3 + t * 4 + k) * 6 * (1 - curl);
      } else {
        px = base[0] - u * (120 + (k % 3) * 18) ;
        py = base[1] + u * (10 + (k - 3.5) * 9) + Math.sin(u * 5 - t * 5 + k * 0.9) * 14 * u;
      }
      pts.push([px, py]);
    }
    for (let i = 1; i < pts.length; i++) {
      const u = i / pts.length;
      g.lineWidth = (far ? 11 : 13) * (1 - u * 0.8);
      g.beginPath(); g.moveTo(pts[i - 1][0], pts[i - 1][1]); g.lineTo(pts[i][0], pts[i][1]); g.stroke();
    }
    if (!far) { g.fillStyle = '#ffc2d8'; for (let i = 2; i < pts.length - 2; i += 2) blob(pts[i][0], pts[i][1] + 4 * (1 - i / pts.length), 2.6 * (1 - i / pts.length) + 0.8); }
  }
  // mantle (head), pulsing
  const pulse = 1 + Math.sin(t * 4) * 0.04 + squeeze * 0.08;
  const mg = g.createRadialGradient(-12, -40, 8, 0, -20, 70); mg.addColorStop(0, '#e05a9a'); mg.addColorStop(1, '#7a1f4d');
  g.fillStyle = mg; g.beginPath(); g.ellipse(-8, -22, 52 * pulse, 58 / pulse, -0.35, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(255,190,220,0.35)'; for (let i = 0; i < 9; i++) blob(-30 + rand(i) * 50, -60 + rand(i + 7) * 60, 3 + rand(i + 3) * 5);
  // face
  g.fillStyle = '#b02f6f'; g.beginPath(); g.ellipse(14, 20, 40, 22, 0, 0, Math.PI * 2); g.fill();
  const glow = 0.75 + Math.sin(t * 9) * 0.15;
  for (const [ex, ey] of [[4, 8], [30, 10]]) {
    g.fillStyle = '#fff6c2'; g.beginPath(); g.ellipse(ex, ey, 10, 12, 0, 0, Math.PI * 2); g.fill();
    const gl = g.createRadialGradient(ex + 3, ey, 0, ex + 3, ey, 8); gl.addColorStop(0, `rgba(255,60,40,${glow})`); gl.addColorStop(1, 'rgba(120,0,0,0.9)');
    g.fillStyle = gl; g.beginPath(); g.ellipse(ex + 3, ey + 1, 3.2, 8, 0, 0, Math.PI * 2); g.fill();
  }
  g.strokeStyle = '#4a0a2a'; g.lineWidth = 4; g.beginPath(); g.moveTo(-8, -6); g.lineTo(14, 2); g.moveTo(42, -4); g.lineTo(22, 3); g.stroke(); // angry brows
  // beak / siphon
  g.fillStyle = '#3a1a10'; g.beginPath(); g.moveTo(16, 30); g.lineTo(28 + squeeze * 4, 34 + squeeze * 6); g.lineTo(16, 40); g.closePath(); g.fill();
  if (eating && S.torn) { g.fillStyle = INK.main; blob(26, 40, 7); g.fillRect(24, 40, 3, 10 + Math.sin(S.t * 3) * 3); }
  g.restore();
}
// ---------- Ink & debris rendering ----------
function drawGroundGore() {
  const c = gore();
  if (S.pool > 0) {
    const x = screenX(S.eatX);
    g.fillStyle = c.pool; g.globalAlpha = 0.85;
    g.beginPath(); g.ellipse(x + 10, GROUND + 4, 130 * S.pool, 12 * S.pool + 2, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = c.dark; g.beginPath(); g.ellipse(x + 4, GROUND + 5, 70 * S.pool, 6 * S.pool + 1, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.25)'; g.beginPath(); g.ellipse(x - 30 * S.pool, GROUND + 1, 20 * S.pool, 2.5 * S.pool, 0, 0, Math.PI * 2); g.fill();
    g.globalAlpha = 1;
  }
  for (const d of S.decals) {
    const x = screenX(d.wx); if (x < -50 || x > W + 50) continue;
    g.fillStyle = d.k < 0.5 ? c.main : c.dark; g.globalAlpha = 0.8;
    g.beginPath(); g.ellipse(x, GROUND + 2 + d.k * 8, d.r, d.r * 0.28, 0, 0, Math.PI * 2); g.fill();
  }
  g.globalAlpha = 1;
}
function drawChunks() {
  const c = gore();
  for (const ch of S.chunks) {
    g.save(); g.translate(ch.x, ch.y); g.rotate(ch.rot);
    g.strokeStyle = '#4b5c70'; g.lineWidth = 1.5;
    if (ch.kind === 'wing') { g.fillStyle = '#a9bacb'; g.beginPath(); g.moveTo(-14, -6); g.lineTo(14, -10); g.lineTo(6, 14); g.lineTo(-16, 10); g.closePath(); g.fill(); g.stroke(); g.fillStyle = c.main; blob(-6, 2, 5); }
    else if (ch.kind === 'fin') { g.fillStyle = '#8ea1b6'; g.beginPath(); g.moveTo(-10, 10); g.lineTo(-6, -16); g.lineTo(8, -16); g.lineTo(12, 10); g.closePath(); g.fill(); g.stroke(); g.fillStyle = '#e8543c'; g.fillRect(-6, -16, 14, 6); }
    else if (ch.kind === 'canopy') { g.fillStyle = '#7fd3f0'; g.beginPath(); g.ellipse(0, 0, 16, 9, 0, Math.PI, 0); g.fill(); g.stroke(); g.fillStyle = c.main; blob(4, -3, 4); }
    else if (ch.kind === 'nose') { g.fillStyle = '#5b6b7e'; g.beginPath(); g.moveTo(-8, -7); g.lineTo(12, 0); g.lineTo(-8, 7); g.closePath(); g.fill(); }
    else if (ch.kind === 'panel') { g.fillStyle = '#9fb2c6'; g.fillRect(-10, -6, 20, 12); g.strokeRect(-10, -6, 20, 12); g.fillStyle = c.main; blob(3, 2, 4); }
    else if (ch.kind === 'bolt') { g.fillStyle = '#c9d2dc'; g.fillRect(-2, -6, 4, 12); g.fillRect(-5, -7, 10, 3); }
    else { g.fillStyle = '#fff'; blob(0, 0, 6); g.fillStyle = '#222'; blob(1.5, 0, 2.5); }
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
ui.legend.innerHTML = Object.values(GOO).map((t) => `<span><i style="background:${t.fill};width:12px;height:12px"></i>${t.label}</span>`).join('');

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (mode === 'play' && S) update(dt);
  else if (S && (mode === 'over')) { S.t += dt; for (const p of S.particles) { if (p.smoke) { p.life -= dt; continue; } p.vy += 900 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; if (p.y > GROUND + 8) p.life = 0; } S.particles = S.particles.filter((p) => p.life > 0); }
  if (mode !== 'title') updateGore(dt);
  draw();
  requestAnimationFrame(frame);
}
resize();
requestAnimationFrame(frame);
document.addEventListener('visibilitychange', () => { if (!document.hidden) last = performance.now(); });
window.__sj = { store, pickLevelItems, CONFIG, voice, statsHTML, recordAttempt, itemById, get state() { return S; }, get mode() { return mode; }, get monsterOn() { return monsterOn; }, setMonsterOn, startPlay, tryAnswer: (t) => S && S.phase === 'stuck' && tryAnswer(t) };
