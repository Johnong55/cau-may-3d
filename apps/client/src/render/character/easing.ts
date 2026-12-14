import type * as THREE from 'three';

export function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x));
}

export function easeOutCubic(x: number): number {
  const t = clamp01(x);
  return 1 - Math.pow(1 - t, 3);
}

export function easeInCubic(x: number): number {
  const t = clamp01(x);
  return t * t * t;
}

export function easeInOutCubic(x: number): number {
  const t = clamp01(x);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function easeOutBack(x: number, s = 1.70158): number {
  const t = clamp01(x);
  return 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2);
}

export function easeOutElastic(x: number): number {
  const t = clamp01(x);
  if (t === 0 || t === 1) {
    return t;
  }
  return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1;
}

export function easeInOutQuint(x: number): number {
  const t = clamp01(x);
  return t < 0.5 ? 16 * Math.pow(t, 5) : 1 - Math.pow(-2 * t + 2, 5) / 2;
}

export function seg(
  t: number,
  a: number,
  b: number,
  ease: (x: number) => number = easeInOutCubic,
): number {
  return b > a ? ease(clamp01((t - a) / (b - a))) : 1;
}

export function springStep(
  cur: number,
  target: number,
  vel: number,
  stiffness = 140,
  damping = 15,
  dt = 1 / 60,
): { readonly value: number; readonly vel: number } {
  const safeDt = Math.max(0, Math.min(0.25, Number.isFinite(dt) ? dt : 1 / 60));
  if (safeDt === 0) {
    return { value: cur, vel };
  }
  const maxSubDt = 1 / 60;
  const steps = Math.max(1, Math.ceil(safeDt / maxSubDt));
  const subDt = safeDt / steps;
  let v = Number.isFinite(vel) ? vel : 0;
  let x = Number.isFinite(cur) ? cur : target;
  for (let i = 0; i < steps; i++) {
    v = v + (stiffness * (target - x) - damping * v) * subDt;
    x = x + v * subDt;
  }
  return {
    value: x,
    vel: v,
  };
}

/**
 * Volume-preserving squash & stretch: sx * sy * sz === 1.
 */
export function applyVolumeSquash(obj: THREE.Object3D, sy: number): void {
  const safeSy = Math.max(0.45, Math.min(1.65, Number.isFinite(sy) ? sy : 1));
  const inv = 1 / Math.sqrt(safeSy);
  obj.scale.set(inv, safeSy, inv);
}
