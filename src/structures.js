import { Vector3 } from 'three';
import { balance, footprint } from './config.js';
import { footprintsOverlap, segmentHitsFootprint, surfaceDist } from './geom.js';
import { createStructure, paintStructure } from './models.js';

const hit = new Vector3();

export class Structures {
  constructor(game) {
    this.game = game;
    this.list = [];
    this.ghost = null;
    this.ghostKind = null;
    this.ghostStatus = '';
    this.lastReason = '';
    this.raycaster = game.raycaster;
    this.plane = game.groundPlane;
  }

  blocks(x, z, radius, team) {
    for (const s of this.list) {
      if (!s.alive) continue;
      if (s.kind === 'dome' && team === 'player') continue;
      if (s.shape === 'circle') {
        if (Math.hypot(x - s.x, z - s.z) < s.radius + radius) return s;
      } else if (
        x > s.minX - radius && x < s.maxX + radius
        && z > s.minZ - radius && z < s.maxZ + radius
      ) return s;
    }
    return null;
  }

  firstBlocker(x0, z0, x1, z1) {
    let best = null;
    let bestT = Infinity;
    for (const s of this.list) {
      if (!s.alive) continue;
      const t = s.segmentT(x0, z0, x1, z1);
      if (t !== null && t > 0.01 && t < bestT) {
        bestT = t;
        best = s;
      }
    }
    return best;
  }

  losBlocked(x0, z0, x1, z1, ignore) {
    for (const s of this.list) {
      if (!s.alive || s === ignore || s.kind === 'pallet') continue;
      if (s.kind !== 'dome' && s.height < 1) continue;
      const t = s.segmentT(x0, z0, x1, z1);
      if (t !== null && t > 0.04 && t < 0.96) return true;
    }
    return false;
  }

  evaluate(kind, x, z, quarter) {
    const spec = balance.structures[kind];
    if (!spec) return { ok: false, reason: 'Unknown', x, z };
    const g = balance.world.grid;
    x = Math.round(x / g) * g;
    z = Math.round(z / g) * g;
    const fp = footprint(kind, quarter);
    if ((this.game.player.inventory[kind] || 0) <= 0) return { ok: false, reason: 'None left', x, z };
    const arena = balance.world.arenaRadius - 1.2 - (fp.shape === 'circle' ? fp.radius : Math.max(fp.hx, fp.hz));
    if (x * x + z * z > arena * arena) return { ok: false, reason: 'Outside the clearing', x, z };
    const p = this.game.player;
    if (Math.hypot(x - p.pos.x, z - p.pos.z) > balance.world.placeRange) {
      return { ok: false, reason: 'Too far', x, z };
    }
    if (fp.shape !== 'circle' && Math.hypot(x - p.pos.x, z - p.pos.z) < p.radius + Math.max(fp.hx, fp.hz) * 0.55) {
      return { ok: false, reason: 'Too close', x, z };
    }
    if (this.game.world.blocked(x, z, fp.shape === 'circle' ? 0.8 : Math.min(fp.hx, fp.hz))) {
      return { ok: false, reason: 'Blocked', x, z };
    }
    for (const tree of this.game.world.blockers) {
      const reach = tree.radius + (fp.shape === 'circle' ? fp.radius : Math.max(fp.hx, fp.hz));
      if (Math.hypot(tree.x - x, tree.z - z) < reach) return { ok: false, reason: 'Blocked', x, z };
    }
    for (const s of this.list) {
      if (!s.alive) continue;
      const other = { shape: s.shape, hx: s.hx, hz: s.hz, radius: s.radius };
      if (footprintsOverlap(x, z, fp, s.x, s.z, other, 0.12)) return { ok: false, reason: 'Blocked', x, z };
    }
    return { ok: true, reason: 'Clear', x, z };
  }

  place(kind, x, z, quarter) {
    const spot = this.evaluate(kind, x, z, quarter);
    this.lastReason = spot.reason;
    if (!spot.ok) return null;
    this.game.player.inventory[kind] -= 1;
    const built = this.spawn(kind, spot.x, spot.z, quarter);
    this.game.audio.place();
    this.game.shake(0.04);
    return built;
  }

  spawn(kind, x, z, quarter) {
    const made = createStructure(kind);
    const spec = balance.structures[kind];
    const s = new Structure(this.game, kind, made.group, made.bar, x, z, quarter, spec.hp);
    this.game.scene.add(made.group);
    this.game.aimables.push(made.group);
    this.list.push(s);
    this.shoveEnemies(s);
    return s;
  }

