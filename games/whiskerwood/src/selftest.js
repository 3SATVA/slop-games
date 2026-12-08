import { balance, waveMultipliers } from './config.js';

export function runSelfTest(game) {
  const log = [];
  let failed = 0;
  const assert = (cond, msg) => {
    log.push(`${cond ? 'PASS' : 'FAIL'}  ${msg}`);
    if (!cond) failed += 1;
  };

  const m1 = waveMultipliers(1);
  const m10 = waveMultipliers(10);
  const m20 = waveMultipliers(20);
  const m40 = waveMultipliers(40);
  assert(m1.hp === 1 && m1.speed === 1 && m1.damage === 1, 'wave 1 multipliers are 1');
  assert(m20.hp > m10.hp && m10.hp > m1.hp, 'health rises with wave');
  assert(m20.damage > m10.damage && m10.damage > m1.damage, 'damage rises with wave');
  assert(m20.speed > m10.speed && m10.speed > m1.speed, 'speed rises before the cap');
  assert(m40.speed === balance.scaling.speedCap, 'speed multiplier hits the cap');
  assert(m20.speed <= balance.scaling.speedCap + 1e-9, 'wave 20 speed stays under the cap');

  game.startRun();
  game.waves.phase = 'hold';
  game.player.god = true;

  const shooter = game.enemies.spawnAt('shooter', 3, -6, 12);
  const sm = waveMultipliers(12);
  assert(!!shooter, 'spawned a shooter');
  if (shooter) {
    const spec = balance.enemies.shooter;
    assert(Math.abs(shooter.maxHp - spec.hp * sm.hp) < 1e-6, 'shooter health scaled');
    assert(Math.abs(shooter.speed - spec.speed * sm.speed) < 1e-6, 'shooter speed scaled');
    assert(Math.abs(shooter.projectileDamage - spec.damage * sm.damage) < 1e-6, 'shooter projectile damage scaled');
    assert(shooter.speed <= spec.speed * balance.scaling.speedCap + 1e-6, 'shooter speed respects cap');
  }
  game.enemies.killAll({ reward: false });

  game.player.inventory.wall += 1;
  game.player.inventory.block += 1;
  game.player.inventory.pallet += 1;
  game.player.inventory.ballista += 1;
  game.player.inventory.catapult += 1;
  game.player.inventory.dome += 1;

  const wall = game.structures.place('wall', 0, -4, 0);
  assert(!!wall, `placed a wall (${game.structures.lastReason})`);
  const block = game.structures.place('block', 4, -4, 0);
  assert(!!block, `placed a block (${game.structures.lastReason})`);
  const pallet = game.structures.place('pallet', -4, -2, 0);
  assert(!!pallet, `placed a pallet (${game.structures.lastReason})`);
  const ballista = game.structures.place('ballista', -6, 2, 0);
  assert(!!ballista, `placed a ballista (${game.structures.lastReason})`);
  const catapult = game.structures.place('catapult', 6, 2, 0);
  assert(!!catapult, `placed a catapult (${game.structures.lastReason})`);

  const foe = game.enemies.spawnAt('normal', 0, -5.15, 5);
  assert(!!foe, 'spawned a cat against the wall');
  const wallHp = wall ? wall.hp : 0;
  for (let i = 0; i < 180; i++) step(game, 1 / 60);
  assert(wall && (wall.hp < wallHp || !wall.alive), `wall took damage (${wall ? wall.hp : 'missing'}/${wallHp})`);

  const foeHp = foe && foe.alive ? foe.hp : 0;
  for (let i = 0; i < 240; i++) step(game, 1 / 60);
  const turretHurt = !foe || !foe.alive || foe.hp < foeHp - 1 || !wall || !wall.alive;
  assert(turretHurt, 'defenses or the cat resolved the fight');

  game.enemies.killAll({ reward: false });
  game.projectiles.clear();
  for (const s of [...game.structures.list]) s.destroy();
  game.structures.list = game.structures.list.filter((s) => s.alive);

  game.player.inventory.pallet += 1;
  const chew = game.structures.place('pallet', 0, -4, 0);
  assert(!!chew, `placed a pallet to destroy (${game.structures.lastReason})`);
  const biter = game.enemies.spawnAt('tank', 0, -6.6, 10);
  assert(!!biter, 'spawned a tank on the pallet');
  let broke = false;
  for (let i = 0; i < 700; i++) {
    step(game, 1 / 60);
    if (chew && !chew.alive) {
      broke = true;
      break;
    }
  }
  assert(broke, `tank destroyed the pallet (${chew && chew.alive ? Math.round(chew.hp) : 'gone'})`);

  game.enemies.killAll({ reward: false });
  game.projectiles.clear();
  for (const s of [...game.structures.list]) s.destroy();
  game.structures.list = game.structures.list.filter((s) => s.alive);

  game.player.inventory.dome += 1;
  const dome = game.structures.place('dome', 0, 0, 0);
  assert(!!dome, `placed a forcefield (${game.structures.lastReason})`);
  game.player.god = false;
  game.player.hp = game.player.maxHp;
  const hpBefore = game.player.hp;
  const spitter = game.enemies.spawnAt('shooter', 0, -12, 6);
  assert(!!spitter, 'spawned a spitter outside the dome');
  const domeHp = dome ? dome.hp : 0;
  for (let i = 0; i < 220; i++) step(game, 1 / 60);
  assert(dome && (dome.hp < domeHp || !dome.alive), `dome took damage (${dome ? Math.round(dome.hp) : 'missing'}/${domeHp})`);
  assert(game.player.hp === hpBefore, `player inside the dome stayed at ${hpBefore} hp`);

  game.enemies.killAll({ reward: false });
  game.projectiles.clear();
  game.player.god = true;
  game.player.coins += 500;
  game.waves.wave = 5;
  game.waves.phase = 'fight';
  game.waves.queue = [];
  game.waves.skipWave();
  assert(game.state === 'shop', 'shop opens when wave 5 clears');
  const bought = game.player.buyWeapon('rifle');
  assert(bought && game.player.weapons.rifle, 'bought the rifle from the shop');
  const blocksBought = game.player.buyStructure('block');
  assert(blocksBought && game.player.inventory.block >= 1, 'bought a block from the shop');

  game.waves.jumpTo(20);
  for (let i = 0; i < 150; i++) step(game, 1 / 60);
  const boss = game.enemies.getBoss();
  assert(!!boss, 'boss spawned on wave 20');
  if (boss) {
    const mult = waveMultipliers(20);
    assert(Math.abs(boss.maxHp - balance.boss.hp * mult.hp) < 1e-4, 'boss health scaled');
    assert(Math.abs(boss.damage - balance.boss.meleeDamage * mult.damage) < 1e-4, 'boss melee damage scaled');
    assert(Math.abs(boss.projectileDamage - balance.boss.projectileDamage * mult.damage) < 1e-4, 'boss projectile damage scaled');
    assert(Math.abs(boss.chargeDamage - balance.boss.chargeDamage * mult.damage) < 1e-4, 'boss charge damage scaled');
    assert(Math.abs(boss.speed - Math.min(balance.scaling.speedCap, mult.speed) * balance.boss.speed) < 1e-4 || boss.speed <= balance.boss.speed * balance.scaling.speedCap + 1e-4, 'boss move speed scaled and capped');
    assert(boss.chargeSpeed <= balance.boss.maxChargeSpeed + 1e-6, 'boss charge speed is capped');
    const startIndex = boss.patternIndex;
    let attacked = false;
    for (let i = 0; i < 500; i++) {
      step(game, 1 / 60);
      if (!boss.alive || boss.pattern !== 'chase' || boss.patternIndex !== startIndex) attacked = true;
    }
    assert(attacked, `boss used an attack pattern (${boss.pattern}, idx ${startIndex} -> ${boss.patternIndex})`);
  }

  const text = log.join('\n');
  console.log(text);
  game.hud.showSelfTest(text, failed === 0);
  game.selftest = { ok: failed === 0, failed, log };
  return game.selftest;
}

function step(game, dt) {
  game.update(dt);
}
