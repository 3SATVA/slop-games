import { balance } from './config.js';

export function readLaunch(search) {
  const q = new URLSearchParams(search);
  const waveN = Number(q.get('wave'));
  const startWave = Number.isFinite(waveN) && waveN >= 1
    ? Math.min(balance.debug.maxWave, Math.floor(waveN))
    : 1;

  let coins = 0;
  let stipend = false;
  if (q.has('coins')) {
    coins = Math.max(0, Math.floor(Number(q.get('coins')) || 0));
  } else if (startWave > 1) {
    coins = startWave * balance.debug.stipendPerWave;
    stipend = true;
  }

  const gun = q.get('gun');
  const startGun = gun && balance.weapons[gun] ? gun : null;

  return {
    startWave,
    coins,
    stipend,
    god: q.get('god') === '1',
    mute: q.get('mute') === '1',
    selftest: q.get('selftest') === '1',
    startGun,
    debug: startWave > 1 || q.has('coins') || q.get('god') === '1' || q.get('selftest') === '1' || !!startGun,
  };
}
