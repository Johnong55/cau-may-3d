import type { GameConfig } from '../config/gameConfig.js';
import type { SeededRng } from '../math/prng.js';
import { clamp, distance, vec3, ZERO_VEC3, type Vec3 } from '../math/vec3.js';
import type {
  BallState,
  BodyPart,
  HitActionType,
  MatchPhase,
  PlayerInput,
  PlayerState,
  RallyState,
  TimingQuality,
} from '../types.js';
import { computeSpinVelocity, solveBallisticLaunch } from './ballistics.js';

export type StrikeReadiness = 'none' | 'ready' | 'volley';
export type PowerBarZone = 'low' | 'green' | 'over';

export function computeOscillatingCharge(elapsedSec: number, sweepSec: number): number {
  if (elapsedSec <= 0 || sweepSec <= 0) {
    return 0;
  }
  const period = sweepSec * 2;
  const phase = (elapsedSec % period) / sweepSec;
  return phase <= 1 ? phase : 2 - phase;
}

export function isInPowerGreenZone(charge: number, config: GameConfig): boolean {
  return charge >= config.hitModel.powerGreenMin && charge <= config.hitModel.powerGreenMax;
}

export function evaluatePowerBarZone(charge: number, config: GameConfig): PowerBarZone {
  if (charge > config.hitModel.powerGreenMax) {
    return 'over';
  }
  if (charge >= config.hitModel.powerGreenMin) {
    return 'green';
  }
  return 'low';
}

export interface HitAttemptResult {
  readonly connected: boolean;
  readonly bodyPart: BodyPart;
  readonly timing: TimingQuality;
  readonly actionType: HitActionType;
  readonly targetPos: Vec3;
  readonly newBallVel: Vec3;
  readonly newBallSpin: Vec3;
  readonly superKick: boolean;
}

export function computeContactReach(
  player: PlayerState,
  config: GameConfig,
): { readonly origin: Vec3; readonly maxReach: number } {
  const isAerial = !player.grounded && player.actionState !== 'dive';
  const originY =
    player.pos.y +
    (isAerial ? config.hitModel.aerialContactOriginY : config.hitModel.standingContactOriginY);
  let maxReach = config.player.reachRadius;
  if (player.actionState === 'dive') {
    maxReach += config.hitModel.diveReachBonusM;
  } else if (isAerial) {
    maxReach += config.hitModel.aerialReachBonusM;
  }
  return {
    origin: vec3(player.pos.x, originY, player.pos.z),
    maxReach,
  };
}

export function measureContactReach(
  player: PlayerState,
  ballPos: Vec3,
  config: GameConfig,
): {
  readonly origin: Vec3;
  readonly maxReach: number;
  readonly normalizedDist: number;
  readonly effectiveDist: number;
} {
  const { origin, maxReach } = computeContactReach(player, config);
  const dx = ballPos.x - origin.x;
  const dz = ballPos.z - origin.z;
  const dy = ballPos.y - origin.y;
  const maxReachY = maxReach + (dy > 0 ? config.hitModel.overheadReachYBonusM : 0.15);
  const normalizedDist = Math.hypot(dx / maxReach, dy / maxReachY, dz / maxReach);
  return {
    origin,
    maxReach,
    normalizedDist,
    effectiveDist: normalizedDist * maxReach,
  };
}

export function evaluateStrikeReadiness(
  player: PlayerState,
  ball: BallState,
  config: GameConfig,
): StrikeReadiness {
  if (!ball.inPlay) {
    return 'none';
  }
  const { maxReach, normalizedDist } = measureContactReach(player, ball.pos, config);
  const distXZ = Math.hypot(ball.pos.x - player.pos.x, ball.pos.z - player.pos.z);

  if (
    (!player.grounded &&
      normalizedDist <= 1 &&
      ball.pos.y >= config.hitModel.spikeMinBallHeightM) ||
    (player.grounded &&
      distXZ <= maxReach + config.hitModel.aerialReachBonusM &&
      ball.pos.y >= config.hitModel.spikeMinBallHeightM + 0.12 &&
      ball.pos.y <= 2.65)
  ) {
    return 'volley';
  }
  if (normalizedDist <= 1) {
    return 'ready';
  }
  return 'none';
}

