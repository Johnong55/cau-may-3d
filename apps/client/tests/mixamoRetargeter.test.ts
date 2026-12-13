import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { CharacterJoints } from '../src/render/character/characterRig.js';
import {
  createMixamoRetargeter,
  mirrorSagittalQuat,
} from '../src/render/character/mixamoRetargeter.js';

function makeGroup(name: string, parent: THREE.Object3D, x = 0, y = 0, z = 0): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

function makeProxyRig(): { readonly root: THREE.Group; readonly joints: CharacterJoints } {
  const root = new THREE.Group();
  root.name = 'Root';
  const hips = makeGroup('Hips', root, 0, 0.7, 0);
  const spine = makeGroup('Spine', hips, 0, 0.08, 0);
  const chest = makeGroup('Chest', spine, 0, 0.12, 0);
  const neck = makeGroup('Neck', chest, 0, 0.28, 0);
  const head = makeGroup('Head', neck, 0, 0.21, 0);
  const leftUpperArm = makeGroup('LeftUpperArm', chest, -0.23, 0.22, 0);
  const leftLowerArm = makeGroup('LeftLowerArm', leftUpperArm, 0, -0.19, 0);
  const rightUpperArm = makeGroup('RightUpperArm', chest, 0.23, 0.22, 0);
  const rightLowerArm = makeGroup('RightLowerArm', rightUpperArm, 0, -0.19, 0);
  const leftUpperLeg = makeGroup('LeftUpperLeg', hips, -0.1, -0.04, 0);
  const leftLowerLeg = makeGroup('LeftLowerLeg', leftUpperLeg, 0, -0.34, 0);
  const leftFoot = makeGroup('LeftFoot', leftLowerLeg, 0, -0.34, 0);
  const rightUpperLeg = makeGroup('RightUpperLeg', hips, 0.1, -0.04, 0);
  const rightLowerLeg = makeGroup('RightLowerLeg', rightUpperLeg, 0, -0.34, 0);
  const rightFoot = makeGroup('RightFoot', rightLowerLeg, 0, -0.34, 0);
  const headbandTailL = makeGroup('HeadbandTailL', head, -0.05, 0.07, -0.24);
  const headbandTailR = makeGroup('HeadbandTailR', head, 0.05, 0.07, -0.24);

  return {
    root,
    joints: {
      root,
      hips,
      spine,
      chest,
      neck,
      head,
      leftUpperArm,
      leftLowerArm,
      rightUpperArm,
      rightLowerArm,
      leftUpperLeg,
      leftLowerLeg,
      leftFoot,
      rightUpperLeg,
      rightLowerLeg,
      rightFoot,
      headbandTailL,
      headbandTailR,
    },
  };
}

function makeSyntheticMixamoRig(): THREE.Group {
  const glbRoot = new THREE.Group();
  const node0 = new THREE.Group();
  node0.name = 'node_0';
  node0.rotation.y = -Math.PI / 2;
  glbRoot.add(node0);

  const armature = new THREE.Group();
  armature.name = 'Armature';
  node0.add(armature);

  const hips = makeGroup('mixamorig:Hips', armature, 0, 0.335, 0);
  hips.rotation.y = Math.PI / 2; // Compensate node0 so Hips faces +Z in world space

  const spine = makeGroup('mixamorig:Spine', hips, 0, 0.02, 0);
  const spine1 = makeGroup('mixamorig:Spine1', spine, 0, 0.05, 0);
  const spine2 = makeGroup('mixamorig:Spine2', spine1, 0, 0.06, 0);
  const neck = makeGroup('mixamorig:Neck', spine2, 0, 0.07, 0);
  makeGroup('mixamorig:Head', neck, 0, 0.05, 0);

  // Arms horizontal in T-pose (+X left, -X right)
  const leftArm = makeGroup('mixamorig:LeftArm', spine2, 0.07, 0.05, 0);
  leftArm.rotation.z = -Math.PI / 2; // Child +Y points along +X
  const leftForeArm = makeGroup('mixamorig:LeftForeArm', leftArm, 0, 0.08, 0);
  makeGroup('mixamorig:LeftHand', leftForeArm, 0, 0.08, 0);

  const rightArm = makeGroup('mixamorig:RightArm', spine2, -0.07, 0.05, 0);
  rightArm.rotation.z = Math.PI / 2; // Child +Y points along -X
  const rightForeArm = makeGroup('mixamorig:RightForeArm', rightArm, 0, 0.08, 0);
  makeGroup('mixamorig:RightHand', rightForeArm, 0, 0.08, 0);

  // Legs upside-down along +Y local axis (Mixamo flipped leg rest pose)
  const leftUpLeg = makeGroup('mixamorig:LeftUpLeg', hips, 0.057, -0.042, 0);
  leftUpLeg.rotation.z = Math.PI;
  const leftLeg = makeGroup('mixamorig:LeftLeg', leftUpLeg, 0, 0.1, 0);
  makeGroup('mixamorig:LeftFoot', leftLeg, 0, 0.125, 0);

  const rightUpLeg = makeGroup('mixamorig:RightUpLeg', hips, -0.057, -0.042, 0);
  rightUpLeg.rotation.z = Math.PI;
  const rightLeg = makeGroup('mixamorig:RightLeg', rightUpLeg, 0, 0.1, 0);
  makeGroup('mixamorig:RightFoot', rightLeg, 0, 0.125, 0);

  return glbRoot;
}

