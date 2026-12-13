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
  const nextVel = vel + (stiffness * (target - cur) - damping * vel) * dt;
  return {
    value: cur + nextVel * dt,
    vel: nextVel,
  };
}

/**
 * Volume-preserving squash & stretch: sx * sy * sz === 1.
 */
export function applyVolumeSquash(obj: THREE.Object3D, sy: number): void {
  const safeSy = Math.max(0.25, sy);
  const inv = 1 / Math.sqrt(safeSy);
  obj.scale.set(inv, safeSy, inv);
}
