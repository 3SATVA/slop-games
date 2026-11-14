import { BoxGeometry, Group, Mesh, MeshStandardMaterial, type WebGLRenderer } from "three";
import { createArena, createMetalArena, type Arena } from "../src/arena.ts";
import type { Collider } from "../src/collision.ts";
import { sampleGround, type RampPatch } from "../src/ground.ts";
import type { Control } from "../src/input.ts";
import { Tank } from "../src/tank.ts";

let failed = 0;
function check(name: string, ok: boolean, detail: string): void {
  console.log(`${ok ? "ok" : "FAIL"} ${name}  ${detail}`);
  if (!ok) failed++;
}

const g2 = {
  fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, strokeRect() {},
  save() {}, restore() {}, translate() {}, rotate() {}, arc() {}, fill() {},
  fillStyle: "", strokeStyle: "", lineWidth: 1,
};
Object.assign(globalThis, {
  document: { createElement: () => ({ width: 8, height: 8, getContext: () => g2 }) },
});
const renderer = { capabilities: { getMaxAnisotropy: () => 1 } } as WebGLRenderer;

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

function drive(tank: Tank, colliders: readonly Collider[], throttle: number): void {
  const c: Control = {
    throttle, turn: 0, pitch: 0, roll: 0, boost: false, jump: false,
    fire: false, reset: false, pointerX: 0, pointerY: 0,
  };
  const step = (1 / 60) / 2;
  tank.simulate(step, colliders, c, () => undefined);
  tank.simulate(step, colliders, c, () => undefined);
}

type Seam = { ramp: RampPatch; top: number; name: string };

function seams(arena: Arena, label: string): Seam[] {
  const found: Seam[] = [];
  for (const deck of arena.decks) {
    let best: RampPatch | null = null;
    let bestD = 30;
    for (const ramp of arena.ramps) {
      const sx = Math.sin(ramp.yaw);
      const cz = Math.cos(ramp.yaw);
      const crownX = ramp.x + sx * ramp.z1;
      const crownZ = ramp.z + cz * ramp.z1;
      const dist = Math.hypot(crownX - deck.x, crownZ - deck.z);
      if (dist < bestD) {
        bestD = dist;
        best = ramp;
      }
    }
    if (!best) continue;
    const sx = Math.sin(best.yaw);
    const cz = Math.cos(best.yaw);
    const height = sampleGround(best.x + sx * (best.z1 - 0.02), best.z + cz * (best.z1 - 0.02), arena.ramps).h;
    check(`${label} crown matches deck ${deck.y.toFixed(2)}`, Math.abs(height - deck.y) < 0.03, `height=${height.toFixed(3)}`);
    found.push({ ramp: best, top: deck.y, name: `${label} y=${deck.y.toFixed(2)}` });
  }
  return found;
}

function climb(arena: Arena, tank: Tank, seam: Seam): void {
  const ramp = seam.ramp;
  const sx = Math.sin(ramp.yaw);
  const cz = Math.cos(ramp.yaw);
  const startX = ramp.x + sx * (ramp.z0 - 6);
  const startZ = ramp.z + cz * (ramp.z0 - 6);
  tank.ramps = arena.ramps;
  tank.reset(startX, startZ);
  tank.yaw = ramp.yaw;
  const crownX = ramp.x + sx * ramp.z1;
  const crownZ = ramp.z + cz * ramp.z1;
  let onDeck = false;
  let maxAlong = -99;
  for (let i = 0; i < 60 * 14; i++) {
    drive(tank, arena.colliders, 0.45);
    const along = (tank.pos.x - crownX) * sx + (tank.pos.z - crownZ) * cz;
    const bottom = tank.pos.y - tank.parkY;
    if (along > maxAlong) maxAlong = along;
    const speed = Math.hypot(tank.vel.x, tank.vel.z);
    if (along > 0.4 && along < 6 && Math.abs(bottom - seam.top) < 0.35 && speed > 2) onDeck = true;
  }
  check(
    `drive ${seam.name}`,
    onDeck,
    `along=${maxAlong.toFixed(2)} onDeck=${onDeck} end=(${tank.pos.x.toFixed(1)},${(tank.pos.y - tank.parkY).toFixed(2)},${tank.pos.z.toFixed(1)})`,
  );
}

const tank = makeTank();
const metal = createMetalArena(renderer);
const metalSeams = seams(metal, "metal");
check("every metal deck has a meeting ramp", metalSeams.length === metal.decks.length, `seams=${metalSeams.length} decks=${metal.decks.length}`);
for (const seam of metalSeams) climb(metal, tank, seam);

const grounds = createArena(renderer);
const groundSeams = seams(grounds, "grounds");
check("proving grounds pad meets its ramp", groundSeams.length === 1, `seams=${groundSeams.length}`);
for (const seam of groundSeams) climb(grounds, tank, seam);

if (failed) {
  console.error(`${failed} failed`);
  process.exit(1);
}
console.log("PASS");
