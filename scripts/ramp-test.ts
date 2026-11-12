// Headless ramp regression. Sit depth must match addRamp in src/arena.ts.
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Quaternion, Vector3 } from "three";
import { Tank } from "../src/tank.ts";
import type { Control } from "../src/input.ts";
import { makeCollider, setBox, type Collider } from "../src/collision.ts";

const DT = 1 / 60;
const TOE = -0.35;
const UP = new Vector3(0, 1, 0);
const AXIS_X = new Vector3(1, 0, 0);

function control(throttle: number): Control {
  return {
    throttle, turn: 0, pitch: 0, roll: 0, boost: false, jump: false,
    fire: false, reset: false, pointerX: 0, pointerY: 0,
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
  const half = new Vector3(width / 2, 1.05 / 2, length / 2);
  const q = new Quaternion().setFromAxisAngle(UP, yaw);
  q.multiply(new Quaternion().setFromAxisAngle(AXIS_X, (-angleDeg * Math.PI) / 180));
  const pos = new Vector3(0, 0, 0);
  const p = new Vector3();
  let min = Infinity;
  for (const cx of [-half.x, half.x]) {
    for (const cy of [-half.y, half.y]) {
      for (const cz of [-half.z, half.z]) {
        p.set(cx, cy, cz).applyQuaternion(q).add(pos);
        if (p.y < min) min = p.y;
      }
    }
  }
  pos.y += TOE - min;
  const col = makeCollider();
  setBox(col, pos, half, q, 0.05, "ramp");
  const slope = new Vector3(0, 1, 0).applyQuaternion(q);
  if (slope.y < 0) slope.negate();
  col.slope = slope;
  return col;
}

let failed = 0;
function check(name: string, ok: boolean, detail: string): void {
  console.log(`${ok ? "ok" : "FAIL"} ${name} ${detail}`);
  if (!ok) failed++;
}

function climb(angleDeg: number, length: number, width: number, speed: number, yawOffset: number): void {
  const col = ramp(length, width, angleDeg);
  const tank = makeTank();
  const toeZ = -length / 2;
  const dir = new Vector3(Math.sin(yawOffset), 0, Math.cos(yawOffset));
  tank.pos.set(-dir.x * 8, tank.parkY, toeZ - dir.z * 8);
  tank.vel.copy(dir).multiplyScalar(speed);
  tank.yaw = yawOffset;
  tank.grounded = true;
  let samples = 0;
  let grounded = 0;
  let minSpeed = speed;
  let maxY = 0;
  let jerk = 0;
  let prevVy = 0;
  let lipVy = 0;
  let lipSpd = 0;
  for (let i = 0; i < 60 * 8; i++) {
    tank.simulate(DT, [col], control(1), () => undefined);
    const on = Math.abs(tank.pos.x) < width && tank.pos.z > toeZ - 1 && tank.pos.z < length / 2 + 2;
    if (!on) continue;
    const sp = Math.hypot(tank.vel.x, tank.vel.z);
    samples++;
    if (tank.pos.y > maxY) maxY = tank.pos.y;
    if (sp < minSpeed) minSpeed = sp;
    if (tank.grounded) {
      grounded++;
      jerk = Math.max(jerk, Math.abs(tank.vel.y - prevVy));
      lipVy = tank.vel.y;
      lipSpd = sp;
    }
    prevVy = tank.vel.y;
    if (tank.pos.z > length / 2 + 4) break;
  }
  const glue = samples ? grounded / samples : 0;
  const rise = length * Math.sin((angleDeg * Math.PI) / 180);
  const detail = `glue=${glue.toFixed(2)} maxY=${maxY.toFixed(1)} jerk=${jerk.toFixed(2)} lip=${lipSpd.toFixed(1)} vy=${lipVy.toFixed(1)}`;
  const headOn = Math.abs(yawOffset) < 0.05;
  check(
    `${angleDeg}° ${speed}m/s`,
    glue >= (headOn ? 0.85 : 0.45) && maxY > rise * (headOn ? 0.7 : 0.35) && jerk < 2.5 && minSpeed > speed * 0.7,
    detail,
  );
}

climb(15, 26, 14, 10, 0);
climb(15, 26, 14, 34, 0);
climb(20, 12, 8, 10, 0);
climb(20, 12, 8, 34, 0);
climb(22, 18, 12, 34, 0);
climb(18, 20, 12, 34, 0);
climb(10.2, 16, 12, 34, 0);
climb(15, 26, 14, 28, 0.22);

function land(): void {
  const col = ramp(26, 14, 18);
  const tank = makeTank();
  tank.pos.set(0, 6, 2);
  tank.vel.set(2, -12, 8);
  tank.grounded = false;
  tank.pitch = 0.6;
  let flips = 0;
  let prev = 0;
  let grounded = 0;
  let seen = false;
  for (let i = 0; i < 150; i++) {
    tank.simulate(DT, [col], control(0), () => undefined);
    if (!tank.grounded) continue;
    grounded++;
    if (seen && tank.vel.y > 2.5 && prev < -1) flips++;
    seen = true;
    prev = tank.vel.y;
  }
  check("land on face", flips === 0 && grounded > 40, `flips=${flips} grounded=${grounded} y=${tank.pos.y.toFixed(2)}`);
}

function down(): void {
  const col = ramp(26, 14, 15);
  const tank = makeTank();
  tank.pos.set(0, 5.4, 6);
  tank.vel.set(0, -2, -6);
  tank.yaw = Math.PI;
  tank.grounded = false;
  for (let i = 0; i < 40; i++) tank.simulate(DT, [col], control(0), () => undefined);
  let grounded = 0;
  let samples = 0;
  let bounce = 0;
  let prevVy = tank.vel.y;
  for (let i = 0; i < 180; i++) {
    tank.simulate(DT, [col], control(1), () => undefined);
    if (tank.pos.y < 1.2 && tank.pos.z < -13) break;
    samples++;
    if (tank.grounded) grounded++;
    if (tank.vel.y > 2 && prevVy < -1) bounce++;
    prevVy = tank.vel.y;
  }
  const glue = samples ? grounded / samples : 0;
  check("drive down", glue > 0.85 && bounce === 0 && tank.pos.y < 1.5, `glue=${glue.toFixed(2)} bounce=${bounce} y=${tank.pos.y.toFixed(2)}`);
}

land();
down();
if (failed) {
  console.log(`FAIL ${failed}`);
  process.exit(1);
}
console.log("PASS");
