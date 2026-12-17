import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BroadcastCameraController, computeFpsCameraPose } from '../src/render/cameraController.js';

function projectWithPose(
  pose: ReturnType<typeof computeFpsCameraPose>,
  aspect: number,
  point: { x: number; y: number; z: number },
): THREE.Vector3 {
  const cam = new THREE.PerspectiveCamera(pose.fov, aspect, 0.08, 100);
  cam.position.set(pose.pos.x, pose.pos.y, pose.pos.z);
  cam.lookAt(pose.look.x, pose.look.y, pose.look.z);
  cam.updateMatrixWorld();
  return new THREE.Vector3(point.x, point.y, point.z).project(cam);
}

describe('computeFpsCameraPose (Just Volleyball Action Follow POV)', () => {
  it('places camera behind and above standing player with full body and net visible', () => {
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
      teamSign: 1,
    });

    expect(standing.pos.z).toBeGreaterThan(7.4);
    expect(standing.pos.y).toBeCloseTo(2.48, 2);
    expect(standing.fov).toBeCloseTo(72, 0);
    expect(standing.rollRad).toBe(0);

    const feetNdc = projectWithPose(standing, 16 / 9, { x: 0.2, y: 0, z: 4.0 });
    const headNdc = projectWithPose(standing, 16 / 9, { x: 0.2, y: 1.38, z: 4.0 });
    const netTopNdc = projectWithPose(standing, 16 / 9, { x: 0, y: 1.52, z: 0 });

    expect(feetNdc.y).toBeGreaterThanOrEqual(-0.86);
    expect(headNdc.y).toBeLessThanOrEqual(0.9);
    expect(netTopNdc.y).toBeLessThanOrEqual(0.9);
    expect(feetNdc.y).toBeLessThan(headNdc.y);
    expect(headNdc.y).toBeLessThan(netTopNdc.y);
  });

  it('mirrors cleanly for Team B facing +Z', () => {
    const teamB = computeFpsCameraPose({
      humanPos: { x: -0.2, y: 0, z: -4.0 },
      ballPos: { x: 0, y: 1.8, z: 2.0 },
      ballSpeed: 8,
      actionState: 'idle',
      speedXZ: 0,
      stridePhase: 0,
      landingDip: 0,
      aimX: 0,
      slowMoActive: false,
      aspect: 16 / 9,
      teamSign: -1,
    });

    expect(teamB.pos.z).toBeLessThan(-7.4);
    expect(teamB.look.z).toBeGreaterThan(-2.0);
    expect(teamB.rollRad).toBe(0);
  });

  it('rises smoothly during jumps and lowers slightly during dive saves with level horizon', () => {
    const standing = computeFpsCameraPose({
      humanPos: { x: 0.2, y: 0, z: 1.4 },
      ballPos: { x: 0, y: 2.3, z: -1.0 },
      ballSpeed: 10,
      actionState: 'idle',
      speedXZ: 0,
      stridePhase: 0,
      landingDip: 0,
      aimX: 0,
      slowMoActive: false,
      aspect: 16 / 9,
    });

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
    expect(jumping.pos.y).toBeGreaterThan(standing.pos.y + 0.5);
    expect(jumping.rollRad).toBe(0);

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
    expect(diving.pos.y).toBeLessThan(standing.pos.y);
    expect(diving.pos.y).toBeGreaterThanOrEqual(1.72);
    expect(diving.rollRad).toBe(0);
  });

  it('keeps forward court framing and overhead balls visible when ball is above/slightly behind player', () => {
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
    expect(overhead.look.z).toBeLessThan(1.0);

    const feetNdc = projectWithPose(overhead, 16 / 9, { x: 0, y: 0, z: 3.0 });
    const ballNdc = projectWithPose(overhead, 16 / 9, { x: 0.3, y: 4.5, z: 3.8 });
    expect(feetNdc.y).toBeGreaterThanOrEqual(-0.95);
    expect(feetNdc.y).toBeLessThanOrEqual(0.95);
    expect(ballNdc.y).toBeGreaterThanOrEqual(-0.95);
    expect(ballNdc.y).toBeLessThanOrEqual(0.95);
  });

  it('adapts distance and height with zoom, keeps feet clear at close zoom, and clamps inside arena bounds', () => {
    const close = computeFpsCameraPose({
      humanPos: { x: 0, y: 0, z: 4.0 },
      ballPos: { x: 0, y: 1.5, z: -2.0 },
      ballSpeed: 8,
      actionState: 'idle',
      speedXZ: 0,
      stridePhase: 0,
      landingDip: 0,
      aimX: 0,
      slowMoActive: false,
      aspect: 16 / 9,
      zoom: 0.72,
    });
    const far = computeFpsCameraPose({
      humanPos: { x: 0, y: 0, z: 4.0 },
      ballPos: { x: 0, y: 1.5, z: -2.0 },
      ballSpeed: 8,
      actionState: 'idle',
      speedXZ: 0,
      stridePhase: 0,
      landingDip: 0,
      aimX: 0,
      slowMoActive: false,
      aspect: 16 / 9,
      zoom: 1.45,
    });

    expect(close.pos.z).toBeLessThan(far.pos.z);
    expect(close.pos.y).toBeLessThan(far.pos.y);

    const closeFeetNdc = projectWithPose(close, 16 / 9, { x: 0, y: 0, z: 4.0 });
    expect(closeFeetNdc.y).toBeGreaterThanOrEqual(-0.88);

    const extremeTeamB = computeFpsCameraPose({
      humanPos: { x: 0, y: 0, z: -6.7 },
      ballPos: { x: 0, y: 1.5, z: 2.0 },
      ballSpeed: 8,
      actionState: 'idle',
      speedXZ: 0,
      stridePhase: 0,
      landingDip: 0,
      aimX: 0,
      slowMoActive: false,
      aspect: 16 / 9,
      teamSign: -1,
      zoom: 1.45,
    });
    expect(extremeTeamB.pos.z).toBeGreaterThanOrEqual(-12.4);
  });
});

