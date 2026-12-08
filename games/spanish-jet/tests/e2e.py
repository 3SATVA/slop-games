# End-to-end test with a fake microphone (scripted SpeechRecognition) and a fake stats server (no real online stats touched).
# Usage: python3 tests/e2e.py [base_url] [shots_dir]
import json, sys, time
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/index.html'
SHOTS = sys.argv[2] if len(sys.argv) > 2 else '/workspace/spanish-jet/shots'

FAKE_SR = r"""
(() => {
  window.__srLangs = []; window.__srInst = null;
  class FakeSR {
    constructor() { this.lang = ''; this.continuous = false; this.interimResults = false; this.maxAlternatives = 1; this._res = []; window.__srInst = this; }
    start() { window.__srLangs.push(this.lang); this._on = true; this._res = []; // a new session starts with no results (like real browsers)
      setTimeout(() => { this.onstart && this.onstart(); this.onaudiostart && this.onaudiostart(); }, 10); }
    stop() { this._on = false; setTimeout(() => this.onend && this.onend(), 10); }
    abort() { this._on = false; setTimeout(() => this.onend && this.onend(), 10); }
  }
  window.SpeechRecognition = FakeSR; window.webkitSpeechRecognition = FakeSR;
  // say(text, final): appends a result like Chrome does (interim results replace the last non-final one)
  window.__say = (text, final = true) => {
    const r = window.__srInst; if (!r || !r._on) return false;
    const res = [{ transcript: text, confidence: 0.9 }]; res.isFinal = final;
    if (r._res.length && !r._res[r._res.length - 1].isFinal) r._res.pop();
    r._res.push(res);
    const idx = r._res.length - 1;
    r.onresult && r.onresult({ resultIndex: idx, results: r._res });
    if (final && !r.continuous) { r._on = false; setTimeout(() => r.onend && r.onend(), 30); } // single-shot session ends after a final result
    return true;
  };
  // sayIOS(text): how iOS Safari reports speech — ONE result holding the whole session so far, never final, resultIndex 0
  window.__iosText = '';
  window.__sayIOS = (text) => {
    const r = window.__srInst; if (!r || !r._on) return false;
    window.__iosText = (window.__iosText ? window.__iosText + ' ' : '') + text;
    const res = [{ transcript: window.__iosText, confidence: 0 }]; res.isFinal = false;
    r._res = [res]; r.onresult && r.onresult({ resultIndex: 0, results: r._res });
    return true;
  };
  // silent TTS that finishes quickly
  try {
    const ss = window.speechSynthesis;
    window.__spoken = [];
    ss.speak = (u) => { window.__spoken.push({ text: u.text, lang: u.lang }); setTimeout(() => u.onend && u.onend(), 1500); }; // ~a short Spanish phrase
  } catch (e) {}
})();
"""

