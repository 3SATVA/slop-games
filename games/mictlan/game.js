// MICTLAN — test level v2. Plain JS + canvas, no build step.
// World units = native sprite pixels. Game buffer 960x540, upscaled by an integer factor.
'use strict';
(function () {
const M = window.MICTLAN_MANIFEST;
let W = 960, H = 540; const B = 64;
const GRAV = 2200, JV = 950, WALK = 120, RUN = 270, CRAWL = 80, DOUBLE_TAP = 0.28;
const BEAT = 60000 / 172, BAR_MS = 1395;
const P = { red: [200, 40, 30], teal: [20, 140, 140], yellow: [235, 180, 40], black: [20, 15, 15], white: [245, 238, 220] };
const css = (c, a) => a === undefined ? `rgb(${c[0]},${c[1]},${c[2]})` : `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const RED = css(P.red), TEAL = css(P.teal), YEL = css(P.yellow), BLK = css(P.black), WHT = css(P.white);
const EDGE = 'rgb(122,20,14)', SEAM = 'rgb(46,10,10)';
const SKY_TOP = [8, 5, 8], SKY_BOT = [110, 12, 10];
const qs = new URLSearchParams(location.search);
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

// ---------------------------------------------------------------- canvas
const view = document.getElementById('c'), vctx = view.getContext('2d');
const buf = document.createElement('canvas'); buf.width = W; buf.height = H;
const g = buf.getContext('2d');
let viewScale = 1;
function fit() {
  const vw = innerWidth, vh = innerHeight, dpr = window.devicePixelRatio || 1;
  let k;
  if (vw >= 960 && vh >= 540) { W = 960; H = 540; k = Math.floor(Math.min(vw / 960, vh / 540)); }   // desktop: unchanged
  else {   // small screens: keep 1 game px = 1 CSS px (hero ~128 CSS px) and show less of the world instead of shrinking it
    k = 1; W = clamp(Math.floor(vw), 300, 960); H = clamp(Math.floor(vh), 220, 540);
  }
  viewScale = k;
  if (buf.width !== W || buf.height !== H) { buf.width = W; buf.height = H; }
  g.imageSmoothingEnabled = false;
  const cssW = Math.round(W * k), cssH = Math.round(H * k), px = k >= 1 && dpr > 1 ? Math.round(dpr) : 1;
  view.style.width = cssW + 'px'; view.style.height = cssH + 'px';
  view.width = cssW * px; view.height = cssH * px;
  vctx.imageSmoothingEnabled = false;
}
addEventListener('resize', fit); addEventListener('orientationchange', () => setTimeout(fit, 120)); fit();
const ty = v => Math.round(v * H / 540);
const groundOffset = () => (W < 960 && touchUI) ? Math.max(Math.round(H * 0.148), 92) : Math.round(H * 0.148);   // keep the floor clear of the touch buttons                                         // layout y relative to a 540-high screen
const fitS = (str, s) => Math.max(1, Math.min(s, Math.floor(W * 0.94 / (String(str).length * 6))));  // text scale that fits the width

// ---------------------------------------------------------------- assets
const EMBED = window.MICTLAN_ASSET_DATA || {};   // deploy bundle embeds the PNGs as data URIs (tools/build_deploy.py)
const loadImg = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('missing asset ' + src)); i.src = EMBED[src] || ('assets/' + src); });
function mirrored(img) { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.translate(img.width, 0); x.scale(-1, 1); x.drawImage(img, 0, 0); return c; }
const tintCache = new Map();
function whiteOf(img) {
  let c = tintCache.get(img); if (c) return c;
  c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d');
  x.drawImage(img, 0, 0); x.globalCompositeOperation = 'source-in'; x.fillStyle = WHT; x.fillRect(0, 0, c.width, c.height);
  tintCache.set(img, c); return c;
}
function buildAnim(def, imgs) {
  const a = { R: imgs, L: imgs.map(mirrored), w: def.w, h: def.h, ax: def.anchorX, gy: def.groundY, seq: def.sequence, loop: def.loop !== false };
  a.total = a.seq.reduce((s, e) => s + e.ms, 0); return a;
}
function seqAt(a, ms, clampEnd) {
  let t = clampEnd ? Math.min(ms, a.total - 1) : ((ms % a.total) + a.total) % a.total;
  for (let i = 0; i < a.seq.length; i++) { if (t < a.seq[i].ms) return a.seq[i]; t -= a.seq[i].ms; }
  return a.seq[a.seq.length - 1];
}
const A = { hero: {}, skel: {}, gore: [], stand: null, low: null, lowTotal: 0 };
const LOW_H = 84;
// LOW STRIKE art: the approved attack frames (squat / chop+smear / impact) with the legs compressed row-by-row into a deep crouch.
// Rows above the hips are copied 1:1, leg rows are resampled (nearest) so the figure drops ~22 px; pixel-crisp, palette unchanged.
function crouchFrame(img, gy, hip, drop) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d');
  const legSrc = gy - hip, legDst = legSrc - drop;
  x.drawImage(img, 0, 0, img.width, hip, 0, drop, img.width, hip);                       // upper body shifted down
  for (let r = 0; r < legDst; r++) { const sr = hip + Math.floor(r * legSrc / legDst); x.drawImage(img, 0, sr, img.width, 1, 0, hip + drop + r, img.width, 1); }
  return c;
}
function buildLowStrike() {
  const at = A.hero.attack, hip = 96, drop = 22;
  const picks = [[7, 70], [5, 90], [6, 200], [6, 90], [7, 110]];   // squat -> CHOP+smear (sweep) -> impact hold -> recover squat
  const imgs = picks.map(([f]) => crouchFrame(at.R[f - 1], at.gy, hip, drop));
  const def = { w: at.w, h: at.h, anchorX: at.ax, groundY: at.gy, sequence: picks.map(([f, ms], i) => ({ frame: i + 1, ms })), loop: false };
  A.low = buildAnim(def, imgs); A.lowTotal = A.low.total;
}

// ---------------------------------------------------------------- input
const KEYMAP = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowDown: 'down', KeyS: 'down',
  Space: 'jump', KeyW: 'jump', ArrowUp: 'jump', KeyJ: 'attack', KeyX: 'attack', KeyK: 'attack',
  ShiftLeft: 'run', ShiftRight: 'run', Enter: 'start' };
const keys = {}, pressed = {}, virt = {};
addEventListener('keydown', e => { const k = KEYMAP[e.code]; if (!k) return; e.preventDefault(); if (!keys[k]) pressed[k] = true; keys[k] = true; });
addEventListener('keyup', e => { const k = KEYMAP[e.code]; if (!k) return; e.preventDefault(); keys[k] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
const tkeys = {};   // touch buttons
const key = k => !!(keys[k] || virt[k] || tkeys[k]);

// ---- mouse / trackpad: left click (or trackpad click/tap) on the canvas = STRIKE; click/tap on title & clear = start/replay
const isMenu = () => state === 'title' || state === 'clear';
view.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  e.preventDefault();
  if (isMenu()) { pressed.start = true; return; }
  if (e.pointerType === 'mouse' || e.pointerType === 'pen') pressed.attack = true;
});
for (const el of [view, document.body]) {
  el.addEventListener('contextmenu', e => e.preventDefault());
  el.addEventListener('selectstart', e => e.preventDefault());
}
document.addEventListener('dblclick', e => e.preventDefault());
document.addEventListener('gesturestart', e => e.preventDefault());

// ---- touch controls (multi-touch, shown only on touch devices)
let touchUI = false;
function buttonArt(kind) {   // pixel-art button drawn at low res, scaled up by CSS (image-rendering: pixelated)
  const S = 24, p = new Pix(S, S), c = S / 2 - 0.5;
  const disc = (col) => { for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const d = Math.hypot(x - c, y - c); if (d <= 11.6) p.set(x, y, d > 10.4 ? 1 : col); } };
  const sq = (col) => { p.rect(1, 1, S - 1, S - 1, 1); p.rect(2, 2, S - 2, S - 2, col); };
  if (kind === 'attack') {           // red disc + yellow macuahuitl with teal spikes and black diamonds
    disc(2);
    p.rect(10, 4, 14, 18, 1); p.rect(11, 5, 13, 17, 4);
    for (let y = 6; y < 17; y += 3) { p.set(9, y, 3); p.set(14, y, 3); p.set(8, y, 1); p.set(15, y, 1); }
    p.set(11, 8, 1); p.set(12, 11, 1); p.set(11, 14, 1);
    p.rect(11, 18, 13, 21, 5);       // handle
  } else if (kind === 'jump') {
    disc(3);
    p.poly([[12, 5], [18.5, 12], [14.5, 12], [14.5, 18.5], [9.5, 18.5], [9.5, 12], [5.5, 12]], 1);
    p.poly([[12, 6.6], [16.5, 11.2], [13.6, 11.2], [13.6, 17.5], [10.4, 17.5], [10.4, 11.2], [7.5, 11.2]], 5);
  } else {
    sq(kind === 'down' ? 9 : 1);
    const arrow = { left: [[5, 12], [12, 5], [12, 9], [18, 9], [18, 15], [12, 15], [12, 19]], right: [[19, 12], [12, 5], [12, 9], [6, 9], [6, 15], [12, 15], [12, 19]], down: [[12, 19], [5, 12], [9, 12], [9, 5], [15, 5], [15, 12], [19, 12]] }[kind];
    p.poly(arrow, 5);
    p.rect(1, 1, S - 1, 2, 7);
  }
  return p.canvas().toDataURL();
}
function buildTouchUI() {
  if (touchUI) return; touchUI = true;
  const css = document.createElement('style');
  css.textContent = `#touch{position:fixed;inset:0;pointer-events:none;z-index:5;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
  #touch .tb{position:absolute;pointer-events:auto;touch-action:none;opacity:.62;image-rendering:pixelated;background-size:100% 100%;width:var(--s);height:var(--s)}
  #touch .tb.on{opacity:.95;filter:brightness(1.25)}
  @media (orientation: portrait){#touch{display:none}}`;
  document.head.appendChild(css);
  const wrap = document.createElement('div'); wrap.id = 'touch';
  const u = Math.max(60, Math.min(96, Math.round(Math.min(innerWidth, innerHeight) / 5.2)));
  const pad = 14, gap = 8;
  const defs = [
    ['left', 'left', `left:${pad}px;bottom:${pad}px`, u],
    ['right', 'right', `left:${pad + u + gap}px;bottom:${pad}px`, u],
    ['down', 'down', `left:${pad + (u + gap) / 2}px;bottom:${pad + u + gap}px`, u],
    ['attack', 'attack', `right:${pad}px;bottom:${pad}px`, Math.round(u * 1.25)],
    ['jump', 'jump', `right:${pad + Math.round(u * 1.25) + gap}px;bottom:${pad + Math.round(u * 0.35)}px`, u],
  ];
  for (const [k, art, pos, size] of defs) {
    const b = document.createElement('div'); b.className = 'tb'; b.dataset.k = k;
    b.style.cssText = pos + `;--s:${size}px;background-image:url(${buttonArt(art)})`;
    const ids = new Set();
    const down = e => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch (_) {} ids.add(e.pointerId); if (!tkeys[k]) pressed[k] = true; tkeys[k] = true; b.classList.add('on'); if (isMenu() && (k === 'attack' || k === 'jump')) pressed.start = true; };
    const up = e => { ids.delete(e.pointerId); if (!ids.size) { tkeys[k] = false; b.classList.remove('on'); } };
    b.addEventListener('pointerdown', down); b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', up);
    b.addEventListener('contextmenu', e => e.preventDefault());
    wrap.appendChild(b);
  }
  document.body.appendChild(wrap);
}
if (matchMedia('(pointer: coarse)').matches || qs.get('touch') === '1') addEventListener('DOMContentLoaded', buildTouchUI);
addEventListener('touchstart', buildTouchUI, { once: true, passive: true });

// ---- always full screen on touch devices: (re)request on every tap while not fullscreen (needs a user gesture: touchend / pointerup)
let fsRequests = 0, fsPending = false;
const isTouchDevice = () => touchUI || matchMedia('(pointer: coarse)').matches;
const isPortrait = () => isTouchDevice() && innerHeight > innerWidth;
function goFullscreen() {
  if (!isTouchDevice()) return;
  const d = document, el = d.documentElement;
  if (d.fullscreenElement || d.webkitFullscreenElement || fsPending) return;
  const req = el.requestFullscreen || el.webkitRequestFullscreen;
  if (!req) return;                                  // iPhone Safari: no element fullscreen -> use Add to Home Screen (PWA, display: fullscreen)
  fsRequests++; fsPending = true;
  try {
    const p = req.call(el, { navigationUI: 'hide' });
    const done = () => { fsPending = false; };
    if (p && p.then) p.then(done, done); else done();
    const lock = () => { try { const o = screen.orientation; if (o && o.lock) o.lock('landscape').catch(() => {}); } catch (_) {} };
    if (p && p.then) p.then(lock, () => {}); else lock();
  } catch (_) {}
}
addEventListener('touchend', goFullscreen, { passive: true });

document.addEventListener('touchmove', e => e.preventDefault(), { passive: false });
let virtPrev = {};
function consumePress(k) { const p = pressed[k] || (virt[k] && !virtPrev[k]); return p; }

// ---------------------------------------------------------------- level
const blocks = [], bmap = new Set();
function addBlock(x, y) { const k = x + ',' + y; if (bmap.has(k)) return; bmap.add(k); blocks.push({ x, y, w: B, h: B }); }
const stack = (c, h) => { for (let r = 0; r < h; r++) addBlock(c * B, -(r + 1) * B); };
// opening steps
stack(7, 1);
stack(10, 1); stack(11, 2); stack(12, 2);
// plateau
stack(20, 1); stack(21, 2); for (let c = 22; c <= 26; c++) stack(c, 3); stack(27, 1);
// crawl overhang (floating row: 100px clearance — stand-up height is 118, crawl height 62)
for (let c = 31; c <= 34; c++) addBlock(c * B, -164);
// hump
stack(46, 1); stack(47, 2); stack(48, 1);
// THE PYRAMID: 9 layers, each layer steps back one block on both sides
const PYR0 = 58, PYR1 = 80, PYR_LAYERS = 9;
for (let k = 0; k < PYR_LAYERS; k++) for (let c = PYR0 + k; c <= PYR1 - k; c++) addBlock(c * B, -(k + 1) * B);
const PYR_TOP = -PYR_LAYERS * B;
const WORLD_W = 84 * B;
const HOUSE = { x: (PYR0 + PYR_LAYERS - 1) * B + 44, w: 280, h: 250 };
HOUSE.y = PYR_TOP - HOUSE.h;   // top-left in world
const SKEL_SPAWNS = [
  { x: 16.5 * B, min: 13.5 * B, max: 19.5 * B },
  { x: 25 * B, min: 22 * B + 30, max: 27 * B - 30 },   // on the plateau
  { x: 38.5 * B, min: 37 * B, max: 45.5 * B },
  { x: 43 * B, min: 37 * B, max: 45.5 * B },
  { x: 52 * B, min: 49 * B + 30, max: 57.5 * B },
  { x: 56 * B, min: 49 * B + 30, max: 57.8 * B },
];
const CHECKPOINTS = [160, 29 * B, 50 * B];
const PICKUP_SPAWNS = [{ x: 24.5 * B, y: -3 * B - 40 }, { x: 54.5 * B, y: -40 }];

function solidAt(x, y) {
  if (y >= 0 || x < 0 || x > WORLD_W) return true;
  for (const b of blocks) if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) return true;
  return false;
}
function surfaceTopAt(x, y) { // top of the solid containing (x,y)
  for (const b of blocks) if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) {
    let top = b.y; while (bmap.has(b.x + ',' + (top - B))) top -= B; return top; }
  return 0;
}
function overlapsSolid(l, t, r, b) {
  if (b > 0.01) return true;
  for (const s of blocks) if (r > s.x && l < s.x + s.w && b > s.y + 0.01 && t < s.y + s.h) return true;
  return false;
}
function moveEntity(e, dt) {
  e.hitWall = false;
  e.x += e.vx * dt;
  let l = e.x - e.w / 2, r = e.x + e.w / 2, t = e.y - e.h, bt = e.y;
  for (const s of blocks) {
    if (r > s.x && l < s.x + s.w && bt > s.y + 0.5 && t < s.y + s.h) {
      if (e.x < s.x + s.w / 2) e.x = s.x - e.w / 2; else e.x = s.x + s.w + e.w / 2;
      e.hitWall = true; e.vx = 0; l = e.x - e.w / 2; r = e.x + e.w / 2;
    }
  }
  if (e.x < e.w / 2) { e.x = e.w / 2; e.vx = 0; e.hitWall = true; }
  if (e.x > WORLD_W - e.w / 2) { e.x = WORLD_W - e.w / 2; e.vx = 0; e.hitWall = true; }
  const wasY = e.y;
  e.y += e.vy * dt; e.onGround = false;
  l = e.x - e.w / 2 + 0.01; r = e.x + e.w / 2 - 0.01; t = e.y - e.h; bt = e.y;
  for (const s of blocks) {
    if (r > s.x && l < s.x + s.w && bt > s.y && t < s.y + s.h) {
      if (e.vy >= 0 && wasY <= s.y + 1) { e.y = s.y; e.onGround = true; e.vy = 0; }
      else if (e.vy < 0) { e.y = s.y + s.h + e.h; e.vy = 0; }
      t = e.y - e.h; bt = e.y;
    }
  }
  if (e.y >= 0) { e.y = 0; if (e.vy >= 0) { e.vy = 0; e.onGround = true; } }
}

