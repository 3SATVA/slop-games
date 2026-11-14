import { Group } from "three";
import { Combat, type ShellTarget } from "../src/combat.ts";
import { makeCollider, setAABB, type Collider } from "../src/collision.ts";
import { createMetalArena } from "../src/arena.ts";
import { sampleGround } from "../src/ground.ts";
import type { WebGLRenderer } from "three";

let failed = 0;
function check(name: string, ok: boolean, detail: string): void {
  console.log(`${ok ? "ok" : "FAIL"} ${name}  ${detail}`);
  if (!ok) failed++;
}

function wall(tag: string, x: number): Collider {
  const box = makeCollider();
  setAABB(box, x, 2, 0, 0.4, 4, 8, 0, tag);
  return box;
}

const parent = new Group();
const combat = new Combat(parent);

function shoot(dx: number): void {
  combat.cooldown = 0;
  combat.fire(0, 2, 0, dx, 0, 0, 0, 0, 0);
}

{
  shoot(1);
  let events = 0;
  for (let i = 0; i < 8; i++) events += combat.update(1 / 60, [wall("metal", 4)], []).length;
  check("metal does not explode", events === 0, `events=${events}`);
}

{
  const combat2 = new Combat(new Group());
  combat2.fire(0, 2, 0, 1, 0, 0, 0, 0, 0);
  let events = 0;
  for (let i = 0; i < 8 && events === 0; i++) events += combat2.update(1 / 60, [wall("world", 4)], []).length;
  check("plain wall explodes", events === 1, `events=${events}`);
}

{
  const aimed = new Combat(new Group());
  aimed.fire(0, 2, 0, 1, 0, 0, 0, 0, 0);
  const target: ShellTarget = { tag: "d:1", x: -8, y: 2, z: 3.2, radius: 0.8 };
  let direct = false;
  let boomed = false;
  for (let i = 0; i < 40 && !boomed; i++) {
    const events = aimed.update(1 / 90, [wall("metal", 3)], [target]);
    if (events.length) {
      boomed = true;
      direct = events[0]!.direct === "d:1";
    }
  }
  check("ricochet redirects into the cone", direct, `direct=${direct} boomed=${boomed}`);
}

{
  const blocked = new Combat(new Group());
  blocked.fire(0, 2, 0, 1, 0, 0, 0, 0, 0);
  const target: ShellTarget = { tag: "d:2", x: -8, y: 2, z: 2.4, radius: 0.7 };
  const cover = makeCollider();
  setAABB(cover, -2, 2, 1.2, 0.4, 3, 3, 0, "world");
  let direct = false;
  for (let i = 0; i < 30; i++) {
    const events = blocked.update(1 / 90, [wall("metal", 3), cover], [target]);
    if (events.some((event) => event.direct === "d:2")) direct = true;
  }
  check("cover stops a redirected shell", !direct, `direct=${direct}`);
}

{
  const wide = new Combat(new Group());
  wide.fire(0, 2, 0, 1, 0, 0, 0, 0, 0);
  const target: ShellTarget = { tag: "d:3", x: -6, y: 2, z: 8, radius: 0.6 };
  let direct = false;
  for (let i = 0; i < 30; i++) {
    const events = wide.update(1 / 90, [wall("metal", 3)], [target]);
    if (events.some((event) => event.direct === "d:3")) direct = true;
  }
  check("outside the cone is not homed", !direct, `direct=${direct}`);
}

{
  const g = {
    fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, strokeRect() {},
    save() {}, restore() {}, translate() {}, rotate() {}, arc() {}, fill() {},
    fillStyle: "", strokeStyle: "", lineWidth: 1,
  };
  Object.assign(globalThis, {
    document: { createElement: () => ({ width: 8, height: 8, getContext: () => g }) },
  });
  const renderer = { capabilities: { getMaxAnisotropy: () => 1 } } as WebGLRenderer;
  const arena = createMetalArena(renderer);
  const metal = arena.colliders.filter((col) => col.tag === "metal");
  const plain = arena.colliders.filter((col) => col.tag !== "metal");
  check("outer box is four metal walls", metal.length === 4, `metal=${metal.length}`);
  check("interior cover is not metal", plain.length >= 10, `plain=${plain.length}`);
  let grounded = true;
  for (const col of arena.colliders) {
    const bottom = col.c.y - col.h.y;
    if (Math.abs(bottom) > 0.05) grounded = false;
  }
  check("walls and decks sit on the ground", grounded, "bottoms");
  let rampOk = true;
  for (const ramp of arena.ramps) {
    const sx = Math.sin(ramp.yaw);
    const cz = Math.cos(ramp.yaw);
    const along = ramp.z0 + (ramp.z1 - ramp.z0) * 0.9;
    const sample = sampleGround(ramp.x + sx * along, ramp.z + cz * along, arena.ramps);
    if (sample.h < 2) rampOk = false;
  }
  const span = Math.max(...metal.map((col) => Math.max(col.h.x, col.h.z))) * 2;
  check("box is about three times wider", span > 180 && span < 230, `span=${span.toFixed(0)}`);
  check("ramps climb onto the decks", arena.ramps.length >= 5 && rampOk, `ramps=${arena.ramps.length}`);
}

if (failed) {
  console.error(`${failed} failed`);
  process.exit(1);
}
console.log("PASS");
