/**
 * Standard FPS signs, driven through the real player and camera.
 * Positive movementX must turn the view right and increase yaw.
 * Positive movementY (mouse down) must look down.
 * W/S/A/D must move along / against the camera look and its right vector.
 */
import { PerspectiveCamera, Plane, Raycaster, Scene, Vector2, Vector3 } from 'three';
import { balance } from '../src/config.js';
import { Player } from '../src/player.js';

globalThis.document = { pointerLockElement: {} };

let failed = 0;
function assert(cond, msg) {
  if (!cond) {
    failed += 1;
    console.error('FAIL', msg);
  } else {
    console.log('PASS', msg);
  }
}

function harness() {
  const input = {
    lookX: 0,
    lookY: 0,
    mouseDown: false,
    down: new Set(),
    key(code) { return this.down.has(code); },
    keyPressed() { return false; },
  };
  const camera = new PerspectiveCamera(balance.camera.fov, 1, 0.05, 180);
  const shots = [];
  const game = {
    input,
    scene: new Scene(),
    camera,
    launch: {},
    state: 'play',
    world: { blocked: () => false },
    structures: { blocks: () => null },
    projectiles: { spawn: (shot) => shots.push(shot) },
    audio: { shoot() {}, tone() {} },
    effects: { burst() {} },
    ndc: new Vector2(0, 0),
    shots,
  };
  const player = new Player(game);
  return { input, camera, player, game };
}

function look(camera) {
  return camera.getWorldDirection(new Vector3());
}

function flatLook(camera) {
  const dir = look(camera);
  const flat = new Vector3(dir.x, 0, dir.z);
  return flat.normalize();
}

function flatRight(camera) {
  const fwd = flatLook(camera);
  return new Vector3(-fwd.z, 0, fwd.x);
}

function move(player, input, code, dt = 0.2) {
  const start = player.pos.clone();
  input.down.add(code);
  player.update(dt, 0);
  input.down.delete(code);
  return player.pos.clone().sub(start);
}

const { input, camera, player } = harness();
player.update(0.016, 0);

const w = move(player, input, 'KeyW');
assert(w.dot(flatLook(camera)) > 0.4, `W moves toward the crosshair (dot ${w.dot(flatLook(camera)).toFixed(3)})`);
assert(Math.abs(w.dot(flatRight(camera))) < 0.08, 'W does not strafe');

const s = move(player, input, 'KeyS');
assert(s.dot(flatLook(camera)) < -0.4, `S moves backward (dot ${s.dot(flatLook(camera)).toFixed(3)})`);

const d = move(player, input, 'KeyD');
assert(d.dot(flatRight(camera)) > 0.4, `D strafes right (dot ${d.dot(flatRight(camera)).toFixed(3)})`);
assert(Math.abs(d.dot(flatLook(camera))) < 0.08, 'D does not walk forward');

const a = move(player, input, 'KeyA');
assert(a.dot(flatRight(camera)) < -0.4, `A strafes left (dot ${a.dot(flatRight(camera)).toFixed(3)})`);

player.pos.set(0, 0, 0);
player.yaw = 2.2;
player.pitch = 0.35;
const turned = move(player, input, 'KeyW');
assert(turned.dot(flatLook(camera)) > 0.4, `W still follows the crosshair after turning (dot ${turned.dot(flatLook(camera)).toFixed(3)})`);
const turnedD = move(player, input, 'KeyD');
assert(turnedD.dot(flatRight(camera)) > 0.4, `D still strafes right after turning (dot ${turnedD.dot(flatRight(camera)).toFixed(3)})`);

player.yaw = 0.4;
player.pitch = 0;
player.update(0.016, 1);
const rightBefore = flatRight(camera);
const yawBefore = player.yaw;
input.lookX = 120;
player.update(0.016, 2);
input.lookX = 0;
assert(player.yaw > yawBefore, 'positive movementX increases yaw');
assert(flatLook(camera).dot(rightBefore) > 0.05, 'positive movementX turns the view right');

const leftBefore = flatRight(camera);
input.lookX = -120;
player.update(0.016, 3);
input.lookX = 0;
assert(flatLook(camera).dot(leftBefore) < -0.05, 'negative movementX turns the view left');

const downBefore = look(camera).y;
input.lookY = 120;
player.update(0.016, 4);
input.lookY = 0;
assert(look(camera).y < downBefore - 0.02, 'positive movementY (mouse down) looks down');

const upBefore = look(camera).y;
input.lookY = -120;
player.update(0.016, 5);
input.lookY = 0;
assert(look(camera).y > upBefore + 0.02, 'negative movementY (mouse up) looks up');

player.pitch = 0.55;
player.yaw = 1.1;
player.pos.set(3, 0, -2);
player.updateCamera();
const raycaster = new Raycaster();
const groundHit = new Vector3();
raycaster.setFromCamera(new Vector2(0, 0), camera);
const hitGround = raycaster.ray.intersectPlane(new Plane(new Vector3(0, 1, 0), 0), groundHit);
assert(hitGround, 'crosshair ray meets the ground when looking down');
if (hitGround) {
  const dx = groundHit.x - player.pos.x;
  const dz = groundHit.z - player.pos.z;
  const aim = flatLook(camera);
  assert(dx * aim.x + dz * aim.z > 0, 'build placement ray lands in front of the crosshair');
}

const aimDir = look(camera);
player.shoot(balance.weapons.pistol);
const shot = player.game.shots.at(-1);
const shotDot = shot.vel.clone().normalize().dot(aimDir);
assert(shotDot > 0.95, `shot travels along the crosshair (dot ${shotDot.toFixed(3)})`);

console.log(failed === 0 ? 'controls ok' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
