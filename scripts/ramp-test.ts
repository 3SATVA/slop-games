// Ramp feel regression. Geometry must match addRamp in src/arena.ts.
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Quaternion, Vector3 } from "three";
import { Tank } from "../src/tank.ts";
import type { Control } from "../src/input.ts";
import { makeCollider, raycastColliders, setBox, type Collider } from "../src/collision.ts";

const UP = new Vector3(0, 1, 0);
const AXIS_X = new Vector3(1, 0, 0);
const H = 1.05;

function control(throttle = 1, turn = 0, jump = false, boost = false): Control {
  return {
    throttle, turn, pitch: 0, roll: 0, boost, jump, fire: false, reset: false, pointerX: 0, pointerY: 0,
  };
}

function makeTank(): Tank {
  const root = new Group();
  const add = (name: string, w: number, h: number, d: number, y: number, z: number) => {
    const mesh = new Mesh(new BoxGeometry(w, h, d), new MeshStandardMaterial());
    mesh.name = name;
    mesh.position.set(0, y, z);
    root.add(mesh);
  };
  add("hull", 2, 0.7, 3.4, 0.45, 0);
  add("lower", 2.1, 0.35, 3.6, 0.2, 0);
  add("turret", 1.2, 0.5, 1.4, 1.0, -0.2);
  add("barrel", 0.2, 0.2, 1.8, 1.05, 1.1);
  return Tank.fromModel(root);
}

function ramp(length: number, width: number, angleDeg: number, yaw = 0): Collider {
  const half = new Vector3(width / 2, H / 2, length / 2);
  const pitch = (-angleDeg * Math.PI) / 180;
  const q = new Quaternion().setFromAxisAngle(UP, yaw);
  q.multiply(new Quaternion().setFromAxisAngle(AXIS_X, pitch));
  const pos = new Vector3(0, 0, 0);
  const p = new Vector3();
  let min = Infinity;
  for (const x of [-half.x, half.x]) {
    for (const y of [-half.y, half.y]) {
      for (const z of [-half.z, half.z]) {
        p.set(x, y, z).applyQuaternion(q).add(pos);
        if (p.y < min) min = p.y;
      }
    }
  }
  pos.y += -H * Math.cos((angleDeg * Math.PI) / 180) - min;
  const col = makeCollider();
  setBox(col, pos, half, q, 0.05, "ramp");
  return col;
}

let failed = 0;
function check(name: string, ok: boolean, detail: string): void {
  console.log(`${ok ? "ok" : "FAIL"} ${name}  ${detail}`);
  if (!ok) failed++;
}

function steps(dt: number): number {
  return Math.min(6, Math.max(1, Math.round(dt / (1 / 120))));
}

function camPull(tank: Tank, cols: readonly Collider[]): number {
  const yaw = tank.yaw;
  const pitch = 0.28;
  const speed = Math.hypot(tank.vel.x, tank.vel.z);
  const extra = Math.max(0, speed - 38);
  const dist = 8.6 + Math.min(speed, 38) * 0.035 + extra * 0.025;
  const cp = Math.cos(pitch);
  const dx = -Math.sin(yaw) * cp * dist;
  const dy = Math.sin(pitch) * dist * 0.92 + 0.4;
  const dz = -Math.cos(yaw) * cp * dist;
  const len = Math.hypot(dx, dy, dz);
  const hit = raycastColliders(
    tank.pos.x + Math.sin(yaw) * 7.5,
    tank.pos.y + 1.05,
    tank.pos.z + Math.cos(yaw) * 7.5,
    dx / len, dy / len, dz / len, len, cols,
  );
  if (!hit || hit.t <= 0.5 || hit.ny > 0.42 || hit.collider === tank.supportBody) return 0;
  return Math.max(0, len - Math.max(0.7, hit.t - 0.4));
}