// ---------------------------------------------------------------- state
let state = 'title';            // title | play | dead | enter | clear
let songT = 0, prevBeat = 0, clock = 0, runTime = 0;
let hero, skels, parts, drops, splats, dusts, fountains, pickups = [];
let cam = { x: 0, y: -460 }, shakeAmt = 0, hitstop = 0, kills = 0, deaths = 0, checkpoint = 0;
let enterT = 0, chomp = 0, clearT = 0, autopilot = false;

function reset() {
  hero = { x: 160, y: 0, vx: 0, vy: 0, w: 34, h: 118, face: 1, onGround: true, crouch: false, hp: 3, inv: 0, flash: 0,
    hurtLock: 0, airRun: false, runLatch: 0, lastTap: { left: -9, right: -9 }, held: { left: false, right: false }, low: -1, atk: -1, hitThisSwing: new Set(), landT: 0, coyote: 0, jumpBuf: 0, hidden: false, deadT: 0 };
  skels = SKEL_SPAWNS.map((s, i) => ({ id: i, x: s.x, y: 0, home: s.x, min: s.min, max: s.max, vx: 0, vy: 0, w: 54, h: 110, face: -1, alive: true, onGround: false, phase: 0 }));
  skels[1].y = -3 * B;
  parts = []; drops = []; splats = []; dusts = []; fountains = [];
  pickups = PICKUP_SPAWNS.map(p => ({ ...p, taken: false }));
  kills = 0; deaths = 0; checkpoint = 0; enterT = 0; chomp = 0; clearT = 0; runTime = 0;
  cam.x = 0; cam.y = -(H - groundOffset());
}
reset();

