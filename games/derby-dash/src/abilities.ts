import { ABILITY, COINS, GACHA, HORSE, MAX_SLOTS, SLOT_PRICES, SLOTS, type Rarity } from './config'
import { canBeHit, type Horse } from './horse'
import { clamp, dot, fromAngle, rand, wrapAngle, type Vec } from './math'
import { blast, vestZap, type PhysEvent } from './physics'
import { locate, sample, type Track } from './track'
import { isOwner } from './owner'

/** 'roomba' is the Robot Horse (kept the old id so roomba owners keep it). */
export type AbilityId = 'grapple' | 'ball' | 'roomba' | 'banana' | 'fireball' | 'emp' | 'hay' | 'papaya' | 'rocket' | 'nade' | 'meteor' | 'venom' | 'hack' | 'vest'

export interface AbilityDef { id: AbilityId; name: string; icon: string; rarity: Rarity; desc: string }

export const ABILITIES: AbilityDef[] = [
  { id: 'ball', name: 'Spiked Soccer Ball', icon: '⚽', rarity: 'C', desc: 'Bounces down the track faster than any horse. Rivals it hits get knocked backwards.' },
  { id: 'banana', name: 'Banana Peel of Doom', icon: '🍌', rarity: 'C', desc: 'Drop it behind you. Whoever steps on it spins out of control: they can only pick their speed.' },
  { id: 'rocket', name: 'Rocket Hooves', icon: '🚀', rarity: 'C', desc: `Rockets on your hooves: a ${ABILITY.rocketSeconds}s speed boost as strong as the catch-up boost (+${Math.round((HORSE.boostSpeedMul - 1) * 100)}% top speed).` },
  { id: 'fireball', name: 'Fireball', icon: '🔥', rarity: 'R', desc: 'A fireball that bounces around the track for 4.6s, burning through horses. Rivals it touches crawl at 35% speed for 3.5s.' },
  { id: 'hay', name: 'Orbiting Hay', icon: '🌾', rarity: 'R', desc: '3 sharp hay bundles orbit you for 8s. Each one that touches a rival slows it to 0.75x for 3s, and hits stack. Get hit by all 3 and you explode (a short stun, no catch-up boost).' },
  { id: 'vest', name: 'Electric Vest', icon: '🦺', rarity: 'R', desc: `Passive: always on, no button. Any horse that explodes you explodes too, and your own explosion is a bit shorter (${Math.round(ABILITY.vestMul * 100)}% of normal).` },
  { id: 'nade', name: 'Electricity-nade', icon: '🌩️', rarity: 'R', desc: `Tap the track to throw it. It lands in ${ABILITY.nadeFlight}s and stuns rivals near it, and the shock jumps between horses that are close together. Stunned ${ABILITY.nadeStunSeconds}s, then ${ABILITY.nadeSlowMul}x speed for ${ABILITY.nadeSlowSeconds}s.` },
  { id: 'roomba', name: 'Robot Horse', icon: '🤖', rarity: 'SR', desc: `A metal horse a little faster than any real one. It follows the track and hunts the nearest rival for up to ${ABILITY.robotSeconds}s. When it catches them, they explode.` },
  { id: 'emp', name: 'EMP', icon: '⚡', rarity: 'SR', desc: `An electric pulse around you. Every rival inside the ring is stunned for ${ABILITY.empStunSeconds}s, then runs at ${ABILITY.empSlowMul}x speed for ${ABILITY.empSlowSeconds}s. While they're stunned you turn into a ghost and gallop straight through horses.` },
  { id: 'venom', name: 'Venom Bomb', icon: '🧪', rarity: 'SR', desc: `Tap the track to throw it. It splashes a venom pool as wide as the track for ${ABILITY.venomSeconds}s. Horses in it are slowed to ${Math.round(ABILITY.venomSlowMul * 100)}% and wobble a little, like a much weaker banana peel. You're immune.` },
  { id: 'grapple', name: 'Grappling Hook', icon: '🪝', rarity: 'SSR', desc: `Hooks up to ${ABILITY.grappleMaxTargets} of the nearest rivals in range at once and reels them in. Each one that reaches you gets a mini explosion: a short stun and no catch-up boost.` },
  { id: 'hack', name: 'Hacking Interface', icon: '💻', rarity: 'SSR', desc: `Hacks the nearest rival: for ${ABILITY.hackSeconds}s you get a purple copy of your steering arrow to drive it (arrow keys, or drag on the right half on phone). Then it explodes, with no catch-up boost.` },
  { id: 'papaya', name: 'Papaya-Bomb', icon: '🥭', rarity: 'SSR', desc: `Tap the track to throw it. It lands ${ABILITY.papayaFlight}s later and explodes in a big radius: rivals there are stunned ${ABILITY.papayaStunSeconds}s with no catch-up boost. Then it splats into ${ABILITY.papayaChunks} papaya chunks that fly out and pop: each chunk stuns a rival it lands on for ${ABILITY.papayaChunkStunSeconds}s.` },
  { id: 'meteor', name: 'Meteor Storm', icon: '☄️', rarity: 'SSR', desc: `Summons ${ABILITY.meteorCount} meteors that rain down all over the track for ${ABILITY.meteorSeconds}s. A red marker shows where each one lands. Any rival a meteor hits is stunned ${ABILITY.meteorStunSeconds}s with no catch-up boost. You're immune.` },
]
export const abilityDef = (id: AbilityId) => ABILITIES.find((a) => a.id === id)!

// ---- Save data (coins, unlocked abilities, equipped slots) -----------------------------------

export interface Save { coins: number; owned: Record<AbilityId, boolean>; equipped: (AbilityId | null)[]; /** Ability slots bought (1..MAX_SLOTS). */ slots: number }
const KEY = 'derby.save'
const IDS: AbilityId[] = ['grapple', 'ball', 'roomba', 'banana', 'fireball', 'emp', 'hay', 'papaya', 'rocket', 'nade', 'meteor', 'venom', 'hack', 'vest']
/** Abilities that are aimed: press, then tap/click the track. */
export const AIMED: AbilityId[] = ['papaya', 'nade', 'venom']
/** Passive abilities: always on while equipped, no button press. */
export const PASSIVE: AbilityId[] = ['vest']

