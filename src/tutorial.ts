/**
 * Derby Dash tutorial: one list of steps, run by a tiny engine.
 *
 * Adding a feature? Bump TUTORIAL_VERSION, then
 *   1. add (or update) a tutorial step in STEPS so new players learn it, and
 *   2. add an entry to NEWS with `since: <new version>`.
 * - New players (nothing seen yet) get every tutorial step, in order, the first time they press PLAY
 *   (and never the What's new panel: the tutorial already covers it).
 * - Returning players whose saved version is older see ONE scrollable "What's new" panel on the
 *   main menu as soon as the game opens, listing every NEWS entry newer than what they saw.
 * Steps say where they happen (`where`): in a practice race, in the Magic Shop, or anywhere
 * (a tip card). The engine opens the practice race / the shop as needed.
 * A step advances when `done(ctx)` returns true (the player actually did it), or, if it has
 * no `done`, when the player presses Next.
 */
import { ABILITIES, abilityDef, type AbilityId, type Save } from './abilities'
import { ABILITY, GACHA, HORSE, MAX_SLOTS, SLOT_PRICES } from './config'
import type { Race } from './race'

/** Bump this whenever you append steps for a new feature. */
export const TUTORIAL_VERSION = 11
export const TUTORIAL_KEY = 'derby.tutorial'

export interface TutCtx {
  race: Race | null
  save: Save
  mobile: boolean
  /** Seconds since this step started. */
  t: number
  /** Scratch space for the current step (cleared on every step). */
  data: Record<string, number>
  /** A gacha roll reveal is playing right now. */
  rolling: boolean
  /** Give the player coins (tutorial grant). */
  grant(coins: number): void
}

export interface TutStep {
  id: string
  /** Tutorial version that introduced this step. */
  since: number
  where: 'race' | 'shop' | 'any'
  title: string
  /** Text, or a function of the context (desktop/phone wording, live numbers). */
  text: string | ((c: TutCtx) => string)
  setup?(c: TutCtx): void
  /** Returns true once the player did the thing. No `done` = a tip with a Next button. */
  done?(c: TutCtx): boolean
  /** Label for the Next button (tips only). */
  next?: string
  /** Also offer Next on a do-it step (e.g. nothing left to buy on a replay). */
  canNext?(c: TutCtx): boolean
  /** Runs every frame while the step is shown. */
  tick?(c: TutCtx): void
}

const dummies = (c: TutCtx) => (c.race ? c.race.horses.filter((h) => h.dummy) : [])
const exploded = (c: TutCtx) => dummies(c).reduce((n, h) => n + h.timesExploded, 0)
const key = (c: TutCtx, desk: string, phone: string) => (c.mobile ? phone : desk)
const owned = (c: TutCtx) => Object.values(c.save.owned).filter(Boolean).length

