// Tunable numbers for the whole game live here so balancing is one-file work.

export const RACE = {
  laps: 3,
  /** Rival count is random each race, between these (inclusive). */
  /** Seconds after GO during which bots can't blow each other up (no grid pile-ups). */
  startGrace: 3,
  /** Bots may start hunting the player this many seconds after GO. */
  huntDelay: 1.5,
  minBots: 1,
  maxBots: 7,
  countdownSeconds: 3,
  /** Seconds to linger on the track after the player crosses the line. */
  finishLinger: 1.6,
}

export const TRACK = {
  /** Half the width of the racing surface (fence to centre line), world units. */
  halfWidth: 92,
  /** Each track picks its own width in this range. */
  minHalfWidth: 84,
  maxHalfWidth: 104,
  /** Lap length range (world units). */
  minLength: 6000,
  maxLength: 9500,
  /** Tightest allowed bend, as a multiple of the half width. */
  minTurnRadius: 1.45,
  /** Reject shapes this close to convex (ovals / circles). */
  maxSolidity: 0.9,
  /** Distance between resampled centre-line points. */
  spacing: 18,
  /** Fence post spacing (visual only). */
  postSpacing: 54,
}

export const HORSE = {
  radius: 17,
  topSpeed: 430,
  reverseSpeed: 95,
  accel: 360,
  brake: 1000,
  coastDecel: 150,
  stopDecel: 560,
  reverseAccel: 170,
  /** Max heading change in rad/s at a medium speed. */
  turnRate: 3.1,
  /** How fast sideways slide is damped (bigger = more grip). */
  grip: 9,
  /** Each horse's top speed wanders within +/- this fraction of topSpeed. */
  topSpeedJitter: 0.07,
  /** Seconds between top speed changes (random per horse, per change). */
  topSpeedMinInterval: 2,
  topSpeedMaxInterval: 6,
  /** Collision rules (see classifyHit in physics.ts). Nose "points at" the other horse within ~50°. */
  noseCos: 0.64,
  /** Headings within ~65° count as "same way" (rear hit); more than ~120° apart counts as head-on. */
  rearAlignCos: 0.42,
  headOnCos: -0.5,
  /** Rear and head-on hits explode at any speed once closing at least this fast. */
  rearMinClosing: 35,
  /** Side / T-bone: attacker needs this fraction of its top speed and this closing speed. */
  sideRamFrac: 0.6,
  sideMinClosing: 160,
  launchSpeed: 720,
  /** Fence bounce while launched: speed kept along / off the fence. */
  bounceRestitution: 0.62,
  bounceFriction: 0.86,
  /** Flight (pinball phase) length before the horse lands stunned. */
  flightSeconds: 1.5,
  /** Catch-up boost after getting up from a stun. */
  boostSeconds: 3,
  boostSpeedMul: 1.8,
  boostAccelMul: 3.4,
  /** A fence hit only bumps when it's head-on: normal speed above this AND steeper than ~55°. Grazing keeps all speed. */
  fenceHeadOnSpeed: 180,
  fenceHeadOnCos: 0.82,
  fenceBumpRestitution: 0.35,
  /** v13 no-cling rail slide: outward bounce speed = clamp(into-fence speed x fenceSlideBounce, min, max); pushed this far off the rail. */
  fenceSlideBounce: 0.3,
  fenceSlideBounceMin: 28,
  fenceSlideBounceMax: 70,
  fenceSlidePush: 1.5,
  stunSeconds: 3,
  /** Grace period after getting up, so a horse can't be juggled. */
  recoverSeconds: 1.4,
  /** v13: reversing is gone. A quick tap / second finger / right-click is a quick stop lasting this long. */
  tapReverseSeconds: 0.5,
}

export const CONTROL = {
  /** Drag distance (CSS px) under which the horse doesn't move. */
  deadZone: 12,
  /** Drag distance (CSS px) for full speed, capped by screen size. */
  maxDrag: 150,
  /** Quick tap = released within this time and movement. */
  tapMs: 220,
  tapMovePx: 14,
}

