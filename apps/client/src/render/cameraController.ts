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
  readonly zoom?: number | undefined;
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
  const zoom = clampVal(input.zoom ?? 1, 0.72, 1.45);

  // Tuned for 13.4m x 6.1m court, 1.52m net, and 1.38m chibi character height
  // Pull back subtly when a lobbed ball sails overhead / behind the player
  const behindDelta = clampVal((ballPos.z - humanPos.z) * teamSign - 0.25, 0, 3.5);
  const backDist = 3.75 * zoom + behindDelta * 0.42;
  const baseHeight = 2.48 + (zoom - 1.0) * 1.25 + behindDelta * 0.12;
  const diveDrop = actionState === 'dive' ? 0.42 : 0;
  const jumpLift = Math.max(0, humanPos.y) * 0.62;
  const ballHighLift = Math.max(0, ballPos.y - 2.4) * 0.18;

  const isMovingOnGround =
    (actionState === 'run' || speedXZ > 0.35) && humanPos.y <= 0.05 && actionState !== 'dive';
  const bobY = isMovingOnGround ? Math.sin(stridePhase * 2) * 0.012 : 0;

  // Dynamic horizontal focus blending ball X and court/aim anchor (Just Volleyball dynamic style)
  const clampedBallX = clampVal(ballPos.x, -3.8, 3.8);
  const anchorX = clampVal(aimX * 0.18, -1.2, 1.2);
  const focusX = clampedBallX * 0.42 + anchorX * 0.58;
  const lateralSwing = clampVal((humanPos.x - focusX) * 0.24, -1.15, 1.15);

  const posX = clampVal(humanPos.x + lateralSwing, -6.2, 6.2);
  const rawPosZ = humanPos.z + teamSign * backDist;
  // Safe arena bounds: stays in front of far scoreboard (-13.125m) and well above bleachers (<=1.65m)
  const posZ = clampVal(rawPosZ, -12.4, 12.4);
  const wallPushLift = Math.abs(rawPosZ - posZ) * 0.3;
  const posY = Math.max(
    1.72,
    baseHeight + jumpLift + ballHighLift + wallPushLift + bobY - diveDrop - landingDip * 0.45,
  );

  const lookX = clampVal(clampedBallX * 0.46 + humanPos.x * 0.36 + anchorX * 0.18, -3.1, 3.1);
  const zoomLookLift = (zoom - 1.0) * 0.18;
  const baseLookY = 1.18 + zoomLookLift + jumpLift * 0.35;
  const ballTrackY = clampVal(ballPos.y, 0.4, 5.2);
  const highBallWeight = ballPos.y > 2.2 ? 0.34 : 0.2;
  const lookY = clampVal(ballTrackY * highBallWeight + baseLookY * (1 - highBallWeight), 0.75, 3.4);

  const baseLookZ = -teamSign * 1.8;
  const clampedBallZ = clampVal(ballPos.z, -6.5, 6.5);
  const ballInFront = (posZ - clampedBallZ) * teamSign > 2.0;
  const rawLookZ = ballInFront ? clampedBallZ * 0.34 + baseLookZ * 0.66 : baseLookZ;
  const lookZ =
    teamSign > 0 ? Math.min(humanPos.z - 2.6, rawLookZ) : Math.max(humanPos.z + 2.6, rawLookZ);

  // Keep horizon level in third-person follow/action mode to preserve court depth & cursor aim stability
  const rollRad = 0;

  // Just Volleyball default 72° FOV with aspect adaptation & dynamic action FOV
  const wideFactor = clampVal((aspect - 1.75) / 0.55, 0, 1);
  const narrowFactor = clampVal((1.35 - aspect) / 0.5, 0, 1);
  const baseFov = 72 + wideFactor * 4 + narrowFactor * 4 + behindDelta * 1.1;
  const aerialBonus =
    actionState === 'spike_bicycle' || actionState === 'spike_roll' || actionState === 'dive'
      ? 2.5
      : 0;
  const speedBonus = clampVal((ballSpeed - 12) * 0.15, 0, 2.0);
  const moveBonus = clampVal((speedXZ - 2.8) * 0.25, 0, 0.8);
  const slowMoDelta = slowMoActive ? -2.5 : 0;
  const fov = clampVal(baseFov + aerialBonus + speedBonus + moveBonus + slowMoDelta, 66, 84);

  return {
    pos: { x: posX, y: posY, z: posZ },
    look: { x: lookX, y: lookY, z: lookZ },
    rollRad,
    fov,
  };
}

