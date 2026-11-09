import { Clock, PerspectiveCamera, Plane, Raycaster, Scene, Vector2, Vector3 } from 'three';
import { AudioBus } from './audio.js';
import { balance } from './config.js';
import { Effects } from './effects.js';
import { Enemies } from './enemies.js';
import { rememberBest } from './hud.js';
import { Hud } from './hud.js';
import { Input } from './input.js';
import { Player } from './player.js';
import { Projectiles } from './projectiles.js';
import { Structures } from './structures.js';
import { Waves } from './waves.js';
import { World } from './world.js';

export class Game {
  constructor(renderer, launch) {
    this.renderer = renderer;
    this.launch = launch;
    this.scene = new Scene();
    this.camera = new PerspectiveCamera(balance.camera.fov, 1, 0.05, 180);
    this.clock = new Clock();
    this.raycaster = new Raycaster();
    this.ndc = new Vector2(0, 0);
    this.groundPlane = new Plane(new Vector3(0, 1, 0), 0);
    this.input = new Input();
    this.audio = new AudioBus();
    this.audio.muted = launch.mute;
    this.aimables = [];
    this.world = new World(this.scene);
    this.aimables.push(this.world.ground);
    this.effects = new Effects(this.scene);
    this.projectiles = new Projectiles(this);
    this.structures = new Structures(this);
    this.player = new Player(this);
    this.scene.add(this.camera);
    this.enemies = new Enemies(this);
    this.waves = new Waves(this);
    this.hud = new Hud(this);
    this.state = 'menu';
    this.time = 0;
    this.kills = 0;
    this.coinsEarned = 0;
    this.shakeTime = 0;
    this.shakeMag = 0;
    this.menuYaw = 0.8;
    this.fps = 60;
    this.statsOn = false;
    window.__whisker = this;
  }

  startRun() {
    if (this.state === 'play' || this.state === 'shop') return;
    this.audio.ensure();
    this.state = 'play';
    this.player.alive = true;
    this.hud.showPlay();
    this.waves.begin(this.launch.startWave);
  }

  openShop() {
    this.state = 'shop';
    this.player.buildMode = false;
    if (document.pointerLockElement) document.exitPointerLock();
    this.hud.showShop();
  }

  continueFromShop() {
    this.hud.hideShop();
    this.state = 'play';
    this.waves.begin(this.waves.wave + 1, balance.waves.countdownAfterShop);
  }

  onDeath() {
    if (this.state === 'over') return;
    this.state = 'over';
    this.player.buildMode = false;
    if (document.pointerLockElement) document.exitPointerLock();
    const best = rememberBest(this.waves.wave);
    this.hud.showOver({
      wave: this.waves.wave,
      kills: this.kills,
      coins: this.coinsEarned,
      best,
    });
  }

  shake(amount) {
    this.shakeMag = Math.min(0.42, this.shakeMag + amount);
    this.shakeTime = 0.16;
  }

  update(dt) {
    this.time += dt;
    this.fps += (1 / Math.max(dt, 0.001) - this.fps) * 0.08;
    this.handleDebug();

    if (this.state === 'menu') {
      this.menuYaw += dt * 0.16;
      const r = 12;
      this.camera.position.set(Math.sin(this.menuYaw) * 8.2, 3.4, Math.cos(this.menuYaw) * 8.2);
      this.camera.lookAt(0, 2.35, 0);
      this.player.animate(this.time, 0);
      this.player.mesh.rotation.y = Math.sin(this.time * 0.35) * 0.5;
      this.world.update(this.time);
      this.hud.update();
      this.input.endFrame();
      return;
    }

    if (this.state === 'over') {
      this.player.animate(this.time, 0);
      this.world.update(this.time);
      this.effects.update(dt);
      this.hud.update();
      this.input.endFrame();
      return;
    }

    if (this.state === 'shop') {
      this.player.animate(this.time, 0);
      this.world.update(this.time);
      this.hud.update();
      this.input.endFrame();
      return;
    }

    if (!document.pointerLockElement && this.input.mousePressed) {
      this.renderer.domElement.requestPointerLock();
      this.input.mousePressed = false;
    }

    this.player.update(dt, this.time);
    this.waves.update(dt);
    this.enemies.update(dt, this.time);
    this.structures.update(dt);
    this.projectiles.update(dt);
    this.effects.update(dt);
    this.waves.checkClear();
    this.world.update(this.time);
    if (this.shakeTime > 0) {
      this.shakeTime -= dt;
      this.camera.position.x += (Math.random() - 0.5) * this.shakeMag;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeMag * 0.6;
      this.shakeMag *= 0.86;
    }
    this.hud.update();
    this.input.endFrame();
  }

  handleDebug() {
    const input = this.input;
    if (input.keyPressed('F1')) this.statsOn = !this.statsOn;
    if (input.keyPressed('KeyM')) this.audio.toggle();
    if (this.state === 'menu' && input.keyPressed('Enter')) this.startRun();
    if (this.state === 'over' || this.state === 'menu') return;
    if (input.keyPressed('F2')) this.waves.skipWave();
    if (input.keyPressed('F3')) {
      this.player.addCoins(balance.debug.coinGrant);
      this.audio.coin();
    }
    if (input.keyPressed('F4')) this.player.god = !this.player.god;
    if (input.keyPressed('F6')) {
      this.player.basis();
      const x = this.player.pos.x + Math.sin(this.player.yaw) * 7;
      const z = this.player.pos.z - Math.cos(this.player.yaw) * 7;
      this.enemies.spawnAt('normal', x, z, this.waves.wave);
    }
    if (input.keyPressed('F8')) {
      const next = this.waves.wave < 20 ? 20 : (Math.floor(this.waves.wave / 20) + 1) * 20;
      this.waves.jumpTo(Math.min(balance.debug.maxWave, next));
    }
    if (this.state === 'shop' && (input.keyPressed('Enter') || input.keyPressed('Escape'))) {
      this.continueFromShop();
    }
  }

  resize() {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }
}
