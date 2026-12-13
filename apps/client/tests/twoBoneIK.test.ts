import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { solveTwoBoneIK } from '../src/render/character/twoBoneIK.js';

describe('solveTwoBoneIK', () => {
  it('places endPos at reachable target and preserves exact upper/lower bone lengths', () => {
    const root = new THREE.Vector3(0, 0.8, 0);
    const target = new THREE.Vector3(0.15, 0.55, 0.42);
    const upperLen = 0.34;
    const lowerLen = 0.34;
    const pole = new THREE.Vector3(0, 0.3, 1);

    const res = solveTwoBoneIK(root, target, upperLen, lowerLen, pole);

    expect(res.reachable).toBe(true);
    expect(res.endPos.distanceTo(target)).toBeLessThan(1e-4);
    expect(Math.abs(res.midPos.distanceTo(root) - upperLen)).toBeLessThan(1e-4);
    expect(Math.abs(res.endPos.distanceTo(res.midPos) - lowerLen)).toBeLessThan(1e-4);
  });

  it('clamps unreachable targets cleanly along target direction without NaN', () => {
    const root = new THREE.Vector3(0, 0.8, 0);
    const farTarget = new THREE.Vector3(0, 0.8, 2.5);
    const upperLen = 0.34;
    const lowerLen = 0.34;
    const pole = new THREE.Vector3(0, 1, 0);

    const res = solveTwoBoneIK(root, farTarget, upperLen, lowerLen, pole);

    expect(res.reachable).toBe(false);
    expect(Number.isNaN(res.midPos.x)).toBe(false);
    expect(Number.isNaN(res.endPos.z)).toBe(false);
    expect(res.endPos.z).toBeCloseTo((upperLen + lowerLen) * 0.996, 3);
    expect(Math.abs(res.midPos.distanceTo(root) - upperLen)).toBeLessThan(1e-4);
  });

  it('bends the mid joint toward the provided pole direction', () => {
    const root = new THREE.Vector3(0, 1.0, 0);
    const target = new THREE.Vector3(0, 0.6, 0);
    const poleForward = new THREE.Vector3(0, 0, 1);
    const poleRight = new THREE.Vector3(1, 0, 0);

    const resFwd = solveTwoBoneIK(root, target, 0.34, 0.34, poleForward);
    const resRight = solveTwoBoneIK(root, target, 0.34, 0.34, poleRight);

    expect(resFwd.midPos.z).toBeGreaterThan(0.1);
    expect(resRight.midPos.x).toBeGreaterThan(0.1);
  });
});
