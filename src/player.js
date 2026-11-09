import { Vector3 } from 'three';
import { balance, upgradePrice } from './config.js';
import { clamp, trySlide } from './geom.js';
import { createCat } from './models.js';

const fwd = new Vector3();
const right = new Vector3();
const aim = new Vector3();
const muzzle = new Vector3();
const look = new Vector3();

export class Player {
  constructor(game) {
    this.game = game;
    this.pos = new Vector3(0, 0, 0);
    this.yaw = 0;
    this.pitch = 0.28;
    this.radius = balance.player.radius;
    this.maxHp = balance.player.maxHealth;
    this.hp = this.maxHp;
    this.stacks = { speed: 0, damage: 0, health: 0 };
    this.coins = game.launch.coins;
    this.weapons = { pistol: true, smg: false, shotgun: false, rifle: false };
    this.current = 'pistol';
    if (game.launch.startGun) {
      this.weapons[game.launch.startGun] = true;
      this.current = game.launch.startGun;
    }
    this.mag = {};
    for (const id of Object.keys(balance.weapons)) this.mag[id] = balance.weapons[id].mag;
    this.reloadT = 0;
    this.fireCd = 0;
    this.iframe = 0;
    this.god = game.launch.god;
    this.alive = true;
    this.inventory = { block: 0, wall: 0, pallet: 0, ballista: 0, catapult: 0, dome: 0 };
    this.buildMode = false;
    this.buildIndex = 0;
    this.buildQuarter = 0;
    this.knock = new Vector3();
    this.moving = 0;
    this.mesh = createCat('player');
    this.mesh.userData.setGun(this.current);
    game.scene.add(this.mesh);
  }

  get buildKind() {
    return balance.buildOrder[this.buildIndex];
  }

