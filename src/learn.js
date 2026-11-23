// Adaptive item selection: spaced repetition over the curriculum, with tier unlocking and a quick placement start. No DOM.
import { allItems, itemById, MAX_TIER } from './lang.js';

export const LEARN = {
  HIST: 5,              // attempts of history kept per item
  LEARNED_STREAK: 2,    // "learned" (moved on) = right twice in a row
  NEW_MIN: 1, NEW_MAX: 6,
  PLACEMENT_SEEN: 40,   // until this many items have been tried, new items are sampled across the first tiers
  PLACEMENT_TIERS: 3,
  IV_LEARNED: 3,        // rounds before a learned-but-slow item is due again
  IV_MASTER: 6,         // rounds before a learned-and-fast item is due again; both double per extra right answer (cap 64)
  IV_CAP: 64,
  FLOOR: 0.05,          // weight floor: nothing is ever excluded
  STRUGGLE_SOFT: 10, STRUGGLE_HARD: 18, // items whose last try was a miss: slow down new material
  OVERDUE_SOFT: 20, OVERDUE_HARD: 50, // learned items not seen for > IV_CAP rounds
  CONFIRM_MAX: 45,      // items right once, waiting for their second right answer
  UNLOCK_LEARNED: 0.5,  // next tier opens when half of this tier is learned…
  UNLOCK_PLACE_N: 12, UNLOCK_PLACE_ACC: 0.75, // …or when ≥12 first tries here were ≥75% right (placement)
  MIN_SENT: 3,          // at least this many sentence-type items per level once available
  REVIEW_MIN: 3,        // slots per level kept for spaced review of learned items
  FAIL_SECS: 12,        // a miss counts like this many seconds in the recency average
};

// ---------- Difficulty ----------
// Each difficulty has its OWN pool of items, split into stages (easy → hard). A level draws new items from the open
// stages, reviews only items from this pool, and opens the next stage when enough of the current one is learned.
// Stats are per item and shared, so switching difficulty never loses progress.
const ARTS = new Set(['el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas']);
/** The words you actually have to say (a noun's article doesn't count: "la vaca" → ["vaca"]). */
export function mainWords(it) {
  if (it._main) return it._main;
  const w = it.display.replace(/[¿?¡!.,]/g, '').split(/\s+/).filter(Boolean);
  return (it._main = it.kind === 'n' && w.length > 1 && ARTS.has(w[0].toLowerCase()) ? w.slice(1) : w);
}
/** Rough Spanish syllable count (vowel groups; a/e/o next to each other split). */
export function syllables(word) {
  const w = String(word).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zñü]/g, '').replace(/qu|gu(?=[ei])/g, 'k').replace(/y$/, 'i');
  let n = 0; for (const v of w.match(/[aeiouü]+/g) || []) n += 1 + (v.match(/[aeo](?=[aeo])/g) || []).length;
  return Math.max(1, n);
}
// ULTRA EASY core: very common, concrete, short, easy to say (shown first)
const CORE = new Set(['vaca', 'cerdo', 'perro', 'gato', 'pato', 'oso', 'león', 'tigre', 'mono', 'toro', 'pez', 'rana', 'burro', 'sol', 'luna', 'flor', 'casa',
  'agua', 'leche', 'pan', 'uva', 'pera', 'coco', 'limón', 'mango', 'papa', 'pizza', 'foto', 'robot', 'sí', 'no', 'hola', 'adiós', 'uno', 'dos', 'tres',
  'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'rojo', 'azul', 'verde', 'negro', 'blanco', 'mesa', 'cama', 'libro', 'mano', 'pie',
  'boca', 'café', 'té', 'queso', 'huevo', 'sopa', 'arroz', 'globo', 'mapa', 'niño', 'niña', 'bebé', 'grande', 'malo', 'bueno', 'triste', 'feliz', 'gracias', 'nuevo']);
