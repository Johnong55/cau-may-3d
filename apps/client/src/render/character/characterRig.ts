import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { BodyPart, PlayerRole } from '@caumay/sim';
import {
  createJerseyNumberTexture,
  createPuffyMaterial,
  createSoftShadowTexture,
  type CharacterPalette,
} from '../toonMaterials.js';
import { applyVolumeSquash, easeOutBack, easeOutCubic, seg, springStep } from './easing.js';
import { aimBoneToward, solveTwoBoneIK } from './twoBoneIK.js';

export type CharacterMood = 'normal' | 'focus' | 'happy' | 'sad';

export interface CharacterJoints {
  readonly root: THREE.Group;
  readonly hips: THREE.Group;
  readonly spine: THREE.Group;
  readonly chest: THREE.Group;
  readonly neck: THREE.Group;
  readonly head: THREE.Group;
  readonly leftUpperArm: THREE.Group;
  readonly leftLowerArm: THREE.Group;
  readonly rightUpperArm: THREE.Group;
  readonly rightLowerArm: THREE.Group;
  readonly leftUpperLeg: THREE.Group;
  readonly leftLowerLeg: THREE.Group;
  readonly leftFoot: THREE.Group;
  readonly rightUpperLeg: THREE.Group;
  readonly rightLowerLeg: THREE.Group;
  readonly rightFoot: THREE.Group;
  readonly headbandTailL: THREE.Group;
  readonly headbandTailR: THREE.Group;
}

export interface CharacterRig {
  readonly root: THREE.Group;
  readonly joints: CharacterJoints;
  readonly shadow: THREE.Mesh;
  readonly upperLegLen: number;
  readonly lowerLegLen: number;
  updateSecondaryMotion(dt: number, speedXZ: number, velY: number): void;
  lookAtBall(ballWorldPos: THREE.Vector3, dt: number, enabled?: boolean): void;
  triggerLandingSquash(intensity?: number): void;
  triggerJumpStretch(): void;
  applyContactIK(bodyPart: BodyPart, ballWorldPos: THREE.Vector3, weight: number): void;
  setPalette(palette: CharacterPalette): void;
  setMood(mood: CharacterMood): void;
  triggerFootFlash(hexColor?: number): void;
  syncPose?(): void;
}

export function stepHeadLookAngles(
  prevYaw: number,
  prevPitch: number,
  localBallX: number,
  localBallY: number,
  localBallZ: number,
  dt: number,
  enabled = true,
): { readonly yaw: number; readonly pitch: number } {
  const lerpFactor = 1 - Math.exp(-8 * dt);
  if (!enabled) {
    return {
      yaw: prevYaw + (0 - prevYaw) * lerpFactor,
      pitch: prevPitch + (0 - prevPitch) * lerpFactor,
    };
  }
  const dy = localBallY - 1.35;
  const dz = Math.max(0.45, localBallZ);
  const desiredYaw = Math.max(-0.45, Math.min(0.45, Math.atan2(localBallX, dz)));
  const desiredPitch = Math.max(-0.32, Math.min(0.24, -Math.atan2(dy, Math.hypot(localBallX, dz))));
  return {
    yaw: prevYaw + (desiredYaw - prevYaw) * lerpFactor,
    pitch: prevPitch + (desiredPitch - prevPitch) * lerpFactor,
  };
}

function makeJoint(name: string, parent: THREE.Object3D, x = 0, y = 0, z = 0): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

