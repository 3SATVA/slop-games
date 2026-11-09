import { balance, coinReward, scaledStat, upgradePrice, waveMultipliers } from '../src/config.js';
import { segmentAABB, segmentCircle, segmentSphere } from '../src/geom.js';
import { buildWaveQueue, waveSummary } from '../src/waveplan.js';

let failed = 0;
function assert(cond, msg) {
  if (!cond) {
    failed += 1;
    console.error('FAIL', msg);
  }
}

const m1 = waveMultipliers(1);
assert(m1.hp === 1 && m1.speed === 1 && m1.damage === 1, 'wave 1 is unscaled');

let prev = m1;
for (let wave = 2; wave <= 25; wave++) {
  const m = waveMultipliers(wave);
  assert(m.hp > prev.hp, `hp rises at wave ${wave}`);
  assert(m.damage > prev.damage, `damage rises at wave ${wave}`);
  assert(m.speed + 1e-9 >= prev.speed, `speed never drops at wave ${wave}`);
  assert(m.speed <= balance.scaling.speedCap + 1e-9, `speed cap holds at wave ${wave}`);
  prev = m;
}
assert(waveMultipliers(80).speed === balance.scaling.speedCap, 'late waves sit on the speed cap');

for (const kind of ['normal', 'tank', 'speedy', 'shooter']) {
  const spec = balance.enemies[kind];
  const wave = 15;
  assert(scaledStat(spec.hp, 'hp', wave) > spec.hp, `${kind} hp scales`);
  assert(scaledStat(spec.speed, 'speed', wave) > spec.speed, `${kind} speed scales`);
  assert(scaledStat(spec.damage, 'damage', wave) > spec.damage, `${kind} damage scales`);
  assert(scaledStat(spec.speed, 'speed', 80) <= spec.speed * balance.scaling.speedCap + 1e-6, `${kind} speed capped`);
}

const bossWave = 20;
assert(scaledStat(balance.boss.hp, 'hp', bossWave) > balance.boss.hp, 'boss hp scales');
assert(scaledStat(balance.boss.meleeDamage, 'damage', bossWave) > balance.boss.meleeDamage, 'boss melee scales');
assert(scaledStat(balance.boss.projectileDamage, 'damage', bossWave) > balance.boss.projectileDamage, 'boss projectile damage scales');
assert(scaledStat(balance.boss.chargeDamage, 'damage', bossWave) > balance.boss.chargeDamage, 'boss charge damage scales');
assert(
  Math.min(balance.boss.maxChargeSpeed, balance.boss.chargeSpeed * waveMultipliers(bossWave).speed) <= balance.boss.maxChargeSpeed,
  'charge speed respects absolute cap',
);

const wave1 = waveSummary(buildWaveQueue(1, () => 0.5));
assert(wave1.boss === 0 && wave1.tank === 0 && wave1.speedy === 0 && wave1.shooter === 0, 'wave 1 is only bramble cats');
assert(wave1.normal >= 4, 'wave 1 has a handful of cats');

const wave4 = waveSummary(buildWaveQueue(4, () => 0.2));
assert(wave4.speedy > 0 && wave4.tank > 0 && wave4.shooter > 0 && wave4.normal > 0, 'wave 4 has all four classes');

const wave5 = buildWaveQueue(5, () => 0.3);
assert(wave5.length > waveSummary(buildWaveQueue(1, () => 0.5)).normal, 'wave 5 is a bigger fight');

const wave20 = waveSummary(buildWaveQueue(20, () => 0.4));
assert(wave20.boss === 1, 'wave 20 spawns one boss');
assert(wave20.normal + wave20.speedy + wave20.tank + wave20.shooter > 0, 'the boss brings minions');

assert(coinReward('normal', 1) === balance.enemies.normal.coins, 'base coin reward');
assert(coinReward('boss', 20) >= balance.boss.coins, 'boss pays');
assert(upgradePrice('speed', 1) > upgradePrice('speed', 0), 'upgrade prices climb');

const through = segmentAABB(-2, 0, 2, 0, -0.5, 0.5, -0.5, 0.5);
assert(through !== null && through > 0 && through < 1, 'segment hits an aabb');
assert(segmentAABB(-2, 2, 2, 2, -0.5, 0.5, -0.5, 0.5) === null, 'segment misses an aabb');
assert(segmentCircle(-2, 0, 2, 0, 0, 0, 0.5) !== null, 'segment hits a circle');
const shell = segmentSphere(-8, 0.8, 0, 0, 0.8, 0, 0, 0, 0, 4);
assert(shell !== null && shell > 0 && shell < 1, 'a flat shot hits a dome sphere, not just the equator');

console.log('wave 1', waveSummary(buildWaveQueue(1, () => 0.5)));
console.log('wave 5', waveSummary(buildWaveQueue(5, () => 0.3)), 'mult', waveMultipliers(5));
console.log('wave 20', waveSummary(buildWaveQueue(20, () => 0.4)), 'mult', waveMultipliers(20));
console.log(failed === 0 ? 'balance ok' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
