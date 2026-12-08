import {
  Box3,
  ConeGeometry,
  DoubleSide,
  Euler,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Color,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  SphereGeometry,
  Vector3,
  AdditiveBlending,
} from "three";
import type { Collider } from "./collision.ts";
import { sphereOBB } from "./collision.ts";
import { sampleGround, type RampPatch } from "./ground.ts";
import type { Control } from "./input.ts";
import { TUNE } from "./tune.ts";
import type { TankMods } from "./tanks.ts";
import { clamp, damp, moveAngle, wrapAngle } from "./util.ts";

const _fwd = new Vector3();
const _nose = new Vector3();
const _flat = new Vector3();
const _right = new Vector3();
const _up = new Vector3();
const _target = new Vector3();
const _w0 = new Vector3();
const _w1 = new Vector3();
const _basis = new Matrix4();
const _basisQ = new Quaternion();
const _euler = new Euler();
const _holdQ = new Quaternion();
const _box = new Box3();
const _size = new Vector3();
const _center = new Vector3();

type Part = {
  mesh: Mesh;
  name: string;
  center: Vector3;
  size: Vector3;
};

export class Tank {
  readonly object = new Group();
  readonly pos = new Vector3();
  readonly vel = new Vector3();
  readonly groundNormal = new Vector3(0, 1, 0);
  readonly modelNote: string;
  readonly separateGun: boolean;

  yaw = 0;
  pitch = 0;
  roll = 0;
  fuel = 100;
  grounded = true;
  boosting = false;
  parkY = 1;
  radius = 0.85;

  private quat = new Quaternion();
  private hullPivot = new Group();
  private turretPivot = new Group();
  private barrelPivot = new Group();
  private tip = new Object3D();
  private flames: Mesh[] = [];
  private flashMesh: Mesh;
  private flash = 0;
  private contactLocal: Vector3[] = [];
  private coyote = 0;
  private jumpGrace = 0;
  private pitchLock = 0;
  private boostDelay = 0;
  private simTime = 0;
  private tookOffTime = -999;
  private landedTime = -999;
  private airPressTime = -999;
  private groundPressTime = -999;
  private jumpHeld = false;
  private chainUsed = false;
  /** Sloped pads. Empty means the ground is flat. */
  ramps: RampPatch[] = [];
  mods: TankMods = { speed: 1, boost: 1, armor: 1, reload: 1, damage: 1, jump: 1 };
  health = 100;
  private paints: { mat: MeshStandardMaterial; color: Color }[] = [];
  private tint = new Color();
  /** Consecutive bunny hops. 0 once the landing window closes. */
  hopChain = 0;
  private partNames: string[] = [];

