import { Vector3 } from 'three';
import { balance, coinReward, waveMultipliers } from './config.js';
import { closestT } from './geom.js';
import { barCanvas, createCat } from './models.js';

export class Enemies {
  constructor(game) {
    this.game = game;
    this.list = [];
  }

  living() {
    return this.list.filter((e) => e.alive && !e.dying && !e.removed);
  }

  aliveCount() {
    return this.living().length;
  }

  getBoss() {
    return this.list.find((e) => e.kind === 'boss' && e.alive && !e.dying) || null;
  }

  nearest(x, z, range, filter) {
    let best = null;
    let bestD = range;
    for (const e of this.living()) {
      if (filter && !filter(e)) continue;
      const d = Math.hypot(e.x - x, e.z - z);
      if (d < bestD) {
        best = e;
        bestD = d;
      }
    }
    return best;
  }

  spawn(kind, wave) {
    const pos = this.findSpawn(kind === 'boss' ? 1.5 : 0.55);
    if (!pos) return null;
    return this.spawnAt(kind, pos.x, pos.z, wave);
  }

  spawnAt(kind, x, z, wave) {
    if (kind === 'boss') return this.addBoss(x, z, wave);
    const spec = balance.enemies[kind];
    if (!spec) return null;
    const mult = waveMultipliers(wave);
    return this.add(kind, x, z, wave, {
      hp: spec.hp * mult.hp,
      speed: spec.speed * mult.speed,
      damage: spec.damage * mult.damage,
      projectileDamage: spec.damage * mult.damage,
      radius: spec.radius,
      hitRadius: spec.hitRadius,
      centerY: spec.centerY,
      meleeReach: spec.meleeReach,
      attackInterval: spec.attackInterval,
      preferredRange: spec.preferredRange,
      minRange: spec.minRange,
      shootRange: spec.shootRange,
      shootInterval: spec.shootInterval,
      projectileSpeed: spec.projectileSpeed,
    });
  }

  addBoss(x, z, wave) {
    const spec = balance.boss;
    const mult = waveMultipliers(wave);
    const boss = this.add('boss', x, z, wave, {
      hp: spec.hp * mult.hp,
      speed: spec.speed * mult.speed,
      damage: spec.meleeDamage * mult.damage,
      projectileDamage: spec.projectileDamage * mult.damage,
      chargeDamage: spec.chargeDamage * mult.damage,
      chargeSpeed: Math.min(spec.maxChargeSpeed, spec.chargeSpeed * mult.speed),
      radius: spec.radius,
      hitRadius: spec.hitRadius,
      centerY: spec.centerY,
      meleeReach: spec.meleeReach,
      attackInterval: spec.attackInterval,
      projectileSpeed: spec.projectileSpeed,
    });
    boss.pattern = 'chase';
    boss.patternT = 1.8;
    boss.patternIndex = -1;
    boss.dashHits = new Set();
    return boss;
  }

  add(kind, x, z, wave, stats) {
    const mesh = createCat(kind);
    const enemy = new Enemy(this.game, { kind, mesh, x, z, wave, ...stats });
    this.game.scene.add(mesh);
    this.game.aimables.push(mesh);
    this.list.push(enemy);
    return enemy;
  }

  findSpawn(extra) {
    const player = this.game.player;
    const radii = [
      balance.world.spawnRadius,
      balance.world.spawnRadius - 4,
      balance.world.spawnRadius - 8,
    ];
    let fallback = null;
    for (const radius of radii) {
      for (let i = 0; i < 24; i++) {
        const ang = Math.random() * Math.PI * 2;
        const x = Math.cos(ang) * radius;
        const z = Math.sin(ang) * radius;
        if (this.occupied(x, z, 0.65 + extra)) continue;
        const spot = { x, z };
        if (Math.hypot(x - player.pos.x, z - player.pos.z) > 12) return spot;
        fallback = fallback || spot;
      }
    }
    return fallback;
  }