/** Bots draw random, unique names from this pool every race. */
/** Bot behaviour. One bot at a time may hunt the player: chase, line up behind, ram from behind. */
export const BOT = {
  huntChancePerSec: 0.2,
  huntChanceAggro: 0.35,
  /** Seconds a hunt lasts at most. */
  huntMin: 6,
  huntMax: 12,
  /** A hunting bot may run this much over its top speed so it can actually catch you. */
  huntSurge: 0.1,
  /** A bot up to this far ahead of the player may also start a hunt (it drops back first). */
  huntAheadMax: 500,
  /** After a hunt (hit or miss) this bot rests, and every other bot waits huntSpacing. */
  huntRestMin: 8,
  huntRestMax: 14,
  huntSpacing: 5,
  /** Bots only try to ram other bots when aggression is above this. */
  botRamAggro: 0.6,
}

/**
 * Magic shop abilities. A purchase unlocks the ability for good; a race uses the abilities equipped
 * in the player's slots on a cooldown. Everyone starts with 1 slot; the shop sells extra slots
 * (SLOT_PRICES[i] coins for slot i + 2) up to MAX_SLOTS. Bots always have 1.
 */
export const SLOTS = 1
export const MAX_SLOTS = 3
export const SLOT_PRICES = [1000, 10000]
export const ABILITY = {
  /**
   * Grappling hook: latches onto the nearest rival within grappleRange (straight line, clear along the track),
   * reels it in, and mini-explodes it only once it reaches you (grappleContact). If the pull is broken
   * (you get stunned, it gets knocked out of the pull, it slips out of range, or the pull times out) nothing explodes.
   */
  grappleRange: 650,
  grapplePullSpeed: 900,
  /** Pull timeout (s): long enough to reel a horse in from the edge of the range. */
  grapplePullSeconds: 1.2,
  /** Reeled-in horse explodes when it gets this close to you. */
  grappleContact: 70,
  /** The pull breaks if the hooked horse ends up this far away (range × this). */
  grappleBreak: 1.25,
  grappleFlySeconds: 0.5,
  grappleStunSeconds: 1.3,
  /** v13: one use hooks up to this many horses at once (nearest first, each needs range + clear line). */
  grappleMaxTargets: 3,
  /** Spiked soccer ball: bounces down the track faster than any horse, knocks rivals backwards. */
  ballSpeedMul: 1.6,
  ballSeconds: 7,
  ballRadius: 15,
  ballKnockSpeed: 330,
  ballKnockSeconds: 0.8,
  /**
   * Robot Horse (replaced the roomba; same save id 'roomba'): a metal horse that follows the track and
   * homes in on the nearest rival (by distance along the track). It runs robotSpeedMul x the fastest
   * possible horse top speed (topSpeed x (1 + topSpeedJitter)), so it catches anyone at normal speed,
   * slowly. On contact the rival explodes (normal explosion, catch-up boost) and the robot is used up.
   */
  robotSeconds: 10,
  robotSpeedMul: 1.03,
  robotSpeed: (): number => HORSE.topSpeed * (1 + HORSE.topSpeedJitter) * ABILITY.robotSpeedMul,
  robotRadius: 22,
  /** Rocket Hooves: your own boost, as strong as the catch-up boost (HORSE.boostSpeedMul / boostAccelMul). */
  rocketSeconds: 3.5,
  /** Electricity-nade: thrown like the papaya, lands fast, stuns horses near the blast and chains between close horses. */
  nadeFlight: 0.25,
  nadeRange: 950,
  nadeRadius: 95,
  nadeChain: 160,
  nadeStunSeconds: 1.25,
  nadeSlowMul: 0.85,
  nadeSlowSeconds: 2,
  /** Meteor Storm (SSR): meteors rain on random spots all over the track (some near rivals). A warning marker shows where each lands. */
  meteorCount: 30,
  meteorSeconds: 4.5,
  meteorWarn: 0.9,
  /** Impact radius; a horse is hit if its centre is within radius + 10. */
  meteorRadius: 26,
  meteorStunSeconds: 1,
  /** Share of meteors aimed near a random rival (the rest land anywhere on the track). */
  meteorAimedShare: 0.4,
  /** Banana peel of doom: dropped behind you; whoever steps on it spins out. */
  bananaSpinSeconds: 2.6,
  bananaRadius: 44, // v9: was 20; a horse trips within radius + 14 (34 → 58, 1.7x)
  bananaArtScale: 1.6, // drawn peel size vs the v8 art, to match the bigger hit box
  bananaSeconds: 20,
  /** At most this many of one horse's peels on the track at once (oldest is removed). */
  bananaMaxPerOwner: 2,
  /** You can't slip on your own peel for this long after dropping it. */
  bananaOwnerGrace: 2,
  /** Fireball: bounces around the track, passes through horses and slows rivals it touches. */
  fireballSeconds: 4.6,
  fireballSpeedMul: 1.35,
  fireballRadius: 20,
  fireballSlowSeconds: 3.5,
  fireballSlowMul: 0.35,
  /** EMP: a pulse around the user. Rivals inside are stunned, then slowed once they're back up. */
  empRadius: 240,
  empStunSeconds: 1.53,
  empSlowMul: 0.75,
  empSlowSeconds: 3,
  /** v13: the caster is a ghost (passes through horses, can't ram or be rammed) while its victims are stunned. */
  empGhostSeconds: 1.53,
  /** Venom Bomb (SR): thrown like the papaya; leaves a venom pool as wide as the track (radius = track half-width). */
  venomFlight: 0.8,
  venomRange: 950,
  venomSeconds: 6,
  /** Pool radius in track widths (1 = the radius is as wide as the track). */
  venomRadiusTrackWidths: 1,
  /** Inside the pool (and venomLinger s after leaving): speed x venomSlowMul and a mild banana-like wobble. */
  venomSlowMul: 0.6,
  venomLinger: 1,
  /** Wobble: random extra turn of up to this (rad/s), re-rolled every venomWobbleEvery s (banana spins 3–8 rad/s). */
  venomWobble: 1.3,
  venomWobbleEvery: 0.35,
  /** Hacking Interface (SSR): take over the nearest rival for hackSeconds, then it explodes with no catch-up boost. */
  hackSeconds: 7.5,
  hackRange: 1100,
  hackFlySeconds: 1.2,
  hackStunSeconds: 2.5,
  /** A bot hacking you can only nudge your steering this hard (rad/s, re-aimed every hackBotEvery s). */
  hackBotTurn: 1.5,
  hackBotEvery: 0.9,
  /** Electric Vest (R): passive. Whoever explodes you explodes too; your own explosion lasts vestMul x normal. */
  vestMul: 0.85,
  /** Orbiting hay: 3 sharp bundles circle the user. Each bundle slows a rival it touches (once per horse). */
  haySeconds: 8,
  hayBundles: 3,
  hayOrbit: 52,
  hayRadius: 13,
  haySpin: 3.4,
  haySlowMul: 0.75,
  haySlowSeconds: 3,
  /** Hit by all 3 bundles of one hay use: a stun-explosion with no catch-up boost. */
  hayTripleFlySeconds: 0.55,
  hayTripleStunSeconds: 1.5,
  /** Papaya bomb: thrown at a spot on the track, lands after papayaFlight s and blows up horses in papayaRadius. */
  papayaFlight: 1,
  papayaRadius: 170,
  papayaRange: 950,
  papayaFlySeconds: 0.55,
  papayaStunSeconds: 2.3, // v13: was 1.8
  /** v16 cluster splat: on landing the papaya bursts into papayaChunks smaller chunks that arc out
   *  papayaChunkDist px (random, spread all around) in papayaChunkFlight s and each pop in a small blast. */
  papayaChunks: 5,
  papayaChunkDist: [110, 240] as [number, number],
  papayaChunkFlight: [0.3, 0.5] as [number, number],
  papayaChunkRadius: 80,
  papayaChunkFlySeconds: 0.3,
  papayaChunkStunSeconds: 0.7,
  /** Seconds between uses, per ability (player and bots alike). Stronger = longer. */
  cooldown: { banana: 8, ball: 10, fireball: 12, grapple: 12, roomba: 16, emp: 14, hay: 16, papaya: 16, rocket: 23, nade: 15, meteor: 24, venom: 16, hack: 24, vest: 0 } as Record<'grapple' | 'ball' | 'roomba' | 'banana' | 'fireball' | 'emp' | 'hay' | 'papaya' | 'rocket' | 'nade' | 'meteor' | 'venom' | 'hack' | 'vest', number>,
  /** Bots: first use at a random moment this many seconds after GO; then whenever it's ready. */
  botFirstMin: 5,
  botFirstMax: 25,
  /** Bots retry a hook with no target this often (s). */
  botGrappleRetry: 0.1,
  /** Bots throw papayas at a horse ahead (or the player) where it will be when the papaya lands. */
}

