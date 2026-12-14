import * as THREE from 'three';
import type { GameConfig, StrikeReadiness } from '@caumay/sim';
import { applyVolumeSquash, springStep } from './character/easing.js';
import { createPuffyMaterial, createSoftShadowTexture } from './toonMaterials.js';

function createRattanBallTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Rich warm woven rattan gold base
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(0, 0, 256, 256);

    // Subtle tournament crimson & cream accent strips along the weave
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 6;
    for (let i = -256; i < 512; i += 64) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 256, 256);
      ctx.stroke();
    }

    // Diagonal bamboo/rattan weave shading
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 5;
    for (let i = -256; i < 512; i += 32) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 256, 256);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(i + 256, 0);
      ctx.lineTo(i, 256);
      ctx.stroke();
    }

    ctx.strokeStyle = '#fef3c7';
    ctx.lineWidth = 3;
    for (let i = -256; i < 512; i += 32) {
      ctx.beginPath();
      ctx.moveTo(i + 6, 0);
      ctx.lineTo(i + 262, 256);
      ctx.stroke();
    }

    // Authentic hollow Sepak Takraw weave cutouts revealing the dark core
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = '#000000';
    for (let y = 16; y < 256; y += 32) {
      for (let x = 16; x < 256; x += 32) {
        const ox = (y / 32) % 2 === 0 ? x : (x + 16) % 256;
        ctx.beginPath();
        ctx.arc(ox, y, 5.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const TRAIL_POINTS = 22;

export class BallEffects {
  readonly group = new THREE.Group();
  readonly ballPivot = new THREE.Group();
  readonly mesh: THREE.Mesh;
  readonly shadow: THREE.Mesh;
  readonly landingRing: THREE.Mesh;
  readonly dropLine: THREE.Mesh;
  readonly strikeHalo: THREE.Mesh;
  readonly trailMesh: THREE.Mesh;

  private readonly trailHistory: THREE.Vector3[] = [];
  private readonly trailPositions = new Float32Array(TRAIL_POINTS * 2 * 3);
  private readonly trailMat: THREE.MeshBasicMaterial;
  private readonly landingRingMat: THREE.MeshBasicMaterial;
  private readonly dropLineMat: THREE.MeshBasicMaterial;
  private readonly strikeHaloMat: THREE.MeshBasicMaterial;
  private readonly ballMat: THREE.MeshStandardMaterial;
  private activeTrailPoints = TRAIL_POINTS;
  private superShotActive = false;

  private squashSy = 1;
  private squashVel = 0;
  private squashTarget = 1;
  private squashTimer = 0;
  private pulseTime = 0;
  private readonly tempVel = new THREE.Vector3();
  private readonly tempSide = new THREE.Vector3();
  private readonly tempView = new THREE.Vector3();
  private readonly camPosTmp = new THREE.Vector3();

  constructor(config: GameConfig) {
    const visualR = config.physics.ballRadius * 1.28;
    const ballGeo = new THREE.SphereGeometry(visualR, 28, 22);
    this.ballMat = createPuffyMaterial(0xffffff, {
      map: createRattanBallTexture(),
      roughness: 0.42,
      clearcoat: 0.35,
      sheen: 0.25,
    });
    this.ballMat.alphaTest = 0.45;
    this.ballMat.side = THREE.DoubleSide;
    this.ballMat.emissive.setHex(0x5c2400);
    this.ballMat.emissiveIntensity = 0.32;
    this.mesh = new THREE.Mesh(ballGeo, this.ballMat);
    this.mesh.castShadow = true;

    // Dark warm inner core visible through real rattan cutouts
    const coreMesh = new THREE.Mesh(
      new THREE.SphereGeometry(visualR * 0.84, 18, 14),
      createPuffyMaterial(0x2b1407, { roughness: 0.85, clearcoat: 0 }),
    );
    this.mesh.add(coreMesh);

    // 3 interlocking 3D woven bands for unmistakable Sepak Takraw silhouette & clear spin read
    const ribGeo = new THREE.TorusGeometry(visualR * 1.005, visualR * 0.085, 8, 28);
    const ribGoldMat = createPuffyMaterial(0xfbbf24, { roughness: 0.38, clearcoat: 0.4 });
    const ribRedMat = createPuffyMaterial(0xdc2626, { roughness: 0.4, clearcoat: 0.35 });

    const ribA = new THREE.Mesh(ribGeo, ribGoldMat);
    ribA.rotation.set(Math.PI / 4, 0, 0);
    this.mesh.add(ribA);

    const ribB = new THREE.Mesh(ribGeo, ribGoldMat);
    ribB.rotation.set(0, Math.PI / 4, Math.PI / 2);
    this.mesh.add(ribB);

    const ribC = new THREE.Mesh(ribGeo, ribRedMat);
    ribC.rotation.set(-Math.PI / 4, Math.PI / 4, 0);
    this.mesh.add(ribC);

    this.ballPivot.add(this.mesh);
    this.group.add(this.ballPivot);

    // Soft radial contact shadow
    const shadowGeo = new THREE.PlaneGeometry(visualR * 4.2, visualR * 4.2);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: createSoftShadowTexture(),
      transparent: true,
      depthWrite: false,
    });
    this.shadow = new THREE.Mesh(shadowGeo, shadowMat);
    this.shadow.position.y = 0.01;
    this.group.add(this.shadow);

    const ringGeo = new THREE.RingGeometry(0.24, 0.36, 28);
    ringGeo.rotateX(-Math.PI / 2);
    this.landingRingMat = new THREE.MeshBasicMaterial({
      color: 0xffe066,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    this.landingRing = new THREE.Mesh(ringGeo, this.landingRingMat);
    this.landingRing.position.y = 0.015;
    this.landingRing.visible = false;

    const dotGeo = new THREE.CircleGeometry(0.08, 16);
    dotGeo.rotateX(-Math.PI / 2);
    const dotMesh = new THREE.Mesh(dotGeo, this.landingRingMat);
    dotMesh.position.y = 0.002;
    this.landingRing.add(dotMesh);
    this.group.add(this.landingRing);

    const dropGeo = new THREE.CylinderGeometry(0.012, 0.012, 1, 6);
    this.dropLineMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    this.dropLine = new THREE.Mesh(dropGeo, this.dropLineMat);
    this.dropLine.visible = false;
    this.group.add(this.dropLine);

    const haloGeo = new THREE.RingGeometry(visualR * 1.55, visualR * 2.15, 28);
    this.strikeHaloMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.strikeHalo = new THREE.Mesh(haloGeo, this.strikeHaloMat);
    this.strikeHalo.visible = false;
    this.group.add(this.strikeHalo);

    for (let i = 0; i < TRAIL_POINTS; i++) {
      this.trailHistory.push(new THREE.Vector3());
    }
    const indices: number[] = [];
    for (let i = 0; i < TRAIL_POINTS - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(this.trailPositions, 3));
    trailGeo.setIndex(indices);

    this.trailMat = new THREE.MeshBasicMaterial({
      color: 0xfff3b0,
      transparent: true,
      opacity: 0.48,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.trailMesh = new THREE.Mesh(trailGeo, this.trailMat);
    this.trailMesh.frustumCulled = false;
    this.group.add(this.trailMesh);
  }

  setMaxTrailPoints(count: number): void {
    this.activeTrailPoints = Math.max(6, Math.min(TRAIL_POINTS, Math.round(count)));
    this.trailMesh.geometry.setDrawRange(0, (this.activeTrailPoints - 1) * 6);
  }

  resetTrail(pos: THREE.Vector3): void {
    for (const p of this.trailHistory) {
      p.copy(pos);
    }
  }

  triggerSquash(intensity = 0.35): void {
    this.squashTarget = Math.max(0.62, 1 - intensity);
    this.squashTimer = 0.065;
  }

  setSuperShot(active: boolean): void {
    this.superShotActive = active;
    this.ballMat.emissiveIntensity = active ? 0.78 : 0.32;
    this.ballMat.emissive.setHex(active ? 0x992600 : 0x5c2400);
  }

  update(
    dt: number,
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    inPlay: boolean,
    camera: THREE.Camera,
    landingPos: THREE.Vector3 | null,
    strikeReadiness: StrikeReadiness = 'none',
  ): void {
    this.pulseTime += dt;
    this.ballPivot.position.copy(pos);

    if (inPlay && strikeReadiness !== 'none') {
      this.strikeHalo.visible = true;
      this.strikeHalo.position.copy(pos);
      this.strikeHalo.quaternion.copy(camera.quaternion);
      if (strikeReadiness === 'volley') {
        const pulse = 1.25 + Math.sin(this.pulseTime * 14) * 0.16;
        this.strikeHalo.scale.setScalar(pulse);
        this.strikeHaloMat.color.setHex(0xfacc15);
        this.strikeHaloMat.opacity = 0.92;
      } else {
        const pulse = 1.0 + Math.sin(this.pulseTime * 9) * 0.08;
        this.strikeHalo.scale.setScalar(pulse);
        this.strikeHaloMat.color.setHex(0x22d3ee);
        this.strikeHaloMat.opacity = 0.7;
      }
    } else {
      this.strikeHalo.visible = false;
    }

    this.mesh.rotation.x += vel.z * dt * 1.45;
    this.mesh.rotation.z -= vel.x * dt * 1.45;

    // Volume-preserving squash & stretch spring
    if (this.squashTimer > 0) {
      this.squashTimer = Math.max(0, this.squashTimer - dt);
      if (this.squashTimer === 0) {
        this.squashTarget = 1;
      }
    } else {
      const speed = vel.length();
      this.squashTarget = 1 + Math.min(0.16, speed * 0.006);
    }
    const sp = springStep(this.squashSy, this.squashTarget, this.squashVel, 280, 20, dt);
    this.squashSy = sp.value;
    this.squashVel = sp.vel;
    applyVolumeSquash(this.ballPivot, this.squashSy);

    // Vertical height drop-line from ball to ground shadow for depth readability
    if (inPlay && pos.y > 0.35) {
      this.dropLine.visible = true;
      this.dropLine.position.set(pos.x, pos.y * 0.5, pos.z);
      this.dropLine.scale.set(1, Math.max(0.05, pos.y), 1);
      if (strikeReadiness === 'volley') {
        this.dropLineMat.color.setHex(0xfacc15);
        this.dropLineMat.opacity = 0.55;
      } else if (strikeReadiness === 'ready') {
        this.dropLineMat.color.setHex(0x22d3ee);
        this.dropLineMat.opacity = 0.45;
      } else {
        this.dropLineMat.color.setHex(0xfef08a);
        this.dropLineMat.opacity = 0.24;
      }
    } else {
      this.dropLine.visible = false;
    }

    // Ground contact shadow
    this.shadow.position.set(pos.x, 0.01, pos.z);
    const shadowScale = Math.max(0.35, 1 - pos.y * 0.16);
    this.shadow.scale.setScalar(shadowScale);

    // Landing prediction ring
    if (landingPos && inPlay) {
      this.landingRing.visible = true;
      this.landingRing.position.set(landingPos.x, 0.015, landingPos.z);
      const pulse = 1 + Math.sin(this.pulseTime * 9) * 0.12;
      this.landingRing.scale.setScalar(pulse);
      this.landingRingMat.color.setHex(
        strikeReadiness === 'volley' ? 0xfacc15 : landingPos.z > 0 ? 0xff6b6b : 0xffe066,
      );
    } else {
      this.landingRing.visible = false;
    }

    if (!inPlay) {
      this.trailMesh.visible = false;
      this.setSuperShot(false);
      this.resetTrail(pos);
      return;
    }

    for (let i = TRAIL_POINTS - 1; i > 0; i--) {
      const curr = this.trailHistory[i];
      const prev = this.trailHistory[i - 1];
      if (curr && prev) {
        curr.copy(prev);
      }
    }
    this.trailHistory[0]?.copy(pos);

    const speed = vel.length();
    this.trailMesh.visible = speed > 2.2;
    if (!this.trailMesh.visible) {
      return;
    }

    if (this.superShotActive) {
      this.trailMat.color.setHex(0xff4500);
      this.trailMat.opacity = 0.85;
    } else {
      this.trailMat.color.setHex(speed > 13.5 ? 0xff7b54 : 0xfff3b0);
      this.trailMat.opacity = Math.min(0.62, speed * 0.035);
    }

    this.camPosTmp.copy(camera.position);
    const ptCount = this.activeTrailPoints;
    for (let i = 0; i < ptCount; i++) {
      const pt = this.trailHistory[i] ?? pos;
      const nextPt = this.trailHistory[Math.min(ptCount - 1, i + 1)] ?? pt;
      this.tempVel.subVectors(pt, nextPt);
      if (this.tempVel.lengthSq() < 1e-6) {
        this.tempVel.set(0, 1, 0);
      }
      this.tempView.subVectors(this.camPosTmp, pt).normalize();
      this.tempSide.crossVectors(this.tempVel, this.tempView).normalize();

      const frac = 1 - i / (ptCount - 1);
      const halfWidth = (this.superShotActive ? 0.135 : 0.055) * frac * frac;

      const idx = i * 6;
      this.trailPositions[idx] = pt.x - this.tempSide.x * halfWidth;
      this.trailPositions[idx + 1] = pt.y - this.tempSide.y * halfWidth;
      this.trailPositions[idx + 2] = pt.z - this.tempSide.z * halfWidth;

      this.trailPositions[idx + 3] = pt.x + this.tempSide.x * halfWidth;
      this.trailPositions[idx + 4] = pt.y + this.tempSide.y * halfWidth;
      this.trailPositions[idx + 5] = pt.z + this.tempSide.z * halfWidth;
    }

    const attr = this.trailMesh.geometry.getAttribute('position');
    if (attr instanceof THREE.BufferAttribute) {
      attr.needsUpdate = true;
    }
  }
}
