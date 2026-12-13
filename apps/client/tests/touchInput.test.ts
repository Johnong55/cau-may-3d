import { describe, expect, it } from 'vitest';
import { DEFAULT_GAME_CONFIG } from '@caumay/sim';
import {
  computeJoystickVector,
  computeKickStickAim,
  mapScreenDragToCourtAim,
} from '../src/input/touchMath.js';

describe('touchMath', () => {
  it('applies deadzone, clamps to unit circle, and scales smoothly', () => {
    const dead = computeJoystickVector(3, 2, 50, 0.12); // dist ~3.6 < 6
    expect(dead.moveX).toBe(0);
    expect(dead.moveZ).toBe(0);
    expect(dead.active).toBe(true);

    const mid = computeJoystickVector(28, 0, 50, 0.12);
    expect(mid.moveX).toBeGreaterThan(0.4);
    expect(mid.moveX).toBeLessThan(0.7);
    expect(mid.moveZ).toBe(0);

    const maxed = computeJoystickVector(120, -120, 50, 0.12);
    expect(Math.hypot(maxed.moveX, maxed.moveZ)).toBeCloseTo(1, 5);
    expect(Math.hypot(maxed.knobX, maxed.knobY)).toBeCloseTo(50, 4);
  });

  it('maps Kick Skill-Stick drag into opponent corners, sidelines, and own-half self-set', () => {
    // Tap inside deadzone -> smart default attack
    const tap = computeKickStickAim(2, -1, 40, DEFAULT_GAME_CONFIG);
    expect(tap.isAiming).toBe(false);
    expect(tap.isOwnHalf).toBe(false);
    expect(tap.aimZ).toBeLessThan(0);

    // Drag up-right -> opponent far right corner
    const farRight = computeKickStickAim(36, -36, 40, DEFAULT_GAME_CONFIG);
    expect(farRight.isAiming).toBe(true);
    expect(farRight.isOwnHalf).toBe(false);
    expect(farRight.aimX).toBeGreaterThan(2.0);
    expect(farRight.aimZ).toBeLessThan(-4.5);

    // Pull straight down -> own-half self-set
    const selfSet = computeKickStickAim(0, 38, 40, DEFAULT_GAME_CONFIG);
    expect(selfSet.isAiming).toBe(true);
    expect(selfSet.isOwnHalf).toBe(true);
    expect(selfSet.aimZ).toBeGreaterThan(2.0);
  });

  it('maps normalized screen drag coords onto full court including own half self-set', () => {
    const topLeft = mapScreenDragToCourtAim(0, 0, DEFAULT_GAME_CONFIG);
    expect(topLeft.aimX).toBeLessThan(-3.0);
    expect(topLeft.aimZ).toBeLessThan(-6.0);

    const bottomRight = mapScreenDragToCourtAim(1, 1, DEFAULT_GAME_CONFIG);
    expect(bottomRight.aimX).toBeGreaterThan(3.0);
    expect(bottomRight.aimZ).toBeGreaterThan(4.0);

    const center = mapScreenDragToCourtAim(0.5, 0.5, DEFAULT_GAME_CONFIG);
    expect(Math.abs(center.aimX)).toBeLessThan(1e-6);
  });
});