export function loadSave(): Save {
  let s: Partial<Save> & { inv?: Partial<Record<AbilityId, number>> } = {}
  try { s = JSON.parse(localStorage.getItem(KEY) || '{}') } catch { s = {} }
  const owned = Object.fromEntries(IDS.map((id) => [id, !!(s.owned && s.owned[id]) || ((s.inv && s.inv[id]) || 0) > 0])) as Record<AbilityId, boolean>
  // v5 saves had charges: anything with charges left is now unlocked for good.
  let slots = clamp(Math.floor(Number(s.slots) || SLOTS), SLOTS, MAX_SLOTS)
  // Owner mode overrides ownership + slots in memory only (stored progress is left alone).
  // Built from ABILITIES so any ability added later is included automatically.
  if (isOwner()) { for (const a of ABILITIES) owned[a.id] = true; slots = MAX_SLOTS }
  const equipped = Array.from({ length: slots }, (_, i) => {
    const e = s.equipped && s.equipped[i]
    return e && owned[e] ? e : null
  })
  return { coins: typeof s.coins === 'number' ? s.coins : COINS.start, owned, equipped, slots }
}
export function storeSave(s: Save) {
  let owned = s.owned, slots = s.slots
  if (isOwner()) {
    // Keep the real (non-owner) ownership and slot count on disk.
    let p: Partial<Save> = {}
    try { p = JSON.parse(localStorage.getItem(KEY) || '{}') } catch { p = {} }
    owned = (p.owned || {}) as Record<AbilityId, boolean>
    slots = clamp(Math.floor(Number(p.slots) || SLOTS), SLOTS, MAX_SLOTS)
  }
  localStorage.setItem(KEY, JSON.stringify({ coins: s.coins, owned, equipped: s.equipped, slots }))
}

/** Price of the next ability slot, or null at MAX_SLOTS. */
export function nextSlotPrice(s: Save): number | null { return s.slots >= MAX_SLOTS ? null : SLOT_PRICES[s.slots - 1] ?? null }

/** Buy one more ability slot (🪙1000 for the 2nd, 🪙10000 for the 3rd). False if maxed or too poor. */
export function buySlot(s: Save): boolean {
  const price = nextSlotPrice(s)
  if (price === null || s.coins < price) return false
  s.coins -= price
  s.slots++
  while (s.equipped.length < s.slots) s.equipped.push(null)
  storeSave(s)
  return true
}

export interface RollResult { id: AbilityId; rarity: Rarity; dupe: boolean; refund: number }

/** Debug/test hook: the next roll(s) give these abilities. */
export const forcedRolls: AbilityId[] = []

/** Pick a rarity by the GACHA rates, then an ability of that rarity at random. */
export function rollAbility(rng = Math.random): AbilityId {
  const forced = forcedRolls.shift()
  if (forced) return forced
  return gachaPick(rng)
}

/** The gacha odds themselves (no forced test rolls): rarity by GACHA.rates, then uniform within that
 *  rarity. Shared by Magic Shop rolls and by rival horses picking their race ability, so a rival has an
 *  SSR exactly as often as you roll one. */
export function gachaPick(rng = Math.random): AbilityId {
  const total = (Object.values(GACHA.rates) as number[]).reduce((a, b) => a + b, 0)
  let x = rng() * total
  let rarity: Rarity = 'C'
  for (const r of GACHA.order) { x -= GACHA.rates[r]; if (x < 0) { rarity = r; break } }
  const pool = ABILITIES.filter((a) => a.rarity === rarity)
  return pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))].id
}

/** Spend GACHA.price coins on one roll. New ability: unlocked for good (auto-equips into an empty slot).
 *  Duplicate: refunds GACHA.dupeRefund[rarity] coins. Null if you can't afford it. */
export function roll(s: Save): RollResult | null {
  if (s.coins < GACHA.price) return null
  s.coins -= GACHA.price
  const id = rollAbility()
  const rarity = abilityDef(id).rarity
  const dupe = !!s.owned[id]
  let refund = 0
  if (dupe) { refund = GACHA.dupeRefund[rarity]; s.coins += refund }
  else {
    s.owned[id] = true
    if (!s.equipped.includes(id)) { const free = s.equipped.indexOf(null); if (free >= 0) s.equipped[free] = id }
  }
  storeSave(s)
  return { id, rarity, dupe, refund }
}

/** Put an owned ability into a slot (slot 0 by default). An ability sits in one slot at most. */
export function equip(s: Save, id: AbilityId, slot = 0) {
  if (slot < 0 || slot >= s.slots || !s.owned[id]) return
  s.equipped = s.equipped.map((e) => (e === id ? null : e))
  s.equipped[slot] = id
  storeSave(s)
}

export function raceReward(place: number, kills: number) {
  const base = COINS.place[Math.min(place, COINS.place.length) - 1]
  return { base, bonus: kills * COINS.perKill, total: base + kills * COINS.perKill }
}

// ---- In-race objects --------------------------------------------------------------------------

export type Item = { owner: number } & (
  | { kind: 'ball'; pos: Vec; vel: Vec; t: number; life: number; r: number; spin: number; hitCd: Map<number, number>; hits: number }
  | { kind: 'fireball'; pos: Vec; vel: Vec; t: number; life: number; r: number; hitCd: Map<number, number>; hits: number }
  /** Robot Horse: runs in track coordinates (s along, lat across) so it never leaves the track. `target` = horse id or -1. */
  | { kind: 'robot'; pos: Vec; heading: number; s: number; lat: number; t: number; life: number; r: number; speed: number; target: number; hits: number; gait: number }
  /** Electricity-nade: flies, lands, then shows the lightning `links` (from = horse id, or -1 for the landing spot). */
  | { kind: 'nade'; from: Vec; to: Vec; pos: Vec; z: number; t: number; life: number; r: number; done: boolean; hits: number; links: { from: number; to: number; depth: number }[] }
  | { kind: 'banana'; pos: Vec; t: number; life: number; r: number; heading: number }
  /** Venom Bomb: flies to `to`, then a pool of radius r lies there until `life`. */
  | { kind: 'venom'; from: Vec; to: Vec; pos: Vec; z: number; t: number; life: number; r: number; done: boolean; hits: number; hit: Set<number> }
  /** Hacking Interface: `target` is driven by the hacker (player: second arrow; bot: steering tug) until `life`, then explodes. */
  | { kind: 'hack'; target: number; t: number; life: number; done: boolean; aimOff: number; reAim: number; hits: number }
  /** Electric Vest retaliation zap (visual): from the wearer to the horse it blew up. */
  | { kind: 'vestzap'; wearer: number; victim: number; t: number; life: number }
  | { kind: 'hook'; target: number; t: number; life: number; done: boolean; /** 'hit' = reached you and exploded, 'broken' = pull interrupted. */ result: '' | 'hit' | 'broken' }
  | { kind: 'emp'; pos: Vec; t: number; life: number; r: number; hits: number }
  | { kind: 'hay'; t: number; life: number; phase: number; hit: Set<number>[]; hits: number; pts: Vec[] }
  /** Meteor Storm: `drops` land at time `at`; `pos` is picked when the warning marker appears (at - meteorWarn). */
  | { kind: 'meteor'; t: number; life: number; drops: MeteorDrop[]; hits: number }
  | { kind: 'papaya'; from: Vec; to: Vec; pos: Vec; z: number; t: number; life: number; r: number; done: boolean; hits: number }
  /** Papaya chunk (cluster splat): arcs from the papaya's landing spot to `to` in `flight` s, then pops (radius r). */
  | { kind: 'papchunk'; from: Vec; to: Vec; pos: Vec; z: number; t: number; flight: number; life: number; r: number; done: boolean; hits: number; spin: number; tint: number })

