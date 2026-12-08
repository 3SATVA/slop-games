import { balance } from './config.js';
import { shuffle } from './geom.js';

function specialCount(wave, from, every, cap) {
  if (wave < from) return 0;
  return Math.min(cap, Math.ceil((wave - from + 1) / every));
}

export function buildWaveQueue(wave, rng = Math.random) {
  const w = balance.waves;
  const isBoss = wave % balance.boss.every === 0;
  let total = Math.round(w.baseCount + (wave - 1) * w.countPerWave);
  total = Math.max(w.minCount, Math.min(w.maxCount, total));

  let speedy = specialCount(wave, w.speedyFrom, w.speedyEvery, w.speedyCap);
  let tank = specialCount(wave, w.tankFrom, w.tankEvery, w.tankCap);
  let shooter = specialCount(wave, w.shooterFrom, w.shooterEvery, w.shooterCap);

  if (isBoss) {
    speedy = Math.min(speedy, w.bossSpeedy);
    tank = Math.min(tank, w.bossTank);
    shooter = Math.min(shooter, w.bossShooter);
    total = Math.min(total, w.bossMinionCap);
  }

  const normals = Math.max(isBoss ? w.bossMinNormals : w.minNormals, total - speedy - tank - shooter);
  const list = [];
  for (let i = 0; i < normals; i++) list.push('normal');
  for (let i = 0; i < speedy; i++) list.push('speedy');
  for (let i = 0; i < tank; i++) list.push('tank');
  for (let i = 0; i < shooter; i++) list.push('shooter');
  shuffle(list, rng);
  if (isBoss) list.unshift('boss');
  return list;
}

export function waveSummary(queue) {
  const counts = { normal: 0, tank: 0, speedy: 0, shooter: 0, boss: 0 };
  for (const k of queue) counts[k] += 1;
  return counts;
}