function selectBodyPart(player: PlayerState, ball: BallState, actionType: HitActionType): BodyPart {
  if (player.actionState === 'dive' || actionType === 'spike' || actionType === 'serve') {
    return 'foot';
  }
  const relY = ball.pos.y - player.pos.y;
  if (relY < 0.82) {
    return 'foot';
  }
  if (relY < 1.12) {
    return 'knee';
  }
  if (relY < 1.62) {
    return 'chest';
  }
  return 'head';
}

function selectActionType(
  player: PlayerState,
  ball: BallState,
  input: PlayerInput,
  phase: MatchPhase,
  rally: RallyState,
  config: GameConfig,
): HitActionType {
  if (phase === 'SERVE_TOSS') {
    return 'serve';
  }
  if (player.actionState === 'dive') {
    return 'dive';
  }
  if (phase === 'RALLY' && input.trapPressed) {
    return rally.touchingTeam === player.team && rally.touchCount >= 1 ? 'set' : 'receive';
  }
  const sideSign = player.team === 'A' ? 1 : -1;
  const aimingOwnHalf = input.aimZ * sideSign > 0.15;
  if (!player.grounded && ball.pos.y >= config.hitModel.spikeMinBallHeightM && !aimingOwnHalf) {
    return 'spike';
  }
  if (aimingOwnHalf) {
    return rally.touchingTeam === player.team && rally.touchCount >= 1 ? 'set' : 'receive';
  }
  if (rally.touchingTeam === player.team && rally.touchCount === 1) {
    return 'set';
  }
  return 'receive';
}

function evaluateTiming(
  distToContact: number,
  maxReach: number,
  ballY: number,
  sweetSpotY: number,
  config: GameConfig,
): TimingQuality {
  const reachRatio = distToContact / Math.max(0.01, maxReach);
  const heightDiff = Math.abs(ballY - sweetSpotY);
  const combinedErr = reachRatio * 0.65 + (heightDiff / 1.4) * 0.35;

  const perfectThreshold =
    config.hitModel.perfectWindowSec / Math.max(0.01, config.hitModel.lateWindowSec);
  const goodThreshold =
    config.hitModel.goodWindowSec / Math.max(0.01, config.hitModel.lateWindowSec);

  if (combinedErr <= perfectThreshold + 0.28) {
    return 'perfect';
  }
  if (combinedErr <= goodThreshold + 0.25) {
    return 'good';
  }
  return 'late';
}