describe('mixamoRetargeter', () => {
  it('mirrors quaternions across the sagittal YZ plane preserving X pitch and inverting Y/Z', () => {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.85, 0.45, 0.6, 'XYZ'));
    const mirrored = mirrorSagittalQuat(q);
    expect(mirrored.x).toBeCloseTo(q.x, 6);
    expect(mirrored.y).toBeCloseTo(-q.y, 6);
    expect(mirrored.z).toBeCloseTo(-q.z, 6);
    expect(mirrored.w).toBeCloseTo(q.w, 6);
  });

  it('drops T-Pose arms downward cleanly, preserves upright torso, and kicks RightFoot forward/upward', () => {
    const proxy = makeProxyRig();
    const glbRoot = makeSyntheticMixamoRig();
    glbRoot.rotation.y = Math.PI; // Facing -Z on Team A side

    const retargeter = createMixamoRetargeter(glbRoot, proxy.root, proxy.joints);
    retargeter.sync();

    glbRoot.updateMatrixWorld(true);
    const armPos = new THREE.Vector3();
    const handPos = new THREE.Vector3();
    const headPos = new THREE.Vector3();
    const hipsPos = new THREE.Vector3();

    retargeter.bones.leftArm?.getWorldPosition(armPos);
    retargeter.bones.leftArm?.children[0]?.children[0]?.getWorldPosition(handPos);
    retargeter.bones.head?.getWorldPosition(headPos);
    retargeter.bones.hips?.getWorldPosition(hipsPos);

    // Arms dropped from horizontal T-Pose to hang downward (-Y)
    expect(handPos.y).toBeLessThan(armPos.y - 0.1);
    // Head remains above hips
    expect(headPos.y).toBeGreaterThan(hipsPos.y + 0.15);

    const restFootWorld = new THREE.Vector3();
    retargeter.bones.rightFoot?.getWorldPosition(restFootWorld);

    // Kick right leg forward (negative X euler pitch) and check RightFoot moves upward in world space
    proxy.joints.rightUpperLeg.rotation.set(-1.15, 0.3, 0.4);
    retargeter.sync();

    const kickedFootWorld = new THREE.Vector3();
    retargeter.bones.rightFoot?.getWorldPosition(kickedFootWorld);

    expect(Number.isFinite(kickedFootWorld.x)).toBe(true);
    expect(Number.isFinite(kickedFootWorld.y)).toBe(true);
    expect(Number.isFinite(kickedFootWorld.z)).toBe(true);
    expect(kickedFootWorld.y).toBeGreaterThan(restFootWorld.y + 0.08);
  });

  it('scales proxy hip height changes onto mixamorig:Hips without NaN', () => {
    const proxy = makeProxyRig();
    const glbRoot = makeSyntheticMixamoRig();
    const retargeter = createMixamoRetargeter(glbRoot, proxy.root, proxy.joints);

    const baseHipY = retargeter.bones.hips?.position.y ?? 0;
    proxy.joints.hips.position.y = 0.58; // Squat dip for chest trap
    retargeter.sync();

    const dippedHipY = retargeter.bones.hips?.position.y ?? 0;
    expect(Number.isFinite(dippedHipY)).toBe(true);
    expect(dippedHipY).toBeLessThan(baseHipY);
  });
});
