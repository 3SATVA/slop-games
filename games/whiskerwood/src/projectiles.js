import { DodecahedronGeometry, Mesh, MeshBasicMaterial, MeshLambertMaterial, SphereGeometry, Vector3 } from 'three';
import { closestT, segmentAABB, segmentSphere } from './geom.js';

const prev = new Vector3();

export class Projectiles {
  constructor(game) {
    this.game = game;
    this.items = [];
    this.sphere = new SphereGeometry(0.1, 5, 4);
    this.rock = new DodecahedronGeometry(0.24, 0);
    this.mats = {
      player: new MeshBasicMaterial({ color: 0xf6e2a8 }),
      enemy: new MeshBasicMaterial({ color: 0xff4d3a }),
      ally: new MeshBasicMaterial({ color: 0xf0d2a0 }),
      lob: new MeshLambertMaterial({ color: 0xb7b2a8, flatShading: true }),
    };
  }

  spawn(opts) {
    const lob = (opts.gravity || 0) > 0;
    const mesh = new Mesh(lob ? this.rock : this.sphere, lob ? this.mats.lob : this.mats[opts.team]);
    if (!lob) mesh.scale.setScalar(opts.scale || 1);
    mesh.position.copy(opts.pos);
    mesh.castShadow = false;
    this.game.scene.add(mesh);
    this.items.push({
      mesh,
      pos: opts.pos.clone(),
      vel: opts.vel.clone(),
      radius: opts.radius ?? 0.16,
      damage: opts.damage,
      team: opts.team,
      ttl: opts.ttl ?? 2.6,
      gravity: opts.gravity ?? 0,
      aoe: opts.aoe ?? 0,
      maxRange: opts.range ?? 80,
      traveled: 0,
      alive: true,
    });
  }

  clear() {
    for (const p of this.items) this.game.scene.remove(p.mesh);
    this.items = [];
  }

  update(dt) {
    for (const p of this.items) {
      if (!p.alive) continue;
      prev.copy(p.pos);
      p.vel.y -= p.gravity * dt;
      p.pos.addScaledVector(p.vel, dt);
      p.traveled += p.vel.length() * dt;
      p.ttl -= dt;
      p.mesh.position.copy(p.pos);
      if (p.gravity > 0) p.mesh.rotation.y += dt * 5;

      if (p.gravity > 0 && p.pos.y <= 0.22) {
        p.pos.y = 0.22;
        this.explode(p);
        continue;
      }
      if (p.ttl <= 0 || p.traveled > p.maxRange || p.pos.y > 28) {
        this.remove(p);
        continue;
      }
      this.collide(p, prev);
    }
    this.items = this.items.filter((p) => p.alive);
  }

  collide(p, from) {
    let bestT = 1.01;
    let best = null;
    const consider = (t, hit) => {
      if (t !== null && t >= 0 && t <= 1 && t < bestT) {
        bestT = t;
        best = hit;
      }
    };

    if (p.team === 'player' || p.team === 'ally') {
      for (const e of this.game.enemies.list) {
        if (!e.alive || e.dying) continue;
        const hit = closestT(e.x, e.centerY, e.z, from.x, from.y, from.z, p.pos.x, p.pos.y, p.pos.z);
        if (hit.dist <= p.radius + e.hitRadius) consider(hit.t, { type: 'enemy', e });
      }
    }

    if (p.team === 'enemy' && this.game.player.alive) {
      const pl = this.game.player;
      const hit = closestT(pl.pos.x, 0.9, pl.pos.z, from.x, from.y, from.z, p.pos.x, p.pos.y, p.pos.z);
      if (hit.dist <= p.radius + pl.radius) consider(hit.t, { type: 'player' });
    }

    if (p.gravity <= 0) {
      for (const s of this.game.structures.list) {
        if (!s.alive) continue;
        if (s.kind === 'dome' && p.team !== 'enemy') continue;
        const t = this.hitStructure(from, p, s);
        consider(t, { type: 'structure', s });
      }
    }

    if (!best) return false;

    if (best.type === 'enemy') {
      if (p.aoe > 0) this.explode(p);
      else {
        best.e.takeDamage(p.damage);
        this.game.effects.burst(best.e.x, best.e.centerY, best.e.z, 0xffe2b0, 0.55);
        if (p.team === 'player') {
          this.game.audio.hit();
          this.game.hud.flashCrosshair();
        }
        this.remove(p);
      }
      return true;
    }

    if (best.type === 'player') this.game.player.hurt(p.damage, p.pos.x, p.pos.z);
    if (best.type === 'structure' && p.team === 'enemy') best.s.damage(p.damage);
    this.remove(p);
    return true;
  }

  hitStructure(from, p, s) {
    if (s.shape === 'circle') {
      const dx = from.x - s.x;
      const dy = from.y;
      const dz = from.z - s.z;
      if (dx * dx + dy * dy + dz * dz < (s.radius - 0.25) * (s.radius - 0.25)) return null;
      return segmentSphere(from.x, from.y, from.z, p.pos.x, p.pos.y, p.pos.z, s.x, 0, s.z, s.radius);
    }
    if (Math.min(from.y, p.pos.y) > s.height + p.radius) return null;
    return segmentAABB(
      from.x, from.z, p.pos.x, p.pos.z,
      s.minX - p.radius, s.maxX + p.radius,
      s.minZ - p.radius, s.maxZ + p.radius,
    );
  }

  explode(p) {
    if (!p.alive) return;
    const radius = p.aoe || 1.4;
    for (const e of this.game.enemies.list) {
      if (!e.alive || e.dying) continue;
      const d = Math.hypot(e.x - p.pos.x, e.z - p.pos.z);
      const reach = radius + e.radius;
      if (d <= reach) e.takeDamage(p.damage * (1 - (d / reach) * 0.4));
    }
    this.game.effects.burst(p.pos.x, 0.45, p.pos.z, 0xffaa66, Math.max(0.8, radius * 0.42));
    this.game.audio.boom();
    this.game.shake(0.07);
    this.remove(p);
  }

  remove(p) {
    if (!p.alive) return;
    p.alive = false;
    this.game.scene.remove(p.mesh);
  }
}
