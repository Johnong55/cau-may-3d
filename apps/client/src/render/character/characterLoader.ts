import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinnedObject } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { BodyPart, PlayerRole, TeamId } from '@caumay/sim';
import { createSoftShadowTexture, type CharacterPalette } from '../toonMaterials.js';
import { CharacterAnimator } from './animationStateMachine.js';
import { createCuteChibiRig, stepHeadLookAngles, type CharacterRig } from './characterRig.js';
import { applyVolumeSquash, easeOutBack, springStep } from './easing.js';
import { createMixamoRetargeter } from './mixamoRetargeter.js';
import { aimBoneToward, solveTwoBoneIK } from './twoBoneIK.js';

export interface CharacterLoadOptions {
  readonly maxTextureSize?: number;
  readonly simplifiedMaterial?: boolean;
  readonly castMeshShadow?: boolean;
  readonly recolorForTeamB?: boolean;
}

export interface LoadedCharacterVisual {
  readonly rig: CharacterRig;
  readonly animator: CharacterAnimator;
  readonly source: 'procedural' | 'gltf';
}

const TARGET_MODEL_HEIGHT_M = 1.38;
const gltfCache = new Map<string, Promise<GLTF>>();
const optimizedTextureCache = new WeakMap<THREE.Texture, Map<string, THREE.CanvasTexture>>();

function loadCachedGltf(url: string): Promise<GLTF> {
  const existing = gltfCache.get(url);
  if (existing) {
    return existing;
  }
  const loader = new GLTFLoader();
  const promise = loader.loadAsync(url).catch((err) => {
    gltfCache.delete(url);
    throw err;
  });
  gltfCache.set(url, promise);
  return promise;
}

function getImageDims(tex: THREE.Texture): {
  readonly img: CanvasImageSource;
  readonly w: number;
  readonly h: number;
} | null {
  const img = tex.image as HTMLImageElement | HTMLCanvasElement | ImageBitmap | undefined;
  if (!img) {
    return null;
  }
  const w = 'naturalWidth' in img && img.naturalWidth > 0 ? img.naturalWidth : img.width;
  const h = 'naturalHeight' in img && img.naturalHeight > 0 ? img.naturalHeight : img.height;
  if (!w || !h) {
    return null;
  }
  return { img: img as CanvasImageSource, w, h };
}

function createOptimizedTexture(
  baseTex: THREE.Texture,
  maxDim: number,
  recolorTeamB: boolean,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const dims = getImageDims(baseTex);
  if (!dims) {
    return null;
  }

  let cacheForBase = optimizedTextureCache.get(baseTex);
  const key = `${maxDim}:${recolorTeamB ? 'B' : 'A'}`;
  const cached = cacheForBase?.get(key);
  if (cached) {
    return cached;
  }

  const longest = Math.max(dims.w, dims.h);
  const scale = longest > maxDim ? maxDim / longest : 1;
  const outW = Math.max(1, Math.round(dims.w * scale));
  const outH = Math.max(1, Math.round(dims.h * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }

  ctx.drawImage(dims.img, 0, 0, outW, outH);
  if (recolorTeamB) {
    const imageData = ctx.getImageData(0, 0, outW, outH);
    const data = imageData.data;

    // Recolor festive Santa red jersey/hat/shoes into emerald-teal while keeping skin, hair, fur trim, and eyes intact
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i] ?? 0;
      const g = data[i + 1] ?? 0;
      const b = data[i + 2] ?? 0;
      if (r > 115 && r > g * 1.38 && r > b * 1.38) {
        data[i] = Math.round(g * 0.62);
        data[i + 1] = Math.min(255, Math.round(r * 0.88 + g * 0.14));
        data[i + 2] = Math.min(255, Math.round(b * 0.72 + r * 0.54));
      }
    }
    ctx.putImageData(imageData, 0, 0);
  }

  const optimized = new THREE.CanvasTexture(canvas);
  optimized.colorSpace = baseTex.colorSpace;
  optimized.flipY = baseTex.flipY;
  optimized.wrapS = baseTex.wrapS;
  optimized.wrapT = baseTex.wrapT;
  optimized.generateMipmaps = true;
  optimized.needsUpdate = true;

  if (!cacheForBase) {
    cacheForBase = new Map();
    optimizedTextureCache.set(baseTex, cacheForBase);
  }
  cacheForBase.set(key, optimized);
  return optimized;
}

