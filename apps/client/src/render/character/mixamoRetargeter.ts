import * as THREE from 'three';
import type { CharacterJoints } from './characterRig.js';

export interface MixamoBones {
  readonly hips: THREE.Object3D | null;
  readonly spine: THREE.Object3D | null;
  readonly spine1: THREE.Object3D | null;
  readonly spine2: THREE.Object3D | null;
  readonly neck: THREE.Object3D | null;
  readonly head: THREE.Object3D | null;
  readonly leftArm: THREE.Object3D | null;
  readonly leftForeArm: THREE.Object3D | null;
  readonly rightArm: THREE.Object3D | null;
  readonly rightForeArm: THREE.Object3D | null;
  readonly leftUpLeg: THREE.Object3D | null;
  readonly leftLeg: THREE.Object3D | null;
  readonly leftFoot: THREE.Object3D | null;
  readonly rightUpLeg: THREE.Object3D | null;
  readonly rightLeg: THREE.Object3D | null;
  readonly rightFoot: THREE.Object3D | null;
}

export interface MixamoRetargeter {
  readonly bones: MixamoBones;
  sync(): void;
}

interface MappedBoneEntry {
  readonly bone: THREE.Object3D;
  readonly proxyJoint: THREE.Object3D;
  readonly secondaryProxyJoint: THREE.Object3D | undefined;
  readonly slerpAlpha: number | undefined;
  readonly restWorldQ: THREE.Quaternion;
  readonly armOffsetQ: THREE.Quaternion | null;
}

const PROXY_REST_HIPS_Y = 0.7;

/**
 * Mirrors a rotation across the YZ sagittal plane (x -> -x).
 * Pitch (rx) stays identical; yaw (ry) and roll (rz) invert cleanly so our
 * +X kicking leg / abductions map onto Mixamo's anatomical -X Right limb.
 */
export function mirrorSagittalQuat(
  src: THREE.Quaternion,
  out: THREE.Quaternion = new THREE.Quaternion(),
): THREE.Quaternion {
  return out.set(src.x, -src.y, -src.z, src.w);
}

function findMixamoBone(root: THREE.Object3D, suffix: string): THREE.Object3D | null {
  let found: THREE.Object3D | null = null;
  root.traverse((obj) => {
    if (found) return;
    if (
      obj.name === `mixamorig:${suffix}` ||
      obj.name === `mixamorig${suffix}` ||
      obj.name === suffix
    ) {
      found = obj;
    }
  });
  return found;
}

