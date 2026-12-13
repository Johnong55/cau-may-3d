import type { GameConfig } from '../config/gameConfig.js';
import { add, clamp, cross, length, scale, vec3, type Vec3 } from '../math/vec3.js';
import type { BallState } from '../types.js';

export interface BallStepResult {
  readonly ball: BallState;
  readonly hitGround: boolean;
  readonly groundPos: Vec3 | null;
  readonly hitNet: boolean;
  readonly hitNetTape: boolean;
  readonly netHitPos: Vec3 | null;
}

export function stepBallPhysics(ball: BallState, config: GameConfig): BallStepResult {
  if (!ball.inPlay) {
    return {
      ball,
      hitGround: false,
      groundPos: null,
      hitNet: false,
      hitNetTape: false,
      netHitPos: null,
    };
  }

  const dt = config.physics.fixedDt;
  const r = config.physics.ballRadius;
  const isSettledOnGround = ball.pos.y <= r + 1e-4 && Math.abs(ball.vel.y) < 1e-4;
  if (isSettledOnGround) {
    const rollSpeed = Math.hypot(ball.vel.x, ball.vel.z);
    const nextVx = rollSpeed > 0.05 ? ball.vel.x * 0.94 : 0;
    const nextVz = rollSpeed > 0.05 ? ball.vel.z * 0.94 : 0;
    return {
      ball: {
        ...ball,
        pos: vec3(ball.pos.x + nextVx * dt, r, ball.pos.z + nextVz * dt),
        vel: vec3(nextVx, 0, nextVz),
        spin: scale(ball.spin, 0.9),
      },
      hitGround: false,
      groundPos: null,
      hitNet: false,
      hitNetTape: false,
      netHitPos: null,
    };
  }

  const speed = length(ball.vel);
  const dragAccel = scale(ball.vel, -config.physics.airDragCoeff * speed);
  const magnusAccel = scale(cross(ball.spin, ball.vel), config.physics.magnusCoeff);
  const effectiveGravity =
    config.physics.gravity * (ball.isPowerShot ? config.physics.powerShotGravityScale : 1);
  const gravityAccel = vec3(0, -effectiveGravity, 0);

  let nextVel = add(ball.vel, scale(add(add(gravityAccel, dragAccel), magnusAccel), dt));
  const nextSpeed = length(nextVel);
  if (nextSpeed > config.physics.maxBallSpeed) {
    nextVel = scale(nextVel, config.physics.maxBallSpeed / nextSpeed);
  }

  const nextSpin = scale(ball.spin, config.physics.spinDecayRate);
  let nextPos = add(ball.pos, scale(nextVel, dt));

  let hitNet = false;
  let hitNetTape = false;
  let netHitPos: Vec3 | null = null;
  let touchedNetThisFlight = ball.touchedNetThisFlight;
  let nextIsPowerShot = ball.isPowerShot;

  const prevZ = ball.pos.z;
  const currZ = nextPos.z;
  const crossesNetPlane =
    (prevZ > r && currZ <= r) ||
    (prevZ < -r && currZ >= -r) ||
    (prevZ * currZ <= 0 && Math.abs(prevZ - currZ) > 1e-6);

  if (crossesNetPlane) {
    const denom = currZ - prevZ;
    const t = Math.abs(denom) > 1e-6 ? clamp(-prevZ / denom, 0, 1) : 0.5;
    const ix = ball.pos.x + (nextPos.x - ball.pos.x) * t;
    const iy = ball.pos.y + (nextPos.y - ball.pos.y) * t;
    const netHalfSpan = config.court.halfWidth + config.court.netPostOffsetX;

    if (Math.abs(ix) <= netHalfSpan) {
      const tapeBottom = config.court.netHeight - config.court.netTapeThickness;
      const tapeTop = config.court.netHeight + r;
      const netBottom = config.court.netBottomHeight - r;
      const sideSign = prevZ >= 0 ? 1 : -1;

      if (iy >= tapeBottom && iy <= tapeTop) {
        hitNet = true;
        hitNetTape = true;
        touchedNetThisFlight = true;
        nextIsPowerShot = false;
        netHitPos = vec3(ix, iy, 0);

        if (iy >= config.court.netHeight - 0.01 && Math.abs(nextVel.z) > 1.2) {
          // Grazing the top tape lets the ball trickle over with reduced speed and slight upward pop
          nextVel = vec3(
            nextVel.x * 0.7,
            Math.max(1.1, Math.abs(nextVel.y) * 0.4 + 0.9),
            nextVel.z * 0.42,
          );
        } else {
          nextVel = vec3(
            nextVel.x * 0.65,
            Math.max(0.8, nextVel.y * 0.5 + 0.6),
            -nextVel.z * config.physics.netTapeRestitution,
          );
          nextPos = vec3(ix, iy, sideSign * (r + 0.015));
        }
      } else if (iy >= netBottom && iy < tapeBottom) {
        hitNet = true;
        hitNetTape = false;
        touchedNetThisFlight = true;
        nextIsPowerShot = false;
        netHitPos = vec3(ix, iy, 0);

        const bounceBackZ =
          sideSign * Math.max(0.35, Math.abs(nextVel.z) * config.physics.netMeshDamping);
        nextVel = vec3(nextVel.x * 0.25, Math.min(nextVel.y * 0.25, 0.2), bounceBackZ);
        nextPos = vec3(ix, iy, sideSign * (r + 0.02));
      }
    }
  }

  let hitGround = false;
  let groundPos: Vec3 | null = null;

  if (nextPos.y <= r) {
    hitGround = true;
    nextIsPowerShot = false;
    groundPos = vec3(nextPos.x, 0, nextPos.z);
    nextPos = vec3(nextPos.x, r, nextPos.z);
    const reflectedVy = Math.abs(nextVel.y) * config.physics.groundRestitution;
    nextVel = vec3(
      nextVel.x * config.physics.groundFriction,
      reflectedVy < 0.48 ? 0 : reflectedVy,
      nextVel.z * config.physics.groundFriction,
    );
  }

  return {
    ball: {
      ...ball,
      pos: nextPos,
      vel: nextVel,
      spin: nextSpin,
      touchedNetThisFlight,
      isPowerShot: nextIsPowerShot,
    },
    hitGround,
    groundPos,
    hitNet,
    hitNetTape,
    netHitPos,
  };
}