  shoveEnemies(s) {
    for (const e of this.game.enemies.list) {
      if (!e.alive || e.dying) continue;
      this.resolveOne(e, s, true);
    }
  }

  resolveEnemy(e) {
    for (const s of this.list) {
      if (!s.alive) continue;
      this.resolveOne(e, s, false);
    }
  }

  resolveOne(e, s, hard) {
    if (s.shape === 'circle') {
      const dx = e.x - s.x;
      const dz = e.z - s.z;
      const d = Math.hypot(dx, dz);
      const min = s.radius + e.radius;
      if (d < min - (hard ? 0 : 0.03)) {
        const nx = d < 1e-4 ? 1 : dx / d;
        const nz = d < 1e-4 ? 0 : dz / d;
        e.x = s.x + nx * min;
        e.z = s.z + nz * min;
      }
      return;
    }
    const minX = s.minX - e.radius;
    const maxX = s.maxX + e.radius;
    const minZ = s.minZ - e.radius;
    const maxZ = s.maxZ + e.radius;
    if (e.x <= minX || e.x >= maxX || e.z <= minZ || e.z >= maxZ) return;
    const left = e.x - minX;
    const right = maxX - e.x;
    const near = e.z - minZ;
    const far = maxZ - e.z;
    const m = Math.min(left, right, near, far);
    if (!hard && m < 0.04) return;
    if (m === left) e.x = minX;
    else if (m === right) e.x = maxX;
    else if (m === near) e.z = minZ;
    else e.z = maxZ;
  }

  update(dt) {
    const player = this.game.player;
    if (this.game.state === 'play' && player.buildMode && player.alive && document.pointerLockElement) {
      this.updateGhost();
    } else if (this.ghost) {
      this.ghost.visible = false;
      this.ghostStatus = '';
    }

    for (const s of this.list) {
      if (!s.alive) continue;
      s.update(dt);
    }
    this.list = this.list.filter((s) => s.alive);
  }

  updateGhost() {
    const player = this.game.player;
    const kind = player.buildKind;
    if (this.ghostKind !== kind) this.rebuildGhost(kind);
    const point = this.aimGround();
    if (!point) {
      this.ghost.visible = false;
      this.ghostStatus = `${balance.structures[kind].label} · look at the ground`;
      return;
    }
    const spot = this.evaluate(kind, point.x, point.z, player.buildQuarter);
    this.ghost.visible = true;
    this.ghost.position.set(spot.x, 0.04, spot.z);
    this.ghost.rotation.y = player.buildQuarter * (Math.PI / 2);
    const tint = spot.ok ? 0xb6f5c4 : 0xff6d62;
    this.ghost.traverse((o) => {
      if (o.isMesh && o.material?.color) o.material.color.setHex(tint);
    });
    const owned = player.inventory[kind] || 0;
    const label = balance.structures[kind].label;
    this.ghostStatus = spot.ok
      ? `${label} · ${owned} left · click to place`
      : `${label} · ${owned} left · ${spot.reason}`;
    if (spot.ok && this.game.input.mousePressed) this.place(kind, spot.x, spot.z, player.buildQuarter);
  }

  aimGround() {
    this.raycaster.setFromCamera(this.game.ndc, this.game.camera);
    if (!this.raycaster.ray.intersectPlane(this.plane, hit)) return null;
    const player = this.game.player;
    player.basis();
    const dx = hit.x - player.pos.x;
    const dz = hit.z - player.pos.z;
    if (dx * fwdX(player) + dz * fwdZ(player) < 0.6) return null;
    return hit;
  }

  rebuildGhost(kind) {
    if (this.ghost) this.game.scene.remove(this.ghost);
    const made = createStructure(kind);
    this.ghost = made.group;
    this.ghost.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = false;
      o.receiveShadow = false;
      o.material = o.material.clone();
      o.material.transparent = true;
      o.material.opacity = o.userData.dome ? 0.28 : 0.42;
      o.material.depthWrite = false;
    });
    made.bar.sprite.visible = false;
    this.ghost.visible = false;
    this.game.scene.add(this.ghost);
    this.ghostKind = kind;
  }
}

function fwdX(player) {
  return Math.sin(player.yaw);
}
function fwdZ(player) {
  return -Math.cos(player.yaw);
}

class Structure {
  constructor(game, kind, group, bar, x, z, quarter, hp) {
    this.game = game;
    this.kind = kind;
    this.group = group;
    this.bar = bar;
    this.x = x;
    this.z = z;
    this.quarter = quarter;
    this.maxHp = hp;
    this.hp = hp;
    this.alive = true;
    this.cd = Math.random() * 0.45;
    this.kick = 0;
    this.spec = balance.structures[kind];
    this.sync();
  }

