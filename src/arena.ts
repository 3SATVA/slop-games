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

export type PlatformSpot = { x: number; y: number; z: number };

export type Arena = {
  group: Group;
  colliders: Collider[];
  platform: PlatformSpot;
};

const UP = new Vector3(0, 1, 0);
const AXIS_X = new Vector3(1, 0, 0);

export function createArena(renderer: WebGLRenderer): Arena {
  const group = new Group();
  group.name = "arena";
  const colliders: Collider[] = [];
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  const groundTex = makeGroundTexture();
  groundTex.anisotropy = maxAniso;
  groundTex.wrapS = RepeatWrapping;
  groundTex.wrapT = RepeatWrapping;
  groundTex.repeat.set(16, 16);
  const ground = new Mesh(
    new BoxGeometry(256, 0.4, 256),
    new MeshStandardMaterial({ map: groundTex, roughness: 0.96, metalness: 0 }),
  );
  ground.position.y = -0.2;
  ground.receiveShadow = true;
  group.add(ground);

  addPaint(group);

  const wallMat = solidMat(0x6a7682, 0.86, 0.05);
  const bumperMat = solidMat(0x8a939c, 0.7, 0.12);
  const S = 90;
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

  addRamp(group, colliders, rampMat, -46, -8, 0, 26, 14, 15);
  addRamp(group, colliders, rampMat, 10, 64, Math.PI, 18, 12, 22);
  addRamp(group, colliders, rampMat, 64, 18, -Math.PI / 2, 20, 12, 18);
  addRamp(group, colliders, rampMat, -16, -22, 0.35, 12, 8, 20);

  const platformY = 2.55;
  const platform: PlatformSpot = { x: -42, y: platformY, z: 50 };
  addBox(group, colliders, {
    w: 16, h: 0.7, d: 16, x: platform.x, y: platformY - 0.35, z: platform.z,
    mat: solidMat(0x4e5966, 0.8, 0.08), restitution: 0.12,
  });
  addRamp(group, colliders, rampMat, platform.x, 34, 0, 16, 12, 10.2);

  addBox(group, colliders, {
    w: 2.2, h: 8, d: 16, x: 26, y: 4, z: 4, yaw: 0.42,
    mat: bumperMat, restitution: 0.82,
  });
  addBox(group, colliders, {
    w: 14, h: 1.25, d: 1.3, x: 34, y: 0.625, z: -30,
    mat: solidMat(0x7d6a52, 0.8, 0.04), restitution: 0.35,
  });

  const crates: Array<[number, number, number, number]> = [
    [14, 1.6, 20, 3.2],
    [17.2, 4.15, 22.4, 1.7],
    [-6, 1.1, 30, 2.2],
    [50, 2, -38, 4],
    [46, 1.15, -32, 2.3],
    [-64, 1.3, 16, 2.6],
    [2, 1, 46, 2],
    [-18, 0.8, 6, 1.6],
    [-28, 1.4, -52, 2.8],
    [-22, 3.5, -50, 1.4],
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
    w: 1.5, h: 7, d: 1.5, x: -24, y: 3.5, z: 22,
    mat: solidMat(0x5c6770, 0.6, 0.2), restitution: 0.8,
  });
  addBox(group, colliders, {
    w: 1.7, h: 6, d: 1.7, x: 40, y: 3, z: 44,
    mat: solidMat(0x5c6770, 0.6, 0.2), restitution: 0.8,
  });

  addMarkers(group);

  return { group, colliders, platform };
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
  for (const radius of [8, 16]) {
    const ring = new Mesh(new RingGeometry(radius, radius + 0.16, 72), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.035;
    ring.receiveShadow = false;
    group.add(ring);
  }
  const ns = new Mesh(new BoxGeometry(0.16, 0.02, 18), paint);
  ns.position.set(0, 0.03, 0);
  const ew = new Mesh(new BoxGeometry(18, 0.02, 0.16), paint);
  ew.position.set(0, 0.03, 0);
  const start = new Mesh(new BoxGeometry(8, 0.02, 0.28), paint);
  start.position.set(0, 0.03, -32);
  group.add(ns, ew, start);
}

function addMarkers(group: Group): void {
  const poleMat = new MeshStandardMaterial({ color: 0x2c3238, roughness: 0.5, metalness: 0.4 });
  const capMat = new MeshBasicMaterial({ color: 0xf0b429 });
  const spots = [
    [-20, -20],
    [20, -20],
    [-20, 24],
    [22, 24],
    [0, 62],
    [-70, -40],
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
  setBox(col, mesh.position, half, mesh.quaternion, opts.restitution, "world");
  colliders.push(col);
  return mesh;
}

function addRamp(
  group: Group,
  colliders: Collider[],
  mat: Material,
  x: number,
  z: number,
  yaw: number,
  length: number,
  width: number,
  angleDeg: number,
): void {
  addBox(group, colliders, {
    w: width,
    h: 1.05,
    d: length,
    x,
    y: 0,
    z,
    yaw,
    pitch: (-angleDeg * Math.PI) / 180,
    mat,
    restitution: 0.05,
    sit: 0.03,
  });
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