export function createCuteChibiRig(
  initialPalette: CharacterPalette,
  role: PlayerRole = 'tekong',
): CharacterRig {
  const root = new THREE.Group();
  root.name = 'Root';

  const upperLegLen = 0.34;
  const lowerLegLen = 0.34;

  const skinMat = createPuffyMaterial(initialPalette.skin, { roughness: 0.45, clearcoat: 0.25 });
  const hairMat = createPuffyMaterial(initialPalette.hair, { roughness: 0.48, clearcoat: 0.3 });
  const headbandMat = createPuffyMaterial(initialPalette.headband, { roughness: 0.42 });
  const shortsMat = createPuffyMaterial(initialPalette.shorts, { roughness: 0.5 });
  const shoeMat = createPuffyMaterial(initialPalette.shoePrimary, {
    roughness: 0.4,
    clearcoat: 0.5,
  });
  const soleMat = createPuffyMaterial(0xfffdf8, { roughness: 0.45 });
  const sockMat = createPuffyMaterial(0xfffaf0, { roughness: 0.5 });
  const kneepadMat = createPuffyMaterial(0x1f2937, { roughness: 0.5 });
  const scleraMat = createPuffyMaterial(0xffffff, { roughness: 0.2, clearcoat: 0.6 });
  const pupilMat = createPuffyMaterial(0x141b2d, { roughness: 0.15, clearcoat: 0.8 });
  const sparkleMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const blushMat = createPuffyMaterial(0xff8fab, {
    transparent: true,
    opacity: 0.68,
    roughness: 0.6,
    clearcoat: 0,
  });

  let jerseyTex = createJerseyNumberTexture(
    initialPalette.jerseyPrimary,
    initialPalette.jerseyTrim,
    initialPalette.number,
  );
  const jerseyMat = createPuffyMaterial(0xffffff, { map: jerseyTex, roughness: 0.48 });
  const trimMat = createPuffyMaterial(initialPalette.jerseyTrim, { roughness: 0.42 });

  // Soft radial contact shadow
  const shadowGeo = new THREE.PlaneGeometry(0.95, 0.95);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: createSoftShadowTexture(),
    transparent: true,
    depthWrite: false,
  });
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.position.y = 0.009;
  root.add(shadow);

  // Hips (parent of whole character + squash/stretch pivot)
  const hips = makeJoint('Hips', root, 0, 0.72, 0);

  const pelvisMesh = new THREE.Mesh(new THREE.SphereGeometry(0.19, 24, 16), shortsMat);
  pelvisMesh.scale.set(1.02, 0.72, 0.94);
  pelvisMesh.position.y = 0.02;
  pelvisMesh.castShadow = true;
  hips.add(pelvisMesh);

  // Spine & Chest (capsule torso)
  const spine = makeJoint('Spine', hips, 0, 0.08, 0);
  const chest = makeJoint('Chest', spine, 0, 0.12, 0);

  const torsoGeo = new THREE.CapsuleGeometry(0.185, 0.24, 8, 22);
  const torsoMesh = new THREE.Mesh(torsoGeo, jerseyMat);
  torsoMesh.position.y = 0.1;
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  chest.add(torsoMesh);

  const collarGeo = new THREE.TorusGeometry(0.125, 0.028, 10, 20);
  collarGeo.rotateX(Math.PI / 2);
  const collarMesh = new THREE.Mesh(collarGeo, trimMat);
  collarMesh.position.y = 0.27;
  chest.add(collarMesh);

  // Neck & Milo-inspired Puffy Chibi Head
  const neck = makeJoint('Neck', chest, 0, 0.28, 0);
  const neckMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.06, 6, 12), skinMat);
  neckMesh.position.y = 0.03;
  neck.add(neckMesh);

  const head = makeJoint('Head', neck, 0, 0.21, 0);

  const headGeo = new THREE.SphereGeometry(0.245, 32, 22);
  const headMesh = new THREE.Mesh(headGeo, skinMat);
  headMesh.scale.set(1.04, 0.96, 0.98);
  headMesh.castShadow = true;
  head.add(headMesh);

  const earGeo = new THREE.SphereGeometry(0.052, 14, 10);
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(earGeo, skinMat);
    ear.position.set(side * 0.235, -0.02, 0);
    ear.castShadow = true;
    head.add(ear);
  }

  // Eyes placed ~60% up the face with white sclera spheres, glossy pupils & eased blink scale
  const eyeWhiteGeo = new THREE.SphereGeometry(0.052, 18, 14);
  const pupilGeo = new THREE.SphereGeometry(0.03, 14, 10);
  const sparkleGeo = new THREE.SphereGeometry(0.011, 8, 8);
  const browGeo = new THREE.CapsuleGeometry(0.011, 0.052, 6, 10);
  browGeo.rotateZ(Math.PI / 2);

  const eyeGroups: THREE.Group[] = [];
  const brows: THREE.Mesh[] = [];

  for (const side of [-1, 1]) {
    const eyeGroup = new THREE.Group();
    eyeGroup.position.set(side * 0.09, 0.018, 0.205);
    head.add(eyeGroup);

    const sclera = new THREE.Mesh(eyeWhiteGeo, scleraMat);
    sclera.scale.set(0.92, 1.12, 0.65);
    eyeGroup.add(sclera);

    const pupil = new THREE.Mesh(pupilGeo, pupilMat);
    pupil.scale.set(0.95, 1.08, 0.72);
    pupil.position.set(0, 0.002, 0.022);
    eyeGroup.add(pupil);

    const sparkle = new THREE.Mesh(sparkleGeo, sparkleMat);
    sparkle.position.set(0.012, 0.018, 0.04);
    eyeGroup.add(sparkle);

    eyeGroups.push(eyeGroup);

    const brow = new THREE.Mesh(browGeo, hairMat);
    brow.position.set(side * 0.092, 0.088, 0.222);
    brow.rotation.z = side * -0.08;
    head.add(brow);
    brows.push(brow);

    // Soft flattened rosy blush spheres
    const blush = new THREE.Mesh(new THREE.SphereGeometry(0.042, 14, 10), blushMat);
    blush.scale.set(1.32, 0.72, 0.45);
    blush.position.set(side * 0.135, -0.045, 0.2);
    blush.rotation.y = side * 0.42;
    head.add(blush);
  }

  const smile = new THREE.Mesh(
    new THREE.TorusGeometry(0.044, 0.01, 10, 18, Math.PI * 0.8),
    pupilMat,
  );
  smile.position.set(0, -0.068, 0.226);
  smile.rotation.set(0.14, 0, Math.PI * 1.08);
  head.add(smile);

  // Puffy overlapping-sphere hair cap + rounded bangs (zero sharp cones!)
  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.26, 28, 20, 0, Math.PI * 2, 0, Math.PI * 0.56),
    hairMat,
  );
  hairCap.position.set(0, 0.02, -0.02);
  hairCap.rotation.x = -0.22;
  hairCap.castShadow = true;
  head.add(hairCap);

  const hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.23, 20, 14), hairMat);
  hairBack.position.set(0, -0.02, -0.055);
  hairBack.scale.set(1.02, 0.96, 0.92);
  head.add(hairBack);

  // Cloud-like puffy front bangs
  const bangGeo = new THREE.SphereGeometry(0.072, 14, 10);
  for (const [bx, by, bz] of [
    [-0.1, 0.14, 0.2],
    [0, 0.155, 0.215],
    [0.1, 0.14, 0.2],
  ] as const) {
    const bang = new THREE.Mesh(bangGeo, hairMat);
    bang.scale.set(1.15, 0.8, 0.72);
    bang.position.set(bx, by, bz);
    head.add(bang);
  }

  if (role === 'feeder') {
    const bun = new THREE.Mesh(new THREE.SphereGeometry(0.095, 16, 12), hairMat);
    bun.position.set(0, 0.12, -0.27);
    head.add(bun);
  } else if (role === 'striker') {
    for (const [sx, sy] of [
      [-0.045, 0.265],
      [0.05, 0.275],
    ] as const) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(0.062, 14, 10), hairMat);
      puff.scale.set(0.85, 1.35, 0.85);
      puff.position.set(sx, sy, -0.02);
      head.add(puff);
    }
  } else {
    const ahoge = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.07, 6, 10), hairMat);
    ahoge.position.set(0.02, 0.275, -0.02);
    ahoge.rotation.z = -0.38;
    head.add(ahoge);
  }

  // Sporty headband + rounded ribbon tails
  const bandGeo = new THREE.TorusGeometry(0.248, 0.028, 10, 24);
  bandGeo.rotateX(Math.PI / 2);
  const band = new THREE.Mesh(bandGeo, headbandMat);
  band.position.set(0, 0.085, 0);
  band.rotation.x = -0.1;
  head.add(band);

  const tailGeo = new THREE.CapsuleGeometry(0.02, 0.14, 6, 10);
  tailGeo.rotateX(Math.PI / 2);
  const headbandTailL = makeJoint('HeadbandTailL', head, -0.055, 0.075, -0.24);
  const tailMeshL = new THREE.Mesh(tailGeo, headbandMat);
  tailMeshL.position.set(0, 0, -0.08);
  headbandTailL.add(tailMeshL);

  const headbandTailR = makeJoint('HeadbandTailR', head, 0.055, 0.075, -0.24);
  const tailMeshR = new THREE.Mesh(tailGeo, headbandMat);
  tailMeshR.position.set(0, 0, -0.08);
  headbandTailR.add(tailMeshR);

  // Arms with rounded deltoid shoulders, wrist sweatbands & sphere hands
  function buildArm(
    side: -1 | 1,
    prefix: 'Left' | 'Right',
  ): {
    upper: THREE.Group;
    lower: THREE.Group;
  } {
    const upper = makeJoint(`${prefix}UpperArm`, chest, side * 0.23, 0.22, 0);

    const deltoid = new THREE.Mesh(new THREE.SphereGeometry(0.078, 16, 12), jerseyMat);
    deltoid.castShadow = true;
    upper.add(deltoid);

    const upperMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.13, 6, 14), skinMat);
    upperMesh.position.y = -0.095;
    upperMesh.castShadow = true;
    upper.add(upperMesh);

    const lower = makeJoint(`${prefix}LowerArm`, upper, 0, -0.19, 0);
    const lowerMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.12, 6, 14), skinMat);
    lowerMesh.position.y = -0.08;
    lowerMesh.castShadow = true;
    lower.add(lowerMesh);

    const wristBand = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.015, 8, 16), headbandMat);
    wristBand.rotation.x = Math.PI / 2;
    wristBand.position.y = -0.13;
    lower.add(wristBand);

    const handMesh = new THREE.Mesh(new THREE.SphereGeometry(0.058, 16, 12), skinMat);
    handMesh.position.y = -0.18;
    handMesh.castShadow = true;
    lower.add(handMesh);

    return { upper, lower };
  }

  const leftArm = buildArm(-1, 'Left');
  const rightArm = buildArm(1, 'Right');

  // Legs + Puffy Kneepads + RoundedBoxGeometry Chunky Sneakers
  function buildLeg(
    side: -1 | 1,
    prefix: 'Left' | 'Right',
  ): {
    upper: THREE.Group;
    lower: THREE.Group;
    foot: THREE.Group;
  } {
    const upper = makeJoint(`${prefix}UpperLeg`, hips, side * 0.105, -0.04, 0);

    const shortLegMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.082, 0.1, 6, 14), shortsMat);
    shortLegMesh.position.y = -0.06;
    shortLegMesh.castShadow = true;
    upper.add(shortLegMesh);

    const thighMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.064, 0.18, 6, 14), skinMat);
    thighMesh.position.y = -0.18;
    thighMesh.castShadow = true;
    upper.add(thighMesh);

    const lower = makeJoint(`${prefix}LowerLeg`, upper, 0, -upperLegLen, 0);

    const kneepad = new THREE.Mesh(new THREE.SphereGeometry(0.072, 14, 10), kneepadMat);
    kneepad.scale.set(1.0, 0.9, 1.15);
    kneepad.position.set(0, -0.015, 0.015);
    lower.add(kneepad);

    const shinMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.18, 6, 14), sockMat);
    shinMesh.position.y = -0.17;
    shinMesh.castShadow = true;
    lower.add(shinMesh);

    const sockStripe = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.013, 8, 16), trimMat);
    sockStripe.rotation.x = Math.PI / 2;
    sockStripe.position.y = -0.095;
    lower.add(sockStripe);

    const foot = makeJoint(`${prefix}Foot`, lower, 0, -lowerLegLen, 0);
    const shoeMesh = new THREE.Mesh(new RoundedBoxGeometry(0.135, 0.095, 0.23, 5, 0.042), shoeMat);
    shoeMesh.position.set(0, -0.02, 0.042);
    shoeMesh.castShadow = true;
    foot.add(shoeMesh);

    const soleMesh = new THREE.Mesh(new RoundedBoxGeometry(0.144, 0.036, 0.242, 4, 0.016), soleMat);
    soleMesh.position.set(0, -0.055, 0.042);
    soleMesh.castShadow = true;
    foot.add(soleMesh);

    return { upper, lower, foot };
  }

  const leftLeg = buildLeg(-1, 'Left');
  const rightLeg = buildLeg(1, 'Right');

  // Strike-foot energy ring
  const flashGeo = new THREE.TorusGeometry(0.17, 0.022, 10, 22);
  flashGeo.rotateX(Math.PI / 2);
  const flashMat = new THREE.MeshBasicMaterial({
    color: 0xffe066,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const footFlashRing = new THREE.Mesh(flashGeo, flashMat);
  footFlashRing.visible = false;
  rightLeg.foot.add(footFlashRing);

  const joints: CharacterJoints = {
    root,
    hips,
    spine,
    chest,
    neck,
    head,
    leftUpperArm: leftArm.upper,
    leftLowerArm: leftArm.lower,
    rightUpperArm: rightArm.upper,
    rightLowerArm: rightArm.lower,
    leftUpperLeg: leftLeg.upper,
    leftLowerLeg: leftLeg.lower,
    leftFoot: leftLeg.foot,
    rightUpperLeg: rightLeg.upper,
    rightLowerLeg: rightLeg.lower,
    rightFoot: rightLeg.foot,
    headbandTailL,
    headbandTailR,
  };

  let blinkElapsed = 0;
  let nextBlinkTime = 2.4;
  let secondaryPhase = 0;
  let footFlashTimer = 0;
  let moodTimer = 0;

  // Volume-preserving squash/stretch spring state
  let squashSy = 1;
  let squashVel = 0;
  let squashTarget = 1;
  let squashRecoverTimer = 0;

  // Head look-at smoothing
  let headLookYaw = 0;
  let headLookPitch = 0;

  const hipWorldPos = new THREE.Vector3();
  const kneeWorldPos = new THREE.Vector3();
  const chestWorldPos = new THREE.Vector3();
  const headWorldPos = new THREE.Vector3();
  const poleDir = new THREE.Vector3();
  const downAxis = new THREE.Vector3(0, -1, 0);
  const upAxis = new THREE.Vector3(0, 1, 0);
  const tmpLocalBall = new THREE.Vector3();

  function applyMoodInternal(mood: CharacterMood): void {
    const browL = brows[0];
    const browR = brows[1];
    if (!browL || !browR) return;
    if (mood === 'focus') {
      browL.rotation.z = 0.28;
      browR.rotation.z = -0.28;
      smile.rotation.z = Math.PI * 1.08;
    } else if (mood === 'happy') {
      browL.rotation.z = -0.22;
      browR.rotation.z = 0.22;
      smile.scale.set(1.22, 1.22, 1);
      smile.rotation.z = Math.PI * 1.08;
    } else if (mood === 'sad') {
      browL.rotation.z = -0.32;
      browR.rotation.z = 0.32;
      smile.scale.set(0.85, 0.85, 1);
      smile.rotation.z = Math.PI * 0.1;
    } else {
      browL.rotation.z = 0.08;
      browR.rotation.z = -0.08;
      smile.scale.set(1, 1, 1);
      smile.rotation.z = Math.PI * 1.08;
    }
  }

  return {
    root,
    joints,
    shadow,
    upperLegLen,
    lowerLegLen,

    setMood(mood: CharacterMood): void {
      applyMoodInternal(mood);
      moodTimer = mood === 'normal' ? 0 : 1.25;
    },

    triggerFootFlash(hexColor = 0xffe066): void {
      flashMat.color.setHex(hexColor);
      footFlashTimer = 0.24;
      footFlashRing.visible = true;
    },

    triggerLandingSquash(intensity = 0.22): void {
      squashTarget = 1 - Math.min(0.28, intensity);
      squashRecoverTimer = 0.09;
    },

    triggerJumpStretch(): void {
      squashTarget = 1.16;
      squashRecoverTimer = 0.11;
    },

    lookAtBall(ballWorldPos: THREE.Vector3, dt: number, enabled = true): void {
      tmpLocalBall.copy(ballWorldPos);
      root.worldToLocal(tmpLocalBall);
      const next = stepHeadLookAngles(
        headLookYaw,
        headLookPitch,
        tmpLocalBall.x,
        tmpLocalBall.y,
        tmpLocalBall.z,
        dt,
        enabled,
      );
      headLookYaw = next.yaw;
      headLookPitch = next.pitch;
      if (!enabled) {
        return;
      }
      head.rotation.y = headLookYaw;
      head.rotation.x = headLookPitch;
      head.rotation.z = 0;
    },

    updateSecondaryMotion(dt: number, speedXZ: number, velY: number): void {
      secondaryPhase += dt * (4.5 + speedXZ * 2.2);
      const flutter = Math.sin(secondaryPhase) * (0.14 + Math.min(speedXZ, 6) * 0.06);
      const lift = Math.max(-0.4, Math.min(0.6, -velY * 0.08));
      headbandTailL.rotation.x = 0.25 + flutter + lift;
      headbandTailL.rotation.y = -0.25 + Math.cos(secondaryPhase * 0.8) * 0.14;
      headbandTailR.rotation.x = 0.25 - flutter + lift;
      headbandTailR.rotation.y = 0.25 - Math.cos(secondaryPhase * 0.8) * 0.14;

      // Volume-preserving squash & stretch spring + easeOutBack recovery
      if (squashRecoverTimer > 0) {
        squashRecoverTimer = Math.max(0, squashRecoverTimer - dt);
        if (squashRecoverTimer === 0) {
          squashTarget = 1;
        }
      }
      const sp = springStep(squashSy, squashTarget, squashVel, 220, 18, dt);
      squashSy = sp.value;
      squashVel = sp.vel;
      applyVolumeSquash(hips, squashSy);

      if (footFlashTimer > 0) {
        footFlashTimer = Math.max(0, footFlashTimer - dt);
        const t = easeOutBack(1 - footFlashTimer / 0.24);
        flashMat.opacity = (footFlashTimer / 0.24) * 0.85;
        footFlashRing.scale.setScalar(1 + t * 0.9);
        if (footFlashTimer <= 0) {
          footFlashRing.visible = false;
        }
      }

      if (moodTimer > 0) {
        moodTimer = Math.max(0, moodTimer - dt);
        if (moodTimer <= 0) {
          applyMoodInternal('normal');
        }
      }

      // Smooth eased blink (close -> brief hold -> open)
      blinkElapsed += dt;
      let blinkAmt = 0;
      if (blinkElapsed >= nextBlinkTime && blinkElapsed <= nextBlinkTime + 0.16) {
        const localT = blinkElapsed - nextBlinkTime;
        blinkAmt =
          seg(localT, 0, 0.055, easeOutCubic) * (1 - seg(localT, 0.085, 0.16, easeOutCubic));
      } else if (blinkElapsed > nextBlinkTime + 0.16) {
        blinkElapsed = 0;
        nextBlinkTime = 2.2 + ((secondaryPhase * 1.7) % 2.4);
      }
      for (const eg of eyeGroups) {
        eg.scale.y = 1 - 0.86 * blinkAmt;
      }
    },

    applyContactIK(bodyPart: BodyPart, ballWorldPos: THREE.Vector3, weight: number): void {
      if (weight <= 0.01) {
        return;
      }
      root.updateMatrixWorld(true);

      if (bodyPart === 'foot' || bodyPart === 'knee') {
        rightLeg.upper.getWorldPosition(hipWorldPos);
        poleDir.set(0, 0.25, 1).applyQuaternion(root.quaternion).normalize();

        const ik = solveTwoBoneIK(hipWorldPos, ballWorldPos, upperLegLen, lowerLegLen, poleDir);

        const upperTarget = bodyPart === 'knee' ? ballWorldPos : ik.midPos;
        aimBoneToward(rightLeg.upper, hipWorldPos, upperTarget, downAxis, weight * 0.9);

        if (bodyPart === 'foot') {
          rightLeg.upper.updateMatrixWorld(true);
          rightLeg.lower.getWorldPosition(kneeWorldPos);
          aimBoneToward(rightLeg.lower, kneeWorldPos, ik.endPos, downAxis, weight * 0.95);
        }
      } else if (bodyPart === 'head') {
        head.getWorldPosition(headWorldPos);
        aimBoneToward(head, headWorldPos, ballWorldPos, upAxis, weight * 0.55);
      } else if (bodyPart === 'chest' || bodyPart === 'shoulder') {
        chest.getWorldPosition(chestWorldPos);
        aimBoneToward(spine, chestWorldPos, ballWorldPos, upAxis, weight * 0.35);
      }
    },

    setPalette(palette: CharacterPalette): void {
      skinMat.color.setHex(palette.skin);
      hairMat.color.setHex(palette.hair);
      headbandMat.color.setHex(palette.headband);
      shortsMat.color.setHex(palette.shorts);
      shoeMat.color.setHex(palette.shoePrimary);
      trimMat.color.set(palette.jerseyTrim);
      const oldTex = jerseyTex;
      jerseyTex = createJerseyNumberTexture(
        palette.jerseyPrimary,
        palette.jerseyTrim,
        palette.number,
      );
      jerseyMat.map = jerseyTex;
      jerseyMat.needsUpdate = true;
      oldTex.dispose();
    },
  };
}