// abstract / tricky words kept out of the easy pools
const NOT_EASY = new Set(['salud', 'vamos', 'claro', 'porque', 'gente', 'cuenta', 'talla', 'ciencias', 'trastes', 'clóset', 'gripa', 'cuál', 'quién', 'cuántos', 'cuánto', 'muebles', 'shorts', 'jeans', 'menú']);
const w1 = (it) => mainWords(it).length === 1;
const key = (it) => mainWords(it).map((x) => x.toLowerCase()).join(' ');
const easyWord = (it) => w1(it) && it.tier <= 2 && it.kind !== 's' && !NOT_EASY.has(key(it));
const nWordsSaid = (it) => mainWords(it).length;
const ueStage = (it) => (!easyWord(it) ? -1 : CORE.has(key(it)) ? 0 : syllables(key(it)) <= 2 ? 1 : syllables(key(it)) === 3 && it.tier <= 1 ? 2 : -1);
export const DIFFS = [
  { d: 1, key: 'ultra-easy', name: 'ULTRA EASY', lenient: 2, blurb: 'One easy word at a time — vaca, perro, agua, rojo, dos. Article optional.',
    stageOf: ueStage, stages: 3, place: 0, unlock: 0.7 },
  { d: 2, key: 'easy', name: 'EASY', lenient: 2, blurb: 'Longer everyday words, then short 2–3 word phrases — por favor, la camisa roja',
    stageOf: (it) => {
      if (it.tier > 3 || NOT_EASY.has(key(it))) return -1;
      const u = ueStage(it); if (u === 0 || u === 1) return -1; // the easiest words stay in ULTRA EASY
      const n = nWordsSaid(it);
      if (n === 1) return it.kind !== 's' && it.tier <= 2 ? 0 : -1;
      if (n === 2) return it.tier <= 2 ? 1 : 2;
      if (n === 3 && it.kind !== 's') return 2;
      return -1;
    },
    stages: 3, place: 0, unlock: 0.6 },
  { d: 3, key: 'medium', name: 'MEDIUM', lenient: 1, blurb: 'Spanish 1: ser/estar, tener, present tense, gustar — sentences start here',
    stageOf: (it) => (it.tier >= 1 && it.tier <= 6 && ueStage(it) < 0 ? it.tier - 1 : -1), stages: 6, place: 2, unlock: LEARN.UNLOCK_LEARNED },
  { d: 4, key: 'hard', name: 'HARD', lenient: 0, blurb: 'Full sentences only: stem-changers, reflexives, questions, the past — grammar checked',
    stageOf: (it) => (it.tier >= 4 && it.tier <= 8 && (it.kind === 's' || nWordsSaid(it) >= 3) ? it.tier - 4 : -1), stages: 5, place: 1, unlock: LEARN.UNLOCK_LEARNED },
  { d: 5, key: 'ultra-hard', name: 'ULTRA HARD', lenient: 0, blurb: 'Preterite vs imperfect, commands, pronouns, subjunctive — grammar checked',
    stageOf: (it) => (it.tier >= 9 ? it.tier - 9 : it.tier === 8 ? 0 : -1), stages: 2, place: 1, unlock: LEARN.UNLOCK_LEARNED },
];
export const DEFAULT_DIFF = 3;
export const diffInfo = (d) => DIFFS.find((x) => x.d === +d) || DIFFS.find((x) => x.d === DEFAULT_DIFF);
/** This difficulty's items, each with its stage. */
export function diffPool(diff) {
  const D = diffInfo(diff);
  if (D._pool) return D._pool;
  return (D._pool = allItems().map((it) => [it, D.stageOf(it)]).filter(([, s]) => s >= 0));
}
/** Highest open stage (0-based) for a difficulty; sticky never goes down. */
export function openStage(stats = {}, diff = DEFAULT_DIFF, sticky = 0) {
  const D = diffInfo(diff); const per = [];
  for (const [it, s] of diffPool(diff)) {
    const t = per[s] || (per[s] = { total: 0, seen: 0, learned: 0, firstN: 0, firstOk: 0 });
    t.total++; const e = stats[it.id]; if (!e || !e.count) continue;
    t.seen++; if (isLearned(e)) t.learned++; if (e.f != null) { t.firstN++; t.firstOk += e.f ? 1 : 0; }
  }
  const open = (t) => !!t && (t.learned / t.total >= D.unlock ||
    (D.lenient < 2 && t.firstN >= LEARN.UNLOCK_PLACE_N && t.firstOk / t.firstN >= LEARN.UNLOCK_PLACE_ACC) ||
    (t.seen / t.total >= 0.9 && t.learned / t.total >= 0.3));
  let s = 0; while (s < D.stages - 1 && open(per[s])) s++;
  return Math.max(s, Math.min(D.stages - 1, sticky || 0));
}

