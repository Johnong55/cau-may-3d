import { DEFAULT_GAME_CONFIG, type BotDifficulty, type GameConfig } from '../config/gameConfig.js';
import { createInitialSimState, stepSimulation } from '../sim.js';
import type { MatchMode, PlayerInput } from '../types.js';
import { RuleBasedBotPolicy } from './botController.js';

export interface BenchmarkOptions {
  readonly matches: number;
  readonly mode: MatchMode;
  readonly difficultyA: BotDifficulty;
  readonly difficultyB: BotDifficulty;
  readonly baseSeed?: number;
  readonly config?: GameConfig;
  readonly maxTicksPerMatch?: number;
}

export interface BenchmarkReport {
  readonly matches: number;
  readonly mode: MatchMode;
  readonly difficultyA: BotDifficulty;
  readonly difficultyB: BotDifficulty;
  readonly winsA: number;
  readonly winsB: number;
  readonly draws: number;
  readonly winRateA: number;
  readonly avgPointsA: number;
  readonly avgPointsB: number;
  readonly avgRallyHits: number;
  readonly avgRallyDurationSec: number;
  readonly totalRallies: number;
  readonly totalFaults: number;
  readonly faultRatePerRally: number;
  readonly faultsByType: Readonly<Record<string, number>>;
  readonly spikesCount: number;
  readonly totalTicks: number;
}

export function runHeadlessBenchmark(options: BenchmarkOptions): BenchmarkReport {
  const config = options.config ?? DEFAULT_GAME_CONFIG;
  const baseSeed = options.baseSeed ?? 10000;
  const maxTicks = options.maxTicksPerMatch ?? 18000;

  let winsA = 0;
  let winsB = 0;
  let draws = 0;
  let sumPointsA = 0;
  let sumPointsB = 0;
  let totalRallies = 0;
  let totalHits = 0;
  let totalRallyTicks = 0;
  let totalFaults = 0;
  let spikesCount = 0;
  let totalTicks = 0;
  const faultsByType: Record<string, number> = {};

  const policyA = new RuleBasedBotPolicy(options.difficultyA, baseSeed);
  const policyB = new RuleBasedBotPolicy(options.difficultyB, baseSeed + 999);

  for (let m = 0; m < options.matches; m++) {
    const seed = baseSeed + m * 7919;
    policyA.reset(seed + 11);
    policyB.reset(seed + 23);

    let state = createInitialSimState({ seed, mode: options.mode, config });
    let rallyHits = 0;
    let rallyTicks = 0;
    let inActiveRally = false;

    for (let t = 0; t < maxTicks; t++) {
      const inputs: Record<string, PlayerInput> = {};
      for (const p of state.players) {
        inputs[p.id] =
          p.team === 'A'
            ? policyA.computeInput(state, p.id, config)
            : policyB.computeInput(state, p.id, config);
      }

      const step = stepSimulation(state, inputs, config);
      state = step.state;
      totalTicks += 1;

      if (state.phase === 'RALLY' || state.phase === 'SERVE_TOSS') {
        inActiveRally = true;
        rallyTicks += 1;
      }

      for (const ev of step.events) {
        if (ev.type === 'BALL_HIT') {
          rallyHits += 1;
          if (ev.actionType === 'spike') {
            spikesCount += 1;
          }
        } else if (ev.type === 'FAULT') {
          totalFaults += 1;
          faultsByType[ev.fault] = (faultsByType[ev.fault] ?? 0) + 1;
        } else if (ev.type === 'POINT_SCORED') {
          if (inActiveRally) {
            totalRallies += 1;
            totalHits += rallyHits;
            totalRallyTicks += rallyTicks;
          }
          rallyHits = 0;
          rallyTicks = 0;
          inActiveRally = false;
        }
      }

      if (state.phase === 'MATCH_OVER') {
        break;
      }
    }

    sumPointsA += state.score.pointsA;
    sumPointsB += state.score.pointsB;
    if (state.score.winner === 'A') {
      winsA += 1;
    } else if (state.score.winner === 'B') {
      winsB += 1;
    } else if (state.score.setsA !== state.score.setsB) {
      if (state.score.setsA > state.score.setsB) winsA += 1;
      else winsB += 1;
    } else if (state.score.pointsA !== state.score.pointsB) {
      if (state.score.pointsA > state.score.pointsB) winsA += 1;
      else winsB += 1;
    } else {
      draws += 1;
    }
  }

  const n = Math.max(1, options.matches);
  const r = Math.max(1, totalRallies);

  return {
    matches: options.matches,
    mode: options.mode,
    difficultyA: options.difficultyA,
    difficultyB: options.difficultyB,
    winsA,
    winsB,
    draws,
    winRateA: winsA / n,
    avgPointsA: sumPointsA / n,
    avgPointsB: sumPointsB / n,
    avgRallyHits: totalHits / r,
    avgRallyDurationSec: (totalRallyTicks * config.physics.fixedDt) / r,
    totalRallies,
    totalFaults,
    faultRatePerRally: totalFaults / r,
    faultsByType,
    spikesCount,
    totalTicks,
  };
}
