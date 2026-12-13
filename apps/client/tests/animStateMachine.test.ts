import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createInitialSimState, vec3, type PlayerState } from '@caumay/sim';
import {
  ANIMATION_CONTACT_TIMES,
  createCharacterAnimationClips,
} from '../src/render/character/animationClips.js';
import {
  CharacterAnimator,
  selectAnimationClipName,
} from '../src/render/character/animationStateMachine.js';
import { stepHeadLookAngles } from '../src/render/character/characterRig.js';

describe('selectAnimationClipName', () => {
  it('maps action states, strafe direction, and body-part receives cleanly', () => {
    const base = createInitialSimState({ seed: 1, mode: '1v1' }).players[0] as PlayerState;

    expect(selectAnimationClipName({ ...base, actionState: 'idle' }, null)).toBe('idle');
    expect(selectAnimationClipName({ ...base, actionState: 'jump' }, null)).toBe('jump');
    expect(selectAnimationClipName({ ...base, actionState: 'block' }, 'foot')).toBe('block');
    expect(selectAnimationClipName({ ...base, actionState: 'dive' }, null)).toBe('dive');
    expect(selectAnimationClipName({ ...base, actionState: 'set' }, null)).toBe('set');
    expect(selectAnimationClipName({ ...base, actionState: 'serve_toss' }, null)).toBe(
      'serve_toss',
    );
    expect(selectAnimationClipName({ ...base, actionState: 'serve_kick' }, null)).toBe(
      'serve_kick',
    );
    expect(selectAnimationClipName({ ...base, actionState: 'spike_bicycle' }, null)).toBe(
      'spike_bicycle',
    );
    expect(selectAnimationClipName({ ...base, actionState: 'spike_roll' }, null)).toBe(
      'spike_roll',
    );
    expect(selectAnimationClipName({ ...base, actionState: 'celebrate' }, null)).toBe('celebrate');
    expect(selectAnimationClipName({ ...base, actionState: 'lose' }, null)).toBe('lose');

    expect(selectAnimationClipName({ ...base, actionState: 'receive' }, 'foot')).toBe(
      'receive_foot',
    );
    expect(selectAnimationClipName({ ...base, actionState: 'receive' }, 'knee')).toBe(
      'receive_knee',
    );
    expect(selectAnimationClipName({ ...base, actionState: 'receive' }, 'chest')).toBe(
      'receive_chest',
    );
    expect(selectAnimationClipName({ ...base, actionState: 'receive' }, 'head')).toBe(
      'receive_head',
    );
    expect(selectAnimationClipName({ ...base, actionState: 'set' }, 'chest')).toBe('receive_chest');

    // Facing -Z (facingYaw = Math.PI): forward is (0, -1), local right is (-1, 0)
    const runForward: PlayerState = {
      ...base,
      actionState: 'run',
      facingYaw: Math.PI,
      vel: vec3(0, 0, -4.0),
    };
    expect(selectAnimationClipName(runForward, null)).toBe('run');

    const strafeRight: PlayerState = {
      ...base,
      actionState: 'run',
      facingYaw: Math.PI,
      vel: vec3(-4.0, 0, 0),
    };
    expect(selectAnimationClipName(strafeRight, null)).toBe('strafe_right');

    const strafeLeft: PlayerState = {
      ...base,
      actionState: 'run',
      facingYaw: Math.PI,
      vel: vec3(4.0, 0, 0),
    };
    expect(selectAnimationClipName(strafeLeft, null)).toBe('strafe_left');
  });
});

describe('CharacterAnimator', () => {
  it('fires the contact callback once when crossing the clip contact frame', () => {
    const root = new THREE.Group();
    const clips = createCharacterAnimationClips();
    const animator = new CharacterAnimator(root, clips);

    let contactCalls = 0;
    animator.triggerStrike('spike_bicycle', 'foot', new THREE.Vector3(0, 1.8, 0.5), () => {
      contactCalls += 1;
    });

    const duration = clips.spike_bicycle.duration;
    const contactNorm = ANIMATION_CONTACT_TIMES.spike_bicycle ?? 0.45;

    // Advance just before contact frame -> not fired yet
    animator.update(duration * (contactNorm - 0.1));
    expect(contactCalls).toBe(0);

    // Cross contact frame -> fired once with non-zero IK weight
    animator.update(duration * 0.15);
    expect(contactCalls).toBe(1);
    expect(animator.getActiveStrike()?.ikWeight ?? 0).toBeGreaterThan(0.5);

    // Advance past end -> still fired only once
    animator.update(duration * 0.6);
    expect(contactCalls).toBe(1);
  });

  it('bounds head rotation during repeated lookAtBall updates without wobble accumulation', () => {
    let yaw = 0;
    let pitch = 0;

    for (let i = 0; i < 120; i++) {
      const next = stepHeadLookAngles(yaw, pitch, 2.2, 2.1, 1.8, 1 / 60, true);
      yaw = next.yaw;
      pitch = next.pitch;
      expect(Math.abs(yaw)).toBeLessThanOrEqual(0.45 + 1e-6);
      expect(pitch).toBeGreaterThanOrEqual(-0.32 - 1e-6);
      expect(pitch).toBeLessThanOrEqual(0.24 + 1e-6);
    }

    for (let i = 0; i < 60; i++) {
      const decayed = stepHeadLookAngles(yaw, pitch, 2.2, 2.1, 1.8, 1 / 60, false);
      yaw = decayed.yaw;
      pitch = decayed.pitch;
    }

    expect(Math.abs(yaw)).toBeLessThan(0.01);
    expect(Math.abs(pitch)).toBeLessThan(0.01);
  });
});