SERVER = {}
def fake_server(route):
    # in-memory stand-in for the spanish_jet_sync RPC (same merge rules); never touches the real database
    body = json.loads(route.request.post_data or '{}')
    db = SERVER.setdefault('row', {'stats': {}, 'best': {}, 'batches': [], 'rounds': 0, 'maxLevel': 1, 'tier': 1})
    batch = body.get('p_batch')
    if batch is None or batch not in db['batches']:
        for k, d in (body.get('p_delta') or {}).items():
            cur = db['stats'].get(k) or {'sum': 0, 'count': 0, 'fails': 0, 'solved': 0, 'hist': [], 'streak': 0, 'last': 0}
            att = d.get('a') or d.get('hist') or []
            if 'f' not in cur:
                if d.get('a') is None and 'f' in d: cur['f'] = d['f']; cur['r0'] = d.get('r0', 0)
                elif cur['count'] == 0 and att: cur['f'] = att[0][1]; cur['r0'] = att[0][2]
            for a in att:
                cur['hist'].append(a); cur['streak'] = cur['streak'] + 1 if a[1] == 1 else 0; cur['last'] = max(cur['last'], a[2])
            if d.get('a') is None and isinstance(d.get('streak'), int): cur['streak'] = max(cur['streak'], d['streak'])
            cur['hist'] = sorted(cur['hist'], key=lambda h: h[3])[-5:]
            cur['sum'] = round(cur['sum'] + d.get('sum', 0), 2); cur['count'] += d.get('count', 0); cur['fails'] += d.get('fails', 0); cur['solved'] += d.get('solved', 0)
            db['stats'][k] = cur
        if batch: db['batches'].append(batch)
    for k, v in (body.get('p_best') or {}).items():
        if k not in db['best'] or v < db['best'][k]: db['best'][k] = v
    db['rounds'] = max(db['rounds'], body.get('p_rounds') or 0); db['maxLevel'] = max(db['maxLevel'], body.get('p_max_level') or 1); db['tier'] = max(db['tier'], body.get('p_tier') or 1)
    if body.get('p_last'): db['last'] = body['p_last']
    out = {k: v for k, v in db.items() if k != 'batches'}
    route.fulfill(status=200, content_type='application/json', body=json.dumps(out))

calls = []
def new_page(browser, w=1100, h=620, mobile=False):
    ctx = browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2 if mobile else 1, is_mobile=mobile, has_touch=mobile)
    ctx.add_init_script(FAKE_SR)
    def handler(route):
        calls.append(route.request.url); fake_server(route)
    ctx.route('**/rest/v1/rpc/**', handler)
    SERVER.clear()
    p = ctx.new_page()
    errs = []
    p.on('pageerror', lambda e: errs.append(str(e)))
    p.on('console', lambda m: errs.append('console: ' + m.text) if m.type == 'error' else None)
    p.goto(BASE); p.wait_for_function('window.__sj')
    p.evaluate("localStorage.clear()"); p.reload(); p.wait_for_function('window.__sj')
    p.errs = errs
    return p

def wait_stuck(p, timeout=20):
    p.wait_for_function("window.__sj.state && window.__sj.state.phase === 'stuck' && !window.__sj.state.grace", timeout=timeout * 1000)
    return p.evaluate("({ id: __sj.state.cur.id, en: __sj.state.cur.it.en, display: __sj.state.cur.it.display })")

ok = lambda cond, msg: (print('  ✓', msg) if cond else (_ for _ in ()).throw(AssertionError(msg)))

