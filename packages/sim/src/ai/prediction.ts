import type { GameConfig } from '../config/gameConfig.js';
import { clamp, vec3, type Vec3 } from '../math/vec3.js';
import type { PlayerState } from '../types.js';

export interface TrajectorySample {
  readonly timeSec: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vy: number;
}

export interface TrajectoryPrediction {
  readonly samples: readonly TrajectorySample[];
  readonly landingPos: Vec3;
  readonly landingTimeSec: number;
  readonly hitsNet: boolean;
}

export interface InterceptPlan {
  readonly interceptPos: Vec3;
  readonly interceptTimeSec: number;
  readonly arrivalTimeSec: number;
  readonly needsJump: boolean;
  readonly needsDive: boolean;
  readonly reachable: boolean;
  readonly ballHeight: number;
}

/**
 * Fast scalar trajectory rollout mirroring stepBallPhysics (gravity, drag, Magnus, swept net, ground).
 */
export function predictBallTrajectory(
  pos: Vec3,
  vel: Vec3,
  spin: Vec3,
  config: GameConfig,
  maxSteps = config.botTuning.trajectoryMaxSteps,
  sampleStride = config.botTuning.trajectorySampleStride,
  isPowerShot = false,
): TrajectoryPrediction {
  const dt = config.physics.fixedDt;
  let g = config.physics.gravity * (isPowerShot ? config.physics.powerShotGravityScale : 1);
  const drag = config.physics.airDragCoeff;
  const magnus = config.physics.magnusCoeff;
  const spinDecay = config.physics.spinDecayRate;
  const maxSpeed = config.physics.maxBallSpeed;
  const r = config.physics.ballRadius;
  const netHalfSpan = config.court.halfWidth + config.court.netPostOffsetX;
  const tapeBottom = config.court.netHeight - config.court.netTapeThickness;
  const tapeTop = config.court.netHeight + r;
  const netBottom = config.court.netBottomHeight - r;

  let px = pos.x;
  let py = pos.y;
  let pz = pos.z;
  let vx = vel.x;
  let vy = vel.y;
  let vz = vel.z;
  let sx = spin.x;
  let sy = spin.y;
  let sz = spin.z;

  const samples: TrajectorySample[] = [];
  let hitsNet = false;

  for (let step = 1; step <= maxSteps; step++) {
    const prevX = px;
    const prevY = py;
    const prevZ = pz;

    const speed = Math.sqrt(vx * vx + vy * vy + vz * vz);
    const dragFactor = -drag * speed;

    // cross(spin, vel)
    const mx = (sy * vz - sz * vy) * magnus;
    const my = (sz * vx - sx * vz) * magnus;
    const mz = (sx * vy - sy * vx) * magnus;

    vx += (vx * dragFactor + mx) * dt;
    vy += (-g + vy * dragFactor + my) * dt;
    vz += (vz * dragFactor + mz) * dt;

    const nextSpeed = Math.sqrt(vx * vx + vy * vy + vz * vz);
    if (nextSpeed > maxSpeed) {
      const inv = maxSpeed / nextSpeed;
      vx *= inv;
      vy *= inv;
      vz *= inv;
    }

    sx *= spinDecay;
    sy *= spinDecay;
    sz *= spinDecay;

    px += vx * dt;
    py += vy * dt;
    pz += vz * dt;

    const crossesNet =
      (prevZ > r && pz <= r) ||
      (prevZ < -r && pz >= -r) ||
      (prevZ * pz <= 0 && Math.abs(prevZ - pz) > 1e-6);

    if (crossesNet) {
      const denom = pz - prevZ;
      const t = Math.abs(denom) > 1e-6 ? clamp(-prevZ / denom, 0, 1) : 0.5;
      const ix = prevX + (px - prevX) * t;
      const iy = prevY + (py - prevY) * t;

      if (Math.abs(ix) <= netHalfSpan) {
        const sideSign = prevZ >= 0 ? 1 : -1;
        if (iy >= tapeBottom && iy <= tapeTop) {
          hitsNet = true;
          g = config.physics.gravity;
          if (iy >= config.court.netHeight - 0.01 && Math.abs(vz) > 1.2) {
            vx *= 0.7;
            vy = Math.max(1.1, Math.abs(vy) * 0.4 + 0.9);
            vz *= 0.42;
          } else {
            vx *= 0.65;
            vy = Math.max(0.8, vy * 0.5 + 0.6);
            vz = -vz * config.physics.netTapeRestitution;
            px = ix;
            py = iy;
            pz = sideSign * (r + 0.015);
          }
        } else if (iy >= netBottom && iy < tapeBottom) {
          hitsNet = true;
          g = config.physics.gravity;
          vx *= 0.25;
          vy = Math.min(vy * 0.25, 0.2);
          vz = sideSign * Math.max(0.35, Math.abs(vz) * config.physics.netMeshDamping);
          px = ix;
          py = iy;
          pz = sideSign * (r + 0.02);
        }
      }
    }

    if (py <= r) {
      const landPos = vec3(px, 0, pz);
      const timeSec = step * dt;
      samples.push({ timeSec, x: px, y: r, z: pz, vy });
      return {
        samples,
        landingPos: landPos,
        landingTimeSec: timeSec,
        hitsNet,
      };
    }

    if (step % sampleStride === 0) {
      samples.push({
        timeSec: step * dt,
        x: px,
        y: py,
        z: pz,
        vy,
      });
    }
  }

  return {
    samples,
    landingPos: vec3(px, 0, pz),
    landingTimeSec: maxSteps * dt,
    hitsNet,
  };
}