export const STEPS: TutStep[] = [
  // ---- v1: the basics ----
  {
    id: 'move', since: 1, where: 'race', title: 'Gallop!',
    text: (c) => key(c,
      'Press and <b>drag</b> anywhere with the mouse: your horse runs toward where you drag. A longer drag is faster, let go to stop. (Or use <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd>: <kbd>S</kbd> brakes. Horses never go backwards.)',
      'Put your finger down anywhere and <b>drag</b>: your horse runs toward where you drag. A longer drag is faster, lift your finger to stop. Horses never go backwards.'),
    done: (c) => !!c.race && c.race.player.progress > 250 + (c.data.p0 ?? 0),
    setup: (c) => { if (c.race) c.data.p0 = c.race.player.progress },
  },
  {
    id: 'arrow', since: 1, where: 'race', title: 'Follow the arrow',
    text: 'The <b>arrow</b> by your horse points along the track. Keep following it around the bends. Touch the fence and you just slide off it, so do not worry about getting stuck.',
    setup: (c) => { if (c.race) c.data.p0 = c.race.player.progress },
    done: (c) => !!c.race && c.race.player.progress > 900 + (c.data.p0 ?? 0),
  },
  {
    id: 'ram', since: 1, where: 'race', title: 'Ram from behind 💥',
    text: 'A practice horse is standing ahead. Run into it <b>from behind</b> to blow it up!',
    setup: (c) => {
      const r = c.race; if (!r) return
      const d = dummies(c)
      if (d[0]) r.placeAhead(d[0], 380, 0)
      if (d[1]) r.placeAhead(d[1], -2000, 0)
      c.data.n0 = exploded(c)
    },
    // Missed it? Put it back in front of you.
    tick: (c) => {
      const r = c.race, d = dummies(c)[0]
      if (r && d && d.state === 'normal' && d.progress < r.player.progress - 120 && c.t > 1) r.placeAhead(d, 300, 0)
    },
    done: (c) => exploded(c) > (c.data.n0 ?? 0),
  },
  {
    id: 'headon', since: 1, where: 'any', title: 'Head-on = both explode',
    text: 'Nice! Hitting a horse <b>from behind</b> only blows <i>them</i> up. Crash into one <b>head-on</b> and you <b>both</b> explode, so watch out for horses coming the other way.',
    next: 'Got it',
  },
  {
    id: 'boost', since: 1, where: 'race', title: 'Catch-up boost 🚀',
    text: `Ouch, you got blown up! When you land and get up again, you get a <b>speed boost</b> for ${HORSE.boostSeconds}s to catch up. Look for the sparks.`,
    setup: (c) => { const r = c.race; if (r && r.player.state === 'normal') r.blastHorse(r.player) },
    done: (c) => !!c.race && c.race.player.state === 'normal' && c.race.player.boostTimer > 0 && c.t > 0.5,
  },
  {
    id: 'lap', since: 1, where: 'race', title: 'Finish the lap 🏁',
    text: 'Races are a few laps. Your <b>lap</b> and <b>place</b> (POS) are at the top left. Finish 1st for the most coins, and every horse you blow up pays a bonus. Finish this lap to continue!',
    done: (c) => !!c.race && c.race.player.finished,
  },
  {
    id: 'coins', since: 1, where: 'shop', title: 'Coins & the Magic Shop ✨',
    text: (c) => `You earn <b>coins</b> from every race. Spend them in the <b>Magic Shop</b>, run by <b>Johnny Horseshoe the IV</b>. Here are some coins to start: you have <b>${c.save.coins}</b> 🪙. Tap <b>🔮 Roll</b> (🪙${GACHA.price}) to roll a random ability!`,
    setup: (c) => {
      c.data.own0 = owned(c)
      if (c.save.coins < GACHA.price && c.data.own0 < ABILITIES.length) c.grant(GACHA.price - c.save.coins)
    },
    done: (c) => owned(c) > (c.data.own0 ?? 0) && !c.rolling,
    canNext: (c) => (c.data.own0 ?? 0) > 0 && !c.rolling,
  },
  {
    id: 'gacha', since: 6, where: 'shop', title: 'Rarities: C, R, SR, SSR 🔮',
    text: `Every ability has a <b>rarity</b>: <b>C</b> Common ${GACHA.rates.C}%, <b>R</b> Rare ${GACHA.rates.R}%, <b>SR</b> Super Rare ${GACHA.rates.SR}% and <b>SSR</b> Super Super Rare ${GACHA.rates.SSR}%, the rarest and strongest. Rival horses get their ability at these same odds. Rolled one you already own? Johnny pays some coins back (C 🪙${GACHA.dupeRefund.C} up to SSR 🪙${GACHA.dupeRefund.SSR}).`,
    next: 'Next',
  },
  {
    id: 'reveals', since: 7, where: 'shop', title: 'Johnny & the big reveals 🌟',
    text: '<b>Johnny Horseshoe the IV</b> now runs the shop from a much bigger stall up top. Every roll has its own reveal: an <b>SR</b> rains gold coins, spins star rings and flips the card over, and an <b>SSR</b> darkens the shop, opens a purple magic circle, cracks lightning and shatters the orb.',
    next: 'Next',
  },
  {
    id: 'equip', since: 1, where: 'shop', title: 'Equip it',
    text: (c) => {
      const id = c.save.equipped.find(Boolean)
      return id
        ? `<b>${abilityDef(id).icon} ${abilityDef(id).name}</b> is <b>equipped</b>: you take it into every race. To swap, tap <b>Equip</b> on another ability you own.`
        : 'Tap <b>Equip</b> on the ability you rolled to take it into races.'
    },
    done: (c) => c.save.equipped.some(Boolean) && c.t > 6,
    canNext: (c) => c.save.equipped.some(Boolean),
  },
  {
    id: 'use', since: 1, where: 'race', title: 'Use your ability',
    text: (c) => {
      const id = c.race?.slots[0] as AbilityId | undefined
      const extra = id === 'papaya' ? ' Then <b>tap the track</b> where it should land.' : id === 'grapple' ? ' (The hook needs a horse close enough.)' : ''
      return key(c, `Press <kbd>E</kbd> or <kbd>1</kbd> (or click the button at the bottom right) to use your ability.${extra}`, `Tap the <b>ability button</b> at the bottom right to use it.${extra}`)
    },
    setup: (c) => {
      const r = c.race; if (!r) return
      const d = dummies(c)
      d.forEach((h, k) => r.placeAhead(h, 260 + k * 60, k ? 30 : -30))
    },
    done: (c) => !!c.race && (c.race.cooldowns[0] ?? 0) > 0,
    canNext: (c) => !c.race?.slots[0],
  },
  {
    id: 'cooldown', since: 1, where: 'race', title: 'Cooldowns ⏳',
    text: (c) => {
      const cd = c.race?.cooldowns[0] ?? 0
      return `After you use it, the ability <b>recharges</b>: the button fills back up and glows when ready. Use it as often as you like!${cd > 0 ? ` <span class="tut-cd">Ready in ${Math.ceil(cd)}s</span>` : ' <b>Ready again!</b>'}`
    },
    next: 'Next',
  },
  // ---- v2 (v7 update): new abilities ----
  {
    id: 'emp', since: 2, where: 'any', title: 'New: EMP ⚡',
    text: `<b>EMP</b> zaps every horse around you: they're stunned for ${ABILITY.empStunSeconds}s, then slowed to ${Math.round(ABILITY.empSlowMul * 100)}% speed for ${ABILITY.empSlowSeconds}s. You're immune, and for ${ABILITY.empGhostSeconds}s you turn into a <b>ghost</b> that runs straight through horses.`,
    next: 'Next',
  },
  {
    id: 'hay', since: 2, where: 'any', title: 'New: Orbiting Hay 🌾',
    text: `<b>Orbiting Hay</b>: ${ABILITY.hayBundles} sharp hay bundles circle you for ${ABILITY.haySeconds}s. Each one that hits a horse slows it to ${Math.round(ABILITY.haySlowMul * 100)}% for ${ABILITY.haySlowSeconds}s, and hits stack. Get a horse with all 3 and it <b>explodes</b> (no catch-up boost)!`,
    next: 'Next',
  },
  {
    id: 'papaya', since: 2, where: 'any', title: 'New: Papaya-Bomb 🥭',
    text: (c) => `<b>Papaya-Bomb</b>: use it, then ${c.mobile ? 'tap' : 'click'} on the track to throw. It flies for ${ABILITY.papayaFlight}s and blows up every horse in a big circle, then splats into ${ABILITY.papayaChunks} smaller chunks that pop around it. Press the button again to cancel.`,
    next: 'Next',
  },
  {
    id: 'grapple2', since: 2, where: 'any', title: 'Changed: Grappling Hook 🪝',
    text: 'The hook now has a <b>shorter range</b> and only grabs horses you can reach along the track. The hooked horse explodes only when it gets <b>pulled all the way to you</b>.',
    next: 'Next',
  },
  // ---- v4 (v9 update): more abilities ----
  {
    id: 'rocket', since: 4, where: 'any', title: 'New: Rocket Hooves 🚀',
    text: `<b>Rocket Hooves</b> strap rockets to your hooves: a ${ABILITY.rocketSeconds}s speed boost as strong as the catch-up boost (+${Math.round((HORSE.boostSpeedMul - 1) * 100)}% top speed).`,
    next: 'Next',
  },
  {
    id: 'robot', since: 4, where: 'any', title: 'New: Robot Horse 🤖',
    text: `The <b>Robot Horse</b> replaced the roomba (if you owned the roomba, you own the robot). It's a metal horse a little faster than any real horse. It follows the track, hunts the <b>nearest rival</b> for up to ${ABILITY.robotSeconds}s, and blows them up when it catches them.`,
    next: 'Next',
  },
  {
    id: 'nade', since: 4, where: 'any', title: 'New: Electricity-nade 🌩️',
    text: (c) => `<b>Electricity-nade</b>: use it, then ${c.mobile ? 'tap' : 'click'} on the track to throw, like the papaya. It lands in just ${ABILITY.nadeFlight}s and stuns rivals near it. The shock <b>jumps between horses close together</b>: each one is stunned ${ABILITY.nadeStunSeconds}s, then runs at ${Math.round(ABILITY.nadeSlowMul * 100)}% speed for ${ABILITY.nadeSlowSeconds}s (no catch-up boost). You're immune.`,
    next: 'Next',
  },
  {
    id: 'meteor', since: 7, where: 'any', title: 'New SSR: Meteor Storm ☄️',
    text: `<b>Meteor Storm</b> (SSR) rains ${ABILITY.meteorCount} meteors on random spots all over the track for ${ABILITY.meteorSeconds}s. A <b>red marker</b> appears ${ABILITY.meteorWarn}s before each one lands, so steer away! Each meteor hits a small spot: a rival it hits is stunned ${ABILITY.meteorStunSeconds}s with <b>no catch-up boost</b>. You're immune to your own storm, but bots can cast it on you too.`,
    next: 'Next',
  },
  // ---- v8 (v13 update) ----
  {
    id: 'slots', since: 8, where: 'any', title: 'New: more ability slots ➕',
    text: `In the Magic Shop you can <b>unlock more ability slots</b>: slot 2 costs 🪙${SLOT_PRICES[0].toLocaleString('en-US')}, slot 3 costs 🪙${SLOT_PRICES[1].toLocaleString('en-US')} (${MAX_SLOTS} slots max). Tap a slot, then press Equip to fill it. In a race each slot gets its own button (<kbd>E</kbd>/<kbd>1</kbd>, <kbd>2</kbd>, <kbd>3</kbd>).`,
    next: 'Next',
  },
  {
    id: 'venom', since: 8, where: 'any', title: 'New SR: Venom Bomb 🧪',
    text: (c) => `<b>Venom Bomb</b> (SR): use it, then ${c.mobile ? 'tap' : 'click'} on the track to throw. It splashes a <b>venom pool as wide as the track</b> for ${ABILITY.venomSeconds}s. Rivals that touch it run at ${Math.round(ABILITY.venomSlowMul * 100)}% speed and wobble a little, like a much weaker banana peel. You're immune to your own venom.`,
    next: 'Next',
  },
  {
    id: 'hack', since: 9, where: 'any', title: 'New SSR: Hacking Interface 💻',
    text: (c) => `<b>Hacking Interface</b> (SSR) hacks the <b>nearest horse</b> for ${ABILITY.hackSeconds}s. You get a <b>second steering arrow, tinted purple</b>: the same arrow you steer with, but it drives the hacked horse. ${c.mobile ? 'Drag with a finger on the <b>right half</b> of the screen to drive it, and on the left half to drive you' : 'Drive it with the <kbd>←</kbd> <kbd>↑</kbd> <kbd>→</kbd> arrow keys (<kbd>↓</kbd> brakes) while <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> or the mouse drive you'}. When time runs out the hacked horse <b>explodes</b>, with no catch-up boost.`,
    next: 'Next',
  },
  {
    id: 'vest', since: 8, where: 'any', title: 'New R: Electric Vest 🦺',
    text: `<b>Electric Vest</b> (R) is <b>always on</b> while equipped, with no button to press. If a horse blows you up, the vest zaps it and it <b>explodes too</b>. Your own explosion is a bit shorter (${Math.round((1 - ABILITY.vestMul) * 100)}% less).`,
    next: 'Next',
  },
  {
    id: 'changes8', since: 8, where: 'any', title: 'Changes ⚙️',
    text: `<b>EMP</b>: stun is now ${ABILITY.empStunSeconds}s and you can pass through horses for ${ABILITY.empGhostSeconds}s. <b>Grappling Hook</b>: grabs up to ${ABILITY.grappleMaxTargets} horses at once. <b>Papaya-Bomb</b>: stun is now ${ABILITY.papayaStunSeconds}s. <b>Fences</b> no longer stick to you. And <b>no more reversing</b>: tapping just stops you quickly.`,
    next: 'Next',
  },
  // ---- always last for new players ----
  {
    id: 'done', since: 1, where: 'any', title: "You're ready! 🏆",
    text: 'That\'s everything. Replay this any time with the <b>Tutorial</b> button on the main menu. Good luck!',
    next: "Let's race!",
  },
]