const blank = () => ({ sum: 0, count: 0, fails: 0, solved: 0, hist: [], streak: 0, last: 0 });
/** Apply one attempt to a stats entry (mutates + returns it). */
export function applyAttempt(e, secs, ok, round = 0, ts = Date.now()) {
  e = e || blank();
  if (e.solved == null) e.solved = e.count - (e.fails || 0);
  if (!e.count) { e.f = ok ? 1 : 0; e.r0 = round; } // first-ever try (placement / new-item accuracy)
  e.sum = +((e.sum || 0) + secs).toFixed(2); e.count = (e.count || 0) + 1;
  if (ok) e.solved++; else e.fails = (e.fails || 0) + 1;
  e.hist = (e.hist || []).concat([[+(+secs).toFixed(2), ok ? 1 : 0, round, ts]]).sort((x, y) => x[3] - y[3]).slice(-LEARN.HIST);
  e.streak = ok ? (e.streak || 0) + 1 : 0;
  e.last = Math.max(e.last || 0, round);
  return e;
}
const lastOk = (e) => { const h = (e && e.hist) || []; return h.length ? !!h[h.length - 1][1] : null; };
export const isLearned = (e) => !!e && (e.streak || 0) >= LEARN.LEARNED_STREAK;
/** Mastered = learned, and the last two right answers were both fast for this item's length. */
export function isMastered(e, item) {
  if (!isLearned(e)) return false;
  const h = e.hist.slice(-2); const lim = item ? item.expected : 3;
  return h.length === 2 && h.every(([t, ok]) => ok && t <= lim);
}
export function status(e, item) {
  if (!e || !e.count) return 'new';
  if (!(e.solved ?? e.count - (e.fails || 0))) return 'never';
  if (isMastered(e, item)) return 'mastered';
  if (isLearned(e)) return 'learned';
  return lastOk(e) ? 'once' : 'missed';
}
export function ewmaRatio(e, item) {
  const h = (e && e.hist) || []; const x0 = item ? item.expected : 3;
  let v = null;
  for (const [t, ok] of h) { const x = (ok ? t : Math.max(t, LEARN.FAIL_SECS)) / x0; v = v == null ? x : 0.5 * v + 0.5 * x; }
  return v == null ? 1 : v;
}
/** Selection weight for a seen item (always > 0). */
export function itemWeight(item, e, round) {
  const st = status(e, item);
  if (st === 'new') return 1;
  if (st === 'never') return 8;
  if (st === 'missed') return Math.min(8, 3 + ewmaRatio(e, item));
  if (st === 'once') return 3;                       // right once: bring it back soon for the second right answer
  const iv = Math.min(LEARN.IV_CAP, (st === 'mastered' ? LEARN.IV_MASTER : LEARN.IV_LEARNED) * 2 ** Math.max(0, (e.streak || 2) - LEARN.LEARNED_STREAK));
  const ratio = Math.max(0, round - (e.last || 0)) / iv;
  return Math.max(LEARN.FLOOR, Math.min(1.5, LEARN.FLOOR + 0.5 * Math.max(0, ratio - 0.6)));
}

// ---------- Tiers ----------
export function tierStats(stats = {}) {
  const out = {};
  for (const it of allItems()) {
    const t = out[it.tier] || (out[it.tier] = { tier: it.tier, total: 0, seen: 0, learned: 0, mastered: 0, firstN: 0, firstOk: 0 });
    t.total++;
    const e = stats[it.id]; if (!e || !e.count) continue;
    t.seen++;
    if (isLearned(e)) t.learned++;
    if (isMastered(e, it)) t.mastered++;
    if (e.f != null) { t.firstN++; t.firstOk += e.f ? 1 : 0; }
  }
  return out;
}
export function tierOpen(ts) {
  if (!ts) return false;
  return ts.learned / ts.total >= LEARN.UNLOCK_LEARNED ||
    (ts.firstN >= LEARN.UNLOCK_PLACE_N && ts.firstOk / ts.firstN >= LEARN.UNLOCK_PLACE_ACC) ||
    (ts.seen / ts.total >= 0.9 && ts.learned / ts.total >= 0.3);
}
/** Highest unlocked tier (sticky: never goes down). `start` = where this difficulty opens. */
export function unlockedTier(stats = {}, sticky = 1, start = 1) {
  const ts = tierStats(stats); let t = start;
  while (t < MAX_TIER && tierOpen(ts[t])) t++;
  return Math.max(t, Math.min(MAX_TIER, sticky ?? start));
}

