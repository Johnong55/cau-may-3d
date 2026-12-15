import * as THREE from 'three';
import type { GameConfig, PlayerState, TeamId } from '@caumay/sim';

function createRattanTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#eab308';
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 4;
    for (let i = -128; i < 256; i += 16) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 128, 128);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(i + 128, 0);
      ctx.lineTo(i, 128);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface PlayerCapsuleVisual {
  readonly root: THREE.Group;
  readonly body: THREE.Mesh;
  readonly shadow: THREE.Mesh;
}

export function createPlayerCapsule(team: TeamId, config: GameConfig): PlayerCapsuleVisual {
  const root = new THREE.Group();

  const radius = config.player.capsuleRadius;
  const totalHeight = config.player.capsuleHeight;
  const cylinderLen = Math.max(0.2, totalHeight - radius * 2);

  const bodyColor = team === 'A' ? 0x06b6d4 : 0xf97316;
  const visorColor = team === 'A' ? 0xfef08a : 0xf8fafc;

  const bodyGeo = new THREE.CapsuleGeometry(radius, cylinderLen, 8, 14);
  const bodyMat = new THREE.MeshStandardMaterial({
    color: bodyColor,
    roughness: 0.55,
    metalness: 0.05,
  });
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.position.y = totalHeight * 0.5;
  body.castShadow = true;
  root.add(body);

  // Direction visor so facing is clear in M1 placeholder capsules
  const visorGeo = new THREE.BoxGeometry(radius * 1.15, 0.14, 0.14);
  const visorMat = new THREE.MeshStandardMaterial({ color: visorColor, roughness: 0.3 });
  const visor = new THREE.Mesh(visorGeo, visorMat);
  visor.position.set(0, totalHeight * 0.78, radius * 0.85);
  body.add(visor);

  const shadowGeo = new THREE.CircleGeometry(radius * 1.15, 20);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x020617,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.position.y = 0.008;
  root.add(shadow);

  return { root, body, shadow };
}

export function updatePlayerCapsule(
  visual: PlayerCapsuleVisual,
  prev: PlayerState,
  curr: PlayerState,
  alpha: number,
  config: GameConfig,
): void {
  const x = prev.pos.x + (curr.pos.x - prev.pos.x) * alpha;
  const y = prev.pos.y + (curr.pos.y - prev.pos.y) * alpha;
  const z = prev.pos.z + (curr.pos.z - prev.pos.z) * alpha;

  visual.root.position.set(x, 0, z);
  visual.body.position.y = y + config.player.capsuleHeight * 0.5;
  visual.body.rotation.y = curr.facingYaw;

  if (curr.actionState === 'dive') {
    visual.body.rotation.x = 0.65;
  } else if (curr.actionState === 'spike_bicycle' || curr.actionState === 'spike_roll') {
    visual.body.rotation.x = -0.45;
  } else {
    visual.body.rotation.x = 0;
  }

  const shadowScale = Math.max(0.45, 1 - y * 0.22);
  visual.shadow.scale.setScalar(shadowScale);
}

export interface BallVisual {
  readonly mesh: THREE.Mesh;
  readonly shadow: THREE.Mesh;
  readonly landingRing: THREE.Mesh;
}

export function createBallVisual(config: GameConfig): BallVisual {
  const r = config.physics.ballRadius;
  const geo = new THREE.SphereGeometry(r, 20, 16);
  const mat = new THREE.MeshStandardMaterial({
    map: createRattanTexture(),
    roughness: 0.5,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;

  const shadowGeo = new THREE.CircleGeometry(r * 1.4, 18);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x020617,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
  });
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.position.y = 0.01;

  const ringGeo = new THREE.RingGeometry(0.14, 0.2, 24);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xfacc15,
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
  });
  const landingRing = new THREE.Mesh(ringGeo, ringMat);
  landingRing.position.y = 0.014;
  landingRing.visible = false;

  return { mesh, shadow, landingRing };
}

export interface AimReticleVisual {
  readonly group: THREE.Group;
  update(
    x: number,
    z: number,
    charge: number,
    active: boolean,
    isOwnHalf?: boolean,
    isSuperReady?: boolean,
  ): void;
}

