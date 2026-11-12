import { Quaternion, Vector3 } from "three";

export type Collider = {
  c: Vector3;
  h: Vector3;
  ax: Vector3;
  ay: Vector3;
  az: Vector3;
  restitution: number;
  tag: string;
};

export type Contact = {
  nx: number;
  ny: number;
  nz: number;
  depth: number;
};

export type RayHit = {
  t: number;
  nx: number;
  ny: number;
  nz: number;
  collider: Collider;
};

const _q = new Quaternion();

export function makeCollider(): Collider {
  return {
    c: new Vector3(),
    h: new Vector3(1, 1, 1),
    ax: new Vector3(1, 0, 0),
    ay: new Vector3(0, 1, 0),
    az: new Vector3(0, 0, 1),
    restitution: 0.2,
    tag: "world",
  };
}

export function setAABB(
  out: Collider,
  cx: number,
  cy: number,
  cz: number,
  hx: number,
  hy: number,
  hz: number,
  restitution: number,
  tag = "world",
): void {
  out.c.set(cx, cy, cz);
  out.h.set(hx, hy, hz);
  out.ax.set(1, 0, 0);
  out.ay.set(0, 1, 0);
  out.az.set(0, 0, 1);
  out.restitution = restitution;
  out.tag = tag;
}

export function setBox(
  out: Collider,
  center: Vector3,
  half: Vector3,
  rotation: Quaternion,
  restitution: number,
  tag = "world",
): void {
  out.c.copy(center);
  out.h.copy(half);
  out.ax.set(1, 0, 0).applyQuaternion(rotation);
  out.ay.set(0, 1, 0).applyQuaternion(rotation);
  out.az.set(0, 0, 1).applyQuaternion(rotation);
  out.restitution = restitution;
  out.tag = tag;
}

export function setYawBox(
  out: Collider,
  cx: number,
  cy: number,
  cz: number,
  hx: number,
  hy: number,
  hz: number,
  yaw: number,
  restitution: number,
  tag = "world",
): void {
  _q.setFromAxisAngle(_up, yaw);
  out.c.set(cx, cy, cz);
  out.h.set(hx, hy, hz);
  out.ax.set(1, 0, 0).applyQuaternion(_q);
  out.ay.set(0, 1, 0);
  out.az.set(0, 0, 1).applyQuaternion(_q);
  out.restitution = restitution;
  out.tag = tag;
}

const _up = new Vector3(0, 1, 0);

/**
 * Sphere vs oriented box. Returns the smallest translation that pushes the
 * sphere out, along the contact normal (pointing toward the sphere).
 */
export function sphereOBB(
  px: number,
  py: number,
  pz: number,
  radius: number,
  box: Collider,
): Contact | null {
  const dx = px - box.c.x;
  const dy = py - box.c.y;
  const dz = pz - box.c.z;
  const lx = dx * box.ax.x + dy * box.ax.y + dz * box.ax.z;
  const ly = dx * box.ay.x + dy * box.ay.y + dz * box.ay.z;
  const lz = dx * box.az.x + dy * box.az.y + dz * box.az.z;

  const cx = Math.max(-box.h.x, Math.min(box.h.x, lx));
  const cy = Math.max(-box.h.y, Math.min(box.h.y, ly));
  const cz = Math.max(-box.h.z, Math.min(box.h.z, lz));

  let vx = lx - cx;
  let vy = ly - cy;
  let vz = lz - cz;
  const dist2 = vx * vx + vy * vy + vz * vz;

  if (dist2 > radius * radius) return null;

  if (dist2 > 1e-8) {
    const dist = Math.sqrt(dist2);
    const inv = 1 / dist;
    vx *= inv;
    vy *= inv;
    vz *= inv;
    return {
      nx: vx * box.ax.x + vy * box.ay.x + vz * box.az.x,
      ny: vx * box.ax.y + vy * box.ay.y + vz * box.az.y,
      nz: vx * box.ax.z + vy * box.ay.z + vz * box.az.z,
      depth: radius - dist,
    };
  }

  const penX = box.h.x - Math.abs(lx);
  const penY = box.h.y - Math.abs(ly);
  const penZ = box.h.z - Math.abs(lz);
  let axis = 0;
  let pen = penX;
  if (penY < pen) {
    axis = 1;
    pen = penY;
  }
  if (penZ < pen) {
    axis = 2;
    pen = penZ;
  }
  let lxn = 0;
  let lyn = 0;
  let lzn = 0;
  if (axis === 0) lxn = Math.sign(lx) || 1;
  else if (axis === 1) lyn = Math.sign(ly) || 1;
  else lzn = Math.sign(lz) || 1;
  return {
    nx: lxn * box.ax.x + lyn * box.ay.x + lzn * box.az.x,
    ny: lxn * box.ax.y + lyn * box.ay.y + lzn * box.az.y,
    nz: lxn * box.ax.z + lyn * box.ay.z + lzn * box.az.z,
    depth: radius + pen,
  };
}

