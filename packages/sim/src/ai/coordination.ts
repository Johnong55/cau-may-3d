import type { GameConfig } from '../config/gameConfig.js';
import { clamp, vec3, type Vec3 } from '../math/vec3.js';
import type { PlayerRole, SimState, TeamId } from '../types.js';
import {
  computeInterceptPlan,
  type InterceptPlan,
  type TrajectoryPrediction,
} from './prediction.js';

export interface TeamCoordination {
  readonly callerId: string | null;
  readonly intercepts: Readonly<Record<string, InterceptPlan>>;
  readonly coverPositions: Readonly<Record<string, Vec3>>;
}

function baseRoleFormationPos(
  role: PlayerRole,
  team: TeamId,
  attacking: boolean,
  ballX: number,
  config: GameConfig,
  opponentBias: { readonly x: number; readonly z: number },
): Vec3 {
  const sideSign = team === 'A' ? 1 : -1;
  const shiftX = clamp(ballX * 0.24, -0.85, 0.85) + opponentBias.x * (attacking ? 0.2 : 0.85);

  switch (role) {
    case 'tekong': {
      const baseZ = sideSign * (attacking ? 4.4 : 4.65);
      return vec3(
        clamp(shiftX * 0.65, -config.court.halfWidth + 0.65, config.court.halfWidth - 0.65),
        0,
        clamp(baseZ + opponentBias.z * 0.35, sideSign > 0 ? 3.1 : -6.2, sideSign > 0 ? 6.2 : -3.1),
      );
    }
    case 'feeder': {
      const baseX = sideSign * -1.55 + shiftX * 0.4;
      const baseZ = sideSign * (attacking ? 1.85 : 2.25);
      return vec3(
        clamp(
          baseX,
          -config.court.halfWidth + 0.5,
          sideSign > 0 ? -0.35 : config.court.halfWidth - 0.5,
        ),
        0,
        baseZ,
      );
    }
    case 'striker': {
      const baseX = sideSign * 1.55 + shiftX * 0.4;
      const baseZ = sideSign * (attacking ? 1.35 : 2.05);
      return vec3(
        clamp(
          baseX,
          sideSign > 0 ? 0.35 : -config.court.halfWidth + 0.5,
          config.court.halfWidth - 0.5,
        ),
        0,
        baseZ,
      );
    }
  }
}

export function computeRoleZonePenalty(
  role: PlayerRole,
  team: TeamId,
  interceptPos: Vec3,
  touchCount: number,
  isSameTeamTouching: boolean,
): number {
  const sideSign = team === 'A' ? 1 : -1;
  const depthZ = interceptPos.z * sideSign;
  const sideX = interceptPos.x * sideSign;

  if (role === 'tekong') {
    let score = 0;
    if (depthZ >= 2.85) {
      score -= 1.3;
    } else if (depthZ < 2.25) {
      score += 1.8;
    }
    return score;
  }

  if (role === 'feeder') {
    let score = 0;
    if (depthZ < 3.15 && sideX <= 0.35) {
      score -= 1.1;
    }
    if (depthZ > 3.55) {
      score += 2.3;
    }
    if (sideX > 0.9) {
      score += 1.1;
    }
    if (isSameTeamTouching && touchCount === 1) {
      score -= 0.6;
    }
    return score;
  }

  // striker
  let score = 0;
  if (depthZ < 3.15 && sideX >= -0.35) {
    score -= 1.1;
  }
  if (depthZ > 3.55) {
    score += 2.3;
  }
  if (sideX < -0.9) {
    score += 1.1;
  }
  if (isSameTeamTouching && touchCount >= 2) {
    score -= 0.7;
  }
  return score;
}

export function evaluateTeamCoordination(
  state: SimState,
  team: TeamId,
  prediction: TrajectoryPrediction,
  config: GameConfig,
  anticipation: number,
  opponentBias: { readonly x: number; readonly z: number },
): TeamCoordination {
  const teamPlayers = state.players.filter((p) => p.team === team);
  const intercepts: Record<string, InterceptPlan> = {};
  const sideSign = team === 'A' ? 1 : -1;

  const ballComingToSide =
    prediction.landingPos.z * sideSign > 0.1 ||
    (state.ball.pos.z * sideSign > 0.1 && state.ball.vel.z * sideSign >= -0.4);

  let callerId: string | null = null;
  let bestCallerScore = Infinity;
  const isSameTeamTouching = state.rally.touchingTeam === team;

  for (const p of teamPlayers) {
    const plan = computeInterceptPlan(p, prediction, config, anticipation);
    intercepts[p.id] = plan;

    if (!ballComingToSide && state.ball.pos.z * sideSign <= 0.1) {
      continue;
    }

    let score = plan.arrivalTimeSec + (plan.reachable ? -10 : 0);

    if (teamPlayers.length > 1) {
      score += computeRoleZonePenalty(
        p.role,
        team,
        plan.interceptPos,
        state.rally.touchCount,
        isSameTeamTouching,
      );

      // Avoid consecutive touches in 2v2/3v3 so teammates link 3-touch passes cleanly
      if (state.rally.lastTouchPlayerId === p.id && state.rally.touchCount >= 1) {
        score += 1.5;
      }

      // Let human teammates take balls inside or near their reach so bots don't steal their shots
      if (!p.isBot && plan.reachable) {
        const distToSpot = Math.hypot(p.pos.x - plan.interceptPos.x, p.pos.z - plan.interceptPos.z);
        if (distToSpot <= 2.3) {
          score -= 1.35;
        }
      }
    }

    if (score < bestCallerScore) {
      bestCallerScore = score;
      callerId = p.id;
    }
  }

  const attacking = state.rally.touchingTeam === team;
  const coverPositions: Record<string, Vec3> = {};
  for (const p of teamPlayers) {
    // In 1v1, tekong defends slightly further forward than 3v3 backcourt
    if (state.mode === '1v1') {
      const z1v1 = sideSign * (attacking ? 3.2 : 3.7);
      coverPositions[p.id] = vec3(
        clamp(state.ball.pos.x * 0.25 + opponentBias.x, -2.2, 2.2),
        0,
        clamp(z1v1 + opponentBias.z * 0.5, sideSign > 0 ? 1.8 : -5.6, sideSign > 0 ? 5.6 : -1.8),
      );
    } else {
      coverPositions[p.id] = baseRoleFormationPos(
        p.role,
        team,
        attacking,
        state.ball.pos.x,
        config,
        opponentBias,
      );
    }
  }

  return {
    callerId,
    intercepts,
    coverPositions,
  };
}