export function createMixamoRetargeter(
  glbRoot: THREE.Object3D,
  proxyRoot: THREE.Object3D,
  proxyJoints: CharacterJoints,
): MixamoRetargeter {
  // Capture rest-pose orientations in glbRoot-local space
  glbRoot.updateMatrixWorld(true);
  const invGlbRestQ = new THREE.Quaternion();
  glbRoot.getWorldQuaternion(invGlbRestQ).invert();

  const bones: MixamoBones = {
    hips: findMixamoBone(glbRoot, 'Hips'),
    spine: findMixamoBone(glbRoot, 'Spine'),
    spine1: findMixamoBone(glbRoot, 'Spine1'),
    spine2: findMixamoBone(glbRoot, 'Spine2'),
    neck: findMixamoBone(glbRoot, 'Neck'),
    head: findMixamoBone(glbRoot, 'Head'),
    leftArm: findMixamoBone(glbRoot, 'LeftArm'),
    leftForeArm: findMixamoBone(glbRoot, 'LeftForeArm'),
    rightArm: findMixamoBone(glbRoot, 'RightArm'),
    rightForeArm: findMixamoBone(glbRoot, 'RightForeArm'),
    leftUpLeg: findMixamoBone(glbRoot, 'LeftUpLeg'),
    leftLeg: findMixamoBone(glbRoot, 'LeftLeg'),
    leftFoot: findMixamoBone(glbRoot, 'LeftFoot'),
    rightUpLeg: findMixamoBone(glbRoot, 'RightUpLeg'),
    rightLeg: findMixamoBone(glbRoot, 'RightLeg'),
    rightFoot: findMixamoBone(glbRoot, 'RightFoot'),
  };

  const restHipsPos = bones.hips ? bones.hips.position.clone() : new THREE.Vector3(0, 0.33, 0);
  const leftArmDropQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -1.34);
  const rightArmDropQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 1.34);

  const captureRest = (bone: THREE.Object3D | null): THREE.Quaternion => {
    const q = new THREE.Quaternion();
    if (bone) {
      bone.getWorldQuaternion(q).premultiply(invGlbRestQ);
    }
    return q;
  };

  // Strict top-down order so parent world matrices are current when computing each child
  const entries: MappedBoneEntry[] = [];
  const pushEntry = (
    bone: THREE.Object3D | null,
    proxyJoint: THREE.Object3D,
    armOffsetQ: THREE.Quaternion | null = null,
    secondaryProxyJoint?: THREE.Object3D,
    slerpAlpha?: number,
  ): void => {
    if (!bone) return;
    entries.push({
      bone,
      proxyJoint,
      secondaryProxyJoint,
      slerpAlpha,
      restWorldQ: captureRest(bone),
      armOffsetQ,
    });
  };

  pushEntry(bones.hips, proxyJoints.hips);
  pushEntry(bones.spine, proxyJoints.hips, null, proxyJoints.spine, 0.35);
  pushEntry(bones.spine1, proxyJoints.hips, null, proxyJoints.spine, 0.7);
  pushEntry(bones.spine2, proxyJoints.spine);
  pushEntry(bones.neck, proxyJoints.neck);
  pushEntry(bones.head, proxyJoints.head);

  pushEntry(bones.leftArm, proxyJoints.leftUpperArm, leftArmDropQ);
  pushEntry(bones.leftForeArm, proxyJoints.leftLowerArm, leftArmDropQ);
  pushEntry(bones.rightArm, proxyJoints.rightUpperArm, rightArmDropQ);
  pushEntry(bones.rightForeArm, proxyJoints.rightLowerArm, rightArmDropQ);

  pushEntry(bones.leftUpLeg, proxyJoints.leftUpperLeg);
  pushEntry(bones.leftLeg, proxyJoints.leftLowerLeg);
  pushEntry(bones.leftFoot, proxyJoints.leftFoot);
  pushEntry(bones.rightUpLeg, proxyJoints.rightUpperLeg);
  pushEntry(bones.rightLeg, proxyJoints.rightLowerLeg);
  pushEntry(bones.rightFoot, proxyJoints.rightFoot);

  const glbWorldQ = new THREE.Quaternion();
  const invProxyRootQ = new THREE.Quaternion();
  const proxyWorldQ = new THREE.Quaternion();
  const proxySecondWorldQ = new THREE.Quaternion();
  const mirroredQ = new THREE.Quaternion();
  const mirroredSecondQ = new THREE.Quaternion();
  const targetModelQ = new THREE.Quaternion();
  const targetSceneQ = new THREE.Quaternion();
  const parentSceneQ = new THREE.Quaternion();

  return {
    bones,

    sync(): void {
      proxyRoot.updateMatrixWorld(true);
      proxyRoot.getWorldQuaternion(invProxyRootQ).invert();

      glbRoot.updateMatrixWorld(true);
      glbRoot.getWorldQuaternion(glbWorldQ);

      if (bones.hips) {
        const dy = proxyJoints.hips.position.y - PROXY_REST_HIPS_Y;
        const heightScale = restHipsPos.y / PROXY_REST_HIPS_Y;
        bones.hips.position.set(restHipsPos.x, restHipsPos.y + dy * heightScale, restHipsPos.z);
      }

      for (const entry of entries) {
        entry.proxyJoint.getWorldQuaternion(proxyWorldQ).premultiply(invProxyRootQ);
        mirrorSagittalQuat(proxyWorldQ, mirroredQ);

        if (entry.secondaryProxyJoint && entry.slerpAlpha !== undefined) {
          entry.secondaryProxyJoint
            .getWorldQuaternion(proxySecondWorldQ)
            .premultiply(invProxyRootQ);
          mirrorSagittalQuat(proxySecondWorldQ, mirroredSecondQ);
          mirroredQ.slerp(mirroredSecondQ, entry.slerpAlpha);
        }

        targetModelQ.copy(mirroredQ);
        if (entry.armOffsetQ) {
          targetModelQ.multiply(entry.armOffsetQ);
        }
        targetModelQ.multiply(entry.restWorldQ);

        targetSceneQ.copy(glbWorldQ).multiply(targetModelQ);

        const parent = entry.bone.parent;
        if (parent) {
          parent.updateMatrixWorld(false);
          parent.getWorldQuaternion(parentSceneQ);
          entry.bone.quaternion.copy(parentSceneQ.invert().multiply(targetSceneQ));
        } else {
          entry.bone.quaternion.copy(targetSceneQ);
        }
      }

      glbRoot.updateMatrixWorld(true);
    },
  };
}