/**
 * Sphere vs oriented box, reported against the box face the sphere is actually on.
 * Edge and corner hits prefer an upward face when that face is also in range, so a
 * ramp lip stays a slope instead of a diagonal spike.
 */
export function boxContact(
  px: number,
  py: number,
  pz: number,
  radius: number,
  box: Collider,
): Contact | null {
  const dx = px - box.c.x;
  const dy = py - box.c.y;
  const dz = pz - box.c.z;
  const local = [
    dx * box.ax.x + dy * box.ax.y + dz * box.ax.z,
    dx * box.ay.x + dy * box.ay.y + dz * box.ay.z,
    dx * box.az.x + dy * box.az.y + dz * box.az.z,
  ];
  const half = [box.h.x, box.h.y, box.h.z];
  const axes = [box.ax, box.ay, box.az];

  let found = false;
  let bestPen = Infinity;
  let bestNx = 0;
  let bestNy = 0;
  let bestNz = 0;

  for (let i = 0; i < 3; i++) {
    const coord = local[i]!;
    const h = half[i]!;
    const dist = Math.abs(coord) - h;
    if (dist > radius) continue;
    let onFace = true;
    for (let j = 0; j < 3; j++) {
      if (j === i) continue;
      if (Math.abs(local[j]!) > half[j]! + radius) {
        onFace = false;
        break;
      }
    }
    if (!onFace) continue;
    const pen = radius - dist;
    if (pen <= 0) continue;
    const sign = coord >= 0 ? 1 : -1;
    const axis = axes[i]!;
    const nx = axis.x * sign;
    const ny = axis.y * sign;
    const nz = axis.z * sign;
    const clearer = pen < bestPen - 0.08;
    const upward = ny > 0.55 && bestNy < 0.55 && pen < bestPen + 0.12;
    const sameFace = Math.abs(pen - bestPen) <= 0.08 && ny > bestNy;
    if (!found || clearer || upward || sameFace) {
      found = true;
      bestPen = pen;
      bestNx = nx;
      bestNy = ny;
      bestNz = nz;
    }
  }

  if (!found) return null;
  return { nx: bestNx, ny: bestNy, nz: bestNz, depth: bestPen };
}

/** Ray vs oriented boxes. `dir` must be normalized. Returns the nearest hit with t > 0. */
export function raycastColliders(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxT: number,
  colliders: readonly Collider[],
): RayHit | null {
  let best: RayHit | null = null;
  let bestT = maxT;
  for (let i = 0; i < colliders.length; i++) {
    const hit = rayOBB(ox, oy, oz, dx, dy, dz, bestT, colliders[i]!);
    if (hit && hit.t < bestT) {
      best = hit;
      bestT = hit.t;
    }
  }
  return best;
}