export interface MeteorDrop { at: number; aimed: boolean; pos: Vec | null; done: boolean; hit: number[]; tilt: number }

/** `player`: the player is involved (used it, got hit, or scored), so it's worth a toast + sound. */
export interface AbilityNotice { text: string; sound?: 'meteor' | 'zap' | 'whoosh' | 'boing' | 'sizzle' | 'slip'; player: boolean }

/** Runs everyone's abilities during a race: the player's and the bots'. An item never hurts its owner. */
export class AbilitySystem {
  items: Item[] = []
  notices: AbilityNotice[] = []
  /** Uses per ability this race (tests / stats). */
  used: Record<string, number> = {}

  constructor(private tr: Track, private horses: Horse[], private player: Horse) {}

  private rivalsOf(o: number) { return this.horses.filter((h) => h.id !== o && !h.finished) }
  private say(text: string, player: boolean, sound?: AbilityNotice['sound']) { this.notices.push({ text, player, sound }) }

  /** True if the straight line a -> b stays on the track (doesn't cut across the infield / over a fence). */
  lineOnTrack(a: Horse, b: Horse): boolean {
    const d = Math.hypot(b.pos.x - a.pos.x, b.pos.y - a.pos.y)
    const n = Math.max(1, Math.ceil(d / 25))
    let idx = a.trackIdx
    for (let k = 1; k < n; k++) {
      const q = { x: a.pos.x + (b.pos.x - a.pos.x) * k / n, y: a.pos.y + (b.pos.y - a.pos.y) * k / n }
      const loc = locate(this.tr, q, idx)
      if (Math.abs(loc.lat) > this.tr.halfWidth + 4) return false
      idx = loc.i
    }
    return true
  }

  /** Nearest hookable rival within the hook's straight-line range with a clear line along the track, or null. */
  grappleTarget(o: Horse): Horse | null { return this.grappleTargets(o, 1)[0] ?? null }

  /** v13: up to `max` hookable rivals, nearest first (each in range with a clear line, not already hooked by o). */
  grappleTargets(o: Horse, max: number = ABILITY.grappleMaxTargets): Horse[] {
    const busy = new Set(this.items.filter((it) => it.kind === 'hook' && !it.done).map((it) => (it as { target: number }).target))
    const cands = this.rivalsOf(o.id)
      .filter((h) => canBeHit(h) && !busy.has(h.id))
      .map((h) => ({ h, d: Math.hypot(h.pos.x - o.pos.x, h.pos.y - o.pos.y) }))
      .filter((c) => c.d <= ABILITY.grappleRange)
      .sort((x, y) => x.d - y.d)
    const out: Horse[] = []
    for (const c of cands) { if (out.length >= max) break; if (this.lineOnTrack(o, c.h)) out.push(c.h) }
    return out
  }

  /** Nearest rival the Hacking Interface can take over (normal, not already hacked), or null. */
  hackTarget(o: Horse): Horse | null {
    let best: Horse | null = null, bd = ABILITY.hackRange
    for (const h of this.rivalsOf(o.id)) {
      if (!canBeHit(h) || h.hackedBy >= 0) continue
      const d = Math.hypot(h.pos.x - o.pos.x, h.pos.y - o.pos.y)
      if (d <= bd) { bd = d; best = h }
    }
    return best
  }

  /** Venom pool radius on this track: as wide as the track. */
  get venomRadius() { return this.tr.halfWidth * 2 * ABILITY.venomRadiusTrackWidths }

  /** Bots: drop venom where a rival ahead (or the player) will be when it lands. Null if nobody is in range. */
  venomTarget(o: Horse): Vec | null {
    let best: Vec | null = null, bd = Infinity
    for (const h of this.rivalsOf(o.id)) {
      if (!canBeHit(h) || !(h.isPlayer || h.progress > o.progress)) continue
      const guess = { x: h.pos.x + h.vel.x * ABILITY.venomFlight, y: h.pos.y + h.vel.y * ABILITY.venomFlight }
      const d = Math.hypot(guess.x - o.pos.x, guess.y - o.pos.y)
      if (d > ABILITY.venomRange) continue
      if (d < bd) { bd = d; best = this.clampThrow(o, guess, ABILITY.venomRange) }
    }
    return best
  }

  /** An ability explosion of `h` by `owner`, plus the Electric Vest zap-back if `h` wears one. */
  private boom(h: Horse, owner: Horse, from: Vec, mini = false, fly?: number, stun?: number, speedMul?: number): PhysEvent[] {
    const ev = blast(h, from, this.tr, mini, fly, stun, speedMul)
    ev.push(...vestZap(h, owner, this.tr))
    return ev
  }

  /** Snap a world point onto the racing surface (inside the fences). */
  onTrack(v: Vec): Vec {
    const loc = locate(this.tr, v)
    const lim = this.tr.halfWidth - 12
    if (Math.abs(loc.lat) <= lim) return { ...v }
    const l = Math.sign(loc.lat) * lim
    return { x: loc.p.x + loc.nrm.x * l, y: loc.p.y + loc.nrm.y * l }
  }

  /** Papaya cluster splat: chunks spread all around the landing spot (even angles + jitter), each kept on the track. */
  private splatChunks(owner: number, at: Vec) {
    const n = ABILITY.papayaChunks, [d0, d1] = ABILITY.papayaChunkDist, [f0, f1] = ABILITY.papayaChunkFlight
    const base = Math.random() * Math.PI * 2
    for (let i = 0; i < n; i++) {
      const a = base + (i / n) * Math.PI * 2 + (Math.random() - 0.5) * (Math.PI / n)
      const d = d0 + Math.random() * (d1 - d0)
      const to = this.onTrack({ x: at.x + Math.cos(a) * d, y: at.y + Math.sin(a) * d })
      const flight = f0 + Math.random() * (f1 - f0)
      this.items.push({ owner, kind: 'papchunk', from: { ...at }, to, pos: { ...at }, z: 0, t: 0, flight, life: flight + 0.3, r: ABILITY.papayaChunkRadius, done: false, hits: 0, spin: (Math.random() < 0.5 ? -1 : 1) * (8 + Math.random() * 6), tint: Math.random() })
    }
  }

