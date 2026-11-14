import {
  AdditiveBlending,
  BoxGeometry,
  CylinderGeometry,
  Mesh,
  type Object3D,
  MeshBasicMaterial,
  PointLight,
  RingGeometry,
  SphereGeometry,
  Vector3,
} from "three";
import { raycastColliders, rayGroundY, raySphere, type Collider } from "./collision.ts";
import { TUNE } from "./tune.ts";

export type ShellTarget = { tag: string; x: number; y: number; z: number; radius: number };

export type BoomEvent = {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  radius: number;
  direct: string | null;
};

type Shell = {
  alive: boolean;
  pos: Vector3;
  vel: Vector3;
  age: number;
  bounces: number;
  mesh: Mesh;
  light: PointLight;
};

const MAX_BOUNCES = 4;
const RICOCHET_RANGE = 220;
const RICOCHET_CONE = Math.cos((33 * Math.PI) / 180);

type Spark = { mesh: Mesh; vx: number; vy: number; vz: number };

type Boom = {
  active: boolean;
  age: number;
  life: number;
  core: Mesh;
  ring: Mesh;
  light: PointLight;
  sparks: Spark[];
  nx: number;
  ny: number;
  nz: number;
};

const _dir = new Vector3();
const _up = new Vector3(0, 1, 0);
const _z = new Vector3(0, 0, 1);

export class Combat {
  cooldown = 0;
  private shells: Shell[] = [];
  private booms: Boom[] = [];
  private puffs: Spark[] = [];
  private events: BoomEvent[] = [];

