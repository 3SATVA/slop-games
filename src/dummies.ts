import {
  BoxGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector3,
} from "three";
import { makeCollider, setYawBox, type Collider } from "./collision.ts";
import type { PlatformSpot } from "./arena.ts";

export class Dummy {
  readonly id: number;
  readonly group = new Group();
  readonly collider: Collider;
  readonly half: Vector3;
  readonly cy: number;
  alive = true;
  hp = 100;
  yaw: number;
  private baseX: number;
  private baseY: number;
  private baseZ: number;
  private homeX: number;
  private homeZ: number;
  private offX = 0;
  private offZ = 0;
  private flash = 0;
  private respawn = 0;
  private wait = 0;
  private path: Array<[number, number]> | null;
  private pathIndex = 0;
  private speed: number;
  private mats: MeshStandardMaterial[] = [];
  private barCanvas: HTMLCanvasElement;
  private barTex: CanvasTexture;
  private bar: Sprite;

  constructor(
    id: number,
    x: number,
    y: number,
    z: number,
    yaw: number,
    half: Vector3,
    cy: number,
    path: Array<[number, number]> | null,
    speed: number,
  ) {
    this.id = id;
    this.yaw = yaw;
    this.half = half;
    this.cy = cy;
    this.baseX = x;
    this.baseY = y;
    this.baseZ = z;
    this.homeX = x;
    this.homeZ = z;
    this.path = path;
    this.speed = speed;
    this.group.position.set(x, y, z);
    this.group.rotation.y = yaw;
    this.collider = makeCollider();
    this.barCanvas = document.createElement("canvas");
    this.barCanvas.width = 256;
    this.barCanvas.height = 36;
    this.barTex = new CanvasTexture(this.barCanvas);
    this.barTex.colorSpace = SRGBColorSpace;
    this.bar = new Sprite(
      new SpriteMaterial({ map: this.barTex, transparent: true, depthTest: true }),
    );
    this.bar.scale.set(3.3, 0.46, 1);
    this.bar.position.y = cy + half.y + 0.85;
    this.group.add(this.bar);
    this.paint();
    this.syncCollider();
  }

  addBody(mesh: Mesh): void {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const mat = mesh.material;
    if (mat instanceof MeshStandardMaterial) this.mats.push(mat);
    this.group.add(mesh);
  }

  update(dt: number, playerX: number, playerZ: number): void {
    if (!this.alive) {
      this.respawn -= dt;
      this.wait += dt;
      const dx = playerX - this.homeX;
      const dz = playerZ - this.homeZ;
      const clear = dx * dx + dz * dz > 20;
      if (this.respawn <= 0 && (clear || this.wait > 8)) this.revive();
      return;
    }

    if (this.path && this.path.length > 0) {
      const target = this.path[this.pathIndex]!;
      const dx = target[0] - this.baseX;
      const dz = target[1] - this.baseZ;
      const len = Math.hypot(dx, dz);
      if (len < 0.7) this.pathIndex = (this.pathIndex + 1) % this.path.length;
      else {
        const step = Math.min(len, this.speed * dt);
        this.baseX += (dx / len) * step;
        this.baseZ += (dz / len) * step;
        this.yaw = Math.atan2(dx, dz);
      }
    }

    const decay = Math.exp(-2.6 * dt);
    this.offX *= decay;
    this.offZ *= decay;
    this.group.position.set(this.baseX + this.offX, this.baseY, this.baseZ + this.offZ);
    this.group.rotation.y = this.yaw;

    if (this.flash > 0) {
      this.flash = Math.max(0, this.flash - dt);
      this.applyFlash();
    }
    this.syncCollider();
  }

  /** Returns true when this hit destroys the dummy. */
  hit(amount: number, ix: number, iz: number): boolean {
    if (!this.alive || amount <= 0) return false;
    this.hp = Math.max(0, this.hp - amount);
    this.offX += ix * 0.11;
    this.offZ += iz * 0.11;
    const mag = Math.hypot(this.offX, this.offZ);
    if (mag > 3.2) {
      this.offX = (this.offX / mag) * 3.2;
      this.offZ = (this.offZ / mag) * 3.2;
    }
    this.flash = 0.14;
    this.applyFlash();
    this.paint();
    if (this.hp > 0) return false;
    this.alive = false;
    this.group.visible = false;
    this.respawn = 4;
    this.wait = 0;
    return true;
  }

  center(out: Vector3): Vector3 {
    return out.set(this.group.position.x, this.group.position.y + this.cy, this.group.position.z);
  }

  private revive(): void {
    this.alive = true;
    this.hp = 100;
    this.offX = 0;
    this.offZ = 0;
    this.baseX = this.homeX;
    this.baseZ = this.homeZ;
    this.group.visible = true;
    this.group.position.set(this.baseX, this.baseY, this.baseZ);
    this.paint();
    this.applyFlash();
    this.syncCollider();
  }

  private syncCollider(): void {
    setYawBox(
      this.collider,
      this.group.position.x,
      this.group.position.y + this.cy,
      this.group.position.z,
      this.half.x,
      this.half.y,
      this.half.z,
      this.yaw,
      0.55,
      `d:${this.id}`,
    );
  }

  private applyFlash(): void {
    const intensity = this.flash > 0 ? 0.85 : 0;
    for (const mat of this.mats) mat.emissiveIntensity = intensity;
  }