  /** Snap a world point onto the racing surface and within throwing range of `o`. */
  clampThrow(o: Horse, to: Vec, range: number = ABILITY.papayaRange): Vec {
    let x = to.x, y = to.y
    const dx = x - o.pos.x, dy = y - o.pos.y, d = Math.hypot(dx, dy)
    if (d > range) { x = o.pos.x + dx / d * range; y = o.pos.y + dy / d * range }
    const loc = locate(this.tr, { x, y })
    const lim = this.tr.halfWidth - 12
    if (Math.abs(loc.lat) > lim) { const l = Math.sign(loc.lat) * lim; x = loc.p.x + loc.nrm.x * l; y = loc.p.y + loc.nrm.y * l }
    return { x, y }
  }

  /** Bots: where a rival ahead of `o` (or the player) will be when a papaya lands. Null if nobody is in range. */
  papayaTarget(o: Horse): Vec | null {
    let best: Vec | null = null, bd = Infinity
    for (const h of this.rivalsOf(o.id)) {
      if (!canBeHit(h) || !(h.isPlayer || h.progress > o.progress)) continue
      const guess = { x: h.pos.x + h.vel.x * ABILITY.papayaFlight, y: h.pos.y + h.vel.y * ABILITY.papayaFlight }
      const d = Math.hypot(guess.x - o.pos.x, guess.y - o.pos.y)
      if (d > ABILITY.papayaRange || d < ABILITY.papayaRadius * 0.9) continue // don't bomb yourself
      const tgt = this.clampThrow(o, guess)
      if (Math.hypot(tgt.x - o.pos.x, tgt.y - o.pos.y) < ABILITY.papayaRadius * 0.9) continue
      if (d < bd) { bd = d; best = tgt }
    }
    return best
  }

  /** Electricity-nade chain from `at`: every hittable rival of `ownerId` near the blast, then anyone close to a zapped horse, repeating. */
  nadeChain(ownerId: number, at: Vec): { from: number; to: number; depth: number }[] {
    const pool = this.rivalsOf(ownerId).filter((h) => canBeHit(h))
    const got = new Set<number>()
    const links: { from: number; to: number; depth: number }[] = []
    const queue: { h: Horse; depth: number }[] = []
    for (const h of pool) {
      if (Math.hypot(h.pos.x - at.x, h.pos.y - at.y) > ABILITY.nadeRadius) continue
      got.add(h.id); links.push({ from: -1, to: h.id, depth: 0 }); queue.push({ h, depth: 0 })
    }
    while (queue.length) {
      const c = queue.shift()!
      for (const h of pool) {
        if (got.has(h.id) || Math.hypot(h.pos.x - c.h.pos.x, h.pos.y - c.h.pos.y) > ABILITY.nadeChain) continue
        got.add(h.id); links.push({ from: c.h.id, to: h.id, depth: c.depth + 1 }); queue.push({ h, depth: c.depth + 1 })
      }
    }
    return links
  }

  /** A meteor landing spot: anywhere on the track, or (aimed) near where a random rival of `owner` will be. */
  meteorSpot(owner: number, aimed: boolean): Vec {
    const tr = this.tr, lim = tr.halfWidth - 10
    const rivals = this.rivalsOf(owner).filter((h) => h.state !== 'flying')
    if (aimed && rivals.length) {
      const h = rivals[(Math.random() * rivals.length) | 0]
      const a = rand(0, Math.PI * 2), r = rand(0, 110)
      const q = { x: h.pos.x + h.vel.x * ABILITY.meteorWarn + Math.cos(a) * r, y: h.pos.y + h.vel.y * ABILITY.meteorWarn + Math.sin(a) * r }
      const loc = locate(tr, q)
      const l = clamp(loc.lat, -lim, lim)
      return { x: loc.p.x + loc.nrm.x * l, y: loc.p.y + loc.nrm.y * l }
    }
    const at = sample(tr, rand(0, tr.length))
    const l = rand(-lim, lim)
    return { x: at.p.x + at.nrm.x * l, y: at.p.y + at.nrm.y * l }
  }

  /** Bots: the Electricity-nade landing spot (a rival ahead, or the player) that would zap the most horses. Null if none. */
  nadeTarget(o: Horse): Vec | null {
    let best: Vec | null = null, bn = 0, bd = Infinity
    for (const h of this.rivalsOf(o.id)) {
      if (!canBeHit(h) || !(h.isPlayer || h.progress > o.progress)) continue
      const guess = { x: h.pos.x + h.vel.x * ABILITY.nadeFlight, y: h.pos.y + h.vel.y * ABILITY.nadeFlight }
      const d = Math.hypot(guess.x - o.pos.x, guess.y - o.pos.y)
      if (d > ABILITY.nadeRange) continue
      const tgt = this.clampThrow(o, guess, ABILITY.nadeRange)
      // Score on where everyone will be when it lands.
      const n = this.nadeChain(o.id, { x: tgt.x - h.vel.x * ABILITY.nadeFlight, y: tgt.y - h.vel.y * ABILITY.nadeFlight }).length
      if (n > bn || (n === bn && d < bd)) { bn = n; bd = d; best = tgt }
    }
    return bn > 0 ? best : null
  }

