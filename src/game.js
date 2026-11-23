import { allItems, itemById, checkAnswer, NOTES, unitInfo, tierName, MAX_TIER } from './lang.js';
import { DIFFS, DEFAULT_DIFF, diffInfo, openStage, pickLevelItems, applyAttempt, isMastered, isLearned, status, ewmaRatio, tierStats, unlockedTier, LEARN } from './learn.js';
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
const FALL_OUT = H + 60; // all sky: anything falling below this is gone
const JET_Y = 352;

// ---------- DOM ----------
const $ = (id) => document.getElementById(id);
const canvas = $('game'), g = canvas.getContext('2d');
const ui = {
  level: $('hLevel'), balls: $('hBalls'), score: $('hScore'), avg: $('hAvg'), best: $('hBest'), tier: $('hTier'),
  mic: $('mic'), transcript: $('transcript'), heard: $('heard'), stuck: $('stuckPanel'), stuckNum: $('stuckNum'), note: $('stuckNote'),
  ansCard: $('answerCard'), ansBody: $('answerBody'), ansBar: $('answerBar'), ansBtn: $('gotIt'),
  slots: $('slots'), timer: $('timerFill'), overlay: $('overlay'), ovTitle: $('ovTitle'), ovBody: $('ovBody'),
  ovBtn: $('ovBtn'), monsterBtn: $('monsterBtn'), keypad: $('keypad'), typed: $('typed'), kbToggle: $('kbToggle'), legend: $('legend'),
  progress: $('progressLine'), ovKick: $('ovKick'),
};