function faceGap(tank: Tank, col: Collider): number {
  const n = col.ay.y >= 0 ? col.ay : col.ay.clone().negate();
  const plane = col.c.dot(n) + col.h.y;
  const q = tank.object.quaternion;
  let gap = Infinity;
  for (const z of [-1.2, 0, 1.2]) {
    const w = new Vector3(0, -tank.parkY, z).applyQuaternion(q).add(tank.pos);
    gap = Math.min(gap, w.dot(n) - plane);
  }
  return gap;
}

function play(dt: number, tank: Tank, cols: readonly Collider[], c: Control): void {
  const n = steps(dt);
  const h = dt / n;
  for (let i = 0; i < n; i++) tank.simulate(h, cols, c, () => undefined);
}

check("top face meets the ground", (() => {
  const col = ramp(26, 14, 15);
  const toe = col.c.clone().addScaledVector(col.ay, col.h.y).addScaledVector(col.az, -col.h.z);
  const crown = col.c.clone().addScaledVector(col.ay, col.h.y).addScaledVector(col.az, col.h.z);
  return Math.abs(toe.y) < 0.02 && crown.y > toe.y + 4;
})(), "toe seated on y=0");

function climb(label: string, fps: number, speed: number, angle: number, spike = false, stepLimit = 2.2): void {
  const col = ramp(26, 14, angle);
  const tank = makeTank();
  tank.pos.set(0, tank.parkY, -13 - 8);
  tank.vel.set(0, 0, speed);
  tank.grounded = true;
  const dt = 1 / fps;
  let prevG = true;
  let prevN = new Vector3(0, 1, 0);
  let prevVy = 0;
  let toggles = 0;
  let maxDn = 0;
  let maxStep = 0;
  let maxPull = 0;
  let pulls = 0;
  let gapSum = 0;
  let gapN = 0;
  let minGap = 99;
  let maxGap = -99;
  let samples = 0;
  let grounded = 0;
  let lipSpd = speed;
  for (let f = 0; f < fps * 4; f++) {
    const use = spike && f % 15 === 0 ? 0.05 : dt;
    play(use, tank, [col], control(1));
    if (tank.pos.z < -14 || tank.pos.z > 16) {
      prevVy = tank.vel.y;
      prevG = tank.grounded;
      prevN.copy(tank.groundNormal);
      continue;
    }
    samples++;
    if (tank.grounded) {
      grounded++;
      lipSpd = Math.hypot(tank.vel.x, tank.vel.z);
      const gap = faceGap(tank, col);
      if (Number.isFinite(gap)) {
        gapSum += gap;
        gapN++;
        minGap = Math.min(minGap, gap);
        maxGap = Math.max(maxGap, gap);
      }
    }
    if (tank.grounded !== prevG) toggles++;
    const dn = Math.acos(Math.min(1, prevN.dot(tank.groundNormal))) * 180 / Math.PI;
    maxDn = Math.max(maxDn, dn);
    maxStep = Math.max(maxStep, Math.abs(tank.vel.y - prevVy));
    const pull = camPull(tank, [col]);
    if (pull > 0.05) pulls++;
    maxPull = Math.max(maxPull, pull);
    prevG = tank.grounded;
    prevN.copy(tank.groundNormal);
    prevVy = tank.vel.y;
    if (tank.pos.z > 18) break;
  }
  const glue = grounded / Math.max(1, samples);
  const gap = gapN ? gapSum / gapN : 99;
  const detail = `glue=${glue.toFixed(2)} dn=${maxDn.toFixed(1)}° dvy=${maxStep.toFixed(2)} gap=${gap.toFixed(3)} [${minGap.toFixed(2)},${maxGap.toFixed(2)}] toggles=${toggles} pull=${pulls}/${maxPull.toFixed(2)} lip=${lipSpd.toFixed(1)}`;
  check(
    label,
    glue > 0.85 && maxDn < 6 && maxStep < stepLimit && gap > -0.06 && gap < 0.12 && toggles < 4 && pulls === 0 && lipSpd > speed * 0.7,
    detail,
  );
}

