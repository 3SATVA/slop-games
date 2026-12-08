import {
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  RepeatWrapping,
  RingGeometry,
  SRGBColorSpace,
  type Material,
  type WebGLRenderer,
} from "three";
import { Group, Quaternion, Vector3 } from "three";
import { makeCollider, setBox, type Collider } from "./collision.ts";
import { makeRampPatch, rampCenterY, type RampPatch } from "./ground.ts";
import type { MapId } from "./maps.ts";
import { TUNE } from "./tune.ts";

export type PlatformSpot = { x: number; y: number; z: number };

export type Arena = {
  id: MapId;
  group: Group;
  colliders: Collider[];
  ramps: RampPatch[];
  platform: PlatformSpot;
  /** Raised decks the ramps climb onto. `y` is the top, sitting on the ground. */
  decks: PlatformSpot[];
  spawnX: number;
  spawnZ: number;
};

const UP = new Vector3(0, 1, 0);
const AXIS_X = new Vector3(1, 0, 0);

export function createArena(renderer: WebGLRenderer): Arena {
  const group = new Group();
  group.name = "arena";
  const colliders: Collider[] = [];
  const ramps: RampPatch[] = [];
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  const groundTex = makeGroundTexture();
  groundTex.anisotropy = maxAniso;
  groundTex.wrapS = RepeatWrapping;
  groundTex.wrapT = RepeatWrapping;
  // 1024 / 64 = 16 m per tile, same texel density as the old 256 m pad.
  groundTex.repeat.set(64, 64);
  const ground = new Mesh(
    new BoxGeometry(1024, 0.4, 1024),
    new MeshStandardMaterial({ map: groundTex, roughness: 0.96, metalness: 0 }),
  );
  ground.position.y = -0.2;
  ground.receiveShadow = true;
  group.add(ground);

  addPaint(group);

  const wallMat = solidMat(0x6a7682, 0.86, 0.05);
  const bumperMat = solidMat(0x8a939c, 0.7, 0.12);
  const S = 360;
  const wallH = 3.15;
  const T = 2;
  addBox(group, colliders, {
    w: S * 2 + T, h: wallH, d: T, x: 0, y: wallH / 2, z: -S, mat: wallMat, restitution: 0.42,
  });
  addBox(group, colliders, {
    w: S * 2 + T, h: wallH, d: T, x: 0, y: wallH / 2, z: S, mat: wallMat, restitution: 0.42,
  });
  addBox(group, colliders, {
    w: T, h: wallH, d: S * 2 - T, x: -S, y: wallH / 2, z: 0, mat: wallMat, restitution: 0.42,
  });
  addBox(group, colliders, {
    w: T, h: wallH, d: S * 2 - T, x: S, y: wallH / 2, z: 0, mat: wallMat, restitution: 0.42,
  });

  const hazard = makeHazardTexture();
  hazard.anisotropy = maxAniso;
  const rampMat = new MeshStandardMaterial({
    map: hazard,
    roughness: 0.72,
    metalness: 0.08,
  });

  // Two short jump lines keep their old spacing. Everything else is spread across the pad.
  addRamp(group, ramps, rampMat, -20, -130, 0, 26, 14, 15);
  addRamp(group, ramps, rampMat, 10, -148, 0.35, 12, 8, 20);
  addRamp(group, ramps, rampMat, 70, 90, 0, 18, 12, 22);
  addRamp(group, ramps, rampMat, 70, 132, 0, 20, 12, 18);

  const platformY = 2.55;
  const platform: PlatformSpot = { x: -180, y: platformY, z: 220 };
  addBox(group, colliders, {
    w: 16, h: 0.7, d: 16, x: platform.x, y: platformY - 0.35, z: platform.z,
    mat: solidMat(0x4e5966, 0.8, 0.08), restitution: 0.12,
  });
  // Crown sits on the south edge at the slab's top, so the ramp does not end short or high.
  const padAngle = 10.2;
  const padLength = platformY / Math.sin((padAngle * Math.PI) / 180);
  const padFaceZ = platform.z - 8;
  addRamp(group, ramps, rampMat, platform.x, padFaceZ - crownLocalZ(padLength, padAngle), 0, padLength, 12, padAngle, 3.2);
  const padCol = colliders[colliders.length - 1]!;
  padCol.h.z -= 1.5;
  padCol.c.z += 1.5;

  addBox(group, colliders, {
    w: 2.2, h: 8, d: 16, x: 120, y: 4, z: 16, yaw: 0.42,
    mat: bumperMat, restitution: 0.82,
  });
  addBox(group, colliders, {
    w: 14, h: 1.25, d: 1.3, x: 150, y: 0.625, z: -140,
    mat: solidMat(0x7d6a52, 0.8, 0.04), restitution: 0.35,
  });

  const crates: Array<[number, number, number, number]> = [
    [60, 1.6, 90, 3.2],
    [63.2, 4.15, 92.4, 1.7],
    [-30, 1.1, 150, 2.2],
    [220, 2, -160, 4],
    [206, 1.15, -150, 2.3],
    [-260, 1.3, 80, 2.6],
    [10, 1, 200, 2],
    [-90, 0.8, 30, 1.6],
    [-140, 1.4, -220, 2.8],
    [-134, 3.5, -218, 1.4],
  ];
  const crateColors = [0xc4542c, 0x3c7ea6, 0xd2a63a, 0x5f8f55, 0xb5654a, 0x3f6f86];
  crates.forEach(([x, y, z, size], i) => {
    const tex = makePanelTexture(crateColors[i % crateColors.length]!);
    tex.anisotropy = maxAniso;
    const mat = new MeshStandardMaterial({ map: tex, roughness: 0.68, metalness: 0.06 });
    addBox(group, colliders, {
      w: size, h: size, d: size, x, y, z, mat, restitution: 0.86,
    });
  });

  addBox(group, colliders, {
    w: 1.5, h: 7, d: 1.5, x: -110, y: 3.5, z: 100,
    mat: solidMat(0x5c6770, 0.6, 0.2), restitution: 0.8,
  });
  addBox(group, colliders, {
    w: 1.7, h: 6, d: 1.7, x: 180, y: 3, z: 190,
    mat: solidMat(0x5c6770, 0.6, 0.2), restitution: 0.8,
  });

  addMarkers(group);

  return {
    id: "grounds",
    group,
    colliders,
    ramps,
    platform,
    decks: [platform],
    spawnX: TUNE.spawnX,
    spawnZ: TUNE.spawnZ,
  };
}