  occupied(x, z, radius) {
    if (this.game.world.blocked(x, z, radius)) return true;
    if (this.game.structures.blocks(x, z, radius, 'enemy')) return true;
    for (const e of this.living()) {
      if (Math.hypot(e.x - x, e.z - z) < e.radius + radius) return true;
    }
    return false;
  }

  killAll({ reward = false } = {}) {
    for (const e of [...this.list]) e.removeNow(reward);
    this.list = [];
  }

  update(dt, time) {
    for (const e of this.list) e.update(dt, time);
    const alive = this.living();
    for (let i = 0; i < alive.length; i++) {
      for (let j = i + 1; j < alive.length; j++) {
        const a = alive[i];
        const b = alive[j];
        let dx = b.x - a.x;
        let dz = b.z - a.z;
        let d = Math.hypot(dx, dz);
        const min = a.radius + b.radius;
        if (d < 0.001) {
          dx = 0.05;
          dz = 0;
          d = 0.05;
        }
        if (d < min) {
          const push = (min - d) * 0.5;
          a.x -= (dx / d) * push;
          a.z -= (dz / d) * push;
          b.x += (dx / d) * push;
          b.z += (dz / d) * push;
        }
      }
    }
    const arena = balance.world.arenaRadius;
    for (const e of alive) {
      this.game.structures.resolveEnemy(e);
      const maxR = arena - e.radius - 0.15;
      const d = Math.hypot(e.x, e.z);
      if (d > maxR) {
        e.x *= maxR / d;
        e.z *= maxR / d;
      }
      e.mesh.position.set(e.x, 0, e.z);
    }
    this.list = this.list.filter((e) => !e.removed);
  }
}

class Enemy {
  constructor(game, opts) {
    this.game = game;
    Object.assign(this, opts);
    this.alive = true;
    this.dying = false;
    this.removed = false;
    this.rewarded = false;
    this.maxHp = opts.hp;
    this.flash = 0;
    this.attackCd = Math.random() * 0.4;
    this.shootCd = 0.4 + Math.random() * 0.5;
    this.stuck = 0;
    this.moving = 0;
    this.pattern = 'chase';
    this.patternT = 0;
    this.bar = barCanvas();
    this.bar.sprite.position.y = this.kind === 'boss' ? 2.05 : 1.62;
    this.mesh.add(this.bar.sprite);
    if (this.kind === 'boss') this.bar.sprite.visible = false;
    this.mesh.position.set(this.x, 0, this.z);
  }

  update(dt, time) {
    if (this.removed) return;
    if (this.dying) {
      this.deathT -= dt;
      this.mesh.rotation.z += dt * 2.4;
      this.mesh.position.y -= dt * 0.85;
      if (this.deathT <= 0) this.removeNow(false);
      return;
    }
    this.attackCd -= dt;
    this.shootCd -= dt;
    this.moving = 0;
    if (this.kind === 'boss') this.updateBoss(dt);
    else if (this.kind === 'shooter') this.updateShooter(dt);
    else this.updateMelee(dt);

    if (this.flash > 0) {
      this.flash -= dt;
      this.mesh.userData.flash(Math.min(1, this.flash / 0.08));
    } else if (this.pattern !== 'windup') this.mesh.userData.flash(0);
    if (this.pattern === 'windup') this.mesh.userData.flash(0.55);
    this.mesh.position.set(this.x, 0, this.z);
    this.mesh.userData.tick(time, this.moving);
  }

  updateMelee(dt) {
    const player = this.game.player;
    const blocker = this.game.structures.firstBlocker(this.x, this.z, player.pos.x, player.pos.z);
    if (blocker) {
      if (blocker.surfaceDistance(this.x, this.z) <= this.meleeReach) this.meleeStructure(blocker);
      else this.commitMove(blocker.x, blocker.z, dt);
      return;
    }
    const near = this.touchingStructure();
    if (near) {
      this.meleeStructure(near);
      return;
    }
    const dist = Math.hypot(player.pos.x - this.x, player.pos.z - this.z);
    if (player.alive && dist < this.meleeReach + this.radius * 0.2) this.meleePlayer();
    else this.moveToward(player.pos.x, player.pos.z, dt, true);
  }

