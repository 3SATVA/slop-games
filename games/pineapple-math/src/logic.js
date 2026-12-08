// Pure game logic: factor pairs, number pool, speech parsing. No DOM.

export const MIN_TABLE = 3;
export const MAX_TABLE = 12;
export const MIN_FACTOR = 2; // smallest factor accepted as an answer (1×n never counts)

/** All unique products a×b with 3 ≤ a ≤ b ≤ 12, sorted ascending. */
export function allProducts() {
  const s = new Set();
  for (let a = MIN_TABLE; a <= MAX_TABLE; a++)
    for (let b = a; b <= MAX_TABLE; b++) s.add(a * b);
  return [...s].sort((x, y) => x - y);
}

/** Unordered factor pairs [a,b] with 2 ≤ a ≤ b ≤ 12 and a×b = n. */
export function factorPairs(n) {
  const out = [];
  for (let a = MIN_FACTOR; a <= MAX_TABLE; a++) {
    if (n % a) continue;
    const b = n / a;
    if (b < a) break;
    if (b <= MAX_TABLE) out.push([a, b]);
  }
  return out;
}

export const pairKey = (a, b) => (a <= b ? `${a}x${b}` : `${b}x${a}`);

// ---------- Speech parsing ----------
const WORDS = {
  zero: 0, oh: 0,
  one: 1, won: 1,
  two: 2, to: 2, too: 2, tu: 2,
  three: 3, tree: 3, free: 3, thee: 3,
  four: 4, for: 4, fore: 4, fur: 4,
  five: 5, fife: 5, hive: 5,
  six: 6, sicks: 6, sic: 6, sick: 6, sex: 6,
  seven: 7,
  eight: 8, ate: 8, ait: 8,
  nine: 9, nein: 9, nigh: 9,
  ten: 10, tin: 10,
  eleven: 11,
  twelve: 12, twelfth: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19,
};
const TENS = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const PLURALS = {
  twos: 2, threes: 3, trees: 3, fours: 4, fives: 5, sixes: 6, sevens: 7,
  eights: 8, nines: 9, tens: 10, elevens: 11, twelves: 12,
};
const CONNECTORS = new Set([
  'times', 'time', 'x', 'ex', 'by', 'and', 'n', 'multiplied', 'multiply', 'into',
  'star', 'dimes', 'tines', 'thames', 'tim', 'tons', 'with', 'plus', 'of', 'groups',
]);

