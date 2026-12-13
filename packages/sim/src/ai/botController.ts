import { DEFAULT_GAME_CONFIG, type BotDifficulty, type GameConfig } from '../config/gameConfig.js';
import { SeededRng } from '../math/prng.js';
import { clamp, distance, vec3, type Vec3 } from '../math/vec3.js';
import {
  createEmptyInput,
  type PlayerInput,
  type PlayerState,
  type SimState,
  type TeamId,
} from '../types.js';
import { computeContactReach } from '../physics/hitModel.js';
import type { BotDebugInfo, BotIntent, BotPolicy } from './botPolicy.js';
import { evaluateTeamCoordination, type TeamCoordination } from './coordination.js';
import { OpponentZoneModel, PerceptionBuffer } from './perception.js';
import { predictBallTrajectory, type TrajectoryPrediction } from './prediction.js';

const DIFFICULTY_LADDER: readonly BotDifficulty[] = ['easy', 'medium', 'hard', 'pro'];

interface ServePlan {
  readonly targetX: number;
  readonly targetZ: number;
  readonly charge: number;
  readonly tossDelayTicks: number;
}

export interface RuleBasedBotOptions {
  readonly adaptive?: boolean;
}

export class RuleBasedBotPolicy implements BotPolicy {
  readonly id: string;
  private readonly baseDifficulty: BotDifficulty;
  private readonly adaptive: boolean;
  private rng: SeededRng;

  private readonly perceptions = new Map<string, PerceptionBuffer>();
  private readonly opponentModels = new Map<TeamId, OpponentZoneModel>();
  private readonly debugInfo = new Map<string, BotDebugInfo>();
  private readonly servePlans = new Map<string, ServePlan>();

  private cachedTrajectoryKey = '';
  private cachedTrajectory: TrajectoryPrediction | null = null;
  private lastRallyNumberSeen = -1;
  private lastGroundRecordedKey = '';

  constructor(difficulty: BotDifficulty = 'medium', seed = 1337, options?: RuleBasedBotOptions) {
    this.baseDifficulty = difficulty;
    this.adaptive = options?.adaptive ?? false;
    this.id = `rule-based-${difficulty}${this.adaptive ? '-adaptive' : ''}`;
    this.rng = new SeededRng(seed);
  }

  reset(seed: number): void {
    this.rng = new SeededRng(seed);
    this.perceptions.clear();
    this.opponentModels.clear();
    this.debugInfo.clear();
    this.servePlans.clear();
    this.cachedTrajectoryKey = '';
    this.cachedTrajectory = null;
    this.lastRallyNumberSeen = -1;
    this.lastGroundRecordedKey = '';
  }

  getDebugInfo(playerId: string): BotDebugInfo | null {
    return this.debugInfo.get(playerId) ?? null;
  }

  private effectiveDifficulty(state: SimState, team: TeamId, config: GameConfig): BotDifficulty {
    if (!this.adaptive) {
      return this.baseDifficulty;
    }
    const baseIdx = DIFFICULTY_LADDER.indexOf(this.baseDifficulty);
    const myPts = team === 'A' ? state.score.pointsA : state.score.pointsB;
    const oppPts = team === 'A' ? state.score.pointsB : state.score.pointsA;
    const diff = oppPts - myPts; // positive when bot is behind
    const step = Math.trunc(diff / Math.max(1, config.botTuning.adaptivePointStep));
    const idx = clamp(baseIdx + step, 0, DIFFICULTY_LADDER.length - 1);
    return DIFFICULTY_LADDER[idx] ?? this.baseDifficulty;
  }

  private getPerception(playerId: string): PerceptionBuffer {
    let buf = this.perceptions.get(playerId);
    if (!buf) {
      buf = new PerceptionBuffer();
      this.perceptions.set(playerId, buf);
    }
    return buf;
  }

  private getOpponentModel(team: TeamId): OpponentZoneModel {
    let model = this.opponentModels.get(team);
    if (!model) {
      model = new OpponentZoneModel();
      this.opponentModels.set(team, model);
    }
    return model;
  }