climb("30fps", 30, 22, 15, false, 2.8);
climb("60fps", 60, 22, 15);
climb("120fps", 120, 22, 15);
climb("144fps", 144, 22, 15);
climb("60fps spike", 60, 30, 22, true, 4);
climb("60fps slow", 60, 8, 18);

{
  const col = ramp(12, 8, 20, 0.35);
  const tank = makeTank();
  const dir = new Vector3(Math.sin(0.35), 0, Math.cos(0.35));
  const toe = col.c.clone().addScaledVector(col.ay, col.h.y).addScaledVector(col.az, -col.h.z);
  tank.pos.copy(toe).addScaledVector(dir, -8);
  tank.pos.y = tank.parkY;
  tank.vel.copy(dir).multiplyScalar(22);
  tank.yaw = 0.35;
  tank.grounded = true;
  let grounded = 0;
  let samples = 0;
  let maxStep = 0;
  let prevVy = 0;
  for (let f = 0; f < 120; f++) {
    play(1 / 60, tank, [col], control(1));
    const along = tank.pos.x * dir.x + tank.pos.z * dir.z;
    const toeAlong = toe.x * dir.x + toe.z * dir.z;
    if (along < toeAlong || along > toeAlong + 14) {
      prevVy = tank.vel.y;
      continue;
    }
    samples++;
    if (tank.grounded) grounded++;
    maxStep = Math.max(maxStep, Math.abs(tank.vel.y - prevVy));
    prevVy = tank.vel.y;
  }
  const glue = grounded / Math.max(1, samples);
  check("yawed ramp", glue > 0.85 && maxStep < 2.2, `glue=${glue.toFixed(2)} dvy=${maxStep.toFixed(2)} samples=${samples}`);
}

{
  const col = ramp(26, 14, 18);
  const tank = makeTank();
  tank.pos.set(0, tank.parkY, -20);
  tank.vel.set(0, 0, 16);
  tank.grounded = true;
  let maxY = 0;
  let left = false;
  let hop = 0;
  for (let f = 0; f < 180; f++) {
    const jump = f > 36 && f < 46;
    play(1 / 60, tank, [col], control(1, 0, jump, f > 20 && f < 50));
    if (tank.pos.y > maxY) maxY = tank.pos.y;
    if (jump) hop = Math.max(hop, tank.vel.y);
    if (!tank.grounded && tank.pos.z > 0 && f > 80) left = true;
  }
  check("boost then jump off", maxY > 3 && hop > 10 && left, `maxY=${maxY.toFixed(2)} hopVy=${hop.toFixed(1)}`);
}

{
  const col = ramp(26, 14, 15);
  const tank = makeTank();
  tank.pos.set(0, 2.2, -2);
  tank.vel.set(0, 0, 8);
  tank.grounded = true;
  for (let i = 0; i < 20; i++) play(1 / 60, tank, [col], control(1));
  const yaw0 = tank.yaw;
  let maxDn = 0;
  let prev = tank.groundNormal.clone();
  let grounded = 0;
  for (let f = 0; f < 40; f++) {
    play(1 / 60, tank, [col], control(1, 1));
    maxDn = Math.max(maxDn, Math.acos(Math.min(1, prev.dot(tank.groundNormal))) * 180 / Math.PI);
    prev.copy(tank.groundNormal);
    if (tank.grounded) grounded++;
  }
  check("steer on face", tank.yaw > yaw0 + 0.4 && maxDn < 4 && grounded > 30, `dyaw=${(tank.yaw - yaw0).toFixed(2)} dn=${maxDn.toFixed(1)} g=${grounded}`);
}

