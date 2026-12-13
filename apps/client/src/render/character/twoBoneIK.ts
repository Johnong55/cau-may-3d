import * as THREE from 'three';

export interface TwoBoneIKResult {
  readonly midPos: THREE.Vector3;
  readonly endPos: THREE.Vector3;
  readonly upperAngleRad: number;
  readonly bendAngleRad: number;
  readonly reachable: boolean;
}

function clampVal(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function solveTwoBoneIK(
  rootPos: THREE.Vector3,
  targetPos: THREE.Vector3,
  upperLen: number,
  lowerLen: number,
  poleDir: THREE.Vector3,
): TwoBoneIKResult {
  const toTarget = new THREE.Vector3().subVectors(targetPos, rootPos);
  const rawDist = toTarget.length();
  const minDist = Math.abs(upperLen - lowerLen) + 1e-4;
  const maxDist = upperLen + lowerLen - 1e-4;
  const reachable = rawDist >= minDist && rawDist <= maxDist;

  const forward =
    rawDist > 1e-6 ? toTarget.clone().multiplyScalar(1 / rawDist) : new THREE.Vector3(0, -1, 0);

  const dClamped = clampVal(
    rawDist,
    Math.abs(upperLen - lowerLen) + 0.015,
    (upperLen + lowerLen) * 0.996,
  );

  const cosA = clampVal(
    (upperLen * upperLen + dClamped * dClamped - lowerLen * lowerLen) / (2 * upperLen * dClamped),
    -1,
    1,
  );
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));

  const cosB = clampVal(
    (upperLen * upperLen + lowerLen * lowerLen - dClamped * dClamped) / (2 * upperLen * lowerLen),
    -1,
    1,
  );

  // Project pole direction onto plane perpendicular to forward
  const bendDir = poleDir.clone().addScaledVector(forward, -poleDir.dot(forward));
  if (bendDir.lengthSq() < 1e-6) {
    // Deterministic fallback perpendicular vector
    const fallbackAxis =
      Math.abs(forward.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
    bendDir.crossVectors(forward, fallbackAxis);
  }
  bendDir.normalize();

  const midPos = rootPos
    .clone()
    .addScaledVector(forward, upperLen * cosA)
    .addScaledVector(bendDir, upperLen * sinA);

  const endPos = rootPos.clone().addScaledVector(forward, dClamped);

  return {
    midPos,
    endPos,
    upperAngleRad: Math.acos(cosA),
    bendAngleRad: Math.acos(cosB),
    reachable,
  };
}

/**
 * Rotates a bone smoothly in its parent's local frame so `localBoneAxis` points toward `worldTo`.
 */
export function aimBoneToward(
  bone: THREE.Object3D,
  worldFrom: THREE.Vector3,
  worldTo: THREE.Vector3,
  localBoneAxis: THREE.Vector3,
  weight: number,
): void {
  if (weight <= 0.001) {
    return;
  }
  const desiredWorldDir = new THREE.Vector3().subVectors(worldTo, worldFrom);
  if (desiredWorldDir.lengthSq() < 1e-6) {
    return;
  }
  desiredWorldDir.normalize();

  const parentWorldQuat = new THREE.Quaternion();
  if (bone.parent) {
    bone.parent.getWorldQuaternion(parentWorldQuat);
  }

  const boneWorldQuat = new THREE.Quaternion();
  bone.getWorldQuaternion(boneWorldQuat);

  const currentWorldDir = localBoneAxis.clone().applyQuaternion(boneWorldQuat).normalize();
  const deltaWorldQuat = new THREE.Quaternion().setFromUnitVectors(
    currentWorldDir,
    desiredWorldDir,
  );
  const targetWorldQuat = deltaWorldQuat.multiply(boneWorldQuat);
  const targetLocalQuat = parentWorldQuat.clone().invert().multiply(targetWorldQuat);

  bone.quaternion.slerp(targetLocalQuat, clampVal(weight, 0, 1));
}
