import * as THREE from 'three';
import type { ActionState, TeamId } from '@caumay/sim';

export type CameraMode = 'tps' | 'fps';

export interface FpsCameraInput {
  readonly humanPos: { readonly x: number; readonly y: number; readonly z: number };
  readonly ballPos: { readonly x: number; readonly y: number; readonly z: number };
  readonly ballSpeed: number;
  readonly actionState: ActionState;
  readonly speedXZ: number;
  readonly stridePhase: number;
  readonly landingDip: number;
  readonly aimX: number;
  readonly slowMoActive: boolean;
  readonly aspect: number;
  readonly teamSign?: 1 | -1 | undefined;
}

export interface FpsCameraPose {
  readonly pos: { readonly x: number; readonly y: number; readonly z: number };
  readonly look: { readonly x: number; readonly y: number; readonly z: number };
  readonly rollRad: number;
  readonly fov: number;
}

export interface FpsCameraContext {
  readonly actionState: ActionState;
  readonly speedXZ: number;
  readonly aimX: number;
}

function clampVal(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function computeFpsCameraPose(input: FpsCameraInput): FpsCameraPose {
  const {
    humanPos,
    ballPos,
    ballSpeed,
    actionState,
    speedXZ,
    stridePhase,
    landingDip,
    aimX,
    slowMoActive,
    aspect,
  } = input;

  const teamSign = input.teamSign ?? 1;
  const eyeY = actionState === 'dive' ? 0.82 : 1.56;
  const isMovingOnGround =
    (actionState === 'run' || speedXZ > 0.35) && humanPos.y <= 0.05 && actionState !== 'dive';
  const bobY = isMovingOnGround ? Math.sin(stridePhase * 2) * 0.032 : 0;
  const bobX = isMovingOnGround ? Math.cos(stridePhase) * 0.014 : 0;

  const posX = humanPos.x + bobX;
  const posY = Math.max(0.55, humanPos.y + eyeY + bobY - landingDip);
  const posZ = humanPos.z - teamSign * 0.08;

  const baseLookX = clampVal(aimX * 0.28, -2.1, 2.1);
  const baseLookY = 1.25;
  const baseLookZ = teamSign * -3.8;

  const isBallFrontOrHigh = (posZ - ballPos.z) * teamSign > 0.1 || ballPos.y > 2.0;
  const trackWeight = ballPos.z * teamSign > -0.5 || ballPos.y > 2.0 ? 0.65 : 0.45;
  const lookX = clampVal(ballPos.x * 0.58 + baseLookX * 0.42, -3.2, 3.2);
  const rawLookY = isBallFrontOrHigh
    ? ballPos.y * trackWeight + baseLookY * (1 - trackWeight)
    : baseLookY;
  const lookY = clampVal(rawLookY, 0.75, 4.65);

  const ballInFront = (posZ - ballPos.z) * teamSign > 1.5;
  const rawLookZ = ballInFront ? ballPos.z * 0.55 + baseLookZ * 0.45 : baseLookZ;
  const lookZ = teamSign > 0 ? Math.min(posZ - 2.2, rawLookZ) : Math.max(posZ + 2.2, rawLookZ);

  let rollRad = 0;
  if (actionState === 'serve_kick') {
    rollRad = -0.16;
  } else if (actionState === 'spike_bicycle') {
    rollRad = -0.22;
  } else if (actionState === 'spike_roll') {
    rollRad = 0.22;
  } else if (actionState === 'dive') {
    rollRad = 0.17;
  }
  rollRad = clampVal(rollRad, -0.26, 0.26);

  const wideFactor = clampVal((aspect - 1.75) / 0.55, 0, 1);
  const baseFov = 70 + wideFactor * 6;
  const aerialBonus =
    actionState === 'spike_bicycle' || actionState === 'spike_roll' || actionState === 'dive'
      ? 3.5
      : 0;
  const speedBonus = clampVal((ballSpeed - 12) * 0.15, 0, 2.0);
  const slowMoDelta = slowMoActive ? -2.5 : 0;
  const fov = clampVal(baseFov + aerialBonus + speedBonus + slowMoDelta, 64, 82);

  return {
    pos: { x: posX, y: posY, z: posZ },
    look: { x: lookX, y: lookY, z: lookZ },
    rollRad,
    fov,
  };
}

export class BroadcastCameraController {
  private readonly currentPos = new THREE.Vector3(0, 7.55, 12.45);
  private readonly targetPos = new THREE.Vector3(0, 7.55, 12.45);
  private readonly currentLook = new THREE.Vector3(0, 0.78, 0.08);
  private readonly targetLook = new THREE.Vector3(0, 0.78, 0.08);

  private currentFov = 46.5;
  private targetFov = 46.5;
  private currentRoll = 0;
  private trauma = 0;
  private shakeSeed = 0;

  private mode: CameraMode = 'tps';
  private attractMode = false;
  private attractPhase = 0;
  private localTeam: TeamId = 'A';
  private stridePhase = 0;
  private landingDip = 0;
  private snapNextFrame = false;

  private hitStopSec = 0;
  private slowMoSec = 0;
  private slowMoScale = 1;

  constructor(private readonly camera: THREE.PerspectiveCamera) {
    this.camera.near = 0.08;
    this.camera.updateProjectionMatrix();
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
  }

  getMode(): CameraMode {
    return this.mode;
  }

  setMode(mode: CameraMode): void {
    this.mode = mode;
    this.snapNextFrame = true;
    if (mode === 'tps') {
      this.currentRoll = 0;
    }
  }

  setLocalTeam(team: TeamId): void {
    if (this.localTeam !== team) {
      this.localTeam = team;
      this.snapNextFrame = true;
    }
  }

  setAttractMode(enabled: boolean): void {
    if (this.attractMode !== enabled) {
      this.attractMode = enabled;
      this.snapNextFrame = true;
      if (enabled) {
        this.currentRoll = 0;
      }
    }
  }

  toggleMode(): CameraMode {
    const next: CameraMode = this.mode === 'tps' ? 'fps' : 'tps';
    this.setMode(next);
    return next;
  }

  triggerLandingDip(amount = 0.12): void {
    this.landingDip = Math.min(0.24, this.landingDip + amount);
  }

  addShake(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  triggerHitStop(durationSec: number): void {
    this.hitStopSec = Math.max(this.hitStopSec, durationSec);
  }

  triggerSlowMo(scale: number, durationSec: number): void {
    this.slowMoScale = scale;
    this.slowMoSec = Math.max(this.slowMoSec, durationSec);
  }

  consumeSimTimeScale(realDt: number): number {
    if (this.hitStopSec > 0) {
      this.hitStopSec = Math.max(0, this.hitStopSec - realDt);
      return 0;
    }
    if (this.slowMoSec > 0) {
      this.slowMoSec = Math.max(0, this.slowMoSec - realDt);
      return this.slowMoScale;
    }
    return 1;
  }

  update(
    dt: number,
    ballPos: THREE.Vector3,
    ballSpeed: number,
    humanPos: THREE.Vector3 | null,
    fpsContext?: FpsCameraContext,
  ): void {
    if (this.attractMode) {
      this.attractPhase += dt * 0.22;
      const orbitAngle = Math.sin(this.attractPhase) * 0.62;
      const radius = 14.2;
      this.targetPos.set(
        Math.sin(orbitAngle) * radius * 0.72,
        6.55 + Math.cos(this.attractPhase * 1.4) * 0.55,
        Math.cos(orbitAngle) * radius * 0.92,
      );
      this.targetLook.set(ballPos.x * 0.35, 1.05 + ballPos.y * 0.15, ballPos.z * 0.25);
      this.targetFov = 48;

      if (this.snapNextFrame) {
        this.currentPos.copy(this.targetPos);
        this.currentLook.copy(this.targetLook);
        this.currentFov = this.targetFov;
        this.currentRoll = 0;
        this.snapNextFrame = false;
      } else {
        this.currentPos.lerp(this.targetPos, 1 - Math.exp(-3.2 * dt));
        this.currentLook.lerp(this.targetLook, 1 - Math.exp(-4.5 * dt));
        this.currentFov += (this.targetFov - this.currentFov) * (1 - Math.exp(-4 * dt));
      }

      if (Math.abs(this.camera.fov - this.currentFov) > 0.02) {
        this.camera.fov = this.currentFov;
        this.camera.updateProjectionMatrix();
      }
      this.camera.position.copy(this.currentPos);
      this.camera.lookAt(this.currentLook);
      return;
    }

    if (this.mode === 'fps' && humanPos) {
      const actionState = fpsContext?.actionState ?? 'idle';
      const speedXZ = fpsContext?.speedXZ ?? 0;
      const aimX = fpsContext?.aimX ?? 0;

      if (speedXZ > 0.25 && humanPos.y <= 0.05) {
        this.stridePhase += dt * Math.min(12, 4.5 + speedXZ * 1.4);
      }
      this.landingDip *= Math.exp(-14 * dt);

      const teamSign: 1 | -1 = this.localTeam === 'A' ? 1 : -1;
      const pose = computeFpsCameraPose({
        humanPos,
        ballPos,
        ballSpeed,
        actionState,
        speedXZ,
        stridePhase: this.stridePhase,
        landingDip: this.landingDip,
        aimX,
        slowMoActive: this.slowMoSec > 0,
        aspect: this.camera.aspect,
        teamSign,
      });

      this.targetPos.set(pose.pos.x, pose.pos.y, pose.pos.z);
      this.targetLook.set(pose.look.x, pose.look.y, pose.look.z);
      this.targetFov = pose.fov;

      if (this.snapNextFrame) {
        this.currentPos.copy(this.targetPos);
        this.currentLook.copy(this.targetLook);
        this.currentFov = this.targetFov;
        this.currentRoll = pose.rollRad;
        this.snapNextFrame = false;
      } else {
        const posLerp = 1 - Math.exp(-26 * dt);
        const lookLerp = 1 - Math.exp(-11 * dt);
        const scalarLerp = 1 - Math.exp(-10 * dt);
        this.currentPos.lerp(this.targetPos, posLerp);
        this.currentLook.lerp(this.targetLook, lookLerp);
        this.currentFov += (this.targetFov - this.currentFov) * scalarLerp;
        this.currentRoll += (pose.rollRad - this.currentRoll) * scalarLerp;
      }

      if (Math.abs(this.camera.fov - this.currentFov) > 0.02) {
        this.camera.fov = this.currentFov;
        this.camera.updateProjectionMatrix();
      }

      this.camera.position.copy(this.currentPos);
      if (this.trauma > 0.002) {
        this.shakeSeed += dt * 48;
        const mag = this.trauma * this.trauma * 0.14;
        this.camera.position.x += Math.sin(this.shakeSeed * 1.3) * mag;
        this.camera.position.y += Math.cos(this.shakeSeed * 1.7) * mag;
        this.trauma = Math.max(0, this.trauma - dt * 2.4);
      }

      this.camera.lookAt(this.currentLook);
      if (Math.abs(this.currentRoll) > 0.0005) {
        this.camera.rotateZ(this.currentRoll);
      }
      return;
    }

    const teamSign = this.localTeam === 'A' ? 1 : -1;
    const focusX = humanPos ? ballPos.x * 0.65 + humanPos.x * 0.35 : ballPos.x;
    const clampedX = Math.max(-2.6, Math.min(2.6, focusX * 0.32));

    // On wide/short mobile landscape viewports, bring broadcast camera closer so court fills vertical space
    const wideFactor = Math.max(0, Math.min(1, (this.camera.aspect - 1.75) / 0.85));
    const baseY = 7.55 - wideFactor * 1.15;
    const baseZ = 12.45 - wideFactor * 1.75;
    const baseFov = 46.5 - wideFactor * 2.0;

    this.targetPos.set(
      clampedX * 0.85,
      baseY + Math.max(0, (ballPos.y - 2.0) * 0.25),
      teamSign * (baseZ + Math.max(-0.5, ballPos.z * teamSign * 0.08)),
    );
    this.targetLook.set(
      clampedX * 0.62,
      0.78 + Math.max(0, (ballPos.y - 1.5) * 0.14),
      teamSign * 0.08 + ballPos.z * 0.08,
    );

    const speedZoom = Math.min(3.2, Math.max(0, (ballSpeed - 9) * 0.22));
    const slowMoZoom = this.slowMoSec > 0 ? 3.8 : 0;
    this.targetFov = baseFov - speedZoom - slowMoZoom + Math.max(0, (ballPos.y - 3.2) * 1.1);

    if (this.snapNextFrame) {
      this.currentPos.copy(this.targetPos);
      this.currentLook.copy(this.targetLook);
      this.currentFov = this.targetFov;
      this.currentRoll = 0;
      this.snapNextFrame = false;
    } else {
      const posLerp = 1 - Math.exp(-6.5 * dt);
      const lookLerp = 1 - Math.exp(-8.5 * dt);
      this.currentPos.lerp(this.targetPos, posLerp);
      this.currentLook.lerp(this.targetLook, lookLerp);
      this.currentFov += (this.targetFov - this.currentFov) * (1 - Math.exp(-7 * dt));
    }

    if (Math.abs(this.camera.fov - this.currentFov) > 0.02) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    // Trauma-based screen shake
    this.camera.position.copy(this.currentPos);
    if (this.trauma > 0.002) {
      this.shakeSeed += dt * 48;
      const mag = this.trauma * this.trauma * 0.22;
      this.camera.position.x += Math.sin(this.shakeSeed * 1.3) * mag;
      this.camera.position.y += Math.cos(this.shakeSeed * 1.7) * mag;
      this.trauma = Math.max(0, this.trauma - dt * 2.4);
    }

    this.camera.lookAt(this.currentLook);
  }
}