// ---------- Persistence ----------
const store = {
  get(k, d) { try { const v = localStorage.getItem('sj_' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('sj_' + k, JSON.stringify(v)); } catch {} },
};
// ---------- Difficulty (start-screen selector; remembered) ----------
let diff = diffInfo(store.get('diff', DEFAULT_DIFF)).d;
/** Per-difficulty keys: MEDIUM keeps the original (cloud-synced) keys so existing progress is untouched. */
const dk = (k) => (diff === DEFAULT_DIFF ? k : k + '.d' + diff);
const tierKey = () => (diff === DEFAULT_DIFF ? 'tier' : 'stg.d' + diff); // new keys: old per-difficulty tiers used another scale
const getTier = () => store.get(tierKey(), 1); // 1-based stage of this difficulty (MEDIUM: the real tier number)
const bandTier = (st) => openStage(st, diff, getTier() - 1) + 1;
const stageLabel = (t) => (diff === DEFAULT_DIFF ? `TIER ${t}: <b>${escH(tierName(t))}</b>` : `${diffInfo(diff).name} STAGE <b>${t}/${diffInfo(diff).stages}</b>`);
const setTier = (t) => store.set(tierKey(), t);
function benchmarkFor(level) {
  const best = store.get(dk('bestAvg'), {});
  return best[level] ?? store.get(dk('lastAvg'), null);
}

// ---------- Monster preference (start-screen toggle; default ON) ----------
let monsterOn = store.get('monster', true) !== false; // only an explicit false turns it off
function syncMonsterBtn() {
  const b = ui.monsterBtn; if (!b) return;
  b.setAttribute('aria-checked', monsterOn ? 'true' : 'false');
  b.setAttribute('aria-label', monsterOn ? 'Kraken drone on' : 'Kraken drone off');
  b.innerHTML = `KRAKEN DRONE <b>${monsterOn ? 'ON' : 'OFF'}</b>`;
  const hint = $('monsterHint');
  if (hint) hint.textContent = monsterOn ? ' Fall behind your best response time and a kraken drone hunts you down.' : '';
}
function setMonsterOn(on) {
  monsterOn = !!on;
  store.set('monster', monsterOn);
  syncMonsterBtn();
}
syncMonsterBtn();
ui.monsterBtn.addEventListener('click', (e) => { e.stopPropagation(); setMonsterOn(!monsterOn); });

function syncDiff() {
  const box = $('diffSel'); if (!box) return;
  box.querySelectorAll('button').forEach((b) => { const on = +b.dataset.d === diff; b.classList.toggle('on', on); b.setAttribute('aria-checked', on ? 'true' : 'false'); });
  const d = diffInfo(diff); const bl = $('diffBlurb'); if (bl) bl.textContent = d.blurb;
}
function setDiff(d) {
  const nd = diffInfo(d).d; if (nd === diff) return;
  diff = nd; store.set('diff', diff); retryNext = null; syncDiff();
  try { updateProgressLine(); } catch (_) {}
}
{
  const box = $('diffSel');
  if (box) {
    box.innerHTML = DIFFS.map((d) => `<button type="button" role="radio" data-d="${d.d}" aria-label="${d.name}">${d.name.replace(' ', '<br>')}</button>`).join('');
    box.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; e.stopPropagation(); setDiff(+b.dataset.d); });
  }
  syncDiff();
}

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
  if (!worst.length) return '<div class="practice">Fly a mission to log priority targets.</div>';
  return `<div class="practice"><b>PRIORITY TARGETS:</b> ${worst.map((it) => `<span>${escH(it.en)} → <b>${escH(it.display)}</b> <i>(${(st[it.id].sum / st[it.id].count).toFixed(1)}s)</i></span>`).join('')}</div>`;
}
const LEGEND = `<div class="statlegend"><span class="sw" style="background:hsl(120,78%,48%)"></span>fast <span class="sw" style="background:hsl(60,78%,54%)"></span> <span class="sw" style="background:hsl(0,78%,48%)"></span>slow <span class="sw" style="background:#6b7480"></span>not tried yet <span class="sw" style="background:#111"></span>never right yet <b class="mstl">✓</b> mastered (right twice, fast) <b class="mstl lrn">✓</b> learned (right twice)</div>`;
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
  html += '<h2>Clearance progress</h2><div class="tiers">';
  for (const T of TIERS) {
    const units = UNITS.filter((u) => u[1] === T.tier);
    const tItems = items.filter((it) => it.tier === T.tier);
    const tb = unitBar(tItems, st);
    const locked = T.tier > top;
    html += `<div class="tierrow${locked ? ' locked' : ''}"><div class="tierhead"><em class="lk">${locked ? 'LOCKED' : 'OPEN'}</em> <b>TIER ${T.tier}</b> ${escH(T.name)} ${tb.html}<small>${tb.c.mastered + tb.c.learned}/${tItems.length}</small></div>`;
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
// ---------- ?debug=1: raw recogniser events and match decisions on screen ----------
const DEBUG = /[?&]debug=1\b/.test(location.search);
const dbgLines = [];
let dbgEl = null;
function dbg(line) {
  if (!DEBUG) return;
  if (!dbgEl) {
    dbgEl = document.createElement('pre'); dbgEl.id = 'dbg';
    dbgEl.style.cssText = 'position:fixed;left:6px;right:6px;bottom:6px;max-height:42vh;overflow:auto;margin:0;padding:8px;z-index:99;background:rgba(0,6,10,.86);color:#9fffd0;font:11px/1.35 ui-monospace,Menlo,monospace;white-space:pre-wrap;border:1px solid #1d6b55;border-radius:6px;pointer-events:none';
    document.body.appendChild(dbgEl);
  }
  const t = (performance.now() / 1000).toFixed(1);
  dbgLines.push(t + ' ' + line); while (dbgLines.length > 14) dbgLines.shift();
  const head = `lang=${voice.lang} running=${voice.running} paused=${voice.paused} needsTap=${voice.needsTap} err=${voice.lastError || '-'} ua=${/iPhone|iPad|iPod/.test(navigator.userAgent) ? 'iOS' : 'other'}`;
  dbgEl.textContent = head + '\n' + dbgLines.join('\n');
}
if (DEBUG) {
  voice.onDebug = (o) => {
    if (o.kind === 'result') dbg(`${o.paused ? '[paused] ' : ''}raw#${o.idx}: ${o.raw.join(' ¦ ')}\n   new(${o.out.fresh}): "${o.out.text}"`);
    else dbg(o.kind + (o.lang ? ' ' + o.lang : '') + (o.err ? ' ' + o.err : ''));
  };
  setTimeout(() => dbg('debug on — say something'), 0);
}

// goo colours by answer type
export const GOO = {
  word: { key: 'word', label: 'word', fill: '#38e1ff', dark: '#0b6f8a' },
  phrase: { key: 'phrase', label: 'phrase', fill: '#3dff9a', dark: '#0f7a46' },
  sentence: { key: 'sentence', label: 'sentence', fill: '#ffb627', dark: '#8a5a00' },
  past: { key: 'past', label: 'past tense', fill: '#c77dff', dark: '#5a2a8a' },
};
const BALL_FONT = 18, BALL_LINE = 19, BALL_MAXW = 190;
function wrapText(text, maxW) {
  g.save(); g.font = `700 ${BALL_FONT}px Rajdhani, "Arial Narrow", system-ui, sans-serif`;
  const words = text.split(/\s+/); const lines = []; let cur = '';
  for (const w of words) { const t = cur ? cur + ' ' + w : w; if (g.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
  if (cur) lines.push(cur);
  const width = Math.max(...lines.map((l) => g.measureText(l).width)); g.restore();
  return { lines, width };
}
function newLevel() {
  const round = store.get('rounds', 0) + 1; store.set('rounds', round);
  const pick = pickLevelItems({ stats: store.get('stats', {}), round, count: CONFIG.BALLS_PER_LEVEL, retry: retryNext, tier: getTier(), diff });
  setTier(Math.max(pick.tier, getTier()));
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
    bench: benchmarkFor(level), gap: 1, monsterOn, monsterSeen: false, growlCd: 0, particles: [], floaters: [], chunks: [], splats: [], pool: 0, eatX: 0, torn: false,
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
  ...(/iPhone|iPad|iPod/.test(navigator.userAgent) ? { 'service-not-allowed': 'turn on Siri & Dictation in Settings', 'not-allowed': 'allow mic + speech recognition for Safari' } : {}),
};
function onMicStatus(st, err) {
  const m = ui.mic; const why = err ? (ERR_TEXT[err] || err) : '';
  m.title = err ? 'Speech error: ' + err : '';
  if (st === 'listening') { m.textContent = 'COMMS LIVE · ESCUCHANDO'; m.className = 'mic on'; }
  else if (st === 'blocked') { m.textContent = 'MIC BLOCKED – allow it in the address bar, then tap here'; m.className = 'mic off'; showKeypad(true); }
  else if (st === 'needs-tap') { m.textContent = `COMMS OFFLINE (${why}) – tap to enable`; m.className = 'mic off'; }
  else if (st === 'unsupported') { m.textContent = 'NO SPEECH SUPPORT – use Chrome or Safari, or type'; m.className = 'mic off'; showKeypad(true); }
  else if (st === 'paused') { m.textContent = 'INTEL AUDIO PLAYING…'; m.className = 'mic warn'; }
  else if (st === 'error') { m.textContent = `COMMS ${why} – retrying… (tap)`; m.className = 'mic warn'; }
  else { m.textContent = 'COMMS OFFLINE – tap to enable'; m.className = 'mic off'; }
  try { dbg('status ' + st + (err ? ' ' + err : '')); micHint(); } catch (_) {} // may run inside the Voice constructor
}
/** While a target is locked and the mic is down, say so in the target panel (a tap anywhere re-arms it). */
function micHint() {
  if (!S || S.phase !== 'stuck' || !voice.supported) return;
  const down = voice.needsTap || voice.blocked || (!voice.running && !voice.starting && !voice.paused);
  if (down) ui.note.textContent = 'MIC OFF — TAP ANYWHERE TO RE-ARM, OR TYPE ⌨';
  else if (ui.note.textContent.startsWith('MIC OFF')) ui.note.textContent = '';
}
ui.mic.addEventListener('click', (e) => { e.stopPropagation(); initAudio(); voice.restart(); });
// any tap/click is a user gesture: use it to revive the recogniser if it's down (Safari needs gestures)
window.addEventListener('pointerdown', () => { if (voice.wanted && !voice.running && !voice.starting) { voice.needsTap ? voice.restart() : voice.ensure(); } }, true);
// big "HEARD › …" line in the target panel: shows what the phone heard, then fades (green = accepted, amber = not yet)
let heardTimer = null, missTimer = null;
function showHeard(text, cls = '') {
  if (!ui.heard) return;
  clearTimeout(missTimer);
  ui.heard.textContent = text || ''; ui.heard.className = 'on ' + cls;
  clearTimeout(heardTimer); heardTimer = setTimeout(() => { ui.heard.className = cls; }, 3500);
}
function onHeard(fullText, display, meta) {
  ui.transcript.textContent = display || '';
  if (S && S.phase === 'stuck') showHeard(display, '');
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
  const r = checkAnswer(b.it, text, S.got, diffInfo(diff).lenient); // words already got stay got: just say the missing ones
  S.got = r.got;
  dbg(`check "${b.it.display}" → ${r.ok ? 'ACCEPT' : 'no'}${r.note ? ' (' + r.note + ')' : ''} [${r.slots.map((x) => x.state[0]).join('')}]`);
  const before = S.slotState.filter((s) => s.state === 'got').length;
  r.slots.forEach((s, i) => { if (!S.slotState[i] || RANK[s.state] > RANK[S.slotState[i].state]) S.slotState[i] = s; });
  const after = S.slotState.filter((s) => s.state === 'got').length;
  if (!r.ok && after > before) sfx.ding(Math.min(5, after - 1));
  ui.note.textContent = r.ok ? '' : NOTES[r.note] || '';
  renderSlots();
  if (ui.heard && ui.heard.textContent) { clearTimeout(missTimer); if (r.ok) ui.heard.classList.add('ok'); else missTimer = setTimeout(() => ui.heard.classList.add('miss'), 1200); }
  if (r.ok) { S.slotState = r.slots; renderSlots(); sfx.ding(3); release(); }
}
function submitTyped() {
  const v = ui.typed.value.trim();
  if (!v) return;
  ui.transcript.textContent = v; showHeard(v);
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
  S.phase = 'stuck'; S.cur = b; S.got = new Set(); S.slotState = b.it.slots.map(() => ({ state: 'miss', text: '' })); S.stuckT = 0; S.anchor = b.x; S.lastTick = 0;
  const base = Math.max(Math.min(CONFIG.STUCK_MIN_SECONDS, CONFIG.STUCK_SECONDS), CONFIG.STUCK_SECONDS - CONFIG.STUCK_RAMP_PER_LEVEL * (level - 1));
  S.limit = base + CONFIG.EXTRA_SECONDS_PER_WORD * Math.max(0, b.it.nWords - 2);
  S.grace = null;
  voice.mark();
  voice.ensure();
  ui.transcript.textContent = ''; ui.note.textContent = ''; if (ui.heard) { ui.heard.textContent = ''; ui.heard.className = ''; }
  setTimeout(micHint, 1200);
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
    d.textContent = s.state === 'got' ? s.text : s.state === 'close' ? s.text : '· · ·';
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
    floater(S.grace.kind === 'monster' ? 'EVADED · ¡Justo a tiempo!' : 'LAST-SECOND BREAKOUT', '#ffb627', -60);
    if (S.grace.kind === 'monster') { S.gap = 0.45; S.monsterSeen = false; S.shake = 0.25; sfx.growl(); } // octopus recoils
    S.grace = null;
  }
  S.phase = 'walk'; S.cur = null;
  ui.stuck.hidden = true;
  sfx.snap();
  burst(screenX(S.anchor), JET_Y, b.tier.fill, 26);
  burst(PX(), JET_Y, b.tier.fill, 10);
  ring(screenX(S.anchor), JET_Y, b.tier.fill, b.rx * 0.6, b.rx * 2.2, 0.55, 8, b.ry / b.rx);
  floater(`CONFIRMED · ${b.it.display}`, b.tier.fill, -30);
  floater(`+${pts}`, '#ffb627', 0);
  updateHud();
}
// ---------- Show the real answer when stuck ----------
function answerHTML(b, slotState, cls = '') {
  const it = b.it;
  const words = it.display.split(' ');
  const heard = new Set((slotState || []).filter((s) => s.state === 'got').flatMap((s) => s.text.split(' ').map((w) => w.toLowerCase())));
  const clean = (w) => w.toLowerCase().replace(/[¿?¡!.,]/g, '');
  const chips = words.map((w) => `<span class="pair ${heard.has(clean(w)) ? 'got' : 'miss'}">${escH(w)}</span>`).join(' ');
  const also = it.also.length ? `<div class="also">ALSO ACCEPTED: ${it.also.map(escH).join(' · ')}</div>` : '';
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
  fail('CONTAINMENT LOCK — MISSION FAILED', `Time expired on target <b>${escH(S.cur.it.en)}</b>. Study the intel:` + answerHTML(S.cur, S.slotState, 'small'));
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
const INK = { main: '#2a1840', bright: '#5b3d8a', dark: '#0b0612', pool: '#1a0f2a' }; // octopus ink (no blood)
const gore = () => INK;
const BITES = [0.42, 0.85, 1.25, 1.65];
const statsOv = $('statsOverlay');
// ---------- Cloud sync indicator ----------
const cloudEl = $('cloud');
function onCloud(st, err) {
  const t = { syncing: 'DATALINK · SYNC…', synced: 'DATALINK ✓', offline: 'DATALINK OFFLINE · saved locally' }[st] || st;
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
  const top = bandTier(st);
  const learned = allItems().filter((it) => isLearned(st[it.id])).length;
  ui.progress.innerHTML = learned || Object.keys(st).length
    ? `${stageLabel(top)} · ${learned}/${allItems().length} TARGETS LEARNED`
    : `${allItems().length} TARGETS IN DATABASE · first missions calibrate to what you already know`;
}
updateProgressLine();
function eaten() {
  if (!monsterOn) return; // Octopus OFF: never eat / never record an eat-fail
  S.eatenOn = S.phase === 'stuck' && S.cur ? { b: S.cur, slots: S.slotState.slice() } : null;
  if (S.eatenOn) recordAttempt(S.cur.id, S.stuckT, false); // caught while stuck = failed try
  S.phase = 'eaten'; S.phaseT = 0; S.bitesDone = 0; S.torn = false; S.eatX = S.px;
  sfx.growl(); S.shake = 0.3; ui.stuck.hidden = true; S.empT = null;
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
    S.splats.push({ x, y, r, drips, lobes, a: 0.78 });
  }
}
function tearJet() {
  const x = PX(), y = JET_Y;
  const pieces = [['wing', -6, 10], ['wing', 4, -12], ['fin', -48, -22], ['fin', -40, -18], ['canopy', 40, -8], ['nose', 70, 0], ['bolt', 0, 0], ['bolt', -20, 6], ['bolt', 30, 4], ['panel', -24, -2], ['panel', 10, 6], ['panel', -60, 2], ['panel', 50, 3]];
  // EMP: shock rings, flash, sparks
  S.empT = 0;
  ring(x, y, '#9fe8ff', 20, 520, 0.9, 14, 0.7); ring(x, y, '#ffffff', 10, 260, 0.5, 6, 0.7);
  for (let i = 0; i < 46; i++) { const a = Math.random() * Math.PI * 2, sp = 250 + Math.random() * 600; S.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 120, r: 1.2 + Math.random() * 1.8, color: Math.random() < 0.5 ? '#ffd27a' : '#bdf3ff', life: 0.4 + Math.random() * 0.5, glow: true }); }
  const st = document.getElementById('stage'); st.classList.remove('emp'); void st.offsetWidth; st.classList.add('emp'); setTimeout(() => st.classList.remove('emp'), 1300);
  for (const [kind, dx, dy] of pieces) {
    const a = Math.atan2(dy - 10, dx + (Math.random() - 0.5) * 20);
    const sp = 220 + Math.random() * 320;
    S.chunks.push({ kind, x: x + dx, y: y + dy, vx: Math.cos(a) * sp + 60, vy: Math.sin(a) * sp - 220, rot: 0, vr: (Math.random() - 0.5) * 12, r: 12, rest: false });
  }
}
function updateGore(dt) {
  if (!S) return;
  if (S.torn) S.pool = Math.min(1, S.pool + dt * 0.35);
  if (S.empT != null) S.empT += dt;
  updateRings(dt);
  for (const c of S.chunks) {
    if (c.rest) continue;
    c.vy += 520 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.rot += c.vr * dt;
    c.vx *= 1 - dt * 0.4; // air drag: debris tumbles away through the sky
    if (c.y > FALL_OUT) c.rest = true;
  }
  S.chunks = S.chunks.filter((c) => !c.rest);
  for (const sp of S.splats) for (const d of sp.drips) if (d.len < d.max) d.len += d.speed * dt * (1 - d.len / (d.max * 1.15));
}
function fail(title, body) {
  mode = 'over';
  ui.overlay.querySelector('.card').classList.remove('wide');
  ui.ovTitle.textContent = title;
  ui.ovKick.textContent = 'MISSION ' + String(level).padStart(2, '0') + ' // FAILED';
  ui.ovBody.innerHTML = body;
  ui.ovBtn.textContent = 'RETRY MISSION ' + level + ' ▶';
  ui.overlay.hidden = false;
}
function levelComplete() {
  mode = 'over';
  sfx.levelUp();
  const avg = S.solvedTimes.reduce((a, b) => a + b, 0) / S.solvedTimes.length;
  const bestMap = store.get(dk('bestAvg'), {});
  const prevBest = bestMap[level];
  const isBest = prevBest == null || avg < prevBest;
  if (isBest) bestMap[level] = +avg.toFixed(2);
  S.bench = bestMap[level]; // HUD "Best" shows the (new) best for the level just finished
  updateHud();
  store.set(dk('bestAvg'), bestMap);
  store.set(dk('lastAvg'), +avg.toFixed(2)); store.set(dk('lastAvgT'), Date.now());
  totalScore += S.score;
  const doneLevel = level;
  level++;
  store.set('level', level);
  store.set('maxLevel', Math.max(level, store.get('maxLevel', 1)));
  const st = store.get('stats', {});
  const prevTier = getTier(), newTier = bandTier(st);
  setTier(newTier);
  cloudSync();
  ui.ovTitle.textContent = `MISSION ${doneLevel} COMPLETE`;
  ui.ovKick.textContent = `¡Nivel ${doneLevel} completo! // DEBRIEF`;
  ui.ovBody.innerHTML = `<div class="sumrow"><span>AVG RESPONSE <b>${avg.toFixed(1)}s</b>/target` +
    (isBest ? ' · <b class="ok">NEW BEST</b>' : ` (best ${prevBest.toFixed(1)}s)`) + `</span><span>SCORE <b>${S.score}</b></span></div>` +
    `<small class="dim">The kraken drone closes in when you're slower than your best.</small>` +
    (newTier > prevTier ? `<div class="unlock">CLEARANCE UPGRADED → ${stageLabel(newTier)}</div>` : '') +
    `<h2>Mission debrief</h2>` + statsHTML(S.balls.map((b) => b.id), true);
  ui.overlay.querySelector('.card').classList.add('wide');
  ui.ovBtn.textContent = `LAUNCH MISSION ${level} ▶`;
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
      fail('DOWNED BY KRAKEN DRONE', `Your response time fell behind your best average (${S.bench.toFixed(1)}s). Stay fast and it can't close in.` +
        (eo ? `<br>Locked on target <b>${escH(eo.b.it.en)}</b>. Study the intel:` + answerHTML(eo.b, eo.slots, 'small') : ''));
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
    if (p.y > FALL_OUT) p.life = 0;
  }
  S.particles = S.particles.filter((p) => p.life > 0);
  for (const f of S.floaters) { f.y -= 50 * dt; f.life -= dt; }
  S.floaters = S.floaters.filter((f) => f.life > 0);
  if (Math.random() < dt * 4) updateHud();
}
function exhaust(power) {
  if (S.particles.length > 400) return;
  S.particles.push({ x: PX() - 120, y: JET_Y + (Math.random() - 0.5) * 4, vx: -160 - Math.random() * 80 * power, vy: (Math.random() - 0.5) * 14, r: 2 + Math.random() * 3, color: 'rgba(225,232,245,0.22)', life: 0.45 + Math.random() * 0.3, smoke: true });
}
function burst(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = 150 + Math.random() * 350;
    S.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 200, r: 1.5 + Math.random() * 3.5, color, life: 0.6 + Math.random() * 0.5, glow: true });
  }
}
function floater(text, color, dy = 0, size = 20) { S.floaters.push({ text, color, x: PX(), y: JET_Y - 80 + dy, life: 1.4, size }); }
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
  if (ui.tier) ui.tier.textContent = (S.placement ? `${getTier()} · CAL` : getTier()) + ' · ' + diffInfo(diff).name;
}