export function computeInterceptPlan(
  player: PlayerState,
  prediction: TrajectoryPrediction,
  config: GameConfig,
  anticipation: number,
): InterceptPlan {
  const sideSign = player.team === 'A' ? 1 : -1;
  const effectiveSpeed = config.player.moveSpeed * (0.58 + 0.42 * anticipation);
  const reachPad = config.player.reachRadius * 0.55;
  const diveBonusDist = config.player.diveSpeed * config.player.diveDurationSec * 0.65;

  let bestScore = Infinity;
  let bestPlan: InterceptPlan | null = null;

  for (const s of prediction.samples) {
    if (s.z * sideSign < 0.22 || s.y < 0.12 || s.y > 2.55) {
      continue;
    }

    const distXZ = Math.hypot(s.x - player.pos.x, s.z - player.pos.z);
    const reachDist = Math.max(0, distXZ - reachPad);
    const arrivalTime = reachDist / effectiveSpeed;

    const standReachable = s.y <= 1.65 && arrivalTime <= s.timeSec + 0.04;
    const jumpReachable =
      s.y > 1.55 &&
      s.y <= 2.45 &&
      s.z * sideSign < 3.6 &&
      distXZ / effectiveSpeed <= s.timeSec + 0.02;
    const diveReachable =
      !standReachable &&
      s.y <= 1.25 &&
      reachDist <= effectiveSpeed * s.timeSec + diveBonusDist &&
      s.timeSec <= 0.75;

    if (!standReachable && !jumpReachable && !diveReachable) {
      continue;
    }

    // Favor comfortable standing contact near sweetSpotHeightM or clean net jump-spikes
    const sweetDiff = Math.abs(s.y - config.hitModel.sweetSpotHeightM);
    let score = s.timeSec * 0.8 + sweetDiff * 0.6 + distXZ * 0.08;
    if (diveReachable) {
      score += 1.4;
    } else if (jumpReachable) {
      // Reward jump-spike opportunities near the net when descending
      const nearNet = s.z * sideSign < 2.2 ? -0.35 : 0.45;
      score += nearNet + (s.vy <= 0.6 ? -0.15 : 0.25);
    }

    if (score < bestScore) {
      bestScore = score;
      bestPlan = {
        interceptPos: vec3(s.x, s.y, s.z),
        interceptTimeSec: s.timeSec,
        arrivalTimeSec: arrivalTime,
        needsJump: jumpReachable,
        needsDive: diveReachable,
        reachable: true,
        ballHeight: s.y,
      };
    }
  }

  if (bestPlan) {
    return bestPlan;
  }

  const lp = prediction.landingPos;
  const distXZ = Math.hypot(lp.x - player.pos.x, lp.z - player.pos.z);
  return {
    interceptPos: lp,
    interceptTimeSec: prediction.landingTimeSec,
    arrivalTimeSec: Math.max(0, distXZ - reachPad) / effectiveSpeed,
    needsJump: false,
    needsDive: false,
    reachable: false,
    ballHeight: 0,
  };
}