export function createAimReticle(): AimReticleVisual {
  const group = new THREE.Group();
  const outerGeo = new THREE.RingGeometry(0.24, 0.3, 28);
  outerGeo.rotateX(-Math.PI / 2);
  const outerMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });
  const outer = new THREE.Mesh(outerGeo, outerMat);

  const innerGeo = new THREE.CircleGeometry(0.08, 16);
  innerGeo.rotateX(-Math.PI / 2);
  const innerMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });
  const inner = new THREE.Mesh(innerGeo, innerMat);

  group.add(outer);
  group.add(inner);
  group.position.y = 0.02;

  return {
    group,
    update(
      x: number,
      z: number,
      charge: number,
      active: boolean,
      isOwnHalf = false,
      isSuperReady = false,
    ): void {
      group.visible = active;
      group.position.x = x;
      group.position.z = z;
      const scale = isSuperReady && !isOwnHalf ? 1.55 : 1 + charge * 0.45;
      outer.scale.setScalar(scale);
      if (isOwnHalf) {
        outerMat.color.setHex(0x22c55e);
      } else if (isSuperReady) {
        outerMat.color.setHex(0xff3b30);
      } else {
        outerMat.color.setHex(charge > 0.65 ? 0xfacc15 : 0x38bdf8);
      }
    },
  };
}

export interface LocalPlayerMarker {
  readonly group: THREE.Group;
  update(
    dt: number,
    x: number,
    y: number,
    z: number,
    teamSign: 1 | -1,
    visible: boolean,
    showOverheadArrow: boolean,
    ballTargetPos?: { readonly x: number; readonly z: number } | null,
  ): void;
}

export function createLocalPlayerMarker(): LocalPlayerMarker {
  const group = new THREE.Group();
  group.visible = false;

  const floorGroup = new THREE.Group();
  floorGroup.position.y = 0.018;
  group.add(floorGroup);

  const innerRingGeo = new THREE.RingGeometry(0.46, 0.56, 36);
  innerRingGeo.rotateX(-Math.PI / 2);
  const innerRingMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  floorGroup.add(new THREE.Mesh(innerRingGeo, innerRingMat));

  const outerRingGeo = new THREE.RingGeometry(0.6, 0.68, 36);
  outerRingGeo.rotateX(-Math.PI / 2);
  const outerRingMat = new THREE.MeshBasicMaterial({
    color: 0xfacc15,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
  });
  const outerRing = new THREE.Mesh(outerRingGeo, outerRingMat);
  floorGroup.add(outerRing);

  const chevronGeo = new THREE.ConeGeometry(0.14, 0.22, 3);
  chevronGeo.rotateX(-Math.PI / 2);
  const chevronMat = new THREE.MeshBasicMaterial({
    color: 0xfacc15,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
  });
  const chevron = new THREE.Mesh(chevronGeo, chevronMat);
  chevron.position.set(0, 0.005, -0.78);
  floorGroup.add(chevron);

  const ballDirPivot = new THREE.Group();
  floorGroup.add(ballDirPivot);

  const ballDirGeo = new THREE.ConeGeometry(0.15, 0.28, 3);
  ballDirGeo.rotateX(Math.PI / 2);
  const ballDirMat = new THREE.MeshBasicMaterial({
    color: 0xf97316,
    transparent: true,
    opacity: 0.94,
    depthWrite: false,
  });
  const ballDirArrow = new THREE.Mesh(ballDirGeo, ballDirMat);
  ballDirArrow.position.set(0, 0.01, 0.96);
  ballDirPivot.add(ballDirArrow);
  ballDirPivot.visible = false;

  const arrowGeo = new THREE.ConeGeometry(0.11, 0.22, 4);
  arrowGeo.rotateX(Math.PI);
  const arrowMat = new THREE.MeshBasicMaterial({
    color: 0xfacc15,
    transparent: true,
    opacity: 0.95,
  });
  const overheadArrow = new THREE.Mesh(arrowGeo, arrowMat);
  overheadArrow.position.y = 1.9;
  group.add(overheadArrow);

  let elapsed = 0;

  return {
    group,
    update(
      dt: number,
      x: number,
      y: number,
      z: number,
      teamSign: 1 | -1,
      visible: boolean,
      showOverheadArrow: boolean,
      ballTargetPos: { readonly x: number; readonly z: number } | null = null,
    ): void {
      group.visible = visible;
      if (!visible) {
        return;
      }

      elapsed += dt;
      const pulse = 1 + Math.sin(elapsed * 4.5) * 0.06;
      outerRing.scale.setScalar(pulse);
      outerRingMat.opacity = 0.55 + Math.sin(elapsed * 4.5) * 0.2;

      floorGroup.position.set(x, 0.018, z);
      chevron.position.z = -0.78 * teamSign;
      chevron.rotation.y = teamSign > 0 ? 0 : Math.PI;

      if (ballTargetPos && ballTargetPos.z * teamSign > -0.35) {
        const dx = ballTargetPos.x - x;
        const dz = ballTargetPos.z - z;
        const dist = Math.hypot(dx, dz);
        const isBehind = dz * teamSign > 0.15;
        if (dist > 1.05 || (isBehind && dist > 0.45)) {
          ballDirPivot.visible = true;
          ballDirPivot.rotation.y = Math.atan2(dx, dz);
          ballDirMat.color.setHex(isBehind ? 0xff4500 : 0x38bdf8);
        } else {
          ballDirPivot.visible = false;
        }
      } else {
        ballDirPivot.visible = false;
      }

      overheadArrow.visible = showOverheadArrow;
      if (showOverheadArrow) {
        overheadArrow.position.set(x, y + 1.88 + Math.sin(elapsed * 5) * 0.06, z);
        overheadArrow.rotation.y = elapsed * 2.2;
      }
    },
  };
}

