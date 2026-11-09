/**
 * Whiskerwood balance.
 *
 * Enemy health, movement speed, and damage all scale every wave:
 *
 *   multiplier = min(1 + (wave - 1) * perWave, cap)
 *   stat       = classBase * multiplier
 *
 * Wave 1 is exactly the class base (multiplier 1).
 * Speed uses a multiplier cap so classes stay distinct and late waves
 * stay playable. Health and damage are uncapped unless you set a finite cap.
 * The same three multipliers apply to every class, including shooter
 * projectile damage and the boss (melee, projectiles, and charge damage).
 * Charge velocity also respects boss.maxChargeSpeed (absolute units/sec).
 *
 * Stats are rolled when an enemy spawns and do not change mid-wave.
 */

export const balance = {
  scaling: {
    hpPerWave: 0.12,
    hpCap: Infinity,
    speedPerWave: 0.03,
    speedCap: 1.55,
    damagePerWave: 0.08,
    damageCap: Infinity,
  },

  world: {
    arenaRadius: 32,
    spawnRadius: 27.2,
    clearingRadius: 8.6,
    placeRange: 14,
    grid: 2,
  },

  camera: {
    back: 6.6,
    shoulder: 1.15,
    lookAhead: 14,
    minPitch: -0.42,
    maxPitch: 0.95,
    sensitivity: 0.0022,
  },

  player: {
    maxHealth: 100,
    speed: 7.15,
    sprint: 1.2,
    radius: 0.52,
    iframe: 0.52,
    betweenWaveHeal: 0.22,
    color: 0xe39a45,
    dark: 0xb8742e,
    eye: 0x1d2420,
  },

  weapons: {
    pistol: {
      label: 'Pocket pistol',
      slot: 1,
      price: 0,
      damage: 15,
      fireInterval: 0.3,
      mag: 12,
      reload: 1.05,
      pellets: 1,
      spread: 0.012,
      projectileSpeed: 58,
      range: 38,
      kick: 0.02,
    },
    smg: {
      label: 'Alley sprayer',
      slot: 2,
      price: 90,
      damage: 7,
      fireInterval: 0.078,
      mag: 32,
      reload: 1.28,
      pellets: 1,
      spread: 0.055,
      projectileSpeed: 52,
      range: 30,
      kick: 0.012,
    },
    shotgun: {
      label: 'Barn scatter',
      slot: 3,
      price: 120,
      damage: 8,
      fireInterval: 0.72,
      mag: 6,
      reload: 1.7,
      pellets: 6,
      spread: 0.16,
      projectileSpeed: 40,
      range: 13.5,
      kick: 0.07,
    },
    rifle: {
      label: 'Long whisker',
      slot: 4,
      price: 170,
      damage: 38,
      fireInterval: 0.5,
      mag: 6,
      reload: 1.5,
      pellets: 1,
      spread: 0.004,
      projectileSpeed: 78,
      range: 52,
      kick: 0.045,
    },
  },

  upgrades: {
    speed: {
      label: 'Swift paws',
      desc: 'Move faster',
      price: 55,
      priceGrowth: 1.55,
      amount: 0.08,
      maxStacks: 5,
    },
    damage: {
      label: 'Sharper teeth',
      desc: 'Gun and turret damage',
      price: 70,
      priceGrowth: 1.5,
      amount: 0.12,
      maxStacks: 6,
      affectsTurrets: true,
    },
    health: {
      label: 'Extra life',
      desc: 'Max health, and heal that much',
      price: 50,
      priceGrowth: 1.48,
      amount: 25,
      maxStacks: 6,
    },
  },

  structures: {
    block: {
      label: 'Stone block',
      desc: 'A stout cube. Stops cats and bullets.',
      price: 18,
      hp: 150,
      shape: 'aabb',
      hx: 0.95,
      hz: 0.95,
      height: 1.85,
      color: 0x8d8a84,
      dark: 0x6a6762,
    },
    wall: {
      label: 'Timber wall',
      desc: 'Long cover. Rotate it to close a lane.',
      price: 28,
      hp: 210,
      shape: 'aabb',
      hx: 1.9,
      hz: 0.34,
      height: 2.15,
      color: 0x8a5a32,
      dark: 0x5c3b22,
    },
    pallet: {
      label: 'Wood pallet',
      desc: 'Cheap and low. Bullets fly over it; cats do not.',
      price: 12,
      hp: 70,
      shape: 'aabb',
      hx: 0.9,
      hz: 0.9,
      height: 0.48,
      color: 0xb4844e,
      dark: 0x7c5a30,
    },
    ballista: {
      label: 'Ballista',
      desc: 'Bolts the nearest cat it can see.',
      price: 100,
      hp: 90,
      shape: 'aabb',
      hx: 0.75,
      hz: 0.75,
      height: 1.55,
      color: 0x7a4e2a,
      dark: 0x3e342c,
      damage: 22,
      interval: 1.05,
      range: 24,
      projectileSpeed: 32,
    },
    catapult: {
      label: 'Catapult',
      desc: 'Lobs a stone. Splash where it lands.',
      price: 145,
      hp: 110,
      shape: 'aabb',
      hx: 0.85,
      hz: 0.85,
      height: 1.7,
      color: 0x6d5340,
      dark: 0x8a8e94,
      damage: 26,
      interval: 2.5,
      range: 26,
      aoe: 3.3,
      gravity: 22,
      flightTime: 0.95,
    },
    dome: {
      label: 'Forcefield dome',
      desc: 'You can walk and shoot through it. They cannot.',
      price: 160,
      hp: 300,
      shape: 'circle',
      hx: 4.8,
      hz: 4.8,
      radius: 4.8,
      height: 4.8,
      color: 0x8fd0e8,
      dark: 0xd7f4ff,
    },
  },

  buildOrder: ['block', 'wall', 'pallet', 'ballista', 'catapult', 'dome'],

  enemies: {
    normal: {
      label: 'Bramble cat',
      hp: 36,
      speed: 3.5,
      damage: 9,
      radius: 0.48,
      hitRadius: 0.62,
      centerY: 0.72,
      scale: 1,
      color: 0x6d3d8a,
      dark: 0x41245a,
      eye: 0xff3a3a,
      meleeReach: 1.22,
      attackInterval: 0.88,
      coins: 6,
    },
    tank: {
      label: 'Bulwark',
      hp: 120,
      speed: 2.05,
      damage: 14,
      radius: 0.72,
      hitRadius: 0.9,
      centerY: 0.9,
      scale: 1.38,
      color: 0x8e3030,
      dark: 0x561c1c,
      eye: 0xff5a3a,
      meleeReach: 1.6,
      attackInterval: 1.12,
      coins: 14,
    },
    speedy: {
      label: 'Skitter',
      hp: 20,
      speed: 6.35,
      damage: 7,
      radius: 0.38,
      hitRadius: 0.48,
      centerY: 0.58,
      scale: 0.78,
      color: 0x86b83a,
      dark: 0x4e7320,
      eye: 0xfff1a8,
      meleeReach: 1.05,
      attackInterval: 0.64,
      coins: 8,
    },
    shooter: {
      label: 'Spitter',
      hp: 30,
      speed: 3.25,
      // Melee and projectile damage. Both pick up damage scaling.
      damage: 8,
      radius: 0.48,
      hitRadius: 0.6,
      centerY: 0.72,
      scale: 1.02,
      color: 0x3c5d8c,
      dark: 0x243652,
      eye: 0xff4040,
      meleeReach: 1.15,
      attackInterval: 0.95,
      preferredRange: 12.5,
      minRange: 7.4,
      shootRange: 19,
      shootInterval: 1.25,
      projectileSpeed: 12.5,
      coins: 11,
    },
  },

  boss: {
    name: 'King Bramble',
    every: 20,
    hp: 780,
    speed: 3.7,
    meleeDamage: 16,
    projectileDamage: 11,
    chargeDamage: 22,
    chargeSpeed: 13.5,
    maxChargeSpeed: 17,
    radius: 1.28,
    hitRadius: 1.5,
    centerY: 1.55,
    scale: 2.4,
    meleeReach: 2.35,
    attackInterval: 0.95,
    projectileSpeed: 11.5,
    spreadCount: 9,
    spreadArc: 1.05,
    summonCount: 3,
    summonKind: 'speedy',
    coins: 80,
    color: 0x2c2628,
    dark: 0x141012,
    eye: 0xff2a22,
    accent: 0xd4923a,
  },

  waves: {
    baseCount: 5,
    countPerWave: 1.35,
    minCount: 4,
    maxCount: 28,
    minNormals: 3,
    spawnInterval: 0.6,
    countdown: 2.6,
    countdownAfterShop: 6.5,
    speedyFrom: 2,
    speedyEvery: 2,
    speedyCap: 6,
    tankFrom: 3,
    tankEvery: 3,
    tankCap: 4,
    shooterFrom: 4,
    shooterEvery: 3,
    shooterCap: 5,
    bossMinionCap: 8,
    bossMinNormals: 2,
    bossSpeedy: 3,
    bossTank: 1,
    bossShooter: 2,
    maxAlive: 32,
  },

  shop: {
    every: 5,
    lines: [
      'Fish coin only. I don\'t take mice.',
      'A wall is a suggestion. A ballista is a sentence.',
      'The dome drinks hits so you don\'t have to.',
      'King Bramble sheds on the furniture. Plan accordingly.',
    ],
  },

  coins: {
    // Extra reward on top of the class coin value.
    perWave: 0.04,
    cap: 2.2,
  },

  debug: {
    stipendPerWave: 30,
    coinGrant: 200,
    maxWave: 100,
  },
};

