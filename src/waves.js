import { balance } from './config.js';
import { buildWaveQueue, waveSummary } from './waveplan.js';

export class Waves {
  constructor(game) {
    this.game = game;
    this.wave = 1;
    this.queue = [];
    this.phase = 'idle';
    this.phaseTimer = 0;
    this.spawnCd = 0;
  }

  begin(wave, countdown = balance.waves.countdown) {
    this.wave = wave;
    this.queue = buildWaveQueue(wave);
    this.phase = 'countdown';
    this.phaseTimer = countdown;
    this.spawnCd = 0.3;
    const summary = waveSummary(this.queue);
    const sub = summary.boss
      ? 'King Bramble is here'
      : `${this.queue.length} cats incoming`;
    this.game.hud.announce(`Wave ${wave}`, sub);
    this.game.hud.setWave(wave);
    this.game.audio.wave();
    if (summary.boss) this.game.audio.boss();
  }

  update(dt) {
    if (this.game.state !== 'play') return;
    if (this.phase === 'countdown') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.phase = 'fight';
        this.spawnCd = 0.25;
      }
      return;
    }
    if (this.phase !== 'fight') return;
    this.spawnCd -= dt;
    if (this.queue.length === 0 || this.spawnCd > 0) return;
    if (this.game.enemies.aliveCount() >= balance.waves.maxAlive) {
      this.spawnCd = 0.35;
      return;
    }
    const kind = this.queue[0];
    const enemy = this.game.enemies.spawn(kind, this.wave);
    if (!enemy) {
      this.spawnCd = 0.2;
      return;
    }
    this.queue.shift();
    this.spawnCd = balance.waves.spawnInterval * (kind === 'boss' ? 1.5 : 1);
  }

  checkClear() {
    if (this.game.state !== 'play' || this.phase !== 'fight') return;
    if (this.queue.length > 0 || this.game.enemies.aliveCount() > 0) return;
    this.onCleared();
  }

  onCleared() {
    if (this.phase === 'hold') return;
    this.phase = 'hold';
    this.game.player.healFraction(balance.player.betweenWaveHeal);
    if (this.wave % balance.shop.every === 0) this.game.openShop();
    else this.begin(this.wave + 1);
  }

  skipWave() {
    if (this.game.state !== 'play') return;
    this.queue = [];
    this.game.enemies.killAll({ reward: false });
    this.game.projectiles.clear();
    this.phase = 'fight';
    this.onCleared();
  }

  jumpTo(wave) {
    if (this.game.state === 'menu' || this.game.state === 'over') return;
    this.game.enemies.killAll({ reward: false });
    this.game.projectiles.clear();
    this.game.hud.hideShop();
    this.game.state = 'play';
    this.begin(wave, 1.15);
  }
}