function rayOBB(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxT: number,
  box: Collider,
): RayHit | null {
  const px = ox - box.c.x;
  const py = oy - box.c.y;
  const pz = oz - box.c.z;
  const ls = [
    px * box.ax.x + py * box.ax.y + pz * box.ax.z,
    px * box.ay.x + py * box.ay.y + pz * box.ay.z,
    px * box.az.x + py * box.az.y + pz * box.az.z,
  ];
  const lds = [
    dx * box.ax.x + dy * box.ax.y + dz * box.ax.z,
    dx * box.ay.x + dy * box.ay.y + dz * box.ay.z,
    dx * box.az.x + dy * box.az.y + dz * box.az.z,
  ];
  const hs = [box.h.x, box.h.y, box.h.z];
  const axes = [box.ax, box.ay, box.az];

  let tmin = 0;
  let tmax = maxT;
  let hitAxis = 0;
  let hitSign = 1;
  let entered = false;

  for (let i = 0; i < 3; i++) {
    const l = ls[i]!;
    const ld = lds[i]!;
    const h = hs[i]!;
    if (Math.abs(ld) < 1e-8) {
      if (l < -h || l > h) return null;
      continue;
    }
    let t1 = (-h - l) / ld;
    let t2 = (h - l) / ld;
    let sign = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      sign = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      hitAxis = i;
      hitSign = sign;
      entered = true;
    }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }

  if (!entered || tmin <= 1e-4 || tmin > maxT) return null;
  const axis = axes[hitAxis]!;
  return {
    t: tmin,
    nx: axis.x * hitSign,
    ny: axis.y * hitSign,
    nz: axis.z * hitSign,
    collider: box,
  };
}

/** Distance along a normalized ray to a sphere. Ignores hits at or behind the origin. */
export function raySphere(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  maxT: number,
): number | null {
  const lx = cx - ox;
  const ly = cy - oy;
  const lz = cz - oz;
  const tca = lx * dx + ly * dy + lz * dz;
  const d2 = lx * lx + ly * ly + lz * lz - tca * tca;
  const r2 = radius * radius;
  if (d2 > r2) return null;
  const thc = Math.sqrt(r2 - d2);
  const t = tca - thc > 0.05 ? tca - thc : tca + thc;
  if (t <= 0.05 || t > maxT) return null;
  return t;
}

/** Distance along a normalized ray to the y=0 plane, if it hits within maxT. */
export function rayGroundY(
  oy: number,
  dy: number,
  maxT: number,
  y = 0,
): number | null {
  if (dy >= -1e-8) return null;
  const t = (y - oy) / dy;
  if (t <= 1e-4 || t > maxT) return null;
  return t;
}

export function runCollisionChecks(): void {
  const box = makeCollider();
  setAABB(box, 0, 0, 0, 1, 1, 1, 0.5, "t");

  const above = sphereOBB(0, 1.2, 0, 1, box);
  if (!above || above.ny < 0.9 || Math.abs(above.depth - 0.8) > 1e-3) {
    throw new Error("sphereOBB overlap from above failed");
  }
  if (sphereOBB(3, 0, 0, 1, box)) throw new Error("sphereOBB false positive");

  const inside = sphereOBB(0, 0, 0, 0.5, box);
  if (!inside || inside.depth < 1.4) throw new Error("sphereOBB inside failed");

  const side = raycastColliders(-5, 0, 0, 1, 0, 0, 10, [box]);
  if (!side || Math.abs(side.t - 4) > 1e-3 || side.nx > -0.9) {
    throw new Error("raycast side failed");
  }
  const top = raycastColliders(0, 5, 0, 0, -1, 0, 10, [box]);
  if (!top || Math.abs(top.t - 4) > 1e-3 || top.ny < 0.9) {
    throw new Error("raycast top failed");
  }

  const turned = makeCollider();
  const yaw = Math.PI / 2;
  setYawBox(turned, 0, 0, 0, 2, 0.5, 0.5, yaw, 0.2, "r");
  const end = sphereOBB(0, 0, 2.2, 0.5, turned);
  if (!end || end.nz < 0.8 || Math.abs(end.depth - 0.3) > 0.05) {
    throw new Error("rotated box collision failed");
  }
  if (sphereOBB(2.2, 0, 0, 0.4, turned)) {
    throw new Error("rotated box false positive");
  }
  const sphereT = raySphere(0, 0, -5, 0, 0, 1, 0, 0, 0, 1, 20);
  if (sphereT === null || Math.abs(sphereT - 4) > 1e-3) throw new Error("raySphere failed");
}
