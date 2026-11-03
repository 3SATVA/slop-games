// Online stats sync (Supabase RPC). Single player, keyed by a private sync key from the URL (#k=...).
// localStorage stays the source for play (offline cache); unsynced attempts are kept as a pending delta
// and sent in idempotent batches, so nothing is lost or double-counted.
const URL_ = 'https://wzlloqwrqammrcnyfyda.supabase.co/rest/v1/rpc/pineapple_math_sync';
const APIKEY = 'sb_publishable__OlZIUH2Ns1gfF0uXrXubA_yGTNMq94'; // public publishable key (RPC-only access)
const KEY_RE = /^[A-Za-z0-9_-]{32,128}$/;

const ls = {
  get(k, d) { try { const v = localStorage.getItem('pm_' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('pm_' + k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem('pm_' + k); } catch {} },
};
let onStatus = () => {}, busy = false, again = false, retryTimer = null;

export function syncKey() { return ls.get('syncKey', null); }
function readHashKey() {
  const m = /(?:^|[#&])k=([A-Za-z0-9_-]+)/.exec(location.hash || '');
  return m && KEY_RE.test(m[1]) ? m[1] : null;
}
export function setKey(raw) {
  const m = /(?:k=)?([A-Za-z0-9_-]{32,128})\s*$/.exec((raw || '').trim());
  if (!m) return false;
  if (m[1] !== syncKey()) { ls.set('syncKey', m[1]); ls.del('cloudMerged'); ls.del('inflight'); }
  return true;
}
function addTo(delta, n, secs, solved) {
  const e = delta[n] || (delta[n] = { sum: 0, count: 0, fails: 0, solved: 0 });
  e.sum = +(e.sum + secs).toFixed(2); e.count++; if (solved) e.solved++; else e.fails++;
}
function mergeInto(base, delta) {
  const out = JSON.parse(JSON.stringify(base || {}));
  for (const [n, d] of Object.entries(delta || {})) {
    const e = out[n] || (out[n] = { sum: 0, count: 0, fails: 0, solved: 0 });
    e.sum = +(e.sum + d.sum).toFixed(2); e.count += d.count; e.fails = (e.fails || 0) + (d.fails || 0);
    e.solved = (e.solved ?? 0) + (d.solved ?? d.count - (d.fails || 0));
  }
  return out;
}
const isEmpty = (o) => !o || !Object.keys(o).length;

/** Record one attempt for upload (local stats are updated by the game itself). */
export function cloudRecord(n, secs, solved) {
  if (!syncKey()) return;
  const p = ls.get('pending', {}); addTo(p, n, secs, solved); ls.set('pending', p);
  cloudSync();
}
export async function cloudSync() {
  const key = syncKey();
  if (!key) { onStatus('off'); return; }
  if (busy) { again = true; return; }
  busy = true; onStatus('syncing');
  try {
    let inflight = ls.get('inflight', null);
    if (!inflight) {
      let delta;
      if (ls.get('cloudMerged', null) !== key.slice(0, 12)) delta = ls.get('stats', {}); // first sync: upload everything we have locally
      else delta = ls.get('pending', {});
      inflight = { id: (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()), delta, first: ls.get('cloudMerged', null) !== key.slice(0, 12) };
      ls.set('inflight', inflight); ls.set('pending', {});
    }
    const lastAvg = ls.get('lastAvg', null);
    const body = {
      p_key: key, p_batch: isEmpty(inflight.delta) ? null : inflight.id, p_delta: inflight.delta,
      p_best: ls.get('bestAvg', {}), p_max_level: ls.get('maxLevel', 1),
      p_last: lastAvg == null ? null : { v: lastAvg, t: ls.get('lastAvgT', 0) },
    };
    const res = await fetch(URL_, { method: 'POST', headers: { apikey: APIKEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    ls.del('inflight');
    if (inflight.first) ls.set('cloudMerged', key.slice(0, 12));
    // local view = server totals + anything recorded while the request was in flight
    ls.set('stats', mergeInto(data.stats || {}, ls.get('pending', {})));
    ls.set('bestAvg', data.best || {});
    if (data.last) { ls.set('lastAvg', data.last.v); ls.set('lastAvgT', data.last.t); }
    if (data.maxLevel) ls.set('maxLevel', Math.max(data.maxLevel, ls.get('maxLevel', 1)));
    ls.set('lastSync', Date.now());
    onStatus('synced');
  } catch (err) {
    onStatus('offline', String(err && err.message || err));
    clearTimeout(retryTimer); retryTimer = setTimeout(cloudSync, 20000);
  } finally {
    busy = false;
    if (again || !isEmpty(ls.get('pending', {}))) { again = false; if (!retryTimer || ls.get('inflight', null) == null) setTimeout(cloudSync, 300); }
  }
}
export function initCloud(statusCb) {
  onStatus = statusCb;
  const hk = readHashKey(); if (hk) setKey(hk);
  window.addEventListener('online', () => cloudSync());
  window.addEventListener('hashchange', () => { const k = readHashKey(); if (k) { setKey(k); cloudSync(); } });
  cloudSync();
}
