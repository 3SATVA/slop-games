import { Vector3 } from 'three';
import { balance, upgradePrice } from './config.js';
import { clamp, trySlide } from './geom.js';
import { createCat, createViewmodel } from './models.js';

const fwd = new Vector3();
const right = new Vector3();
const aim = new Vector3();
const muzzle = new Vector3();
export class Player {
  constructor(game) {
    this.game = game;
    this.pos = new Vector3(0, 0, 0);
    this.yaw = 0;
    this.pitch = 0.12;
    this.recoil = 0;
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
    this.viewmodel = createViewmodel();
    this.viewmodel.visible = false;
    this.viewmodel.userData.setGun(this.current);
    game.camera.add(this.viewmodel);
  }

  get buildKind() {
    return balance.buildOrder[this.buildIndex];
  }

  basis() {
    // Positive yaw is a right turn: forward (sin yaw, -cos yaw), right (cos yaw, sin yaw).
    // That matches the camera only because updateCamera negates yaw. Three.js
    // rotation.y is counterclockwise from above, so +rotation.y looks left.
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
    this.game.shake(0.12);
    let hitAngle = null;
    if (fromX !== undefined) {
      const dx = fromX - this.pos.x;
      const dz = fromZ - this.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      this.knock.set((-dx / d) * 7.5, 0, (-dz / d) * 7.5);
      hitAngle = Math.atan2(dx, -dz) - this.yaw;
    }
    this.game.hud.pulseDamage(hitAngle);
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
    this.viewmodel.userData.setGun(id);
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
    this.viewmodel.userData.setGun(id);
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
    this.mesh.rotation.y = -this.yaw;
    this.mesh.userData.tick(time, 0);
    if (this.iframe > 0) this.iframe -= dt;

    this.updateCamera();
    this.updateView(dt, time);
    if (!this.buildMode) this.updateCombat(dt);
  }

  updateCamera() {
    const cam = this.game.camera;
    cam.position.set(this.pos.x, balance.camera.eye, this.pos.z);
    cam.rotation.order = 'YXZ';
    cam.rotation.y = -this.yaw;
    cam.rotation.x = -this.pitch;
    cam.rotation.z = 0;
    cam.updateMatrixWorld();
  }

  updateView(dt, time) {
    this.syncPresentation();
    this.recoil = Math.max(0, this.recoil - dt * (this.recoil > 0.35 ? 5.5 : 9));
    const step = this.moving ? Math.sin(time * 9.5) : Math.sin(time * 1.6) * 0.35;
    const reloadSpec = balance.weapons[this.current];
    const reload = this.reloadT > 0 ? Math.sin((1 - this.reloadT / reloadSpec.reload) * Math.PI) : 0;
    const rig = this.viewmodel;
    rig.position.set(
      step * 0.014,
      Math.abs(step) * this.moving * -0.012 - reload * 0.07,
      this.recoil * 0.065,
    );
    rig.rotation.set(
      -this.recoil * 0.28 + reload * 0.62,
      step * 0.025,
      reload * -0.22,
    );
  }

  syncPresentation() {
    const menu = this.game.state === 'menu';
    this.mesh.visible = menu;
    this.viewmodel.visible = !menu;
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
    this.recoil = Math.min(1.35, this.recoil + 0.42 + spec.kick * 3.2);
    this.game.shake(spec.kick);
    if (this.mag[this.current] <= 0) this.reloadT = spec.reload;
  }

  shoot(spec) {
    const cam = this.game.camera;
    cam.getWorldDirection(aim);
    const side = new Vector3().crossVectors(aim, new Vector3(0, 1, 0));
    if (side.lengthSq() < 1e-5) side.set(1, 0, 0);
    side.normalize();
    const lift = new Vector3().crossVectors(side, aim).normalize();
    muzzle.copy(cam.position).addScaledVector(aim, 0.42);
    for (let i = 0; i < spec.pellets; i++) {
      const dir = aim.clone()
        .addScaledVector(side, (Math.random() - 0.5) * spec.spread)
        .addScaledVector(lift, (Math.random() - 0.5) * spec.spread)
        .normalize();
      this.game.projectiles.spawn({
        pos: muzzle.clone().addScaledVector(dir, 0.15),
        vel: dir.multiplyScalar(spec.projectileSpeed),
        damage: spec.damage * this.damageMult(),
        team: 'player',
        range: spec.range,
        radius: spec.pellets > 1 ? 0.09 : 0.13,
        scale: spec.pellets > 1 ? 0.65 : 1,
      });
    }
    this.game.audio.shoot(this.current);
    this.game.effects.burst(muzzle.x, muzzle.y, muzzle.z, 0xffe2a0, 0.28);
  }

  animate(time, moving) {
    this.mesh.position.set(this.pos.x, 0, this.pos.z);
    this.mesh.userData.tick(time, moving);
    this.syncPresentation();
  }
}