export class BroadcastCameraController {
  private readonly currentPos = new THREE.Vector3(0, 8.2, 12.6);
  private readonly targetPos = new THREE.Vector3(0, 8.2, 12.6);
  private readonly currentLook = new THREE.Vector3(0, 0.45, 1.05);
  private readonly targetLook = new THREE.Vector3(0, 0.45, 1.05);

  private currentFov = 50.0;
  private targetFov = 50.0;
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
  private followZoom = 1.0;
  private targetFollowZoom = 1.0;
  private tpsZoom = 1.0;
  private targetTpsZoom = 1.0;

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

  getFollowZoom(): number {
    return this.targetFollowZoom;
  }

  getTpsZoom(): number {
    return this.targetTpsZoom;
  }

  getActiveZoom(): number {
    return this.mode === 'fps' ? this.targetFollowZoom : this.targetTpsZoom;
  }

  adjustFollowZoom(delta: number): number {
    this.targetFollowZoom = clampVal(this.targetFollowZoom + delta, 0.72, 1.45);
    return this.targetFollowZoom;
  }

  adjustTpsZoom(delta: number): number {
    this.targetTpsZoom = clampVal(this.targetTpsZoom + delta, 0.78, 1.6);
    return this.targetTpsZoom;
  }

  adjustZoom(delta: number): number {
    return this.mode === 'fps' ? this.adjustFollowZoom(delta) : this.adjustTpsZoom(delta);
  }

  resetFollowZoom(): void {
    this.followZoom = 1.0;
    this.targetFollowZoom = 1.0;
    this.tpsZoom = 1.0;
    this.targetTpsZoom = 1.0;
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

      if (this.snapNextFrame) {
        this.followZoom = this.targetFollowZoom;
      } else {
        this.followZoom += (this.targetFollowZoom - this.followZoom) * (1 - Math.exp(-12 * dt));
      }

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
        zoom: this.followZoom,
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
        const posLerp = 1 - Math.exp(-14 * dt);
        const lookLerp = 1 - Math.exp(-10 * dt);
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

    if (this.snapNextFrame) {
      this.tpsZoom = this.targetTpsZoom;
    } else {
      this.tpsZoom += (this.targetTpsZoom - this.tpsZoom) * (1 - Math.exp(-10 * dt));
    }

    const teamSign = this.localTeam === 'A' ? 1 : -1;
    const focusX = humanPos ? ballPos.x * 0.65 + humanPos.x * 0.35 : ballPos.x;
    const clampedX = Math.max(-2.6, Math.min(2.6, focusX * 0.32));

    // Keep consistent wide vertical FOV & elevated camera so full baseline + player stay in frame on 21:9 phones
    const baseY = 8.2 * (0.86 + 0.14 * this.tpsZoom);
    const baseZ = 12.6 * this.tpsZoom;
    const baseFov = 50.0 + (this.tpsZoom - 1.0) * 6.0;

    this.targetPos.set(
      clampedX * 0.82,
      baseY + Math.max(0, (ballPos.y - 2.2) * 0.22),
      teamSign * (baseZ + Math.max(-0.3, ballPos.z * teamSign * 0.1)),
    );
    this.targetLook.set(
      clampedX * 0.6,
      0.45 + Math.max(0, (ballPos.y - 1.8) * 0.12),
      teamSign * 1.05 + ballPos.z * 0.08,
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
