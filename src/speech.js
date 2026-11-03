// Web Speech API wrapper: continuous, interim results, auto-restart.
export class Voice {
  constructor(onText, onStatus) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    this.supported = !!SR;
    this.onText = onText; this.onStatus = onStatus;
    this.wanted = false; this.denied = false; this.running = false;
    this.finals = []; // final transcripts since the current mark
    if (!SR) return;
    const r = (this.rec = new SR());
    r.lang = 'en-US'; r.continuous = true; r.interimResults = true; r.maxAlternatives = 3;
    r.onstart = () => { this.running = true; this.onStatus('listening'); };
    r.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        // join alternatives so the parser can find a pair in any of them
        const alts = []; for (let j = 0; j < res.length; j++) alts.push(res[j].transcript);
        if (res.isFinal) this.finals.push(alts.join(' | '));
        else interim += ' ' + alts.join(' | ');
      }
      this.onText(this.finals.join(' . ') + ' . ' + interim, res0(e, interim));
    };
    r.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        this.denied = true; this.wanted = false; this.onStatus('denied');
      } else if (e.error !== 'no-speech' && e.error !== 'aborted') this.onStatus('error:' + e.error);
    };
    r.onend = () => {
      this.running = false;
      if (this.wanted) setTimeout(() => this._start(), 150);
      else if (!this.denied) this.onStatus('off');
    };
    function res0(e, interim) { // display text: latest phrase
      const last = e.results[e.results.length - 1];
      return (last && last[0] ? last[0].transcript : interim).trim();
    }
  }
  _start() { if (!this.rec || this.running) return; try { this.rec.start(); } catch (_) { /* already started */ } }
  start() { if (!this.supported || this.denied) return false; this.wanted = true; this._start(); return true; }
  stop() { this.wanted = false; try { this.rec && this.rec.stop(); } catch (_) {} }
  /** Forget everything heard so far (call when a new goo ball grabs you). */
  mark() { this.finals = []; }
}