/** How many brand-new items to introduce this level, from recent first-try accuracy and current load. */
export function newQuota(stats = {}, round = null) {
  const seen = Object.values(stats).filter((e) => e && e.count);
  const firsts = seen.filter((e) => e.f != null).sort((a, b) => (b.r0 || 0) - (a.r0 || 0)).slice(0, 12);
  const acc = firsts.length ? firsts.reduce((a, e) => a + e.f, 0) / firsts.length : null;
  let q = acc == null || firsts.length < 5 ? 4 : acc >= 0.85 ? 6 : acc >= 0.7 ? 4 : acc >= 0.5 ? 3 : 2;
  if (seen.length < LEARN.PLACEMENT_SEEN && (acc == null || acc >= 0.5)) q = Math.max(q, 5);
  const missed = seen.filter((e) => lastOk(e) === false).length;
  const once = seen.filter((e) => lastOk(e) && (e.streak || 0) < LEARN.LEARNED_STREAK).length;
  if (missed >= LEARN.STRUGGLE_HARD) q = Math.min(q, 1); else if (missed >= LEARN.STRUGGLE_SOFT) q = Math.min(q, 2);
  if (once >= LEARN.CONFIRM_MAX) q = Math.min(q, 2);
  if (round != null) { // big review backlog: slow down new material a little so old items come back
    const overdue = seen.filter((e) => (e.streak || 0) >= LEARN.LEARNED_STREAK && round - (e.last || 0) > LEARN.IV_CAP).length;
    if (overdue >= LEARN.OVERDUE_HARD) q = Math.min(q, 2); else if (overdue >= LEARN.OVERDUE_SOFT) q = Math.min(q, 3);
  }
  return Math.max(LEARN.NEW_MIN, Math.min(LEARN.NEW_MAX, q));
}

function weightedIndex(ws, rnd) {
  const tot = ws.reduce((a, b) => a + b, 0); let r = rnd() * tot;
  for (let i = 0; i < ws.length; i++) { r -= ws[i]; if (r <= 0) return i; }
  return ws.length - 1;
}
const isSentence = (it) => it.goo === 'sentence' || it.goo === 'past' || it.kind === 's';

/**
 * Pick the item ids for one level.
 * stats: {id: entry}; round: global round counter; retry: id missed last try (gets a slot in the second half);
 * tier: sticky unlocked tier. Returns { ids, tier, placement, quota }.
 */
