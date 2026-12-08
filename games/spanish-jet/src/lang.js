// Spanish answer checking: normalisation, number words, answer patterns, tolerant-but-strict matcher. No DOM.
import { UNITS, TIERS } from './curriculum.js';

// ---------- Numbers → Spanish words (speech engines often write digits) ----------
const U = ['cero','uno','dos','tres','cuatro','cinco','seis','siete','ocho','nueve','diez','once','doce','trece','catorce','quince',
  'dieciséis','diecisiete','dieciocho','diecinueve','veinte','veintiuno','veintidós','veintitrés','veinticuatro','veinticinco',
  'veintiséis','veintisiete','veintiocho','veintinueve'];
const T = { 3: 'treinta', 4: 'cuarenta', 5: 'cincuenta', 6: 'sesenta', 7: 'setenta', 8: 'ochenta', 9: 'noventa' };
const C = { 1: 'ciento', 2: 'doscientos', 3: 'trescientos', 4: 'cuatrocientos', 5: 'quinientos', 6: 'seiscientos', 7: 'setecientos', 8: 'ochocientos', 9: 'novecientos' };
export function numToEs(n) {
  n = Math.floor(n);
  if (n < 30) return U[n];
  if (n < 100) return T[Math.floor(n / 10)] + (n % 10 ? ' y ' + U[n % 10] : '');
  if (n === 100) return 'cien';
  if (n < 1000) return C[Math.floor(n / 100)] + (n % 100 ? ' ' + numToEs(n % 100) : '');
  if (n < 1000000) {
    const k = Math.floor(n / 1000), r = n % 1000;
    return (k === 1 ? 'mil' : numToEs(k) + ' mil') + (r ? ' ' + numToEs(r) : '');
  }
  return String(n);
}
const hourEs = (h) => (h === 1 ? 'una' : h === 21 ? 'veintiuna' : numToEs(h));

