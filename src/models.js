import {
  BoxGeometry,
  CanvasTexture,
  CircleGeometry,
  ConeGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  Group,
  IcosahedronGeometry,
  Color,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
} from 'three';
import { balance } from './config.js';

const geo = {
  body: new BoxGeometry(0.64, 0.42, 0.98),
  head: new BoxGeometry(0.5, 0.42, 0.46),
  ear: new ConeGeometry(0.11, 0.28, 4),
  leg: new BoxGeometry(0.16, 0.38, 0.16),
  tail: new BoxGeometry(0.12, 0.12, 0.28),
  stripe: new BoxGeometry(0.66, 0.08, 0.16),
  eye: new BoxGeometry(0.08, 0.1, 0.04),
  nose: new BoxGeometry(0.08, 0.06, 0.06),
  brow: new BoxGeometry(0.12, 0.04, 0.04),
  gunPistol: new BoxGeometry(0.1, 0.1, 0.32),
  gunSmg: new BoxGeometry(0.1, 0.12, 0.52),
  gunShot: new BoxGeometry(0.16, 0.14, 0.42),
  gunRifle: new BoxGeometry(0.08, 0.1, 0.78),
  blob: new CircleGeometry(0.46, 10),
};

function lambert(color) {
  return new MeshLambertMaterial({ color, flatShading: true });
}

function uniqueMaterials(root) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = o.userData.noShadow ? false : true;
    o.receiveShadow = !o.userData.noShadow;
    o.material = o.material.clone();
  });
}