export function waveMultipliers(wave) {
  const s = balance.scaling;
  const steps = Math.max(0, wave - 1);
  return {
    hp: Math.min(s.hpCap, 1 + steps * s.hpPerWave),
    speed: Math.min(s.speedCap, 1 + steps * s.speedPerWave),
    damage: Math.min(s.damageCap, 1 + steps * s.damagePerWave),
  };
}

export function scaledStat(base, key, wave) {
  return base * waveMultipliers(wave)[key];
}

export function upgradePrice(id, stacks) {
  const u = balance.upgrades[id];
  return Math.round(u.price * Math.pow(u.priceGrowth, stacks));
}

export function coinReward(kind, wave) {
  const base = kind === 'boss' ? balance.boss.coins : balance.enemies[kind].coins;
  const mult = Math.min(balance.coins.cap, 1 + Math.max(0, wave - 1) * balance.coins.perWave);
  return Math.max(1, Math.round(base * mult));
}

export function footprint(kind, quarter) {
  const spec = balance.structures[kind];
  const swap = quarter % 2 === 1;
  return {
    shape: spec.shape,
    hx: swap ? spec.hz : spec.hx,
    hz: swap ? spec.hx : spec.hz,
    radius: spec.radius || Math.max(spec.hx, spec.hz),
    height: spec.height,
  };
}