/** One entry in the "What's new" panel. */
export interface NewsItem { id: string; since: number; icon: string; title: string; text: string }

/** Update notes, oldest first. The panel shows the ones newer than the player's saved version. */
export const NEWS: NewsItem[] = [
  // v2 (v7 update)
  { id: 'emp', since: 2, icon: '⚡', title: 'New ability: EMP', text: `Zaps every horse around you: stunned for ${ABILITY.empStunSeconds}s, then slowed to ${Math.round(ABILITY.empSlowMul * 100)}% for ${ABILITY.empSlowSeconds}s.` },
  { id: 'hay', since: 2, icon: '🌾', title: 'New ability: Orbiting Hay', text: `${ABILITY.hayBundles} sharp hay bundles circle you for ${ABILITY.haySeconds}s and slow every horse they touch.` },
  { id: 'papaya', since: 2, icon: '🥭', title: 'New ability: Papaya-Bomb', text: 'Use it, then tap the track to throw. It blows up every horse in a big circle (short stun, no boost).' },
  { id: 'grapple', since: 2, icon: '🪝', title: 'Grappling Hook changed', text: 'Shorter range, needs a clear line along the track, and the horse only explodes once it is pulled all the way to you.' },
  { id: 'tutorial', since: 2, icon: '🎓', title: 'Tutorial', text: 'New players get a hands-on tutorial. Replay it any time from the Tutorial button.' },
  // v3 (v8 update)
  { id: 'hay-buff', since: 3, icon: '🌾', title: 'Hay slows more', text: `Each hay bundle now slows to ${Math.round(ABILITY.haySlowMul * 100)}% (was 85%) for ${ABILITY.haySlowSeconds}s, and hits still stack.` },
  { id: 'hay-triple', since: 3, icon: '💥', title: 'Triple hay = explosion', text: 'Get hit by all 3 bundles of one hay and you explode, with no catch-up boost. Works on every horse, you included!' },
  { id: 'papaya-fast', since: 3, icon: '🥭', title: 'Faster Papaya-Bomb', text: `It now lands in ${ABILITY.papayaFlight}s (was 2s), so it is much harder to dodge.` },
  { id: 'boost', since: 3, icon: '🚀', title: 'Shorter catch-up boost', text: `The boost after getting blown up now lasts ${HORSE.boostSeconds}s (was 4s) and is a little slower (+${Math.round((HORSE.boostSpeedMul - 1) * 100)}%, was +90%).` },
  // v4 (v9 update)
  { id: 'rocket', since: 4, icon: '🚀', title: 'New ability: Rocket Hooves', text: `A ${ABILITY.rocketSeconds}s speed boost for yourself, as strong as the catch-up boost (+${Math.round((HORSE.boostSpeedMul - 1) * 100)}%).` },
  { id: 'robot', since: 4, icon: '🤖', title: 'Roomba → Robot Horse', text: `The roomba is now a Robot Horse: a bit faster than any horse, it follows the track and hunts the nearest rival for up to ${ABILITY.robotSeconds}s, then blows them up. Roomba owners keep it.` },
  { id: 'nade', since: 4, icon: '🌩️', title: 'New ability: Electricity-nade', text: `Throw it like the papaya; it lands in ${ABILITY.nadeFlight}s. The shock chains between horses close together: ${ABILITY.nadeStunSeconds}s stun, then ${Math.round(ABILITY.nadeSlowMul * 100)}% speed for ${ABILITY.nadeSlowSeconds}s.` },
  { id: 'banana-big', since: 4, icon: '🍌', title: 'Bigger banana peels', text: `Banana peels are ${Math.round(ABILITY.bananaArtScale * 100 - 100)}% bigger and much easier to step on: they now trip horses up to ${ABILITY.bananaRadius + 14} away (was 34).` },
  { id: 'nade-stun', since: 5, icon: '🌩️', title: 'Elec-nade stun: 1.25s', text: `The Electricity-nade now stuns for ${ABILITY.nadeStunSeconds}s (was 0.5s). The ${Math.round(ABILITY.nadeSlowMul * 100)}% speed for ${ABILITY.nadeSlowSeconds}s afterwards and the no-boost rule are unchanged.` },
  { id: 'rocket-cd', since: 5, icon: '🚀', title: 'Rocket Hooves cooldown: 23s', text: `Rocket Hooves now take ${ABILITY.cooldown.rocket}s to recharge after each use.` },
  { id: 'gacha', since: 6, icon: '🔮', title: 'The Magic Shop is now a gacha!', text: `Instead of buying abilities, you now <b>roll</b> for them: 🪙${GACHA.price} per roll. Each ability has a rarity: <b>C</b> ${GACHA.rates.C}%, <b>R</b> ${GACHA.rates.R}%, <b>SR</b> ${GACHA.rates.SR}%, <b>SSR</b> ${GACHA.rates.SSR}%. Rolling one you already own refunds coins (C 🪙${GACHA.dupeRefund.C}, R 🪙${GACHA.dupeRefund.R}, SR 🪙${GACHA.dupeRefund.SR}, SSR 🪙${GACHA.dupeRefund.SSR}). Abilities you already unlocked stay yours.` },
  { id: 'johnny', since: 6, icon: '🐴', title: 'Meet Johnny Horseshoe the IV', text: 'The Magic Shop has a new keeper: <b>Johnny Horseshoe the IV</b>. He reacts to every roll, and he goes wild for an <b>SSR</b>. Pull the rarest abilities for a purple magic explosion!' },
  // v7
  { id: 'meteor', since: 7, icon: '☄️', title: 'New SSR ability: Meteor Storm', text: `Summons ${ABILITY.meteorCount} meteors that rain down all over the track for ${ABILITY.meteorSeconds}s. Red markers show where they land. A hit stuns for ${ABILITY.meteorStunSeconds}s with no catch-up boost. The caster is immune. The SSR pool is now Papaya-Bomb, Grappling Hook and Meteor Storm.` },
  { id: 'johnny-big', since: 7, icon: '🐴', title: 'Johnny got a bigger stall', text: 'Johnny Horseshoe the IV is much bigger at the top of the Magic Shop, with a bigger speech bubble and bigger reactions.' },
  { id: 'reveals', since: 7, icon: '🌟', title: 'New SR and SSR reveals', text: 'SR rolls now rain gold coins, spin star rings and flip the card. SSR rolls get a full cinematic: the shop goes dark, a purple magic circle opens, lightning cracks, the orb shatters and the card floats down in a purple aura.' },
  // v13
  { id: 'emp-ghost', since: 8, icon: '👻', title: 'EMP buff: ghost mode', text: `After you fire the EMP you can run straight through horses for ${ABILITY.empGhostSeconds}s instead of bumping into them. The stun is now ${ABILITY.empStunSeconds}s (was 0.75s).` },
  { id: 'walls', since: 8, icon: '🧱', title: 'Fences don\'t stick any more', text: 'Touching the fence now slides you off it and keeps your speed, instead of gluing you to the rail. Same for the bots.' },
  { id: 'grapple3', since: 8, icon: '🪝', title: 'Grappling Hook: 3 at once', text: `The hook now grabs up to ${ABILITY.grappleMaxTargets} horses at the same time, each on its own rope. Every one pulled all the way to you explodes.` },
  { id: 'venom', since: 8, icon: '🧪', title: 'New SR ability: Venom Bomb', text: `Throw it like the papaya. It leaves a venom pool as wide as the track for ${ABILITY.venomSeconds}s: rivals in it run at ${Math.round(ABILITY.venomSlowMul * 100)}% speed and wobble a little (a much weaker banana peel). You're immune.` },
  { id: 'hack', since: 8, icon: '💻', title: 'New SSR ability: Hacking Interface', text: `Hack the nearest horse for ${ABILITY.hackSeconds}s and drive it with a second, purple steering arrow (arrow keys, or drag on the right half on phones). Then it explodes, with no catch-up boost. The SSR pool is now Papaya-Bomb, Grappling Hook, Meteor Storm and Hacking Interface.` },
  { id: 'vest', since: 8, icon: '🦺', title: 'New R ability: Electric Vest', text: `Always on while equipped. Any horse that blows you up explodes too, and your own explosion is ${Math.round((1 - ABILITY.vestMul) * 100)}% shorter.` },
  { id: 'slots', since: 8, icon: '➕', title: 'Unlock more ability slots', text: `Buy a 2nd ability slot for 🪙${SLOT_PRICES[0].toLocaleString('en-US')} and a 3rd for 🪙${SLOT_PRICES[1].toLocaleString('en-US')} in the Magic Shop (max ${MAX_SLOTS}). Each slot has its own button in the race.` },
  { id: 'no-reverse', since: 8, icon: '⛔', title: 'No more reversing', text: 'Horses can no longer go backwards: not you, not a hacked horse, not the bots. <kbd>S</kbd> just brakes, and a tap, right-click or second finger is a quick stop.' },
  { id: 'papaya-stun', since: 8, icon: '🥭', title: 'Papaya-Bomb stun: 2.3s', text: `The Papaya-Bomb now stuns for ${ABILITY.papayaStunSeconds}s (was 1.8s), still with no catch-up boost.` },
  // v9 tutorial (hack arrow update)
  { id: 'hack-arrow', since: 9, icon: '💜', title: 'Hacking: a purple steering arrow', text: 'While you hack a horse, it now gets a purple copy of your own steering arrow: same shape, same pull-to-go-faster. On phones, drag on the right half of the screen to drive the hacked horse (the left half still drives you). On a keyboard, the arrow keys move it. The old pink pad and pink arrow are gone.' },
  // v10 tutorial (rival ability odds)
  { id: 'rival-odds', since: 10, icon: '🎲', title: 'Rival odds + a golden SSR pull', text: `Rival horses now get their ability exactly like a Magic Shop roll: <b>C</b> ${GACHA.rates.C}%, <b>R</b> ${GACHA.rates.R}%, <b>SR</b> ${GACHA.rates.SR}%, <b>SSR</b> ${GACHA.rates.SSR}%. SSRs like Meteor Storm or the Hacking Interface are rare now, and common ones like the Banana Peel show up far more. And pulling an SSR in the Magic Shop now explodes in <b>gold</b> instead of purple.` },
  // v11 tutorial (papaya cluster splat)
  { id: 'papaya-splat', since: 11, icon: '🥭', title: 'Papaya-Bomb splats into chunks', text: `When the Papaya-Bomb lands it still blows up every horse in the big circle (${ABILITY.papayaStunSeconds}s stun), and now it also splats into <b>${ABILITY.papayaChunks} smaller papaya chunks</b> that fly out and pop. A chunk stuns a rival it lands on for ${ABILITY.papayaChunkStunSeconds}s. Chunks never hit the thrower or a horse that is already blown up, and the Electric Vest still zaps the thrower back. Rivals with a Papaya-Bomb splat too.` },
]

