import * as THREE from 'three';
import type { BodyPart, PlayerState } from '@caumay/sim';
import {
  ANIMATION_CONTACT_TIMES,
  createCharacterAnimationClips,
  type AnimationClipName,
} from './animationClips.js';
import type { CharacterJoints } from './characterRig.js';

export function selectAnimationClipName(
  player: PlayerState,
  lastBodyPart: BodyPart | null,
): AnimationClipName {
  switch (player.actionState) {
    case 'celebrate':
      return 'celebrate';
    case 'lose':
      return 'lose';
    case 'dive':
      return 'dive';
    case 'serve_toss':
      return 'serve_toss';
    case 'serve_kick':
      return 'serve_kick';
    case 'set': {
      if (lastBodyPart === 'knee') return 'receive_knee';
      if (lastBodyPart === 'chest' || lastBodyPart === 'shoulder') return 'receive_chest';
      if (lastBodyPart === 'head') return 'receive_head';
      return 'set';
    }
    case 'spike_bicycle':
      return 'spike_bicycle';
    case 'spike_roll':
      return 'spike_roll';
    case 'receive': {
      if (lastBodyPart === 'knee') return 'receive_knee';
      if (lastBodyPart === 'chest' || lastBodyPart === 'shoulder') return 'receive_chest';
      if (lastBodyPart === 'head') return 'receive_head';
      return 'receive_foot';
    }
    case 'jump':
      return 'jump';
    case 'block':
      return 'block';
    case 'run': {
      const speedXZ = Math.hypot(player.vel.x, player.vel.z);
      if (speedXZ > 0.25) {
        const fwdX = Math.sin(player.facingYaw);
        const fwdZ = Math.cos(player.facingYaw);
        const rightX = Math.cos(player.facingYaw);
        const rightZ = -Math.sin(player.facingYaw);

        const fwdDot = Math.abs(player.vel.x * fwdX + player.vel.z * fwdZ);
        const rightDot = player.vel.x * rightX + player.vel.z * rightZ;
        if (Math.abs(rightDot) > fwdDot * 1.15) {
          return rightDot >= 0 ? 'strafe_right' : 'strafe_left';
        }
      }
      return 'run';
    }
    case 'idle':
      return 'idle';
  }
}

export interface PendingStrikeEvent {
  readonly clipName: AnimationClipName;
  readonly bodyPart: BodyPart;
  readonly contactWorldPos: THREE.Vector3;
  readonly onContact: () => void;
  fired: boolean;
}

export class CharacterAnimator {
  readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<AnimationClipName, THREE.AnimationAction>();
  private currentClip: AnimationClipName = 'idle';
  private activeStrike: PendingStrikeEvent | null = null;
  private currentIkWeight = 0;

  private idleClock = 0;
  private stridePhase = 0;

  constructor(
    root: THREE.Object3D,
    clips: Readonly<
      Record<AnimationClipName, THREE.AnimationClip>
    > = createCharacterAnimationClips(),
  ) {
    this.mixer = new THREE.AnimationMixer(root);

    for (const [name, clip] of Object.entries(clips) as [
      AnimationClipName,
      THREE.AnimationClip,
    ][]) {
      const action = this.mixer.clipAction(clip);
      const isLooping =
        name === 'idle' ||
        name === 'run' ||
        name === 'strafe_left' ||
        name === 'strafe_right' ||
        name === 'jump' ||
        name === 'celebrate';
      if (!isLooping) {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
      }
      this.actions.set(name, action);
    }

    const idleAction = this.actions.get('idle');
    idleAction?.play();
  }

  getCurrentClip(): AnimationClipName {
    return this.currentClip;
  }

  getActiveStrike(): {
    readonly bodyPart: BodyPart;
    readonly contactWorldPos: THREE.Vector3;
    readonly ikWeight: number;
  } | null {
    if (!this.activeStrike || this.currentIkWeight <= 0.01) {
      return null;
    }
    return {
      bodyPart: this.activeStrike.bodyPart,
      contactWorldPos: this.activeStrike.contactWorldPos,
      ikWeight: this.currentIkWeight,
    };
  }

  playState(clipName: AnimationClipName, fadeSec = 0.1): void {
    if (clipName === this.currentClip) {
      return;
    }
    const prevAction = this.actions.get(this.currentClip);
    const nextAction = this.actions.get(clipName);
    if (!nextAction) {
      return;
    }

    nextAction.reset();
    nextAction.enabled = true;
    nextAction.play();
    if (prevAction && prevAction !== nextAction) {
      prevAction.crossFadeTo(nextAction, fadeSec, false);
    }
    this.currentClip = clipName;
  }

  triggerStrike(
    clipName: AnimationClipName,
    bodyPart: BodyPart,
    contactWorldPos: THREE.Vector3,
    onContact: () => void,
    startOffsetNorm = 0,
  ): void {
    const action = this.actions.get(clipName);
    if (!action) {
      onContact();
      return;
    }
    const prevAction = this.actions.get(this.currentClip);
    action.reset();
    const clampedOffset = Math.max(0, Math.min(0.55, startOffsetNorm));
    action.time = action.getClip().duration * clampedOffset;
    action.enabled = true;
    action.play();
    if (prevAction && prevAction !== action) {
      prevAction.crossFadeTo(action, 0.05, false);
    }
    this.currentClip = clipName;
    this.activeStrike = {
      clipName,
      bodyPart,
      contactWorldPos: contactWorldPos.clone(),
      onContact,
      fired: false,
    };
    this.currentIkWeight = clampedOffset >= 0.2 ? 0.92 : 0.45;
  }

