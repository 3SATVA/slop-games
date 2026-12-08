export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/** Exponential smoothing. `speed` is the rate; higher is snappier. */
export function damp(current: number, target: number, speed: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-speed * dt));
}

export function wrapAngle(a: number): number {
  const t = (a + Math.PI) % (Math.PI * 2);
  return (t < 0 ? t + Math.PI * 2 : t) - Math.PI;
}

export function moveAngle(current: number, target: number, maxStep: number): number {
  const delta = wrapAngle(target - current);
  if (delta > maxStep) return current + maxStep;
  if (delta < -maxStep) return current - maxStep;
  return current + delta;
}
