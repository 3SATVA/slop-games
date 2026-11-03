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

/** Pool of numbers for a level; ramps from small tables to all products. */
export function levelPool(level) {
  const maxF = Math.min(MAX_TABLE, 5 + level * 2); // L1: ≤7, L2: ≤9, L3: ≤11, L4+: ≤12
  const maxPairs = Math.min(4, level + 1);
  return allProducts().filter((n) => {
    const fp = factorPairs(n);
    return fp.length <= maxPairs && fp.some(([a, b]) => a >= MIN_TABLE && b <= maxF);
  });
}

export function pickLevelNumbers(level, count, rnd = Math.random) {
  const pool = levelPool(level);
  const out = [];
  let last = null;
  while (out.length < count) {
    const n = pool[Math.floor(rnd() * pool.length)];
    if (n === last && pool.length > 1) continue;
    out.push(n); last = n;
  }
  return out;
}