/** Coins: by finishing place (1st..8th) plus a bonus per rival you blew up. New players start with startCoins. */
export const COINS = {
  place: [100, 70, 55, 45, 35, 28, 22, 18],
  perKill: 10,
  start: 150,
}

export type Rarity = 'C' | 'R' | 'SR' | 'SSR'

/** Magic Shop gacha: every roll costs `price`; rarity by `rates` (percent), then a random ability of
 *  that rarity. A duplicate refunds `dupeRefund[rarity]` coins (an SSR dupe pays more than a roll). */
export const GACHA = {
  price: 100,
  order: ['C', 'R', 'SR', 'SSR'] as Rarity[],
  rates: { C: 55, R: 28, SR: 13, SSR: 4 } as Record<Rarity, number>,
  dupeRefund: { C: 30, R: 50, SR: 75, SSR: 150 } as Record<Rarity, number>,
  names: { C: 'Common', R: 'Rare', SR: 'Super Rare', SSR: 'Super Super Rare' } as Record<Rarity, string>,
}

export const HORSE_NAMES = [
  'Thunder', 'Biscuit', 'Clover', 'Comet', 'Pepper', 'Duchess', 'Ziggy', 'Noodle',
  'Pickles', 'Sir Gallops', 'Buttercup', 'Rocket', 'Waffles', 'Maple', 'Blaze', 'Pudding',
  'Hay Fever', 'Mr. Trot', 'Sugarfoot', 'Turbo', 'Marshmallow', 'Jellybean', 'Nugget', 'Dynamo',
  'Sparky', 'Hoofhearted', 'Cinnamon', 'Wildfire', 'Muffin', 'Captain Neigh', 'Pebbles', 'Gizmo',
  'Stardust', 'Taco', 'Bramble', 'Zoom Zoom', 'Mango', 'Lady Luck', 'Pumpernickel', 'Tornado',
  'Sprinkles', 'Bandit', 'Fudge', 'Rascal', 'Popcorn', 'Moonpie', 'Dash Rendar', 'Bonbon',
  'Ruckus', 'Cupcake', 'Galaxy', 'Toffee',
]

export const HORSE_COLORS = [
  { name: 'You', coat: '#8b5a2b', mane: '#2a1a0e', silk: '#e8343a' },
  { name: 'Thunder', coat: '#3b3b3f', mane: '#111114', silk: '#2f7ae5' },
  { name: 'Biscuit', coat: '#d9b27c', mane: '#f4ead2', silk: '#f2c230' },
  { name: 'Clover', coat: '#f0ede6', mane: '#9a9a9a', silk: '#2fbf71' },
  { name: 'Comet', coat: '#6b3a1f', mane: '#f1e3c8', silk: '#a24bdb' },
  { name: 'Pepper', coat: '#7d7368', mane: '#2b2622', silk: '#ff8a1f' },
  { name: 'Duchess', coat: '#c47a3c', mane: '#5a2e12', silk: '#ff5fa8' },
  { name: 'Ziggy', coat: '#1f1a17', mane: '#e8e1d4', silk: '#1fc8d8' },
]