  private selectServePlan(
    playerId: string,
    team: TeamId,
    rallyNumber: number,
    difficulty: BotDifficulty,
    config: GameConfig,
  ): ServePlan {
    const key = `${playerId}:${rallyNumber}`;
    const existing = this.servePlans.get(key);
    if (existing) {
      return existing;
    }

    const profile = config.bot[difficulty];
    const oppSign = team === 'A' ? -1 : 1;
    const roll = this.rng.nextFloat();
    const lr = this.rng.nextFloat() < 0.5 ? -1 : 1;

    let baseTargetX: number;
    let baseTargetZ: number;
    let charge: number;

    if (roll < 0.45 * profile.riskAppetite + 0.15) {
      // Deep corner serve
      baseTargetX = lr * (config.court.halfWidth - 0.72);
      baseTargetZ = oppSign * (config.court.halfLength - 0.85);
      charge = 0.62;
    } else if (roll < 0.72) {
      // Short drop serve near net
      baseTargetX = lr * 1.45;
      baseTargetZ = oppSign * 2.25;
      charge = 0.32;
    } else {
      // Fast center drive (Hard/Pro bots occasionally launch a Green-Zone Power Serve!)
      baseTargetX = lr * 0.45;
      baseTargetZ = oppSign * 4.75;
      const canPowerServe =
        (difficulty === 'pro' && this.rng.nextFloat() < 0.3) ||
        (difficulty === 'hard' && this.rng.nextFloat() < 0.15);
      charge = canPowerServe ? 0.8 : 0.64;
    }

    const plan: ServePlan = {
      targetX: clamp(
        baseTargetX + this.rng.nextGaussian(0, profile.aimSigmaM * 0.75),
        -(config.court.halfWidth - 0.3),
        config.court.halfWidth - 0.3,
      ),
      targetZ:
        oppSign > 0
          ? clamp(
              baseTargetZ + this.rng.nextGaussian(0, profile.aimSigmaM * 0.75),
              1.4,
              config.court.halfLength - 0.3,
            )
          : clamp(
              baseTargetZ + this.rng.nextGaussian(0, profile.aimSigmaM * 0.75),
              -(config.court.halfLength - 0.3),
              -1.4,
            ),
      charge,
      tossDelayTicks: Math.round(24 + profile.reactionMs * 0.12),
    };

    this.servePlans.clear();
    this.servePlans.set(key, plan);
    return plan;
  }