with sync_playwright() as pw:
    br = pw.chromium.launch()
    # ---------- 1. title, then a full level answered by voice (octopus ON) ----------
    p = new_page(br)
    time.sleep(0.6); p.screenshot(path=f'{SHOTS}/01_title.png')
    ok(p.evaluate("__sj.monsterOn") is True, 'octopus defaults to ON')
    p.click('#ovBtn')
    p.wait_for_function("window.__srLangs.length > 0")
    ok(p.evaluate("window.__srLangs[0]") == 'es-MX', 'recogniser listens in es-MX')
    first = wait_stuck(p)
    time.sleep(0.5)
    # partial answer: one wrong ending → orange box + hint, no release
    it = p.evaluate("__sj.state.cur.it")
    p.evaluate("__say('eh')")
    p.screenshot(path=f'{SHOTS}/02_stuck_in_goo.png')
    for i in range(10):
        cur = wait_stuck(p)
        p.evaluate("(t) => __say(t)", cur['display'])
        p.wait_for_function("(id) => !__sj.state.cur || __sj.state.cur.id !== id || __sj.mode !== 'play'", arg=cur['id'], timeout=5000)
        if i == 0:
            time.sleep(0.25); p.screenshot(path=f'{SHOTS}/03_correct_release.png')
    p.wait_for_function("__sj.mode === 'over'", timeout=20000)
    time.sleep(0.5)
    ok('COMPLETE' in p.inner_text('#ovTitle') and 'completo' in p.inner_text('#ovKick').lower(), 'level 1 complete after saying all 10 answers')
    st = p.evaluate("__sj.store.get('stats', {})")
    ok(len(st) == 10 and all(e['solved'] == 1 for e in st.values()), '10 attempts recorded, all right')
    p.screenshot(path=f'{SHOTS}/04_level_complete.png', full_page=False)
    ok(any('spanish_jet_sync' in c for c in calls), 'stats sync called (fake server)')
    ok(not p.errs, 'no page errors: ' + '; '.join(p.errs))

    # ---------- 1b. iOS-style recogniser: cumulative, never-final, capitalised + punctuated, with fillers ----------
    p2 = new_page(br, 844, 390, mobile=True)
    p2.goto(BASE.split('?')[0] + '?debug=1'); p2.wait_for_function('window.__sj')
    p2.tap('#ovBtn')
    fill_done = None
    for i in range(10):
        cur = wait_stuck(p2)
        p2.evaluate("(t) => __sayIOS('Eh')", cur['display']); time.sleep(0.15)
        words = cur['display'].replace('¿', '').replace('?', '').replace('.', '').split(' ')
        if len(words) >= 3 and not fill_done:  # fill-in: say all but the middle word, pause, then ONLY the middle word
            mid = len(words) // 2
            p2.evaluate("(t) => __sayIOS(t)", ' '.join(words[:mid] + words[mid + 1:])); time.sleep(1.6)
            ok(p2.evaluate("__sj.state.cur && __sj.state.cur.id") == cur['id'], 'not accepted while the middle word is missing')
            p2.evaluate("(t) => __sayIOS(t)", words[mid]); fill_done = cur['display']
        else:
            p2.evaluate("(t) => __sayIOS(t.charAt(0).toUpperCase() + t.slice(1).replace(/[.?]$/, '') + '.')", cur['display'])
        p2.wait_for_function("(id) => !__sj.state.cur || __sj.state.cur.id !== id || __sj.mode !== 'play'", arg=cur['id'], timeout=5000)
    p2.wait_for_function("__sj.mode === 'over'", timeout=20000)
    ok(fill_done, f'fill-in: saying only the missing middle word completed "{fill_done}"')
    ok('COMPLETE' in p2.inner_text('#ovTitle'), 'iOS-style speech: 10 answers in a row in ONE never-final result all accepted')
    dbgtxt = p2.inner_text('#dbg')
    ok('raw#0' in dbgtxt and 'ACCEPT' in dbgtxt, '?debug=1 shows raw transcripts and match decisions')
    ok(not p2.errs, 'no page errors (iOS mode): ' + '; '.join(p2.errs))
    p2.screenshot(path=f'{SHOTS}/04b_debug_mode.png')
    p2.context.close()

    # ---------- 2. partial feedback, typed answer without accents ----------
    p.click('#ovBtn')
    cur = wait_stuck(p)
    p.evaluate("""() => { const it = __sj.state.cur.it; const w = it.display.replace(/[¿?¡!.]/g,'').split(' '); 
      window.__half = w.length > 1 ? w.slice(0, Math.floor(w.length/2)).join(' ') : 'eh'; }""")
    p.evaluate("__say(window.__half + ' xyz', true)")
    time.sleep(0.3)
    p.click('#kbToggle')
    plain = p.evaluate("__sj.state.cur.it.display.normalize('NFD').replace(/[\\u0300-\\u036f¿?¡!.,]/g, '').toLowerCase()")
    p.fill('#typed', plain)
    p.screenshot(path=f'{SHOTS}/05_typing_no_accents.png')
    p.press('#typed', 'Enter')
    p.wait_for_function("(id) => !__sj.state.cur || __sj.state.cur.id !== id", arg=cur['id'], timeout=3000)
    ok(True, f'typed "{plain}" (no accents) accepted for "{cur["en"]}"')

    # ---------- 3. time runs out → answer card read aloud in Spanish ----------
    p.evaluate("__sj.CONFIG.STUCK_SECONDS = 3; __sj.CONFIG.STUCK_MIN_SECONDS = 3; __sj.CONFIG.EXTRA_SECONDS_PER_WORD = 0; __sj.CONFIG.MONSTER_CLOSE_RATE = 0")  # time-out path only: keep the octopus from catching first
    cur = wait_stuck(p)
    p.evaluate("__say('no sé', true)")
    p.wait_for_function("__sj.state.answerUp === true", timeout=10000)
    time.sleep(0.5)
    p.screenshot(path=f'{SHOTS}/06_answer_card.png')
    spoken = p.evaluate("window.__spoken.slice(-1)[0]")
    ok(spoken and spoken['lang'].startswith('es'), f'answer read aloud in Spanish: {spoken}')
    ok(p.evaluate("__sj.voice.paused") is True, 'recognition paused while the answer is spoken')
    p.wait_for_function("__sj.voice.paused === false", timeout=5000)
    ok(True, 'recognition resumes after speaking')
    p.click('#gotIt')
    p.wait_for_function("__sj.mode === 'over'")
    st = p.evaluate(f"__sj.store.get('stats', {{}})['{cur['id']}']")
    ok(st and st['fails'] == 1, 'timed-out item recorded as a miss')
    p.screenshot(path=f'{SHOTS}/07_stuck_game_over.png')

    # ---------- 4. grace window: answer started just before the deadline still counts ----------
    p.click('#ovBtn')
    cur = wait_stuck(p)
    ok(p.evaluate("__sj.state.slotState.length") >= 1, 'retry of the missed item / new item grabbed')
    p.wait_for_function("__sj.state.stuckT > __sj.state.limit - 0.6", timeout=10000)
    p.evaluate("(t) => __say(t.split(' ')[0], false)", cur['display'])  # started speaking before time ran out (interim)
    p.wait_for_function("!!__sj.state.grace", timeout=3000)
    time.sleep(0.6)
    p.evaluate("(t) => __say(t, true)", cur['display'])                    # finished during the grace window
    p.wait_for_function("(id) => !__sj.state.cur || __sj.state.cur.id !== id", arg=cur['id'], timeout=3000)
    ok(p.evaluate(f"__sj.store.get('stats', {{}})['{cur['id']}'].solved") >= 1, 'last-second answer accepted in the 1.5 s grace window')
    p.context.close()

    # ---------- 5. octopus ON: slower than best → it catches you (ink, no blood) ----------
    p = new_page(br)
    p.evaluate("__sj.store.set('bestAvg', {1: 0.4}); __sj.store.set('lastAvg', 0.4)")
    p.reload(); p.wait_for_function('window.__sj')
    p.evaluate("__sj.CONFIG.MONSTER_CLOSE_RATE = 0.5")
    p.click('#ovBtn')
    wait_stuck(p)
    p.wait_for_function("__sj.state.gap < 0.45", timeout=15000)
    p.screenshot(path=f'{SHOTS}/08_octopus_approaching.png')
    p.wait_for_function("__sj.state.phase === 'eaten'", timeout=15000)
    time.sleep(1.5)
    p.screenshot(path=f'{SHOTS}/09_octopus_ink.png')
    p.wait_for_function("__sj.mode === 'over'", timeout=8000)
    ok('kraken' in p.inner_text('#ovTitle').lower(), 'octopus catch → game over screen')
    time.sleep(0.4); p.screenshot(path=f'{SHOTS}/10_octopus_game_over.png')
    p.context.close()

    # ---------- 6. octopus OFF: same slow situation, never caught, choice remembered ----------
    p = new_page(br)
    p.click('#monsterBtn')
    ok(p.evaluate("__sj.store.get('monster')") is False, 'toggle saves OFF')
    p.reload(); p.wait_for_function('window.__sj')
    ok(p.evaluate("__sj.monsterOn") is False and 'OFF' in p.inner_text('#monsterBtn'), 'OFF remembered after reload')
    p.screenshot(path=f'{SHOTS}/11_octopus_off_toggle.png')
    p.evaluate("__sj.store.set('bestAvg', {1: 0.4}); __sj.store.set('lastAvg', 0.4); __sj.CONFIG.MONSTER_CLOSE_RATE = 0.5; __sj.CONFIG.STUCK_SECONDS = 4; __sj.CONFIG.STUCK_MIN_SECONDS = 4")
    p.click('#ovBtn')
    wait_stuck(p)
    t0 = time.time(); phases = set()
    while time.time() - t0 < 16 and not ('trapped' in phases and time.time() - t0 > 7):
        phases.add(p.evaluate("__sj.state.phase")); time.sleep(0.2)
    ok('eaten' not in phases and 'trapped' in phases, f'octopus OFF: timer still runs (trapped) but never eaten {sorted(phases)}')
    p.context.close()

    # ---------- 7. stats screen with a realistic history ----------
    p = new_page(br)
    p.evaluate("""() => {
      const st = {}; const ids = Object.keys(__sj.store.get('stats', {}));
      const all = []; for (const u of ['greet','school','family','numcol','qwords','house','food','ser','estar','tener']) all.push(u);
      return all; }""")
    p.evaluate("""async () => {
      const L = await import('./src/lang.js'); const M = await import('./src/learn.js');
      const items = L.allItems(); const st = {}; let r = 1; let seed = 5; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
      for (const it of items) {
        if (it.tier > 3 || rnd() < 0.45) continue;
        const known = it.tier === 1 ? 0.92 : it.tier === 2 ? 0.75 : 0.5;
        const n = 1 + Math.floor(rnd() * 3);
        for (let k = 0; k < n; k++) { const ok = rnd() < known; st[it.id] = M.applyAttempt(st[it.id], ok ? it.expected * (0.5 + rnd() * 1.5) : 12, ok ? 1 : 0, r++, r); }
      }
      __sj.store.set('stats', st); __sj.store.set('tier', M.unlockedTier(st, 1));
    }""")
    p.click('#statsBtn'); time.sleep(0.3)
    p.evaluate("document.querySelector('details[data-unit=school]').open = true; document.querySelector('details[data-unit=estar]').open = true")
    time.sleep(0.3)
    p.screenshot(path=f'{SHOTS}/12_my_stats.png')
    p.evaluate("document.querySelector('#statsOverlay .card').scrollTop = document.querySelector('details[data-unit=school]').offsetTop - 40")
    time.sleep(0.2); p.screenshot(path=f'{SHOTS}/13_my_stats_unit_tiles.png')
    ok(p.locator('.tile.never').count() > 0 and p.locator('.tile.none').count() > 0 and p.locator('.mst').count() > 0, 'stats show black never-right, gray untried and ✓ tiles')
    p.context.close()

    # ---------- 7b. difficulty selector: changes the mix, remembered, progress shared ----------
    p = new_page(br)
    ok(p.evaluate("__sj.diff") == 3 and 'on' in p.get_attribute('#diffSel button[data-d="3"]', 'class'), 'MEDIUM selected by default')
    p.click('#diffSel button[data-d="5"]')
    time.sleep(0.2); p.screenshot(path=f'{SHOTS}/15_difficulty_ultra_hard.png')
    p.reload(); p.wait_for_function('window.__sj')
    ok(p.evaluate("__sj.diff") == 5 and 'ULTRA HARD' in p.inner_text('#diffBlurb').upper() or p.evaluate("__sj.diff") == 5, 'ULTRA HARD remembered after reload')
    p.click('#ovBtn'); wait_stuck(p)
    tiers = p.evaluate("__sj.state.balls.map(b => b.it.tier)")
    ok(min(tiers) >= 8 and max(tiers) >= 9, f'ULTRA HARD mission uses tiers 8–10: {tiers}')
    p.evaluate("(t) => __say(t)", p.evaluate("__sj.state.cur.it.display"))
    p.wait_for_function("Object.keys(__sj.store.get('stats', {})).length >= 1", timeout=5000)
    p.evaluate("__sj.startPlay && 0"); p.context.close()
    p = new_page(br, 844, 390, mobile=True)
    p.tap('#diffSel button[data-d="1"]'); time.sleep(0.2)
    p.screenshot(path=f'{SHOTS}/16_difficulty_ultra_easy_phone.png')
    p.tap('#ovBtn'); wait_stuck(p)
    ex = p.evaluate("__sj.state.balls.map(b => b.it.display)")
    ok(all(len([w for w in x.split(' ') if w.lower() not in ('el', 'la', 'los', 'las')]) == 1 for x in ex), f'ULTRA EASY mission is single easy words: {ex}')
    p.context.close()

    # ---------- 7c. iPhone mode: single-shot sessions auto re-armed, generous matching, big HEARD line ----------
    p = new_page(br, 844, 390, mobile=True)
    p.goto(BASE.split('?')[0] + '?single=1&debug=1'); p.wait_for_function('window.__sj')
    p.tap('#diffSel button[data-d="1"]'); p.tap('#ovBtn')
    starts0 = None; shots = 0
    sloppy = ["(t) => t.replace(/^(el|la|los|las) /i, '')", "(t) => t.replace(/v/g, 'b').replace(/c(?=[aou])/g, 'k')", "(t) => (t.startsWith('la ') ? 'el ' + t.slice(3) : t.startsWith('el ') ? 'la ' + t.slice(3) : t)", "(t) => t.toUpperCase() + '.'"]
    for i in range(10):
        cur = wait_stuck(p)
        p.wait_for_function("__sj.voice.running && window.__srInst._on", timeout=3000)
        if starts0 is None: starts0 = p.evaluate("window.__srLangs.length")
        n0 = p.evaluate("window.__srLangs.length")
        p.evaluate("__say('mmm', true)")  # a miss ends the session; it must re-arm by itself
        p.wait_for_function("(n) => window.__srLangs.length > n && __sj.voice.running && window.__srInst._on", arg=n0, timeout=3000)
        if i == 0:
            time.sleep(0.3); ok(p.evaluate("document.getElementById('heard').textContent") == 'mmm', 'HEARD line shows what the phone heard')
            p.screenshot(path=f'{SHOTS}/17_heard_line_phone.png'); shots += 1
        said = p.evaluate(sloppy[i % len(sloppy)], cur['display'])
        p.evaluate("(t) => __say(t, true)", said)
        p.wait_for_function("(id) => !__sj.state.cur || __sj.state.cur.id !== id || __sj.mode !== 'play'", arg=cur['id'], timeout=5000)
    p.wait_for_function("__sj.mode === 'over'", timeout=20000)
    ok('COMPLETE' in p.inner_text('#ovTitle'), 'ULTRA EASY via single-shot sessions: sloppy answers (no article, b for v, wrong article, caps) all accepted')
    restarts = p.evaluate("window.__srLangs.length") - starts0
    ok(restarts >= 18, f'mic re-armed automatically between utterances and targets ({restarts} restarts, no taps)')
    ok(p.evaluate("__sj.voice.singleShot") is True, 'single-shot mode on (as on iPhone)')
    ok(not p.errs, 'no page errors (single-shot): ' + '; '.join(p.errs))
    p.context.close()

    # ---------- 8. phone-size screenshot (landscape) ----------
    p = new_page(br, 844, 390, mobile=True)
    p.tap('#ovBtn'); wait_stuck(p); time.sleep(0.4)
    p.screenshot(path=f'{SHOTS}/14_phone_landscape.png')
    p.context.close()
    br.close()
print('E2E PASSED')