function createGlbRigWrapper(
  clonedScene: THREE.Object3D,
  proxyRig: CharacterRig,
  team: TeamId,
  options: CharacterLoadOptions,
): CharacterRig {
  const maxTextureSize = options.maxTextureSize ?? 1024;
  const simplifiedMaterial = options.simplifiedMaterial ?? false;
  const castMeshShadow = options.castMeshShadow ?? true;
  const recolorForTeamB = options.recolorForTeamB ?? false;
  const auxMaxSize = Math.min(512, maxTextureSize);
  const root = new THREE.Group();
  root.name = 'GlbCharacterRoot';

  const modelPivot = new THREE.Group();
  modelPivot.name = 'GlbModelPivot';
  root.add(modelPivot);

  // Measure unscaled vertical bounds and plant soles squarely on y = 0
  clonedScene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(clonedScene);
  const rawHeight = Math.max(0.2, box.max.y - box.min.y);
  const uniformScale = TARGET_MODEL_HEIGHT_M / rawHeight;
  const centerX = (box.min.x + box.max.x) * 0.5;
  const centerZ = (box.min.z + box.max.z) * 0.5;

  clonedScene.scale.setScalar(uniformScale);
  clonedScene.position.set(
    -centerX * uniformScale,
    -box.min.y * uniformScale,
    -centerZ * uniformScale,
  );
  modelPivot.add(clonedScene);

  clonedScene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = castMeshShadow;
      obj.receiveShadow = castMeshShadow;
      obj.frustumCulled = false;

      const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
      const updated = materials.map((mat) => {
        if (!(mat instanceof THREE.MeshStandardMaterial)) {
          return mat;
        }
        const clonedMat = mat.clone();
        clonedMat.envMapIntensity = 0.85;
        clonedMat.roughness = Math.max(0.38, Math.min(0.85, clonedMat.roughness));

        if (clonedMat.map) {
          const mapDims = getImageDims(clonedMat.map);
          const needsResize = mapDims !== null && Math.max(mapDims.w, mapDims.h) > maxTextureSize;
          const doRecolor = team === 'B' && recolorForTeamB;
          if (doRecolor || needsResize) {
            const optMap = createOptimizedTexture(clonedMat.map, maxTextureSize, doRecolor);
            if (optMap) {
              clonedMat.map = optMap;
            }
          }
        }

        if (simplifiedMaterial) {
          clonedMat.normalMap = null;
          clonedMat.roughnessMap = null;
          clonedMat.metalnessMap = null;
          clonedMat.roughness = 0.55;
          clonedMat.metalness = 0.05;
        } else {
          for (const key of ['normalMap', 'roughnessMap', 'metalnessMap'] as const) {
            const tex = clonedMat[key];
            if (!tex) continue;
            const d = getImageDims(tex);
            if (d && Math.max(d.w, d.h) > auxMaxSize) {
              const down = createOptimizedTexture(tex, auxMaxSize, false);
              if (down) {
                clonedMat[key] = down;
              }
            }
          }
        }

        clonedMat.needsUpdate = true;
        return clonedMat;
      });
      obj.material = Array.isArray(obj.material) ? updated : (updated[0] ?? obj.material);
    }
  });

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

  const retargeter = createMixamoRetargeter(clonedScene, proxyRig.root, proxyRig.joints);
  retargeter.sync();

  // Measure world-scaled Mixamo leg segment lengths for accurate Two-Bone IK
  root.updateMatrixWorld(true);
  const pHip = new THREE.Vector3();
  const pKnee = new THREE.Vector3();
  const pFoot = new THREE.Vector3();
  let upperLegLen = 0.18;
  let lowerLegLen = 0.22;
  if (retargeter.bones.rightUpLeg && retargeter.bones.rightLeg && retargeter.bones.rightFoot) {
    retargeter.bones.rightUpLeg.getWorldPosition(pHip);
    retargeter.bones.rightLeg.getWorldPosition(pKnee);
    retargeter.bones.rightFoot.getWorldPosition(pFoot);
    upperLegLen = Math.max(0.08, pHip.distanceTo(pKnee));
    lowerLegLen = Math.max(0.08, pKnee.distanceTo(pFoot));
  }

  // Foot energy ring attached cleanly near the Mixamo right foot
  const flashGeo = new THREE.TorusGeometry(0.18, 0.024, 10, 22);
  flashGeo.rotateX(Math.PI / 2);
  const flashMat = new THREE.MeshBasicMaterial({
    color: 0xffe066,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const footFlashRing = new THREE.Mesh(flashGeo, flashMat);
  footFlashRing.visible = false;
  if (retargeter.bones.rightFoot) {
    footFlashRing.scale.setScalar(1 / uniformScale);
    retargeter.bones.rightFoot.add(footFlashRing);
  } else {
    root.add(footFlashRing);
  }

  let squashSy = 1;
  let squashVel = 0;
  let squashTarget = 1;
  let squashRecoverTimer = 0;
  let footFlashTimer = 0;
  let headLookYaw = 0;
  let headLookPitch = 0;
  let runBouncePhase = 0;
  let idleBouncePhase = 0;

  const hipWorldPos = new THREE.Vector3();
  const kneeWorldPos = new THREE.Vector3();
  const chestWorldPos = new THREE.Vector3();
  const headWorldPos = new THREE.Vector3();
  const poleDir = new THREE.Vector3();
  const mixamoBoneAxis = new THREE.Vector3(0, 1, 0);
  const tmpLocalBall = new THREE.Vector3();

  return {
    root,
    joints: proxyRig.joints,
    shadow,
    upperLegLen,
    lowerLegLen,

    setMood: (): void => {
      // Texture-mapped facial expression on the Tripo GLB mesh stays crisp
    },

    setPalette: (): void => {
      // Team distinction handled via festive red/emerald texture recoloring
    },

    triggerFootFlash(hexColor = 0xffe066): void {
      flashMat.color.setHex(hexColor);
      footFlashTimer = 0.24;
      footFlashRing.visible = true;
    },

    triggerLandingSquash(intensity = 0.22): void {
      squashTarget = 1 - Math.min(0.26, intensity);
      squashRecoverTimer = 0.09;
    },

    triggerJumpStretch(): void {
      squashTarget = 1.15;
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
      proxyRig.joints.head.rotation.y = headLookYaw;
      proxyRig.joints.head.rotation.x = headLookPitch;
      proxyRig.joints.head.rotation.z = 0;
    },

    updateSecondaryMotion(dt: number, speedXZ = 0, velY = 0): void {
      if (squashRecoverTimer > 0) {
        squashRecoverTimer = Math.max(0, squashRecoverTimer - dt);
        if (squashRecoverTimer === 0) {
          squashTarget = 1;
        }
      } else if (speedXZ > 0.35 && Math.abs(velY) < 0.25) {
        runBouncePhase += dt * (4.2 + speedXZ * 1.65);
        const hopWave = Math.sin(runBouncePhase * 2);
        squashTarget = 1 + 0.075 * hopWave;
        modelPivot.position.y = Math.max(0, hopWave) * 0.065 * Math.min(1, speedXZ / 4.5);
      } else if (Math.abs(velY) < 0.15) {
        idleBouncePhase += dt * 5.4;
        squashTarget = 1 + 0.032 * Math.sin(idleBouncePhase);
        modelPivot.position.y *= Math.exp(-16 * dt);
      } else {
        squashTarget = 1;
        modelPivot.position.y *= Math.exp(-16 * dt);
      }
      const sp = springStep(squashSy, squashTarget, squashVel, 220, 18, dt);
      squashSy = sp.value;
      squashVel = sp.vel;
      applyVolumeSquash(modelPivot, squashSy);

      if (footFlashTimer > 0) {
        footFlashTimer = Math.max(0, footFlashTimer - dt);
        const t = easeOutBack(1 - footFlashTimer / 0.24);
        flashMat.opacity = (footFlashTimer / 0.24) * 0.85;
        const baseScale = retargeter.bones.rightFoot ? 1 / uniformScale : 1;
        footFlashRing.scale.setScalar(baseScale * (1 + t * 0.9));
        if (footFlashTimer <= 0) {
          footFlashRing.visible = false;
        }
      }
    },

    syncPose(): void {
      retargeter.sync();
    },

    applyContactIK(bodyPart: BodyPart, ballWorldPos: THREE.Vector3, weight: number): void {
      if (weight <= 0.01) {
        return;
      }
      root.updateMatrixWorld(true);

      const { rightUpLeg, rightLeg, head, spine2 } = retargeter.bones;
      if ((bodyPart === 'foot' || bodyPart === 'knee') && rightUpLeg && rightLeg) {
        rightUpLeg.getWorldPosition(hipWorldPos);
        poleDir.set(0, 0.25, 1).applyQuaternion(root.quaternion).normalize();

        const ik = solveTwoBoneIK(hipWorldPos, ballWorldPos, upperLegLen, lowerLegLen, poleDir);
        const upperTarget = bodyPart === 'knee' ? ballWorldPos : ik.midPos;
        aimBoneToward(rightUpLeg, hipWorldPos, upperTarget, mixamoBoneAxis, weight * 0.85);

        if (bodyPart === 'foot') {
          rightUpLeg.updateMatrixWorld(true);
          rightLeg.getWorldPosition(kneeWorldPos);
          aimBoneToward(rightLeg, kneeWorldPos, ik.endPos, mixamoBoneAxis, weight * 0.9);
        }
      } else if (bodyPart === 'head' && head) {
        head.getWorldPosition(headWorldPos);
        aimBoneToward(head, headWorldPos, ballWorldPos, mixamoBoneAxis, weight * 0.45);
      } else if ((bodyPart === 'chest' || bodyPart === 'shoulder') && spine2) {
        spine2.getWorldPosition(chestWorldPos);
        aimBoneToward(spine2, chestWorldPos, ballWorldPos, mixamoBoneAxis, weight * 0.3);
      }
    },
  };
}

/**
 * Swappable character asset loader:
 * - When glbUrl is provided, loads & caches the rigged GLB via GLTFLoader + SkeletonUtils.clone,
 *   binds our MixamoRetargeter + Two-Bone IK, and recolors Team B jerseys automatically.
 * - Falls back seamlessly to our procedural stylized chibi rig if offline/unloaded.
 */
export async function loadCharacterVisual(
  palette: CharacterPalette,
  glbUrl?: string,
  role: PlayerRole = 'tekong',
  team: TeamId = 'A',
  options: CharacterLoadOptions = {},
): Promise<LoadedCharacterVisual> {
  const proxyRig = createCuteChibiRig(palette, role);
  if (!glbUrl || typeof window === 'undefined') {
    return {
      rig: proxyRig,
      animator: new CharacterAnimator(proxyRig.root),
      source: 'procedural',
    };
  }

  try {
    const gltf = await loadCachedGltf(glbUrl);
    const clonedScene = cloneSkinnedObject(gltf.scene);
    const glbRig = createGlbRigWrapper(clonedScene, proxyRig, team, options);
    const animator = new CharacterAnimator(proxyRig.root);
    return {
      rig: glbRig,
      animator,
      source: 'gltf',
    };
  } catch {
    return {
      rig: proxyRig,
      animator: new CharacterAnimator(proxyRig.root),
      source: 'procedural',
    };
  }
}