function addMesh(parent, geometry, material, x, y, z) {
  const mesh = new Mesh(geometry, material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

export function createCat(variant) {
  const isPlayer = variant === 'player';
  const isBoss = variant === 'boss';
  const spec = isPlayer ? balance.player : isBoss ? balance.boss : balance.enemies[variant];
  const root = new Group();
  const fur = lambert(spec.color);
  const dark = lambert(spec.dark);
  const noseMat = lambert(isPlayer ? 0xf2c1b0 : 0x2a1214);

  const body = addMesh(root, geo.body, fur, 0, 0.58, 0);
  if (variant === 'tank') body.scale.set(1.25, 1.15, 1.2);
  if (variant === 'speedy') body.scale.set(0.85, 0.85, 1.15);

  const head = addMesh(root, geo.head, fur, 0, variant === 'speedy' ? 0.92 : 1.0, -0.46);
  const earL = addMesh(head, geo.ear, fur, -0.16, 0.28, 0);
  const earR = addMesh(head, geo.ear, fur, 0.16, 0.28, 0);
  earL.rotation.z = 0.15;
  earR.rotation.z = -0.15;

  const eyeMat = new MeshBasicMaterial({ color: spec.eye });
  const eyeL = addMesh(head, geo.eye, eyeMat, -0.12, 0.04, -0.24);
  const eyeR = addMesh(head, geo.eye, eyeMat, 0.12, 0.04, -0.24);
  eyeL.userData.eye = true;
  eyeR.userData.eye = true;
  addMesh(head, geo.nose, noseMat, 0, -0.08, -0.24);

  if (!isPlayer) {
    const brow = lambert(0x1a1012);
    const bL = addMesh(head, geo.brow, brow, -0.12, 0.12, -0.24);
    const bR = addMesh(head, geo.brow, brow, 0.12, 0.12, -0.24);
    bL.rotation.z = 0.5;
    bR.rotation.z = -0.5;
  }

  for (let i = 0; i < 3; i++) {
    addMesh(body, geo.stripe, dark, 0, 0.08, -0.28 + i * 0.28);
  }

  const legs = [];
  const hips = [
    [-0.2, 0.4, -0.28],
    [0.2, 0.4, -0.28],
    [-0.2, 0.4, 0.3],
    [0.2, 0.4, 0.3],
  ];
  for (const [x, y, z] of hips) {
    const pivot = new Group();
    pivot.position.set(x, y, z);
    const leg = addMesh(pivot, geo.leg, fur, 0, -0.16, 0);
    if (variant === 'speedy') leg.scale.y = 1.15;
    root.add(pivot);
    legs.push(pivot);
  }

  const tail = new Group();
  tail.position.set(0, 0.62, 0.48);
  addMesh(tail, geo.tail, fur, 0, 0.08, 0.16).rotation.x = -0.5;
  addMesh(tail, geo.tail, dark, 0, 0.22, 0.34).rotation.x = -0.9;
  root.add(tail);

  const guns = {};
  if (isPlayer) {
    const holster = new Group();
    holster.position.set(0.22, 0.62, -0.2);
    guns.pistol = addMesh(holster, geo.gunPistol, lambert(0x2c2a28), 0.16, 0.04, -0.22);
    guns.smg = addMesh(holster, geo.gunSmg, lambert(0x3a3e36), 0.16, 0.04, -0.28);
    guns.shotgun = addMesh(holster, geo.gunShot, lambert(0x6a4630), 0.18, 0.06, -0.2);
    guns.rifle = addMesh(holster, geo.gunRifle, lambert(0x3e342c), 0.14, 0.1, -0.42);
    for (const gun of Object.values(guns)) gun.scale.set(1.25, 1.25, 1.15);
    root.add(holster);
    root.userData.guns = guns;
    root.userData.setGun = (id) => {
      for (const key of Object.keys(guns)) guns[key].visible = key === id;
    };
    root.userData.setGun('pistol');
  }

  if (variant === 'shooter') {
    addMesh(root, geo.gunSmg, lambert(0x22262c), 0.32, 0.62, -0.35);
  }

  if (isBoss) {
    const horn = lambert(spec.accent);
    const hL = addMesh(head, geo.ear, horn, -0.18, 0.34, 0.02);
    const hR = addMesh(head, geo.ear, horn, 0.18, 0.34, 0.02);
    hL.rotation.z = 0.7;
    hR.rotation.z = -0.7;
    hL.scale.setScalar(1.4);
    hR.scale.setScalar(1.4);
    for (let i = 0; i < 5; i++) {
      const spike = addMesh(body, geo.ear, horn, 0, 0.28, -0.3 + i * 0.16);
      spike.scale.setScalar(0.7);
    }
  }

  const blob = new Mesh(geo.blob, new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.03;
  blob.userData.noShadow = true;
  blob.castShadow = false;
  blob.receiveShadow = false;
  root.add(blob);

  root.scale.setScalar(spec.scale || 1);
  uniqueMaterials(root);
  blob.material.opacity = 0.22;

  const flashMats = [];
  root.traverse((o) => {
    if (o.isMesh && o.material?.emissive && !o.userData.eye && o !== blob) flashMats.push(o.material);
  });

  root.userData.tick = (time, moving) => {
    const amp = moving ? 1 : 0.25;
    const swing = Math.sin(time * (moving ? 10 : 2.2)) * 0.55 * amp;
    legs[0].rotation.x = swing;
    legs[3].rotation.x = swing;
    legs[1].rotation.x = -swing;
    legs[2].rotation.x = -swing;
    tail.rotation.y = Math.sin(time * (moving ? 7 : 3)) * 0.35;
    body.position.y = 0.58 + Math.sin(time * 10) * (moving ? 0.035 : 0.01);
  };
  root.userData.flash = (amount) => {
    for (const m of flashMats) m.emissive.setRGB(amount, amount * 0.85, amount * 0.7);
  };

  return root;
}

export function createTree(rng, leafMat, trunkMat) {
  const root = new Group();
  const h = 1.8 + rng() * 2.4;
  const trunk = new Mesh(new CylinderGeometry(0.16 + rng() * 0.08, 0.26 + rng() * 0.1, h, 5), trunkMat);
  trunk.position.y = h / 2;
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  const leafH = 1.8 + rng() * 1.4;
  const leafR = 0.9 + rng() * 0.7;
  const leaves = new Mesh(new ConeGeometry(leafR, leafH, 6), leafMat);
  leaves.position.y = h + leafH * 0.32;
  leaves.castShadow = false;
  leaves.receiveShadow = true;
  const leaves2 = new Mesh(new ConeGeometry(leafR * 0.72, leafH * 0.75, 5), leafMat);
  leaves2.position.y = h + leafH * 0.72;
  leaves2.castShadow = false;
  root.add(trunk, leaves, leaves2);
  root.userData.leaves = [leaves, leaves2];
  root.userData.radius = 0.55 + rng() * 0.25;
  root.userData.sway = rng() * Math.PI * 2;
  return root;
}

export function createRock(rng, material) {
  const mesh = new Mesh(new DodecahedronGeometry(0.35 + rng() * 0.7, 0), material);
  mesh.scale.y = 0.7 + rng() * 0.3;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.rotation.y = rng() * 6;
  return mesh;
}

function barCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 16;
  const ctx = canvas.getContext('2d');
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  const mat = new SpriteMaterial({ map: tex, transparent: true, depthTest: true });
  const sprite = new Sprite(mat);
  sprite.scale.set(1.25, 0.16, 1);
  sprite.position.y = 1.7;
  sprite.visible = false;
  sprite.userData.noShadow = true;
  const api = {
    sprite,
    setRatio(r, color = '#d24b3f') {
      const ratio = Math.max(0, Math.min(1, r));
      ctx.clearRect(0, 0, 128, 16);
      ctx.fillStyle = 'rgba(20,12,8,0.7)';
      ctx.fillRect(0, 2, 128, 12);
      ctx.fillStyle = color;
      ctx.fillRect(2, 4, Math.max(0, 124 * ratio), 8);
      tex.needsUpdate = true;
      sprite.visible = ratio < 0.995 && ratio > 0;
    },
  };
  return api;
}

export function createStructure(kind) {
  const spec = balance.structures[kind];
  const root = new Group();
  const wood = lambert(spec.color);
  const dark = lambert(spec.dark);

  if (kind === 'block') {
    const body = addMesh(root, new BoxGeometry(1.7, 1.7, 1.7), wood, 0, 0.9, 0);
    addMesh(body, new BoxGeometry(1.45, 0.18, 1.45), dark, 0, 0.8, 0);
  } else if (kind === 'wall') {
    addMesh(root, new BoxGeometry(3.7, 1.9, 0.42), wood, 0, 1.05, 0);
    addMesh(root, new BoxGeometry(0.28, 2.2, 0.5), dark, -1.75, 1.1, 0);
    addMesh(root, new BoxGeometry(0.28, 2.2, 0.5), dark, 1.75, 1.1, 0);
  } else if (kind === 'pallet') {
    for (let i = 0; i < 4; i++) {
      addMesh(root, new BoxGeometry(1.7, 0.1, 0.28), wood, 0, 0.28, -0.66 + i * 0.44);
    }
    addMesh(root, new BoxGeometry(0.18, 0.22, 1.7), dark, -0.55, 0.12, 0);
    addMesh(root, new BoxGeometry(0.18, 0.22, 1.7), dark, 0.55, 0.12, 0);
  } else if (kind === 'ballista') {
    addMesh(root, new BoxGeometry(1.15, 0.14, 1.45), wood, 0, 0.32, 0.05);
    addMesh(root, new CylinderGeometry(0.22, 0.22, 0.12, 6), dark, -0.48, 0.22, 0.42).rotateZ(Math.PI / 2);
    addMesh(root, new CylinderGeometry(0.22, 0.22, 0.12, 6), dark, 0.48, 0.22, 0.42).rotateZ(Math.PI / 2);
    addMesh(root, new BoxGeometry(0.16, 0.85, 0.16), dark, -0.42, 0.85, -0.15);
    addMesh(root, new BoxGeometry(0.16, 0.85, 0.16), dark, 0.42, 0.85, -0.15);
    addMesh(root, new BoxGeometry(1.35, 0.1, 0.12), wood, 0, 1.28, -0.15);
    const limbL = addMesh(root, new BoxGeometry(0.1, 0.62, 0.1), wood, -0.72, 1.22, -0.15);
    const limbR = addMesh(root, new BoxGeometry(0.1, 0.62, 0.1), wood, 0.72, 1.22, -0.15);
    limbL.rotation.z = 0.55;
    limbR.rotation.z = -0.55;
    addMesh(root, new BoxGeometry(0.04, 0.04, 0.7), dark, 0, 1.05, -0.42);
  } else if (kind === 'catapult') {
    addMesh(root, new BoxGeometry(1.3, 0.18, 1.0), wood, 0, 0.35, 0);
    addMesh(root, new BoxGeometry(0.12, 0.9, 0.12), dark, -0.45, 0.8, 0.2);
    addMesh(root, new BoxGeometry(0.12, 0.9, 0.12), dark, 0.45, 0.8, 0.2);
    const arm = new Group();
    arm.position.set(0, 0.85, 0.15);
    arm.rotation.x = -0.45;
    addMesh(arm, new BoxGeometry(0.14, 0.14, 1.15), wood, 0, 0, -0.4);
    addMesh(arm, new BoxGeometry(0.32, 0.2, 0.32), dark, 0, 0.05, -0.9);
    root.add(arm);
    root.userData.arm = arm;
  } else if (kind === 'dome') {
    const r = spec.radius;
    const shell = new Mesh(
      new IcosahedronGeometry(r, 1),
      new MeshLambertMaterial({
        color: spec.color,
        transparent: true,
        opacity: 0.22,
        flatShading: true,
        depthWrite: false,
      }),
    );
    shell.userData.dome = true;
    const wire = new Mesh(
      new IcosahedronGeometry(r * 1.01, 1),
      new MeshBasicMaterial({
        color: spec.dark,
        wireframe: true,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
      }),
    );
    shell.castShadow = false;
    wire.castShadow = false;
    root.add(shell, wire);
  }

  const bar = barCanvas();
  if (kind === 'dome') bar.sprite.position.y = spec.radius + 0.6;
  else bar.sprite.position.y = spec.height + 0.45;
  root.add(bar.sprite);

  root.traverse((o) => {
    if (!o.isMesh || o.userData.dome) return;
    if (!o.material.transparent) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });

  return { group: root, bar };
}

const HURT = new Color(0.45, 0.1, 0.07);

export function paintStructure(group, ratio) {
  const hurt = 1 - ratio;
  group.traverse((o) => {
    if (!o.isMesh || !o.material?.color || o.material.wireframe) return;
    if (!o.material.userData.base) o.material.userData.base = o.material.color.clone();
    o.material.color.copy(o.material.userData.base).lerp(HURT, hurt * 0.75);
    if (o.userData.dome) o.material.opacity = 0.16 + hurt * 0.22;
  });
}

export function createViewmodel() {
  const root = new Group();
  const fur = lambert(balance.player.color);
  const dark = lambert(balance.player.dark);
  const pad = lambert(0xf3c2ae);
  const metal = lambert(0x2a2926);
  const wood = lambert(0x6a4630);
  const steel = lambert(0x3e342c);

  const armR = addMesh(root, new BoxGeometry(0.07, 0.2, 0.08), fur, 0.24, -0.42, -0.55);
  armR.rotation.z = 0.55;
  armR.rotation.x = 0.5;
  const armL = addMesh(root, new BoxGeometry(0.065, 0.18, 0.07), fur, -0.12, -0.44, -0.7);
  armL.rotation.z = -0.4;
  armL.rotation.x = 0.65;

  const right = new Group();
  right.position.set(0.16, -0.3, -0.62);
  const rightPaw = addMesh(right, new BoxGeometry(0.13, 0.06, 0.12), fur, 0, 0, 0);
  addMesh(rightPaw, new BoxGeometry(0.1, 0.02, 0.08), pad, 0, -0.035, 0.01);
  for (let i = 0; i < 3; i++) {
    addMesh(right, new BoxGeometry(0.03, 0.035, 0.045), fur, -0.035 + i * 0.035, 0.015, -0.07);
  }
  root.add(right);

  const left = new Group();
  left.position.set(-0.02, -0.32, -0.78);
  const leftPaw = addMesh(left, new BoxGeometry(0.12, 0.055, 0.1), fur, 0, 0, 0);
  addMesh(leftPaw, new BoxGeometry(0.09, 0.018, 0.07), pad, 0, -0.032, 0);
  for (let i = 0; i < 3; i++) {
    addMesh(left, new BoxGeometry(0.028, 0.03, 0.04), fur, -0.03 + i * 0.03, 0.012, -0.06);
  }
  root.add(left);

  const guns = new Group();
  guns.position.set(0.1, -0.27, -0.68);
  const pistol = new Group();
  addMesh(pistol, new BoxGeometry(0.045, 0.055, 0.16), metal, 0, 0.03, -0.02);
  addMesh(pistol, new BoxGeometry(0.02, 0.02, 0.14), dark, 0, 0.06, -0.12);
  addMesh(pistol, new BoxGeometry(0.04, 0.09, 0.05), dark, 0, -0.04, 0.05);
  guns.add(pistol);

  const smg = new Group();
  addMesh(smg, new BoxGeometry(0.04, 0.05, 0.28), metal, 0, 0.03, -0.08);
  addMesh(smg, new BoxGeometry(0.018, 0.02, 0.12), steel, 0.03, 0.045, -0.16);
  addMesh(smg, new BoxGeometry(0.035, 0.1, 0.045), dark, 0, -0.045, 0.04);
  guns.add(smg);

  const shotgun = new Group();
  addMesh(shotgun, new BoxGeometry(0.06, 0.05, 0.14), wood, 0, 0.01, 0.06);
  addMesh(shotgun, new BoxGeometry(0.055, 0.04, 0.26), metal, 0, 0.025, -0.12);
  addMesh(shotgun, new BoxGeometry(0.035, 0.08, 0.045), dark, 0, -0.045, 0.08);
  guns.add(shotgun);

  const rifle = new Group();
  addMesh(rifle, new BoxGeometry(0.04, 0.04, 0.18), wood, 0, 0.01, 0.08);
  addMesh(rifle, new BoxGeometry(0.025, 0.03, 0.42), steel, 0, 0.035, -0.14);
  addMesh(rifle, new BoxGeometry(0.028, 0.09, 0.04), dark, 0, -0.04, 0.07);
  guns.add(rifle);

  root.add(guns);
  const byId = { pistol, smg, shotgun, rifle };
  root.userData.setGun = (id) => {
    for (const [key, gun] of Object.entries(byId)) gun.visible = key === id;
  };
  root.userData.setGun('pistol');
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = false;
    o.receiveShadow = false;
    o.frustumCulled = false;
  });
  root.frustumCulled = false;
  return root;
}

