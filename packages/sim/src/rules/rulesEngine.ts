import type { GameConfig } from '../config/gameConfig.js';
import type { Vec3 } from '../math/vec3.js';
import type {
  BallState,
  BodyPart,
  FaultType,
  MatchPhase,
  PlayerState,
  RallyState,
  ScoreState,
  TeamId,
} from '../types.js';

export function opponentOf(team: TeamId): TeamId {
  return team === 'A' ? 'B' : 'A';
}

export function getCourtSide(z: number): TeamId {
  return z >= 0 ? 'A' : 'B';
}

export function isPointInBounds(pos: Vec3, config: GameConfig): boolean {
  const maxX = config.court.halfWidth + config.court.lineToleranceM;
  const maxZ = config.court.halfLength + config.court.lineToleranceM;
  return Math.abs(pos.x) <= maxX && Math.abs(pos.z) <= maxZ;
}

export function isBodyPartLegal(bodyPart: BodyPart, config: GameConfig): boolean {
  if (config.rules.illegalBodyParts.includes(bodyPart)) {
    return false;
  }
  return config.rules.legalBodyParts.includes(bodyPart);
}

export function isInsideServiceCircle(pos: Vec3, team: TeamId, config: GameConfig): boolean {
  if (config.rules.serveFromBaseline) {
    const sideSign = team === 'A' ? 1 : -1;
    const zSigned = pos.z * sideSign;
    return (
      zSigned >= config.court.halfLength - 1.1 &&
      zSigned <= config.court.halfLength + 0.9 &&
      Math.abs(pos.x) <= config.court.halfWidth + 0.35
    );
  }
  const sideSign = team === 'A' ? 1 : -1;
  const circleZ = sideSign * (config.court.halfLength - config.court.serviceCircleFromBaseline);
  const dx = pos.x;
  const dz = pos.z - circleZ;
  const maxRadius = config.court.serviceCircleRadius + config.player.capsuleRadius;
  return dx * dx + dz * dz <= maxRadius * maxRadius;
}

export type TouchEvaluation =
  | { readonly legal: true; readonly touchCount: number }
  | { readonly legal: false; readonly fault: FaultType; readonly offendingTeam: TeamId };

export function evaluatePlayerTouch(
  rally: RallyState,
  playerId: string,
  team: TeamId,
  bodyPart: BodyPart,
  config: GameConfig,
): TouchEvaluation {
  if (!isBodyPartLegal(bodyPart, config)) {
    return {
      legal: false,
      fault: 'ILLEGAL_BODY_PART',
      offendingTeam: team,
    };
  }

  if (rally.touchingTeam === team) {
    if (!config.rules.allowConsecutiveSamePlayer && rally.lastTouchPlayerId === playerId) {
      return {
        legal: false,
        fault: 'FOURTH_TOUCH',
        offendingTeam: team,
      };
    }

    const nextCount = rally.touchCount + 1;
    if (nextCount > config.rules.maxTouchesPerSide) {
      return {
        legal: false,
        fault: 'FOURTH_TOUCH',
        offendingTeam: team,
      };
    }

    return {
      legal: true,
      touchCount: nextCount,
    };
  }

  return {
    legal: true,
    touchCount: 1,
  };
}

export function evaluatePositionFault(
  player: PlayerState,
  phase: MatchPhase,
  servingTeam: TeamId,
  config: GameConfig,
): FaultType | null {
  if (phase === 'RALLY') {
    if (player.team === 'A' && player.pos.z < -config.player.centreLineBuffer) {
      return 'CENTRE_LINE_FAULT';
    }
    if (player.team === 'B' && player.pos.z > config.player.centreLineBuffer) {
      return 'CENTRE_LINE_FAULT';
    }

    if (config.rules.enableNetTouchFault) {
      const nearNetZ =
        Math.abs(player.pos.z) < config.player.capsuleRadius + config.player.netTouchClearanceM;
      const withinNetX = Math.abs(player.pos.x) <= config.court.halfWidth;
      const overlapsNetY =
        player.pos.y + config.player.capsuleHeight >= config.court.netBottomHeight &&
        player.pos.y <= config.court.netHeight;

      if (nearNetZ && withinNetX && overlapsNetY) {
        return 'NET_TOUCH';
      }
    }
  } else if (phase === 'SERVE_TOSS') {
    if (
      player.team === servingTeam &&
      player.role === 'tekong' &&
      !isInsideServiceCircle(player.pos, player.team, config)
    ) {
      return 'SERVE_FAULT';
    }
  }

  return null;
}

