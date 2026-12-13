import type { GameConfig } from '../config/gameConfig.js';
import { add, clamp, cross, length, scale, vec3, ZERO_VEC3, type Vec3 } from '../math/vec3.js';
import type { BallState } from '../types.js';
import { stepBallPhysics } from './ballPhysics.js';

export interface BallisticLaunchOptions {
  readonly apexHeight?: number;
  readonly speed?: number;
  readonly preferHighArc?: boolean;
}

export interface BallisticSolution {
  readonly velocity: Vec3;
  readonly flightTime: number;
  readonly reachable: boolean;
}

export interface LandingPrediction {
  readonly pos: Vec3;
  readonly timeSec: number;
  readonly hitsNet: boolean;
}

function solveAnalyticApex(
  from: Vec3,
  to: Vec3,
  apexHeight: number,
  gravity: number,
): BallisticSolution {
  const apex = Math.max(apexHeight, Math.max(from.y, to.y) + 0.18);
  const vy = Math.sqrt(2 * gravity * (apex - from.y));
  const tUp = vy / gravity;
  const tDown = Math.sqrt(2 * gravity * Math.max(0.001, apex - to.y)) / gravity;
  const flightTime = Math.max(0.05, tUp + tDown);
  const vx = (to.x - from.x) / flightTime;
  const vz = (to.z - from.z) / flightTime;

  return {
    velocity: vec3(vx, vy, vz),
    flightTime,
    reachable: true,
  };
}

function simulateDragLanding(
  from: Vec3,
  initialVel: Vec3,
  targetY: number,
  gravity: number,
  dragCoeff: number,
  dt: number,
): { readonly landPos: Vec3; readonly flightTime: number; readonly maxApex: number } {
  let pos = from;
  let vel = initialVel;
  let maxApex = from.y;
  let elapsed = 0;

  for (let step = 0; step < 360; step++) {
    const prevPos = pos;
    const speed = length(vel);
    const dragFactor = -dragCoeff * speed;
    const ax = vel.x * dragFactor;
    const ay = -gravity + vel.y * dragFactor;
    const az = vel.z * dragFactor;

    vel = vec3(vel.x + ax * dt, vel.y + ay * dt, vel.z + az * dt);
    pos = vec3(pos.x + vel.x * dt, pos.y + vel.y * dt, pos.z + vel.z * dt);
    elapsed += dt;
    if (pos.y > maxApex) {
      maxApex = pos.y;
    }

    if (vel.y <= 0 && pos.y <= targetY && prevPos.y >= targetY) {
      const denom = Math.max(1e-6, prevPos.y - pos.y);
      const frac = clamp((prevPos.y - targetY) / denom, 0, 1);
      const landPos = vec3(
        prevPos.x + (pos.x - prevPos.x) * frac,
        targetY,
        prevPos.z + (pos.z - prevPos.z) * frac,
      );
      return {
        landPos,
        flightTime: elapsed - (1 - frac) * dt,
        maxApex,
      };
    }
  }

  return { landPos: vec3(pos.x, targetY, pos.z), flightTime: elapsed, maxApex };
}

