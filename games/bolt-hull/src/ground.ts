/** A ramp is just a sloped height inside a rectangle on the ground. */
export type RampPatch = {
  x: number;
  z: number;
  yaw: number;
  halfWidth: number;
  /** Local Z of the toe, where the surface height is 0. */
  z0: number;
  /** Local Z of the crown. */
  z1: number;
  tan: number;
  nx: number;
  ny: number;
  nz: number;
  /** Local Z through which the crown height continues, so a deck seam has no lip. */
  flatTo?: number;
};

const THICK = 1.05;

/** Box-center height so the top face starts at y=0 and rises by length*sin(angle). */
export function rampCenterY(length: number, angleDeg: number): number {
  const a = (angleDeg * Math.PI) / 180;
  return (length / 2) * Math.sin(a) - (THICK / 2) * Math.cos(a);
}

export function makeRampPatch(
  x: number,
  z: number,
  yaw: number,
  length: number,
  width: number,
  angleDeg: number,
): RampPatch {
  const a = (angleDeg * Math.PI) / 180;
  const shift = -(THICK / 2) * Math.sin(a);
  const run = (length / 2) * Math.cos(a);
  return {
    x,
    z,
    yaw,
    halfWidth: width / 2,
    z0: shift - run,
    z1: shift + run,
    tan: Math.tan(a),
    nx: -Math.sin(a) * Math.sin(yaw),
    ny: Math.cos(a),
    nz: -Math.sin(a) * Math.cos(yaw),
  };
}

/** Ground height and normal. Flat ground is 0. Ramps only raise it. */
export function sampleGround(
  x: number,
  z: number,
  ramps: readonly RampPatch[],
): { h: number; nx: number; ny: number; nz: number } {
  let h = 0;
  let nx = 0;
  let ny = 1;
  let nz = 0;
  for (let i = 0; i < ramps.length; i++) {
    const r = ramps[i]!;
    const dx = x - r.x;
    const dz = z - r.z;
    const lx = dx * Math.cos(r.yaw) - dz * Math.sin(r.yaw);
    const lz = dx * Math.sin(r.yaw) + dz * Math.cos(r.yaw);
    const end = r.flatTo ?? r.z1;
    if (Math.abs(lx) > r.halfWidth || lz < r.z0 || lz > end) continue;
    const rh = (Math.min(lz, r.z1) - r.z0) * r.tan;
    if (rh > h) {
      h = rh;
      nx = r.nx;
      ny = r.ny;
      nz = r.nz;
    }
  }
  return { h, nx, ny, nz };
}
