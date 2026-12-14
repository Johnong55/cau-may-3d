import type { BodyPart } from '../types.js';

export type BotDifficulty = 'easy' | 'medium' | 'hard' | 'pro';

export interface BotProfileConfig {
  readonly reactionMs: number;
  readonly predictionNoiseM: number;
  readonly aimSigmaM: number;
  readonly anticipation: number;
  readonly riskAppetite: number;
  readonly spikeFrequency: number;
}

export interface GameConfig {
  readonly court: {
    readonly length: number;
    readonly width: number;
    readonly halfLength: number;
    readonly halfWidth: number;
    readonly netHeight: number;
    readonly altNetHeight: number;
    readonly netBottomHeight: number;
    readonly netTapeThickness: number;
    readonly netPostRadius: number;
    readonly netPostOffsetX: number;
    readonly serviceCircleRadius: number;
    readonly serviceCircleFromBaseline: number;
    readonly quarterCircleRadius: number;
    readonly freeZoneMargin: number;
    readonly lineToleranceM: number;
  };
  readonly rules: {
    readonly pointsToWin: number;
    readonly winBy: number;
    readonly pointCap: number;
    readonly bestOfSets: number;
    readonly maxTouchesPerSide: number;
    readonly allowConsecutiveSamePlayer: boolean;
    readonly enableNetTouchFault: boolean;
    readonly serveFromBaseline: boolean;
    readonly servesPerRotation: number;
    readonly deuceThreshold: number;
    readonly servesPerRotationAtDeuce: number;
    readonly legalBodyParts: readonly BodyPart[];
    readonly illegalBodyParts: readonly BodyPart[];
    readonly pointPauseTicks: number;
    readonly setPauseTicks: number;
  };
  readonly physics: {
    readonly tickRateHz: number;
    readonly fixedDt: number;
    readonly gravity: number;
    readonly ballRadius: number;
    readonly ballMass: number;
    readonly airDragCoeff: number;
    readonly magnusCoeff: number;
    readonly spinDecayRate: number;
    readonly groundRestitution: number;
    readonly groundFriction: number;
    readonly netTapeRestitution: number;
    readonly netMeshDamping: number;
    readonly maxBallSpeed: number;
    readonly powerShotGravityScale: number;
  };
  readonly player: {
    readonly moveSpeed: number;
    readonly accel: number;
    readonly decel: number;
    readonly jumpVelocity: number;
    readonly volleyHangGravityScale: number;
    readonly diveSpeed: number;
    readonly diveDurationSec: number;
    readonly diveCooldownSec: number;
    readonly capsuleRadius: number;
    readonly capsuleHeight: number;
    readonly reachRadius: number;
    readonly centreLineBuffer: number;
    readonly netTouchClearanceM: number;
  };
  readonly hitModel: {
    readonly perfectWindowSec: number;
    readonly goodWindowSec: number;
    readonly lateWindowSec: number;
    readonly perfectAimSigmaM: number;
    readonly goodAimSigmaM: number;
    readonly lateAimSigmaM: number;
    readonly chargeDurationSec: number;
    readonly serveApexM: number;
    readonly receiveApexM: number;
    readonly setApexM: number;
    readonly spikeApexM: number;
    readonly minPowerScale: number;
    readonly maxPowerScale: number;
    readonly serveTossHeightM: number;
    readonly serveTossVelY: number;
    readonly serveTossHighVelY: number;
    readonly serveHighTossChance: number;
    readonly sweetSpotHeightM: number;
    readonly spikeMinBallHeightM: number;
    readonly hitCooldownTicks: number;
    readonly diveReachBonusM: number;
    readonly diveSaveApexM: number;
    readonly defaultTopSpinRadS: number;
    readonly defaultBackSpinRadS: number;
    readonly dragCompensationIters: number;
    readonly selfSetApexM: number;
    readonly selfSetSigmaScale: number;
    readonly cushionTrapApexM: number;
    readonly swingBufferTicks: number;
    readonly aerialReachBonusM: number;
    readonly standingContactOriginY: number;
    readonly aerialContactOriginY: number;
    readonly blockNetZoneZ: number;
    readonly blockMinBallHeightM: number;
    readonly blockReachRadiusM: number;
    readonly blockReturnApexM: number;
    readonly superKickMinCharge: number;
    readonly powerBarSweepSec: number;
    readonly powerGreenMin: number;
    readonly powerGreenMax: number;
    readonly superKickNetClearanceM: number;
    readonly superKickApexDropM: number;
    readonly superKickSpinScale: number;
    readonly superKickSigmaScale: number;
    readonly overheadReachYBonusM: number;
  };
  readonly bot: Readonly<Record<BotDifficulty, BotProfileConfig>>;
  readonly botTuning: {
    readonly arriveRadiusM: number;
    readonly separationRadiusM: number;
    readonly separationWeight: number;
    readonly jumpApexLeadMinSec: number;
    readonly jumpApexLeadMaxSec: number;
    readonly perceptionUpdateTicks: number;
    readonly trajectoryMaxSteps: number;
    readonly trajectorySampleStride: number;
    readonly adaptivePointStep: number;
  };
  readonly netcode: {
    readonly snapshotRateHz: number;
    readonly interpolationDelayMs: number;
    readonly maxLagCompensationMs: number;
    readonly maxInputsPerSecond: number;
    readonly reconnectGraceSec: number;
  };
}

