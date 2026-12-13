import { DEFAULT_GAME_CONFIG, type GameConfig } from '../config/gameConfig.js';
import { predictBallLanding } from '../physics/ballistics.js';
import { clamp, distance, vec3 } from '../math/vec3.js';
import { createEmptyInput, type PlayerInput, type SimState } from '../types.js';

/**
 * M1 sparring bot using strictly the shared PlayerInput interface.
 * Replaced/expanded by the full 4-layer Bot AI in M3.
 */
export function computeSparringBotInput(
  state: SimState,
  playerId: string,
  config: GameConfig = DEFAULT_GAME_CONFIG,
): PlayerInput {
  const player = state.players.find((p) => p.id === playerId);
  if (!player) {
    return createEmptyInput(state.tick + 1, state.tick + 1);
  }

  const nextTick = state.tick + 1;
  const sideSign = player.team === 'A' ? 1 : -1;
  const oppSign = -sideSign;
  const aimSide = state.rally.rallyNumber % 2 === 0 ? -1.4 : 1.4;
  const defaultAimX = aimSide;
  const defaultAimZ = oppSign * (config.court.halfLength * 0.62);

  if (state.phase === 'PRE_SERVE') {
    const isServer = state.score.servingTeam === player.team && player.role === 'tekong';
    const shouldToss = isServer && state.rally.phaseTimerTicks >= 45;
    return {
      ...createEmptyInput(nextTick, nextTick),
      aimX: defaultAimX,
      aimZ: defaultAimZ,
      actionPressed: shouldToss,
    };
  }

  if (state.phase === 'SERVE_TOSS') {
    const isServer = state.score.servingTeam === player.team && player.role === 'tekong';
    const contactOrigin = vec3(player.pos.x, player.pos.y + 0.95, player.pos.z);
    const dist = distance(contactOrigin, state.ball.pos);
    const readyToKick =
      isServer &&
      state.ball.vel.y <= 0.4 &&
      state.ball.pos.y <= config.hitModel.sweetSpotHeightM + 0.35 &&
      dist <= config.player.reachRadius;

    return {
      ...createEmptyInput(nextTick, nextTick),
      aimX: defaultAimX,
      aimZ: defaultAimZ,
      actionPressed: readyToKick,
      actionCharge: 0.45,
    };
  }

  if (state.phase !== 'RALLY') {
    return createEmptyInput(nextTick, nextTick);
  }

  const landing = predictBallLanding(state.ball.pos, state.ball.vel, state.ball.spin, config, 180);
  const ballHeadingToMySide =
    landing.pos.z * sideSign > 0.1 ||
    (state.ball.pos.z * sideSign > 0 && state.ball.vel.z * sideSign >= -0.5);

  const homeZ = sideSign * (config.court.halfLength * 0.52);
  const targetX = ballHeadingToMySide
    ? clamp(landing.pos.x, -config.court.halfWidth + 0.3, config.court.halfWidth - 0.3)
    : 0;
  const targetZ = ballHeadingToMySide
    ? clamp(
        landing.pos.z,
        sideSign > 0 ? 0.55 : -config.court.halfLength,
        sideSign > 0 ? config.court.halfLength : -0.55,
      )
    : homeZ;

  const dx = targetX - player.pos.x;
  const dz = targetZ - player.pos.z;
  const distToTarget = Math.hypot(dx, dz);
  const moveDeadzone = 0.18;
  const moveX = distToTarget > moveDeadzone ? clamp(dx / distToTarget, -1, 1) : 0;
  const moveZ = distToTarget > moveDeadzone ? clamp(dz / distToTarget, -1, 1) : 0;

  const contactOrigin = vec3(player.pos.x, player.pos.y + 0.95, player.pos.z);
  const distToBall = distance(contactOrigin, state.ball.pos);
  const canHit =
    player.hitCooldownTicks === 0 &&
    distToBall <= config.player.reachRadius * 0.95 &&
    state.ball.pos.z * sideSign > -0.1;

  const shouldJump =
    player.grounded &&
    state.ball.pos.z * sideSign > 0.3 &&
    state.ball.pos.z * sideSign < 2.2 &&
    state.ball.pos.y > 1.75 &&
    state.ball.pos.y < 2.5 &&
    Math.abs(state.ball.pos.x - player.pos.x) < 0.85 &&
    state.ball.vel.y < 0;

  return {
    ...createEmptyInput(nextTick, nextTick),
    moveX,
    moveZ,
    aimX: defaultAimX,
    aimZ: defaultAimZ,
    actionPressed: canHit,
    actionCharge: 0.4,
    jumpPressed: shouldJump,
  };
}