  private paint(): void {
    const ctx = this.barCanvas.getContext("2d");
    if (!ctx) return;
    const w = this.barCanvas.width;
    const h = this.barCanvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "rgba(8,10,14,0.78)";
    ctx.fillRect(0, 0, w, h);
    const t = Math.max(0, this.hp / 100);
    ctx.fillStyle = t > 0.55 ? "#9dcf73" : t > 0.3 ? "#e2b34d" : "#e15a48";
    ctx.fillRect(4, 4, (w - 8) * t, h - 8);
    this.barTex.needsUpdate = true;
  }
}

export function createDummies(platform: PlatformSpot): Dummy[] {
  const list: Dummy[] = [];
  const posts: Array<[number, number, number, number]> = [
    [0, 0, 70, Math.PI],
    [-110, 0, 40, Math.PI * 0.85],
    [140, 0, 160, Math.PI],
    [70, 0, -80, 0],
    [platform.x, platform.y, platform.z, Math.PI],
  ];
  posts.forEach(([x, y, z, yaw], i) => {
    list.push(makePost(i, x, y, z, yaw));
  });

  list.push(
    makeMover(list.length, 130, -60, [
      [130, -60],
      [130, 260],
    ], 2.6, 0xd4652f),
  );
  list.push(
    makeMover(list.length, -180, 150, [
      [-180, 150],
      [200, 150],
    ], 2.2, 0xc9842a),
  );
  return list;
}

/** Posts on the decks and the floor, plus two tanks patrolling the box. */
export function createMetalDummies(decks: PlatformSpot[]): Dummy[] {
  const list: Dummy[] = [];
  const posts: Array<[number, number, number, number]> = [
    [16, 0, -22, Math.PI],
    [-22, 0, 28, Math.PI * 0.7],
    [60, 0, -50, 0],
    [-48, 0, -42, Math.PI * 0.4],
    [36, 0, 36, Math.PI],
    [0, 0, 8, 0],
  ];
  for (const deck of decks) posts.push([deck.x, deck.y, deck.z, Math.PI]);
  posts.forEach(([x, y, z, yaw], i) => list.push(makePost(i, x, y, z, yaw)));
  list.push(
    makeMover(list.length, -6, -50, [
      [-6, -50],
      [55, -50],
    ], 3.2, 0xd4652f),
  );
  list.push(
    makeMover(list.length, 72, -16, [
      [72, -16],
      [72, 55],
    ], 2.8, 0xc9842a),
  );
  list.push(
    makeMover(list.length, -84, 18, [
      [-84, 18],
      [-84, 74],
    ], 3, 0x3c7ea6),
  );
  return list;
}

function makePost(id: number, x: number, y: number, z: number, yaw: number): Dummy {
  const dummy = new Dummy(id, x, y, z, yaw, new Vector3(0.85, 1.2, 0.85), 1.2, null, 0);
  const poleMat = standard(0x2a2e32, 0.45, 0.35);
  const pole = new Mesh(new CylinderGeometry(0.16, 0.22, 2.3, 10), poleMat);
  pole.position.y = 1.15;
  const board = new Mesh(new CircleGeometry(0.92, 28), new MeshBasicMaterial({ map: bullseye(), side: 2 }));
  board.position.set(0, 1.85, 0.2);
  const baseMat = standard(0x3a4046, 0.7, 0.1);
  const base = new Mesh(new CylinderGeometry(0.55, 0.62, 0.18, 12), baseMat);
  base.position.y = 0.09;
  dummy.addBody(pole);
  dummy.addBody(base);
  dummy.group.add(board);
  board.castShadow = true;
  return dummy;
}

function makeMover(
  id: number,
  x: number,
  z: number,
  path: Array<[number, number]>,
  speed: number,
  color: number,
): Dummy {
  const dummy = new Dummy(id, x, 0, z, 0, new Vector3(1.05, 0.78, 1.45), 0.78, path, speed);
  const hull = new Mesh(new BoxGeometry(1.7, 0.55, 2.55), standard(color, 0.58, 0.22));
  hull.position.y = 0.48;
  const skirt = new Mesh(new BoxGeometry(1.9, 0.28, 2.7), standard(0x241e1a, 0.8, 0.1));
  skirt.position.y = 0.2;
  const turret = new Mesh(new BoxGeometry(1.05, 0.42, 1.25), standard(0x4a342c, 0.55, 0.25));
  turret.position.set(0, 0.95, -0.15);
  const barrel = new Mesh(new CylinderGeometry(0.09, 0.12, 1.25, 8), standard(0x211c1a, 0.4, 0.4));
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.98, 0.95);
  dummy.addBody(hull);
  dummy.addBody(skirt);
  dummy.addBody(turret);
  dummy.addBody(barrel);
  return dummy;
}

function standard(color: number, roughness: number, metalness: number): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ color, roughness, metalness });
  mat.emissive = new Color(0xfff1d4);
  mat.emissiveIntensity = 0;
  return mat;
}

let sharedBullseye: CanvasTexture | null = null;

function bullseye(): CanvasTexture {
  if (sharedBullseye) return sharedBullseye;
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("No 2D context");
  const rings = ["#f4f1ea", "#d24a3a", "#f4f1ea", "#d24a3a", "#f2d15a"];
  for (let i = 0; i < rings.length; i++) {
    g.fillStyle = rings[i]!;
    g.beginPath();
    g.arc(128, 128, 120 - i * 22, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  sharedBullseye = tex;
  return tex;
}
