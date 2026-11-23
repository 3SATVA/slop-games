// Web Speech API wrapper: continuous, interim results, self-healing. Listens in Spanish (es-MX first, then fallbacks).
// - start()/ensure() should be called from user gestures when possible (Safari needs it).
// - every result event rebuilds the transcript from result 0 and only words since mark() are matched (iOS-safe).
// - auto-restarts on end with backoff; watchdog restarts if the recogniser silently dies.
// - "not-allowed" is only treated as a hard block when the Permissions API says so;
//   otherwise it usually means "restart outside a gesture was refused" -> wait for a tap.
const SR = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
export const IS_IOS = typeof navigator !== 'undefined' && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

// ---------- Transcript assembly (pure; unit-tested) ----------
// iOS Safari quirks this handles: results that never become final, the whole session's speech accumulating in
// e.results (resultIndex stays 0), results that repeat earlier text cumulatively, and earlier words being revised.
// Chrome: normal final + interim results. Either way we track "words heard since mark()" (the current target).
const norm = (w) => String(w).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ]/g, '');
const words = (s) => String(s || '').split(/\s+/).filter(Boolean);
function commonPrefix(a, b) { let i = 0; while (i < a.length && i < b.length && norm(a[i]) === norm(b[i])) i++; return i; }
export const GAP_MS = 1300; // a pause this long between words starts a new utterance