  sync() {
    const fp = footprint(this.kind, this.quarter);
    this.shape = fp.shape;
    this.hx = fp.hx;
    this.hz = fp.hz;
    this.radius = fp.radius;
    this.height = fp.height;
    this.minX = this.x - fp.hx;
    this.maxX = this.x + fp.hx;
    this.minZ = this.z - fp.hz;
    this.maxZ = this.z + fp.hz;
    this.group.position.set(this.x, 0, this.z);
    this.group.rotation.y = this.quarter * (Math.PI / 2);
  }

  segmentT(x0, z0, x1, z1) {
    const fp = { shape: this.shape, hx: this.hx, hz: this.hz, radius: this.radius };
    return segmentHitsFootprint(x0, z0, x1, z1, this.x, this.z, fp);
  }

  surfaceDistance(px, pz) {
    const fp = { shape: this.shape, hx: this.hx, hz: this.hz, radius: this.radius };
    return surfaceDist(px, pz, this.x, this.z, fp);
  }

  damage(amount) {
    if (!this.alive || amount <= 0) return;
    this.hp -= amount;
    const ratio = Math.max(0, this.hp / this.maxHp);
    this.bar.setRatio(ratio, ratio < 0.35 ? '#d24b3f' : '#e0a15a');
    paintStructure(this.group, ratio);
    if (this.hp <= 0) this.destroy();
  }

  destroy() {
    if (!this.alive) return;
    this.alive = false;
    this.game.scene.remove(this.group);
    const idx = this.game.aimables.indexOf(this.group);
    if (idx >= 0) this.game.aimables.splice(idx, 1);
    this.game.effects.debris(this.x, 0.5, this.z, this.spec.color);
    this.game.effects.burst(this.x, 0.6, this.z, 0xe7d3b0, 1);
    this.game.audio.boom();
    this.game.shake(0.07);
  }

  update(dt) {
    if (this.kind === 'ballista') this.updateBallista(dt);
    if (this.kind === 'catapult') this.updateCatapult(dt);
  }

  damageWithUpgrades(base) {
    return balance.upgrades.damage.affectsTurrets ? base * this.game.player.damageMult() : base;
  }

  updateBallista(dt) {
    this.cd -= dt;
    if (this.cd > 0) return;
    const spec = this.spec;
    const target = this.game.enemies.nearest(this.x, this.z, spec.range, (e) => (
      !this.game.structures.losBlocked(this.x, this.z, e.x, e.z, this)
    ));
    if (!target) return;
    this.cd = spec.interval;
    const dx = target.x - this.x;
    const dy = target.centerY - 1.2;
    const dz = target.z - this.z;
    const len = Math.hypot(dx, dy, dz) || 1;
    this.game.projectiles.spawn({
      pos: new Vector3(this.x + (dx / len) * 0.8, 1.2, this.z + (dz / len) * 0.8),
      vel: new Vector3((dx / len) * spec.projectileSpeed, (dy / len) * spec.projectileSpeed, (dz / len) * spec.projectileSpeed),
      damage: this.damageWithUpgrades(spec.damage),
      team: 'ally',
      range: spec.range + 6,
      radius: 0.12,
      scale: 0.85,
    });
    this.game.audio.shoot('rifle');
  }

  updateCatapult(dt) {
    this.cd -= dt;
    this.kick = Math.max(0, this.kick - dt * 1.5);
    const arm = this.group.userData.arm;
    if (arm) arm.rotation.x = -0.4 - this.kick;
    if (this.cd > 0) return;
    const spec = this.spec;
    const target = this.game.enemies.nearest(this.x, this.z, spec.range);
    if (!target) return;
    this.cd = spec.interval;
    this.kick = 1;
    const flight = spec.flightTime;
    const sy = 1.25;
    const dx = target.x - this.x;
    const dz = target.z - this.z;
    const dy = 0.25 - sy;
    this.game.projectiles.spawn({
      pos: new Vector3(this.x, sy, this.z),
      vel: new Vector3(dx / flight, (dy + 0.5 * spec.gravity * flight * flight) / flight, dz / flight),
      damage: this.damageWithUpgrades(spec.damage),
      team: 'ally',
      gravity: spec.gravity,
      aoe: spec.aoe,
      ttl: flight + 1.4,
      range: 90,
      radius: 0.26,
    });
    this.game.audio.tone(120, 0.1, 'triangle', 0.035, 70);
  }
}
