// Online stats sync (Supabase RPC, Spanish Jet's own table). Single player: every device syncs to one fixed row on the server.
// localStorage stays the source for play (offline cache); unsynced attempts are kept as a pending delta
// and sent in idempotent batches, so nothing is lost or double-counted.
import { applyAttempt } from './learn.js';
const URL_ = 'https://wzlloqwrqammrcnyfyda.supabase.co/rest/v1/rpc/spanish_jet_sync';
const APIKEY = 'sb_publishable__OlZIUH2Ns1gfF0uXrXubA_yGTNMq94'; // public publishable key (RPC-only access)

const ls = {
  get(k, d) { try { const v = localStorage.getItem('sj_' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('sj_' + k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem('sj_' + k); } catch {} },
};
let onStatus = () => {}, busy = false, again = false, retryTimer = null;

function addTo(delta, n, secs, solved, round, ts) {
  const e = delta[n] || (delta[n] = { sum: 0, count: 0, fails: 0, solved: 0, a: [] });
  e.sum = +(e.sum + secs).toFixed(2); e.count++; if (solved) e.solved++; else e.fails++;
  (e.a || (e.a = [])).push([+(+secs).toFixed(2), solved ? 1 : 0, round || 0, ts || Date.now()]);
}
function mergeInto(base, delta) {
  const out = JSON.parse(JSON.stringify(base || {}));
  for (const [n, d] of Object.entries(delta || {})) {
    if (Array.isArray(d.a) && d.a.length) { for (const [t, ok, r, ts] of d.a) out[n] = applyAttempt(out[n], t, ok, r, ts); continue; }
    const e = out[n] || (out[n] = { sum: 0, count: 0, fails: 0, solved: 0 }); // legacy pending without attempts
    e.sum = +(e.sum + d.sum).toFixed(2); e.count += d.count; e.fails = (e.fails || 0) + (d.fails || 0);
    e.solved = (e.solved ?? 0) + (d.solved ?? d.count - (d.fails || 0));
  }
  return out;
}
const isEmpty = (o) => !o || !Object.keys(o).length;

/** Record one attempt for upload (local stats are updated by the game itself). */
export function cloudRecord(n, secs, solved, round, ts) {
  const p = ls.get('pending', {}); addTo(p, n, secs, solved, round, ts); ls.set('pending', p);
  cloudSync();
}
export let cloudSync = async function () {
  if (busy) { again = true; return; }
  busy = true; onStatus('syncing');
  try {
    let inflight = ls.get('inflight', null);
    if (!inflight) {
      // first sync on this device: upload everything recorded locally (merged server-side)
      const first = ls.get('cloudMerged', null) == null;
      const delta = first ? ls.get('stats', {}) : ls.get('pending', {});
      inflight = { id: (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()), delta, first };
      ls.set('inflight', inflight); ls.set('pending', {});
    }
    const lastAvg = ls.get('lastAvg', null);
    const body = {
      p_batch: isEmpty(inflight.delta) ? null : inflight.id, p_delta: inflight.delta,
      p_best: ls.get('bestAvg', {}), p_max_level: ls.get('maxLevel', 1), p_rounds: ls.get('rounds', 0),
      p_last: lastAvg == null ? null : { v: lastAvg, t: ls.get('lastAvgT', 0) }, p_tier: ls.get('tier', 1),
    };
    const res = await fetch(URL_, { method: 'POST', headers: { apikey: APIKEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    ls.del('inflight');
    if (inflight.first) ls.set('cloudMerged', 'single');
    // local view = server totals + anything recorded while the request was in flight
    ls.set('stats', mergeInto(data.stats || {}, ls.get('pending', {})));
    ls.set('bestAvg', data.best || {});
    if (data.last) { ls.set('lastAvg', data.last.v); ls.set('lastAvgT', data.last.t); }
    if (data.rounds) ls.set('rounds', Math.max(data.rounds, ls.get('rounds', 0)));
    if (data.maxLevel) ls.set('maxLevel', Math.max(data.maxLevel, ls.get('maxLevel', 1)));
    if (data.tier) ls.set('tier', Math.max(data.tier, ls.get('tier', 1)));
    ls.set('lastSync', Date.now());
    onStatus('synced');
  } catch (err) {
    onStatus('offline', String(err && err.message || err));
    clearTimeout(retryTimer); retryTimer = setTimeout(cloudSync, 20000);
  } finally {
    busy = false;
    if (again || !isEmpty(ls.get('pending', {}))) { again = false; if (!retryTimer || ls.get('inflight', null) == null) setTimeout(cloudSync, 300); }
  }
};
export function initCloud(statusCb) {
  onStatus = statusCb;
  if (/[?&]nosync\b/.test(location.search)) { onStatus('offline', 'sync disabled (?nosync)'); cloudSync = async () => {}; return; }
  window.addEventListener('online', () => cloudSync());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') cloudSync(); });
  cloudSync();
}
