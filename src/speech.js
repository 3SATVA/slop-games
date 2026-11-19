// Web Speech API wrapper: continuous, interim results, self-healing. Listens in Spanish (es-MX first, then fallbacks).
// - start()/ensure() should be called from user gestures when possible (Safari needs it).
// - auto-restarts on end with backoff; watchdog restarts if the recogniser silently dies.
// - "not-allowed" is only treated as a hard block when the Permissions API says so;
//   otherwise it usually means "restart outside a gesture was refused" -> wait for a tap.
const SR = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);

export class Voice {
  constructor(onText, onStatus) {
    this.supported = !!SR;
    this.onText = onText; this.onStatus = onStatus;
    this.wanted = false; this.running = false; this.starting = false;
    this.needsTap = false; this.blocked = false; this.paused = false;
    this.finals = [];
    this.lastActivity = 0; this.lastStartAt = 0; this.fails = 0; this.lastError = '';
    this.restartTimer = null;
    this.langs = ['es-MX', 'es-US', 'es-419', 'es-ES', 'es']; this.li = 0;
    if (!SR) { onStatus('unsupported'); return; }
    this._make();
    setInterval(() => this._watchdog(), 1500);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.ensure(); });
  }
  _make() {
    this.uttStart = null;
    if (this.rec) { const o = this.rec; o.onstart = o.onresult = o.onerror = o.onend = o.onaudiostart = o.onsoundstart = o.onspeechstart = null; try { o.abort(); } catch (_) {} }
    const r = (this.rec = new SR());
    this.running = false; this.starting = false;
    r.lang = this.langs[this.li]; r.continuous = true; r.interimResults = true; r.maxAlternatives = 3;
    const alive = () => { this.lastActivity = performance.now(); };
    r.onaudiostart = r.onsoundstart = r.onspeechstart = alive;
    r.onstart = () => {
      alive(); this.running = true; this.starting = false; this.needsTap = false; this.blocked = false;
      this.lastError = ''; this.onStatus('listening');
    };
    r.onresult = (e) => {
      alive(); this.fails = 0;
      if (this.paused) return; // don't hear our own speechSynthesis
      let interim = '';
      const now = performance.now();
      if (this.uttStart == null || now - this.uttStart > 8000) this.uttStart = now; // first words of this utterance (stale ones expire)
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        const alts = []; for (let j = 0; j < res.length; j++) alts.push(res[j].transcript);
        if (res.isFinal) this.finals.push(alts.join(' | '));
        else interim += ' ' + alts.join(' | ');
      }
      const last = e.results[e.results.length - 1];
      const display = (last && last[0] ? last[0].transcript : interim).trim();
      // interim results are matched immediately (no waiting for the final)
      this.onText(this.finals.join(' . ') + ' . ' + interim, display, { startedAt: this.uttStart, interim: !!interim.trim() });
      if (!interim.trim()) this.uttStart = null; // utterance finished
    };
    r.onerror = (e) => {
      alive();
      const err = e.error || 'unknown';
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
      alive(); this.running = false; this.starting = false;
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
    const delay = Math.min(5000, 200 * Math.pow(2, Math.min(this.fails, 5)));
    this.restartTimer = setTimeout(() => this._start(), delay);
  }
  _start() {
    if (!this.rec || this.running || this.starting || !this.wanted || this.paused) return;
    this.starting = true; this.lastStartAt = performance.now(); this.lastActivity = this.lastStartAt;
    try { this.rec.start(); }
    catch (err) {
      this.starting = false;
      if (err && err.name === 'InvalidStateError') { this.running = true; return; } // already running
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
  resume() { if (!this.supported || !this.paused) return; this.paused = false; this.finals = []; this.lastActivity = performance.now(); if (this.running || this.starting) this.onStatus('listening'); this.ensure(); }
  mark() { this.finals = []; this.uttStart = null; }
  get lang() { return this.langs[this.li]; }
}