/** Turn free text into a list of tokens: {v:number, plural:bool, gap:number words since previous number}. */
export function tokenize(text) {
  let t = String(text || '').toLowerCase();
  t = t.replace(/[|.;!?]+/g, ' qbrk ');
  t = t.replace(/[×✕✖*]/g, ' x ');
  t = t.replace(/(\d)\s*x\s*(\d)/g, '$1 x $2'); // "8x3"
  t = t.replace(/(\d)([a-z])/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2');
  t = t.replace(/[^a-z0-9\s'-]/g, ' ').replace(/-/g, ' ').replace(/'/g, '');
  const words = t.split(/\s+/).filter(Boolean);
  const nums = [];
  let gap = 0;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    let v = null, plural = false;
    if (/^\d+$/.test(w)) v = parseInt(w, 10);
    else if (w in WORDS) v = WORDS[w];
    else if (w in PLURALS) { v = PLURALS[w]; plural = true; }
    else if (w in TENS) {
      v = TENS[w];
      const nx = words[i + 1];
      if (nx && nx in WORDS && WORDS[nx] >= 1 && WORDS[nx] <= 9 && !CONNECTORS.has(nx) && !['to', 'too', 'for', 'won'].includes(nx)) { v += WORDS[nx]; i++; }
    } else if (w === 'hundred' && nums.length) { nums[nums.length - 1].v *= 100; continue; }
    if (w === 'qbrk') { gap += 3; continue; }
    if (v === null) { if (!CONNECTORS.has(w)) gap++; continue; }
    // "to"/"for"/"won" are only numbers when next to a connector or another number;
    // keep them, product check filters out noise.
    nums.push({ v, plural, gap });
    gap = 0;
  }
  return nums;
}

/**
 * Extract candidate multiplication pairs from text.
 * If `target` is given, only pairs whose product is target are returned (deduped, as [a,b] a≤b).
 * Handles "8 times 3", "8x3", "three eights", "6 and 4", run-together digits like "83" when target given.
 */
export function parsePairs(text, target) {
  const toks = tokenize(text);
  const cands = [];
  for (let i = 0; i < toks.length - 1; i++) {
    if (toks[i + 1].gap > 2) continue; // too far apart to be one answer
    cands.push([toks[i].v, toks[i + 1].v]);
  }
  if (target != null) {
    // Speech engines sometimes glue "eight three" into "83" — split 2–3 digit numbers.
    for (const tk of toks) {
      const s = String(tk.v);
      if (tk.v === target) continue;
      for (let k = 1; k < s.length; k++) {
        const a = +s.slice(0, k), b = +s.slice(k);
        if (s[k] !== '0') cands.push([a, b]);
      }
    }
  }
  const seen = new Set();
  const out = [];
  for (const [a, b] of cands) {
    if (a < MIN_FACTOR || b < MIN_FACTOR || a > MAX_TABLE || b > MAX_TABLE) continue;
    if (target != null && a * b !== target) continue;
    const k = pairKey(a, b);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(a <= b ? [a, b] : [b, a]);
  }
  return out;
}

// ---------- Difficulty ----------
export const GOO_TIERS = [
  { pairs: 1, name: 'blue', fill: '#3fa9ff', dark: '#1769c2', r: 34 },
  { pairs: 2, name: 'green', fill: '#5fdc5a', dark: '#2a9a2c', r: 42 },
  { pairs: 3, name: 'orange', fill: '#ff9a2e', dark: '#d0600a', r: 50 },
  { pairs: 4, name: 'purple', fill: '#b25cff', dark: '#6f22c4', r: 58 },
];
export const tierFor = (nPairs) => GOO_TIERS[Math.min(nPairs, 4) - 1];

// ---------- Adaptive number selection ----------
export const LEARN = {
  FAST: 2.0,          // seconds: a solve under this counts as "fast"
  MASTER_STREAK: 3,   // mastered = last 3 attempts all solved fast
  HIST: 5,            // attempts of history kept per number
  NEW_PER_LEVEL: 3,   // unseen numbers introduced per level (more only if there aren't enough seen ones)
  MIN_HARD: 4,        // at least this many "harder" numbers per level, even on level 1
  MASTER_IV: 2,       // rounds before a mastered number is due again; doubles per fast re-confirm (cap 64)
  FLOOR: 0.05,        // weight floor (fraction of base) — nothing is ever excluded
  FAIL_TIME: 10,      // a miss counts like this many seconds in the time average
};
/** "Harder" numbers: more than one way to make them, or bigger than 36 (7+ tables). */
export const isHard = (n) => n > 36 || factorPairs(n).length >= 2;

const blank = () => ({ sum: 0, count: 0, fails: 0, solved: 0, hist: [], streak: 0, last: 0 });
/** Apply one attempt to a stats entry (mutates + returns it). a = [secs, ok(0/1), round, ts]. */
export function applyAttempt(e, secs, ok, round = 0, ts = Date.now()) {
  e = e || blank();
  if (e.solved == null) e.solved = e.count - (e.fails || 0);
  e.sum = +((e.sum || 0) + secs).toFixed(2); e.count = (e.count || 0) + 1;
  if (ok) e.solved++; else e.fails = (e.fails || 0) + 1;
  const h = (e.hist || []).concat([[+(+secs).toFixed(2), ok ? 1 : 0, round, ts]]).sort((x, y) => x[3] - y[3]);
  e.hist = h.slice(-LEARN.HIST);
  e.streak = ok && secs < LEARN.FAST ? (e.streak || 0) + 1 : 0;
  e.last = Math.max(e.last || 0, round);
  return e;
}
export function isMastered(e) {
  const h = (e && e.hist) || [];
  if (h.length < LEARN.MASTER_STREAK) return false;
  return h.slice(-LEARN.MASTER_STREAK).every(([t, ok]) => ok && t < LEARN.FAST);
}
/** Recency-weighted time (EWMA over history; misses count as FAIL_TIME). */
export function ewmaTime(e) {
  const h = (e && e.hist) || [];
  if (!h.length) return e && e.count ? e.sum / e.count : null;
  let v = null;
  for (const [t, ok] of h) { const x = ok ? t : Math.max(t, LEARN.FAIL_TIME); v = v == null ? x : 0.5 * v + 0.5 * x; }
  return v;
}
/** Selection weight for a number (always > 0). round = current global round counter. */
export function numberWeight(n, e, round) {
  const F = LEARN.FLOOR;
  if (!e || !e.count) return 1;                      // unseen (introduced via the new-number quota)
  if (!e.solved) return 8;                           // tried but never solved (black tile): highest
  if (isMastered(e)) {
    const iv = Math.min(64, LEARN.MASTER_IV * 2 ** Math.max(0, (e.streak || LEARN.MASTER_STREAK) - LEARN.MASTER_STREAK));
    const ratio = Math.max(0, round - (e.last || 0)) / iv;
    return Math.max(F, Math.min(1.5, F + 0.3 * (ratio - 1)));  // floor until due, then grows the longer it's overdue
  }
  const h = e.hist || [];
  let w = 0.6 + (ewmaTime(e) || 0) / 1.5;            // slower → higher
  if (h.length && !h[h.length - 1][1]) w += 2;       // missed last time
  return Math.max(F, Math.min(8, w));
}
function weightedPick(items, wfn, rnd) {
  const ws = items.map(wfn); const tot = ws.reduce((a, b) => a + b, 0);
  let r = rnd() * tot;
  for (let i = 0; i < items.length; i++) { r -= ws[i]; if (r <= 0) return i; }
  return items.length - 1;
}
/**
 * Pick the numbers for one level.
 * stats: {n: entry}, round: global round counter, retry: a number missed last try (gets a slot in the second half).
 */
export function pickLevelNumbers({ stats = {}, round = 0, count = 10, retry = null, rnd = Math.random } = {}) {
  const P = allProducts();
  const w = (n) => numberWeight(n, stats[n], round);
  const seen = P.filter((n) => stats[n] && stats[n].count && n !== retry);
  const unseen = P.filter((n) => !(stats[n] && stats[n].count) && n !== retry);
  const chosen = [];
  const take = (pool, i) => chosen.push(pool.splice(i, 1)[0]);
  const slots = count - (retry != null ? 1 : 0);
  // 1) introduce a few new numbers (more if there aren't enough seen ones yet)
  let nNew = Math.min(unseen.length, Math.max(LEARN.NEW_PER_LEVEL, slots - seen.length));
  while (nNew-- > 0 && chosen.length < slots) take(unseen, Math.floor(rnd() * unseen.length));
  // 2) fill from seen numbers by weight (without replacement)
  while (chosen.length < slots && seen.length) take(seen, weightedPick(seen, w, rnd));
  while (chosen.length < slots && unseen.length) take(unseen, Math.floor(rnd() * unseen.length));
  // 3) guarantee a mix of harder numbers
  const rest = seen.concat(unseen);
  let hard = chosen.filter(isHard).length + (retry != null && isHard(retry) ? 1 : 0);
  while (hard < LEARN.MIN_HARD) {
    const hp = rest.filter(isHard); if (!hp.length) break;
    const easy = chosen.map((n, i) => [n, i]).filter(([n]) => !isHard(n));
    if (!easy.length) break;
    const [, ei] = easy.reduce((m, x) => (w(x[0]) < w(m[0]) ? x : m)); // swap out the lowest-priority easy one
    const h = hp[weightedPick(hp, w, rnd)];
    rest.splice(rest.indexOf(h), 1); rest.push(chosen[ei]); chosen[ei] = h; hard++;
  }
  // 4) shuffle; the retry goes somewhere in the second half
  for (let i = chosen.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [chosen[i], chosen[j]] = [chosen[j], chosen[i]]; }
  if (retry != null) { const lo = Math.ceil(count / 2); chosen.splice(lo + Math.floor(rnd() * (count - lo)), 0, retry); }
  return chosen;
}
