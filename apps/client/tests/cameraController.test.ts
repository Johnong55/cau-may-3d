import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BroadcastCameraController, computeFpsCameraPose } from '../src/render/cameraController.js';

describe('computeFpsCameraPose', () => {
  it('places standing eye near 1.56m and rises on jumps', () => {
    const standing = computeFpsCameraPose({
      humanPos: { x: 0.2, y: 0, z: 4.0 },
      ballPos: { x: 0, y: 1.8, z: -2.0 },
      ballSpeed: 8,
      actionState: 'idle',
      speedXZ: 0,
      stridePhase: 0,
      landingDip: 0,
      aimX: 0,
      slowMoActive: false,
      aspect: 16 / 9,
    });
    expect(standing.pos.y).toBeCloseTo(1.56, 2);
    expect(standing.pos.z).toBeCloseTo(3.92, 2);

    const jumping = computeFpsCameraPose({
      humanPos: { x: 0.2, y: 1.0, z: 1.4 },
      ballPos: { x: 0, y: 2.3, z: -1.0 },
      ballSpeed: 10,
      actionState: 'jump',
      speedXZ: 0,
      stridePhase: 0,
      landingDip: 0,
      aimX: 0,
      slowMoActive: false,
      aspect: 16 / 9,
    });
    expect(jumping.pos.y).toBeGreaterThanOrEqual(2.5);
  });

  it('lowers eye height during dive saves', () => {
    const diving = computeFpsCameraPose({
      humanPos: { x: -1.0, y: 0.05, z: 3.5 },
      ballPos: { x: -0.9, y: 0.5, z: 2.8 },
      ballSpeed: 9,
      actionState: 'dive',
      speedXZ: 6.5,
      stridePhase: 1.2,
      landingDip: 0,
      aimX: 0,
      slowMoActive: false,
      aspect: 16 / 9,
    });
    expect(diving.pos.y).toBeLessThan(1.0);
    expect(diving.fov).toBeGreaterThanOrEqual(64);
    expect(diving.fov).toBeLessThanOrEqual(82);
  });

  it('keeps look target strictly ahead and visible even when ball is overhead or behind', () => {
    const overhead = computeFpsCameraPose({
      humanPos: { x: 0, y: 0, z: 3.0 },
      ballPos: { x: 0.3, y: 4.5, z: 3.8 },
      ballSpeed: 5,
      actionState: 'idle',
      speedXZ: 0,
      stridePhase: 0,
      landingDip: 0,
      aimX: 0.5,
      slowMoActive: false,
      aspect: 16 / 9,
    });
    expect(Number.isFinite(overhead.pos.y)).toBe(true);
    expect(Number.isFinite(overhead.look.z)).toBe(true);
    expect(overhead.look.z).toBeLessThan(overhead.pos.z - 1.5);
    expect(overhead.look.y).toBeGreaterThan(2.5);
  });

  it('bounds camera roll comfortably during acrobatic kicks and dives', () => {
    const states = ['serve_kick', 'spike_bicycle', 'spike_roll', 'dive'] as const;
    for (const actionState of states) {
      const pose = computeFpsCameraPose({
        humanPos: { x: 0, y: 0.8, z: 1.8 },
        ballPos: { x: 0, y: 2.2, z: 0.2 },
        ballSpeed: 15,
        actionState,
        speedXZ: 2.0,
        stridePhase: 0.4,
        landingDip: 0,
        aimX: -0.8,
        slowMoActive: true,
        aspect: 16 / 9,
      });
      expect(Math.abs(pose.rollRad)).toBeGreaterThan(0.1);
      expect(Math.abs(pose.rollRad)).toBeLessThanOrEqual(0.3);
    }
  });
});

describe('BroadcastCameraController', () => {
  it('defaults to tps, toggles cleanly to fps, and snaps camera to eye level with wide FOV', () => {
    const camera = new THREE.PerspectiveCamera(46.5, 16 / 9, 0.1, 100);
    const controller = new BroadcastCameraController(camera);

    expect(controller.getMode()).toBe('tps');
    expect(controller.toggleMode()).toBe('fps');
    expect(controller.getMode()).toBe('fps');

    controller.update(0.016, new THREE.Vector3(0, 1.5, -2.5), 9, new THREE.Vector3(0.4, 0, 4.2), {
      actionState: 'idle',
      speedXZ: 0,
      aimX: 0,
    });

    expect(camera.position.x).toBeCloseTo(0.4, 2);
    expect(camera.position.y).toBeCloseTo(1.56, 2);
    expect(camera.position.z).toBeCloseTo(4.12, 2);
    expect(camera.fov).toBeGreaterThanOrEqual(64);

    expect(controller.toggleMode()).toBe('tps');
    controller.update(0.016, new THREE.Vector3(0, 1.5, -2.5), 9, new THREE.Vector3(0.4, 0, 4.2));
    expect(camera.position.z).toBeGreaterThan(10);
  });

  it('keeps both court baselines in vertical frame on wide landscape phones', () => {
    const camera = new THREE.PerspectiveCamera(50, 2.2, 0.1, 100);
    const controller = new BroadcastCameraController(camera);

    // Simulate player serving/standing near their baseline while ball is on their half
    controller.update(0.5, new THREE.Vector3(0, 0.5, 4.5), 4, new THREE.Vector3(0, 0, 5.5));
    camera.updateMatrixWorld();

    const nearBaseline = new THREE.Vector3(0, 0, 6.7).project(camera);
    const farBaseline = new THREE.Vector3(0, 0, -6.7).project(camera);

    expect(nearBaseline.y).toBeGreaterThanOrEqual(-0.95);
    expect(nearBaseline.y).toBeLessThanOrEqual(0.95);
    expect(farBaseline.y).toBeGreaterThanOrEqual(-0.95);
    expect(farBaseline.y).toBeLessThanOrEqual(0.95);
  });
});