  private chooseRallyTarget(
    state: SimState,
    player: PlayerState,
    difficulty: BotDifficulty,
    willSpike: boolean,
    config: GameConfig,
  ): {
    readonly targetX: number;
    readonly targetZ: number;
    readonly charge: number;
    readonly intent: BotIntent;
  } {
    const profile = config.bot[difficulty];
    const sideSign = player.team === 'A' ? 1 : -1;
    const oppSign = -sideSign;
    const teammates = state.players.filter((p) => p.team === player.team && p.id !== player.id);
    const opponents = state.players.filter((p) => p.team !== player.team);

    const nextTouch = state.rally.touchingTeam === player.team ? state.rally.touchCount + 1 : 1;

    // 1. Multi-player team set on Touch 1 or Touch 2
    if (teammates.length > 0 && nextTouch < config.rules.maxTouchesPerSide && !willSpike) {
      const wantsSet =
        nextTouch === 1 ? this.rng.nextFloat() < 0.35 + profile.anticipation * 0.55 : true;
      if (wantsSet) {
        const preferredTeammate =
          nextTouch === 1
            ? (teammates.find((t) => t.role === 'feeder') ?? teammates[0])
            : (teammates.find((t) => t.role === 'striker') ?? teammates[0]);
        if (preferredTeammate) {
          const setSpotX = clamp(
            preferredTeammate.pos.x * 0.4 +
              (preferredTeammate.role === 'striker' ? sideSign * 0.9 : 0),
            -2.1,
            2.1,
          );
          const setSpotZ = sideSign * (nextTouch === 1 ? 1.85 : 1.35);
          return {
            targetX: setSpotX + this.rng.nextGaussian(0, profile.aimSigmaM * 0.35),
            targetZ: setSpotZ + this.rng.nextGaussian(0, profile.aimSigmaM * 0.35),
            charge: 0.45,
            intent: 'set',
          };
        }
      }
    }

    // 2. 1v1 smart self-set on Touch 1 only when far backcourt and opponent is deep
    const oppDeep = opponents.every((o) => o.pos.z * oppSign > 3.6);
    if (
      teammates.length === 0 &&
      nextTouch === 1 &&
      player.pos.z * sideSign > 3.8 &&
      oppDeep &&
      !willSpike &&
      profile.anticipation >= 0.72 &&
      this.rng.nextFloat() < profile.anticipation * 0.28
    ) {
      return {
        targetX: clamp(player.pos.x * 0.5, -1.5, 1.5),
        targetZ: sideSign * 1.7,
        charge: 0.45,
        intent: 'set',
      };
    }

    // 3. Attack / Clear: Utility evaluation over candidate opponent zones (inside safe margin)
    const halfW = config.court.halfWidth;
    const halfL = config.court.halfLength;
    const candidates: readonly {
      readonly x: number;
      readonly z: number;
      readonly edgeBonus: number;
      readonly outRisk: number;
    }[] = [
      { x: -halfW + 0.9, z: oppSign * 2.0, edgeBonus: 0.95, outRisk: 0.22 },
      { x: halfW - 0.9, z: oppSign * 2.0, edgeBonus: 0.95, outRisk: 0.22 },
      { x: -halfW + 0.9, z: oppSign * 4.1, edgeBonus: 0.7, outRisk: 0.18 },
      { x: halfW - 0.9, z: oppSign * 4.1, edgeBonus: 0.7, outRisk: 0.18 },
      { x: -halfW + 0.92, z: oppSign * (halfL - 0.95), edgeBonus: 1.05, outRisk: 0.3 },
      { x: halfW - 0.92, z: oppSign * (halfL - 0.95), edgeBonus: 1.05, outRisk: 0.3 },
      { x: 0, z: oppSign * 4.5, edgeBonus: 0.1, outRisk: 0.05 },
    ];

    let bestCandidate: {
      readonly x: number;
      readonly z: number;
      readonly edgeBonus: number;
      readonly outRisk: number;
    } = { x: 0, z: oppSign * 4.5, edgeBonus: 0.1, outRisk: 0.05 };
    let bestUtility = -Infinity;

    for (const c of candidates) {
      let minOppDist = 99;
      for (const opp of opponents) {
        const d = Math.hypot(c.x - opp.pos.x, c.z - opp.pos.z);
        if (d < minOppDist) {
          minOppDist = d;
        }
      }

      const utility =
        minOppDist * 1.15 +
        c.edgeBonus * profile.riskAppetite -
        c.outRisk * (1 - profile.riskAppetite) * 1.8 +
        this.rng.nextRange(-0.18, 0.18);

      if (utility > bestUtility) {
        bestUtility = utility;
        bestCandidate = c;
      }
    }

    const noiseSigma = profile.aimSigmaM * (willSpike ? 0.85 : 1.0);
    const powerKickChance = difficulty === 'pro' ? 0.28 : difficulty === 'hard' ? 0.14 : 0;
    const triggersPowerKick = willSpike && this.rng.nextFloat() < powerKickChance;
    const attackCharge = triggersPowerKick
      ? (config.hitModel.powerGreenMin + config.hitModel.powerGreenMax) * 0.5
      : willSpike
        ? clamp(0.45 + profile.anticipation * 0.22, 0.4, 0.68)
        : clamp(0.15 + profile.anticipation * 0.48, 0.15, 0.65);
    return {
      targetX: bestCandidate.x + this.rng.nextGaussian(0, noiseSigma),
      targetZ: bestCandidate.z + this.rng.nextGaussian(0, noiseSigma),
      charge: attackCharge,
      intent: willSpike ? 'spike' : 'chase',
    };
  }