// ---------------------------------------------------------------- gore + fx
function addSplat(x, y, w, h) { splats.push({ x: Math.round(x), y: Math.round(y), w, h }); if (splats.length > 6000) splats.splice(0, 500); }
function spray(x, y, n, dir, spdMin = 150, spdMax = 650, up = 0.75) {
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (dir || (Math.random() < .5 ? -1 : 1)) * rnd(0.05, 1.5) * up + rnd(-0.35, 0.35);
    const s = rnd(spdMin, spdMax);
    drops.push({ x: x + rnd(-6, 6), y: y + rnd(-6, 6), vx: Math.cos(a) * s, vy: Math.sin(a) * s, s: Math.random() < .3 ? 3 : Math.random() < .6 ? 2 : 1 });
  }
  if (drops.length > 2500) drops.splice(0, drops.length - 2500);
}
function burstSkeleton(s, dir) {
  s.alive = false; kills++; hitstop = 0.075; shakeAmt = 8;
  const m = s.face < 0 ? -1 : 1;                  // standing sprite faces right
  const sw = M.gore_src.w, sh = M.gore_src.h;
  for (const p of A.gore) {
    const cx = s.x + (p.x + p.w / 2 - sw / 2) * m, cy = s.y - sh + p.y + p.h / 2;
    parts.push({ img: m < 0 ? p.L : p.R, name: p.name, x: cx, y: cy, w: p.w, h: p.h,
      vx: dir * rnd(120, 480) + (cx - s.x) * rnd(2, 5), vy: -rnd(420, 980) - (p.name === 'skull' ? 250 : 0),
      rot: 0, vr: rnd(9, 22) * (Math.random() < .5 ? -1 : 1), bleed: rnd(0.5, 1.2), rest: false, r: Math.min(p.w, p.h) * 0.42, pooled: false });
  }
  spray(s.x, s.y - 70, 90, dir, 180, 760);
  spray(s.x, s.y - 40, 30, -dir, 100, 400);
  fountains.push({ x: s.x, y: s.y - 85, t: 0.55, dir });
  addSplat(s.x - 24, s.y, 48, 2);
}
function updateGore(dt) {
  for (const f of fountains) { f.t -= dt; spray(f.x, f.y, 3, f.dir, 250, 600, 0.35); }
  fountains = fountains.filter(f => f.t > 0);
  for (const p of parts) {
    if (p.rest) continue;
    p.vy += 1900 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
    if (p.bleed > 0) { p.bleed -= dt; if (Math.random() < 0.8) drops.push({ x: p.x, y: p.y, vx: p.vx * 0.2 + rnd(-40, 40), vy: p.vy * 0.2 + rnd(-60, 20), s: 2 }); }
    const sx = Math.sign(p.vx) || 1;
    if (solidAt(p.x + sx * p.r, p.y - 2) && !solidAt(p.x, p.y - 2)) { p.vx *= -0.45; p.x += -sx * 2; }
    if (solidAt(p.x, p.y + p.r)) {
      const top = surfaceTopAt(p.x, p.y + p.r);
      if (p.vy > 0) {
        if (p.vy > 170) {
          p.y = top - p.r; p.vy *= -0.36; p.vx *= 0.62; p.vr *= 0.55;
          addSplat(p.x - 4, top, rnd(5, 12) | 0, 1); spray(p.x, top - 2, 4, 0, 60, 200);
        } else {
          p.vx *= 0.82; p.vy = 0; p.vr *= 0.7; p.y = top - p.r;
          if (Math.abs(p.vx) < 8) {
            p.rest = true; const q = Math.round(p.rot / (Math.PI / 2)); p.rot = q * Math.PI / 2;
            const half = (Math.abs(q) % 2 ? p.w : p.h) / 2; p.y = top - half;
            if (!p.pooled) { p.pooled = true; addSplat(p.x - 10, top, 20 + (Math.random() * 10 | 0), 2); }
          }
        }
      } else if (p.vy < 0) { p.vy = 0; }
    }
    if (p.y > 40) p.rest = true;
  }
  for (const d of drops) {
    const px = d.x, py = d.y;
    d.vy += 1500 * dt; d.x += d.vx * dt; d.y += d.vy * dt;
    if (solidAt(d.x, d.y)) {
      d.dead = true;
      if (!solidAt(d.x, py)) { const top = surfaceTopAt(d.x, d.y); addSplat(d.x, top, d.s + (Math.random() * 4 | 0), Math.random() < .3 ? 2 : 1); }
      else { const bx = d.vx > 0 ? Math.floor(d.x / B) * B : Math.ceil(d.x / B) * B - 1; addSplat(px > d.x ? bx + 0 : bx - 0, d.y, 1, d.s + (Math.random() * 5 | 0)); }
    }
  }
  drops = drops.filter(d => !d.dead && d.y < 200);
  for (const u of dusts) { u.t -= dt; u.x += u.vx * dt; u.y += u.vy * dt; u.vy *= 0.9; }
  dusts = dusts.filter(u => u.t > 0);
}
function dust(x, y, n, spread = 60) { for (let i = 0; i < n; i++) dusts.push({ x: x + rnd(-spread / 2, spread / 2), y: y - rnd(0, 4), vx: rnd(-90, 90), vy: rnd(-60, -10), t: rnd(0.25, 0.5), s: Math.random() < .5 ? 2 : 3 }); }