  /**
   * Velocity-coupled Milo-style procedural locomotion & breathing overlay:
   * prevents ice-skating on run/strafe and adds athletic breathing on idle.
   */
  updateProceduralOverlay(dt: number, player: PlayerState, joints: CharacterJoints): void {
    this.idleClock += dt;
    const speedXZ = Math.hypot(player.vel.x, player.vel.z);

    // Continuous living breathing on torso
    const breath = 1 + 0.02 * Math.sin((Math.PI * 2 * this.idleClock) / 2.8);
    joints.chest.scale.set(1, breath, 1);

    if (this.activeStrike || (player.actionState !== 'run' && player.actionState !== 'idle')) {
      return;
    }

    if (player.actionState === 'run' && speedXZ > 0.2) {
      // Cute bouncy "chay tung tang" cartoon prance (Just Volleyball chibi vibe)
      const strideRate = 3.2 + speedXZ * 1.55;
      this.stridePhase += dt * strideRate;
      const p = this.stridePhase;
      const amp = Math.min(1, speedXZ / 4.4);
      const absSin = Math.abs(Math.sin(p));

      joints.leftUpperLeg.rotation.x = 0.92 * amp * Math.sin(p);
      joints.rightUpperLeg.rotation.x = 0.92 * amp * Math.sin(p + Math.PI);
      joints.leftLowerLeg.rotation.x = 1.25 * amp * Math.max(0, -Math.sin(p - 0.5)) + 0.22 * amp;
      joints.rightLowerLeg.rotation.x =
        1.25 * amp * Math.max(0, -Math.sin(p + Math.PI - 0.5)) + 0.22 * amp;
      joints.leftFoot.rotation.x = -0.45 * amp * Math.sin(p);
      joints.rightFoot.rotation.x = -0.45 * amp * Math.sin(p + Math.PI);

      // Cheerful wide-swinging arms flaring playfully on each hop
      joints.leftUpperArm.rotation.x = -0.88 * amp * Math.sin(p + 0.25) - 0.12 * amp;
      joints.rightUpperArm.rotation.x = -0.88 * amp * Math.sin(p + Math.PI + 0.25) - 0.12 * amp;
      joints.leftUpperArm.rotation.z = -0.34 - 0.16 * amp * absSin;
      joints.rightUpperArm.rotation.z = 0.34 + 0.16 * amp * absSin;
      joints.leftLowerArm.rotation.x = -0.58 - 0.26 * amp * Math.max(0, Math.sin(p + Math.PI));
      joints.rightLowerArm.rotation.x = -0.58 - 0.26 * amp * Math.max(0, Math.sin(p));

      // Bouncy double-hop hip lift, playful waddle & cute neck tilt
      joints.hips.position.y = 0.7 + 0.095 * amp * Math.pow(absSin, 1.35);
      joints.hips.rotation.y = 0.15 * amp * Math.sin(p);
      joints.hips.rotation.z = 0.14 * amp * Math.sin(p);
      joints.spine.rotation.x = 0.14 * amp + 0.05 * amp * Math.abs(Math.cos(p));
      joints.spine.rotation.y = -0.18 * amp * Math.sin(p);
      joints.spine.rotation.z = -0.1 * amp * Math.sin(p);
      joints.neck.rotation.z = 0.11 * amp * Math.sin(p);
    } else if (player.actionState === 'idle') {
      // Lively bouncy chibi ready-hop
      const phase = (Math.PI * 2 * this.idleClock) / 1.15;
      const bounce = Math.abs(Math.sin(phase));
      const tilt = Math.sin(phase);

      joints.hips.position.y = 0.685 + 0.034 * bounce;
      joints.hips.rotation.z = 0.055 * tilt;
      joints.spine.rotation.x = 0.05 * bounce;
      joints.spine.rotation.y = 0.03 * Math.sin((Math.PI * 2 * this.idleClock) / 2.6);
      joints.spine.rotation.z = -0.03 * tilt;
      joints.neck.rotation.z = 0.06 * Math.sin((Math.PI * 2 * this.idleClock) / 2.3);

      joints.leftUpperLeg.rotation.x = -0.14 * (1 - bounce);
      joints.rightUpperLeg.rotation.x = -0.14 * (1 - bounce);
      joints.leftLowerLeg.rotation.x = 0.28 * (1 - bounce);
      joints.rightLowerLeg.rotation.x = 0.28 * (1 - bounce);

      joints.leftUpperArm.rotation.z = -0.26 - 0.06 * bounce;
      joints.rightUpperArm.rotation.z = 0.26 + 0.06 * bounce;
      joints.leftUpperArm.rotation.x = 0.08 * tilt;
      joints.rightUpperArm.rotation.x = -0.08 * tilt;
      joints.leftLowerArm.rotation.x = -0.58 - 0.12 * bounce;
      joints.rightLowerArm.rotation.x = -0.58 - 0.12 * bounce;
    }
  }

  update(dt: number): void {
    this.mixer.update(dt);

    if (this.activeStrike) {
      const action = this.actions.get(this.activeStrike.clipName);
      const duration = action ? action.getClip().duration : 0.35;
      const normTime = action && duration > 1e-4 ? Math.min(1, action.time / duration) : 1;
      const contactNorm = ANIMATION_CONTACT_TIMES[this.activeStrike.clipName] ?? 0.4;

      const distFromPeak = Math.abs(normTime - contactNorm);
      this.currentIkWeight = Math.max(0, 1 - distFromPeak / 0.32);

      if (!this.activeStrike.fired && normTime >= contactNorm) {
        this.activeStrike.fired = true;
        this.activeStrike.onContact();
      }

      if (normTime >= 0.98) {
        this.activeStrike = null;
        this.currentIkWeight = 0;
      }
    } else {
      this.currentIkWeight = 0;
    }
  }
}