// ---------- Normalisation ----------
/** Accent-free lowercase words with light phonetic folding, so homophones and typing without accents still match. */
export function foldWord(w) {
  return w.replace(/ch/g, '9').replace(/h/g, '').replace(/qu/g, 'k').replace(/c([ei])/g, 's$1').replace(/c/g, 'k')
    .replace(/z/g, 's').replace(/v/g, 'b').replace(/ll/g, 'y').replace(/9/g, 'ch');
}
export function stripAccents(s) { return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
export function fold(text) {
  let t = String(text || '').toLowerCase();
  t = t.replace(/(\d{1,2}):(\d{2})/g, (_, h, m) => ' ' + hourEs(+h) + (+m ? ' ' + numToEs(+m) : '') + ' ');
  t = t.replace(/(\d)[.,](\d{3})\b/g, '$1$2'); // 1,000 / 1.000
  t = t.replace(/\d+/g, (d) => ' ' + numToEs(+d) + ' ');
  t = stripAccents(t).replace(/[^a-z\s]/g, ' ');
  return t.split(/\s+/).filter(Boolean).map(foldWord).join(' ');
}

// ---------- Answer patterns ----------
// "[a|b c]" required choice, "(a|b)" optional, " / " whole alternatives. Returns a list of sequences.
function tokenize(src) {
  const out = [];
  for (const m of String(src).matchAll(/[\[\]()|]|[^\s\[\]()|]+/g)) {
    const s = m[0];
    if ('[]()|'.includes(s)) out.push(s);
    else { const w = s.toLowerCase().replace(/[¿?¡!,.;:"“”]/g, ''); if (w) out.push({ w }); }
  }
  return out;
}
function parseSeq(toks, pos, closer) {
  const seq = [];
  while (pos.i < toks.length) {
    const t = toks[pos.i];
    if (t === closer || t === '|') return seq;
    pos.i++;
    if (t === '[' || t === '(') {
      const close = t === '[' ? ']' : ')';
      const opts = [];
      for (;;) {
        opts.push(parseSeq(toks, pos, close));
        const nx = toks[pos.i++];
        if (nx !== '|') break; // ']' / ')' or end
      }
      seq.push({ alt: opts, opt: t === '(' });
    } else if (typeof t === 'object') seq.push(t);
  }
  return seq;
}
export function parsePattern(src) {
  return String(src).split(/\s+\/\s+/).map((a) => parseSeq(tokenize(a), { i: 0 }, null)).filter((s) => s.length);
}
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function compileSeq(seq) {
  return seq.map((n) => {
    if (n.w) return fold(n.w).split(' ').filter(Boolean).map((x) => esc(x) + ' ').join('');
    return '(?:' + n.alt.map(compileSeq).join('|') + ')' + (n.opt ? '?' : '');
  }).join('');
}

export const PRONOUNS = new Set(['yo', 'tú', 'él', 'ella', 'usted', 'nosotros', 'nosotras', 'ellos', 'ellas', 'ustedes', 'vosotros', 'vosotras']);
const ART = { el: 'un', la: 'una', los: 'unos', las: 'unas' };
const ALL_ART = ['el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas'];
const isPronounAlt = (n) => n.alt && n.alt.every((s) => s.length === 1 && s[0].w && PRONOUNS.has(s[0].w));

function seqWords(seq) { const o = []; for (const n of seq) { if (n.w) o.push(n.w); else if (!n.opt) o.push(...seqWords(n.alt[0])); } return o; }

/** Build a ready-to-match item from one curriculum line. */
export function makeItem(unit, tier, kind, en, es, idx) {
  const alts = parsePattern(es);
  const nounArts = [];
  for (const seq of alts) {
    if (kind === 'n' && seq[0] && seq[0].w && ART[seq[0].w]) {
      const a = seq[0].w; nounArts.push({ art: a, noun: seqWords(seq.slice(1)).join(' ') });
      seq[0] = { alt: [[{ w: a }], [{ w: ART[a] }]], opt: true, art: true };
    }
    if (kind === 's' && seq[0] && ((seq[0].w && PRONOUNS.has(seq[0].w)) || (isPronounAlt(seq[0]) && !seq[0].opt))) {
      seq[0] = seq[0].w ? { alt: [[seq[0]]], opt: true } : { ...seq[0], opt: true };
    }
  }
  const re = new RegExp('^ (?:' + alts.map(compileSeq).join('|') + ')$');
  // slots = the required parts of the first answer (what the progress boxes show)
  const slots = [];
  for (const n of alts[0]) {
    if (n.w) slots.push({ opts: [[n.w]] });
    else if (!n.opt) slots.push({ opts: n.alt.map(seqWords).filter((x) => x.length) });
  }
  for (const s of slots) s.fopts = s.opts.map((o) => o.map((w) => fold(w)).join(' ').split(' '));
  const first = es.split(/\s+\/\s+/)[0];
  const display = displayOf(first, kind, en);
  const alsoList = es.split(/\s+\/\s+/).slice(1).map((a) => displayOf(a, kind, en)).filter((d) => d.toLowerCase() !== display.toLowerCase());
  const nWords = Math.max(1, slots.reduce((a, s) => a + s.opts[0].length, 0));
  const goo = tier >= 8 ? 'past' : nWords >= 4 ? 'sentence' : nWords >= 2 ? 'phrase' : 'word';
  const id = unit + '.' + slug(en);
  const firstWord = alts.map((s) => s[0]).find((n) => n && n.w);
  return {
    id, unit, tier, kind, en, es, idx, alts, re, slots, display, also: [...new Set(alsoList)].slice(0, 3), nWords, goo,
    expected: expectedSecs(nWords), nounArts, startsNeg: alts.some((s) => s[0] && s[0].w && NEG.has(fold(s[0].w))),
    _first: firstWord && firstWord.w,
    optArt: alts.some((s) => s[0] && s[0].opt && s[0].alt.some((o) => o[0] && o[0].w && ALL_ART.includes(o[0].w))),
  };
}
export const expectedSecs = (nWords) => Math.min(8, 2.5 + 0.6 * (nWords - 1));
export function slug(s) { return stripAccents(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48); }
function displayOf(raw, kind, en = '') {
  let s = raw.trim();
  if (kind === 's') s = s.replace(/^([¿¡]?)\s*\([^)]*\)\s*/, '$1'); // drop a leading optional subject (Spanish drops it naturally)
  s = s.replace(/\[([^\]|]*)(\|[^\]]*)?\]/g, '$1').replace(/\(([^)|]*)(\|[^)]*)?\)/g, '$1');
  s = s.replace(/\s+/g, ' ').replace(/\s+([?!.,])/g, '$1').replace(/([¿¡])\s+/g, '$1').trim();
  const cap = kind === 's' || /^[¿¡]/.test(s) || (/^[A-Z]/.test(en) && en.split(/\s+/).length >= 3);
  if (cap) s = s.replace(/^([¿¡]?)(\p{L})/u, (_, p, c) => p + c.toUpperCase());
  if (kind === 's' && !/[?!.]$/.test(s)) s += '.';
  return s;
}

