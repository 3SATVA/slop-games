import {
  ACESFilmicToneMapping,
  AmbientLight,
  BackSide,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Fog,
  HemisphereLight,
  Group,
  Mesh,
  MeshStandardMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { createArena, createMetalArena, type Arena } from "./arena.ts";
import type { RampPatch } from "./ground.ts";
import { AudioBus } from "./audio.ts";
import { raycastColliders, rayGroundY, raySphere, runCollisionChecks, type Collider } from "./collision.ts";
import { Combat, type ShellTarget } from "./combat.ts";
import { createDummies, createMetalDummies, type Dummy } from "./dummies.ts";
import { Hud } from "./hud.ts";
import { Input, prefersTouch } from "./input.ts";
import { Tank } from "./tank.ts";
import { KILL_PAY, loadGarage, saveGarage, tankById, type Garage } from "./tanks.ts";
import { loadMapId, mapById, saveMapId, TEST_MAPS, type MapId } from "./maps.ts";
import { TUNE } from "./tune.ts";
import { damp } from "./util.ts";

/** Landscape if the viewport says so. screen.orientation can stay stuck on portrait. */
function portraitOrientation(): boolean {
  const view = window.visualViewport;
  const w = view?.width ?? window.innerWidth;
  const h = view?.height ?? window.innerHeight;
  if (window.matchMedia("(orientation: landscape)").matches || w > h) return false;
  return h > w || window.matchMedia("(orientation: portrait)").matches;
}

function syncAppHeight(): void {
  const h = window.visualViewport?.height ?? window.innerHeight;
  document.documentElement.style.setProperty("--app-h", `${Math.max(1, Math.round(h))}px`);
}

const _shot = { x: 0, y: 0, z: 1 };

/** Unit launch direction so a shell under gravity passes through the aim point. */
function shellDirection(
  muzzle: Vector3,
  aim: Vector3,
  fallback: Vector3,
  tankVel: Vector3,
): { x: number; y: number; z: number } {
  const dx = aim.x - muzzle.x;
  const dy = aim.y - muzzle.y;
  const dz = aim.z - muzzle.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 0.45) {
    _shot.x = fallback.x;
    _shot.y = fallback.y;
    _shot.z = fallback.z;
    return _shot;
  }
  const s = TUNE.shellSpeed;
  const g = TUNE.shellGravity;
  const a = 0.25 * g * g;
  const b = g * dy - s * s;
  const c = dist * dist;
  const disc = b * b - 4 * a * c;
  if (disc < 0) {
    _shot.x = dx / dist;
    _shot.y = dy / dist;
    _shot.z = dz / dist;
    return _shot;
  }
  const root = Math.sqrt(disc);
  const u1 = (-b - root) / (2 * a);
  const u2 = (-b + root) / (2 * a);
  const u = u1 > 0.0004 && u2 > 0.0004 ? Math.min(u1, u2) : u1 > 0.0004 ? u1 : u2;
  if (u <= 0.0004) {
    _shot.x = dx / dist;
    _shot.y = dy / dist;
    _shot.z = dz / dist;
    return _shot;
  }
  let t = Math.sqrt(u);
  const ix = tankVel.x * TUNE.shellInherit;
  const iy = tankVel.y * TUNE.shellInherit;
  const iz = tankVel.z * TUNE.shellInherit;
  for (let n = 0; n < 4; n++) {
    const wx = dx / t;
    const wy = dy / t + 0.5 * g * t;
    const wz = dz / t;
    const sp = Math.hypot(wx - ix, wy - iy, wz - iz) || s;
    t *= sp / s;
  }
  const vx = dx / t - ix;
  const vy = dy / t + 0.5 * g * t - iy;
  const vz = dz / t - iz;
  const sp = Math.hypot(vx, vy, vz) || 1;
  _shot.x = vx / sp;
  _shot.y = vy / sp;
  _shot.z = vz / sp;
  return _shot;
}

