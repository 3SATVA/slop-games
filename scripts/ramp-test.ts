import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Vector3 } from "three";
import { Tank } from "../src/tank.ts";
import type { Control } from "../src/input.ts";
import { makeRampPatch, rampCenterY, sampleGround } from "../src/ground.ts";

function control(throttle = 0, turn = 0): Control {
  return {
    throttle, turn, pitch: 0, roll: 0, boost: false, jump: false,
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

function frame(tank: Tank, dt: number, c: Control): void {
  const n = Math.min(6, Math.max(1, Math.round(dt / (1 / 120))));
  const h = dt / n;
  for (let i = 0; i < n; i++) tank.simulate(h, [], c, () => undefined);
}

let failed = 0;
function check(name: string, ok: boolean, detail: string): void {
  console.log(`${ok ? "ok" : "FAIL"} ${name}  ${detail}`);
  if (!ok) failed++;
}

{
  const patch = makeRampPatch(0, 0, 0, 26, 14, 15);
  const toe = sampleGround(0, patch.z0, [patch]);
  const crown = sampleGround(0, patch.z1, [patch]);
  const mid = sampleGround(0, (patch.z0 + patch.z1) / 2, [patch]);
  const outside = sampleGround(0, patch.z0 - 2, [patch]);
  const rise = 26 * Math.sin((15 * Math.PI) / 180);
  check(
    "height matches the mesh",
    Math.abs(toe.h) < 0.02 && Math.abs(crown.h - rise) < 0.05 && Math.abs(mid.h - rise / 2) < 0.05 && outside.h === 0 && Math.abs(rampCenterY(26, 15) - ((26 / 2) * Math.sin((15 * Math.PI) / 180) - 0.525 * Math.cos((15 * Math.PI) / 180))) < 1e-6,
    `toe=${toe.h.toFixed(3)} mid=${mid.h.toFixed(2)} crown=${crown.h.toFixed(2)} out=${outside.h}`,
  );
}

{
  const patch = makeRampPatch(0, 0, 0, 120, 120, 12);
  const tank = makeTank();
  tank.ramps = [patch];
  const mid = sampleGround(0, 0, [patch]);
  tank.pos.set(0, mid.h + tank.parkY, 0);
  tank.vel.set(0, 0, 10);
  tank.grounded = true;
  tank.groundNormal.set(patch.nx, patch.ny, patch.nz);
  let yaw0 = tank.yaw;
  let back = 0;
  let maxErr = 0;
  let grounded = 0;
  const prev = new Vector3();
  let frames = 0;
  for (let f = 0; f < 500 && tank.yaw - yaw0 < Math.PI * 2; f++) {
    frames++;
    prev.copy(tank.pos);
    const vx = tank.vel.x;
    const vz = tank.vel.z;
    frame(tank, 1 / 60, control(0.35, 1));
    const dx = tank.pos.x - prev.x;
    const dz = tank.pos.z - prev.z;
    const along = dx * vx + dz * vz;
    const step = Math.hypot(dx, dz);
    const expect = Math.hypot(vx, vz) / 60;
    if (along < -0.02) back++;
    maxErr = Math.max(maxErr, Math.abs(step - expect));
    if (tank.grounded) grounded++;
  }
  const turned = tank.yaw - yaw0;
  check(
    "full circle on the face",
    turned > Math.PI * 2 && back === 0 && maxErr < 0.15 && grounded === frames,
    `yaw=${turned.toFixed(2)} back=${back} err=${maxErr.toFixed(3)} g=${grounded}/${frames}`,
  );
}

{
  const patch = makeRampPatch(0, 0, 0, 40, 16, 15);
  const tank = makeTank();
  tank.ramps = [patch];
  tank.pos.set(0, tank.parkY, patch.z0 - 6);
  tank.vel.set(0, 0, 22);
  tank.grounded = true;
  let launched = false;
  let lipH = 0;
  let lipVy = 0;
  let back = 0;
  const prev = new Vector3();
  for (let f = 0; f < 200; f++) {
    prev.copy(tank.pos);
    const vz = tank.vel.z;
    frame(tank, 1 / 60, control(1, 0));
    if (tank.pos.z - prev.z < -0.01 && vz > 0) back++;
    const g = sampleGround(tank.pos.x, tank.pos.z, [patch]);
    if (!launched && g.h === 0 && tank.pos.z > patch.z1 && !tank.grounded) {
      launched = true;
      lipH = Math.hypot(tank.vel.x, tank.vel.z);
      lipVy = tank.vel.y;
    }
  }
  check(
    "launch off the top",
    launched && lipVy > 2 && lipH > 18 && back === 0,
    `vy=${lipVy.toFixed(1)} horiz=${lipH.toFixed(1)} back=${back}`,
  );
}

if (failed) {
  console.log(`FAIL ${failed}`);
  process.exit(1);
}
console.log("PASS");