  /** Spawn ability `id` for horse `owner` (the player by default). False if it can't fire right now. */
  use(id: AbilityId, owner: Horse = this.player, quiet = false, aim: Vec | null = null): boolean {
    const p = owner
    const me = p.isPlayer
    if (p.state !== 'normal' || p.finished) return false
    const tr = this.tr
    const loc = locate(tr, p.pos, p.trackIdx)
    const tanA = Math.atan2(loc.tan.y, loc.tan.x)
    const fwdOnTrack = dot(fromAngle(p.heading), loc.tan) >= 0 ? 1 : -1
    const dirA = fwdOnTrack > 0 ? tanA : tanA + Math.PI
    switch (id) {
      case 'grapple': {
        const got = this.grappleTargets(p)
        if (!got.length) { if (me && !quiet) this.say('No rival in hook range!', true); return false }
        for (const best of got) this.items.push({ owner: p.id, kind: 'hook', target: best.id, t: 0, life: ABILITY.grapplePullSeconds + 0.35, done: false, result: '' })
        const names = got.map((h) => h.name).join(', ')
        const meHooked = got.some((h) => h.isPlayer)
        this.say(me ? `🪝 Hooked ${names}!` : meHooked ? `🪝 ${p.name} hooked you!` : '', me || meHooked, 'zap')
        break
      }
      case 'venom': {
        const to = aim ? this.clampThrow(p, aim, ABILITY.venomRange) : this.venomTarget(p)
        if (!to) return false
        this.items.push({ owner: p.id, kind: 'venom', from: { ...p.pos }, to, pos: { ...p.pos }, z: 0, t: 0, life: ABILITY.venomFlight + ABILITY.venomSeconds, r: this.venomRadius, done: false, hits: 0, hit: new Set() })
        this.say(me ? '🧪 Venom Bomb away!' : '', me, 'whoosh')
        break
      }
      case 'hack': {
        const h = this.hackTarget(p)
        if (!h) { if (me && !quiet) this.say('💻 No horse close enough to hack!', true); return false }
        h.hackedBy = p.id; h.hackTimer = ABILITY.hackSeconds; h.hackTurn = 0
        this.items.push({ owner: p.id, kind: 'hack', target: h.id, t: 0, life: ABILITY.hackSeconds, done: false, aimOff: 0, reAim: 0, hits: 0 })
        this.say(me ? `💻 Hacked ${h.name}! Drive it with the purple arrow.` : h.isPlayer ? `💻 ${p.name} HACKED you! Fight the steering!` : '', me || h.isPlayer, 'zap')
        break
      }
      case 'vest': {
        p.vest = true // passive: nothing to fire
        return false
      }
      case 'ball': {
        const a = dirA + rand(-0.35, 0.35)
        const sp = p.topSpeed * ABILITY.ballSpeedMul
        const start = fromAngle(dirA, 40)
        this.items.push({ owner: p.id, kind: 'ball', pos: { x: p.pos.x + start.x, y: p.pos.y + start.y }, vel: fromAngle(a, sp), t: 0, life: ABILITY.ballSeconds, r: ABILITY.ballRadius, spin: 0, hitCd: new Map(), hits: 0 })
        this.say(me ? '⚽ Spiked ball away!' : '', me, 'boing')
        break
      }
      case 'fireball': {
        const a = dirA + rand(-0.6, 0.6)
        const sp = p.topSpeed * ABILITY.fireballSpeedMul
        const start = fromAngle(dirA, 40)
        this.items.push({ owner: p.id, kind: 'fireball', pos: { x: p.pos.x + start.x, y: p.pos.y + start.y }, vel: fromAngle(a, sp), t: 0, life: ABILITY.fireballSeconds, r: ABILITY.fireballRadius, hitCd: new Map(), hits: 0 })
        this.say(me ? '🔥 FIREBALL!' : '', me, 'sizzle')
        break
      }
      case 'roomba': {
        // Robot Horse: starts just ahead of you and hunts the nearest rival.
        const s = loc.s + 50 * fwdOnTrack
        const at = sample(tr, s)
        const lat = clamp(loc.lat, -(tr.halfWidth - ABILITY.robotRadius), tr.halfWidth - ABILITY.robotRadius)
        this.items.push({ owner: p.id, kind: 'robot', pos: { x: at.p.x + at.nrm.x * lat, y: at.p.y + at.nrm.y * lat }, heading: dirA, s, lat, t: 0, life: ABILITY.robotSeconds, r: ABILITY.robotRadius, speed: ABILITY.robotSpeed(), target: -1, hits: 0, gait: 0 })
        this.say(me ? '🤖 Robot Horse unleashed!' : '', me, 'whoosh')
        break
      }
      case 'rocket': {
        p.rocketTimer = ABILITY.rocketSeconds
        this.say(me ? '🚀 Rocket Hooves!' : '', me, 'whoosh')
        break
      }
      case 'nade': {
        const to = aim ? this.clampThrow(p, aim, ABILITY.nadeRange) : this.nadeTarget(p)
        if (!to) return false
        this.items.push({ owner: p.id, kind: 'nade', from: { ...p.pos }, to, pos: { ...p.pos }, z: 0, t: 0, life: ABILITY.nadeFlight + 0.7, r: ABILITY.nadeRadius, done: false, hits: 0, links: [] })
        this.say(me ? '🌩️ Electricity-nade away!' : '', me, 'whoosh')
        break
      }
      case 'emp': {
        let n = 0, hitMe = false
        for (const h of this.rivalsOf(p.id)) {
          if (!canBeHit(h)) continue
          if (Math.hypot(h.pos.x - p.pos.x, h.pos.y - p.pos.y) > ABILITY.empRadius) continue
          h.state = 'stunned'; h.stunTimer = ABILITY.empStunSeconds; h.noBoost = true
          h.vel = { x: 0, y: 0 }; h.fwdSpeed = 0; h.reverseTimer = 0
          h.empSlowTimer = ABILITY.empSlowSeconds; h.zapTimer = ABILITY.empStunSeconds + 0.2
          n++; if (h.isPlayer) hitMe = true
        }
        // v13: ghost through horses while they're stunned.
        p.ghostTimer = ABILITY.empGhostSeconds
        this.items.push({ owner: p.id, kind: 'emp', pos: { ...p.pos }, t: 0, life: 0.6, r: ABILITY.empRadius, hits: n })
        this.say(me ? (n ? `⚡ EMP! Zapped ${n} rival${n > 1 ? 's' : ''}!` : '⚡ EMP! Nobody in range.') : hitMe ? `⚡ ${p.name}'s EMP zapped you!` : '', me || hitMe, 'zap')
        break
      }
      case 'hay': {
        const old = this.items.find((it) => it.kind === 'hay' && it.owner === p.id)
        if (old) old.t = old.life
        this.items.push({ owner: p.id, kind: 'hay', t: 0, life: ABILITY.haySeconds, phase: rand(0, Math.PI * 2), hit: Array.from({ length: ABILITY.hayBundles }, () => new Set<number>()), hits: 0, pts: [] })
        this.say(me ? '🌾 Sharp hay is orbiting you!' : '', me, 'whoosh')
        break
      }
      case 'papaya': {
        const to = aim ? this.clampThrow(p, aim) : this.papayaTarget(p)
        if (!to) return false
        this.items.push({ owner: p.id, kind: 'papaya', from: { ...p.pos }, to, pos: { ...p.pos }, z: 0, t: 0, life: ABILITY.papayaFlight + 0.05, r: ABILITY.papayaRadius, done: false, hits: 0 })
        this.say(me ? '🥭 Papaya-Bomb away!' : '', me, 'whoosh')
        break
      }
      case 'meteor': {
        const n = ABILITY.meteorCount, span = ABILITY.meteorSeconds
        const drops: MeteorDrop[] = Array.from({ length: n }, (_, k) => ({
          at: ABILITY.meteorWarn + (k + rand(0, 0.9)) * span / n,
          aimed: Math.random() < ABILITY.meteorAimedShare, pos: null, done: false, hit: [], tilt: rand(-0.5, 0.5),
        }))
        this.items.push({ owner: p.id, kind: 'meteor', t: 0, life: ABILITY.meteorWarn + span + 0.8, drops, hits: 0 })
        this.say(me ? '☄️ METEOR STORM! Watch the red markers!' : '☄️ Meteor storm incoming! Dodge the red markers!', true, 'meteor')
        break
      }
      case 'banana': {
        const back = fromAngle(p.heading, -48)
        const mine = this.items.filter((it) => it.kind === 'banana' && it.owner === p.id)
        if (mine.length >= ABILITY.bananaMaxPerOwner) mine[0].t = mine[0].life // oldest peel rots away
        this.items.push({ owner: p.id, kind: 'banana', pos: { x: p.pos.x + back.x, y: p.pos.y + back.y }, t: 0, life: ABILITY.bananaSeconds, r: ABILITY.bananaRadius, heading: rand(0, Math.PI * 2) })
        this.say(me ? '🍌 Banana peel dropped!' : '', me, 'whoosh')
        break
      }
    }
    this.used[id] = (this.used[id] || 0) + 1
    if (!me) p.label = { text: `${abilityDef(id).icon} ${abilityDef(id).name}!`, t: 1.8 }
    return true
  }