// ---------------------------------------------------------------- hero
function heroBox(h) { return { l: h.x - h.w / 2, r: h.x + h.w / 2, t: h.y - h.h, b: h.y }; }
function canStand(h) { return !overlapsSolid(h.x - h.w / 2 + 0.5, h.y - 118, h.x + h.w / 2 - 0.5, h.y - 0.5); }
function hurtHero(dir) {
  const h = hero; if (h.inv > 0 || state !== 'play') return;
  h.hp--; h.inv = 1.4; h.flash = 0.2; h.vx = dir * 340; h.vy = -480; h.onGround = false; h.hurtLock = 0.35; h.atk = -1;
  shakeAmt = Math.max(shakeAmt, 5); spray(h.x, h.y - 80, 22, dir, 120, 420);
  if (h.hp <= 0) { state = 'dead'; h.deadT = 0; h.hidden = true; deaths++; spray(h.x, h.y - 70, 120, dir, 150, 700); fountains.push({ x: h.x, y: h.y - 70, t: 0.6, dir }); shakeAmt = 10; }
}
function respawn() {
  const h = hero; let cx = CHECKPOINTS[0];
  for (const c of CHECKPOINTS) if (c <= h.x + 40) cx = c;
  Object.assign(h, { x: cx, y: -900, vx: 0, vy: 0, hp: 3, inv: 2, hidden: false, atk: -1, low: -1, crouch: false, h: 118 });
  // drop him onto the highest surface at the checkpoint
  let y = 0; for (const b of blocks) if (cx >= b.x && cx < b.x + B && b.y < y) y = b.y; h.y = y;
  state = 'play';
}
function updateHero(dt) {
  const h = hero;
  let dir = (key('right') ? 1 : 0) - (key('left') ? 1 : 0);
  if (h.hurtLock > 0) { h.hurtLock -= dt; dir = 0; }
  if (state === 'enter') dir = 1;
  const wantDown = key('down') && state === 'play';
  if (h.low < 0) {
    if (wantDown && h.onGround && h.atk < 0) h.crouch = true;
    else if (h.crouch && (!wantDown || !h.onGround) && canStand(h)) h.crouch = false;
    h.h = h.crouch ? 62 : 118;
  }
  // single tap/press of a direction = tip-toe walk; a second press of the SAME direction within DOUBLE_TAP s (held) = run
  for (const k of ['left', 'right']) {
    const down = key(k), edge = pressed[k] || (down && !h.held[k]);
    if (edge) { const d = k === 'right' ? 1 : -1; h.runLatch = (clock - h.lastTap[k] <= DOUBLE_TAP) ? d : 0; h.lastTap[k] = clock; }
    h.held[k] = down;
  }
  if (h.runLatch && !key(h.runLatch > 0 ? 'right' : 'left')) h.runLatch = 0;
  const runNow = dir !== 0 && !h.crouch && state === 'play' && (key('run') || h.runLatch === dir);
  if (h.onGround) h.airRun = runNow;
  let target = dir * (h.crouch ? CRAWL : (h.onGround ? runNow : h.airRun) ? RUN : WALK);
  if ((h.atk >= 0 || h.low >= 0) && h.onGround) target = 0;
  if (dir !== 0 && h.atk < 0 && h.low < 0 && h.hurtLock <= 0) h.face = dir;
  const acc = h.hurtLock > 0 ? 300 : h.onGround ? 1900 : 1300;
  if (h.vx < target) h.vx = Math.min(target, h.vx + acc * dt); else if (h.vx > target) h.vx = Math.max(target, h.vx - acc * dt);
  // jump (buffered, coyote time, variable height)
  h.coyote = h.onGround ? 0.09 : h.coyote - dt;
  if (state === 'play' && consumePress('jump')) h.jumpBuf = 0.12; else h.jumpBuf -= dt;
  if (h.jumpBuf > 0 && h.coyote > 0 && h.low < 0 && (!h.crouch || canStand(h))) {
    h.crouch = false; h.h = 118; h.vy = -JV; h.coyote = 0; h.jumpBuf = 0; h.onGround = false; dust(h.x, h.y, 5, 30);
  }
  if (!key('jump') && h.vy < -380 && state === 'play') h.vy = -380;
  h.vy = Math.min(h.vy + GRAV * dt, 1400);
  const was = h.onGround, fallV = h.vy;
  moveEntity(h, dt);
  if (!was && h.onGround) { h.landT = 0.22; if (fallV > 500) { dust(h.x, h.y, 8, 50); shakeAmt = Math.max(shakeAmt, 2); } }
  h.landT -= dt;
  // attack
  if (state === 'play' && consumePress('attack') && h.atk < 0 && h.low < 0 && h.hurtLock <= 0) {
    if ((h.crouch || key('down')) && h.onGround) { h.low = 0; h.crouch = false; }                          // LOW STRIKE (down + attack)
    else if (!h.crouch || canStand(h)) { h.crouch = false; h.h = 118; h.atk = 0; h.hitThisSwing.clear(); }
  }
  if (h.low >= 0) {
    h.low += dt * 1000; h.h = LOW_H; h.vx = h.onGround ? h.vx * Math.exp(-14 * dt) : h.vx;
    if (h.low >= A.lowTotal) { h.low = -1; if (key('down') || !canStand(h)) { h.crouch = true; h.h = 62; } else h.h = 118; }
    else if (h.low >= 70 && h.low <= 360) {                                     // sweep: low, at ground level, slightly ahead (also reaches one step down)
      const l = h.face > 0 ? h.x - 6 : h.x - 138, r = h.face > 0 ? h.x + 138 : h.x + 6;
      for (const s of skels) if (s.alive && r > s.x - s.w / 2 && l < s.x + s.w / 2 && s.y - s.h < h.y && s.y > h.y - 70 && s.y <= h.y + B + 2) burstSkeleton(s, h.face);
    }
  }
  if (h.atk >= 0) {
    h.atk += dt * 1000;
    if (h.atk >= A.hero.attack.total) h.atk = -1;
    else if (h.atk > 650 && (dir !== 0 || h.jumpBuf > 0)) h.atk = -1;        // recover frames can be cancelled
    else if (h.atk >= 370 && h.atk <= 660) {                                     // overhead + chop + impact
      const l = h.face > 0 ? h.x - 10 : h.x - 122, r = h.face > 0 ? h.x + 122 : h.x + 10;
      for (const s of skels) if (s.alive && r > s.x - s.w / 2 && l < s.x + s.w / 2 && h.y - 150 < s.y && h.y > s.y - s.h) burstSkeleton(s, h.face);
    }
  }
  h.inv -= dt; h.flash -= dt;
  // footfall dust on the run's beat
  if (h.onGround && Math.abs(h.vx) > WALK + 30 && Math.random() < dt * 6) dust(h.x - h.face * 10, h.y, 2, 16);
}

// ---------------------------------------------------------------- skeletons
function updateSkels(dt, newBeat, beatIdx) {
  const h = hero;
  for (const s of skels) {
    if (!s.alive) continue;
    const dx = h.x - s.x, dy = h.y - s.y;
    const aggro = state === 'play' && Math.abs(dx) < 430 && Math.abs(dy) < 170;
    if (aggro && Math.abs(dx) > 8) s.face = Math.sign(dx);
    if (newBeat && aggro && beatIdx % 2 === 0 && Math.abs(dx) > 20 && s.onGround) { s.vx = s.face * 270; s.vy = -260; }  // lunge on the nod (beats 1 & 3)
    if (s.onGround) s.vx *= Math.exp(-3.2 * dt);
    s.vy = Math.min(s.vy + GRAV * dt, 1400);
    moveEntity(s, dt);
    if (s.x < s.min) { s.x = s.min; s.vx = 0; } if (s.x > s.max) { s.x = s.max; s.vx = 0; }
    if (state === 'play' && h.inv <= 0 && !h.hidden) {
      const hb = heroBox(h);
      if (hb.r > s.x - 20 && hb.l < s.x + 20 && hb.b > s.y - s.h + 10 && hb.t < s.y - 4) { hurtHero(Math.sign(dx) || 1); s.vx = -Math.sign(dx) * 160; }
    }
  }
}

