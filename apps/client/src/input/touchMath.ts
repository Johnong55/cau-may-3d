import { clamp, type GameConfig } from '@caumay/sim';

export interface JoystickResult {
  readonly moveX: number;
  readonly moveZ: number;
  readonly knobX: number;
  readonly knobY: number;
  readonly active: boolean;
}

export interface KickStickResult {
  readonly aimX: number;
  readonly aimZ: number;
  readonly knobX: number;
  readonly knobY: number;
  readonly isAiming: boolean;
  readonly isOwnHalf: boolean;
}

export function computeJoystickVector(
  dx: number,
  dy: number,
  maxRadius: number,
  deadzoneRatio = 0.12,
): JoystickResult {
  const safeMax = Math.max(1, maxRadius);
  const dist = Math.hypot(dx, dy);
  const deadzone = safeMax * clamp(deadzoneRatio, 0, 0.5);

  if (dist <= 1e-4) {
    return { moveX: 0, moveZ: 0, knobX: 0, knobY: 0, active: false };
  }

  const clampedDist = Math.min(dist, safeMax);
  const dirX = dx / dist;
  const dirY = dy / dist;
  const knobX = dirX * clampedDist;
  const knobY = dirY * clampedDist;

  if (dist < deadzone) {
    return { moveX: 0, moveZ: 0, knobX, knobY, active: true };
  }

  const normalizedMag = clamp((clampedDist - deadzone) / Math.max(1e-4, safeMax - deadzone), 0, 1);
  return {
    moveX: dirX * normalizedMag,
    moveZ: dirY * normalizedMag,
    knobX,
    knobY,
    active: true,
  };
}

/**
 * Twin-Stick Kick-Aim skill joystick mapping:
 * - Tap inside deadzone: default smart opponent attack spot (0, -3.6), isAiming = false.
 * - Drag Left/Right: steers aimX across [-halfWidth - 0.2, +halfWidth + 0.2].
 * - Drag Up (ny <= 0): aims into opponent half (-0.6 down to -(halfLength + 0.15)).
 * - Drag Down (ny > 0.25): aims onto own half (+0.8 to +5.0) for 3-touch self-set!
 */
export function computeKickStickAim(
  dx: number,
  dy: number,
  maxRadius: number,
  config: GameConfig,
  deadzoneRatio = 0.14,
): KickStickResult {
  const safeMax = Math.max(1, maxRadius);
  const dist = Math.hypot(dx, dy);
  const deadzone = safeMax * clamp(deadzoneRatio, 0, 0.45);

  const clampedDist = Math.min(dist, safeMax);
  const dirX = dist > 1e-4 ? dx / dist : 0;
  const dirY = dist > 1e-4 ? dy / dist : 0;
  const knobX = dirX * clampedDist;
  const knobY = dirY * clampedDist;

  if (dist < deadzone) {
    return {
      aimX: 0,
      aimZ: -3.6,
      knobX,
      knobY,
      isAiming: false,
      isOwnHalf: false,
    };
  }

  const nx = clamp(knobX / safeMax, -1, 1);
  const ny = clamp(knobY / safeMax, -1, 1);
  const aimX = nx * (config.court.halfWidth - 0.14);

  let aimZ: number;
  let isOwnHalf = false;

  if (ny <= 0.25) {
    // [-1 .. +0.25] -> deep opponent [-(halfLength - 0.15)] .. short net [-0.65]
    const t = clamp((ny + 1) / 1.25, 0, 1);
    const farZ = -(config.court.halfLength - 0.15);
    const nearNetZ = -0.65;
    aimZ = farZ + t * (nearNetZ - farZ);
  } else {
    // (0.25 .. 1] -> own half self-set [+0.8 .. +5.0]
    const t = clamp((ny - 0.25) / 0.75, 0, 1);
    aimZ = 0.8 + t * 4.2;
    isOwnHalf = true;
  }

  return {
    aimX,
    aimZ,
    knobX,
    knobY,
    isAiming: true,
    isOwnHalf,
  };
}

/**
 * Maps normalized touch-pad coordinates [0..1, 0..1] onto full-court aim coordinates.
 */
export function mapScreenDragToCourtAim(
  normX: number,
  normY: number,
  config: GameConfig,
): { readonly aimX: number; readonly aimZ: number } {
  const nx = clamp(normX, 0, 1);
  const ny = clamp(normY, 0, 1);
  const maxX = config.court.halfWidth + 0.35;
  const minZ = -(config.court.halfLength + 0.3);
  const maxZ = config.court.halfLength - 0.6;

  return {
    aimX: (nx * 2 - 1) * maxX,
    aimZ: minZ + ny * (maxZ - minZ),
  };
}