function defaultTargetForShot(
  player: PlayerState,
  actionType: HitActionType,
  input: PlayerInput,
  phase: MatchPhase,
  config: GameConfig,
): { readonly target: Vec3; readonly isSelfSet: boolean } {
  const sideSign = player.team === 'A' ? 1 : -1;
  const oppSign = -sideSign;
  const maxZ = config.court.halfLength - 0.18;
  const maxX = config.court.halfWidth - 0.18;

  // Serve always goes over the net onto opponent's half
  if (actionType === 'serve') {
    const serveMaxX = config.court.halfWidth - 0.22;
    const serveMaxZ = config.court.halfLength - 0.22;
    const clampedX = clamp(input.aimX, -serveMaxX, serveMaxX);
    const clampedZ =
      oppSign > 0 ? clamp(input.aimZ, 1.3, serveMaxZ) : clamp(input.aimZ, -serveMaxZ, -1.3);
    return { target: vec3(clampedX, 0.08, clampedZ), isSelfSet: false };
  }

  // Clutch dive saves ALWAYS loft safely over the net into opponent court
  if (actionType === 'dive') {
    const clampedX = clamp(
      input.aimX * 0.75,
      -(config.court.halfWidth - 0.65),
      config.court.halfWidth - 0.65,
    );
    const desiredDepth =
      Math.abs(input.aimZ) > 0.5 && input.aimZ * oppSign > 0 ? Math.abs(input.aimZ) : 3.8;
    const clampedZ = oppSign * clamp(desiredDepth, 2.0, config.court.halfLength - 0.8);
    return { target: vec3(clampedX, 0.08, clampedZ), isSelfSet: false };
  }

  // Directional Cushion Trap / Self-Set following physical joystick or WASD vector
  if (input.trapPressed && phase === 'RALLY') {
    const moveLen = Math.hypot(input.moveX, input.moveZ);
    const ownMinZ = 0.55;
    const ownMaxZ = config.court.halfLength - 0.35;
    const maxTrapX = config.court.halfWidth - 0.35;
    if (moveLen > 0.15) {
      const dirX = input.moveX / moveLen;
      const dirZ = input.moveZ / moveLen;
      const travelDist = 1.35 + 0.95 * Math.min(1, moveLen);
      const tx = clamp(player.pos.x + dirX * travelDist, -maxTrapX, maxTrapX);
      const rawZ = player.pos.z + dirZ * travelDist;
      const tz = sideSign > 0 ? clamp(rawZ, ownMinZ, ownMaxZ) : clamp(rawZ, -ownMaxZ, -ownMinZ);
      return { target: vec3(tx, 0.08, tz), isSelfSet: true };
    }
    const tx = clamp(player.pos.x * 0.85, -2.0, 2.0);
    const tz = sideSign * clamp(player.pos.z * sideSign - 1.0, 0.85, ownMaxZ);
    return { target: vec3(tx, 0.08, tz), isSelfSet: true };
  }

  // Own-half cursor aim during RALLY enables 3-touch self-set combos (even in 1v1!)
  if (input.aimZ * sideSign > 0.15) {
    const clampedX = clamp(
      input.aimX,
      -(config.court.halfWidth - 0.35),
      config.court.halfWidth - 0.35,
    );
    const clampedZ =
      sideSign > 0
        ? clamp(input.aimZ, 0.6, config.court.halfLength - 0.3)
        : clamp(input.aimZ, -(config.court.halfLength - 0.3), -0.6);
    return { target: vec3(clampedX, 0.08, clampedZ), isSelfSet: true };
  }

  // Opponent-half aim (attack / spike / clear)
  if (actionType === 'spike' || input.aimZ * oppSign > 0.2) {
    const clampedX = clamp(input.aimX, -maxX, maxX);
    const clampedZ = oppSign > 0 ? clamp(input.aimZ, 0.8, maxZ) : clamp(input.aimZ, -maxZ, -0.8);
    return { target: vec3(clampedX, 0.08, clampedZ), isSelfSet: false };
  }

  if (Math.hypot(input.aimX, input.aimZ) > 0.1) {
    return {
      target: vec3(clamp(input.aimX, -maxX, maxX), 0.08, clamp(input.aimZ, -maxZ, maxZ)),
      isSelfSet: false,
    };
  }
  return { target: vec3(0, 0.08, oppSign * 3.8), isSelfSet: false };
}