/** Closed test box. Outer walls are metal. Interior cover is ordinary. */
export function createMetalArena(renderer: WebGLRenderer): Arena {
  const group = new Group();
  group.name = "metal-arena";
  const colliders: Collider[] = [];
  const ramps: RampPatch[] = [];
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  const groundTex = makeGroundTexture();
  groundTex.anisotropy = maxAniso;
  groundTex.wrapS = RepeatWrapping;
  groundTex.wrapT = RepeatWrapping;
  groundTex.repeat.set(18, 18);
  const floor = new Mesh(
    new BoxGeometry(230, 0.4, 230),
    new MeshStandardMaterial({ map: groundTex, roughness: 0.96, metalness: 0.02 }),
  );
  floor.position.y = -0.2;
  floor.receiveShadow = true;
  group.add(floor);

  const half = 99;
  const thick = 1.8;
  const wallH = 16;
  const metal = metalMat();
  const span = half * 2 + thick * 2;
  addBox(group, colliders, {
    w: span, h: wallH, d: thick, x: 0, y: wallH / 2, z: -(half + thick / 2),
    mat: metal, restitution: 0.05, tag: "metal",
  });
  addBox(group, colliders, {
    w: span, h: wallH, d: thick, x: 0, y: wallH / 2, z: half + thick / 2,
    mat: metal, restitution: 0.05, tag: "metal",
  });
  addBox(group, colliders, {
    w: thick, h: wallH, d: span, x: -(half + thick / 2), y: wallH / 2, z: 0,
    mat: metal, restitution: 0.05, tag: "metal",
  });
  addBox(group, colliders, {
    w: thick, h: wallH, d: span, x: half + thick / 2, y: wallH / 2, z: 0,
    mat: metal, restitution: 0.05, tag: "metal",
  });

  const hazard = makeHazardTexture();
  hazard.anisotropy = maxAniso;
  const rampMat = new MeshStandardMaterial({ map: hazard, roughness: 0.72, metalness: 0.08 });
  const deckMat = solidMat(0x4a5560, 0.88, 0.04);
  const coverMat = coverMatte();

  const decks = [
    addDeck(group, colliders, ramps, rampMat, deckMat, 0, 44, 0, 24, 20, 4.4),
    addDeck(group, colliders, ramps, rampMat, deckMat, -50, -6, -Math.PI / 2, 20, 18, 3.6),
    addDeck(group, colliders, ramps, rampMat, deckMat, 50, 12, Math.PI / 2, 20, 20, 4.8),
    addDeck(group, colliders, ramps, rampMat, deckMat, 18, -58, Math.PI, 18, 16, 3.4),
    addDeck(group, colliders, ramps, rampMat, deckMat, -42, 62, 0, 18, 16, 5),
  ];

  const covers: Array<[number, number, number, number, number, number]> = [
    [-44, -38, 1.4, 4, 16, 0.15],
    [70, -75, 16, 4.4, 1.3, 0],
    [-11, 6, 1.3, 5, 14, 0.4],
    [33, 50, 14, 3.6, 1.3, 0],
    [-60, 38, 1.3, 5.2, 16, 0.2],
    [66, -44, 1.3, 4, 18, -0.1],
    [6, -62, 18, 3.4, 1.3, 0],
    [-28, 62, 16, 4.2, 1.3, 0.3],
    [78, 22, 1.3, 4.8, 14, 0],
    [-78, -22, 14, 3.6, 1.3, 0],
    [42, -8, 1.3, 4.6, 12, 0.25],
    [-48, -62, 12, 3.8, 1.3, 0],
    [8, 78, 1.3, 5, 14, -0.2],
    [-70, 8, 14, 4, 1.3, 0.1],
    [48, 68, 12, 3.5, 1.3, 0],
  ];
  for (const [x, z, w, h, d, yaw] of covers) {
    addBox(group, colliders, {
      w, h, d, x, y: h / 2, z, yaw, mat: coverMat, restitution: 0.2, tag: "world",
    });
  }

  return {
    id: "metal",
    group,
    colliders,
    ramps,
    platform: decks[0]!,
    decks,
    spawnX: 0,
    spawnZ: -78,
  };
}

