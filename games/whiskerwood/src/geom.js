export function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function dist2(x0, z0, x1, z1) {
  const dx = x1 - x0;
  const dz = z1 - z0;
  return dx * dx + dz * dz;
}

export function segmentAABB(x0, z0, x1, z1, minX, maxX, minZ, maxZ) {
  let tmin = 0;
  let tmax = 1;
  const dx = x1 - x0;
  const dz = z1 - z0;
  const axes = [
    [x0, dx, minX, maxX],
    [z0, dz, minZ, maxZ],
  ];
  for (const [o, d, min, max] of axes) {
    if (Math.abs(d) < 1e-8) {
      if (o < min || o > max) return null;
      continue;
    }
    let t1 = (min - o) / d;
    let t2 = (max - o) / d;
    if (t1 > t2) {
      const s = t1;
      t1 = t2;
      t2 = s;
    }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  if (tmin >= 0 && tmin <= 1) return tmin;
  if (tmin < 0 && tmax >= 0) return 0;
  return null;
}

export function segmentCircle(x0, z0, x1, z1, cx, cz, r) {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const fx = x0 - cx;
  const fz = z0 - cz;
  const a = dx * dx + dz * dz;
  const b = 2 * (fx * dx + fz * dz);
  const c = fx * fx + fz * fz - r * r;
  if (c <= 0) return 0;
  if (a < 1e-8) return null;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const s = Math.sqrt(disc);
  const t1 = (-b - s) / (2 * a);
  if (t1 >= 0 && t1 <= 1) return t1;
  const t2 = (-b + s) / (2 * a);
  if (t2 >= 0 && t2 <= 1) return t2;
  return null;
}

export function distPointAABB(px, pz, minX, maxX, minZ, maxZ) {
  const dx = px < minX ? minX - px : px > maxX ? px - maxX : 0;
  const dz = pz < minZ ? minZ - pz : pz > maxZ ? pz - maxZ : 0;
  return Math.hypot(dx, dz);
}

export function circleHitsAabb(cx, cz, radius, x, z, fp) {
  return distPointAABB(cx, cz, x - fp.hx, x + fp.hx, z - fp.hz, z + fp.hz) < radius;
}

export function footprintsOverlap(x0, z0, a, x1, z1, b, pad = 0.08) {
  if (a.shape === 'circle' && b.shape === 'circle') {
    return Math.hypot(x1 - x0, z1 - z0) < a.radius + b.radius + pad;
  }
  if (a.shape === 'circle') return circleHitsAabb(x0, z0, a.radius + pad, x1, z1, b);
  if (b.shape === 'circle') return circleHitsAabb(x1, z1, b.radius + pad, x0, z0, a);
  return Math.abs(x0 - x1) < a.hx + b.hx + pad && Math.abs(z0 - z1) < a.hz + b.hz + pad;
}

export function segmentHitsFootprint(x0, z0, x1, z1, x, z, fp) {
  if (fp.shape === 'circle') return segmentCircle(x0, z0, x1, z1, x, z, fp.radius);
  return segmentAABB(x0, z0, x1, z1, x - fp.hx, x + fp.hx, z - fp.hz, z + fp.hz);
}

export function surfaceDist(px, pz, x, z, fp) {
  if (fp.shape === 'circle') return Math.max(0, Math.hypot(px - x, pz - z) - fp.radius);
  return distPointAABB(px, pz, x - fp.hx, x + fp.hx, z - fp.hz, z + fp.hz);
}

export function closestT(px, py, pz, x0, y0, z0, x1, y1, z1) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dz = z1 - z0;
  const l2 = dx * dx + dy * dy + dz * dz || 1e-8;
  let t = ((px - x0) * dx + (py - y0) * dy + (pz - z0) * dz) / l2;
  t = clamp(t, 0, 1);
  const x = x0 + dx * t;
  const y = y0 + dy * t;
  const z = z0 + dz * t;
  return { t, x, y, z, dist: Math.hypot(px - x, py - y, pz - z) };
}

export function segmentSphere(ax, ay, az, bx, by, bz, cx, cy, cz, r) {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const fx = ax - cx;
  const fy = ay - cy;
  const fz = az - cz;
  const a = dx * dx + dy * dy + dz * dz;
  const b = 2 * (fx * dx + fy * dy + fz * dz);
  const c = fx * fx + fy * fy + fz * fz - r * r;
  if (c <= 0) return 0;
  if (a < 1e-8) return null;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const s = Math.sqrt(disc);
  const t1 = (-b - s) / (2 * a);
  if (t1 >= 0 && t1 <= 1) return t1;
  const t2 = (-b + s) / (2 * a);
  if (t2 >= 0 && t2 <= 1) return t2;
  return null;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle(list, rng) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const s = list[i];
    list[i] = list[j];
    list[j] = s;
  }
  return list;
}

export function trySlide(x, z, nx, nz, radius, blocked) {
  if (!blocked(nx, nz, radius)) return { x: nx, z: nz };
  if (!blocked(nx, z, radius)) return { x: nx, z };
  if (!blocked(x, nz, radius)) return { x, z: nz };
  return { x, z };
}