export interface GroundContactEvaluation {
  readonly scoringTeam: TeamId;
  readonly fault: FaultType | null;
  readonly offendingTeam: TeamId;
  readonly inBounds: boolean;
}

export function evaluateGroundContact(
  ball: BallState,
  groundPos: Vec3,
  phase: MatchPhase,
  servingTeam: TeamId,
  config: GameConfig,
): GroundContactEvaluation {
  const inBounds = isPointInBounds(groundPos, config);

  if (phase === 'SERVE_TOSS') {
    return {
      scoringTeam: opponentOf(servingTeam),
      fault: 'SERVE_FAULT',
      offendingTeam: servingTeam,
      inBounds,
    };
  }

  if (!inBounds) {
    const offendingTeam = ball.lastTouchTeam ?? servingTeam;
    return {
      scoringTeam: opponentOf(offendingTeam),
      fault: 'BALL_OUT',
      offendingTeam,
      inBounds: false,
    };
  }

  const landingSide = getCourtSide(groundPos.z);
  if (ball.touchedNetThisFlight && ball.sideOnLastHit === landingSide) {
    return {
      scoringTeam: opponentOf(landingSide),
      fault: 'BALL_INTO_NET',
      offendingTeam: landingSide,
      inBounds: true,
    };
  }

  return {
    scoringTeam: opponentOf(landingSide),
    fault: null,
    offendingTeam: landingSide,
    inBounds: true,
  };
}

export interface ScoreUpdateResult {
  readonly score: ScoreState;
  readonly setWonBy: TeamId | null;
  readonly matchWonBy: TeamId | null;
}

export function applyPointScored(
  score: ScoreState,
  scoringTeam: TeamId,
  config: GameConfig,
): ScoreUpdateResult {
  const nextPointsA = score.pointsA + (scoringTeam === 'A' ? 1 : 0);
  const nextPointsB = score.pointsB + (scoringTeam === 'B' ? 1 : 0);

  const winnerPts = scoringTeam === 'A' ? nextPointsA : nextPointsB;
  const loserPts = scoringTeam === 'A' ? nextPointsB : nextPointsA;

  const reachedWin =
    winnerPts >= config.rules.pointsToWin &&
    (winnerPts - loserPts >= config.rules.winBy || winnerPts >= config.rules.pointCap);

  if (reachedWin) {
    const nextSetsA = score.setsA + (scoringTeam === 'A' ? 1 : 0);
    const nextSetsB = score.setsB + (scoringTeam === 'B' ? 1 : 0);
    const setsNeeded = Math.ceil(config.rules.bestOfSets / 2);
    const matchWonBy = nextSetsA >= setsNeeded ? 'A' : nextSetsB >= setsNeeded ? 'B' : null;

    if (matchWonBy !== null) {
      return {
        score: {
          pointsA: nextPointsA,
          pointsB: nextPointsB,
          setsA: nextSetsA,
          setsB: nextSetsB,
          currentSet: score.currentSet,
          servingTeam: score.servingTeam,
          servesRemainingInTurn: 0,
          winner: matchWonBy,
        },
        setWonBy: scoringTeam,
        matchWonBy,
      };
    }

    const nextSet = score.currentSet + 1;
    const nextFirstServer: TeamId = nextSet % 2 === 1 ? 'A' : 'B';

    return {
      score: {
        pointsA: 0,
        pointsB: 0,
        setsA: nextSetsA,
        setsB: nextSetsB,
        currentSet: nextSet,
        servingTeam: nextFirstServer,
        servesRemainingInTurn: config.rules.servesPerRotation,
        winner: null,
      },
      setWonBy: scoringTeam,
      matchWonBy: null,
    };
  }

  const isDeuce =
    nextPointsA >= config.rules.deuceThreshold && nextPointsB >= config.rules.deuceThreshold;

  let nextServingTeam = score.servingTeam;
  let nextServesRemaining: number;

  if (isDeuce) {
    nextServingTeam = opponentOf(score.servingTeam);
    nextServesRemaining = config.rules.servesPerRotationAtDeuce;
  } else {
    const decremented = score.servesRemainingInTurn - 1;
    if (decremented <= 0) {
      nextServingTeam = opponentOf(score.servingTeam);
      nextServesRemaining = config.rules.servesPerRotation;
    } else {
      nextServesRemaining = decremented;
    }
  }

  return {
    score: {
      pointsA: nextPointsA,
      pointsB: nextPointsB,
      setsA: score.setsA,
      setsB: score.setsB,
      currentSet: score.currentSet,
      servingTeam: nextServingTeam,
      servesRemainingInTurn: nextServesRemaining,
      winner: null,
    },
    setWonBy: null,
    matchWonBy: null,
  };
}