// ---------------------------------------------------------------- pixel art helper (house + jaws)
const PIX = [null, P.black, P.red, P.teal, P.yellow, P.white, [110, 12, 10], [122, 20, 14], [58, 9, 9], [80, 10, 10]];
class Pix {
  constructor(w, h) { this.w = w; this.h = h; this.d = new Uint8Array(w * h); }
  set(x, y, c) { x |= 0; y |= 0; if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.d[y * this.w + x] = c; }
  get(x, y) { return (x < 0 || y < 0 || x >= this.w || y >= this.h) ? 0 : this.d[y * this.w + x]; }
  rect(x0, y0, x1, y1, c) { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) this.set(x, y, c); }
  poly(pts, c) {
    let y0 = Infinity, y1 = -Infinity; for (const p of pts) { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    for (let y = Math.floor(y0); y <= Math.ceil(y1); y++) {
      const yc = y + 0.5, xs = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        if ((a[1] <= yc && b[1] > yc) || (b[1] <= yc && a[1] > yc)) xs.push(a[0] + (yc - a[1]) / (b[1] - a[1]) * (b[0] - a[0]));
      }
      xs.sort((p, q) => p - q);
      for (let i = 0; i + 1 < xs.length; i += 2) for (let x = Math.ceil(xs[i] - 0.5); x <= Math.floor(xs[i + 1] - 0.5); x++) this.set(x, y, c);
    }
  }
  circle(cx, cy, r, c) { for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r + r * 0.6) this.set(cx + x, cy + y, c); }
  ring(cx, cy, r0, r1, c, from = 0, to = Math.PI * 2) {
    for (let y = -r1; y <= r1; y++) for (let x = -r1; x <= r1; x++) { const d = x * x + y * y; let a = Math.atan2(y, x); if (a < 0) a += Math.PI * 2; if (d <= r1 * r1 + r1 * .6 && d >= r0 * r0 - r0 * .6 && a >= from && a <= to) this.set(cx + x, cy + y, c); }
  }
  tooth(x, y, w, len, down, col) { // outlined triangle tooth
    const s = down ? 1 : -1;
    this.poly([[x - 1, y], [x + w + 1, y], [x + w / 2, y + s * (len + 2)]], 1);
    this.poly([[x + 1, y + s], [x + w - 1, y + s], [x + w / 2, y + s * (len - 1)]], col);
  }
  outlineInner() { // black line between different non-black colours (codex outlines)
    const o = new Uint8Array(this.d);
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      const c = this.get(x, y); if (c <= 1 || c >= 6) continue;
      for (const [dx, dy] of [[1, 0], [0, 1]]) { const n = this.get(x + dx, y + dy); if (n > 1 && n < 6 && n !== c && c > n) { o[y * this.w + x] = 1; } }
    }
    this.d = o;
  }
  silhouetteEdge(col = 7) { // 1px dark-red rim on transparent pixels touching the shape
    const o = new Uint8Array(this.d);
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) if (!this.get(x, y) && (this.get(x + 1, y) || this.get(x - 1, y) || this.get(x, y + 1) || this.get(x, y - 1))) o[y * this.w + x] = col;
    this.d = o;
  }
  canvas() {
    const c = document.createElement('canvas'); c.width = this.w; c.height = this.h; const x = c.getContext('2d');
    const im = x.createImageData(this.w, this.h);
    for (let i = 0; i < this.d.length; i++) { const k = this.d[i]; if (!k) continue; const p = PIX[k]; im.data[i * 4] = p[0]; im.data[i * 4 + 1] = p[1]; im.data[i * 4 + 2] = p[2]; im.data[i * 4 + 3] = 255; }
    x.putImageData(im, 0, 0); return c;
  }
}
// House geometry (local coords, floor = y 250). Mouth faces LEFT. Wall line (where the hero vanishes) at x = 96.
const MOUTH = { wall: 96, upTop: 34, gum: 92, lowLip: 230 };
function buildHouse() {
  const HW = HOUSE.w, HH = HOUSE.h;
  // --- back layer: gullet + tongue (drawn BEHIND the hero)
  const back = new Pix(HW, HH);
  back.rect(18, 70, 120, HH, 1);
  for (let i = 0; i < 4; i++) back.rect(18 + i * 18, 92, 36 + i * 18, HH, [9, 6, 8, 1][i]);
  for (let y = 110; y < 226; y += 14) back.rect(40, y, 96, y + 2, 9); // throat ribs
  back.poly([[100, 236], [60, 232], [26, 236], [8, 242], [2, 236], [12, 232], [2, 228], [14, 226], [30, 228], [62, 226], [100, 228]], 2); // forked tongue
  back.outlineInner();
  // --- body (drawn IN FRONT of the hero): stepped temple, black, frieze
  const body = new Pix(HW, HH);
  body.rect(MOUTH.wall, 40, HW, HH, 1);
  body.rect(MOUTH.wall - 8, 22, HW, 40, 1);  body.rect(MOUTH.wall + 16, 8, HW - 12, 22, 1); body.rect(MOUTH.wall + 50, 0, HW - 40, 8, 1);
  for (let x = MOUTH.wall + 2; x < HW - 4; x += 12) { body.rect(x, 26, x + 8, 34, 5); body.rect(x + 2, 28, x + 6, 32, 2); }   // skull-dot frieze
  for (let x = MOUTH.wall + 22; x < HW - 16; x += 16) { body.rect(x, 12, x + 6, 18, 4); }                                  // yellow roof studs
  for (let x = MOUTH.wall + 10; x < HW - 8; x += 18) body.tooth(x, 236, 10, 10, false, 3);                                  // teal flint fringe at base
  for (let y = 70; y < 210; y += 36) for (let x = MOUTH.wall + 26; x < HW - 20; x += 44) { body.rect(x, y, x + 16, y + 16, 2); body.rect(x + 4, y + 4, x + 12, y + 12, 1); body.rect(x + 6, y + 6, x + 10, y + 10, 4); } // red fret squares
  body.outlineInner(); body.silhouetteEdge();
  // --- upper jaw (moves down on the chomp)
  const up = new Pix(HW, 140);
  up.poly([[MOUTH.wall + 30, 30], [40, 30], [14, 38], [4, 52], [6, 70], [14, 84], [10, MOUTH.gum], [MOUTH.wall + 30, MOUTH.gum]], 1);
  up.ring(26, 40, 8, 13, 2, Math.PI * 0.9, Math.PI * 2.0);  up.ring(26, 40, 3, 6, 2); // curled snout scroll
  up.rect(10, MOUTH.gum - 6, MOUTH.wall + 8, MOUTH.gum, 2);                             // red gum
  up.circle(64, 54, 14, 5); up.circle(68, 56, 6, 1); up.ring(64, 54, 14, 16, 2);       // staring eye
  up.poly([[48, 36], [56, 26], [60, 34], [68, 22], [72, 34], [82, 24], [84, 38]], 4);    // flame brow
  for (let x = 22; x < MOUTH.wall; x += 12) up.tooth(x, MOUTH.gum, 10, 14, true, 5);
  up.tooth(10, MOUTH.gum, 12, 26, true, 5); up.rect(14, MOUTH.gum + 14, 20, MOUTH.gum + 20, 4);           // front fang w/ yellow tip
  up.outlineInner(); up.silhouetteEdge();
  // --- lower jaw (moves up on the chomp)
  const low = new Pix(HW, 60); const ly = 30;   // local y offset: lip at ly
  low.poly([[MOUTH.wall + 20, ly], [12, ly], [4, ly + 8], [8, ly + 20], [MOUTH.wall + 20, ly + 20]], 1);
  low.rect(10, ly, MOUTH.wall + 8, ly + 5, 2);
  for (let x = 24; x < MOUTH.wall; x += 12) low.tooth(x, ly, 10, 10, false, 5);
  low.tooth(10, ly, 12, 22, false, 5); low.rect(14, ly - 18, 20, ly - 12, 4);
  low.outlineInner(); low.silhouetteEdge();
  return { back: back.canvas(), body: body.canvas(), up: up.canvas(), low: low.canvas(), lowY: MOUTH.lowLip - ly };
}
let HOUSE_ART = null;