const EN_WORDS = new Set(['the', 'and', 'is', 'it', 'you', 'what', 'this', 'that', 'my', 'with', 'of', 'to', 'back', 'are', 'was', 'have', 'i\'m', 'okay', 'yeah', 'just', 'like']);
/** Does this text look like the recogniser switched to English? */
export const looksEnglish = (t) => { const w = String(t).toLowerCase().split(/[^a-z']+/).filter(Boolean); return w.length > 0 && w.filter((x) => EN_WORDS.has(x)).length / w.length >= 0.3; };

export class Transcript {
  constructor() { this.begin(0); }
  /** New recogniser session (results restart from empty). */
  begin(now = 0) { this.words = []; this.stamps = []; this.base = 0; this.baseWords = []; this.lastAlts = []; this.lastStart = 0; this.markedAt = now; }
  /** New target: only words heard after this count. */
  mark(now = 0) { this.base = this.words.length; this.baseWords = this.words.slice(); this.markedAt = now; }
  /** Find where the pre-mark() words end after the recogniser rewrote some of them: look for their last few words. */
  _realign(all) {
    const A = all.map(norm), B = this.baseWords.map(norm);
    for (let k = Math.min(4, B.length); k >= 2; k--) {
      const tail = B.slice(-k).join(' ');
      for (let i = Math.min(A.length, this.base + 6) - k; i >= Math.max(0, this.base - 8); i--) if (A.slice(i, i + k).join(' ') === tail) return i + k;
    }
    if (!commonPrefix(this.baseWords, all)) return 0; // nothing in common: the recogniser started its results over
    return Math.min(this.base, all.length); // can't tell: assume the word count is unchanged
  }
  /**
   * results: [{ alts: [string, ...], isFinal }] — the FULL e.results list, from index 0.
   * Returns { text, display, startedAt, fresh } where text is "utt . utt . whole | alt | alt" for the matcher.
   */
  update(results, now = 0) {
    const all = []; let lastStart = 0; let lastAlts = [];
    for (const r of results) {
      const top = (r.alts && r.alts[0]) || '';
      const w = words(top);
      if (!w.length) continue;
      const curN = all.map(norm).join(' '), topN = w.map(norm).join(' ');
      if (curN && (topN === curN || topN.startsWith(curN + ' '))) { all.length = 0; lastStart = 0; } // cumulative repeat: replace
      lastStart = all.length; lastAlts = (r.alts || []).slice(1);
      all.push(...w);
    }
    const p = commonPrefix(this.words, all);
    this.stamps = this.stamps.slice(0, p).concat(all.slice(p).map(() => now));
    this.words = all; this.lastAlts = lastAlts; this.lastStart = lastStart;
    // where does the current target's speech begin?
    if (all.length < this.base && commonPrefix(this.baseWords, all) < Math.min(2, all.length)) { this.base = 0; this.baseWords = []; } // recogniser reset its results
    let start = this.base;
    if (commonPrefix(this.baseWords, all) < this.base) start = this._realign(all); // iOS revised words from before mark()
    const fresh = all.slice(start); const fs = this.stamps.slice(start);
    // split into utterances at pauses
    const utts = []; let cur = [];
    fresh.forEach((w, i) => { if (cur.length && fs[i] - fs[i - 1] >= GAP_MS) { utts.push(cur); cur = []; } cur.push(w); });
    if (cur.length) utts.push(cur);
    const pieces = utts.map((u) => u.join(' '));
    const whole = fresh.join(' ');
    // alternatives of the last result, minus any part of it that belongs to an older target
    const skip = Math.max(0, start - lastStart);
    const alts = lastAlts.map((a) => words(a).slice(skip).join(' ')).filter(Boolean);
    const seen = new Set(); const parts = [];
    for (const x of [...pieces, [whole, ...alts].join(' | ')]) if (x && !seen.has(x)) { seen.add(x); parts.push(x); }
    return {
      text: parts.join(' . '),
      display: fresh.slice(-14).join(' '),
      startedAt: fs.length ? fs[fs.length - (utts.length ? utts[utts.length - 1].length : 1)] : null,
      fresh: fresh.length,
    };
  }
}


export class Voice {
  constructor(onText, onStatus) {
    this.supported = !!SR;
    this.onText = onText; this.onStatus = onStatus;
    this.wanted = false; this.running = false; this.starting = false;
    this.needsTap = false; this.blocked = false; this.paused = false;
    this.tx = new Transcript(); this.onDebug = null; this.events = 0;
    this.lastActivity = 0; this.lastStartAt = 0; this.fails = 0; this.lastError = '';
    this.restartTimer = null; this.busyTries = 0; this.englishHits = 0;
    this.langs = ['es-MX', 'es-US', 'es-419', 'es-ES', 'es']; this.li = 0;
    this.singleShot = IS_IOS || (typeof location !== 'undefined' && /[?&]single=1\b/.test(location.search));
    if (!SR) { onStatus('unsupported'); return; }
    this._make();
    setInterval(() => this._watchdog(), 1500);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.ensure(); });
  }
  _dbg(o) { if (this.onDebug) try { this.onDebug(o); } catch (_) {} }
  _make() {
    this.tx.begin(now());
    if (this.rec) { const o = this.rec; o.onstart = o.onresult = o.onerror = o.onend = o.onaudiostart = o.onsoundstart = o.onspeechstart = null; try { o.abort(); } catch (_) {} }
    const r = (this.rec = new SR());
    this.running = false; this.starting = false;
    r.lang = this.langs[this.li];
    // iOS: short single-utterance sessions restarted right away are far more reliable than one long continuous session
    // (continuous sessions on iOS clog, never finalise and silently go deaf). Elsewhere: continuous.
    r.continuous = !this.singleShot; r.interimResults = true; r.maxAlternatives = 5;
    const alive = () => { this.lastActivity = performance.now(); };
    r.onaudiostart = r.onsoundstart = r.onspeechstart = alive;
    r.onstart = () => {
      this.busyTries = 0; alive(); this.tx.begin(now()); this._dbg({ kind: 'start', lang: r.lang }); this.running = true; this.starting = false; this.needsTap = false; this.blocked = false;
      this.lastError = ''; this.onStatus('listening');
    };
    r.onresult = (e) => {
      alive(); this.fails = 0; this.events++;
      // Always rebuild from result 0: iOS keeps the whole session in e.results and rarely marks anything final.
      const list = [];
      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i]; const alts = [];
        for (let j = 0; j < res.length; j++) if (res[j] && res[j].transcript) alts.push(res[j].transcript);
        list.push({ alts, isFinal: !!res.isFinal });
      }
      const out = this.tx.update(list, now());
      this._dbg({ kind: 'result', paused: this.paused, idx: e.resultIndex, raw: list.map((x) => (x.isFinal ? 'F:' : 'i:') + x.alts.join(' | ')), out });
      if (this.paused) return; // don't hear our own speechSynthesis (resume() re-marks, so this text is never matched)
      if (!out.fresh) return;
      // English-looking text in single-shot mode: alternate es-MX ↔ es-US for the next sessions (some iPhones do better with one)
      if (looksEnglish(out.display)) { if (++this.englishHits >= 2 && this.singleShot && this.li <= 1) { this.li = 1 - this.li; this.englishHits = 0; try { r.lang = this.langs[this.li]; } catch (_) {} this._dbg({ kind: 'lang', lang: this.langs[this.li] }); } }
      else this.englishHits = 0;
      this.onText(out.text, out.display, { startedAt: out.startedAt, interim: !list.length || !list[list.length - 1].isFinal });
    };
    r.onerror = (e) => {
      alive();
      const err = e.error || 'unknown';
      this._dbg({ kind: 'error', err });
      if (err === 'no-speech' || err === 'aborted') return; // normal; onend restarts
      if (err === 'language-not-supported' && this.li < this.langs.length - 1) { // try the next Spanish variant
        this.li++; clearTimeout(this.restartTimer); this.restartTimer = setTimeout(() => { this._make(); this._start(); }, 50); return;
      }
      this.lastError = err; this.fails++;
      if (err === 'not-allowed' || err === 'service-not-allowed') {
        this._checkPermission().then((state) => {
          if (state === 'denied') { this.blocked = true; this.wanted = false; this.onStatus('blocked', err); }
          else { this.needsTap = true; this.onStatus('needs-tap', err); }
        });
      } else this.onStatus('error', err);
    };
    r.onend = () => {
      alive(); this._dbg({ kind: 'end' }); this.running = false; this.starting = false;
      if (this.wanted && !this.blocked && !this.needsTap && !this.paused) this._scheduleRestart();
      else if (this.paused) this.onStatus('paused');
      else if (!this.blocked && !this.needsTap) this.onStatus('off');
    };
  }
  async _checkPermission() {
    try { const p = await navigator.permissions.query({ name: 'microphone' }); return p.state; } catch (_) { return 'unknown'; }
  }
  _scheduleRestart() {
    clearTimeout(this.restartTimer);
    // back off on repeated failures (network/audio-capture loops), max 5s
    const delay = this.fails ? Math.min(5000, 200 * Math.pow(2, Math.min(this.fails, 5))) : this.singleShot ? 60 : 150; // re-arm fast
    this.restartTimer = setTimeout(() => this._start(), delay);
  }
  _start() {
    if (!this.rec || this.running || this.starting || !this.wanted || this.paused) return;
    this.starting = true; this.lastStartAt = performance.now(); this.lastActivity = this.lastStartAt;
    try { this.rec.start(); }
    catch (err) {
      this.starting = false;
      if (err && err.name === 'InvalidStateError') { // usually: the last session hasn't finished ending yet (iOS) -> try again shortly
        if (++this.busyTries > 3) { this.running = true; this.busyTries = 0; return; } // really already running
        clearTimeout(this.restartTimer); this.restartTimer = setTimeout(() => this._start(), 250); return;
      }
      this.lastError = (err && err.message) || String(err); this.onStatus('error', this.lastError);
    }
  }
  _watchdog() {
    if (!this.wanted || this.blocked || this.needsTap || this.paused || document.hidden) return;
    const now = performance.now();
    if (this.starting && now - this.lastStartAt > 4000) { this._make(); this._start(); return; } // start() never fired onstart
    if (!this.running && !this.starting && now - this.lastActivity > 3000) { this._start(); return; }
    // running but totally silent for a long time: Chrome/Safari sometimes go deaf -> recycle
    if (this.running && now - this.lastActivity > 45000) { try { this.rec.abort(); } catch (_) { this._make(); this._start(); } }
  }
  /** Begin listening. Call from a user gesture. */
  start() { if (!this.supported) return false; this.wanted = true; this.blocked = false; this.needsTap = false; this._start(); return true; }
  /** Make sure we're listening (cheap; safe to call often, e.g. on each new goo ball / overlay close). */
  ensure() { if (!this.supported || !this.wanted) return; if (this.blocked || this.needsTap) return; if (!this.running && !this.starting) this._start(); }
  /** Hard restart from a user gesture (mic button): fresh recogniser, start synchronously. */
  restart() {
    if (!this.supported) return false;
    this.paused = false; this.wanted = true; this.blocked = false; this.needsTap = false; this.fails = 0;
    clearTimeout(this.restartTimer);
    this._make(); this._start(); return true;
  }
  stop() { this.wanted = false; clearTimeout(this.restartTimer); try { this.rec && this.rec.stop(); } catch (_) {} }
  /** Temporarily stop listening (e.g. while the game speaks). */
  pause() { if (!this.supported || this.paused) return; this.paused = true; clearTimeout(this.restartTimer); try { this.rec && this.rec.abort(); } catch (_) {} this.onStatus('paused'); }
  resume() { if (!this.supported || !this.paused) return; this.paused = false; this.tx.mark(now()); this.lastActivity = performance.now(); if (this.running || this.starting) this.onStatus('listening'); this.ensure(); }
  /** New target: forget everything heard so far (only words spoken after this are matched). */
  mark() { this.tx.mark(now()); this._dbg({ kind: 'mark' }); }
  get lang() { return this.langs[this.li]; }
}
