import * as THREE from 'three';
import type { TimingQuality } from '@caumay/sim';

interface ParticleSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  baseScale: number;
  color: THREE.Color;
}

const MAX_PARTICLES = 160;

export class InstancedVfxSystem {
  readonly mesh: THREE.InstancedMesh;
  private readonly slots: ParticleSlot[] = [];
  private cursor = 0;
  private qualityScale = 1;
  private readonly dummy = new THREE.Object3D();

  constructor() {
    const geo = new THREE.OctahedronGeometry(0.08, 0);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_PARTICLES);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;

    const zeroColor = new THREE.Color(0xffffff);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.slots.push({
        active: false,
        x: 0,
        y: -10,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        maxAge: 0.5,
        baseScale: 1,
        color: new THREE.Color(0xffffff),
      });
      this.dummy.position.set(0, -10, 0);
      this.dummy.scale.setScalar(0);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
      this.mesh.setColorAt(i, zeroColor);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) {
      this.mesh.instanceColor.needsUpdate = true;
    }
  }

  setQualityScale(scale: number): void {
    this.qualityScale = Math.max(0.25, Math.min(1, scale));
  }

  private spawn(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    maxAge: number,
    baseScale: number,
    hexColor: number,
  ): void {
    const slot = this.slots[this.cursor];
    this.cursor = (this.cursor + 1) % MAX_PARTICLES;
    if (!slot) {
      return;
    }
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.age = 0;
    slot.maxAge = maxAge;
    slot.baseScale = baseScale;
    slot.color.setHex(hexColor);
  }

  emitHitBurst(pos: THREE.Vector3, timing: TimingQuality, isSpike: boolean): void {
    const rawCount = isSpike ? 18 : timing === 'perfect' ? 14 : 9;
    const count = Math.max(3, Math.round(rawCount * this.qualityScale));
    const color = isSpike ? 0xf97316 : timing === 'perfect' ? 0xfacc15 : 0x38bdf8;
    const speedBase = isSpike ? 4.4 : 2.8;

    for (let i = 0; i < count; i++) {
      const theta = (i / count) * Math.PI * 2;
      const lift = ((i % 3) - 0.5) * 1.8;
      this.spawn(
        pos.x,
        pos.y,
        pos.z,
        Math.cos(theta) * speedBase,
        lift + 1.1,
        Math.sin(theta) * speedBase,
        isSpike ? 0.42 : 0.32,
        isSpike ? 1.25 : 0.9,
        color,
      );
    }
  }

  emitDustPuff(pos: THREE.Vector3, count = 8): void {
    const scaled = Math.max(2, Math.round(count * this.qualityScale));
    for (let i = 0; i < scaled; i++) {
      const theta = (i / scaled) * Math.PI * 2;
      this.spawn(
        pos.x + Math.cos(theta) * 0.1,
        Math.max(0.05, pos.y),
        pos.z + Math.sin(theta) * 0.1,
        Math.cos(theta) * 1.4,
        0.9 + (i % 2) * 0.5,
        Math.sin(theta) * 1.4,
        0.36,
        0.85,
        0xe2e8f0,
      );
    }
  }

  emitNetSpark(pos: THREE.Vector3, isTape: boolean): void {
    const count = isTape ? 12 : 7;
    const color = isTape ? 0xffffff : 0x94a3b8;
    for (let i = 0; i < count; i++) {
      const theta = (i / count) * Math.PI * 2;
      this.spawn(
        pos.x,
        pos.y,
        pos.z,
        Math.cos(theta) * 1.8,
        Math.sin(theta) * 1.8 + 0.6,
        (i % 2 === 0 ? 1 : -1) * 1.1,
        0.28,
        0.65,
        color,
      );
    }
  }

  update(dt: number): void {
    let anyUpdated = false;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      const s = this.slots[i];
      if (!s || !s.active) {
        continue;
      }
      anyUpdated = true;
      s.age += dt;
      if (s.age >= s.maxAge) {
        s.active = false;
        this.dummy.position.set(0, -10, 0);
        this.dummy.scale.setScalar(0);
        this.dummy.updateMatrix();
        this.mesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }

      s.vy -= 9.5 * dt;
      s.x += s.vx * dt;
      s.y = Math.max(0.02, s.y + s.vy * dt);
      s.z += s.vz * dt;

      const lifeFrac = 1 - s.age / s.maxAge;
      this.dummy.position.set(s.x, s.y, s.z);
      this.dummy.rotation.set(s.age * 7, s.age * 5, 0);
      this.dummy.scale.setScalar(s.baseScale * lifeFrac);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
      this.mesh.setColorAt(i, s.color);
    }

    if (anyUpdated) {
      this.mesh.instanceMatrix.needsUpdate = true;
      if (this.mesh.instanceColor) {
        this.mesh.instanceColor.needsUpdate = true;
      }
    }
  }
}