// ---------------------------------------------------------------- background
function srand(seed) { return () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; }
const FAR = [], NEAR = [];
(function () {
  const r = srand(7);
  for (let x = -200; x < WORLD_W * 0.2 + W + 400; x += 160 + r() * 260) {
    if (r() < 0.45) FAR.push({ x, kind: 'pyr', w: 120 + r() * 160, h: 60 + r() * 90 }); else FAR.push({ x, kind: 'ridge', w: 200 + r() * 240, h: 40 + r() * 70, seed: r() * 1e6 | 0 });
  }
  const r2 = srand(99);
  for (let x = -200; x < WORLD_W * 0.45 + W + 400; x += 220 + r2() * 360) NEAR.push({ x, w: 140 + r2() * 220, h: 30 + r2() * 60, seed: r2() * 1e6 | 0 });
})();
function drawSky() {
  const bands = 24;
  for (let i = 0; i < bands; i++) {
    const t = i / (bands - 1); const c = SKY_TOP.map((v, k) => Math.round(v + (SKY_BOT[k] - v) * t));
    g.fillStyle = css(c); g.fillRect(0, Math.floor(i * H / bands), W, Math.ceil(H / bands) + 1);
  }
}
function drawParallax() {
  const groundScr = -cam.y, base = H - groundOffset();
  const yF = Math.round(base + (groundScr - base) * 0.18), yN = Math.round(base + (groundScr - base) * 0.4);
  g.fillStyle = 'rgb(58,9,9)';
  for (const s of FAR) {
    const x = Math.round(s.x - cam.x * 0.2);
    if (x > W || x + s.w < 0) continue;
    if (s.kind === 'pyr') { const steps = 6; for (let i = 0; i < steps; i++) { const inset = i * s.w / (steps * 2.4); g.fillRect(Math.round(x + inset), yF - Math.round((i + 1) * s.h / steps), Math.round(s.w - inset * 2), Math.ceil(s.h / steps) + 1); } }
    else { const r = srand(s.seed); let hh = s.h * 0.5; for (let xx = 0; xx < s.w; xx += 8) { hh = clamp(hh + (r() - 0.5) * 18, 10, s.h); const k = Math.min(1, Math.min(xx, s.w - xx) / 60); g.fillRect(x + xx, yF - Math.round(hh * k), 8, Math.round(hh * k) + 1); } }
  }
  g.fillRect(0, yF, W, H);
  g.fillStyle = 'rgb(34,7,8)';
  for (const s of NEAR) {
    const x = Math.round(s.x - cam.x * 0.45); if (x > W || x + s.w < 0) continue;
    const r = srand(s.seed); let hh = s.h * 0.4;
    for (let xx = 0; xx < s.w; xx += 4) { hh = clamp(hh + (r() - 0.5) * 10, 6, s.h); const k = Math.min(1, Math.min(xx, s.w - xx) / 40); g.fillRect(x + xx, yN - Math.round(hh * k), 4, Math.round(hh * k) + 1); }
  }
  g.fillRect(0, yN, W, H);
  // minimal mist: two thin translucent bands drifting
  g.fillStyle = 'rgba(110,12,10,0.16)';
  const m = (clock * 12) % 400;
  for (let i = -1; i < 4; i++) { g.fillRect(Math.round(i * 400 - m), yN - 18, 260, 6); g.fillRect(Math.round(i * 400 + 180 - m * 0.7), yN - 8, 300, 4); }
}
function drawBlocks() {
  const x0 = cam.x - B, x1 = cam.x + W + B, y0 = cam.y - B, y1 = cam.y + H + B;
  for (const b of blocks) {
    if (b.x > x1 || b.x + b.w < x0 || b.y > y1 || b.y + b.h < y0) continue;
    const sx = Math.round(b.x - cam.x), sy = Math.round(b.y - cam.y);
    g.fillStyle = BLK; g.fillRect(sx, sy, B, B);
    const up = bmap.has(b.x + ',' + (b.y - B)), dn = bmap.has(b.x + ',' + (b.y + B)) || b.y + B === 0, lf = bmap.has((b.x - B) + ',' + b.y), rt = bmap.has((b.x + B) + ',' + b.y);
    g.fillStyle = up ? SEAM : EDGE; g.fillRect(sx, sy, B, 1);
    g.fillStyle = lf ? SEAM : EDGE; g.fillRect(sx, sy, 1, B);
    g.fillStyle = rt ? SEAM : EDGE; if (!rt) g.fillRect(sx + B - 1, sy, 1, B);
    if (!dn) { g.fillStyle = EDGE; g.fillRect(sx, sy + B - 1, B, 1); }
  }
}
function drawGround() {
  const sy = Math.round(0 - cam.y);
  if (sy < H) { g.fillStyle = BLK; g.fillRect(0, sy, W, H - sy); g.fillStyle = EDGE; g.fillRect(0, sy, W, 1); }
}
function drawSprite(anim, frameNo, x, y, face, white) {
  const img = (face < 0 ? anim.L : anim.R)[frameNo - 1];
  const ax = face < 0 ? anim.w - anim.ax : anim.ax;
  g.drawImage(white ? whiteOf(img) : img, Math.round(x - cam.x) - ax, Math.round(y - cam.y) - anim.gy);
}
function heroAnimFrame() {
  const h = hero, a = A.hero;
  if (h.low >= 0) { const e = seqAt(A.low, h.low, true); return [A.low, e.frame, 0]; }
  if (h.atk >= 0) { const e = seqAt(a.attack, h.atk, true); return [a.attack, e.frame, 0]; }
  if (!h.onGround) { const f = h.vy < -450 ? 3 : h.vy < 120 ? 4 : h.vy < 480 ? 5 : 6; return [a.jump, f, 0]; }
  if (h.landT > 0 && Math.abs(h.vx) < 40) return [a.jump, 7, 0];
  if (h.crouch) { if (Math.abs(h.vx) > 8) return [a.crawl, seqAt(a.crawl, songT).frame, 0]; return [a.crawl, 5, 0]; }
  if (Math.abs(h.vx) > 8) { if (Math.abs(h.vx) > WALK + 20) return [a.run, seqAt(a.run, songT).frame, 0]; return [a.walk_slow, seqAt(a.walk_slow, songT).frame, 0]; }
  const e = seqAt(a.idle, songT); const lab = e.label || '';
  return [a.idle, e.frame, lab.includes('shake a') ? 1 : lab.includes('shake b') ? -1 : 0];
}
function drawHero() {
  const h = hero; if (h.hidden) return;
  if (h.inv > 0 && h.flash <= 0 && Math.floor(h.inv * 14) % 2 === 0) return;   // blink while invulnerable
  const [anim, f, dx] = heroAnimFrame();
  drawSprite(anim, f, h.x + dx, h.y, h.face, h.flash > 0);
}
function drawSkels() {
  for (const s of skels) {
    if (!s.alive) continue;
    const e = seqAt(A.skel.left, songT);
    drawSprite(s.face < 0 ? A.skel.left : A.skel.right, e.frame, s.x, s.y, 1);
  }
}
function drawGore() {
  g.fillStyle = RED;
  for (const s of splats) { const x = s.x - cam.x, y = s.y - cam.y; if (x < -40 || x > W + 40 || y < -40 || y > H + 40) continue; g.fillRect(Math.round(x), Math.round(y), s.w, s.h); }
  for (const p of parts) {
    const x = Math.round(p.x - cam.x), y = Math.round(p.y - cam.y); if (x < -100 || x > W + 100 || y < -150 || y > H + 100) continue;
    g.save(); g.translate(x, y); g.rotate(p.rest ? p.rot : Math.round(p.rot / (Math.PI / 8)) * Math.PI / 8); g.drawImage(p.img, -Math.round(p.w / 2), -Math.round(p.h / 2)); g.restore();
  }
  for (const d of drops) { const x = Math.round(d.x - cam.x), y = Math.round(d.y - cam.y); g.fillRect(x, y, d.s, d.s + (Math.abs(d.vy) > 300 ? 1 : 0)); }
  for (const u of dusts) { g.fillStyle = css(P.white, Math.max(0, u.t * 1.6)); g.fillRect(Math.round(u.x - cam.x), Math.round(u.y - cam.y), u.s, u.s); }
}
function houseScreen() { return [Math.round(HOUSE.x - cam.x), Math.round(HOUSE.y - cam.y)]; }
function drawHouseBack() { const [x, y] = houseScreen(); if (x > W || x + HOUSE.w < 0) return; g.drawImage(HOUSE_ART.back, x, y); }
function drawHouseFront() {
  const [x, y] = houseScreen(); if (x > W || x + HOUSE.w < 0) return;
  g.drawImage(HOUSE_ART.body, x, y);
  const e = chomp <= 0 ? 0 : Math.min(1, chomp / 0.16);
  const k = e * e;
  g.drawImage(HOUSE_ART.low, x, y + HOUSE_ART.lowY - Math.round(k * 10));
  g.drawImage(HOUSE_ART.up, x, y + Math.round(k * 112));
}