function addPaint(group: Group): void {
  const paint = new MeshBasicMaterial({
    color: 0xe7e1d4,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const ringMat = new MeshBasicMaterial({
    color: 0xe2b15a,
    side: DoubleSide,
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  for (const radius of [32, 64]) {
    const ring = new Mesh(new RingGeometry(radius, radius + 0.16, 72), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.035;
    ring.receiveShadow = false;
    group.add(ring);
  }
  const ns = new Mesh(new BoxGeometry(0.16, 0.02, 80), paint);
  ns.position.set(0, 0.03, 0);
  const ew = new Mesh(new BoxGeometry(80, 0.02, 0.16), paint);
  ew.position.set(0, 0.03, 0);
  const start = new Mesh(new BoxGeometry(10, 0.02, 0.28), paint);
  start.position.set(0, 0.03, -152);
  group.add(ns, ew, start);
}

function addMarkers(group: Group): void {
  const poleMat = new MeshStandardMaterial({ color: 0x2c3238, roughness: 0.5, metalness: 0.4 });
  const capMat = new MeshBasicMaterial({ color: 0xf0b429 });
  const spots = [
    [-80, -80],
    [80, -80],
    [-80, 96],
    [88, 96],
    [0, 248],
    [-280, -160],
  ];
  for (const [x, z] of spots) {
    const pole = new Mesh(new CylinderGeometry(0.08, 0.1, 5.2, 8), poleMat);
    pole.position.set(x!, 2.6, z!);
    pole.castShadow = true;
    const cap = new Mesh(new CylinderGeometry(0.16, 0.16, 0.18, 8), capMat);
    cap.position.set(x!, 5.25, z!);
    group.add(pole, cap);
  }
}

type BoxOpts = {
  w: number;
  h: number;
  d: number;
  x: number;
  y: number;
  z: number;
  yaw?: number;
  pitch?: number;
  mat: Material;
  restitution: number;
  sit?: number;
  /** "metal" ricochets shells. Anything else stops them. */
  tag?: string;
};

function addBox(group: Group, colliders: Collider[], opts: BoxOpts): Mesh {
  const mesh = new Mesh(new BoxGeometry(opts.w, opts.h, opts.d), opts.mat);
  const half = new Vector3(opts.w / 2, opts.h / 2, opts.d / 2);
  const q = new Quaternion().setFromAxisAngle(UP, opts.yaw ?? 0);
  if (opts.pitch) {
    q.multiply(new Quaternion().setFromAxisAngle(AXIS_X, opts.pitch));
  }
  mesh.quaternion.copy(q);
  mesh.position.set(opts.x, opts.y, opts.z);
  if (opts.sit !== undefined) {
    mesh.position.y += opts.sit - minCornerY(mesh.position, half, q);
  }
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  const col = makeCollider();
  setBox(col, mesh.position, half, mesh.quaternion, opts.restitution, opts.tag ?? "world");
  colliders.push(col);
  return mesh;
}

const RAMP_THICK = 1.05;

function crownLocalZ(length: number, angleDeg: number): number {
  const a = (angleDeg * Math.PI) / 180;
  const shift = -(RAMP_THICK / 2) * Math.sin(a);
  const run = (length / 2) * Math.cos(a);
  return shift + run;
}

/** A plinth from the floor up to `top`, with a ramp climbing onto the near edge. */
function addDeck(
  group: Group,
  colliders: Collider[],
  ramps: RampPatch[],
  rampMat: Material,
  deckMat: Material,
  x: number,
  z: number,
  yaw: number,
  width: number,
  depth: number,
  top: number,
): PlatformSpot {
  addBox(group, colliders, {
    w: width, h: top, d: depth, x, y: top / 2, z,
    mat: deckMat, restitution: 0.12, tag: "world",
  });
  const sx = Math.sin(yaw);
  const cz = Math.cos(yaw);
  const along = Math.abs(cz) >= Math.abs(sx) ? depth : width;
  const faceSpan = Math.abs(cz) >= Math.abs(sx) ? width : depth;
  const faceX = x - sx * (along / 2);
  const faceZ = z - cz * (along / 2);
  const angle = 16;
  const length = top / Math.sin((angle * Math.PI) / 180);
  const z1 = crownLocalZ(length, angle);
  addRamp(
    group, ramps, rampMat,
    faceX - sx * z1,
    faceZ - cz * z1,
    yaw,
    length,
    Math.min(faceSpan - 1, 12),
    angle,
    3.2,
  );
  const deckCol = colliders[colliders.length - 1]!;
  const climb = Math.abs(cz) >= Math.abs(sx) ? "z" : "x";
  if (climb === "z") {
    deckCol.h.z -= 1.5;
    deckCol.c.z += cz >= 0 ? 1.5 : -1.5;
  } else {
    deckCol.h.x -= 1.5;
    deckCol.c.x += sx >= 0 ? 1.5 : -1.5;
  }
  return { x, y: top, z };
}

function metalMat(): MeshStandardMaterial {
  const cached = matCache.get("metal-wall");
  if (cached) return cached;
  const mat = new MeshStandardMaterial({
    color: 0xc5d2e0,
    roughness: 0.18,
    metalness: 0.96,
    envMapIntensity: 1.2,
  });
  matCache.set("metal-wall", mat);
  return mat;
}

function coverMatte(): MeshStandardMaterial {
  const cached = matCache.get("cover-wall");
  if (cached) return cached;
  const mat = new MeshStandardMaterial({
    map: makeCoverTexture(),
    roughness: 0.94,
    metalness: 0.02,
  });
  matCache.set("cover-wall", mat);
  return mat;
}

function addRamp(
  group: Group,
  ramps: RampPatch[],
  mat: Material,
  x: number,
  z: number,
  yaw: number,
  length: number,
  width: number,
  angleDeg: number,
  flatLead = 0,
): void {
  const mesh = new Mesh(new BoxGeometry(width, 1.05, length), mat);
  const q = new Quaternion().setFromAxisAngle(UP, yaw);
  q.multiply(new Quaternion().setFromAxisAngle(AXIS_X, (-angleDeg * Math.PI) / 180));
  mesh.quaternion.copy(q);
  mesh.position.set(x, rampCenterY(length, angleDeg), z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  const patch = makeRampPatch(x, z, yaw, length, width, angleDeg);
  if (flatLead > 0) patch.flatTo = patch.z1 + flatLead;
  ramps.push(patch);
}

function minCornerY(pos: Vector3, half: Vector3, q: Quaternion): number {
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
  return min;
}

const matCache = new Map<string, MeshStandardMaterial>();

function solidMat(color: number, roughness: number, metalness: number): MeshStandardMaterial {
  const key = `${color}-${roughness}-${metalness}`;
  const cached = matCache.get(key);
  if (cached) return cached;
  const mat = new MeshStandardMaterial({ color, roughness, metalness });
  matCache.set(key, mat);
  return mat;
}

function makeGroundTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 1024;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("No 2D context");
  g.fillStyle = "#313844";
  g.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 3500; i++) {
    const v = 46 + Math.random() * 28;
    g.fillStyle = `rgba(${v}, ${v + 6}, ${v + 10}, 0.13)`;
    g.fillRect(Math.random() * 1024, Math.random() * 1024, 2, 2);
  }
  g.strokeStyle = "rgba(198, 208, 220, 0.16)";
  g.lineWidth = 2;
  for (let i = 0; i <= 1024; i += 256) {
    g.beginPath();
    g.moveTo(i + 0.5, 0);
    g.lineTo(i + 0.5, 1024);
    g.stroke();
    g.beginPath();
    g.moveTo(0, i + 0.5);
    g.lineTo(1024, i + 0.5);
    g.stroke();
  }
  g.strokeStyle = "rgba(214, 168, 74, 0.55)";
  g.lineWidth = 6;
  g.strokeRect(3, 3, 1018, 1018);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function makeHazardTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("No 2D context");
  g.fillStyle = "#c47b32";
  g.fillRect(0, 0, 256, 256);
  g.save();
  g.translate(128, 128);
  g.rotate(-Math.PI / 4);
  g.fillStyle = "#1b1916";
  for (let x = -320; x < 320; x += 40) g.fillRect(x, -320, 16, 640);
  g.restore();
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  return tex;
}

function makeCoverTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 256;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("No 2D context");
  g.fillStyle = "#6a5a48";
  g.fillRect(0, 0, 128, 256);
  g.fillStyle = "#3c342c";
  for (let y = 16; y < 256; y += 32) g.fillRect(0, y, 128, 3);
  g.fillStyle = "#c4552a";
  g.fillRect(0, 0, 128, 18);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function makePanelTexture(color: number): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("No 2D context");
  const hex = `#${new Color(color).getHexString()}`;
  g.fillStyle = hex;
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = "rgba(0,0,0,0.38)";
  g.lineWidth = 8;
  g.strokeRect(8, 8, 112, 112);
  g.strokeStyle = "rgba(255,255,255,0.2)";
  g.lineWidth = 2;
  g.strokeRect(16, 16, 96, 96);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}