  private constructor(note: string, separateGun: boolean) {
    this.modelNote = note;
    this.separateGun = separateGun;
    this.object.name = "tank";
    this.object.add(this.hullPivot);
    this.object.add(this.turretPivot);
    this.turretPivot.add(this.barrelPivot);
    this.barrelPivot.add(this.tip);
    const flashMat = new MeshBasicMaterial({
      color: 0xfff6d8,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    this.flashMesh = new Mesh(new SphereGeometry(0.16, 8, 6), flashMat);
    this.tip.add(this.flashMesh);
  }

  static fromModel(root: Object3D): Tank {
    root.updateMatrixWorld(true);
    const meshes: Mesh[] = [];
    root.traverse((obj) => {
      const mesh = obj as Mesh;
      if (mesh.isMesh) meshes.push(mesh);
    });
    if (meshes.length === 0) throw new Error("Tank FBX has no meshes");

    const flat = new Group();
    for (const mesh of meshes) flat.attach(mesh);
    flat.updateMatrixWorld(true);

    const parts: Part[] = meshes.map((mesh) => {
      const box = new Box3().setFromObject(mesh);
      return {
        mesh,
        name: cleanName(mesh.name || mesh.parent?.name || "part"),
        center: box.getCenter(new Vector3()),
        size: box.getSize(new Vector3()),
      };
    });

    const ranked = [...parts].sort((a, b) => thinness(b.size) - thinness(a.size));
    const barrel = ranked[0]!;
    const barrelOk = thinness(barrel.size) >= 2.8;
    const rest = parts.filter((p) => p !== barrel);
    const turret = rest.length > 0 ? rest.reduce((a, b) => (a.center.y >= b.center.y ? a : b)) : barrel;
    const hull = rest.filter((p) => p !== turret);
    const separateGun = barrelOk && hull.length > 0 && turret.center.y > averageY(hull);

    let note: string;
    if (separateGun) {
      const hullNames = hull.map((p) => p.name).join(", ");
      note = `${parts.length} meshes. Turret “${turret.name}” and barrel “${barrel.name}” aim on their own. Hull: ${hullNames}.`;
    } else {
      note = `${parts.length} meshes, no separable barrel. Shells leave from a fixed muzzle.`;
    }

    const tank = new Tank(note, separateGun);
    tank.partNames = parts.map((p) => `${p.name} ${p.size.x.toFixed(0)}×${p.size.y.toFixed(0)}×${p.size.z.toFixed(0)}`);

    _box.setFromObject(flat);
    _box.getCenter(_center);
    for (const mesh of meshes) mesh.position.sub(_center);

    if (separateGun) {
      const aim = barrel.center.clone().sub(turret.center);
      aim.y = 0;
      if (aim.lengthSq() < 1e-6) aim.set(0, 0, 1);
      aim.normalize();
      flat.quaternion.setFromUnitVectors(aim, new Vector3(0, 0, 1));
    }

    flat.updateMatrixWorld(true);
    _box.setFromObject(flat);
    _box.getSize(_size);
    const span = Math.max(_size.x, _size.z, 0.001);
    flat.scale.setScalar(TUNE.targetLength / span);

    const baked = new Group();
    for (const mesh of meshes) baked.attach(mesh);
    baked.updateMatrixWorld(true);
    _box.setFromObject(baked);
    _box.getCenter(_center);
    for (const child of baked.children) child.position.sub(_center);

    const wheel = hull.reduce((a, b) => (vertCount(a.mesh) >= vertCount(b.mesh) ? a : b));
    for (const part of parts) {
      const kind = part === barrel ? "barrel" : part === turret ? "turret" : part === wheel ? "wheel" : "hull";
      styleMesh(part.mesh, kind);
    }

    if (separateGun) {
      _box.setFromObject(turret.mesh);
      tank.turretPivot.position.copy(_box.getCenter(_center));
      tank.turretPivot.attach(turret.mesh);

      _box.setFromObject(barrel.mesh);
      const bSize = _box.getSize(new Vector3());
      const bCenter = _box.getCenter(new Vector3());
      const axis = dominantAxis(bSize);
      const minP = bCenter.clone();
      const maxP = bCenter.clone();
      minP[axis] = _box.min[axis];
      maxP[axis] = _box.max[axis];
      const turretCenter = tank.turretPivot.position;
      const maxIsTip = maxP.distanceToSquared(turretCenter) > minP.distanceToSquared(turretCenter);
      const rear = maxIsTip ? minP : maxP;
      const tip = maxIsTip ? maxP : minP;
      const forward = tip.clone().sub(rear);
      const length = forward.length();
      forward.normalize();
      const upRef = Math.abs(forward.dot(_up.set(0, 1, 0))) > 0.92 ? _up.set(1, 0, 0) : _up.set(0, 1, 0);
      _right.crossVectors(upRef, forward).normalize();
      _up.crossVectors(forward, _right).normalize();
      _basis.makeBasis(_right, _up, forward);
      // Turret pivot rotation is identity, so barrel local pose is body pose minus turret origin.
      tank.barrelPivot.quaternion.setFromRotationMatrix(_basis);
      tank.barrelPivot.position.copy(rear).sub(tank.turretPivot.position);
      tank.object.updateMatrixWorld(true);
      tank.barrelPivot.attach(barrel.mesh);
      tank.tip.position.set(0, 0, Math.max(length, 0.2));

      for (const part of hull) tank.hullPivot.attach(part.mesh);
    } else {
      for (const mesh of meshes) tank.hullPivot.attach(mesh);
      tank.turretPivot.position.set(0, 0.4, 0);
      tank.tip.position.set(0, 0, 1.6);
    }

    tank.object.updateMatrixWorld(true);
    _box.setFromObject(tank.object);
    _box.getCenter(_center);
    for (const child of [...tank.object.children]) child.position.sub(_center);

    tank.object.updateMatrixWorld(true);
    _box.setFromObject(tank.object);
    const height = _box.max.y - _box.min.y;
    const width = _box.max.x - _box.min.x;
    const length = _box.max.z - _box.min.z;
    tank.parkY = -_box.min.y;
    tank.radius = clamp(Math.min(height, width) * 0.4, 0.62, 1.15);
    tank.buildContacts(width * 0.5, height * 0.5, length * 0.5);

    const exhaust = new Object3D();
    exhaust.position.set(0, _box.min.y + height * 0.42, _box.min.z - 0.05);
    tank.object.add(exhaust);
    tank.flames = [
      makeFlame(0xffd36a, 0.18, 1.05, 0.92),
      makeFlame(0xff6a1f, 0.42, 1.85, 0.5),
    ];
    for (const flame of tank.flames) exhaust.add(flame);
    tank.capturePaint();

    console.info("[bolt-hull] parts", tank.partNames.join(" | "));
    console.info(
      `[bolt-hull] size ${length.toFixed(2)} × ${height.toFixed(2)} × ${width.toFixed(2)} m, park ${tank.parkY.toFixed(2)}, radius ${tank.radius.toFixed(2)}`,
    );
    console.info("[bolt-hull]", tank.modelNote);
    return tank;
  }

  reset(x: number, z: number): void {
    this.pos.set(x, this.parkY, z);
    this.vel.set(0, 0, 0);
    this.yaw = 0;
    this.pitch = 0;
    this.roll = 0;
    this.fuel = 100;
    this.grounded = true;
    this.boosting = false;
    this.groundNormal.set(0, 1, 0);
    this.quat.copy(this.basis(0, this.groundNormal));
    this.turretPivot.rotation.set(0, 0, 0);
    this.barrelPivot.rotation.set(0, 0, 0);
    this.coyote = 0;
    this.jumpGrace = 0;
    this.pitchLock = 0;
    this.simTime = 0;
    this.tookOffTime = -999;
    this.landedTime = -999;
    this.airPressTime = -999;
    this.groundPressTime = -999;
    this.jumpHeld = false;
    this.chainUsed = false;
    this.hopChain = 0;
    this.sync();
  }

  /**
   * One physics step. May be called several times per frame.
   * Returns a positive number when a hard landing just happened (impact speed).
   */
  simulate(dt: number, colliders: readonly Collider[], control: Control, takeJump: () => void): number {
    this.simTime += dt;
    this.noteJumpEdge(control);
    this.jumpGrace = Math.max(0, this.jumpGrace - dt);
    this.pitchLock = Math.max(0, this.pitchLock - dt);
    if (this.grounded) this.coyote = TUNE.coyote;
    else this.coyote = Math.max(0, this.coyote - dt);

    if (control.jump && this.jumpGrace <= 0 && !this.grounded && this.coyote > 0) {
      const chain = this.chainReady(control) || (this.simTime - this.landedTime <= TUNE.coyote && !this.chainUsed && this.airPressTime >= this.tookOffTime);
      if (!chain) this.hopChain = 0;
      this.beginJump(takeJump, chain);
    } else if (control.jump && this.jumpGrace <= 0 && this.grounded && this.chainReady(control)) {
      this.beginJump(takeJump, true);
    }

    _up.set(0, 1, 0).applyQuaternion(this.quat);
    const landed = _up.dot(this.groundNormal) <= 0.82;
    if (this.grounded && this.jumpGrace <= 0) {
      const speed = Math.hypot(this.vel.x, this.vel.z);
      const rate = TUNE.turnRate * (1.12 - Math.min(speed, 45) / 90);
      this.yaw += control.turn * rate * dt;
      if (!landed && this.groundNormal.y > 0.999) {
        this.quat.copy(this.basis(this.yaw, this.groundNormal));
        _euler.setFromQuaternion(this.quat, "YXZ");
        this.pitch = _euler.x;
        this.yaw = _euler.y;
        this.roll = _euler.z;
      } else if (!landed) {
        _holdQ.copy(this.basis(this.yaw, this.groundNormal));
        this.quat.slerp(_holdQ, 1 - Math.exp(-16 * dt));
        _euler.setFromQuaternion(this.quat, "YXZ");
        this.pitch = _euler.x;
        this.roll = _euler.z;
      }
    } else if (!this.grounded || this.jumpGrace > 0) {
      this.yaw += control.turn * TUNE.airYaw * dt;
      const pitchInput = this.pitchLock > 0 ? 0 : control.pitch;
      this.pitch = clamp(this.pitch + pitchInput * TUNE.airPitch * dt, -1.15, 1.2);
      this.roll = wrapAngle(this.roll + control.roll * TUNE.airRoll * dt);
      _euler.set(this.pitch, this.yaw, this.roll, "YXZ");
      this.quat.setFromEuler(_euler);
    }

    if (control.boost && this.fuel > 0) {
      this.boosting = true;
      this.fuel = Math.max(0, this.fuel - TUNE.boostDrain * dt);
      this.boostDelay = TUNE.boostRegenDelay;
    } else {
      this.boosting = false;
      this.boostDelay = Math.max(0, this.boostDelay - dt);
      if (this.boostDelay <= 0) {
        const regen = this.grounded ? TUNE.boostRegen : TUNE.boostRegenAir;
        this.fuel = Math.min(100, this.fuel + regen * dt);
      }
    }

    _flat.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    _fwd.copy(_flat);
    if (this.grounded) {
      const into = _fwd.dot(this.groundNormal);
      _fwd.addScaledVector(this.groundNormal, -into);
      if (_fwd.lengthSq() > 1e-8) _fwd.normalize();
      else _fwd.copy(_flat);
    }
    // Boost follows the hull nose, including pitch in the air. Drive stays on the surface heading.
    _nose.set(0, 0, 1).applyQuaternion(this.quat);
    if (this.grounded && this.jumpGrace <= 0) {
      const g = TUNE.gravity;
      const ny = this.groundNormal.y;
      const gDot = -g * ny;
      this.vel.x += -this.groundNormal.x * gDot * dt;
      this.vel.y += (-g - this.groundNormal.y * gDot) * dt;
      this.vel.z += -this.groundNormal.z * gDot * dt;
    } else {
      const scale = this.boosting ? TUNE.boostGravityScale : 1;
      this.vel.y -= TUNE.gravity * scale * dt;
    }

    if (this.boosting) {
      const along = this.vel.x * _nose.x + this.vel.y * _nose.y + this.vel.z * _nose.z;
      if (along < this.boostTop()) {
        const add = Math.min(TUNE.boostAccel * this.mods.boost * dt, this.boostTop() - along);
        this.vel.addScaledVector(_nose, add);
      }
    }

    const horizForward = this.vel.x * _flat.x + this.vel.z * _flat.z;
    if (this.grounded && control.throttle > 0) {
      this.vel.addScaledVector(_fwd, TUNE.groundAccel * this.mods.speed * control.throttle * dt);
    } else if (this.grounded && control.throttle < 0 && horizForward > 0.4) {
      this.vel.addScaledVector(_fwd, TUNE.brake * control.throttle * dt);
    } else if (this.grounded && control.throttle < 0) {
      this.vel.addScaledVector(_fwd, TUNE.reverseAccel * control.throttle * dt);
    }

    const takingOff = this.jumpGrace > 0;
    if (!this.grounded) {
      if (this.hopChain > 0) {
        this.vel.y *= Math.exp(-TUNE.airDrag * dt);
        const cap = this.topSpeed() * 5;
        const horiz = Math.hypot(this.vel.x, this.vel.z);
        if (horiz > cap) {
          const scale = cap / horiz;
          this.vel.x *= scale;
          this.vel.z *= scale;
        }
      } else {
        this.vel.multiplyScalar(Math.exp(-TUNE.airDrag * dt));
        const sp = this.vel.length();
        if (sp > TUNE.airMax) this.vel.multiplyScalar(TUNE.airMax / sp);
      }
    } else if (!takingOff && !control.throttle && !this.boosting) {
      const drag = Math.exp(-TUNE.coastDrag * dt);
      const fs = this.vel.x * _flat.x + this.vel.z * _flat.z;
      this.vel.x -= _flat.x * fs * (1 - drag);
      this.vel.z -= _flat.z * fs * (1 - drag);
    }

    if (!takingOff) {
      const grip = Math.abs(control.turn) > 0.2 ? TUNE.driftGrip : TUNE.grip;
      const bleed = 1 - Math.exp(-grip * dt);
      const fsH = this.vel.x * _flat.x + this.vel.z * _flat.z;
      this.vel.x -= (this.vel.x - _flat.x * fsH) * bleed;
      this.vel.z -= (this.vel.z - _flat.z * fsH) * bleed;
    }

    if (this.grounded && !takingOff) {
      if (this.boosting) {
        const cap = this.boostTop();
        const fs = this.vel.x * _nose.x + this.vel.y * _nose.y + this.vel.z * _nose.z;
        if (fs > cap) this.vel.addScaledVector(_nose, cap - fs);
        if (fs < -TUNE.reverseMax) this.vel.addScaledVector(_nose, -TUNE.reverseMax - fs);
      } else {
        const cap = this.topSpeed();
        const fs = this.vel.x * _fwd.x + this.vel.y * _fwd.y + this.vel.z * _fwd.z;
        if (fs > cap) this.vel.addScaledVector(_fwd, cap - fs);
        if (fs < -TUNE.reverseMax) this.vel.addScaledVector(_fwd, -TUNE.reverseMax - fs);
      }
    }

    const wasGrounded = this.grounded;
    const approachY = this.vel.y;
    const speed = this.vel.length();
    const slices = clamp(Math.ceil((speed * dt) / 0.22), 1, 32);
    const h = dt / slices;
    for (let i = 0; i < slices; i++) {
      this.pos.addScaledVector(this.vel, h);
      this.resolve(colliders);
    }

    const becameGrounded = !wasGrounded && this.grounded;
    if (becameGrounded) {
      this.landedTime = this.simTime;
      this.chainUsed = false;
    }
    if (wasGrounded && !this.grounded) this.tookOffTime = this.simTime;
    if (this.grounded && this.simTime - this.landedTime > TUNE.coyote) this.hopChain = 0;
    if (this.grounded && this.jumpGrace <= 0 && this.chainReady(control)) {
      this.beginJump(takeJump, true);
    } else if (this.grounded && control.jump && this.jumpGrace <= 0 && this.simTime - this.landedTime > TUNE.coyote) {
      this.hopChain = 0;
      this.beginJump(takeJump, false);
    } else if (this.grounded && this.jumpGrace <= 0 && _up.set(0, 1, 0).applyQuaternion(this.quat).dot(this.groundNormal) <= 0.82) {
      this.slerpUpright(dt);
      this.resolve(colliders, true);
    }

    let impact = 0;
    if (!wasGrounded && this.grounded && approachY < -7) impact = -approachY;
    this.sync();
    return impact;
  }

  aim(dt: number, point: Vector3): void {
    this.object.updateMatrixWorld(true);
    _target.copy(point);
    this.object.worldToLocal(_target);
    const lx = _target.x - this.turretPivot.position.x;
    const ly = _target.y - this.turretPivot.position.y;
    const lz = _target.z - this.turretPivot.position.z;
    const yaw = Math.atan2(lx, lz);
    const pitch = Math.atan2(ly, Math.max(Math.hypot(lx, lz), 0.001));
    // +Y rotation swings barrel +Z toward +X, and -X rotation pitches it up.
    this.turretPivot.rotation.y = moveAngle(this.turretPivot.rotation.y, yaw, TUNE.turretYaw * dt);
    const clamped = clamp(pitch, TUNE.minPitch, TUNE.maxPitch);
    this.barrelPivot.rotation.x = moveAngle(this.barrelPivot.rotation.x, -clamped, TUNE.turretPitch * dt);
  }

  present(dt: number, control: Control): void {
    const lean = this.grounded ? control.turn * 0.07 : 0;
    const nod = this.grounded ? -control.throttle * 0.04 : 0;
    this.hullPivot.rotation.z = damp(this.hullPivot.rotation.z, lean, 8, dt);
    this.hullPivot.rotation.x = damp(this.hullPivot.rotation.x, nod, 8, dt);
    const on = this.boosting;
    for (let i = 0; i < this.flames.length; i++) {
      const flame = this.flames[i]!;
      flame.visible = on;
      if (!on) continue;
      const s = 0.75 + Math.random() * 0.55;
      flame.scale.set(s, 0.7 + Math.random() * 0.8 + i * 0.15, s);
    }
    this.flash = Math.max(0, this.flash - dt * 9);
    const mat = this.flashMesh.material as MeshBasicMaterial;
    mat.opacity = this.flash;
    this.flashMesh.scale.setScalar(0.4 + this.flash * 2.2);
  }

  muzzle(outPos: Vector3, outDir: Vector3): void {
    this.tip.getWorldPosition(outPos);
    this.barrelPivot.getWorldPosition(_w0);
    outDir.copy(outPos).sub(_w0);
    if (outDir.lengthSq() < 1e-6) outDir.set(0, 0, 1);
    else outDir.normalize();
  }

  flashMuzzle(): void {
    this.flash = 1;
  }

  poke(ix: number, iy: number, iz: number): void {
    this.vel.x += ix;
    this.vel.y += iy;
    this.vel.z += iz;
    this.grounded = false;
    this.jumpGrace = 0.22;
  }

  private noteJumpEdge(control: Control): void {
    if (control.jump && !this.jumpHeld) {
      this.jumpHeld = true;
      if (this.grounded) this.groundPressTime = this.simTime;
      else this.airPressTime = this.simTime;
    } else if (!control.jump) {
      this.jumpHeld = false;
    }
  }

  /** True only for a jump that was armed in the air just before touchdown, or a few frames after. */
  private chainReady(control: Control): boolean {
    if (!control.jump || this.chainUsed || !this.grounded) return false;
    const sinceLand = this.simTime - this.landedTime;
    if (sinceLand > TUNE.coyote) return false;
    const buffered = this.airPressTime >= this.tookOffTime && this.simTime - this.airPressTime <= TUNE.jumpBuffer;
    const coyote = this.groundPressTime >= this.landedTime && this.groundPressTime - this.landedTime <= TUNE.coyote;
    return buffered || coyote;
  }

  private beginJump(takeJump: () => void, chained: boolean): void {
    _euler.setFromQuaternion(this.quat, "YXZ");
    this.pitch = _euler.x;
    this.yaw = _euler.y;
    this.roll = _euler.z;
    this.vel.y = Math.max(this.vel.y, 0) + TUNE.jumpVel * this.mods.jump;
    this.vel.addScaledVector(this.groundNormal, TUNE.jumpVel * this.mods.jump * 0.12);
    this.grounded = false;
    this.coyote = 0;
    this.jumpGrace = TUNE.jumpGrace;
    this.pitchLock = TUNE.pitchLock;
    this.tookOffTime = this.simTime;
    if (chained && !this.chainUsed) {
      this.chainUsed = true;
      this.hopChain = Math.min(8, this.hopChain + 1);
      this.vel.x *= 1.3;
      this.vel.z *= 1.3;
      const cap = this.topSpeed() * 5;
      const horiz = Math.hypot(this.vel.x, this.vel.z);
      if (horiz > cap) {
        const scale = cap / horiz;
        this.vel.x *= scale;
        this.vel.z *= scale;
      }
    }
    takeJump();
  }

  /** Ease onto the tracks over about 0.4s, pivoting on the contact so the hull does not fall. */
  private slerpUpright(dt: number): void {
    const target = this.basis(this.yaw, this.groundNormal);
    _up.set(0, 1, 0).applyQuaternion(this.quat);
    _w0.set(0, 1, 0).applyQuaternion(target);
    if (_up.dot(_w0) > 0.995) {
      this.quat.copy(target);
      _euler.setFromQuaternion(this.quat, "YXZ");
      this.pitch = _euler.x;
      this.yaw = _euler.y;
      this.roll = _euler.z;
      return;
    }
    let pivot = this.contactLocal[0]!;
    let minY = Infinity;
    for (const local of this.contactLocal) {
      this.cornerWorld(_w1, local);
      if (_w1.y < minY) {
        minY = _w1.y;
        pivot = local;
      }
    }
    this.cornerWorld(_w0, pivot);
    this.quat.slerp(target, 1 - Math.exp(-6 * dt));
    this.cornerWorld(_w1, pivot);
    this.pos.add(_w0.sub(_w1));
    _euler.setFromQuaternion(this.quat, "YXZ");
    this.pitch = _euler.x;
    this.yaw = _euler.y;
    this.roll = _euler.z;
  }

  private buildContacts(hx: number, hy: number, hz: number): void {
    const x = hx * 0.96;
    const y = hy * 0.96;
    const z = hz * 0.96;
    this.contactLocal = [];
    for (const sx of [-x, x]) {
      for (const sy of [-y, y]) {
        for (const sz of [-z, z]) this.contactLocal.push(new Vector3(sx, sy, sz));
      }
    }
    this.contactLocal.push(new Vector3(0, -y, 0), new Vector3(0, y, 0));
  }

  private cornerWorld(out: Vector3, local: Vector3): void {
    out.copy(local).applyQuaternion(this.quat).add(this.pos);
  }

  private lowestPointY(): number {
    let minY = Infinity;
    for (const local of this.contactLocal) {
      this.cornerWorld(_w1, local);
      if (_w1.y < minY) minY = _w1.y;
    }
    return minY;
  }

  /**
   * Hull corners against the flat ground and solid boxes.
   * Ramps are not boxes: the height field below handles them.
   */
  private resolve(colliders: readonly Collider[], positionOnly = false): void {
    const wasGrounded = this.grounded;
    if (!positionOnly) this.grounded = false;
    let bestNy = 0;
    const skin = 0.04;
    for (let pass = 0; pass < 4; pass++) {
      let bestD = 0;
      let bx = 0;
      let by = 1;
      let bz = 0;
      let restitution = 0;
      let found = false;

      const minY = this.lowestPointY();
      if (minY < 0) {
        bestD = -minY;
        bx = 0;
        by = 1;
        bz = 0;
        restitution = 0;
        found = true;
      }

      for (const local of this.contactLocal) {
        this.cornerWorld(_w1, local);
        for (let i = 0; i < colliders.length; i++) {
          const box = colliders[i]!;
          const hit = sphereOBB(_w1.x, _w1.y, _w1.z, skin, box);
          if (!hit || hit.depth <= bestD) continue;
          bestD = hit.depth;
          bx = hit.nx;
          by = hit.ny;
          bz = hit.nz;
          restitution = Math.min(box.restitution, TUNE.wallBounce);
          found = true;
        }
      }

      if (!found) {
        if (minY <= 0.03 && minY >= 0 && this.jumpGrace <= 0 && this.vel.y <= 2) {
          this.grounded = true;
          if (bestNy < 1) {
            bestNy = 1;
            this.groundNormal.set(0, 1, 0);
          }
          if (!positionOnly && this.vel.y < 0) this.vel.y = 0;
        }
        break;
      }

      if (bestD < 1e-4) break;
      const push = Math.min(bestD, 0.18);
      this.pos.x += bx * push;
      this.pos.y += by * push;
      this.pos.z += bz * push;

      const floorHit = by > TUNE.floorNormal;
      if (!positionOnly && this.jumpGrace <= 0) {
        const vn = this.vel.x * bx + this.vel.y * by + this.vel.z * bz;
        if (vn < 0) {
          const upY = _up.set(0, 1, 0).applyQuaternion(this.quat).y;
          const e = floorHit ? 0 : upY > 0.82 ? restitution : Math.min(restitution, 0.08);
          const corr = (1 + e) * vn;
          this.vel.x -= corr * bx;
          this.vel.y -= corr * by;
          this.vel.z -= corr * bz;
          if (!floorHit && upY > 0.82 && vn < -9) {
            this.vel.y += Math.min(6.5, -vn * TUNE.wallPop);
          }
        }
      }
      if (floorHit && this.jumpGrace <= 0) {
        this.grounded = true;
        if (by >= bestNy) {
          bestNy = by;
          this.groundNormal.set(bx, by, bz);
        }
      }
    }

    const lifting = this.boosting && this.vel.y > 0.4;
    if (!positionOnly && wasGrounded && this.jumpGrace <= 0 && this.vel.y <= 1.5 && this.groundNormal.y > 0.999 && !lifting) {
      const upY = _up.set(0, 1, 0).applyQuaternion(this.quat).y;
      if (upY > 0.85) {
        const gap = this.lowestPointY();
        if (gap > 0 && gap < 0.2) {
          this.pos.y -= gap;
          this.vel.y = Math.min(this.vel.y, 0);
          this.grounded = true;
        }
      }
    }

    this.applyHeight();
  }

  /** Sit the tank on the height field. Moves Y only, and only upward. */
  private applyHeight(): void {
    if (this.jumpGrace > 0) return;
    const g = sampleGround(this.pos.x, this.pos.z, this.ramps);
    const drop = g.h - (this.pos.y - this.parkY);
    if (drop > 1.5 || drop < -0.35) return;
    const vn = this.vel.x * g.nx + this.vel.y * g.ny + this.vel.z * g.nz;
    // The old contact solver only cancelled speed into a surface. A tilted boost
    // has to keep its outward part or the height field flattens the flight.
    if (this.boosting && vn > 1) {
      if (drop < 0) this.pos.y += drop;
      this.grounded = false;
      return;
    }
    this.pos.y += drop;
    this.vel.x -= vn * g.nx;
    this.vel.y -= vn * g.ny;
    this.vel.z -= vn * g.nz;
    this.grounded = true;
    this.groundNormal.set(g.nx, g.ny, g.nz);
  }

  private basis(yaw: number, up: Vector3): Quaternion {
    _flat.set(Math.sin(yaw), 0, Math.cos(yaw));
    _flat.addScaledVector(up, -_flat.dot(up));
    if (_flat.lengthSq() < 1e-8) _flat.set(0, 0, 1);
    else _flat.normalize();
    _right.crossVectors(up, _flat).normalize();
    _fwd.crossVectors(_right, up).normalize();
    _basis.makeBasis(_right, up, _fwd);
    return _basisQ.setFromRotationMatrix(_basis);
  }

  topSpeed(): number {
    return TUNE.groundMax * this.mods.speed;
  }

  boostTop(): number {
    return TUNE.boostMax * this.mods.boost;
  }

  maxHealth(): number {
    return Math.round(100 * this.mods.armor);
  }

  /** Returns true when the hull is lost. */
  hurt(amount: number): boolean {
    if (amount <= 0) return false;
    this.health = Math.max(0, this.health - amount);
    return this.health <= 0;
  }

  private capturePaint(): void {
    this.object.traverse((obj) => {
      const mesh = obj as Mesh;
      if (!mesh.isMesh) return;
      const mat = mesh.material;
      if (mat instanceof MeshStandardMaterial) {
        this.paints.push({ mat, color: mat.color.clone() });
      }
    });
  }

  /** Null restores the stock paint. Other values tint every hull material. */
  setTint(hex: number | null): void {
    for (const paint of this.paints) {
      if (hex === null) paint.mat.color.copy(paint.color);
      else paint.mat.color.copy(paint.color).lerp(this.tint.set(hex), 0.82);
    }
  }

  /** Put the mesh back on the physics pose after the hangar turntable. */
  pose(): void {
    this.sync();
  }

  private sync(): void {
    this.object.position.copy(this.pos);
    this.object.quaternion.copy(this.quat);
  }
}

function thinness(size: Vector3): number {
  const a = [size.x, size.y, size.z].sort((x, y) => x - y);
  return a[2]! / Math.max(a[0]!, 1e-6);
}

function dominantAxis(size: Vector3): "x" | "y" | "z" {
  if (size.x >= size.y && size.x >= size.z) return "x";
  if (size.y >= size.z) return "y";
  return "z";
}

function averageY(parts: Part[]): number {
  if (parts.length === 0) return 0;
  return parts.reduce((sum, p) => sum + p.center.y, 0) / parts.length;
}

function vertCount(mesh: Mesh): number {
  const pos = mesh.geometry.getAttribute("position");
  return pos ? pos.count : 0;
}

function cleanName(name: string): string {
  const cut = name.split("\0")[0] ?? name;
  return cut.trim() || "part";
}

function styleMesh(mesh: Mesh, kind: "hull" | "turret" | "barrel" | "wheel"): void {
  const look = {
    hull: { color: 0x6e7648, roughness: 0.62, metalness: 0.28 },
    turret: { color: 0x556038, roughness: 0.55, metalness: 0.34 },
    barrel: { color: 0x2a2c28, roughness: 0.38, metalness: 0.58 },
    wheel: { color: 0x1e201c, roughness: 0.78, metalness: 0.18 },
  }[kind];
  mesh.material = new MeshStandardMaterial({ ...look, side: DoubleSide });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
}

function makeFlame(color: number, radius: number, length: number, opacity: number): Mesh {
  const mesh = new Mesh(
    new ConeGeometry(radius, length, 10),
    new MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      blending: AdditiveBlending,
    }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.z = -length * 0.45;
  mesh.visible = false;
  mesh.castShadow = false;
  return mesh;
}