async function lockLandscape(): Promise<void> {
  const el = document.documentElement as HTMLElement & {
    webkitRequestFullscreen?: () => Promise<void> | void;
  };
  try {
    if (!document.fullscreenElement) {
      const request = el.requestFullscreen?.bind(el) ?? el.webkitRequestFullscreen?.bind(el);
      if (request) await request();
    }
  } catch {
    /* Desktop and some mobile browsers refuse fullscreen. */
  }
  try {
    await screen.orientation?.lock("landscape");
  } catch {
    /* iOS does not support orientation lock. */
  }
}

const _aim = new Vector3();
const _dir = new Vector3();
const _ndc = new Vector3();
const _muzzle = new Vector3();
const _barrel = new Vector3();
const _desired = new Vector3();
const _look = new Vector3();
const _center = new Vector3();
const _sun = new Vector3();

export class Game {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera: PerspectiveCamera;
  private input = new Input();
  private audio = new AudioBus();
  private hud = new Hud();
  private tank: Tank | null = null;
  private dummies: Dummy[] = [];
  private combat: Combat | null = null;
  private colliders: Collider[] = [];
  private readonly staticColliders: Collider[] = [];
  private ramps: RampPatch[] = [];
  private arenas: Arena[] = [];
  private mapId: MapId = loadMapId();
  private spawnX = TUNE.spawnX;
  private spawnZ = TUNE.spawnZ;
  private mode: "loading" | "menu" | "hangar" | "play" = "loading";
  private garage: Garage = loadGarage();
  private played = false;
  private hangarScene = new Scene();
  private hangarCam = new PerspectiveCamera(42, 1, 0.1, 50);
  private turntable = new Group();
  private preview = "bolt";
  private kills = 0;
  private camPos = new Vector3(16, 8, -24);
  private lookAt = new Vector3(0, 1, -10);
  private shake = 0;
  private suppressFire = 0;
  private reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  private touchQuality = prefersTouch();
  private orientArmed = false;
  private hopFov = 0;
  private lastHop = 0;
  private sun: DirectionalLight;
  private clock = 0;

