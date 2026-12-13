import * as THREE from 'three';
import type { ActionState, BodyPart, HitActionType } from '@caumay/sim';

type KickStyle = 'kick' | 'serve' | 'spike' | 'block' | 'dive';

const REST_POS = new THREE.Vector3(0.34, -0.56, -0.58);
const REST_ROT = new THREE.Euler(0.25, -0.22, 0.12);
const KICK_DURATION_SEC = 0.34;

export class FirstPersonFootView {
  readonly group = new THREE.Group();

  private readonly legPivot = new THREE.Group();
  private readonly superRingMat: THREE.MeshBasicMaterial;
  private readonly superRing: THREE.Mesh;

  private kickTimer = 0;
  private kickStyle: KickStyle = 'kick';
  private isSuper = false;
  private stridePhase = 0;

  constructor() {
    this.group.visible = false;
    this.legPivot.position.copy(REST_POS);
    this.legPivot.rotation.copy(REST_ROT);
    this.group.add(this.legPivot);

    const shinMat = new THREE.MeshStandardMaterial({
      color: 0xfad7c4,
      roughness: 0.65,
      metalness: 0.02,
    });
    const sockMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.72,
      metalness: 0.02,
    });
    const stripeMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      roughness: 0.55,
      metalness: 0.05,
    });
    const shoeMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.42,
      metalness: 0.08,
    });
    const soleMat = new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      roughness: 0.65,
      metalness: 0.02,
    });

    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.048, 0.34, 14), shinMat);
    shin.position.set(0, 0.24, 0.02);
    this.legPivot.add(shin);

    const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.059, 0.051, 0.2, 14), sockMat);
    sock.position.set(0, 0.12, 0.02);
    this.legPivot.add(sock);

    const stripe1 = new THREE.Mesh(new THREE.CylinderGeometry(0.061, 0.06, 0.02, 14), stripeMat);
    stripe1.position.set(0, 0.205, 0.02);
    this.legPivot.add(stripe1);

    const stripe2 = new THREE.Mesh(new THREE.CylinderGeometry(0.061, 0.06, 0.018, 14), stripeMat);
    stripe2.position.set(0, 0.17, 0.02);
    this.legPivot.add(stripe2);

    const shoeGroup = new THREE.Group();
    shoeGroup.position.set(0, 0.01, -0.05);

    const upper = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.082, 0.24), shoeMat);
    upper.position.set(0, 0.02, 0);
    shoeGroup.add(upper);

    const toeCap = new THREE.Mesh(new THREE.SphereGeometry(0.058, 14, 12), sockMat);
    toeCap.scale.set(1, 0.72, 1.15);
    toeCap.position.set(0, 0.012, -0.105);
    shoeGroup.add(toeCap);

    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.122, 0.024, 0.26), soleMat);
    sole.position.set(0, -0.026, -0.005);
    shoeGroup.add(sole);

    const lacesStripe = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.018, 0.11), sockMat);
    lacesStripe.position.set(0, 0.062, -0.025);
    lacesStripe.rotation.x = 0.16;
    shoeGroup.add(lacesStripe);

    this.legPivot.add(shoeGroup);

    this.superRingMat = new THREE.MeshBasicMaterial({
      color: 0xff6b00,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.superRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.13, 0.018, 10, 24),
      this.superRingMat,
    );
    this.superRing.position.set(0, 0.03, -0.06);
    this.superRing.rotation.x = Math.PI * 0.5;
    this.legPivot.add(this.superRing);

    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = false;
        obj.receiveShadow = false;
        obj.frustumCulled = false;
      }
    });
  }

  triggerKick(actionType: HitActionType, bodyPart: BodyPart, superKick = false): void {
    if (bodyPart === 'chest' || bodyPart === 'head') {
      return;
    }
    this.kickTimer = KICK_DURATION_SEC;
    this.isSuper = superKick;
    if (actionType === 'serve') {
      this.kickStyle = 'serve';
    } else if (actionType === 'spike') {
      this.kickStyle = 'spike';
    } else if (actionType === 'block') {
      this.kickStyle = 'block';
    } else if (actionType === 'dive') {
      this.kickStyle = 'dive';
    } else {
      this.kickStyle = 'kick';
    }
  }

  update(dt: number, visible: boolean, actionState: ActionState, speedXZ: number): void {
    this.group.visible = visible;
    if (!visible) {
      return;
    }

    if (speedXZ > 0.25) {
      this.stridePhase += dt * Math.min(12, 4.5 + speedXZ * 1.4);
    }

    let targetX = REST_POS.x + Math.cos(this.stridePhase) * (speedXZ > 0.35 ? 0.025 : 0);
    let targetY = REST_POS.y + Math.sin(this.stridePhase * 2) * (speedXZ > 0.35 ? 0.025 : 0);
    let targetZ = REST_POS.z;

    let rotX = REST_ROT.x;
    let rotY = REST_ROT.y;
    let rotZ = REST_ROT.z;

    if (this.kickTimer > 0) {
      this.kickTimer = Math.max(0, this.kickTimer - dt);
      const u = 1 - this.kickTimer / KICK_DURATION_SEC;
      // Snappy wind-up -> whip strike -> smooth follow-through
      const arc = Math.sin(Math.min(1, u * 1.15) * Math.PI);

      if (this.kickStyle === 'spike' || this.kickStyle === 'serve') {
        targetX = 0.34 - arc * 0.38;
        targetY = -0.56 + arc * 0.44;
        targetZ = -0.58 - arc * 0.38;
        rotX = 0.25 + arc * 0.85;
        rotY = -0.22 - arc * 0.45;
        rotZ = 0.12 + arc * 0.55;
      } else if (this.kickStyle === 'block') {
        targetX = 0.24;
        targetY = -0.56 + arc * 0.4;
        targetZ = -0.58 - arc * 0.2;
        rotX = 0.05;
        rotY = -0.15;
        rotZ = -0.06;
      } else if (this.kickStyle === 'dive') {
        targetX = 0.34 - arc * 0.2;
        targetY = -0.56 + arc * 0.24;
        targetZ = -0.58 - arc * 0.46;
        rotX = 0.45 + arc * 0.65;
        rotY = -0.15;
        rotZ = 0.15;
      } else {
        targetX = 0.34 - arc * 0.32;
        targetY = -0.56 + arc * 0.38;
        targetZ = -0.58 - arc * 0.34;
        rotX = 0.25 + arc * 0.65;
        rotY = -0.22 - arc * 0.35;
        rotZ = 0.12 + arc * 0.42;
      }

      if (this.isSuper) {
        this.superRingMat.opacity = arc * 0.88;
        this.superRing.scale.setScalar(0.9 + arc * 0.65);
      } else {
        this.superRingMat.opacity = 0;
      }
    } else if (actionState === 'block') {
      targetX = 0.24;
      targetY = -0.18;
      targetZ = -0.76;
      rotX = 0.05;
      rotY = -0.15;
      rotZ = -0.06;
      this.superRingMat.opacity = 0;
    } else if (actionState === 'dive') {
      targetX = 0.14;
      targetY = -0.32;
      targetZ = -1.04;
      rotX = 0.85;
      rotY = -0.15;
      rotZ = 0.18;
      this.superRingMat.opacity = 0;
    } else {
      this.isSuper = false;
      this.superRingMat.opacity = 0;
    }

    const alpha = 1 - Math.exp(-22 * dt);
    this.legPivot.position.x += (targetX - this.legPivot.position.x) * alpha;
    this.legPivot.position.y += (targetY - this.legPivot.position.y) * alpha;
    this.legPivot.position.z += (targetZ - this.legPivot.position.z) * alpha;
    this.legPivot.rotation.x += (rotX - this.legPivot.rotation.x) * alpha;
    this.legPivot.rotation.y += (rotY - this.legPivot.rotation.y) * alpha;
    this.legPivot.rotation.z += (rotZ - this.legPivot.rotation.z) * alpha;
  }
}