// ---------------------------------------------------------------- pixel font + HUD
const FONT = {
  A: '.###.#...##...#######...##...##...#', B: '####.#...##...#####.#...##...#####.', C: '.#####....#....#....#....#.....####', D: '####.#...##...##...##...##...#####.',
  E: '######....#....####.#....#....#####', F: '######....#....####.#....#....#....', G: '.#####....#....#..###...##...#.###.', H: '#...##...##...#######...##...##...#',
  I: '#####..#....#....#....#....#..#####', J: '..###...#....#....#....#.#..#..##..', K: '#...##..#.#.#..##...#.#..#..#.#...#', L: '#....#....#....#....#....#....#####',
  M: '#...###.###.#.##.#.##...##...##...#', N: '#...###..##.#.##..###...##...##...#', O: '.###.#...##...##...##...##...#.###.', P: '####.#...##...#####.#....#....#....',
  Q: '.###.#...##...##...##.#.##..#..##.#', R: '####.#...##...#####.#.#..#..#.#...#', S: '.#####....#.....###.....#....#####.', T: '#####..#....#....#....#....#....#..',
  U: '#...##...##...##...##...##...#.###.', V: '#...##...##...##...##...#.#.#...#..', W: '#...##...##...##.#.##.#.###.###...#', X: '#...##...#.#.#...#...#.#.#...##...#',
  Y: '#...##...#.#.#...#....#....#....#..', Z: '#####....#...#...#...#...#....#####',
  0: '.###.#...##..###.#.###..##...#.###.', 1: '..#...##....#....#....#....#...###.', 2: '.###.#...#....#...#...#...#...#####', 3: '####.....#....#.###.....#....#####.',
  4: '#...##...##...######....#....#....#', 5: '######....####.....#....##...#.###.', 6: '.###.#....#....####.#...##...#.###.', 7: '#####....#...#...#....#....#....#..',
  8: '.###.#...##...#.###.#...##...#.###.', 9: '.###.#...##...#.####....#....#.###.',
  '.': '................................#..', ':': '.......#...................#.......', '!': '..#....#....#....#....#.........#..', '-': '................###................',
  '/': '....#....#...#...#...#...#....#....', "'": '..#....#...........................', '(': '...#...#...#....#....#.....#.....#.', ')': '.#.....#.....#....#....#...#...#...',
  '+': '.......#....#..#####..#....#.......', ' ': ''
};
function textW(str, s) { return str.length * 6 * s - s; }
function text(str, x, y, s = 2, col = WHT, outline = BLK, align = 'left') {
  str = String(str).toUpperCase();
  if (align === 'center') x -= textW(str, s) / 2; else if (align === 'right') x -= textW(str, s);
  x = Math.round(x); y = Math.round(y);
  const pass = (ox, oy, c) => {
    g.fillStyle = c;
    for (let i = 0; i < str.length; i++) {
      const gl = FONT[str[i]]; if (!gl) continue;
      for (let j = 0; j < gl.length; j++) if (gl[j] === '#') g.fillRect(x + i * 6 * s + (j % 5) * s + ox, y + Math.floor(j / 5) * s + oy, s, s);
    }
  };
  if (outline) for (const [ox, oy] of [[-s, 0], [s, 0], [0, -s], [0, s], [s, s], [-s, s], [s, -s], [-s, -s]]) pass(ox, oy, outline);
  pass(0, 0, col);
}
let HEART_ART = null;
// Codex-style sacrificial heart glyph (yollotl): rounded red organ, stubby vessel tubes with white rims, yellow highlight band, teal drop.
function buildHearts() {
  const Wd = 27, Hd = 33;
  const shape = (p, body, tube, rim, band, drop, line) => {
    for (const [x0, y0, x1] of [[6, 4, 10], [11, 1, 15], [17, 5, 21]]) {              // stubby vessel tubes, outlined, open white rims
      p.rect(x0 - 1, y0 - 1, x1 + 1, 11, line); p.rect(x0, y0, x1, 11, tube); p.rect(x0, y0, x1, y0 + 2, rim); p.rect(x0 + 1, y0 + 1, x1 - 1, y0 + 2, line);
    }
    p.poly([[2, 16], [4, 11.5], [9, 8.5], [14, 9.5], [19, 8.5], [23.5, 11.5], [25, 16], [24, 21], [19, 26], [14.5, 29.5], [11.5, 29.5], [7, 26], [3, 21]], body);  // rounded organ
    if (band) { p.poly([[4.5, 15], [8, 11.8], [13, 12.6], [19, 11.8], [22.5, 15], [20, 15.6], [13, 14.6], [7, 15.6]], band); p.rect(6, 18, 8, 23, rim); p.rect(8, 23, 9, 25, rim); }   // yellow band + white highlight
    if (drop) { p.rect(12, 29, 14, 30, drop); p.rect(11, 30, 15, 32, drop); }          // teal drop of precious water
  };
  const full = new Pix(Wd, Hd); shape(full, 2, 2, 5, 4, 3, 1); full.outlineInner(); full.silhouetteEdge(1);
  const empty = new Pix(Wd, Hd); shape(empty, 1, 1, 1, 0, 0, 1); empty.silhouetteEdge(2);
  return { full: full.canvas(), empty: empty.canvas(), w: Wd + 2, h: Hd + 2 };
}
function heart(x, y, full) { g.drawImage(full ? HEART_ART.full : HEART_ART.empty, Math.round(x), Math.round(y)); }
const HEART = ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'];
function heartOld(x, y, full) {
  const s = 3;
  for (let r = 0; r < HEART.length; r++) for (let c = 0; c < 7; c++) if (HEART[r][c] === '#') {
    g.fillStyle = BLK; g.fillRect(x + c * s - 2, y + r * s - 2, s + 4, s + 4);
  }
  for (let r = 0; r < HEART.length; r++) for (let c = 0; c < 7; c++) if (HEART[r][c] === '#') {
    g.fillStyle = full ? RED : 'rgb(60,12,10)'; g.fillRect(x + c * s, y + r * s, s, s);
  }
  if (full) { g.fillStyle = WHT; g.fillRect(x + 3, y + 3, 3, 3); }
}
function drawHUD() {
  for (let i = 0; i < 3; i++) heart(10 + i * 30, 6, i < hero.hp);
  text('SKULLS ' + kills + '/' + skels.length, 108, 16, 2, YEL);
  // beat indicator (172 BPM): 4 pips, downbeat in teal
  const bt = Math.floor(songT / BEAT) % 4, ph = (songT % BEAT) / BEAT;
  for (let i = 0; i < 4; i++) {
    const on = i === bt, sz = on ? (ph < 0.25 ? 14 : 12) : 10, x = W - 120 + i * 26 - sz / 2, y = 24 - sz / 2;
    g.fillStyle = BLK; g.fillRect(x - 2, y - 2, sz + 4, sz + 4);
    g.fillStyle = on ? (i === 0 ? TEAL : YEL) : 'rgb(70,14,12)'; g.fillRect(x, y, sz, sz);
  }
  text('172', W - 176, 18, 2, WHT);
  if (state === 'play' && runTime < 9) {
    const a = runTime < 7 ? 1 : (9 - runTime) / 2; g.globalAlpha = a;
    if (touchUI) { const a = 'ARROW WALK  DOUBLE-TAP RUN', b = 'ATK STRIKE  DOWN+ATK LOW STRIKE'; text(a, W / 2, 46, fitS(a, 2), WHT, BLK, 'center'); text(b, W / 2, 66, fitS(b, 2), WHT, BLK, 'center'); }
    else {
      const a = 'ARROWS/AD WALK  DOUBLE-TAP RUN (OR SHIFT)  DOWN/S CRAWL', b = 'SPACE/W/UP JUMP  CLICK / J STRIKE  DOWN+STRIKE = LOW STRIKE';
      text(a, W / 2, H - 46, fitS(a, 2), WHT, BLK, 'center'); text(b, W / 2, H - 24, fitS(b, 2), WHT, BLK, 'center');
    }
    g.globalAlpha = 1;
  }
  if (state === 'dead') text('SLAIN', W / 2, H / 2 - 40, fitS('SLAIN', 6), RED, BLK, 'center');
}
function gradientFull() { drawSky(); }
function drawTitle() {
  g.fillStyle = 'rgba(8,5,8,0.55)'; g.fillRect(0, 0, W, H);
  const sub = 'TEST LEVEL - THE DESCENT BEGINS', go = touchUI ? 'TAP TO START' : 'PRESS ENTER OR CLICK', hint = 'ARROWS/AD WALK  2X TAP RUN  DOWN CRAWL  SPACE JUMP  CLICK / J STRIKE';
  text('MICTLAN', W / 2, ty(120), Math.min(fitS('MICTLAN', 12), Math.max(6, ty(12))), YEL, BLK, 'center');
  text(sub, W / 2, ty(236), fitS(sub, 3), WHT, BLK, 'center');
  if (Math.floor(clock * 2) % 2 === 0) text(go, W / 2, ty(300), fitS(go, 4), TEAL, BLK, 'center');
  if (!touchUI) text(hint, W / 2, ty(470), fitS(hint, 2), WHT, BLK, 'center');
}
function drawClear() {
  drawSky();
  const a = A.hero.idle, e = seqAt(a, songT);
  const gl = ty(396), l1 = 'THE JAWS OF MICTLAN TAKE YOU DEEPER';
  g.drawImage(a.R[e.frame - 1], Math.round(W / 2 - a.ax), gl - a.gy);
  g.fillStyle = BLK; g.fillRect(0, gl, W, H - gl); g.fillStyle = EDGE; g.fillRect(0, gl, W, 1);
  text('LEVEL CLEAR', W / 2, ty(60) - (H < 540 ? 30 : 0), Math.min(fitS('LEVEL CLEAR', 9), Math.max(5, ty(9))), YEL, BLK, 'center');
  text(l1, W / 2, ty(150) - (H < 540 ? 26 : 0), fitS(l1, 3), WHT, BLK, 'center');
  const t = Math.floor(runTime), mm = Math.floor(t / 60), ss = String(t % 60).padStart(2, '0');
  const l2 = 'SKULLS ' + kills + '/' + skels.length + '    TIME ' + mm + ':' + ss + '    FALLS ' + deaths, l3 = touchUI ? 'TAP TO DESCEND AGAIN' : 'PRESS ENTER OR CLICK TO DESCEND AGAIN';
  text(l2, W / 2, ty(196) - (H < 540 ? 26 : 0), fitS(l2, 3), RED, BLK, 'center');
  if (Math.floor(clock * 2) % 2 === 0) text(l3, W / 2, ty(440) + (H < 540 ? 10 : 0), fitS(l3, 3), TEAL, BLK, 'center');
  if (clearT < 0.6) { g.fillStyle = `rgba(8,5,8,${1 - clearT / 0.6})`; g.fillRect(0, 0, W, H); }
}

// ---------------------------------------------------------------- camera
function updateCam(dt, snap) {
  const h = hero;
  const look = Math.round(Math.min(80, W * 0.07));                               // a little look-ahead in the facing direction
  const small = W < 960, minX = small ? Math.round(160 - W * 0.4) : 0;          // small screens may look a bit past the left wall so the hero isn't under the d-pad
  const tx = clamp(h.x - W * (small ? 0.4 : 0.42) + h.face * look, minX, WORLD_W - W);
  const gScr = H - groundOffset();                                       // ground line on screen (460 on desktop)
  const ty = Math.min(-gScr, h.y - Math.round(H * 0.70));
  const k = snap ? 1 : 1 - Math.exp(-dt * 6), ky = snap ? 1 : 1 - Math.exp(-dt * 4);
  cam.x += (tx - cam.x) * k; cam.y += (ty - cam.y) * ky;
}