{
  const col = ramp(26, 14, 15);
  const tank = makeTank();
  tank.pos.set(-2, tank.parkY, -22);
  tank.vel.set(6, 0, 18);
  tank.yaw = Math.atan2(6, 18);
  tank.grounded = true;
  let maxVy = 0;
  let minSpd = 99;
  for (let f = 0; f < 90; f++) {
    play(1 / 60, tank, [col], control(1));
    maxVy = Math.max(maxVy, tank.vel.y);
    minSpd = Math.min(minSpd, Math.hypot(tank.vel.x, tank.vel.z));
  }
  check("angle onto ramp", maxVy < 12 && minSpd > 10, `maxVy=${maxVy.toFixed(1)} minSpd=${minSpd.toFixed(1)} y=${tank.pos.y.toFixed(2)}`);
}

{
  const col = ramp(26, 14, 15);
  const tank = makeTank();
  tank.pos.set(0, 8, 16);
  tank.vel.set(0, 0, -14);
  tank.yaw = Math.PI;
  tank.grounded = true;
  let maxVy = 0;
  for (let f = 0; f < 50; f++) {
    play(1 / 60, tank, [col], control(1));
    maxVy = Math.max(maxVy, tank.vel.y);
  }
  check("hit the high end", maxVy < 8, `maxVy=${maxVy.toFixed(1)} spd=${Math.hypot(tank.vel.x, tank.vel.z).toFixed(1)} y=${tank.pos.y.toFixed(2)}`);
}

{
  const col = ramp(26, 14, 15);
  const tank = makeTank();
  tank.pos.set(0, 2.4, 0);
  tank.vel.set(10, 0, 6);
  tank.grounded = true;
  for (let i = 0; i < 15; i++) play(1 / 60, tank, [col], control(1));
  let maxVy = 0;
  for (let f = 0; f < 40; f++) {
    play(1 / 60, tank, [col], control(0));
    maxVy = Math.max(maxVy, tank.vel.y);
  }
  check("drive off the side", maxVy < 8, `maxVy=${maxVy.toFixed(1)} x=${tank.pos.x.toFixed(1)} y=${tank.pos.y.toFixed(2)}`);
}

{
  const col = ramp(26, 14, 18);
  const tank = makeTank();
  tank.pos.set(6.4, 5, 12);
  tank.vel.set(0, -11, -2);
  tank.grounded = false;
  tank.pitch = 0.8;
  let flips = 0;
  let prev = 0;
  let seen = false;
  let grounded = 0;
  for (let f = 0; f < 80; f++) {
    play(1 / 60, tank, [col], control(0));
    if (!tank.grounded) continue;
    grounded++;
    if (seen && tank.vel.y > 3 && prev < -1) flips++;
    seen = true;
    prev = tank.vel.y;
  }
  check("land on the lip", flips === 0 && grounded > 10, `flips=${flips} g=${grounded} y=${tank.pos.y.toFixed(2)}`);
}

{
  const col = ramp(26, 14, 15);
  const tank = makeTank();
  tank.pos.set(0, 4.6, 4);
  tank.vel.set(0, -1, -8);
  tank.yaw = Math.PI;
  tank.grounded = false;
  for (let i = 0; i < 30; i++) play(1 / 60, tank, [col], control(0));
  let grounded = 0;
  let samples = 0;
  let bounce = 0;
  let prev = tank.vel.y;
  for (let f = 0; f < 80; f++) {
    play(1 / 60, tank, [col], control(1));
    if (tank.pos.y < 1.1 && tank.pos.z < -14) break;
    samples++;
    if (tank.grounded) grounded++;
    if (tank.vel.y > 2.5 && prev < -1) bounce++;
    prev = tank.vel.y;
  }
  const glue = grounded / Math.max(1, samples);
  check("drive down", glue > 0.8 && bounce === 0, `glue=${glue.toFixed(2)} bounce=${bounce} y=${tank.pos.y.toFixed(2)}`);
}

if (failed) {
  console.log(`FAIL ${failed}`);
  process.exit(1);
}
console.log("PASS");