export function computeHitOutcome(
  player: PlayerState,
  ball: BallState,
  input: PlayerInput,
  phase: MatchPhase,
  rally: RallyState,
  rng: SeededRng,
  config: GameConfig,
): HitAttemptResult | null {
  const { maxReach, normalizedDist, effectiveDist } = measureContactReach(player, ball.pos, config);

  if (normalizedDist > 1) {
    return null;
  }

  // Incoming blazing Power Kicks can ONLY be defended by a Clutch Dive Save (E / DIVE)!
  if (
    ball.isPowerShot &&
    ball.lastTouchTeam !== null &&
    ball.lastTouchTeam !== player.team &&
    player.actionState !== 'dive'
  ) {
    return null;
  }

  const actionType = selectActionType(player, ball, input, phase, rally, config);
  const bodyPart = selectBodyPart(player, ball, actionType);
  const timing = evaluateTiming(
    effectiveDist,
    maxReach,
    ball.pos.y,
    player.pos.y + config.hitModel.sweetSpotHeightM,
    config,
  );

  const charge = clamp(input.actionCharge, 0, 1);
  const { target: baseTarget, isSelfSet } = defaultTargetForShot(
    player,
    actionType,
    input,
    phase,
    config,
  );
  const superKick =
    !isSelfSet &&
    (actionType === 'spike' || actionType === 'serve' || actionType === 'receive') &&
    isInPowerGreenZone(charge, config);
  const effectiveCharge = !superKick && charge > config.hitModel.powerGreenMax ? 0.55 : charge;

  let sigma = config.hitModel.lateAimSigmaM;
  if (timing === 'perfect') {
    sigma = config.hitModel.perfectAimSigmaM;
  } else if (timing === 'good') {
    sigma = config.hitModel.goodAimSigmaM;
  }
  if (isSelfSet) {
    sigma *= config.hitModel.selfSetSigmaScale;
  } else if (superKick) {
    sigma *= config.hitModel.superKickSigmaScale;
  }

  const rawNoisyX = baseTarget.x + rng.nextGaussian(0, sigma);
  const rawNoisyZ = baseTarget.z + rng.nextGaussian(0, sigma);
  const keepInsideCourt = !isSelfSet && (timing === 'perfect' || timing === 'good');
  const noisyTarget = keepInsideCourt
    ? vec3(
        clamp(rawNoisyX, -(config.court.halfWidth - 0.06), config.court.halfWidth - 0.06),
        baseTarget.y,
        clamp(rawNoisyZ, -(config.court.halfLength - 0.06), config.court.halfLength - 0.06),
      )
    : vec3(rawNoisyX, baseTarget.y, rawNoisyZ);

  const isAerialServe =
    actionType === 'serve' && !player.grounded && ball.pos.y >= config.hitModel.spikeMinBallHeightM;

  let apexHeight = config.hitModel.receiveApexM;
  if (actionType === 'serve') {
    if (isAerialServe) {
      // Jump volley serve attacks sharper downward across the net!
      apexHeight = superKick
        ? Math.max(
            ball.pos.y + 0.04,
            config.court.netHeight + config.hitModel.superKickNetClearanceM,
          )
        : Math.max(ball.pos.y + 0.08, config.court.netHeight + 0.42 - effectiveCharge * 0.22);
    } else {
      // Standing whip serve
      apexHeight = superKick
        ? config.court.netHeight + 0.24
        : config.hitModel.serveApexM - effectiveCharge * 0.55;
    }
  } else if (actionType === 'spike') {
    apexHeight = superKick
      ? Math.max(ball.pos.y + 0.05, config.court.netHeight + config.hitModel.superKickNetClearanceM)
      : Math.max(ball.pos.y + 0.12, config.hitModel.spikeApexM - effectiveCharge * 0.42);
  } else if (isSelfSet) {
    if (input.trapPressed) {
      apexHeight =
        actionType === 'set' ? config.hitModel.selfSetApexM : config.hitModel.cushionTrapApexM;
    } else {
      apexHeight =
        actionType === 'set'
          ? config.hitModel.selfSetApexM + effectiveCharge * 0.3
          : config.hitModel.cushionTrapApexM + effectiveCharge * 0.2;
    }
  } else if (actionType === 'set') {
    apexHeight = config.hitModel.setApexM + effectiveCharge * 0.35;
  } else if (actionType === 'dive') {
    apexHeight = config.hitModel.diveSaveApexM;
  } else {
    // Offensive standing kick aimed over the net drives lower with charge; green zone unleashes Power Kick
    apexHeight = superKick
      ? Math.max(ball.pos.y + 0.08, config.court.netHeight + 0.18)
      : config.hitModel.receiveApexM - effectiveCharge * 0.95;
  }

  // Ensure trajectory clears the net if crossing Z = 0
  const crossesNet = ball.pos.z * noisyTarget.z < 0;
  if (crossesNet) {
    const minNetClearApex =
      config.court.netHeight +
      (superKick
        ? config.hitModel.superKickNetClearanceM
        : actionType === 'spike'
          ? 0.18
          : actionType === 'dive'
            ? 0.55
            : 0.42);
    apexHeight = Math.max(apexHeight, minNetClearApex);
  }

  const effectiveGravity =
    config.physics.gravity * (superKick ? config.physics.powerShotGravityScale : 1);

  const launch = solveBallisticLaunch(
    ball.pos,
    noisyTarget,
    { apexHeight },
    effectiveGravity,
    config.physics.airDragCoeff,
    config.physics.fixedDt,
    config.hitModel.dragCompensationIters,
  );

  const sideSpinRadS = clamp(player.vel.x * 1.4, -8, 8);
  let spin = ZERO_VEC3;
  if (superKick) {
    spin = computeSpinVelocity(
      launch.velocity,
      config.hitModel.defaultTopSpinRadS * config.hitModel.superKickSpinScale,
      sideSpinRadS,
    );
  } else if (actionType === 'spike' || actionType === 'serve') {
    spin = computeSpinVelocity(
      launch.velocity,
      config.hitModel.defaultTopSpinRadS * (0.7 + effectiveCharge * 0.5),
      sideSpinRadS,
    );
  } else if (actionType === 'receive' || actionType === 'set') {
    spin = computeSpinVelocity(
      launch.velocity,
      config.hitModel.defaultBackSpinRadS,
      sideSpinRadS * 0.5,
    );
  }

  return {
    connected: true,
    bodyPart,
    timing,
    actionType,
    targetPos: noisyTarget,
    newBallVel: launch.velocity,
    newBallSpin: spin,
    superKick,
  };
}

