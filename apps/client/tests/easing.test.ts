import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  applyVolumeSquash,
  easeInCubic,
  easeInOutCubic,
  easeOutBack,
  easeOutCubic,
  seg,
  springStep,
} from '../src/render/character/easing.js';

describe('Animation easing & squash library', () => {
  it('computes non-linear easings and easeOutBack overshoot accurately', () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5);

    expect(easeInCubic(0.5)).toBeLessThan(0.5);
    expect(easeInOutCubic(0.5)).toBeCloseTo(0.5, 6);

    expect(easeOutBack(0.75)).toBeGreaterThan(1.0);
    expect(easeOutBack(1)).toBeCloseTo(1, 6);

    expect(seg(0.5, 1.0, 2.0)).toBe(0);
    expect(seg(2.5, 1.0, 2.0)).toBe(1);
  });

  it('converges springStep smoothly toward target', () => {
    let val = 0.7;
    let vel = 0;
    for (let i = 0; i < 90; i++) {
      const next = springStep(val, 1.0, vel, 180, 18, 1 / 60);
      val = next.value;
      vel = next.vel;
    }
    expect(Math.abs(val - 1.0)).toBeLessThan(0.01);
  });

  it('stays bounded and converges under large low-FPS frame spikes (dt = 0.1s)', () => {
    let val = 0.82;
    let vel = 0;
    for (let i = 0; i < 30; i++) {
      const next = springStep(val, 1.0, vel, 280, 20, 0.1);
      val = next.value;
      vel = next.vel;
      expect(Number.isFinite(val)).toBe(true);
      expect(val).toBeGreaterThan(0.5);
      expect(val).toBeLessThan(1.5);
    }
    expect(Math.abs(val - 1.0)).toBeLessThan(0.01);
  });

  it('conserves exact volume when squashing and stretching', () => {
    const obj = new THREE.Group();
    for (const sy of [0.65, 0.85, 1.0, 1.25, 1.4]) {
      applyVolumeSquash(obj, sy);
      const vol = obj.scale.x * obj.scale.y * obj.scale.z;
      expect(vol).toBeCloseTo(1.0, 5);
    }
  });
});
