import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Vector3 } from "three";
import { Tank } from "../src/tank.ts";
import type { Control } from "../src/input.ts";

const DT = 1 / 60;

function control(jump: boolean, throttle = 0): Control {
  return {
    throttle, turn: 0, pitch: 0, roll: 0, boost: false, jump,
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

function horiz(tank: Tank): number {
  return Math.hypot(tank.vel.x, tank.vel.z);
}

function upOf(tank: Tank): number {
  return new Vector3(0, 1, 0).applyQuaternion(tank.object.quaternion).y;
}

/** Step until the tank has been on the ground, then in the air, then touches again. */
function flyAndLand(tank: Tank, pressAt: "before" | "after50" | "after200" | "none"): boolean {
  let jumped = false;
  let airborne = 0;
  let groundedAfter = 0;
  let pressed = false;
  for (let i = 0; i < 400 && !jumped; i++) {
    let jump = false;
    if (pressAt === "before" && !pressed && !tank.grounded && tank.vel.y < 0 && tank.pos.y < tank.parkY + 1.1) {
      jump = true;
      pressed = true;
    }
    if (pressAt === "after50" && tank.grounded && airborne > 3) {
      groundedAfter += DT;
      if (!pressed && groundedAfter >= 0.05) {
        jump = true;
        pressed = true;
      }
    }
    if (pressAt === "after200" && tank.grounded && airborne > 3) {
      groundedAfter += DT;
      if (!pressed && groundedAfter >= 0.2) {
        jump = true;
        pressed = true;
      }
    }
    const chainBefore = tank.hopChain;
    tank.simulate(DT, [], control(jump), () => {
      jumped = true;
    });
    if (!tank.grounded) airborne++;
    if (jumped && pressAt === "none") break;
    if (pressAt !== "none" && jumped && tank.hopChain === chainBefore && pressAt === "after200") {
      // normal jump still calls takeJump
    }
  }
  return jumped;
}

function chainOfSix(): { takeoff: number[]; mid: number[] } {
  const tank = makeTank();
  tank.pos.set(0, tank.parkY, 0);
  tank.vel.set(0, 0, 25);
  tank.grounded = true;
  tank.yaw = 0;
  const takeoff: number[] = [];
  const mid: number[] = [];

  const launch = () => {
    tank.simulate(DT, [], control(true), () => undefined);
  };
  launch();

  for (let hop = 0; hop < 6; hop++) {
    let sawAir = false;
    let sampledMid = false;
    let prevVy = tank.vel.y;
    for (let i = 0; i < 500; i++) {
      const falling = sawAir && tank.vel.y < 0 && tank.pos.y < tank.parkY + 1.1;
      const before = horiz(tank);
      let took = false;
      tank.simulate(DT, [], control(falling), () => {
        took = true;
        takeoff.push(horiz(tank));
        console.log(`hop ${tank.hopChain} takeoff ${before.toFixed(2)} -> ${takeoff.at(-1)!.toFixed(2)}`);
      });
      if (!tank.grounded) sawAir = true;
      if (took) {
        prevVy = tank.vel.y;
        for (let j = 0; j < 200 && !sampledMid; j++) {
          tank.simulate(DT, [], control(false), () => undefined);
          if (prevVy > 0 && tank.vel.y <= 0) {
            mid.push(horiz(tank));
            console.log(`hop ${tank.hopChain} mid-air ${mid.at(-1)!.toFixed(2)}`);
            sampledMid = true;
          }
          prevVy = tank.vel.y;
          if (tank.grounded && j > 2) break;
        }
        break;
      }
    }
  }
  return { takeoff, mid };
}

function rising(values: number[]): boolean {
  if (values.length < 6) return false;
  for (let i = 1; i < values.length; i++) {
    if (values[i]! < values[i - 1]! + 0.4) return false;
  }
  return true;
}

function freshDrop(pitch: number): Tank {
  const tank = makeTank();
  tank.pos.set(0, tank.parkY + 2.2, 0);
  tank.vel.set(0, -6, 18);
  tank.grounded = false;
  tank.pitch = pitch;
  return tank;
}

function firstLandingFrame(pitch: number): number {
  const tank = freshDrop(pitch);
  for (let i = 0; i < 200; i++) {
    const was = tank.grounded;
    tank.simulate(DT, [], control(false), () => undefined);
    if (!was && tank.grounded) return i;
  }
  return -1;
}

function bufferedBefore(): number {
  const land = firstLandingFrame(0.9);
  const press = Math.max(0, land - 5);
  const tank = freshDrop(0.9);
  let hopped = false;
  const heldFor = Math.round(0.12 / DT);
  for (let i = 0; i < 200 && !hopped; i++) {
    const jump = i >= press && i <= press + heldFor;
    tank.simulate(DT, [], control(jump), () => {
      hopped = true;
    });
  }
  console.log(`buffered land=${land} press=${press} chain=${tank.hopChain} up=${upOf(tank).toFixed(2)} pitch=${tank.pitch.toFixed(2)} hopped=${hopped}`);
  return tank.hopChain;
}

function after50(): number {
  const tank = makeTank();
  tank.pos.set(0, tank.parkY, 0);
  tank.vel.set(0, 0, 18);
  tank.grounded = true;
  tank.simulate(DT, [], control(true), () => undefined);
  flyAndLand(tank, "after50");
  console.log(`after50 chain=${tank.hopChain}`);
  return tank.hopChain;
}

function after200(): number {
  const tank = makeTank();
  tank.pos.set(0, tank.parkY, 0);
  tank.vel.set(0, 0, 18);
  tank.grounded = true;
  tank.simulate(DT, [], control(true), () => undefined);
  flyAndLand(tank, "after200");
  console.log(`after200 chain=${tank.hopChain}`);
  return tank.hopChain;
}

function spamOnGround(): number {
  const tank = makeTank();
  tank.pos.set(0, tank.parkY, 0);
  tank.vel.set(0, 0, 10);
  tank.grounded = true;
  let groundedFor = 0;
  let maxChain = 0;
  for (let i = 0; i < 60 * 4; i++) {
    if (tank.grounded) groundedFor += DT;
    else groundedFor = 0;
    const jump = tank.grounded && groundedFor >= 0.2;
    tank.simulate(DT, [], control(jump), () => undefined);
    maxChain = Math.max(maxChain, tank.hopChain);
  }
  console.log(`spam maxChain=${maxChain} final=${tank.hopChain}`);
  return maxChain;
}

function driveTop(): number {
  const tank = makeTank();
  tank.pos.set(0, tank.parkY, 0);
  tank.vel.set(0, 0, 0);
  tank.grounded = true;
  for (let i = 0; i < 60 * 3; i++) tank.simulate(DT, [], control(false, 1), () => undefined);
  const speed = horiz(tank);
  console.log(`drive top ${speed.toFixed(2)} (cap ${38})`);
  return speed;
}

function noseDown(): number {
  const tank = makeTank();
  tank.pos.set(0, 6, 0);
  tank.vel.set(4, -8, 4);
  tank.grounded = false;
  tank.pitch = 1.15;
  let hot = 0;
  let seen = false;
  for (let i = 0; i < 100; i++) {
    tank.simulate(DT, [], control(false), () => undefined);
    if (!tank.grounded) continue;
    if (seen && Math.abs(tank.vel.y) > 1.2) hot++;
    seen = true;
  }
  console.log(`nose-down hot=${hot} up=${upOf(tank).toFixed(2)}`);
  return hot;
}

const drive = driveTop();
const hot = noseDown();
const pre = bufferedBefore();
const late = after200();
const coyote = after50();
const spam = spamOnGround();
const { takeoff, mid } = chainOfSix();

const midHolds = mid.length === takeoff.length && mid.every((m, i) => Math.abs(m - takeoff[i]!) < 0.8);
const ok = drive < 40 && drive > 30
  && hot === 0
  && pre === 1
  && coyote >= 1
  && late === 0
  && spam === 0
  && rising(takeoff)
  && midHolds;

console.log(takeoff.map((v) => v.toFixed(2)).join(" -> "));
console.log(mid.map((v) => v.toFixed(2)).join(" -> "));
console.log(ok ? "PASS" : "FAIL");
if (!ok) process.exit(1);