/** News for a player who last saw version `seen` (nothing for brand-new players). */
export function newsFor(seen: number): NewsItem[] {
  if (seen <= 0 || seen >= TUTORIAL_VERSION) return []
  return NEWS.filter((n) => n.since > seen)
}

/** What the player has seen: 0 = never played. */
export function seenVersion(): number {
  const raw = localStorage.getItem(TUTORIAL_KEY)
  if (raw !== null) return Number(raw) || 0
  // Players from before the tutorial existed (they already have a save) know the basics.
  return localStorage.getItem('derby.save') ? 1 : 0
}
/** Call once on load: a brand-new player is recorded as "seen 0" before any save is written,
 * so shopping before the first PLAY doesn't turn them into a "returning" player. */
export function initSeen() { if (localStorage.getItem(TUTORIAL_KEY) === null && !localStorage.getItem('derby.save')) localStorage.setItem(TUTORIAL_KEY, '0') }
export function markSeen() { localStorage.setItem(TUTORIAL_KEY, String(TUTORIAL_VERSION)) }


/** Runs a list of steps. The game calls update() every frame and listens to the callbacks. */
export class Tutorial {
  i = -1
  t = 0
  data: Record<string, number> = {}
  constructor(public steps: TutStep[]) {}
  get step(): TutStep | null { return this.steps[this.i] ?? null }
  get finished() { return this.i >= this.steps.length }

  /** Move to the next step. Returns the new step (null when finished). Caller then runs setup. */
  advance(): TutStep | null {
    this.i++; this.t = 0; this.data = {}
    return this.step
  }
}