  private computeSteering(
    player: PlayerState,
    goalPos: Vec3,
    teammates: readonly PlayerState[],
    anticipation: number,
    config: GameConfig,
  ): { readonly moveX: number; readonly moveZ: number } {
    const dx = goalPos.x - player.pos.x;
    const dz = goalPos.z - player.pos.z;
    const dist = Math.hypot(dx, dz);

    const throttleScale = 0.58 + 0.42 * anticipation;
    let vx = 0;
    let vz = 0;
    if (dist > 0.08) {
      const arriveScale = clamp(dist / config.botTuning.arriveRadiusM, 0.2, 1.0) * throttleScale;
      vx = (dx / dist) * arriveScale;
      vz = (dz / dist) * arriveScale;
    }

    // Teammate separation (wider spacing in 2v2/3v3 so teammates never clump)
    const sepR =
      teammates.length > 0
        ? config.botTuning.separationRadiusM * 1.25
        : config.botTuning.separationRadiusM;
    for (const mate of teammates) {
      const mx = player.pos.x - mate.pos.x;
      const mz = player.pos.z - mate.pos.z;
      const mDist = Math.hypot(mx, mz);
      if (mDist > 1e-4 && mDist < sepR) {
        const push = ((sepR - mDist) / sepR) * config.botTuning.separationWeight;
        vx += (mx / mDist) * push;
        vz += (mz / mDist) * push;
      }
    }

    const mag = Math.hypot(vx, vz);
    if (mag > 1) {
      return { moveX: vx / mag, moveZ: vz / mag };
    }
    return { moveX: vx, moveZ: vz };
  }

