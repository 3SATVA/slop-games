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
// Each difficulty is a band of tiers: new items come from `lo` upward, it opens at `start`, the first (placement)
// levels sample up to `place`, and it keeps unlocking harder tiers beyond as you learn. Stats are shared by item.
export const DIFFS = [
  { d: 1, key: 'ultra-easy', name: 'ULTRA EASY', lo: 0, start: 0, place: 0, blurb: 'Single words: animals, food, colors, numbers — la vaca, el cerdo' },
  { d: 2, key: 'easy', name: 'EASY', lo: 0, start: 1, place: 1, blurb: 'Basic words + first phrases: school, family, greetings' },
  { d: 3, key: 'medium', name: 'MEDIUM', lo: 1, start: 1, place: 3, blurb: 'Spanish 1: nouns, ser/estar, tener, present tense' },
  { d: 4, key: 'hard', name: 'HARD', lo: 3, start: 4, place: 6, blurb: 'Full sentences: verbs, gustar, stem-changers, reflexives' },
  { d: 5, key: 'ultra-hard', name: 'ULTRA HARD', lo: 7, start: 8, place: 10, blurb: 'Preterite vs imperfect, commands, pronouns, subjunctive' },
];
export const DEFAULT_DIFF = 3;
export const diffInfo = (d) => DIFFS.find((x) => x.d === +d) || DIFFS.find((x) => x.d === DEFAULT_DIFF);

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
  const items = allItems().filter((it) => it.tier >= D.lo); // this difficulty's band (and everything harder)
  const top = unlockedTier(stats, tier ?? D.start, D.start);
  const seenCount = items.filter((it) => stats[it.id] && stats[it.id].count).length;
  const placement = seenCount < LEARN.PLACEMENT_SEEN;
  const newTop = placement ? Math.max(top, Math.min(D.place, MAX_TIER)) : top;
  if (retry && (!itemById(retry) || itemById(retry).tier < D.lo)) retry = null;
  const seen = items.filter((it) => stats[it.id] && stats[it.id].count && it.id !== retry);
  const unseen = items.filter((it) => !(stats[it.id] && stats[it.id].count) && it.tier <= newTop && it.id !== retry);
  const w = (it) => itemWeight(it, stats[it.id], round);
  const chosen = []; const isNew = new Set();
  const slots = count - (retry ? 1 : 0);
  const pickNew = () => {
    if (!unseen.length) return false;
    let i;
    if (placement && newTop > D.lo) { // stratified across the band's first tiers: a quick check of what's already known
      const tiers = [...new Set(unseen.map((it) => it.tier))];
      const t = tiers[Math.floor(rnd() * tiers.length)];
      const pool = unseen.map((it, k) => [it, k]).filter(([it]) => it.tier === t);
      i = pool[Math.floor(rnd() * pool.length)][1];
    } else {
      i = weightedIndex(unseen.map((it) => (it.tier === top ? 3 : it.tier === top - 1 ? 1.5 : 1)), rnd);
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
  return { ids, tier: top, placement, quota, diff: D.d };
}