// ---------- Drawing ----------
function draw() {
  g.save();
  if (S && S.shake > 0) g.translate((Math.random() - 0.5) * 14 * S.shake, (Math.random() - 0.5) * 10 * S.shake);
  const cam = S ? S.px : performance.now() / 1000 * 90;
  drawBackground(cam);
  if (S) {
    drawInkCloud();
    const curInside = S.cur && S.phase === 'stuck' && Math.abs(PX() - screenX(S.anchor)) < S.cur.rx + 40;
    for (const b of S.balls) if (!b.done && !(b === S.cur && curInside)) drawGooBall(b);
    for (const p of S.particles) if (p.smoke) { g.fillStyle = p.color; g.globalAlpha = Math.min(1, p.life * 1.6) * 0.8; blob(p.x, p.y, p.r); }
    g.globalAlpha = 1;
    drawJet();
    if (curInside) drawGooBall(S.cur); // the jet is still inside this field: draw it see-through on top
    drawMonster();
    drawChunks();
    for (const p of S.particles) if (!p.smoke) {
      g.globalCompositeOperation = p.glow ? 'lighter' : 'source-over';
      g.fillStyle = p.color; g.globalAlpha = Math.min(1, p.life * 2); blob(p.x, p.y, p.r);
    }
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    drawRings();
    drawForeground(cam);
    for (const f of S.floaters) {
      g.globalAlpha = Math.min(1, f.life * 2); g.font = `${f.size || 22}px ${FONT_MONO}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = 5; g.strokeStyle = 'rgba(0,8,16,0.85)'; g.strokeText(f.text, f.x, f.y); g.fillStyle = f.color; g.fillText(f.text, f.x, f.y);
    }
    g.globalAlpha = 1;
  } else {
    drawJetAt(W * 0.5, JET_Y + Math.sin(performance.now() / 500) * 8, performance.now() / 1000, 1.5, Math.sin(performance.now() / 700) * 0.03);
    drawForeground(cam);
  }
  g.restore();
  if (S) drawScreenSplats();
}
function blob(x, y, r) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }

// ---------- Assets (photoreal sprites, ~180 KB total) ----------
const IMG = {};
for (const [k, src] of [['sky', 'assets/sky.jpg'], ['jet', 'assets/jet.webp'], ['kraken', 'assets/kraken.webp']]) { const im = new Image(); im.decoding = 'async'; im.src = src; IMG[k] = im; }
const ready = (im) => im && im.complete && im.naturalWidth > 0;
// adaptive quality for slower phones: 0 = full, 1 = fewer cloud layers + 1.5x pixels, 2 = minimal effects + 1x pixels
let LITE = 0, slowT = 0, ftAvg = 1 / 60;
function adaptQuality(dt) {
  ftAvg += (dt - ftAvg) * 0.05;
  slowT = ftAvg > 1 / 40 ? slowT + dt : 0;
  if (slowT > 2 && LITE < 2) { LITE++; slowT = 0; ftAvg = 1 / 60; resize(); }
}
// sky with the atmospheric haze baked in once (one full-screen image draw per tile per frame)
let SKYC = null;
function skyCanvas() {
  if (SKYC || !ready(IMG.sky)) return SKYC;
  const im = IMG.sky, c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
  const x = c.getContext('2d'); x.drawImage(im, 0, 0);
  const hz = x.createLinearGradient(0, c.height * 0.4, 0, c.height);
  hz.addColorStop(0, 'rgba(210,220,235,0)'); hz.addColorStop(1, 'rgba(160,175,200,0.3)');
  x.fillStyle = hz; x.fillRect(0, c.height * 0.4, c.width, c.height);
  return (SKYC = c);
}
const FONT_MONO = '"Share Tech Mono", ui-monospace, Menlo, monospace';
const FONT_HEAD = 'Rajdhani, "Arial Narrow", system-ui, sans-serif';
const hexA = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
let seedN = 7; const srand = () => { seedN = (seedN * 16807) % 2147483647; return seedN / 2147483647; };
function sprite(w, h, fn) { const c = document.createElement('canvas'); c.width = w; c.height = h; fn(c.getContext('2d'), w, h); return c; }
// soft volumetric cloud bank, pre-rendered once (cheap to draw every frame on phones)
const PUFF = sprite(320, 140, (c) => {
  for (let i = 0; i < 22; i++) {
    const x = 50 + srand() * 220, y = 60 + srand() * 45, r = 18 + srand() * 34;
    const gr = c.createRadialGradient(x - r * 0.2, y - r * 0.35, 1, x, y, r);
    gr.addColorStop(0, 'rgba(255,246,232,0.42)'); gr.addColorStop(0.55, 'rgba(226,228,234,0.2)'); gr.addColorStop(1, 'rgba(190,200,215,0)');
    c.fillStyle = gr; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
  }
});
// honeycomb lattice tile for the containment fields
const HEXR = 7, HEXH = Math.round(Math.sqrt(3) * HEXR);
const HEXTILE = sprite(HEXR * 3, HEXH, (c) => {
  c.strokeStyle = 'rgba(255,255,255,0.9)'; c.lineWidth = 1;
  const hex = (cx, cy) => { c.beginPath(); for (let i = 0; i <= 6; i++) { const a = (i * Math.PI) / 3; c.lineTo(cx + HEXR * Math.cos(a), cy + HEXR * Math.sin(a)); } c.stroke(); };
  for (const [cx, cy] of [[0, 0], [HEXR * 3, 0], [0, HEXH], [HEXR * 3, HEXH], [HEXR * 1.5, HEXH / 2]]) hex(cx, cy);
});
let HEXPAT = null;

// ---------- Sky ----------
function drawBackground(cam) {
  const im = skyCanvas();
  if (im) {
    const s = (H * 1.12) / im.height, iw = im.width * s, ih = im.height * s;
    const off = ((cam * 0.05) % (2 * iw) + 2 * iw) % (2 * iw);
    for (let i = -1; i * iw - off < W + iw; i++) {
      const x = i * iw - off;
      if (x > W || x + iw < 0) continue;
      if (((i % 2) + 2) % 2) { g.save(); g.translate(x + iw, -H * 0.06); g.scale(-1, 1); g.drawImage(im, 0, 0, iw, ih); g.restore(); } // mirrored tile: seamless
      else g.drawImage(im, x, -H * 0.06, iw, ih);
    }
  } else {
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#0d2a52'); sky.addColorStop(0.45, '#4d7fb0'); sky.addColorStop(1, '#c9b48e');
    g.fillStyle = sky; g.fillRect(-20, -20, W + 40, H + 40);
  }
  // drifting cloud banks (two parallax depths)
  puffLayer(cam, 0.35, 5, 420, 250, 220, 1.1, 0.75, 1);
  if (LITE < 1) puffLayer(cam, 0.9, 4, 560, 300, 230, 1.8, 0.65, 2);
  // speed streaks
  g.strokeStyle = 'rgba(255,255,255,0.16)'; g.lineWidth = 1;
  for (let i = 0; i < 10; i++) {
    const span = W + 300, x = ((i * 263 - cam * 2.6) % span + span) % span - 150, y = 60 + (i * 83) % 460;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + 90 + (i % 3) * 60, y); g.stroke();
  }
}
function puffLayer(cam, rate, n, spacing, yTop, ySpan, k, alpha, seed) {
  const span = n * spacing;
  g.globalAlpha = alpha;
  for (let i = 0; i < n; i++) {
    const r = Math.sin((i + 1) * 12.9898 + seed * 78.233) * 43758.5453, f = r - Math.floor(r);
    const x = ((i * spacing + f * spacing * 0.5 - cam * rate) % span + span) % span - spacing;
    const kk = k * (0.75 + f * 0.6);
    g.drawImage(PUFF, x, yTop + f * ySpan - 70 * kk, 320 * kk, 140 * kk);
  }
  g.globalAlpha = 1;
}
// fast foreground wisps + sun glare: drawn over the scene for depth
function drawForeground(cam) {
  if (LITE < 1) puffLayer(cam, 2.2, 2, 1100, 340, 180, 2.4, 0.35, 3);
  if (LITE > 1) return;
  g.globalCompositeOperation = 'lighter';
  const sx = W - 70, sy = 70;
  const gl = g.createRadialGradient(sx, sy, 0, sx, sy, 190);
  gl.addColorStop(0, 'rgba(255,236,190,0.35)'); gl.addColorStop(0.3, 'rgba(255,214,150,0.1)'); gl.addColorStop(1, 'rgba(255,200,140,0)');
  g.fillStyle = gl; g.fillRect(sx - 190, sy - 190, 380, 380);
  const cx = W / 2, cy = H / 2;
  [[0.35, 26, 'rgba(120,200,255,0.06)'], [0.62, 12, 'rgba(255,190,120,0.08)'], [1.25, 40, 'rgba(140,255,220,0.04)'], [1.55, 18, 'rgba(255,160,220,0.05)']].forEach(([k, r, c]) => {
    g.fillStyle = c; blob(sx + (cx - sx) * k, sy + (cy - sy) * k, r);
  });
  g.globalCompositeOperation = 'source-over';
}

// ---------- Containment fields (the "goo") ----------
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
function drawField(x, y, rx, ry, col, t, inside) {
  wobblyEllipse(x, y, rx, ry, t, 0.035);
  const grad = g.createRadialGradient(x, y, 4, x, y, Math.max(rx, ry));
  grad.addColorStop(0, hexA(col, inside ? 0.16 : 0.3)); grad.addColorStop(0.7, hexA(col, inside ? 0.12 : 0.2)); grad.addColorStop(1, hexA(col, 0.5));
  g.fillStyle = 'rgba(4,10,18,' + (inside ? 0.25 : 0.45) + ')'; g.fill();
  g.fillStyle = grad; g.fill();
  g.save(); g.clip();
  if (!HEXPAT) HEXPAT = g.createPattern(HEXTILE, 'repeat');
  g.globalAlpha = 0.22; g.fillStyle = HEXPAT;
  const dx = (t * 14) % (HEXR * 3);
  g.translate(-dx, 0); g.fillRect(x - rx - 30, y - ry - 10, rx * 2 + 60, ry * 2 + 20); g.translate(dx, 0);
  const u = ((t * 0.45) % 1.3) - 0.15, bx = x - rx + u * rx * 2;
  const sw = g.createLinearGradient(bx - 30, 0, bx + 30, 0);
  sw.addColorStop(0, hexA(col, 0)); sw.addColorStop(0.5, hexA(col, 0.35)); sw.addColorStop(1, hexA(col, 0));
  g.globalAlpha = 1; g.fillStyle = sw; g.fillRect(bx - 30, y - ry - 10, 60, ry * 2 + 20);
  g.restore();
  g.globalCompositeOperation = 'lighter';
  g.strokeStyle = hexA(col, 0.22); g.lineWidth = 9; g.stroke();
  g.strokeStyle = hexA(col, 0.95); g.lineWidth = 1.6; g.stroke();
  g.globalCompositeOperation = 'source-over';
}
function brackets(x, y, w, h, col, len = 12, lw = 2) {
  g.strokeStyle = col; g.lineWidth = lw; g.beginPath();
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const cx = x + sx * w, cy = y + sy * h;
    g.moveTo(cx - sx * len, cy); g.lineTo(cx, cy); g.lineTo(cx, cy - sy * len);
  }
  g.stroke();
}
function drawGooBall(b) {
  const t = S.t + b.wob;
  const stuck = S.cur === b;
  const x = screenX(stuck ? S.anchor : b.x), y = JET_Y + (stuck ? 0 : Math.sin(t * 1.5) * 6);
  if (x < -b.rx - 150 || x > W + b.rx + 150) return;
  if (stuck) drawStrands(b, x, y);
  const inside = stuck && Math.abs(PX() - x) < b.rx + 40;
  const col = b.tier.fill;
  drawField(x, y, b.rx, b.ry, col, t, inside);
  const pulse = stuck ? 4 + Math.sin(S.t * 8) * 2 : 8;
  brackets(x, y, b.rx + pulse, b.ry + pulse, hexA(col, 0.85), 10, 1.5);
  const idx = String(S.balls.indexOf(b) + 1).padStart(2, '0');
  g.font = `11px ${FONT_MONO}`; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  const tag = `TGT-${idx} // ${b.tier.label.toUpperCase()}${stuck ? ' // LOCKED' : ''}`;
  g.lineWidth = 3; g.strokeStyle = 'rgba(0,8,16,0.8)'; g.strokeText(tag, x - b.rx - pulse, y - b.ry - pulse - 5);
  g.fillStyle = hexA(col, 1); g.fillText(tag, x - b.rx - pulse, y - b.ry - pulse - 5);
  g.font = `700 ${BALL_FONT}px ${FONT_HEAD}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  const y0 = y - ((b.lines.length - 1) * BALL_LINE) / 2 + 1;
  b.lines.forEach((ln, i) => {
    g.lineWidth = 4; g.strokeStyle = 'rgba(0,6,12,0.85)'; g.strokeText(ln, x, y0 + i * BALL_LINE);
    g.fillStyle = '#f2fbff'; g.fillText(ln, x, y0 + i * BALL_LINE);
  });
}
function drawStrands(b, bx, by) {
  const px = PX() - 70, py = JET_Y;
  if (px - bx < 10) return;
  const stretch = Math.max(1, px - bx);
  const thick = Math.max(1.2, 6 - stretch / 50);
  const col = b.tier.fill;
  g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
  [[-14, 0], [0, 1], [12, 2]].forEach(([ey, i]) => {
    const pts = [];
    const sx = bx + b.rx * 0.7, sy = by + ey * 0.8, ex = px, eyy = py + ey * 0.6;
    for (let k = 0; k <= 10; k++) {
      const u = k / 10, sag = Math.sin(u * Math.PI) * (10 + Math.sin(S.t * 6 + i) * 4);
      const jit = k && k < 10 ? (Math.random() - 0.5) * 7 : 0;
      pts.push([sx + (ex - sx) * u, sy + (eyy - sy) * u + sag + jit]);
    }
    for (const [w, a] of [[thick * 3.5, 0.18], [thick, 0.9]]) {
      g.strokeStyle = hexA(col, a); g.lineWidth = w; g.beginPath();
      pts.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
    }
  });
  const gl = g.createRadialGradient(px, py, 0, px, py, 26);
  gl.addColorStop(0, hexA(col, 0.6)); gl.addColorStop(1, hexA(col, 0));
  g.fillStyle = gl; blob(px, py, 26);
  g.globalCompositeOperation = 'source-over';
}

// ---------- Stealth fighter ----------
const JW = 180; // drawn width; fuselage axis at y=0, nozzle at x=-88, nose tip at x≈+79
function drawJet() {
  const ph = S.phase;
  if (ph === 'eaten' && S.torn) return;
  const bob = ph === 'walk' ? Math.sin(S.t * 2.2) * 4 : ph === 'stuck' ? Math.sin(S.t * 31) * 1.2 : 0;
  drawJetAt(PX(), JET_Y + bob, S.t, 1, ph === 'stuck' ? 0.045 : Math.sin(S.t * 1.3) * 0.022, ph === 'stuck');
  if (ph === 'trapped') {
    g.globalAlpha = Math.min(1, S.phaseT * 3);
    drawField(PX() - 8, JET_Y, 112, 42, S.cur.tier.fill, S.t, false);
    brackets(PX() - 8, JET_Y, 124, 52, hexA('#ff3b3b', 0.9), 14, 2);
    g.globalAlpha = 1;
  }
}
function drawJetAt(x, y, t, s, tilt, burn = false) {
  g.save(); g.translate(x, y); g.scale(s, s); g.rotate(tilt);
  const fl = 0.85 + Math.sin(t * 23) * 0.06 + Math.random() * 0.08 + (burn ? 0.55 : 0);
  const nx = -87, L = 46 * fl;
  g.globalCompositeOperation = 'lighter';
  const pg = g.createLinearGradient(nx - L, 0, nx, 0);
  pg.addColorStop(0, 'rgba(255,90,30,0)'); pg.addColorStop(0.45, 'rgba(255,140,60,0.35)'); pg.addColorStop(0.8, 'rgba(140,200,255,0.75)'); pg.addColorStop(1, 'rgba(255,255,255,0.95)');
  g.fillStyle = pg; g.beginPath(); g.moveTo(nx + 2, -4.5); g.quadraticCurveTo(nx - L * 0.6, -3.5, nx - L, 0); g.quadraticCurveTo(nx - L * 0.6, 3.5, nx + 2, 4.5); g.fill();
  g.fillStyle = 'rgba(200,230,255,0.55)';
  for (let k = 1; k <= 3; k++) { g.beginPath(); g.ellipse(nx - k * 9 * fl, 0, 2.6, 2 - k * 0.35, 0, 0, Math.PI * 2); g.fill(); }
  const hg = g.createRadialGradient(nx, 0, 0, nx, 0, 14); hg.addColorStop(0, 'rgba(255,220,180,0.8)'); hg.addColorStop(1, 'rgba(255,140,60,0)');
  g.fillStyle = hg; blob(nx, 0, 14);
  g.globalCompositeOperation = 'source-over';
  if (ready(IMG.jet)) {
    const ih = (JW * IMG.jet.naturalHeight) / IMG.jet.naturalWidth;
    g.drawImage(IMG.jet, -100, -22.5, JW, ih);
  } else {
    g.fillStyle = '#2b3138'; g.beginPath(); g.moveTo(-90, -4); g.lineTo(-40, -8); g.lineTo(60, -6); g.lineTo(80, 0); g.lineTo(60, 6); g.lineTo(-90, 5); g.closePath(); g.fill();
  }
  if ((t * 1.6) % 1 < 0.08) { g.globalCompositeOperation = 'lighter'; g.fillStyle = 'rgba(255,60,60,0.9)'; blob(-62, -18, 2.4); g.fillStyle = 'rgba(255,255,255,0.9)'; blob(-30, 6, 1.8); g.globalCompositeOperation = 'source-over'; }
  g.restore();
}

// ---------- Kraken drone (hostile) ----------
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
const KW = 250;
function drawMonster() {
  if (!monsterOn || S.bench == null) return;
  if (S.phase !== 'eaten' && S.gap >= 0.999) return;
  const eating = S.phase === 'eaten';
  const x = monsterX();
  const t = S.t;
  const y = JET_Y - 6 + (eating ? 0 : Math.sin(t * 1.8) * 12);
  let squeeze = 0;
  if (eating) for (const bt of BITES) { const u = (S.phaseT - (bt - 0.2)) / 0.4; if (u > 0 && u < 1) squeeze = Math.sin(u * Math.PI); }
  g.save(); g.translate(x, y);
  if (eating) {
    for (let k = 0; k < 7; k++) {
      const base = [20 + (k - 3) * 6, 18];
      const pts = [];
      for (let i = 0; i <= 14; i++) {
        const u = i / 14;
        const tx = 110 + (k - 3) * 15, ty = 4 + Math.sin(k * 1.7) * 16;
        const curl = u > 0.6 ? (u - 0.6) / 0.4 : 0;
        pts.push([base[0] + (tx - base[0]) * Math.min(1, u * 1.4) + Math.cos(k + curl * 5) * curl * (24 - squeeze * 8),
          base[1] + (ty - base[1]) * Math.min(1, u * 1.4) + Math.sin(k + curl * 5) * curl * (20 - squeeze * 8) + Math.sin(u * 3 + t * 4 + k) * 5 * (1 - curl)]);
      }
      for (const [col, wk] of [['#140d1a', 1], ['rgba(110,80,150,0.55)', 0.28]]) {
        g.strokeStyle = col; g.lineCap = 'round';
        for (let i = 1; i < pts.length; i++) {
          const u = i / pts.length;
          g.lineWidth = 11 * (1 - u * 0.8) * wk;
          g.beginPath(); g.moveTo(pts[i - 1][0], pts[i - 1][1] - (wk < 1 ? 2 : 0)); g.lineTo(pts[i][0], pts[i][1] - (wk < 1 ? 2 : 0)); g.stroke();
        }
      }
    }
  }
  g.rotate(Math.sin(t * 1.3) * 0.035 + (eating ? -0.06 : 0));
  const pulse = 1 + Math.sin(t * 4) * 0.015 + squeeze * 0.05;
  if (ready(IMG.kraken)) {
    const kh = (KW * IMG.kraken.naturalHeight) / IMG.kraken.naturalWidth;
    g.drawImage(IMG.kraken, -KW * 0.62, (-kh / 2) * pulse, KW, kh * pulse);
  } else { g.fillStyle = '#1b1422'; g.beginPath(); g.ellipse(20, -10, 70, 40, 0, 0, Math.PI * 2); g.fill(); }
  g.globalCompositeOperation = 'lighter';
  const flick = 0.55 + Math.sin(t * 11) * 0.2 + (eating ? 0.25 : 0);
  const sg = g.createRadialGradient(70, -16, 0, 70, -16, 46);
  sg.addColorStop(0, `rgba(255,40,30,${0.45 * flick})`); sg.addColorStop(1, 'rgba(255,0,0,0)');
  g.fillStyle = sg; blob(70, -16, 46);
  g.globalCompositeOperation = 'source-over';
  g.restore();
  if (!eating && x + 110 > 0) {
    const blink = (t * 2) % 1 < 0.7;
    const bx = x - 20, by = y - 2;
    brackets(bx, by, 125, 78, blink ? 'rgba(255,59,59,0.95)' : 'rgba(255,59,59,0.45)', 14, 1.6);
    g.font = `11px ${FONT_MONO}`; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    const lbl = `HOSTILE // KRAKEN DRONE   RNG ${(0.2 + S.gap * 2.6).toFixed(1)} KM`, lx = Math.max(10, bx - 125);
    g.lineWidth = 3; g.strokeStyle = 'rgba(0,8,16,0.8)'; g.strokeText(lbl, lx, by - 84);
    g.fillStyle = 'rgba(255,90,80,1)'; g.fillText(lbl, lx, by - 84);
  }
}
// ---------- EMP / ink burst & debris ----------
function drawInkCloud() {
  if (S.pool <= 0) return;
  const c = gore(), x = screenX(S.eatX), y = JET_Y + 6, k = S.pool;
  g.globalAlpha = 0.5 * k;
  for (let i = 0; i < 9; i++) {
    const a = i * 0.7 + S.t * 0.15, d = 40 + (i % 3) * 28;
    const r = (34 + (i % 4) * 10) * k, cx = x + Math.cos(a) * d * k, cy = y + Math.sin(a) * d * 0.6 * k + i * 3 * k;
    const gr = g.createRadialGradient(cx, cy, 0, cx, cy, r);
    gr.addColorStop(0, i % 2 ? c.main : c.dark); gr.addColorStop(1, 'rgba(10,6,16,0)');
    g.fillStyle = gr; blob(cx, cy, r);
  }
  g.globalAlpha = 1;
}
function drawRings() {
  if (!S.rings || !S.rings.length) return;
  g.globalCompositeOperation = 'lighter';
  for (const r of S.rings) {
    const u = r.t / r.dur, rad = r.r0 + (r.r1 - r.r0) * (1 - Math.pow(1 - u, 2));
    g.strokeStyle = hexA(r.col, 0.6 * (1 - u)); g.lineWidth = r.w * (1 - u) + 1;
    g.beginPath(); g.ellipse(r.x, r.y, rad, rad * r.squash, 0, 0, Math.PI * 2); g.stroke();
  }
  g.globalCompositeOperation = 'source-over';
}
function ring(x, y, col, r0, r1, dur, w = 6, squash = 0.6) { (S.rings = S.rings || []).push({ x, y, col, r0, r1, dur, w, squash, t: 0 }); }
function updateRings(dt) { if (!S || !S.rings) return; for (const r of S.rings) r.t += dt; S.rings = S.rings.filter((r) => r.t < r.dur); }
function drawChunks() {
  for (const ch of S.chunks) {
    g.save(); g.translate(ch.x, ch.y); g.rotate(ch.rot);
    const metal = g.createLinearGradient(0, -12, 0, 12); metal.addColorStop(0, '#5d6670'); metal.addColorStop(1, '#1c2127');
    g.fillStyle = metal; g.strokeStyle = 'rgba(255,170,90,0.75)'; g.lineWidth = 1;
    g.beginPath();
    if (ch.kind === 'wing') { g.moveTo(-18, -5); g.lineTo(16, -9); g.lineTo(8, 10); g.lineTo(-20, 7); }
    else if (ch.kind === 'fin') { g.moveTo(-9, 10); g.lineTo(-4, -16); g.lineTo(7, -15); g.lineTo(11, 10); }
    else if (ch.kind === 'canopy') { g.fillStyle = '#b38a2a'; g.moveTo(-14, 3); g.quadraticCurveTo(0, -11, 14, 3); }
    else if (ch.kind === 'nose') { g.moveTo(-9, -6); g.lineTo(13, 0); g.lineTo(-9, 6); }
    else if (ch.kind === 'bolt') { g.rect(-2, -5, 4, 10); }
    else { g.moveTo(-10, -6); g.lineTo(9, -7); g.lineTo(11, 5); g.lineTo(-7, 7); }
    g.closePath(); g.fill(); g.stroke();
    g.restore();
  }
}
function drawScreenSplats() {
  const c = gore();
  for (const sp of S.splats) {
    g.globalAlpha = sp.a;
    g.fillStyle = c.dark;
    for (const d of sp.drips) {
      g.fillRect(sp.x + d.dx - d.w / 2, sp.y, d.w, d.len);
      blob(sp.x + d.dx, sp.y + d.len, d.w * 0.75);
    }
    blob(sp.x, sp.y, sp.r * 0.6);
    for (const [a, dist, r] of sp.lobes) blob(sp.x + Math.cos(a) * dist, sp.y + Math.sin(a) * dist, r);
    g.fillStyle = c.main; g.globalAlpha = sp.a * 0.6; blob(sp.x + sp.r * 0.1, sp.y + sp.r * 0.12, sp.r * 0.35);
    g.fillStyle = 'rgba(190,170,255,0.3)'; g.globalAlpha = sp.a; g.beginPath(); g.ellipse(sp.x - sp.r * 0.25, sp.y - sp.r * 0.25, sp.r * 0.15, sp.r * 0.06, -0.6, 0, Math.PI * 2); g.fill();
  }
  g.globalAlpha = 1;
  if (S.empT != null) {
    const f = Math.max(0, 0.55 - S.empT * 2.2);
    if (f > 0) { g.fillStyle = `rgba(220,240,255,${f})`; g.fillRect(0, 0, W, H); }
    if (S.empT > 0.2 && (S.empT * 3) % 1 < 0.65) {
      g.font = `700 30px ${FONT_HEAD}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = 5; g.strokeStyle = 'rgba(0,0,0,0.7)'; g.strokeText('⚠ HULL BREACH // SIGNAL LOST', W / 2, H * 0.5);
      g.fillStyle = '#ff4a3d'; g.fillText('⚠ HULL BREACH // SIGNAL LOST', W / 2, H * 0.5);
    }
  }
}

// ---------- Layout ----------
function resize() {
  const wrap = canvas.parentElement.getBoundingClientRect();
  W = Math.round(Math.max(640, Math.min(1280, (H * wrap.width) / Math.max(1, wrap.height))));
  const scale = Math.min(wrap.width / W, wrap.height / H);
  const dpr = Math.min(LITE === 0 ? 2 : LITE === 1 ? 1.5 : 1, window.devicePixelRatio || 1);
  canvas.width = Math.round(W * scale * dpr); canvas.height = Math.round(H * scale * dpr);
  canvas.style.width = W * scale + 'px'; canvas.style.height = H * scale + 'px';
  g.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
  g.lineJoin = 'round'; g.miterLimit = 2; // no spiky artifacts on stroked HUD text
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 200));

// legend
ui.legend.innerHTML = Object.values(GOO).map((t) => `<span><i style="background:${t.fill}"></i>${t.label}</span>`).join('');

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (mode === 'play' && S) { update(dt); adaptQuality(dt); }
  else if (S && (mode === 'over')) { S.t += dt; for (const p of S.particles) { if (p.smoke) { p.life -= dt; continue; } p.vy += 900 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; if (p.y > FALL_OUT) p.life = 0; } S.particles = S.particles.filter((p) => p.life > 0); }
  if (mode !== 'title') updateGore(dt);
  draw();
  requestAnimationFrame(frame);
}
resize();
requestAnimationFrame(frame);
document.addEventListener('visibilitychange', () => { if (!document.hidden) last = performance.now(); });
window.__sj = { get lite() { return LITE; }, store, pickLevelItems, CONFIG, voice, statsHTML, recordAttempt, itemById, get state() { return S; }, get mode() { return mode; }, get monsterOn() { return monsterOn; }, setMonsterOn, get diff() { return diff; }, setDiff, startPlay, tryAnswer: (t) => S && S.phase === 'stuck' && tryAnswer(t) };