export function pickLevelItems({ stats = {}, round = 0, count = 10, retry = null, rnd = Math.random, tier = null, diff = DEFAULT_DIFF } = {}) {
  const D = diffInfo(diff);
  const pool = diffPool(D.d); const stageOf = new Map(pool.map(([it, s]) => [it.id, s]));
  const items = pool.map(([it]) => it);
  const top = openStage(stats, D.d, tier == null ? 0 : tier - 1); // tier = 1-based stage (MEDIUM: the real tier number)
  const seenCount = items.filter((it) => stats[it.id] && stats[it.id].count).length;
  const placement = seenCount < LEARN.PLACEMENT_SEEN;
  const newTop = placement ? Math.max(top, Math.min(D.place, D.stages - 1)) : top;
  if (retry && !stageOf.has(retry)) retry = null;
  const seen = items.filter((it) => stats[it.id] && stats[it.id].count && it.id !== retry);
  const unseen = items.filter((it) => !(stats[it.id] && stats[it.id].count) && stageOf.get(it.id) <= newTop && it.id !== retry);
  if (D.lenient === 2) unseen.sort((a, b) => syllables(key(a)) - syllables(key(b)) || nWordsSaid(a) - nWordsSaid(b)); // shortest first
  const w = (it) => itemWeight(it, stats[it.id], round);
  const chosen = []; const isNew = new Set();
  const slots = count - (retry ? 1 : 0);
  const pickNew = () => {
    if (!unseen.length) return false;
    let i;
    if (D.lenient === 2) { // easy levels: one of the shortest few, earliest open stage first
      const st = Math.min(...unseen.map((it) => stageOf.get(it.id)));
      const pool = unseen.map((it, k) => [it, k]).filter(([it]) => stageOf.get(it.id) === st).slice(0, 12);
      i = pool[Math.floor(rnd() * pool.length)][1];
    } else if (placement && newTop > 0) { // stratified across the first stages: a quick check of what's already known
      const tiers = [...new Set(unseen.map((it) => stageOf.get(it.id)))];
      const t = tiers[Math.floor(rnd() * tiers.length)];
      const pool = unseen.map((it, k) => [it, k]).filter(([it]) => stageOf.get(it.id) === t);
      i = pool[Math.floor(rnd() * pool.length)][1];
    } else {
      i = weightedIndex(unseen.map((it) => (stageOf.get(it.id) === top ? 3 : stageOf.get(it.id) === top - 1 ? 1.5 : 1)), rnd);
    }
    const it = unseen.splice(i, 1)[0]; chosen.push(it); isNew.add(it.id); return true;
  };
  const quota = newQuota(stats, round);
  // 1) brand-new items (more if there isn't enough to review yet)
  let nNew = Math.max(quota, slots - seen.length);
  while (nNew-- > 0 && chosen.length < slots && pickNew());
  // 2) items being learned (never right / missed last time / right once) come first…
  const learning = seen.filter((it) => !isLearned(stats[it.id]));
  const review = seen.filter((it) => isLearned(stats[it.id]));
  const learnCap = slots - LEARN.REVIEW_MIN;
  while (chosen.length < learnCap && learning.length) chosen.push(learning.splice(weightedIndex(learning.map(w), rnd), 1)[0]);
  // 3) …then spaced review of learned items (most overdue most likely; never zero)
  while (chosen.length < slots && review.length) chosen.push(review.splice(weightedIndex(review.map(w), rnd), 1)[0]);
  while (chosen.length < slots && learning.length) chosen.push(learning.splice(weightedIndex(learning.map(w), rnd), 1)[0]);
  while (chosen.length < slots && pickNew());
  seen.length = 0; seen.push(...learning, ...review);
  // variety: make sure some sentences are in the mix
  let sent = chosen.filter(isSentence).length + (retry && isSentence(itemById(retry)) ? 1 : 0);
  while (sent < LEARN.MIN_SENT) {
    const swappable = chosen.map((it, i) => [it, i]).filter(([it]) => !isSentence(it) && !isNew.has(it.id));
    const fromNew = !swappable.length && chosen.some((it) => !isSentence(it));
    let cand = seen.filter(isSentence), useNew = false;
    if (!cand.length) { cand = unseen.filter(isSentence); useNew = true; }
    if (!cand.length || (!swappable.length && !fromNew)) break;
    const pool = swappable.length ? swappable : chosen.map((it, i) => [it, i]).filter(([it]) => !isSentence(it));
    const [, ei] = pool.reduce((m, x) => (w(x[0]) < w(m[0]) ? x : m));
    const h = cand[useNew ? Math.floor(rnd() * cand.length) : weightedIndex(cand.map(w), rnd)];
    (useNew ? unseen : seen).splice((useNew ? unseen : seen).indexOf(h), 1);
    const out = chosen[ei]; chosen[ei] = h; if (useNew) isNew.add(h.id);
    if (isNew.has(out.id)) { isNew.delete(out.id); unseen.push(out); } else seen.push(out);
    sent++;
  }
  for (let i = chosen.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [chosen[i], chosen[j]] = [chosen[j], chosen[i]]; }
  const ids = chosen.map((it) => it.id);
  if (retry) { const lo = Math.ceil(count / 2); ids.splice(Math.min(ids.length, lo + Math.floor(rnd() * (count - lo))), 0, retry); }
  return { ids, tier: top + 1, stage: top, stages: D.stages, placement, quota, diff: D.d };
}