  updateShooter(dt) {
    const player = this.game.player;
    const dx = player.pos.x - this.x;
    const dz = player.pos.z - this.z;
    const dist = Math.hypot(dx, dz) || 1;
    const blocker = this.game.structures.firstBlocker(this.x, this.z, player.pos.x, player.pos.z);
    if (blocker) {
      const gap = blocker.surfaceDistance(this.x, this.z);
      if (gap <= this.meleeReach) this.meleeStructure(blocker);
      else if (gap < this.shootRange && this.shootCd <= 0) this.fireAt(blocker.x, Math.min(1.05, blocker.height * 0.55), blocker.z);
      if (gap > this.meleeReach * 0.8) this.commitMove(blocker.x, blocker.z, dt);
      return;
    }
    if (dist < this.shootRange && dist > this.minRange * 0.35 && this.shootCd <= 0) {
      this.fireAt(player.pos.x, 0.9, player.pos.z);
    }
    if (dist < this.minRange) this.moveToward(this.x - dx / dist, this.z - dz / dist, dt, true);
    else if (dist > this.preferredRange) this.moveToward(player.pos.x, player.pos.z, dt, true);
    else this.moveToward(this.x - dz / dist, this.z + dx / dist, dt, false);
    this.face(dx, dz);
  }

  updateBoss(dt) {
    const player = this.game.player;
    this.patternT -= dt;
    if (this.pattern === 'windup') {
      this.face(player.pos.x - this.x, player.pos.z - this.z);
      if (this.patternT <= 0) this.beginDash();
    } else if (this.pattern === 'dash') {
      this.dash(dt);
    } else if (this.pattern === 'recover') {
      if (this.patternT <= 0) this.setPattern('chase', 2.15);
    } else {
      const blocker = this.game.structures.firstBlocker(this.x, this.z, player.pos.x, player.pos.z);
      const dist = Math.hypot(player.pos.x - this.x, player.pos.z - this.z);
      if (blocker && blocker.surfaceDistance(this.x, this.z) <= this.meleeReach) this.meleeStructure(blocker);
      else if (blocker) this.commitMove(blocker.x, blocker.z, dt);
      else if (player.alive && dist < this.meleeReach + 0.2) this.meleePlayer();
      else this.moveToward(player.pos.x, player.pos.z, dt, true);
      if (this.patternT <= 0) this.nextAttack();
    }
  }

  nextAttack() {
    this.patternIndex = (this.patternIndex + 1) % 3;
    const name = ['charge', 'spread', 'summon'][this.patternIndex];
    if (name === 'charge') this.setPattern('windup', 0.72);
    else if (name === 'spread') {
      this.spread();
      this.setPattern('recover', 1.05);
    } else {
      this.summon();
      this.setPattern('recover', 1.1);
    }
  }

  setPattern(name, time) {
    this.pattern = name;
    this.patternT = time;
  }

  beginDash() {
    const player = this.game.player;
    const dx = player.pos.x - this.x;
    const dz = player.pos.z - this.z;
    const len = Math.hypot(dx, dz) || 1;
    this.dashX = dx / len;
    this.dashZ = dz / len;
    this.dashHits = new Set();
    this.setPattern('dash', 0.52);
    this.game.audio.boss();
  }