export function createGroundTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const g = canvas.getContext('2d');
  g.fillStyle = '#3c7644';
  g.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 220; i++) {
    g.fillStyle = i % 3 === 0 ? '#2d5e36' : i % 3 === 1 ? '#4d8b55' : '#356b40';
    g.beginPath();
    const rx = 18 + Math.random() * 70;
    const ry = 12 + Math.random() * 36;
    g.ellipse(Math.random() * 1024, Math.random() * 1024, rx, ry, Math.random() * 6, 0, Math.PI * 2);
    g.fill();
  }
  const glow = g.createRadialGradient(512, 512, 30, 512, 512, 230);
  glow.addColorStop(0, 'rgba(214, 196, 126, 0.55)');
  glow.addColorStop(1, 'rgba(214, 196, 126, 0)');
  g.fillStyle = glow;
  g.beginPath();
  g.arc(512, 512, 240, 0, Math.PI * 2);
  g.fill();
  for (let i = 0; i < 500; i++) {
    g.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.06)';
    g.fillRect(Math.random() * 1024, Math.random() * 1024, 2, 2);
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

export function createSign() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const g = canvas.getContext('2d');
  g.fillStyle = '#d7b27a';
  g.fillRect(0, 0, 256, 128);
  g.strokeStyle = '#5a3b22';
  g.lineWidth = 10;
  g.strokeRect(8, 8, 240, 112);
  g.fillStyle = '#3a2415';
  g.font = '700 40px Georgia';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('HOLD FAST', 128, 66);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  const root = new Group();
  const board = new Mesh(new BoxGeometry(1.7, 0.85, 0.08), new MeshLambertMaterial({ map: tex }));
  board.position.y = 1.35;
  const postMat = lambert(0x6b4428);
  const pL = new Mesh(new CylinderGeometry(0.06, 0.07, 1.4, 5), postMat);
  const pR = pL.clone();
  pL.position.set(-0.62, 0.7, 0);
  pR.position.set(0.62, 0.7, 0);
  board.castShadow = true;
  pL.castShadow = true;
  pR.castShadow = true;
  root.add(board, pL, pR);
  return root;
}

export { barCanvas };