  constructor(parent: Object3D) {
    for (let i = 0; i < 12; i++) {
      const mesh = new Mesh(
        new CylinderGeometry(0.07, 0.1, 1.15, 8),
        new MeshBasicMaterial({ color: 0xffc14a }),
      );
      const light = new PointLight(0xff9944, 0, 8, 2);
      mesh.visible = false;
      light.visible = false;
      mesh.castShadow = false;
      parent.add(mesh, light);
      this.shells.push({
        alive: false,
        pos: new Vector3(),
        vel: new Vector3(),
        age: 0,
        bounces: 0,
        mesh,
        light,
      });
    }

    for (let i = 0; i < 8; i++) {
      const coreMat = new MeshBasicMaterial({
        color: 0xffe2b0,
        transparent: true,
        opacity: 0,
        blending: AdditiveBlending,
        depthWrite: false,
      });
      const core = new Mesh(new SphereGeometry(0.45, 16, 12), coreMat);
      const ringMat = new MeshBasicMaterial({
        color: 0xffb15a,
        transparent: true,
        opacity: 0,
        side: 2,
        depthWrite: false,
      });
      const ring = new Mesh(new RingGeometry(0.35, 0.7, 28), ringMat);
      const light = new PointLight(0xff8844, 0, 16, 2);
      core.visible = false;
      ring.visible = false;
      light.visible = false;
      parent.add(core, ring, light);
      const sparks: Spark[] = [];
      for (let s = 0; s < 10; s++) {
        const mesh = new Mesh(
          new BoxGeometry(0.12, 0.12, 0.12),
          new MeshBasicMaterial({ color: s % 2 ? 0xfff1c9 : 0xff7a32 }),
        );
        mesh.visible = false;
        parent.add(mesh);
        sparks.push({ mesh, vx: 0, vy: 0, vz: 0 });
      }
      this.booms.push({ active: false, age: 0, life: 0.55, core, ring, light, sparks, nx: 0, ny: 1, nz: 0 });
    }

    for (let i = 0; i < 16; i++) {
      const mesh = new Mesh(
        new SphereGeometry(0.18, 6, 5),
        new MeshBasicMaterial({ color: 0xc8c2b4, transparent: true, opacity: 0.5, depthWrite: false }),
      );
      mesh.visible = false;
      parent.add(mesh);
      this.puffs.push({ mesh, vx: 0, vy: 0, vz: 0 });
    }

    for (let i = 0; i < 24; i++) {
      const mesh = new Mesh(
        new BoxGeometry(0.08, 0.08, 0.16),
        new MeshBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 1, depthWrite: false }),
      );
      mesh.visible = false;
      parent.add(mesh);
      this.glints.push({ mesh, vx: 0, vy: 0, vz: 0 });
    }
  }

  private glints: Spark[] = [];

  reloadScale = 1;

  get reloadReady(): number {
    return 1 - this.cooldown / (TUNE.reload * this.reloadScale);
  }

  fire(x: number, y: number, z: number, dx: number, dy: number, dz: number, vx: number, vy: number, vz: number): boolean {
    if (this.cooldown > 0) return false;
    const shell = this.shells.find((s) => !s.alive);
    if (!shell) return false;
    shell.alive = true;
    shell.age = 0;
    shell.bounces = 0;
    shell.pos.set(x, y, z).addScaledVector(_dir.set(dx, dy, dz), 0.35);
    shell.vel.set(dx, dy, dz).multiplyScalar(TUNE.shellSpeed);
    shell.vel.x += vx * TUNE.shellInherit;
    shell.vel.y += vy * TUNE.shellInherit;
    shell.vel.z += vz * TUNE.shellInherit;
    shell.mesh.visible = true;
    shell.light.visible = true;
    shell.light.intensity = 3;
    this.cooldown = TUNE.reload * this.reloadScale;
    return true;
  }

  puff(x: number, y: number, z: number): void {
    let n = 0;
    for (const puff of this.puffs) {
      if (puff.mesh.visible) continue;
      puff.mesh.visible = true;
      puff.mesh.position.set(x + (Math.random() - 0.5) * 1.4, y + 0.2, z + (Math.random() - 0.5) * 1.4);
      puff.mesh.scale.setScalar(0.6 + Math.random() * 0.8);
      puff.vx = (Math.random() - 0.5) * 3;
      puff.vy = 1.5 + Math.random() * 2;
      puff.vz = (Math.random() - 0.5) * 3;
      const mat = puff.mesh.material as MeshBasicMaterial;
      mat.opacity = 0.45;
      n++;
      if (n >= 6) break;
    }
  }

  /** Advance shells and explosions. Events are valid until the next call. */
  update(dt: number, colliders: readonly Collider[], targets: readonly ShellTarget[] = []): BoomEvent[] {
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.events.length = 0;

    for (const shell of this.shells) {
      if (!shell.alive) continue;
      shell.age += dt;
      const speed = shell.vel.length();
      const dist = speed * dt;
      let hitT = dist;
      let hx = 0;
      let hy = 1;
      let hz = 0;
      let direct: string | null = null;
      let impacted = false;
      if (dist > 1e-5) {
        _dir.copy(shell.vel).multiplyScalar(1 / speed);
        for (let i = 0; i < targets.length; i++) {
          const target = targets[i]!;
          const t = raySphere(
            shell.pos.x, shell.pos.y, shell.pos.z,
            _dir.x, _dir.y, _dir.z,
            target.x, target.y, target.z,
            target.radius,
            dist,
          );
          if (t !== null && t < hitT) {
            hitT = t;
            hx = target.x - (shell.pos.x + _dir.x * t);
            hy = target.y - (shell.pos.y + _dir.y * t);
            hz = target.z - (shell.pos.z + _dir.z * t);
            const nlen = Math.hypot(hx, hy, hz) || 1;
            hx /= nlen;
            hy /= nlen;
            hz /= nlen;
            direct = target.tag;
            impacted = true;
          }
        }
        const hit = raycastColliders(shell.pos.x, shell.pos.y, shell.pos.z, _dir.x, _dir.y, _dir.z, hitT, colliders);
        let metal = false;
        if (hit && hit.t < hitT) {
          hitT = hit.t;
          hx = hit.nx;
          hy = hit.ny;
          hz = hit.nz;
          metal = hit.collider.tag === "metal" && shell.bounces < MAX_BOUNCES;
          if (!metal) {
            direct = hit.collider.tag.startsWith("d:") ? hit.collider.tag : null;
            impacted = true;
          }
        }
        const ground = rayGroundY(shell.pos.y, _dir.y, hitT, 0.04);
        if (ground !== null) {
          hitT = ground;
          hx = 0;
          hy = 1;
          hz = 0;
          direct = null;
          impacted = true;
          metal = false;
        }
        shell.pos.addScaledVector(_dir, hitT);
        if (metal) {
          shell.pos.x += hx * 0.12;
          shell.pos.y += hy * 0.12;
          shell.pos.z += hz * 0.12;
          const vn = shell.vel.x * hx + shell.vel.y * hy + shell.vel.z * hz;
          shell.vel.x -= 2 * vn * hx;
          shell.vel.y -= 2 * vn * hy;
          shell.vel.z -= 2 * vn * hz;
          shell.bounces += 1;
          this.bounceSpark(shell.pos.x, shell.pos.y, shell.pos.z, hx, hy, hz);
          this.redirect(shell, targets, colliders);
        }
      }
      shell.vel.y -= TUNE.shellGravity * dt;
      shell.mesh.position.copy(shell.pos);
      if (shell.vel.lengthSq() > 0.01) {
        _dir.copy(shell.vel).normalize();
        if (_dir.dot(_up) < -0.999) _dir.set(0.001, -1, 0).normalize();
        shell.mesh.quaternion.setFromUnitVectors(_up, _dir);
      }
      shell.light.position.copy(shell.pos);
      const life = shell.bounces > 0 ? 8 : 4;
      if (impacted || shell.age > life || shell.pos.y < -4) {
        if (impacted) this.detonate(shell.pos.x, shell.pos.y, shell.pos.z, hx, hy, hz, direct);
        this.killShell(shell);
      }
    }

    for (const boom of this.booms) {
      if (!boom.active) continue;
      boom.age += dt;
      const k = Math.min(1, boom.age / boom.life);
      const fade = 1 - k;
      boom.core.scale.setScalar(0.35 + k * 7.5);
      (boom.core.material as MeshBasicMaterial).opacity = fade * 0.9;
      boom.ring.scale.setScalar(0.4 + k * 10);
      (boom.ring.material as MeshBasicMaterial).opacity = fade * 0.75;
      boom.light.intensity = fade * fade * 36;
      for (const spark of boom.sparks) {
        spark.vy -= 14 * dt;
        spark.mesh.position.x += spark.vx * dt;
        spark.mesh.position.y += spark.vy * dt;
        spark.mesh.position.z += spark.vz * dt;
        spark.mesh.scale.setScalar(Math.max(0.05, fade));
      }
      if (boom.age >= boom.life) this.hideBoom(boom);
    }

    for (const puff of this.puffs) {
      if (!puff.mesh.visible) continue;
      puff.vy -= 2 * dt;
      puff.mesh.position.x += puff.vx * dt;
      puff.mesh.position.y += puff.vy * dt;
      puff.mesh.position.z += puff.vz * dt;
      const mat = puff.mesh.material as MeshBasicMaterial;
      mat.opacity -= dt * 0.7;
      if (mat.opacity <= 0) puff.mesh.visible = false;
    }

    for (const glint of this.glints) {
      if (!glint.mesh.visible) continue;
      glint.vy -= 10 * dt;
      glint.mesh.position.x += glint.vx * dt;
      glint.mesh.position.y += glint.vy * dt;
      glint.mesh.position.z += glint.vz * dt;
      const mat = glint.mesh.material as MeshBasicMaterial;
      mat.opacity -= dt * 2.4;
      if (mat.opacity <= 0) glint.mesh.visible = false;
    }

    return this.events;
  }

  /** After a metal bounce, steer at an enemy that sits in the new flight cone. */
  private redirect(shell: Shell, targets: readonly ShellTarget[], colliders: readonly Collider[]): void {
    const speed = shell.vel.length();
    if (speed < 1) return;
    const vx = shell.vel.x / speed;
    const vy = shell.vel.y / speed;
    const vz = shell.vel.z / speed;
    let bestCos = RICOCHET_CONE;
    let bx = 0;
    let by = 0;
    let bz = 0;
    let found = false;
    for (let i = 0; i < targets.length; i++) {
      const target = targets[i]!;
      const dx = target.x - shell.pos.x;
      const dy = target.y - shell.pos.y;
      const dz = target.z - shell.pos.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < 1.2 || dist > RICOCHET_RANGE) continue;
      const cos = (dx * vx + dy * vy + dz * vz) / dist;
      if (cos < bestCos) continue;
      const los = raycastColliders(
        shell.pos.x, shell.pos.y, shell.pos.z,
        dx / dist, dy / dist, dz / dist,
        dist,
        colliders,
      );
      if (los && los.collider.tag !== target.tag && los.t < dist - target.radius * 0.35) continue;
      bestCos = cos;
      bx = dx;
      by = dy;
      bz = dz;
      found = true;
    }
    if (!found) return;
    const dist = Math.hypot(bx, by, bz) || 1;
    shell.vel.set(bx / dist * speed, by / dist * speed, bz / dist * speed);
  }

  private bounceSpark(x: number, y: number, z: number, nx: number, ny: number, nz: number): void {
    let n = 0;
    for (const glint of this.glints) {
      if (glint.mesh.visible) continue;
      glint.mesh.visible = true;
      glint.mesh.position.set(x, y, z);
      const mat = glint.mesh.material as MeshBasicMaterial;
      mat.opacity = 1;
      glint.vx = nx * (5 + Math.random() * 6) + (Math.random() - 0.5) * 4;
      glint.vy = ny * 4 + 1.5 + Math.random() * 3;
      glint.vz = nz * (5 + Math.random() * 6) + (Math.random() - 0.5) * 4;
      n++;
      if (n >= 5) break;
    }
  }

  private detonate(x: number, y: number, z: number, nx: number, ny: number, nz: number, direct: string | null): void {
    this.events.push({ x, y, z, nx, ny, nz, radius: TUNE.splashRadius, direct });
    const boom = this.booms.find((b) => !b.active) ?? this.booms[0]!;
    if (boom.active) this.hideBoom(boom);
    boom.active = true;
    boom.age = 0;
    boom.nx = nx;
    boom.ny = ny;
    boom.nz = nz;
    boom.core.visible = true;
    boom.core.position.set(x, y, z);
    boom.core.scale.setScalar(0.3);
    boom.ring.visible = true;
    boom.ring.position.set(x, y, z).addScaledVector(_dir.set(nx, ny, nz), 0.08);
    _dir.set(nx, ny, nz);
    if (_dir.lengthSq() < 1e-8) _dir.set(0, 1, 0);
    else _dir.normalize();
    if (_dir.dot(_z) < -0.999) _dir.set(0, 0.999, -0.04).normalize();
    boom.ring.quaternion.setFromUnitVectors(_z, _dir);
    boom.light.visible = true;
    boom.light.position.set(x, y, z);
    boom.light.intensity = 36;
    for (const spark of boom.sparks) {
      spark.mesh.visible = true;
      spark.mesh.position.set(x, y, z);
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI;
      const sp = 4 + Math.random() * 10;
      spark.vx = Math.sin(phi) * Math.cos(theta) * sp + nx * 3;
      spark.vy = Math.abs(Math.cos(phi)) * sp + 2;
      spark.vz = Math.sin(phi) * Math.sin(theta) * sp + nz * 3;
    }
  }

  private hideBoom(boom: Boom): void {
    boom.active = false;
    boom.core.visible = false;
    boom.ring.visible = false;
    boom.light.visible = false;
    boom.light.intensity = 0;
    for (const spark of boom.sparks) spark.mesh.visible = false;
  }

  private killShell(shell: Shell): void {
    shell.alive = false;
    shell.mesh.visible = false;
    shell.light.visible = false;
  }
}