// ---------- Curriculum ----------
let _items = null;
export function allItems() {
  if (_items) return _items;
  _items = [];
  for (const [unit, tier, kind, , text] of UNITS) {
    let idx = 0;
    for (const line of text.split('\n')) {
      const m = line.match(/^(.+?)\s+=\s+(.+)$/); if (!m) continue;
      _items.push(makeItem(unit, tier, kind, m[1].trim(), m[2].trim(), idx++));
    }
  }
  return _items;
}
let _byId = null;
export const itemById = (id) => { if (!_byId) _byId = new Map(allItems().map((it) => [it.id, it])); return _byId.get(id); };
export const unitInfo = (u) => { const x = UNITS.find((r) => r[0] === u); return x && { unit: x[0], tier: x[1], kind: x[2], name: x[3] }; };
export const tierName = (t) => (TIERS.find((x) => x.tier === t) || {}).name || '';
export const MAX_TIER = Math.max(...TIERS.map((t) => t.tier));

// ---------- Matching ----------
export const NEG = new Set(['no', 'nunka', 'tampoko', 'ni', 'jamas']); // folded
const DET = new Set(['el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'mi', 'mis', 'tu', 'tus', 'su', 'sus', 'este', 'esta', 'estos', 'estas', 'ese', 'esa', 'esos', 'esas'].map(foldWord));
const MAX_EXTRA = 3; // words allowed AFTER the answer in one utterance (a trailing "sí", "eh", "¿no?")
const MAX_LEAD = 4; // words allowed BEFORE it (a false start like "mi mamá es… mi mamá está enojada", "a ver…")

/** Split recogniser text ("final . final . interim", alternatives joined with " | ") into candidate utterances. */
export function segments(text) {
  const pieces = String(text || '').split(/\s+\.\s+|\n/).map((p) => p.split('|').map((x) => x.trim()).filter(Boolean)).filter((p) => p.length);
  const raw = [];
  pieces.forEach((alts, i) => {
    raw.push(...alts);
    if (i > 0) raw.push(pieces[i - 1][0] + ' ' + alts[0]); // answer split across two results
  });
  const out = new Set();
  for (const r of raw) {
    const vs = [r];
    if (/(^|[^\d:$])1(?![\d:])/.test(r)) { vs.push(r.replace(/(^|[^\d:$])1(?![\d:])/g, '$1un'), r.replace(/(^|[^\d:$])1(?![\d:])/g, '$1una')); }
    for (const v of vs.slice()) if (/\$\s?\d/.test(v)) vs.push(v.replace(/\$\s?([\d.,]+)/g, '$1 dólares'), v.replace(/\$\s?([\d.,]+)/g, '$1 pesos'));
    for (const v of vs) { const f = fold(v); if (f) out.add(f); }
  }
  return [...out];
}

function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

// ---------- Accent-tolerant word matching ----------
// Heard words are "snapped" onto the item's own vocabulary when they sound close enough. Tolerance grows with word
// length; the grammatical ending (last vowel + a final -s/-n) must still match, so cansado≠cansada, hablo≠habla,
// gusta≠gustan, perro≠perros. Stem-change slips (quiero→quero, puedo→podo) are not forgiven either.
const VOWELS = 'aeiou';
/** Rough sound key on top of fold(): English spellings and accent slips collapse together. */
export function phon(w) {
  return w.replace(/ph/g, 'f').replace(/th/g, 't').replace(/sh/g, 's').replace(/ck/g, 'k').replace(/ee/g, 'i').replace(/ey(?=[aeiou])/g, 'i').replace(/[ae]y(?![aeiou])/g, 'e').replace(/ny/g, 'n').replace(/oo/g, 'u').replace(/ou/g, 'u')
    .replace(/w/g, 'u').replace(/g([ei])/g, 'j$1').replace(/x/g, 'ks').replace(/y$/, 'i').replace(/y(?=[^aeiou])/g, 'i')
    .replace(/(.)\1+/g, '$1');
}
const ending = (w) => { const m = w.match(/([aeiou])([sn]?)[^aeiou]*$/); return m ? m[1] + m[2] : ''; };
const tolerance = (n) => (n <= 3 ? 0 : n <= 7 ? 1 : 2);
const stemSlip = (h, v) => { // the classic learner errors on stem-changers: quiero→quero, duermo→dormo, puedo→podo
  if (!/ie|ue/.test(v)) return false;
  for (let k = 0; k < v.length - 1; k++) {
    const d = v.slice(k, k + 2); if (d !== 'ie' && d !== 'ue') continue;
    for (const r of [d[1], d === 'ie' ? 'e' : 'o', d === 'ie' ? 'i' : 'u']) if (v.slice(0, k) + r + v.slice(k + 2) === h) return true;
  }
  return false;
};
// Leniency for the current check: 0 = strict grammar (HARD, ULTRA HARD), 1 = MEDIUM, 2 = EASY / ULTRA EASY.
let LV = 0;
const SIMILAR = ['bpv', 'dt', 'kg', 'sz', 'mn', 'yi', 'ei', 'ou']; // sounds an accent (or the recogniser) mixes up
const near = (a, b) => a === b || SIMILAR.some((g) => g.includes(a) && g.includes(b));
/** Edit distance where swapping similar sounds (b/p/v, d/t, e/i, o/u…) only costs half. */
function soundDist(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : near(a[i - 1], b[j - 1]) ? 0.5 : 1));
  return d[a.length][b.length];
}
function soundsLike(h, v) {
  if (h === v) return true;
  const ph = phon(h), pv = phon(v);
  if (ph === pv) return true;
  if (LV >= 2) { // EASY levels: generous — endings, gender and stem changes don't matter, similar sounds count half
    const n = Math.min(ph.length, pv.length);
    if (n <= 1) return false;
    const tol = n <= 3 ? 0 : n <= 4 ? 0.5 : n <= 6 ? 1 : n <= 8 ? 1.5 : 2;
    if (!near(ph[0], pv[0]) && !(VOWELS.includes(ph[0]) && VOWELS.includes(pv[0])) && soundDist(ph, pv) > 0.5) return false;
    return soundDist(ph, pv) <= tol;
  }
  const tol = tolerance(Math.min(pv.length, ph.length));
  if (LV >= 1 && tol && stemSlip(h, v)) return lev(ph, pv) <= tol; // MEDIUM: quero for quiero is fine
  const endOk = LV >= 1 ? ending(ph).slice(1) === ending(pv).slice(1) : ending(ph) === ending(pv); // MEDIUM: o/a may differ, -s/-n must match
  if (!tol || !endOk || stemSlip(h, v) || Math.abs(ph.length - pv.length) > tol) return false;
  if (ph[0] !== pv[0] && !(VOWELS.includes(ph[0]) && VOWELS.includes(pv[0]))) return false; // same first sound
  return lev(ph, pv) <= tol;
}
// What a Spanish recogniser (or one switched to English) writes for short Spanish words said with an American accent.
const EN_ALIKE = {
  me: ['mi'], mee: ['mi'], may: ['me'], day: ['de'], des: ['de'], say: ['se'], sei: ['se'], lay: ['le'], tay: ['te'], te: ['te', 'tu'], tea: ['ti'],
  see: ['si'], si: ['si'], es: ['es'], ace: ['es'], ess: ['es'], ase: ['es'], key: ['ke'], kay: ['ke'], kei: ['ke'], ke: ['ke'],
  to: ['tu'], too: ['tu'], two: ['tu'], tue: ['tu'], sue: ['su'], sou: ['su'], soo: ['su'], own: ['un'], oon: ['un'], un: ['un'],
  and: ['en'], in: ['en'], an: ['en', 'un'], on: ['en', 'un'], el: ['el'], ell: ['el'], elle: ['el'], la: ['la'], law: ['la'], las: ['las'], loss: ['los'], lows: ['los'], lose: ['los'],
  joe: ['yo'], jo: ['yo'], yo: ['yo'], oh: ['o'], owe: ['o'], e: ['y', 'e'], ee: ['y'], i: ['y'], eye: ['ay', 'y'], mass: ['mas'], mas: ['mas'], moss: ['mas'],
  pour: ['por'], pore: ['por'], poor: ['por'], per: ['por'], sin: ['sin'], seen: ['sin'], con: ['kon'], cone: ['kon'], cohn: ['kon'], bien: ['bien'], be: ['bien'],
  no: ['no'], know: ['no'], noh: ['no'], not: ['no'], nada: ['nada'], ya: ['ya'], yah: ['ya'], muy: ['mui'], moy: ['mui'], mui: ['mui'], moo: ['mui'],
  ate: ['e'], ah: ['a'], uh: ['a'], are: ['a'], sole: ['sol'], soul: ['sol'], mar: ['mar'], tan: ['tan'], ton: ['tan'], dos: ['dos'], dose: ['dos'], does: ['dos'], tres: ['tres'], trace: ['tres'], tray: ['tres'],
  sea: ['se', 'si'], says: ['ses', 'seis'], sayce: ['seis'], dice: ['dies'], days: ['dies'], kwatro: ['kuatro'], cinco: ['sinko'], sink: ['sinko'],
};
const FILLERS = new Set(['e', 'ee', 'eee', 'em', 'emm', 'erm', 'um', 'umm', 'u', 'uu', 'm', 'mm', 'mmm', 'aa', 'aaa', 'ok', 'okay', 'okey', 'like', 'uhm']);
function vocab(item) {
  if (item._vocab) return item._vocab;
  const out = new Set();
  const walk = (seq) => { for (const n of seq) { if (n.w) fold(n.w).split(' ').forEach((x) => x && out.add(x)); else n.alt.forEach(walk); } };
  item.alts.forEach(walk);
  return (item._vocab = out);
}
let _known = null; // every word the curriculum uses: a heard real word (rosa, sopa) is only re-read as another when it's long
const known = () => _known || (_known = new Set(allItems().flatMap((it) => [...vocab(it)])));
function snapOne(h, V) {
  if (V.has(h)) return h;
  for (const m of EN_ALIKE[h] || []) if (V.has(m)) return m;
  let best = null, bd = 99;
  const real = known().has(h);
  // a heard REAL word (hermana, nuevo, rosa) only stands in for another when it's a near-identical sound or just a plural -s
  const realOk = (v) => (LV < 2 ? phon(h) === phon(v) || Math.min(h.length, v.length) >= 6 : soundDist(phon(h), phon(v)) <= 0.5 || h === v + 's' || v === h + 's');
  for (const v of V) if (soundsLike(h, v) && (!real || realOk(v))) { const d = soundDist(phon(h), phon(v)); if (d < bd) { bd = d; best = v; } else if (d === bd) best = null; }
  return best || h;
}
/** Heard words → the item's own words where they sound the same (fillers dropped, split words re-joined: "la piz", "and ojada"). */
function snapWords(item, w0) {
  const V = vocab(item);
  const w = w0.filter((x) => V.has(x) || !FILLERS.has(x) || (EN_ALIKE[x] || []).some((m) => V.has(m)));
  const out = [];
  for (let k = 0; k < w.length; k++) {
    const x = w[k];
    if (!V.has(x)) {
      let joined = null;
      for (const n of [3, 2]) {
        if (k + n > w.length || w.slice(k, k + n).some((y) => V.has(y))) continue; // never swallow a word that's already right ("el estudiante")
        const parts = w.slice(k, k + n);
        const j = parts.join('');
        const j2 = parts.map((y) => (EN_ALIKE[y] || [y])[0]).join(''); // "and ojada" → en+ojada
        if (j.length < 4) continue;
        const lv = LV; LV = 0; // joining split words: strict matching only
        const hit = [...V].find((v) => v.length >= 4 && (soundsLike(j, v) || soundsLike(j2, v))); LV = lv;
        if (hit) { joined = [hit, n]; break; }
      }
      if (joined) { out.push(joined[0]); k += joined[1] - 1; continue; }
    }
    out.push(snapOne(x, V));
  }
  return out;
}
function variants(item, seg) {
  const s2 = snapWords(item, seg.split(' ')).join(' ');
  return s2 && s2 !== seg ? [seg, s2] : [seg];
}
/** Do these words satisfy every required part of one accepted answer (any order)? */
function covers(seq, got) {
  return seq.every((n) => (n.w ? fold(n.w).split(' ').every((x) => !x || got.has(x)) : n.opt || n.alt.some((o) => covers(o, got))));
}