  constructor() {
    const canvas = document.querySelector<HTMLCanvasElement>("#view");
    if (!canvas) throw new Error("Missing canvas");
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: "high-performance",
      failIfMajorPerformanceCaveat: false,
    });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.setPixelRatio(this.pixelRatio());

    this.camera = new PerspectiveCamera(68, 1, 0.12, 2400);
    syncAppHeight();
    this.resize();
    const onView = () => {
      syncAppHeight();
      this.resize();
      this.syncPortrait();
    };
    syncAppHeight();
    window.addEventListener("resize", onView);
    window.visualViewport?.addEventListener("resize", onView);
    window.matchMedia("(orientation: landscape)").addEventListener("change", onView);
    window.matchMedia("(orientation: portrait)").addEventListener("change", onView);
    screen.orientation?.addEventListener("change", onView);

    this.scene.background = new Color("#9eb8cc");
    this.scene.fog = new Fog("#d5e2ea", 180, 1200);

    const hemi = new HemisphereLight(0xd5e7f5, 0x3d4036, 0.7);
    const ambient = new AmbientLight(0xffffff, 0.18);
    this.sun = new DirectionalLight(0xfff1d8, 2.6);
    this.sun.castShadow = true;
    const shadow = this.touchQuality ? 1024 : 2048;
    this.sun.shadow.mapSize.set(shadow, shadow);
    this.sun.shadow.camera.near = 4;
    this.sun.shadow.camera.far = 110;
    this.sun.shadow.camera.left = -48;
    this.sun.shadow.camera.right = 48;
    this.sun.shadow.camera.top = 48;
    this.sun.shadow.camera.bottom = -48;
    this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.shadow.bias = -0.00025;
    this.sun.shadow.normalBias = 0.04;
    const rim = new DirectionalLight(0xbfd4e8, 0.55);
    rim.position.set(-30, 18, -20);
    this.scene.add(hemi, ambient, this.sun, this.sun.target, rim);

    const pmrem = new PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.addSky();
    const grounds = createArena(this.renderer);
    const metal = createMetalArena(this.renderer);
    this.scene.add(grounds.group, metal.group);
    this.arenas = [grounds, metal];
    this.mountMap(this.mapId);

    this.input.attach(canvas, () => this.onTouchLayout());
    this.syncPortrait();
    const rotateLock = document.getElementById("rotate-lock");
    rotateLock?.addEventListener("click", () => this.armLandscape());
    rotateLock?.addEventListener("pointerup", (e) => {
      if (e.pointerType === "mouse") return;
      this.armLandscape();
    });
    this.hud.showLoading();
    this.hud.onStart(() => {
      if (this.hud.isPaused()) this.begin();
      else this.hud.showMapSelect(TEST_MAPS, this.mapId);
    });
    this.hud.onPickMap((id) => {
      this.mapId = mapById(id).id;
      saveMapId(this.mapId);
      this.begin();
    });
    this.hud.onMapBack(() => this.hud.showMenu(this.menuNote()));
    this.hud.onHangar(() => this.openHangar());
    this.hud.onMenu(() => this.toMenu());
    this.hud.onHangarBack(() => this.closeHangar());
    this.hud.onPickTank((id) => this.previewTank(id));
    this.hud.onTankAction(() => this.buyOrEquip());
    this.buildHangar();

    const fx = new Combat(this.scene);
    this.combat = fx;

    runCollisionChecks();
  }

  async init(): Promise<void> {
    try {
      const fbx = await new FBXLoader().loadAsync(`${import.meta.env.BASE_URL}assets/tank.fbx`);
      const tank = Tank.fromModel(fbx);
      tank.ramps = this.ramps;
      tank.reset(this.spawnX, this.spawnZ);
      this.scene.add(tank.object);
      this.tank = tank;
      this.applyLoadout();
      this.mode = "menu";
      this.hud.showMenu(this.menuNote());
      this.snapShowcase(0);
    } catch (error) {
      const message = error instanceof Error ? error.message : "The tank model failed to load.";
      this.hud.showError(message);
      console.error(error);
    }
  }

  startLoop(): void {
    let last = performance.now();
    document.addEventListener("visibilitychange", () => {
      last = performance.now();
    });
    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      this.frame(dt);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  private begin(): void {
    if (!this.tank) return;
    if (document.body.classList.contains("touch")) this.armLandscape();
    this.audio.unlock();
    this.played = true;
    if (this.mode === "hangar") this.restoreTank();
    if (this.mode !== "play") {
      this.mountMap(this.mapId);
      this.tank.reset(this.spawnX, this.spawnZ);
      this.mode = "play";
      this.suppressFire = 0.25;
      this.placeChase(1);
    } else {
      this.suppressFire = 0.2;
    }
    this.hud.showPlay();
  }

  /** Swap the visible range, its colliders, and a fresh set of targets. */
  private mountMap(id: MapId): void {
    const next = this.arenas.find((arena) => arena.id === id) ?? this.arenas[0]!;
    for (const arena of this.arenas) arena.group.visible = arena === next;
    this.staticColliders.length = 0;
    this.staticColliders.push(...next.colliders);
    this.ramps = next.ramps;
    this.spawnX = next.spawnX;
    this.spawnZ = next.spawnZ;
    this.mapId = next.id;
    saveMapId(next.id);
    if (this.tank) this.tank.ramps = this.ramps;
    for (const dummy of this.dummies) this.scene.remove(dummy.group);
    this.dummies = next.id === "metal" ? createMetalDummies(next.decks) : createDummies(next.platform);
    for (const dummy of this.dummies) this.scene.add(dummy.group);
  }

  private frame(dt: number): void {
    this.clock += dt;
    this.syncPortrait();
    if (document.body.classList.contains("need-landscape")) {
      this.renderer.render(this.scene, this.camera);
      return;
    }
    const tank = this.tank;
    const combat = this.combat;
    if (!tank || !combat) {
      this.renderer.render(this.scene, this.camera);
      return;
    }

    if (this.mode === "hangar") {
      this.turntable.rotation.y += dt * 0.35;
      this.renderer.render(this.hangarScene, this.hangarCam);
      return;
    }

    if (this.mode !== "play") {
      this.input.takePause();
      for (const dummy of this.dummies) dummy.update(dt, tank.pos.x, tank.pos.z);
      if (!this.played) this.menuFrame(dt, tank);
      this.renderer.render(this.scene, this.camera);
      return;
    }

    if (!this.hudPlaying()) {
      this.input.takePause();
      this.input.read(false);
      this.renderer.render(this.scene, this.camera);
      return;
    }

    if (this.input.takePause()) {
      this.input.read(!tank.grounded);
      this.hud.showPaused();
      this.renderer.render(this.scene, this.camera);
      return;
    }

    for (const dummy of this.dummies) dummy.update(dt, tank.pos.x, tank.pos.z);
    this.collectColliders();

    this.suppressFire = Math.max(0, this.suppressFire - dt);
    const control = this.input.read(!tank.grounded);
    if (this.suppressFire > 0) control.fire = false;

    if (control.reset || this.outOfBounds(tank)) {
      tank.reset(this.spawnX, this.spawnZ);
      this.placeChase(1);
      if (!control.reset) this.hud.toast("Back on the pad");
    }

    const steps = Math.min(6, Math.max(1, Math.round(dt / (1 / 120))));
    const step = dt / steps;
    let impact = 0;
    let jumped = false;
    for (let i = 0; i < steps; i++) {
      const hit = tank.simulate(step, this.colliders, control, () => {
        if (!jumped) {
          jumped = true;
          this.input.consumeJump();
        }
      });
      if (hit > impact) impact = hit;
    }
    if (jumped) this.audio.jump();
    if (impact > 0) {
      combat.puff(tank.pos.x, 0.2, tank.pos.z);
      this.shake = Math.max(this.shake, Math.min(0.35, impact * 0.02));
    }

    this.placeChase(dt);
    this.computeAim(control.pointerX, control.pointerY);
    this.hud.setAim(control.pointerX, control.pointerY);
    tank.aim(dt, _aim);
    tank.present(dt, control);
    tank.object.updateMatrixWorld(true);

    if (control.fire && this.suppressFire <= 0) {
      tank.muzzle(_muzzle, _barrel);
      const shotDir = shellDirection(_muzzle, _aim, _barrel, tank.vel);
      const shot = combat.fire(
        _muzzle.x, _muzzle.y, _muzzle.z,
        shotDir.x, shotDir.y, shotDir.z,
        tank.vel.x, tank.vel.y, tank.vel.z,
      );
      if (shot) {
        tank.flashMuzzle();
        this.audio.fire();
        this.shake = Math.max(this.shake, 0.04);
      }
    }

    const booms = combat.update(dt, this.colliders, this.shellTargets());
    this.applyBooms(booms, tank);
    this.audio.setBoost(tank.boosting, tank.fuel);

    if (tank.hopChain > this.lastHop) this.hopFov = 2.4;
    this.lastHop = tank.hopChain;
    this.hopFov = damp(this.hopFov, 0, 5, dt);
    if (this.touchQuality) {
      if (this.camera.fov !== 68) {
        this.camera.fov = 68;
        this.camera.updateProjectionMatrix();
      }
    } else if (!this.reduceMotion) {
      const speed = tank.vel.length();
      const fov = 68 + Math.min(speed, 42) * 0.28 + (tank.boosting ? 3.5 : 0) + this.hopFov;
      this.camera.fov = damp(this.camera.fov, fov, 4, dt);
      this.camera.updateProjectionMatrix();
    }

    this.followSun(tank);
    this.hud.setAirborne(!tank.grounded);
    this.hud.setHop(tank.hopChain, !this.touchQuality);
    const kmh = Math.round(Math.hypot(tank.vel.x, tank.vel.z) * 3.6);
    const label = tank.boosting ? "Boost" : tank.grounded ? "Drive" : "Air";
    this.hud.update(dt, kmh, label, tank.fuel, combat.reloadReady, this.kills, this.garage.money, tank.health / tank.maxHealth());
    this.projectGun(tank);
    this.applyShake(dt);
    this.renderer.render(this.scene, this.camera);
  }

  /** True when the pause card is hidden. Esc shows it again. */
  private hudPlaying(): boolean {
    return document.getElementById("overlay")?.hidden !== false;
  }

  private menuFrame(dt: number, tank: Tank): void {
    const ang = this.clock * 0.13;
    _desired.set(Math.sin(ang) * 14, 5.2, this.spawnZ + Math.cos(ang) * 12);
    _look.set(this.spawnX, tank.parkY * 0.7, this.spawnZ + 1.5);
    this.camPos.lerp(_desired, 1 - Math.exp(-1.4 * dt));
    this.lookAt.lerp(_look, 1 - Math.exp(-1.4 * dt));
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.lookAt);
    const aim = _aim.set(Math.sin(this.clock * 0.45) * 10, 1.6, this.spawnZ + 16);
    tank.aim(dt, aim);
    tank.present(dt, {
      throttle: 0, turn: 0, pitch: 0, roll: 0, boost: false, jump: false,
      fire: false, reset: false, pointerX: 0, pointerY: 0,
    });
    this.followSun(tank);
  }

  private placeChase(dt: number): void {
    const tank = this.tank;
    if (!tank) return;
    const yaw = tank.yaw;
    const pitch = TUNE.camPitch;
    const speed = Math.hypot(tank.vel.x, tank.vel.z);
    const cap = tank.topSpeed();
    const extra = Math.max(0, speed - cap);
    const dist = TUNE.camDist + Math.min(speed, cap) * 0.035 + extra * 0.025;
    const cp = Math.cos(pitch);
    _desired.set(
      tank.pos.x - Math.sin(yaw) * cp * dist,
      tank.pos.y + Math.sin(pitch) * dist * 0.92 + 0.4,
      tank.pos.z - Math.cos(yaw) * cp * dist,
    );
    const lead = 7.5;
    _look.set(
      tank.pos.x + Math.sin(yaw) * lead,
      tank.pos.y + TUNE.lookHeight,
      tank.pos.z + Math.cos(yaw) * lead,
    );
    const offset = _sun.copy(_desired).sub(_look);
    const len = offset.length();
    if (len > 0.01) {
      offset.multiplyScalar(1 / len);
      const hit = raycastColliders(_look.x, _look.y, _look.z, offset.x, offset.y, offset.z, len, this.colliders);
      if (hit && hit.t > 0.5) {
        _desired.copy(_look).addScaledVector(offset, Math.max(0.7, hit.t - 0.4));
      }
    }
    _desired.y = Math.max(tank.pos.y + 0.35, Math.max(0.55, _desired.y));
    const follow = 9 + Math.min(extra, 160) / 28;
    const k = dt >= 1 ? 1 : 1 - Math.exp(-follow * dt);
    this.camPos.lerp(_desired, k);
    this.lookAt.lerp(_look, k);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.lookAt);
  }

  private shellTargets(): ShellTarget[] {
    const targets: ShellTarget[] = [];
    for (const dummy of this.dummies) {
      if (!dummy.alive) continue;
      dummy.center(_center);
      targets.push({ tag: `d:${dummy.id}`, x: _center.x, y: _center.y, z: _center.z, radius: 2.4 });
    }
    return targets;
  }

  /** Ray from the camera through the cursor. Targets, then the ground, then a far point. */
  private computeAim(pointerX: number, pointerY: number): void {
    const canvas = this.input.canvas;
    const rect = canvas?.getBoundingClientRect();
    const width = rect && rect.width > 0 ? rect.width : window.innerWidth;
    const height = rect && rect.height > 0 ? rect.height : window.innerHeight;
    const left = rect ? rect.left : 0;
    const top = rect ? rect.top : 0;
    const x = ((pointerX - left) / width) * 2 - 1;
    const y = -((pointerY - top) / height) * 2 + 1;
    _ndc.set(x, y, 0.5);
    _ndc.unproject(this.camera);
    const origin = this.camera.position;
    _dir.copy(_ndc).sub(origin);
    const len = _dir.length();
    if (len < 0.001) {
      _aim.copy(origin);
      return;
    }
    _dir.multiplyScalar(1 / len);
    let bestT = 260;
    let onTarget = false;
    for (const dummy of this.dummies) {
      if (!dummy.alive) continue;
      dummy.center(_center);
      const t = raySphere(
        origin.x, origin.y, origin.z,
        _dir.x, _dir.y, _dir.z,
        _center.x, _center.y, _center.z,
        2.6,
        bestT,
      );
      if (t !== null && t > 3.2 && t < bestT) {
        bestT = t;
        onTarget = true;
      }
    }
    if (onTarget) {
      _aim.set(origin.x + _dir.x * bestT, origin.y + _dir.y * bestT, origin.z + _dir.z * bestT);
      return;
    }
    const maxT = 280;
    const hit = raycastColliders(origin.x, origin.y, origin.z, _dir.x, _dir.y, _dir.z, maxT, this.colliders);
    const ground = rayGroundY(origin.y, _dir.y, hit ? hit.t : maxT, 0);
    if (ground !== null && ground > 3.2) {
      _aim.set(origin.x + _dir.x * ground, 0, origin.z + _dir.z * ground);
      return;
    }
    if (hit && hit.t > 3.2) {
      _aim.set(origin.x + _dir.x * hit.t, origin.y + _dir.y * hit.t, origin.z + _dir.z * hit.t);
      return;
    }
    _aim.set(origin.x + _dir.x * 160, origin.y + _dir.y * 160, origin.z + _dir.z * 160);
  }

  private applyBooms(
    booms: { x: number; y: number; z: number; radius: number; direct: string | null }[],
    tank: Tank,
  ): void {
    for (const boom of booms) {
      let killed = 0;
      let hitAny = false;
      for (const dummy of this.dummies) {
        dummy.center(_center);
        const dx = _center.x - boom.x;
        const dy = _center.y - boom.y;
        const dz = _center.z - boom.z;
        const dist = Math.hypot(dx, dy, dz);
        const tag = `d:${dummy.id}`;
        const direct = boom.direct === tag;
        if (!direct && dist > boom.radius) continue;
        const inv = dist > 0.001 ? 1 / dist : 0;
        const falloff = direct ? 1 : 1 - dist / boom.radius;
        const damage = (direct ? TUNE.directDamage : TUNE.splashDamage * falloff) * tank.mods.damage;
        const push = (direct ? 16 : 11 * falloff) * inv;
        const dead = dummy.hit(damage, dx * push, dz * push);
        if (damage > 0) hitAny = true;
        if (dead) killed++;
      }
      const px = tank.pos.x - boom.x;
      const py = tank.pos.y - boom.y;
      const pz = tank.pos.z - boom.z;
      const pd = Math.hypot(px, py, pz);
      const selfRadius = 3.4;
      if (pd < selfRadius && pd > 1.15) {
        const falloff = 1 - pd / selfRadius;
        const scale = (7 * falloff) / pd / Math.max(0.45, tank.mods.armor);
        tank.poke(px * scale, Math.min(3.2, py * scale + 3.5 * falloff), pz * scale);
        if (tank.hurt(26 * falloff)) {
          tank.health = tank.maxHealth();
          tank.reset(this.spawnX, this.spawnZ);
          this.placeChase(1);
          this.hud.toast("Hull lost");
        }
        this.shake = Math.max(this.shake, 0.28 * falloff);
      }
      this.audio.boom(pd < boom.radius * 0.55);
      if (killed > 0) {
        const pay = killed * KILL_PAY;
        this.garage.money += pay;
        saveGarage(this.garage);
        this.hud.toast(killed === 1 ? `Target destroyed · +${pay}` : `${killed} targets destroyed · +${pay}`);
      }
      this.kills += killed;
      if (hitAny) this.hud.flashHit();
    }
  }

  private projectGun(tank: Tank): void {
    tank.muzzle(_muzzle, _barrel);
    _aim.copy(_muzzle).addScaledVector(_barrel, 40);
    _aim.project(this.camera);
    const visible = _aim.z < 1;
    const x = (_aim.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-_aim.y * 0.5 + 0.5) * window.innerHeight;
    this.hud.setGunMark(x, y, visible);
  }

  private applyShake(dt: number): void {
    if (this.reduceMotion) {
      this.shake = 0;
      return;
    }
    if (this.shake <= 0.001) return;
    const s = this.shake;
    this.camera.position.x += Math.sin(this.clock * 53) * s;
    this.camera.position.y += Math.cos(this.clock * 47) * s * 0.6;
    this.shake *= Math.exp(-5.5 * dt);
  }

  private followSun(tank: Tank): void {
    this.sun.position.set(tank.pos.x + 26, 46, tank.pos.z + 14);
    this.sun.target.position.set(tank.pos.x, 0, tank.pos.z);
    this.sun.target.updateMatrixWorld();
  }

  private collectColliders(): void {
    this.colliders = this.staticColliders.slice();
    for (const dummy of this.dummies) {
      if (dummy.alive) this.colliders.push(dummy.collider);
    }
  }

  private outOfBounds(tank: Tank): boolean {
    return tank.pos.y < -2 || Math.hypot(tank.pos.x, tank.pos.z) > 416;
  }

  private snapShowcase(time: number): void {
    const ang = time;
    this.camPos.set(Math.sin(ang) * 14, 5.2, this.spawnZ + 12);
    this.lookAt.set(this.spawnX, 1, this.spawnZ);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.lookAt);
  }

  private buildHangar(): void {
    this.hangarScene.background = new Color("#8ea8ba");
    const hemi = new HemisphereLight(0xe7f2fb, 0x3a342c, 0.9);
    const key = new DirectionalLight(0xfff4e2, 2.5);
    key.position.set(5, 9, 4);
    const fill = new DirectionalLight(0x9eb8d4, 0.8);
    fill.position.set(-6, 3, -4);
    const disc = new Mesh(
      new CylinderGeometry(3.4, 3.6, 0.34, 48),
      new MeshStandardMaterial({ color: 0x2a3036, metalness: 0.5, roughness: 0.38 }),
    );
    disc.position.y = 0.17;
    const pad = new Mesh(
      new CylinderGeometry(2.55, 2.55, 0.08, 40),
      new MeshStandardMaterial({ color: 0x4a4338, metalness: 0.25, roughness: 0.5 }),
    );
    pad.position.y = 0.36;
    this.turntable.add(disc, pad);
    this.hangarScene.add(hemi, key, fill, this.turntable);
    this.hangarCam.position.set(5.6, 2.35, 6.4);
    this.hangarCam.lookAt(0, 1.15, 0);
  }

  private menuNote(): string {
    return `Equipped · ${tankById(this.garage.equipped).name} · ${mapById(this.mapId).name}`;
  }

  private applyLoadout(): void {
    const tank = this.tank;
    const combat = this.combat;
    if (!tank || !combat) return;
    const def = tankById(this.garage.equipped);
    tank.mods = { ...def.mods };
    tank.health = tank.maxHealth();
    tank.setTint(def.color);
    combat.reloadScale = def.mods.reload;
  }

  private restoreTank(): void {
    const tank = this.tank;
    if (!tank) return;
    this.scene.add(tank.object);
    tank.pose();
    this.applyLoadout();
  }

  private openHangar(): void {
    const tank = this.tank;
    if (!tank) return;
    this.audio.unlock();
    this.input.takePause();
    this.input.read(false);
    this.input.consumeJump();
    this.mode = "hangar";
    this.preview = this.garage.equipped;
    this.turntable.rotation.y = 0;
    this.turntable.add(tank.object);
    tank.object.position.set(0, 0.4 + tank.parkY, 0);
    tank.object.rotation.set(0, 0.4, 0);
    tank.setTint(tankById(this.preview).color);
    this.hud.showHangar(this.garage, this.preview);
  }

  private closeHangar(): void {
    this.restoreTank();
    this.mode = "menu";
    this.hud.showMenu(this.menuNote());
  }

  private previewTank(id: string): void {
    if (!this.tank) return;
    this.preview = id;
    this.tank.setTint(tankById(id).color);
    this.hud.showHangar(this.garage, id);
  }

  private buyOrEquip(): void {
    const def = tankById(this.preview);
    if (!this.garage.owned.includes(def.id)) {
      if (this.garage.money < def.price) return;
      this.garage.money -= def.price;
      this.garage.owned.push(def.id);
      this.garage.equipped = def.id;
    } else {
      this.garage.equipped = def.id;
    }
    saveGarage(this.garage);
    this.applyLoadout();
    this.tank?.setTint(def.color);
    this.hud.showHangar(this.garage, def.id);
  }

  private toMenu(): void {
    if (this.mode === "hangar") this.restoreTank();
    this.mode = "menu";
    this.hud.showMenu(this.menuNote());
  }

  private resize(): void {
    const view = window.visualViewport;
    const w = Math.max(1, Math.round(view?.width ?? window.innerWidth));
    const h = Math.max(1, Math.round(view?.height ?? window.innerHeight));
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.hangarCam.aspect = w / h;
    this.hangarCam.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.pixelRatio());
    this.renderer.setSize(w, h, false);
  }

  private pixelRatio(): number {
    const cap = this.touchQuality ? 2 : 1.75;
    return Math.min(window.devicePixelRatio || 1, cap);
  }

  /** Phones must be landscape. The overlay blocks play until they turn sideways. */
  private syncPortrait(): void {
    const blocked = document.body.classList.contains("touch") && portraitOrientation();
    const was = document.body.classList.contains("need-landscape");
    document.body.classList.toggle("need-landscape", blocked);
    if (blocked && !was) {
      this.input.releaseTouches();
      this.audio.setBoost(false, 0);
    }
  }

  private onTouchLayout(): void {
    this.touchQuality = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    const map = this.sun.shadow.map;
    if (map) {
      map.dispose();
      this.sun.shadow.map = null;
    }
    this.hud.noteTouch();
    this.resize();
    this.syncPortrait();
  }

  /** First finger tap: fullscreen, then landscape lock. iOS rejects the lock. */
  private armLandscape(): void {
    if (this.orientArmed || !document.body.classList.contains("touch")) return;
    this.orientArmed = true;
    void lockLandscape();
  }

  private addSky(): void {
    const geo = new SphereGeometry(1800, 28, 16);
    const mat = new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      uniforms: {
        top: { value: new Color("#6aa6d8") },
        mid: { value: new Color("#d7e7f2") },
        bot: { value: new Color("#d9e3dc") },
        sun: { value: new Vector3(0.45, 0.62, 0.28).normalize() },
      },
      vertexShader: `
        varying vec3 vPos;
        void main() {
          vPos = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vPos;
        uniform vec3 top;
        uniform vec3 mid;
        uniform vec3 bot;
        uniform vec3 sun;
        void main() {
          vec3 dir = normalize(vPos);
          float h = dir.y;
          vec3 col = mix(bot, mid, smoothstep(-0.08, 0.18, h));
          col = mix(col, top, smoothstep(0.12, 0.85, h));
          float glow = pow(max(dot(dir, sun), 0.0), 10.0);
          float disc = pow(max(dot(dir, sun), 0.0), 420.0);
          col += vec3(1.0, 0.78, 0.48) * glow * 0.28;
          col += vec3(1.0, 0.9, 0.7) * disc;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const sky = new Mesh(geo, mat);
    sky.frustumCulled = false;
    sky.renderOrder = -1;
    this.scene.add(sky);
  }
}