export interface GameConfigOverrides {
  readonly court?: Partial<GameConfig['court']>;
  readonly rules?: Partial<GameConfig['rules']>;
  readonly physics?: Partial<GameConfig['physics']>;
  readonly player?: Partial<GameConfig['player']>;
  readonly hitModel?: Partial<GameConfig['hitModel']>;
  readonly bot?: Partial<Record<BotDifficulty, Partial<BotProfileConfig>>>;
  readonly botTuning?: Partial<GameConfig['botTuning']>;
  readonly netcode?: Partial<GameConfig['netcode']>;
}

export const DEFAULT_GAME_CONFIG: GameConfig = {
  court: {
    length: 13.4,
    width: 6.1,
    halfLength: 6.7,
    halfWidth: 3.05,
    netHeight: 1.52,
    altNetHeight: 1.42,
    netBottomHeight: 0.82,
    netTapeThickness: 0.05,
    netPostRadius: 0.04,
    netPostOffsetX: 0.3,
    serviceCircleRadius: 0.3,
    serviceCircleFromBaseline: 2.45,
    quarterCircleRadius: 0.9,
    freeZoneMargin: 3.0,
    lineToleranceM: 0.04,
  },
  rules: {
    pointsToWin: 21,
    winBy: 2,
    pointCap: 25,
    bestOfSets: 3,
    maxTouchesPerSide: 3,
    allowConsecutiveSamePlayer: true,
    enableNetTouchFault: false,
    serveFromBaseline: true,
    servesPerRotation: 3,
    deuceThreshold: 20,
    servesPerRotationAtDeuce: 1,
    legalBodyParts: ['foot', 'knee', 'chest', 'head', 'shoulder'],
    illegalBodyParts: ['hand', 'arm'],
    pointPauseTicks: 90,
    setPauseTicks: 150,
  },
  physics: {
    tickRateHz: 60,
    fixedDt: 1 / 60,
    gravity: 8.4,
    ballRadius: 0.1,
    ballMass: 0.175,
    airDragCoeff: 0.026,
    magnusCoeff: 0.004,
    spinDecayRate: 0.988,
    groundRestitution: 0.74,
    groundFriction: 0.88,
    netTapeRestitution: 0.45,
    netMeshDamping: 0.18,
    maxBallSpeed: 38.0,
    powerShotGravityScale: 3.6,
  },
  player: {
    moveSpeed: 5.85,
    accel: 34.0,
    decel: 28.0,
    jumpVelocity: 5.55,
    volleyHangGravityScale: 0.56,
    diveSpeed: 8.8,
    diveDurationSec: 0.52,
    diveCooldownSec: 0.8,
    capsuleRadius: 0.32,
    capsuleHeight: 1.75,
    reachRadius: 1.12,
    centreLineBuffer: 0.05,
    netTouchClearanceM: 0.06,
  },
  hitModel: {
    perfectWindowSec: 0.06,
    goodWindowSec: 0.14,
    lateWindowSec: 0.24,
    perfectAimSigmaM: 0.09,
    goodAimSigmaM: 0.26,
    lateAimSigmaM: 0.52,
    chargeDurationSec: 0.55,
    serveApexM: 3.35,
    receiveApexM: 3.45,
    setApexM: 4.1,
    spikeApexM: 1.98,
    minPowerScale: 0.7,
    maxPowerScale: 1.25,
    serveTossHeightM: 1.55,
    serveTossVelY: 4.1,
    serveTossHighVelY: 5.55,
    serveHighTossChance: 0.45,
    sweetSpotHeightM: 1.15,
    spikeMinBallHeightM: 1.22,
    hitCooldownTicks: 18,
    diveReachBonusM: 0.92,
    diveSaveApexM: 4.15,
    defaultTopSpinRadS: 18,
    defaultBackSpinRadS: -10,
    dragCompensationIters: 5,
    selfSetApexM: 4.25,
    selfSetSigmaScale: 0.5,
    cushionTrapApexM: 3.75,
    swingBufferTicks: 16,
    aerialReachBonusM: 0.58,
    standingContactOriginY: 1.08,
    aerialContactOriginY: 1.38,
    blockNetZoneZ: 1.4,
    blockMinBallHeightM: 1.18,
    blockReachRadiusM: 1.2,
    blockReturnApexM: 2.35,
    superKickMinCharge: 0.72,
    powerBarSweepSec: 0.72,
    powerGreenMin: 0.72,
    powerGreenMax: 0.88,
    superKickNetClearanceM: 0.14,
    superKickApexDropM: 1.25,
    superKickSpinScale: 1.85,
    superKickSigmaScale: 0.55,
    overheadReachYBonusM: 0.55,
  },
  bot: {
    easy: {
      reactionMs: 360,
      predictionNoiseM: 0.65,
      aimSigmaM: 1.05,
      anticipation: 0.2,
      riskAppetite: 0.2,
      spikeFrequency: 0.15,
    },
    medium: {
      reactionMs: 220,
      predictionNoiseM: 0.34,
      aimSigmaM: 0.58,
      anticipation: 0.48,
      riskAppetite: 0.45,
      spikeFrequency: 0.45,
    },
    hard: {
      reactionMs: 125,
      predictionNoiseM: 0.14,
      aimSigmaM: 0.28,
      anticipation: 0.74,
      riskAppetite: 0.68,
      spikeFrequency: 0.72,
    },
    pro: {
      reactionMs: 50,
      predictionNoiseM: 0.03,
      aimSigmaM: 0.08,
      anticipation: 0.98,
      riskAppetite: 0.82,
      spikeFrequency: 0.92,
    },
  },
  botTuning: {
    arriveRadiusM: 0.45,
    separationRadiusM: 1.25,
    separationWeight: 1.4,
    jumpApexLeadMinSec: 0.06,
    jumpApexLeadMaxSec: 0.14,
    perceptionUpdateTicks: 3,
    trajectoryMaxSteps: 220,
    trajectorySampleStride: 2,
    adaptivePointStep: 3,
  },
  netcode: {
    snapshotRateHz: 20,
    interpolationDelayMs: 100,
    maxLagCompensationMs: 150,
    maxInputsPerSecond: 90,
    reconnectGraceSec: 20,
  },
};