/**
 * Check an utterance (or typed text) against an item.
 * Returns { ok, slots: [{state:'got'|'close'|'miss', text}], note }.
 * ok only when one utterance contains the whole answer (any accepted variant), with at most a few words after it
 * and no negation right before it. Accents/punctuation/case never matter; grammar (endings, gender, word order) does.
 */
const EN_HINT = new Set(['the', 'and', 'is', 'it', 'you', 'what', 'this', 'that', 'of', 'to', 'back', 'are', 'was', 'have', 'okay', 'yeah', 'like', 'with']);
export function checkAnswer(item, text, prior, lenient = 0) {
  LV = lenient | 0;
  // the recogniser wrote English: be at least MEDIUM-lenient so sound-alikes can still map onto the Spanish words
  const ew = String(text || '').toLowerCase().split(/[^a-z]+/).filter(Boolean);
  if (LV < 1 && ew.length && ew.filter((x) => EN_HINT.has(x)).length / ew.length >= 0.3) LV = 1;
  const raw = segments(text);
  const segs = [];
  for (const seg of raw) for (const v of variants(item, seg)) if (!segs.includes(v)) segs.push(v);
  let ok = false;
  // 1) the whole answer in one utterance (word order checked)
  outer: for (const seg of segs) {
    const w = seg.split(' ');
    for (let i = 0; i < w.length && i <= MAX_LEAD; i++) {
      for (let j = w.length - 1; j >= i; j--) {
        if (w.length - 1 - j > MAX_EXTRA) break; // too many words after it: a guess list, not an answer
        if (!item.re.test(' ' + w.slice(i, j + 1).join(' ') + ' ')) continue;
        if (i > 0 && NEG.has(w[i - 1]) && !item.startsNeg) continue; // "no tengo hambre" ≠ "tengo hambre"
        if (LV < 1 && item.optArt && i > 0 && DET.has(w[i - 1]) && w[i - 1] !== w[i]) continue; // "el mochila" ≠ "mochila" (a stutter "la la mochila" is fine)
        ok = true; break outer;
      }
    }
  }
  // 2) fill-in: words collected from every utterance so far (any order, one at a time) — keeps partial progress
  const V = vocab(item);
  const got = new Set(prior || []);
  const maxLen = item.nWords + MAX_LEAD + MAX_EXTRA + 1;
  for (const seg of segs) {
    const w = seg.split(' ');
    if (w.length > maxLen) continue; // a long guess list fills nothing
    if (w.some((x) => NEG.has(x) && !V.has(x))) continue; // "no tengo hambre" never fills "tengo hambre"
    w.forEach((x, k) => {
      if (!V.has(x)) return;
      // nouns: a wrong article right before the noun ("el mochila") doesn't count
      if (LV < 1 && item.kind === 'n' && k > 0 && DET.has(w[k - 1]) && item.nounArts.some(({ art, noun }) => fold(noun) === x && ALL_ART.includes(w[k - 1]) && w[k - 1] !== art && w[k - 1] !== ART[art])) return;
      got.add(x);
    });
  }
  if (!ok && item.alts.some((seq) => covers(seq, got))) ok = true;
  const heard = got;
  const heardArr = [...new Set([...got, ...segs.join(' ').split(' ').filter(Boolean)])];
  const slots = item.slots.map((s) => {
    const hit = s.fopts.findIndex((o) => o.every((x) => heard.has(x)));
    if (ok || hit >= 0) return { state: 'got', text: s.opts[Math.max(0, hit)].join(' ') };
    const near = s.fopts.some((o) => o.some((x) => x.length >= 3 && heardArr.some((h) => h.length >= 3 && h.slice(0, 3) === x.slice(0, 3) && lev(h, x) <= 3)));
    return near ? { state: 'close', text: s.opts[0][0].slice(0, 3) + '…' } : { state: 'miss', text: '' };
  });
  let note = '';
  if (!ok && segs.length) {
    if (item.kind === 'n') {
      for (const { art, noun } of item.nounArts) {
        const fn = fold(noun); const okArts = new Set([art, ART[art]]);
        if (ALL_ART.some((a) => !okArts.has(a) && segs.some((s) => (' ' + s + ' ').includes(' ' + a + ' ' + fn + ' ')))) { note = 'article'; break; }
      }
    }
    if (!note && slots.length > 1 && slots.every((s) => s.state === 'got')) note = 'order';
    else if (!note && slots.some((s) => s.state === 'close')) note = 'ending';
  }
  return { ok, slots, note, got };
}
export const NOTES = {
  article: 'Almost! Check the article: el / la / los / las',
  order: 'All the words are there. Check the order and any extra words!',
  ending: 'Close! Check the endings (orange boxes).',
};