// ---------------------------------------------------------------- autopilot (demo / tests): presses the same virtual keys a player would
let apAttackCD = 0, apCrawlUntil = 0;
function runAutopilot(dt) {
  for (const k in virt) virt[k] = false;
  if (state !== 'play') return;
  const h = hero; virt.right = true; virt.run = runTime > 2.4;    // demo: tip-toe walk first, then run (Shift)
  apAttackCD -= dt;
  let threat = null;
  for (const s of skels) if (s.alive) { const dx = s.x - h.x; if (dx > -40 && dx < 175 && Math.abs(s.y - h.y) < 90) threat = s; }
  if (threat && (!h.crouch || canStand(h))) {
    const dx = threat.x - h.x;
    if (dx < 135) virt.right = false;
    if (h.atk < 0 && apAttackCD <= 0 && dx < 165) { virt.attack = true; apAttackCD = 0.3; }
    if (h.atk >= 0) virt.right = false;
    return;
  }
  // overhang ahead at head height → crawl under it
  const head = blocks.find(b => b.x - (h.x + h.w / 2) < 40 && b.x + b.w > h.x - h.w / 2 && b.y + b.h < h.y - 40 && b.y + b.h > h.y - 125);
  if (head || (h.crouch && !canStand(h))) { virt.down = true; return; }
  // wall ahead → jump
  const wall = overlapsSolid(h.x + h.w / 2 + 2, h.y - 60, h.x + h.w / 2 + 26, h.y - 1);
  if (!h.onGround && h.vy < 0) virt.jump = !!virtPrev.jump;            // keep holding for a full-height jump
  else if (wall && h.onGround) virt.jump = !virtPrev.jump;             // tap again if still blocked
}

// ---------------------------------------------------------------- main loop
let last = 0;
function step(dt) {
  clock += dt;
  if (isPortrait()) return;                         // paused while the phone is upright
  if (autopilot) runAutopilot(dt);
  if (state === 'title') { songT += dt * 1000; if (pressed.start || pressed.jump || pressed.attack) { state = 'play'; } updateCam(dt, true); return; }
  if (state === 'clear') { songT += dt * 1000; clearT += dt; if ((pressed.start || pressed.attack || pressed.jump) && clearT > 0.8) { reset(); state = 'play'; } return; }
  if (hitstop > 0) { hitstop -= dt; return; }
  songT += dt * 1000;
  const beatIdx = Math.floor(songT / BEAT), newBeat = beatIdx !== prevBeat; prevBeat = beatIdx;
  if (state === 'play' || state === 'enter') runTime += dt;
  if (state !== 'dead') updateHero(dt); else { hero.deadT += dt; if (hero.deadT > 1.8) respawn(); }
  updateSkels(dt, newBeat, beatIdx);
  updateGore(dt);
  for (const p of pickups) if (!p.taken && state === 'play' && Math.abs(hero.x - p.x) < 30 && hero.y - hero.h < p.y + 14 && hero.y > p.y - 14 && hero.hp < 3) { p.taken = true; hero.hp++; dust(p.x, p.y + 10, 8, 30); }
  // reaching the jaws
  if (state === 'play' && hero.y <= PYR_TOP + 1 && hero.x > HOUSE.x + 4) { state = 'enter'; enterT = 0; hero.atk = -1; hero.crouch = false; }
  if (state === 'enter') {
    enterT += dt; if (hero.vx > WALK) hero.vx = Math.max(WALK, hero.vx - 900 * dt);   // tip-toe into the mouth
    if (hero.x > HOUSE.x + MOUTH.wall + 70) { hero.hidden = true; hero.vx = 0; }
    if (hero.hidden && chomp <= 0 && newBeat) { chomp = 0.0001; }
    if (chomp > 0) { const before = chomp; chomp += dt; if (before < 0.16 && chomp >= 0.16) { shakeAmt = 12; dust(HOUSE.x + 50, PYR_TOP, 14, 80); } }
    if (chomp > 1.3) { state = 'clear'; clearT = 0; }
  }
  updateCam(dt, false);
  shakeAmt *= Math.exp(-dt * 9);
}
function drawRotate() {
  drawSky();
  const cx = Math.round(W / 2), cy = Math.round(H * 0.38), pw = 46, ph = 80;   // phone glyph turning sideways
  const t = (clock % 2) < 1;
  const [w, h] = t ? [pw, ph] : [ph, pw];
  g.fillStyle = BLK; g.fillRect(cx - w / 2 - 3, cy - h / 2 - 3, w + 6, h + 6);
  g.fillStyle = WHT; g.fillRect(cx - w / 2, cy - h / 2, w, h);
  g.fillStyle = TEAL; g.fillRect(cx - w / 2 + 5, cy - h / 2 + 5, w - 10, h - 10);
  g.fillStyle = RED; g.fillRect(cx + (t ? -4 : w / 2 - 9), cy + (t ? h / 2 - 9 : -4), 8, 8);
  const a = 'ROTATE TO', b = 'LANDSCAPE';
  text(a, W / 2, Math.round(H * 0.62), fitS(a, 5), YEL, BLK, 'center');
  text(b, W / 2, Math.round(H * 0.62) + fitS(a, 5) * 9, fitS(b, 5), YEL, BLK, 'center');
}
function render() {
  if (isPortrait()) { drawRotate(); return; }
  if (state === 'clear') { drawClear(); return; }
  const sx = (Math.random() - .5) * shakeAmt * 2, sy = (Math.random() - .5) * shakeAmt * 2;
  const cx = cam.x, cy = cam.y; cam.x = Math.round(cam.x + sx); cam.y = Math.round(cam.y + sy);
  drawSky(); drawParallax();
  drawGround(); drawBlocks();
  drawHouseBack();
  drawSkels();
  drawHero();
  drawHouseFront();
  drawGore();
  for (const p of pickups) if (!p.taken) { const bob = (songT % BEAT) < BEAT * 0.25 ? -3 : 0; g.drawImage(HEART_ART.full, Math.round(p.x - cam.x - 13), Math.round(p.y - cam.y - 15 + bob)); }
  cam.x = cx; cam.y = cy;
  drawHUD();
  if (state === 'title') drawTitle();
}
function frame(ts) {
  const dt = Math.min(0.05, last ? (ts - last) / 1000 : 1 / 60); last = ts;
  // fixed sub-steps for stable collisions
  const n = Math.ceil(dt / (1 / 120)); for (let i = 0; i < n; i++) { step(dt / n); for (const k in pressed) pressed[k] = false; virtPrev = Object.assign({}, virt); }
  render();
  vctx.drawImage(buf, 0, 0, view.width, view.height);
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- boot
async function boot() {
  for (const [name, def] of Object.entries(M.hero)) A.hero[name] = buildAnim(def, await Promise.all(def.frames.map(loadImg)));
  const sk = M.skeleton;
  A.skel.left = buildAnim({ ...sk.skank_left, sequence: sk.sequence }, await Promise.all(sk.skank_left.frames.map(loadImg)));
  A.skel.right = buildAnim({ ...sk.skank_right, sequence: sk.sequence }, await Promise.all(sk.skank_right.frames.map(loadImg)));
  for (const p of M.gore) { const img = await loadImg(p.file); A.gore.push({ ...p, R: img, L: mirrored(img) }); }
  HOUSE_ART = buildHouse(); buildLowStrike(); HEART_ART = buildHearts();
  if (qs.get('autostart') === '1') state = 'play';
  if (qs.get('demo') === '1') { autopilot = true; state = 'play'; }
  requestAnimationFrame(frame);
}
// debug / test hooks
window.MICTLAN = {
  get state() { return state; }, get hero() { return hero; }, get skels() { return skels; }, get parts() { return parts; }, get splats() { return splats; },
  get kills() { return kills; }, get fsRequests() { return fsRequests; }, get W() { return W; }, get H() { return H; }, get viewScale() { return viewScale; },
  heroCssHeight(animName, frameNo) { let [an, f] = heroAnimFrame(); if (animName) { an = A.hero[animName]; f = frameNo; } const im = an.R[f - 1]; const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data; let t = -1, b = -1; for (let y = 0; y < c.height; y++) for (let i = 0; i < c.width; i++) if (d[(y * c.width + i) * 4 + 3]) { if (t < 0) t = y; b = y; } const r = view.getBoundingClientRect(); return (b - t + 1) * r.height / H; }, get chomp() { return chomp; }, get cam() { return cam; }, get songT() { return songT; },
  autopilot(on) { autopilot = on; if (!on) for (const k in virt) virt[k] = false; },
  teleport(x, y = 0) { hero.x = x; hero.y = y; hero.vx = hero.vy = 0; updateCam(0, true); },
  god() { hero.hp = 99; }, start() { state = 'play'; }, HOUSE, PYR_TOP, WORLD_W, blocks,
};
boot().catch(e => { console.error(e); g.fillStyle = '#000'; g.fillRect(0, 0, W, H); });
})();