/**
 * Resolves an automatic net block when a jumping defender intercepts an incoming
 * opponent ball inside the net blocking zone.
 */
export function computeBlockOutcome(
  player: PlayerState,
  ball: BallState,
  rng: SeededRng,
  config: GameConfig,
): HitAttemptResult | null {
  if (player.grounded || player.actionState === 'dive' || !ball.inPlay || ball.isPowerShot) {
    return null;
  }
  if (ball.lastTouchTeam === null || ball.lastTouchTeam === player.team) {
    return null;
  }
  if (Math.abs(player.pos.z) > config.hitModel.blockNetZoneZ) {
    return null;
  }

  const sideSign = player.team === 'A' ? 1 : -1;
  const oppSign = -sideSign;
  if (ball.vel.z * sideSign <= 0.45 || ball.pos.y < config.hitModel.blockMinBallHeightM) {
    return null;
  }

  const blockOrigin = vec3(player.pos.x, player.pos.y + 1.25, player.pos.z);
  const dist = distance(blockOrigin, ball.pos);
  if (dist > config.hitModel.blockReachRadiusM) {
    return null;
  }

  const halfW = config.court.halfWidth;
  const targetX = clamp(
    ball.pos.x + (ball.pos.x - player.pos.x) * 1.3 + rng.nextGaussian(0, 0.25),
    -(halfW - 0.5),
    halfW - 0.5,
  );
  const targetZ = oppSign * clamp(2.1 + rng.nextRange(-0.4, 0.9), 1.2, 3.8);
  const targetPos = vec3(targetX, 0.08, targetZ);

  const apexHeight = Math.max(
    ball.pos.y + 0.14,
    config.court.netHeight + 0.32,
    config.hitModel.blockReturnApexM,
  );

  const launch = solveBallisticLaunch(
    ball.pos,
    targetPos,
    { apexHeight },
    config.physics.gravity,
    config.physics.airDragCoeff,
    config.physics.fixedDt,
    config.hitModel.dragCompensationIters,
  );

  const spin = computeSpinVelocity(
    launch.velocity,
    config.hitModel.defaultTopSpinRadS * 1.1,
    clamp(player.vel.x * 1.1, -6, 6),
  );

  return {
    connected: true,
    bodyPart: ball.pos.y - player.pos.y > 1.3 ? 'foot' : 'shoulder',
    timing: 'perfect',
    actionType: 'block',
    targetPos,
    newBallVel: launch.velocity,
    newBallSpin: spin,
    superKick: false,
  };
}