export interface ServeGuideVisual {
  readonly line: THREE.Line;
  update(
    fromX: number,
    fromY: number,
    fromZ: number,
    toX: number,
    toZ: number,
    charge: number,
    isSuperReady: boolean,
    visible: boolean,
  ): void;
}

export function createServeGuideVisual(config: GameConfig): ServeGuideVisual {
  const segments = 24;
  const pointCount = segments + 1;
  const positions = new Float32Array(pointCount * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  const mat = new THREE.LineDashedMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.45,
    dashSize: 0.32,
    gapSize: 0.2,
    depthWrite: false,
  });
  const line = new THREE.Line(geo, mat);
  line.frustumCulled = false;
  line.visible = false;

  return {
    line,
    update(
      fromX: number,
      fromY: number,
      fromZ: number,
      toX: number,
      toZ: number,
      charge: number,
      isSuperReady: boolean,
      visible: boolean,
    ): void {
      line.visible = visible;
      if (!visible) {
        return;
      }

      const endY = 0.04;
      const apexY = Math.max(config.court.netHeight + 0.55, 2.75 - charge * 0.65);
      for (let i = 0; i <= segments; i++) {
        const t = i / segments;
        const x = fromX + (toX - fromX) * t;
        const z = fromZ + (toZ - fromZ) * t;
        const baseLin = fromY + (endY - fromY) * t;
        const peakLift = Math.max(0, apexY - Math.max(fromY, endY));
        const y = baseLin + 4 * t * (1 - t) * peakLift;
        const idx = i * 3;
        positions[idx] = x;
        positions[idx + 1] = y;
        positions[idx + 2] = z;
      }

      const attr = geo.getAttribute('position');
      if (attr instanceof THREE.BufferAttribute) {
        attr.needsUpdate = true;
      }
      line.computeLineDistances();

      if (isSuperReady) {
        mat.color.setHex(0xff4500);
        mat.opacity = 0.78;
      } else if (charge > 0.05) {
        mat.color.setHex(0xfacc15);
        mat.opacity = 0.62;
      } else {
        mat.color.setHex(0x7dd3fc);
        mat.opacity = 0.42;
      }
    },
  };
}