  dash(dt) {
    const nx = this.x + this.dashX * this.chargeSpeed * dt;
    const nz = this.z + this.dashZ * this.chargeSpeed * dt;
    const struct = this.game.structures.firstBlocker(this.x, this.z, nx, nz);
    if (struct) {
      struct.damage(this.chargeDamage);
      this.game.shake(0.18);
      this.setPattern('recover', 0.75);
      return;
    }
    if (this.game.world.blocked(nx, nz, this.radius)) {
      this.setPattern('recover', 0.55);
      return;
    }
    const player = this.game.player;
    const swept = closestT(player.pos.x, 0.9, player.pos.z, this.x, 0.9, this.z, nx, 0.9, nz);
    if (!this.dashHits.has('player') && swept.dist < this.radius + player.radius + 0.15) {
      this.dashHits.add('player');
      player.hurt(this.chargeDamage, this.x, this.z);
      this.game.shake(0.22);
    }
    this.x = nx;
    this.z = nz;
    this.moving = 1;
    this.face(this.dashX, this.dashZ);
    if (this.patternT <= 0) this.setPattern('recover', 0.6);
  }

  spread() {
    const player = this.game.player;
    const base = Math.atan2(player.pos.x - this.x, player.pos.z - this.z);
    const count = balance.boss.spreadCount;
    const arc = balance.boss.spreadArc;
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      const ang = base - arc / 2 + arc * t;
      const dx = Math.sin(ang);
      const dz = Math.cos(ang);
      this.game.projectiles.spawn({
        pos: new Vector3(this.x + dx * (this.radius + 0.4), 1.25, this.z + dz * (this.radius + 0.4)),
        vel: new Vector3(dx * this.projectileSpeed, 0.15, dz * this.projectileSpeed),
        damage: this.projectileDamage,
        team: 'enemy',
        range: 30,
        radius: 0.22,
        scale: 1.55,
      });
    }
    this.game.audio.boom();
    this.face(Math.sin(base), Math.cos(base));
  }

  summon() {
    const kind = balance.boss.summonKind;
    for (let i = 0; i < balance.boss.summonCount; i++) {
      if (this.game.enemies.aliveCount() >= balance.waves.maxAlive) break;
      const ang = (i / balance.boss.summonCount) * Math.PI * 2 + 0.4;
      const x = this.x + Math.cos(ang) * 2.6;
      const z = this.z + Math.sin(ang) * 2.6;
      if (this.game.enemies.occupied(x, z, 0.45)) continue;
      this.game.enemies.spawnAt(kind, x, z, this.wave);
    }
    this.game.audio.boss();
  }

  fireAt(x, y, z) {
    this.shootCd = this.shootInterval || 1.2;
    const oy = 0.82;
    const dx = x - this.x;
    const dy = y - oy;
    const dz = z - this.z;
    const len = Math.hypot(dx, dy, dz) || 1;
    const sp = this.projectileSpeed || 12;
    this.game.projectiles.spawn({
      pos: new Vector3(this.x + (dx / len) * 0.7, oy, this.z + (dz / len) * 0.7),
      vel: new Vector3((dx / len) * sp, (dy / len) * sp, (dz / len) * sp),
      damage: this.projectileDamage,
      team: 'enemy',
      range: (this.shootRange || 20) + 8,
      radius: 0.18,
      scale: 1.25,
    });
    this.game.audio.tone(170, 0.07, 'square', 0.028, 90);
    this.face(dx, dz);
  }

  commitMove(tx, tz, dt) {
    let dx = tx - this.x;
    let dz = tz - this.z;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    const step = this.speed * dt;
    const nx = this.x + dx * step;
    const nz = this.z + dz * step;
    const hit = this.game.structures.blocks(nx, nz, this.radius * 0.9, 'enemy');
    if (hit) {
      this.meleeStructure(hit);
      this.face(dx, dz);
      return;
    }
    if (!this.game.world.blocked(nx, nz, this.radius)) {
      this.x = nx;
      this.z = nz;
      this.moving = 1;
      this.stuck = 0;
    } else {
      this.stuck += dt;
      if (this.stuck > 0.45) {
        this.x += -dz * step;
        this.z += dx * step;
        this.moving = 1;
      }
    }
    this.face(dx, dz);
  }

  moveToward(tx, tz, dt, chase) {
    let dx = tx - this.x;
    let dz = tz - this.z;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    const dir = this.steer(dx, dz) || { x: dx, z: dz };
    const nx = this.x + dir.x * this.speed * dt;
    const nz = this.z + dir.z * this.speed * dt;
    const blocked = (x, z, r) => this.game.world.blocked(x, z, r) || !!this.game.structures.blocks(x, z, r, 'enemy');
    const before = Math.hypot(this.game.player.pos.x - this.x, this.game.player.pos.z - this.z);
    if (!blocked(nx, nz, this.radius)) {
      this.x = nx;
      this.z = nz;
    } else if (!blocked(nx, this.z, this.radius)) this.x = nx;
    else if (!blocked(this.x, nz, this.radius)) this.z = nz;
    const after = Math.hypot(this.game.player.pos.x - this.x, this.game.player.pos.z - this.z);
    if (chase && after > before - 0.015) this.stuck += dt;
    else this.stuck = 0;
    this.moving = 1;
    this.face(dir.x, dir.z);
  }

  steer(dx, dz) {
    const angles = [0, 0.65, -0.65, 1.15, -1.15, 1.7, -1.7];
    const detour = this.stuck > 0.55 ? (this.stuck % 1.4 < 0.7 ? 0.9 : -0.9) : 0;
    for (const raw of angles) {
      const a = raw + detour;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const x = dx * c - dz * s;
      const z = dx * s + dz * c;
      const nx = this.x + x * (this.radius + 0.65);
      const nz = this.z + z * (this.radius + 0.65);
      const blocked = this.game.world.blocked(nx, nz, this.radius * 0.85)
        || this.game.structures.blocks(nx, nz, this.radius * 0.85, 'enemy');
      if (!blocked) return { x, z };
    }
    return null;
  }

  touchingStructure() {
    let best = null;
    let bestD = 0.42;
    for (const s of this.game.structures.list) {
      if (!s.alive) continue;
      const d = s.surfaceDistance(this.x, this.z);
      if (d < bestD) {
        best = s;
        bestD = d;
      }
    }
    return best;
  }

  meleeStructure(target) {
    this.face(target.x - this.x, target.z - this.z);
    if (this.attackCd > 0) return;
    this.attackCd = this.attackInterval;
    target.damage(this.damage);
    this.game.effects.burst((this.x + target.x) * 0.5, 0.7, (this.z + target.z) * 0.5, 0xffb090, 0.4);
  }

  meleePlayer() {
    const player = this.game.player;
    this.face(player.pos.x - this.x, player.pos.z - this.z);
    if (this.attackCd > 0 || !player.alive) return;
    this.attackCd = this.attackInterval;
    player.hurt(this.damage, this.x, this.z);
  }

  face(dx, dz) {
    if (dx * dx + dz * dz < 1e-6) return;
    this.mesh.rotation.y = Math.atan2(dx, -dz);
  }

  takeDamage(amount) {
    if (!this.alive || this.dying || amount <= 0) return;
    this.hp -= amount;
    this.flash = 0.09;
    if (this.kind !== 'boss') this.bar.setRatio(this.hp / this.maxHp);
    if (this.hp <= 0) this.die();
  }

  die() {
    if (this.dying || this.rewarded) return;
    this.dying = true;
    this.alive = false;
    this.rewarded = true;
    this.deathT = 0.62;
    const amount = coinReward(this.kind, this.wave);
    this.game.player.addCoins(amount);
    this.game.kills += 1;
    this.game.audio.coin();
    this.game.effects.floater(this.x, 1.5, this.z, `+${amount}`);
    this.bar.sprite.visible = false;
  }

  removeNow(reward) {
    if (this.removed) return;
    if (reward && !this.rewarded && !this.dying) {
      const amount = coinReward(this.kind, this.wave);
      this.game.player.addCoins(amount);
      this.game.kills += 1;
      this.rewarded = true;
    }
    this.alive = false;
    this.removed = true;
    const idx = this.game.aimables.indexOf(this.mesh);
    if (idx >= 0) this.game.aimables.splice(idx, 1);
    this.game.scene.remove(this.mesh);
  }
}