  /** Keep a moving item inside the fences: reflect off the rail like a pinball. */
  private bounceInTrack(pos: Vec, vel: Vec, r: number): boolean {
    const loc = locate(this.tr, pos)
    const lim = this.tr.halfWidth - r
    if (Math.abs(loc.lat) <= lim) return false
    const sg = Math.sign(loc.lat)
    const n = { x: loc.nrm.x * sg, y: loc.nrm.y * sg }
    const over = Math.abs(loc.lat) - lim
    pos.x -= n.x * over; pos.y -= n.y * over
    const vn = dot(vel, n)
    if (vn > 0) { vel.x -= 2 * vn * n.x; vel.y -= 2 * vn * n.y }
    return vn > 0
  }

  update(dt: number): PhysEvent[] {
    const ev: PhysEvent[] = []
    for (const it of this.items) {
      it.t += dt
      const p = this.horses[it.owner]
      switch (it.kind) {
        case 'hook': {
          const h = this.horses[it.target]
          if (it.done) break
          h.reelTimer = 0.05
          const dx = p.pos.x - h.pos.x, dy = p.pos.y - h.pos.y
          const d = Math.hypot(dx, dy) || 1
          // Reached you: now (and only now) it explodes.
          if (d < ABILITY.grappleContact && h.state === 'normal' && p.state === 'normal') {
            it.done = true; it.result = 'hit'; it.t = 0
            if (canBeHit(h)) {
              ev.push(...this.boom(h, p, p.pos, true)); p.kills++
              this.say(p.isPlayer ? `💥 Mini explosion on ${h.name}!` : h.isPlayer ? `💥 ${p.name}'s hook blew you up!` : '', p.isPlayer || h.isPlayer)
            }
            break
          }
          // Pull broken: you got stunned/blown up, it got knocked out of the pull, slipped out of range, or timed out.
          if (p.state !== 'normal' || h.state !== 'normal' || d > ABILITY.grappleRange * ABILITY.grappleBreak || it.t > ABILITY.grapplePullSeconds) {
            it.done = true; it.result = 'broken'; it.t = 0
            if (h.state === 'normal') h.knockTimer = 0
            if (p.isPlayer || h.isPlayer) this.say(p.isPlayer ? `🪝 ${h.name} got away!` : h.isPlayer ? '🪝 You slipped the hook!' : '', true)
            break
          }
          // Reel the rival in toward you.
          h.vel = { x: (dx / d) * ABILITY.grapplePullSpeed, y: (dy / d) * ABILITY.grapplePullSpeed }
          h.fwdSpeed = 0
          h.knockTimer = Math.max(h.knockTimer, 0.05) // no control while reeled in
          break
        }
        case 'ball':
        case 'fireball': {
          it.pos.x += it.vel.x * dt; it.pos.y += it.vel.y * dt
          if (this.bounceInTrack(it.pos, it.vel, it.r) && it.kind === 'ball' && p.isPlayer) this.say('', true, 'boing')
          if (it.kind === 'ball') it.spin += dt * 14
          for (const [k, v] of it.hitCd) it.hitCd.set(k, v - dt)
          for (const h of this.rivalsOf(it.owner)) {
            if (h.state !== 'normal' || (it.hitCd.get(h.id) ?? 0) > 0) continue
            const dx = h.pos.x - it.pos.x, dy = h.pos.y - it.pos.y
            const d = Math.hypot(dx, dy)
            if (d > it.r + 17) continue
            it.hitCd.set(h.id, it.kind === 'ball' ? 0.6 : 1.2)
            it.hits++
            if (it.kind === 'ball') {
              // Knocked backwards, then the ball caroms off.
              const back = fromAngle(h.heading, -ABILITY.ballKnockSpeed)
              h.vel = { x: back.x, y: back.y }
              h.fwdSpeed = -ABILITY.ballKnockSpeed
              h.knockTimer = ABILITY.ballKnockSeconds
              const n = { x: dx / (d || 1), y: dy / (d || 1) }
              const vn = dot(it.vel, n)
              if (vn > 0) { it.vel.x -= 2 * vn * n.x; it.vel.y -= 2 * vn * n.y }
              ev.push({ type: 'bump', x: h.pos.x, y: h.pos.y, strength: 1, a: p.id, b: h.id })
              this.say(p.isPlayer ? `⚽ ${h.name} got spiked backwards!` : h.isPlayer ? `⚽ ${p.name}'s spiked ball knocked you back!` : '', p.isPlayer || h.isPlayer, 'boing')
            } else {
              // Pierces straight through; burns and slows.
              h.slowTimer = ABILITY.fireballSlowSeconds
              h.vel.x *= 0.45; h.vel.y *= 0.45; h.fwdSpeed *= 0.45
              this.say(p.isPlayer ? `🔥 ${h.name} is scorched and slowed!` : h.isPlayer ? `🔥 ${p.name}'s fireball scorched you!` : '', p.isPlayer || h.isPlayer, 'sizzle')
            }
          }
          break
        }
        case 'robot': {
          if (it.hits) break
          const tr = this.tr, L = tr.length, W = tr.halfWidth - it.r
          const wrap = (d: number) => ((((d + L / 2) % L) + L) % L) - L / 2
          // Home in on the nearest hittable rival, measured in track coordinates (so it never cuts across the infield).
          let tgt: Horse | null = null, gs = 0, gl = 0, bd = Infinity
          for (const h of this.rivalsOf(it.owner)) {
            if (!canBeHit(h)) continue
            const hl = locate(tr, h.pos, h.trackIdx)
            const ds = wrap(hl.s - it.s), dl = hl.lat - it.lat
            const d = Math.hypot(ds, dl)
            if (d < bd) { bd = d; tgt = h; gs = ds; gl = dl }
          }
          it.target = tgt ? tgt.id : -1
          if (!tgt) { gs = 1; gl = -it.lat * 0.02 } // nobody to chase: trot on down the track
          const step = it.speed * dt
          const gd = Math.hypot(gs, gl) || 1
          let ds = gs / gd * step, dl = gl / gd * step
          if (tgt && gd <= step) { ds = gs; dl = gl }
          // Track coordinates stretch on bends: rescale so the real distance covered is `step`.
          const place = (s: number, lat: number) => { const at = sample(tr, s); return { x: at.p.x + at.nrm.x * lat, y: at.p.y + at.nrm.y * lat } }
          const trial = place(it.s + ds, clamp(it.lat + dl, -W, W))
          const moved = Math.hypot(trial.x - it.pos.x, trial.y - it.pos.y)
          if (moved > 1e-6 && !(tgt && gd <= step)) { const k = step / moved; ds *= k; dl *= k }
          it.s = ((it.s + ds) % L + L) % L
          it.lat = clamp(it.lat + dl, -W, W)
          const np = place(it.s, it.lat)
          if (Math.hypot(np.x - it.pos.x, np.y - it.pos.y) > 0.01) it.heading = Math.atan2(np.y - it.pos.y, np.x - it.pos.x)
          it.gait += dt * 14
          it.pos = np
          // Horses run right through it, but the first rival it touches explodes (normal explosion,
          // they get the catch-up boost) and the robot is used up.
          for (const h of this.rivalsOf(it.owner)) {
            if (!canBeHit(h)) continue
            if (Math.hypot(h.pos.x - it.pos.x, h.pos.y - it.pos.y) > it.r + 17) continue
            ev.push(...this.boom(h, p, it.pos))
            p.kills++
            it.hits++
            it.t = it.life
            this.say(p.isPlayer ? `🤖 Your Robot Horse got ${h.name}!` : h.isPlayer ? `🤖 ${p.name}'s Robot Horse got you!` : '', p.isPlayer || h.isPlayer)
            break
          }
          break
        }
        case 'nade': {
          const f = Math.min(1, it.t / ABILITY.nadeFlight)
          it.pos = { x: it.from.x + (it.to.x - it.from.x) * f, y: it.from.y + (it.to.y - it.from.y) * f }
          it.z = Math.sin(f * Math.PI) * 45
          if (f >= 1 && !it.done) {
            it.done = true
            it.links = this.nadeChain(it.owner, it.to)
            let hitMe = false
            for (const l of it.links) {
              const h = this.horses[l.to]
              h.state = 'stunned'; h.stunTimer = ABILITY.nadeStunSeconds; h.noBoost = true
              h.vel = { x: 0, y: 0 }; h.fwdSpeed = 0; h.reverseTimer = 0; h.boostTimer = 0; h.rocketTimer = 0
              h.nadeSlowTimer = ABILITY.nadeSlowSeconds; h.zapTimer = ABILITY.nadeStunSeconds + 0.2
              if (h.isPlayer) hitMe = true
            }
            it.hits = it.links.length
            const chained = it.links.filter((l) => l.from >= 0).length
            this.say(p.isPlayer ? (it.hits ? `🌩️ ZAP! Stunned ${it.hits} rival${it.hits > 1 ? 's' : ''}${chained ? ` (${chained} by chain)` : ''}!` : '🌩️ Fizzle! Missed.') : hitMe ? `🌩️ ${p.name}'s Electricity-nade zapped you!` : '', p.isPlayer || hitMe, 'zap')
          }
          break
        }
        case 'emp': break
        case 'vestzap': break
        case 'venom': {
          const f = Math.min(1, it.t / ABILITY.venomFlight)
          it.pos = { x: it.from.x + (it.to.x - it.from.x) * f, y: it.from.y + (it.to.y - it.from.y) * f }
          it.z = Math.sin(f * Math.PI) * 90
          if (f < 1) break
          if (!it.done) { it.done = true; if (p.isPlayer) this.say('', true, 'sizzle') }
          // The pool: every horse but the thrower that touches it is slowed + wobbles (refreshed while inside).
          for (const h of this.rivalsOf(it.owner)) {
            if (h.state === 'flying') continue
            if (Math.hypot(h.pos.x - it.to.x, h.pos.y - it.to.y) > it.r) continue
            h.venomTimer = Math.max(h.venomTimer, ABILITY.venomLinger)
            if (!it.hit.has(h.id)) {
              it.hit.add(h.id); it.hits++
              this.say(p.isPlayer ? `🧪 ${h.name} is poisoned by venom!` : h.isPlayer ? `🧪 You ran into ${p.name}'s venom!` : '', p.isPlayer || h.isPlayer, 'slip')
            }
          }
          break
        }
        case 'hack': {
          if (it.done) break
          const h = this.horses[it.target]
          h.hackTimer = Math.max(0, it.life - it.t)
          const end = () => { it.done = true; it.t = it.life; h.hackedBy = -1; h.hackTimer = 0; h.hackTurn = 0 }
          // Already blown up by something else, or the race is over for it: the hack just ends.
          if (h.state !== 'normal' || h.finished) { end(); break }
          if (it.t >= it.life) {
            end()
            ev.push(...this.boom(h, p, h.pos, true, ABILITY.hackFlySeconds, ABILITY.hackStunSeconds, 1))
            p.kills++; it.hits++
            this.say(p.isPlayer ? `💻💥 Hack complete: ${h.name} exploded!` : h.isPlayer ? `💻💥 ${p.name}'s hack blew you up!` : '', p.isPlayer || h.isPlayer)
            break
          }
          if (!p.isPlayer) {
            // A bot hacker can only tug at the steering (capped), toward a wobbly line off the track direction.
            if ((it.reAim -= dt) <= 0) { it.reAim = ABILITY.hackBotEvery; it.aimOff = (Math.random() < 0.5 ? -1 : 1) * rand(0.5, 1.1) }
            const loc = locate(this.tr, h.pos, h.trackIdx)
            const goal = Math.atan2(loc.tan.y, loc.tan.x) + it.aimOff
            h.hackTurn = clamp(wrapAngle(goal - h.heading) * 2.5, -ABILITY.hackBotTurn, ABILITY.hackBotTurn)
          } else h.hackTurn = 0
          break
        }
        case 'meteor': {
          for (const d of it.drops) {
            if (!d.pos && it.t >= d.at - ABILITY.meteorWarn) d.pos = this.meteorSpot(it.owner, d.aimed)
            if (d.done || !d.pos || it.t < d.at) continue
            d.done = true
            let hitMe = false
            for (const h of this.rivalsOf(it.owner)) {
              if (!canBeHit(h)) continue
              if (Math.hypot(h.pos.x - d.pos.x, h.pos.y - d.pos.y) > ABILITY.meteorRadius + 10) continue
              h.state = 'stunned'; h.stunTimer = ABILITY.meteorStunSeconds; h.noBoost = true
              h.vel = { x: 0, y: 0 }; h.fwdSpeed = 0; h.reverseTimer = 0; h.boostTimer = 0; h.rocketTimer = 0
              h.zapTimer = 0
              d.hit.push(h.id); it.hits++
              if (h.isPlayer) hitMe = true
            }
            ev.push({ type: 'explode', x: d.pos.x, y: d.pos.y, victim: -1, meteor: true })
            if (d.hit.length && (p.isPlayer || hitMe)) {
              const names = d.hit.map((id) => this.horses[id].name).join(' & ')
              this.say(hitMe ? `☄️ A meteor${p.isPlayer ? '' : ` from ${p.name}`} hit you!` : `☄️ Meteor hit ${names}!`, true)
            }
          }
          break
        }
        case 'hay': {
          const n = ABILITY.hayBundles
          it.pts = []
          for (let k = 0; k < n; k++) {
            const a = it.phase + it.t * ABILITY.haySpin + k * Math.PI * 2 / n
            const q = { x: p.pos.x + Math.cos(a) * ABILITY.hayOrbit, y: p.pos.y + Math.sin(a) * ABILITY.hayOrbit }
            it.pts.push(q)
            for (const h of this.rivalsOf(it.owner)) {
              if (h.state !== 'normal' || it.hit[k].has(h.id)) continue
              if (Math.hypot(h.pos.x - q.x, h.pos.y - q.y) > ABILITY.hayRadius + 17) continue
              it.hit[k].add(h.id) // this bundle never hits this horse again
              h.haySlow[k] = ABILITY.haySlowSeconds
              it.hits++
              const stack = h.haySlow.filter((t) => t > 0).length
              if (it.hit.every((s) => s.has(h.id))) {
                // All 3 bundles of this use hit the same horse: it explodes (stun, no catch-up boost).
                h.haySlow = h.haySlow.map(() => 0)
                ev.push(...this.boom(h, p, p.pos, true, ABILITY.hayTripleFlySeconds, ABILITY.hayTripleStunSeconds))
                p.kills++
                this.say(p.isPlayer ? `🌾💥 Triple hay! ${h.name} exploded!` : h.isPlayer ? `🌾💥 ${p.name}'s triple hay blew you up!` : '', p.isPlayer || h.isPlayer)
                continue
              }
              this.say(p.isPlayer ? `🌾 ${h.name} got haystabbed${stack > 1 ? ` x${stack}` : ''}!` : h.isPlayer ? `🌾 ${p.name}'s hay got you${stack > 1 ? ` x${stack}` : ''}!` : '', p.isPlayer || h.isPlayer, 'slip')
            }
          }
          break
        }
        case 'papaya': {
          const f = Math.min(1, it.t / ABILITY.papayaFlight)
          it.pos = { x: it.from.x + (it.to.x - it.from.x) * f, y: it.from.y + (it.to.y - it.from.y) * f }
          it.z = Math.sin(f * Math.PI) * 120
          if (f >= 1 && !it.done) {
            it.done = true
            ev.push({ type: 'explode', x: it.to.x, y: it.to.y, victim: -1, big: true })
            let hitMe = false
            for (const h of this.rivalsOf(it.owner)) {
              if (!canBeHit(h)) continue
              if (Math.hypot(h.pos.x - it.to.x, h.pos.y - it.to.y) > it.r) continue
              ev.push(...this.boom(h, p, it.to, true, ABILITY.papayaFlySeconds, ABILITY.papayaStunSeconds))
              p.kills++; it.hits++
              if (h.isPlayer) hitMe = true
            }
            this.say(p.isPlayer ? (it.hits ? `🥭 SPLAT! Papaya got ${it.hits} rival${it.hits > 1 ? 's' : ''}!` : '🥭 Splat! Missed.') : hitMe ? `🥭 ${p.name}'s Papaya-Bomb blew you up!` : '', p.isPlayer || hitMe)
            this.splatChunks(it.owner, it.to)
          }
          break
        }
        case 'papchunk': {
          const f = Math.min(1, it.t / it.flight)
          it.pos = { x: it.from.x + (it.to.x - it.from.x) * f, y: it.from.y + (it.to.y - it.from.y) * f }
          it.z = Math.sin(f * Math.PI) * 55
          if (f >= 1 && !it.done) {
            it.done = true
            ev.push({ type: 'explode', x: it.to.x, y: it.to.y, victim: -1, chunk: true })
            // Weaker than the main blast. canBeHit skips horses already flying/stunned (main blast or another chunk),
            // so stuns never stack; the owner is never hit; a vest wearer zaps the owner back once (no chains).
            for (const h of this.rivalsOf(it.owner)) {
              if (!canBeHit(h)) continue
              if (Math.hypot(h.pos.x - it.to.x, h.pos.y - it.to.y) > it.r) continue
              ev.push(...this.boom(h, p, it.to, true, ABILITY.papayaChunkFlySeconds, ABILITY.papayaChunkStunSeconds, 0.5))
              p.kills++; it.hits++
              this.say(p.isPlayer ? `🥭 A papaya chunk popped ${h.name}!` : h.isPlayer ? `🥭 A chunk of ${p.name}'s papaya popped you!` : '', p.isPlayer || h.isPlayer)
            }
          }
          break
        }
        case 'banana': {
          for (const h of this.horses) {
            if (h.state !== 'normal' || h.spinOutTimer > 0) continue
            if (h.id === it.owner && it.t < ABILITY.bananaOwnerGrace) continue
            if (Math.hypot(h.pos.x - it.pos.x, h.pos.y - it.pos.y) > it.r + 14) continue
            h.spinOutTimer = ABILITY.bananaSpinSeconds
            h.spinTurn = (Math.random() < 0.5 ? -1 : 1) * 6
            it.life = 0
            const own = h.id === it.owner
            this.say(
              h.isPlayer ? (own ? '🍌 You slipped on your own peel!' : `🍌 You slipped on ${p.name}'s BANANA PEEL OF DOOM!`) : p.isPlayer ? `🍌 ${h.name} slipped on the BANANA PEEL OF DOOM!` : '',
              h.isPlayer || p.isPlayer, 'slip')
            break
          }
          break
        }
      }
    }
    this.items = this.items.filter((it) => (it.kind === 'hook' ? !(it.done && it.t > 0.6) : it.kind === 'hack' ? !it.done : it.t < it.life))
    return ev
  }
}