  computeInput(
    state: SimState,
    playerId: string,
    config: GameConfig = DEFAULT_GAME_CONFIG,
  ): PlayerInput {
    const player = state.players.find((p) => p.id === playerId);
    const nextTick = state.tick + 1;
    if (!player) {
      return createEmptyInput(nextTick, nextTick);
    }

    if (state.rally.rallyNumber !== this.lastRallyNumberSeen) {
      this.lastRallyNumberSeen = state.rally.rallyNumber;
      this.cachedTrajectoryKey = '';
    }

    // Track opponent landings for online zone model
    if (state.phase === 'POINT_OVER' && state.rally.lastPointWinner !== null) {
      const groundKey = `${state.rally.rallyNumber}:${state.score.pointsA}:${state.score.pointsB}`;
      if (groundKey !== this.lastGroundRecordedKey) {
        this.lastGroundRecordedKey = groundKey;
        this.getOpponentModel(player.team).recordOpponentLanding(
          state.ball.pos.x,
          state.ball.pos.z,
          player.team,
          config,
        );
      }
    }

    const difficulty = this.effectiveDifficulty(state, player.team, config);
    const profile = config.bot[difficulty];
    const sideSign = player.team === 'A' ? 1 : -1;
    const oppSign = -sideSign;
    const teammates = state.players.filter((p) => p.team === player.team && p.id !== player.id);

    // Layer 1: Perception (delayed + noisy ball)
    const perceived = this.getPerception(playerId).observe(
      state,
      player,
      profile.reactionMs,
      profile.predictionNoiseM,
      this.rng,
      config,
    );

    if (state.phase === 'PRE_SERVE') {
      const isServer = state.score.servingTeam === player.team && player.role === 'tekong';
      const servePlan = this.selectServePlan(
        playerId,
        player.team,
        state.rally.rallyNumber,
        difficulty,
        config,
      );
      const shouldToss = isServer && state.rally.phaseTimerTicks >= servePlan.tossDelayTicks;
      this.debugInfo.set(playerId, {
        playerId,
        difficulty,
        intent: isServer ? 'serve' : 'idle',
        calledMine: isServer,
        targetX: player.pos.x,
        targetZ: player.pos.z,
        interceptTimeSec: null,
        reachable: true,
      });
      return {
        ...createEmptyInput(nextTick, nextTick),
        aimX: servePlan.targetX,
        aimZ: servePlan.targetZ,
        actionPressed: shouldToss,
        actionCharge: servePlan.charge,
      };
    }

    if (state.phase === 'SERVE_TOSS') {
      const isServer = state.score.servingTeam === player.team && player.role === 'tekong';
      const servePlan = this.selectServePlan(
        playerId,
        player.team,
        state.rally.rallyNumber,
        difficulty,
        config,
      );
      const contactOrigin = vec3(player.pos.x, player.pos.y + 0.95, player.pos.z);
      const dist = distance(contactOrigin, state.ball.pos);
      const readyToKick =
        isServer &&
        state.ball.vel.y <= 0.5 &&
        state.ball.pos.y <= config.hitModel.sweetSpotHeightM + 0.35 &&
        dist <= config.player.reachRadius;

      this.debugInfo.set(playerId, {
        playerId,
        difficulty,
        intent: isServer ? 'serve' : 'defend',
        calledMine: isServer,
        targetX: servePlan.targetX,
        targetZ: servePlan.targetZ,
        interceptTimeSec: null,
        reachable: true,
      });

      return {
        ...createEmptyInput(nextTick, nextTick),
        aimX: servePlan.targetX,
        aimZ: servePlan.targetZ,
        actionPressed: readyToKick,
        actionCharge: servePlan.charge,
      };
    }

    if (state.phase !== 'RALLY') {
      this.debugInfo.set(playerId, {
        playerId,
        difficulty,
        intent: 'idle',
        calledMine: false,
        targetX: player.pos.x,
        targetZ: player.pos.z,
        interceptTimeSec: null,
        reachable: true,
      });
      return createEmptyInput(nextTick, nextTick);
    }

    // Layer 2: Trajectory Prediction (cached per flight/stride)
    const strideTick = Math.floor(state.tick / config.botTuning.perceptionUpdateTicks);
    const trajKey = `${player.team}:${state.rally.touchCount}:${state.ball.lastTouchPlayerId ?? ''}:${perceived.reactedToFlight ? '1' : '0'}:${state.ball.isPowerShot ? '1' : '0'}:${strideTick}`;
    let prediction = this.cachedTrajectory;
    if (!prediction || trajKey !== this.cachedTrajectoryKey) {
      prediction = predictBallTrajectory(
        perceived.pos,
        perceived.vel,
        perceived.spin,
        config,
        config.botTuning.trajectoryMaxSteps,
        config.botTuning.trajectorySampleStride,
        state.ball.isPowerShot,
      );
      this.cachedTrajectory = prediction;
      this.cachedTrajectoryKey = trajKey;
    }

    // Team Coordination & "Mine" Call
    const oppBias = this.getOpponentModel(player.team).getDefensiveBias(
      player.team,
      profile.anticipation,
      config,
    );
    const coord: TeamCoordination = evaluateTeamCoordination(
      state,
      player.team,
      prediction,
      config,
      profile.anticipation,
      oppBias,
    );

    const calledMine = coord.callerId === playerId;
    const myIntercept = coord.intercepts[playerId];
    const coverPos = coord.coverPositions[playerId] ?? vec3(0, 0, sideSign * 3.4);

    // Layer 4: Steering toward intercept if called "mine", else cover position
    const rawGoal =
      calledMine && myIntercept
        ? vec3(
            clamp(
              myIntercept.interceptPos.x,
              -config.court.halfWidth - 1.2,
              config.court.halfWidth + 1.2,
            ),
            0,
            clamp(
              myIntercept.interceptPos.z,
              sideSign > 0 ? 0.5 : -(config.court.halfLength + 1.2),
              sideSign > 0 ? config.court.halfLength + 1.2 : -0.5,
            ),
          )
        : coverPos;

    const steering = this.computeSteering(player, rawGoal, teammates, profile.anticipation, config);

    // Apex-timed jump, net-block & dive triggers (incoming Power Kicks require DIVE!)
    const incomingPowerShot =
      state.ball.isPowerShot &&
      state.ball.lastTouchTeam !== null &&
      state.ball.lastTouchTeam !== player.team;
    const tJumpApex = config.player.jumpVelocity / config.physics.gravity;
    const oppCrossingHighAtNet =
      !incomingPowerShot &&
      state.ball.lastTouchTeam !== null &&
      state.ball.lastTouchTeam !== player.team &&
      Math.abs(player.pos.z) <= 1.5 &&
      (difficulty === 'hard' || difficulty === 'pro') &&
      prediction.samples.some(
        (s) => s.z * sideSign > 0 && s.z * sideSign <= 1.1 && s.y >= 1.45 && s.timeSec <= 0.45,
      );

    const shouldJump =
      !incomingPowerShot &&
      ((calledMine &&
        myIntercept !== undefined &&
        myIntercept.needsJump &&
        myIntercept.reachable &&
        player.grounded &&
        myIntercept.interceptTimeSec >= tJumpApex - config.botTuning.jumpApexLeadMaxSec &&
        myIntercept.interceptTimeSec <= tJumpApex + config.botTuning.jumpApexLeadMinSec &&
        this.rng.nextFloat() < profile.spikeFrequency) ||
        (player.grounded && oppCrossingHighAtNet && this.rng.nextFloat() < 0.32));

    const powerDiveChance =
      difficulty === 'pro'
        ? 0.9
        : difficulty === 'hard'
          ? 0.72
          : difficulty === 'medium'
            ? 0.38
            : 0.12;
    const shouldDive =
      calledMine &&
      myIntercept !== undefined &&
      myIntercept.reachable &&
      player.grounded &&
      player.diveCooldownSec <= 0 &&
      (incomingPowerShot
        ? myIntercept.interceptTimeSec <= 0.48 && this.rng.nextFloat() < powerDiveChance
        : myIntercept.needsDive &&
          myIntercept.interceptTimeSec <= 0.42 &&
          this.rng.nextFloat() < 0.35 + profile.anticipation * 0.55);

    // Contact evaluation using shared physical proximity once bot has reacted
    const { origin: contactOrigin, maxReach: effectiveReach } = computeContactReach(player, config);
    const distToBall = distance(contactOrigin, state.ball.pos);

    const humanMateClose = teammates.some(
      (mate) =>
        !mate.isBot &&
        Math.hypot(mate.pos.x - state.ball.pos.x, mate.pos.z - state.ball.pos.z) <= 1.25 &&
        state.ball.pos.y >= 0.65,
    );

    const canHit =
      calledMine &&
      !humanMateClose &&
      perceived.reactedToFlight &&
      player.hitCooldownTicks === 0 &&
      (!incomingPowerShot || player.actionState === 'dive') &&
      distToBall <= effectiveReach * 0.96 &&
      state.ball.pos.z * sideSign > -0.05;

    const willSpike = !player.grounded && state.ball.pos.y >= config.hitModel.spikeMinBallHeightM;

    const shotChoice = canHit
      ? this.chooseRallyTarget(state, player, difficulty, willSpike, config)
      : {
          targetX: 0,
          targetZ: oppSign * 3.8,
          charge: 0.4,
          intent: (calledMine
            ? myIntercept?.needsDive
              ? 'dive'
              : myIntercept?.needsJump
                ? 'spike'
                : 'chase'
            : 'cover') as BotIntent,
        };

    this.debugInfo.set(playerId, {
      playerId,
      difficulty,
      intent: shotChoice.intent,
      calledMine,
      targetX: rawGoal.x,
      targetZ: rawGoal.z,
      interceptTimeSec: myIntercept ? myIntercept.interceptTimeSec : null,
      reachable: myIntercept?.reachable ?? false,
    });

    return {
      ...createEmptyInput(nextTick, nextTick),
      moveX: steering.moveX,
      moveZ: steering.moveZ,
      aimX: shotChoice.targetX,
      aimZ: shotChoice.targetZ,
      actionPressed: canHit,
      actionCharge: shotChoice.charge,
      jumpPressed: shouldJump,
      divePressed: shouldDive,
    };
  }
}

export function createBotPolicy(
  difficulty: BotDifficulty,
  seed = 1337,
  options?: RuleBasedBotOptions,
): BotPolicy {
  return new RuleBasedBotPolicy(difficulty, seed, options);
}