describe('BroadcastCameraController', () => {
  it('defaults to tps, toggles cleanly to behind-player action POV with zoom, and returns to tps', () => {
    const camera = new THREE.PerspectiveCamera(46.5, 16 / 9, 0.1, 100);
    const controller = new BroadcastCameraController(camera);

    expect(controller.getMode()).toBe('tps');
    expect(controller.toggleMode()).toBe('fps');
    expect(controller.getMode()).toBe('fps');

    expect(controller.adjustFollowZoom(-1)).toBeCloseTo(0.72, 2);
    expect(controller.adjustFollowZoom(2)).toBeCloseTo(1.45, 2);
    controller.resetFollowZoom();
    expect(controller.getFollowZoom()).toBe(1.0);

    controller.update(0.016, new THREE.Vector3(0, 1.5, -2.5), 9, new THREE.Vector3(0.4, 0, 4.2), {
      actionState: 'idle',
      speedXZ: 0,
      aimX: 0,
    });

    expect(camera.position.z).toBeGreaterThan(7.5);
    expect(camera.position.y).toBeCloseTo(2.48, 1);
    expect(camera.fov).toBeGreaterThanOrEqual(66);

    expect(controller.toggleMode()).toBe('tps');
    controller.update(0.016, new THREE.Vector3(0, 1.5, -2.5), 9, new THREE.Vector3(0.4, 0, 4.2));
    expect(camera.position.y).toBeGreaterThan(8);
    expect(camera.position.z).toBeGreaterThan(12);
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

  it('supports zooming farther out and closer in HIGH (tps) mode via scroll zoom', () => {
    const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 100);
    const controller = new BroadcastCameraController(camera);

    expect(controller.getMode()).toBe('tps');
    expect(controller.adjustZoom(0.6)).toBeCloseTo(1.6, 2);
    expect(controller.adjustZoom(5)).toBeCloseTo(1.6, 2);

    controller.update(2.0, new THREE.Vector3(0, 1.0, 0), 5, new THREE.Vector3(0, 0, 4.0));
    expect(camera.position.z).toBeGreaterThan(19);
    expect(camera.position.y).toBeGreaterThan(8.8);
    expect(camera.fov).toBeGreaterThan(52);

    expect(controller.adjustZoom(-5)).toBeCloseTo(0.78, 2);
    controller.resetFollowZoom();
    expect(controller.getTpsZoom()).toBe(1.0);
  });
});