  basis() {
    fwd.set(Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    right.set(Math.cos(this.yaw), 0, Math.sin(this.yaw));
  }

  damageMult() {
    return 1 + this.stacks.damage * balance.upgrades.damage.amount;
  }

  moveSpeed() {
    const mult = 1 + this.stacks.speed * balance.upgrades.speed.amount;
    const sprint = this.game.input.key('ShiftLeft') || this.game.input.key('ShiftRight')
      ? balance.player.sprint
      : 1;
    return balance.player.speed * mult * sprint;
  }

  addCoins(n) {
    if (n <= 0) return;
    this.coins += n;
    this.game.coinsEarned += n;
  }

  healFraction(f) {
    if (!this.alive) return;
    this.hp = Math.min(this.maxHp, this.hp + this.maxHp * f);
  }

  hurt(amount, fromX, fromZ) {
    if (!this.alive || this.god || this.iframe > 0 || amount <= 0) return;
    this.hp -= amount;
    this.iframe = balance.player.iframe;
    this.game.audio.hurt();
    this.game.hud.pulseDamage();
    this.game.shake(0.16);
    if (fromX !== undefined) {
      const dx = this.pos.x - fromX;
      const dz = this.pos.z - fromZ;
      const d = Math.hypot(dx, dz) || 1;
      this.knock.set((dx / d) * 7.5, 0, (dz / d) * 7.5);
    }
    if (this.hp <= 0) {
      this.hp = 0;
      this.alive = false;
      this.buildMode = false;
      this.game.onDeath();
    }
  }

  buyWeapon(id) {
    const spec = balance.weapons[id];
    if (!spec || this.weapons[id] || this.coins < spec.price) return false;
    this.coins -= spec.price;
    this.weapons[id] = true;
    this.mag[id] = spec.mag;
    this.current = id;
    this.reloadT = 0;
    this.mesh.userData.setGun(id);
    this.game.audio.buy();
    return true;
  }

  buyUpgrade(id) {
    const spec = balance.upgrades[id];
    if (!spec || this.stacks[id] >= spec.maxStacks) return false;
    const price = upgradePrice(id, this.stacks[id]);
    if (this.coins < price) return false;
    this.coins -= price;
    this.stacks[id] += 1;
    if (id === 'health') {
      this.maxHp += spec.amount;
      this.hp = Math.min(this.maxHp, this.hp + spec.amount);
    }
    this.game.audio.buy();
    return true;
  }

  buyStructure(id) {
    const spec = balance.structures[id];
    if (!spec || this.coins < spec.price) return false;
    this.coins -= spec.price;
    this.inventory[id] += 1;
    this.game.audio.buy();
    return true;
  }

  switchWeapon(id) {
    if (!this.weapons[id] || this.current === id) return;
    this.current = id;
    this.reloadT = 0;
    this.fireCd = 0.1;
    this.buildMode = false;
    this.mesh.userData.setGun(id);
  }

  update(dt, time) {
    const input = this.game.input;
    if (!this.alive) {
      this.mesh.userData.tick(time, 0);
      return;
    }

    if (document.pointerLockElement) {
      const sens = balance.camera.sensitivity;
      this.yaw += input.lookX * sens;
      this.pitch = clamp(this.pitch + input.lookY * sens, balance.camera.minPitch, balance.camera.maxPitch);
    }

    if (input.keyPressed('Digit1')) this.switchWeapon('pistol');
    if (input.keyPressed('Digit2')) this.switchWeapon('smg');
    if (input.keyPressed('Digit3')) this.switchWeapon('shotgun');
    if (input.keyPressed('Digit4')) this.switchWeapon('rifle');
    if (input.keyPressed('KeyB')) this.buildMode = !this.buildMode;
    if (this.buildMode && input.rightPressed) this.buildMode = false;

    if (this.buildMode) {
      if (input.keyPressed('KeyQ')) this.buildQuarter = (this.buildQuarter + 3) % 4;
      if (input.keyPressed('KeyE')) this.buildQuarter = (this.buildQuarter + 1) % 4;
      const n = balance.buildOrder.length;
      if (input.wheel > 0 || input.keyPressed('KeyX')) this.buildIndex = (this.buildIndex + 1) % n;
      if (input.wheel < 0 || input.keyPressed('KeyZ')) this.buildIndex = (this.buildIndex + n - 1) % n;
    }

    this.basis();
    let mx = 0;
    let mz = 0;
    if (input.key('KeyW')) { mx += fwd.x; mz += fwd.z; }
    if (input.key('KeyS')) { mx -= fwd.x; mz -= fwd.z; }
    if (input.key('KeyD')) { mx += right.x; mz += right.z; }
    if (input.key('KeyA')) { mx -= right.x; mz -= right.z; }
    const len = Math.hypot(mx, mz);
    const speed = this.moveSpeed();
    if (len > 0) {
      mx = (mx / len) * speed;
      mz = (mz / len) * speed;
    }
    mx += this.knock.x;
    mz += this.knock.z;
    this.knock.multiplyScalar(Math.max(0, 1 - dt * 4.5));

    const blocked = (x, z, r) => this.game.world.blocked(x, z, r) || !!this.game.structures.blocks(x, z, r, 'player');
    const next = trySlide(this.pos.x, this.pos.z, this.pos.x + mx * dt, this.pos.z + mz * dt, this.radius, blocked);
    this.pos.x = next.x;
    this.pos.z = next.z;
    this.moving = len > 0 ? 1 : 0;

    this.mesh.position.set(this.pos.x, 0, this.pos.z);
    this.mesh.rotation.y = this.yaw;
    this.mesh.userData.tick(time, this.moving);
    if (this.iframe > 0) {
      this.iframe -= dt;
      this.mesh.userData.flash(Math.sin(time * 28) > 0 ? 0.55 : 0);
    } else this.mesh.userData.flash(0);

    this.updateCamera();
    if (!this.buildMode) this.updateCombat(dt);
  }

  updateCamera() {
    this.basis();
    const cam = balance.camera;
    look.set(
      this.pos.x + fwd.x * cam.lookAhead,
      1.15 - this.pitch * 6.2,
      this.pos.z + fwd.z * cam.lookAhead,
    );
    this.game.camera.position.set(
      this.pos.x - fwd.x * cam.back + right.x * cam.shoulder,
      2.55 + this.pitch * 2.4,
      this.pos.z - fwd.z * cam.back + right.z * cam.shoulder,
    );
    this.game.camera.lookAt(look);
  }

  updateCombat(dt) {
    const spec = balance.weapons[this.current];
    this.fireCd -= dt;
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) this.mag[this.current] = spec.mag;
      return;
    }
    const input = this.game.input;
    const empty = this.mag[this.current] <= 0;
    if (input.keyPressed('KeyR') || (empty && input.mouseDown)) {
      if (this.mag[this.current] < spec.mag) {
        this.reloadT = spec.reload;
        this.game.audio.tone(200, 0.07, 'square', 0.02, 110);
      }
      return;
    }
    if (!document.pointerLockElement || !input.mouseDown || this.fireCd > 0 || empty) return;
    this.fireCd = spec.fireInterval;
    this.mag[this.current] -= 1;
    this.shoot(spec);
    this.game.shake(spec.kick);
    if (this.mag[this.current] <= 0) this.reloadT = spec.reload;
  }

  shoot(spec) {
    this.basis();
    this.aimPoint(aim);
    muzzle.set(
      this.pos.x + fwd.x * 0.9 + right.x * 0.28,
      0.86,
      this.pos.z + fwd.z * 0.9 + right.z * 0.28,
    );
    const base = aim.clone().sub(muzzle);
    if (base.dot(fwd) < 0.15 || base.lengthSq() < 0.04) {
      base.copy(fwd);
      base.y = 0;
    }
    base.normalize();
    const side = new Vector3().crossVectors(base, new Vector3(0, 1, 0));
    if (side.lengthSq() < 1e-5) side.set(1, 0, 0);
    side.normalize();
    const lift = new Vector3().crossVectors(side, base).normalize();
    for (let i = 0; i < spec.pellets; i++) {
      const dir = base.clone()
        .addScaledVector(side, (Math.random() - 0.5) * spec.spread)
        .addScaledVector(lift, (Math.random() - 0.5) * spec.spread)
        .normalize();
      this.game.projectiles.spawn({
        pos: muzzle.clone(),
        vel: dir.multiplyScalar(spec.projectileSpeed),
        damage: spec.damage * this.damageMult(),
        team: 'player',
        range: spec.range,
        radius: spec.pellets > 1 ? 0.09 : 0.13,
        scale: spec.pellets > 1 ? 0.65 : 1,
      });
    }
    this.game.audio.shoot(this.current);
    this.game.effects.burst(muzzle.x, muzzle.y, muzzle.z, 0xffe2a0, 0.32);
  }

  aimPoint(out) {
    const raycaster = this.game.raycaster;
    raycaster.setFromCamera(this.game.ndc, this.game.camera);
    const hits = raycaster.intersectObjects(this.game.aimables, true);
    this.basis();
    for (const hit of hits) {
      const dx = hit.point.x - this.pos.x;
      const dz = hit.point.z - this.pos.z;
      if (dx * fwd.x + dz * fwd.z > 0.8) {
        out.copy(hit.point);
        return out;
      }
    }
    out.set(this.pos.x + fwd.x * 26, 0.9, this.pos.z + fwd.z * 26);
    return out;
  }

  animate(time, moving) {
    this.mesh.position.set(this.pos.x, 0, this.pos.z);
    this.mesh.userData.tick(time, moving);
  }
}