export function createGameConfig(overrides?: GameConfigOverrides): GameConfig {
  if (!overrides) {
    return DEFAULT_GAME_CONFIG;
  }

  return {
    court: { ...DEFAULT_GAME_CONFIG.court, ...overrides.court },
    rules: { ...DEFAULT_GAME_CONFIG.rules, ...overrides.rules },
    physics: { ...DEFAULT_GAME_CONFIG.physics, ...overrides.physics },
    player: { ...DEFAULT_GAME_CONFIG.player, ...overrides.player },
    hitModel: { ...DEFAULT_GAME_CONFIG.hitModel, ...overrides.hitModel },
    bot: {
      easy: { ...DEFAULT_GAME_CONFIG.bot.easy, ...overrides.bot?.easy },
      medium: { ...DEFAULT_GAME_CONFIG.bot.medium, ...overrides.bot?.medium },
      hard: { ...DEFAULT_GAME_CONFIG.bot.hard, ...overrides.bot?.hard },
      pro: { ...DEFAULT_GAME_CONFIG.bot.pro, ...overrides.bot?.pro },
    },
    botTuning: { ...DEFAULT_GAME_CONFIG.botTuning, ...overrides.botTuning },
    netcode: { ...DEFAULT_GAME_CONFIG.netcode, ...overrides.netcode },
  };
}
