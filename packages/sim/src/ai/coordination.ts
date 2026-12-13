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
  const shiftX = clamp(ballX * 0.28, -1.0, 1.0) + opponentBias.x * (attacking ? 0.2 : 1.0);

  switch (role) {
    case 'tekong': {
      const baseZ = sideSign * (attacking ? 4.35 : 4.65);
      return vec3(
        clamp(shiftX * 0.7, -config.court.halfWidth + 0.6, config.court.halfWidth - 0.6),
        0,
        clamp(baseZ + opponentBias.z * 0.4, sideSign > 0 ? 2.6 : -6.2, sideSign > 0 ? 6.2 : -2.6),
      );
    }
    case 'feeder': {
      const baseX = sideSign * -1.35 + shiftX * 0.5;
      const baseZ = sideSign * (attacking ? 1.85 : 2.35);
      return vec3(
        clamp(baseX, -config.court.halfWidth + 0.5, config.court.halfWidth - 0.5),
        0,
        baseZ,
      );
    }
    case 'striker': {
      const baseX = sideSign * 1.35 + shiftX * 0.5;
      const baseZ = sideSign * (attacking ? 1.35 : 2.15);
      return vec3(
        clamp(baseX, -config.court.halfWidth + 0.5, config.court.halfWidth - 0.5),
        0,
        baseZ,
      );
    }
  }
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

  for (const p of teamPlayers) {
    const plan = computeInterceptPlan(p, prediction, config, anticipation);
    intercepts[p.id] = plan;

    if (!ballComingToSide && state.ball.pos.z * sideSign <= 0.1) {
      continue;
    }

    let score = plan.arrivalTimeSec + (plan.reachable ? -10 : 0);

    // Role priority hints: tekong handles deep/first receive, feeder handles touch 2, striker handles touch 3/net
    if (state.rally.touchingTeam !== team) {
      if (p.role === 'tekong' && plan.interceptPos.z * sideSign > 2.8) {
        score -= 0.45;
      }
    } else if (state.rally.touchCount === 1) {
      if (p.role === 'feeder') {
        score -= 0.55;
      }
      // Avoid unnecessary consecutive touches in 2v2/3v3 when a teammate is close
      if (teamPlayers.length > 1 && state.rally.lastTouchPlayerId === p.id) {
        score += 1.25;
      }
    } else if (state.rally.touchCount >= 2) {
      if (p.role === 'striker') {
        score -= 0.6;
      }
      if (teamPlayers.length > 1 && state.rally.lastTouchPlayerId === p.id) {
        score += 1.25;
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