export function solveBallisticLaunch(
  from: Vec3,
  to: Vec3,
  opts: BallisticLaunchOptions,
  gravity: number,
  dragCoeff = 0,
  fixedDt = 1 / 60,
  dragIters = 3,
): BallisticSolution {
  if (opts.speed !== undefined) {
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const range = Math.hypot(dx, dz);
    const dy = to.y - from.y;
    const v = Math.max(0.1, opts.speed);
    const v2 = v * v;
    const v4 = v2 * v2;

    if (range < 1e-4) {
      return {
        velocity: vec3(0, dy >= 0 ? v : -v, 0),
        flightTime: Math.max(0.05, Math.abs(dy) / v),
        reachable: v2 >= 2 * gravity * Math.max(0, dy),
      };
    }

    const disc = v4 - gravity * (gravity * range * range + 2 * dy * v2);
    if (disc >= 0) {
      const sqrtDisc = Math.sqrt(disc);
      const tanTheta = opts.preferHighArc
        ? (v2 + sqrtDisc) / (gravity * range)
        : (v2 - sqrtDisc) / (gravity * range);
      const theta = Math.atan(tanTheta);
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const vh = v * cosT;
      const vx = (dx / range) * vh;
      const vz = (dz / range) * vh;
      const vy = v * sinT;
      const flightTime = range / Math.max(0.05, vh);
      return {
        velocity: vec3(vx, vy, vz),
        flightTime,
        reachable: true,
      };
    }

    // Unreachable at requested speed: launch at optimal ~45° toward target
    const angle = Math.PI / 4;
    const vh = v * Math.cos(angle);
    const vy = v * Math.sin(angle);
    return {
      velocity: vec3((dx / range) * vh, vy, (dz / range) * vh),
      flightTime: range / Math.max(0.05, vh),
      reachable: false,
    };
  }

  const desiredApex = opts.apexHeight ?? Math.max(from.y, to.y) + 2.0;
  if (dragCoeff <= 0 || dragIters <= 0) {
    return solveAnalyticApex(from, to, desiredApex, gravity);
  }

  let virtTo = to;
  let virtApex = desiredApex;
  let solution = solveAnalyticApex(from, virtTo, virtApex, gravity);

  for (let i = 0; i < dragIters; i++) {
    const sim = simulateDragLanding(from, solution.velocity, to.y, gravity, dragCoeff, fixedDt);
    const errX = to.x - sim.landPos.x;
    const errZ = to.z - sim.landPos.z;
    const apexErr = Math.max(desiredApex, Math.max(from.y, to.y) + 0.18) - sim.maxApex;

    virtTo = vec3(virtTo.x + errX, to.y, virtTo.z + errZ);
    virtApex = virtApex + apexErr * 0.7;
    solution = solveAnalyticApex(from, virtTo, virtApex, gravity);
    solution = {
      velocity: solution.velocity,
      flightTime: sim.flightTime,
      reachable: true,
    };
  }

  return solution;
}

export function predictBallLanding(
  pos: Vec3,
  vel: Vec3,
  spin: Vec3,
  config: GameConfig,
  maxSteps = 240,
  isPowerShot = false,
): LandingPrediction {
  let simBall: BallState = {
    pos,
    vel,
    spin,
    inPlay: true,
    lastTouchTeam: null,
    lastTouchPlayerId: null,
    touchedNetThisFlight: false,
    sideOnLastHit: null,
    isPowerShot,
  };
  let hitsNet = false;
  const dt = config.physics.fixedDt;

  for (let step = 1; step <= maxSteps; step++) {
    const res = stepBallPhysics(simBall, config);
    simBall = res.ball;
    if (res.hitNet) {
      hitsNet = true;
    }
    if (res.hitGround && res.groundPos) {
      return {
        pos: res.groundPos,
        timeSec: step * dt,
        hitsNet,
      };
    }
  }

  return {
    pos: vec3(simBall.pos.x, 0, simBall.pos.z),
    timeSec: maxSteps * dt,
    hitsNet,
  };
}

export function computeSpinVelocity(vel: Vec3, topSpinRadS: number, sideSpinRadS = 0): Vec3 {
  const horizLen = Math.hypot(vel.x, vel.z);
  if (horizLen < 1e-4) {
    return ZERO_VEC3;
  }
  const dirX = vel.x / horizLen;
  const dirZ = vel.z / horizLen;
  // Cross product of (spinAxis) x (vel) gives downward force for topspin when spinAxis = (-dirZ, 0, dirX)
  // Wait: cross((-dirZ, 0, dirX), (dirX, 0, dirZ)) = (0, dirX^2 + dirZ^2, 0)? Wait:
  // cross((sx, sy, sz), (vx, vy, vz)) = (sy*vz - sz*vy, sz*vx - sx*vz, sx*vy - sy*vx)
  // For downward Magnus (negative Y) when moving in +dir: sz*dirX - sx*dirZ < 0 -> sx = dirZ, sz = -dirX!
  // Let's verify: sz*dirX - sx*dirZ = (-dirX)*dirX - (dirZ)*dirZ = -(dirX^2 + dirZ^2) = -1.
  const topAxis = vec3(dirZ * topSpinRadS, sideSpinRadS, -dirX * topSpinRadS);
  return add(ZERO_VEC3, scale(topAxis, 1));
}

export function applyMagnusPreview(spin: Vec3, vel: Vec3, magnusCoeff: number): Vec3 {
  return scale(cross(spin, vel), magnusCoeff);
}
