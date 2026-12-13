import type { GameConfig } from '../config/gameConfig.js';
import type { SeededRng } from '../math/prng.js';
import { clamp, vec3, ZERO_VEC3, type Vec3 } from '../math/vec3.js';
import type { BallState, PlayerState, SimState, TeamId } from '../types.js';

export interface PerceivedBall {
  readonly pos: Vec3;
  readonly vel: Vec3;
  readonly spin: Vec3;
  readonly inPlay: boolean;
  readonly delayedTicks: number;
  readonly reactedToFlight: boolean;
}

interface SnapshotEntry {
  readonly tick: number;
  readonly ball: BallState;
}

const MAX_HISTORY_TICKS = 36;

export class PerceptionBuffer {
  private readonly history: SnapshotEntry[] = [];
  private lastFlightKey = '';
  private flightStartTick = 0;
  private flightNoise: Vec3 = ZERO_VEC3;

  reset(): void {
    this.history.length = 0;
    this.lastFlightKey = '';
    this.flightStartTick = 0;
    this.flightNoise = ZERO_VEC3;
  }

  record(tick: number, ball: BallState): void {
    const last = this.history[this.history.length - 1];
    if (last && last.tick === tick) {
      return;
    }
    if (last && tick < last.tick) {
      this.history.length = 0;
    }
    this.history.push({ tick, ball });
    if (this.history.length > MAX_HISTORY_TICKS) {
      this.history.shift();
    }
  }

  observe(
    state: SimState,
    observer: PlayerState,
    reactionMs: number,
    predictionNoiseM: number,
    rng: SeededRng,
    config: GameConfig,
  ): PerceivedBall {
    this.record(state.tick, state.ball);

    const delayTicks = Math.max(
      0,
      Math.min(MAX_HISTORY_TICKS - 1, Math.round(reactionMs / 1000 / config.physics.fixedDt)),
    );

    const flightKey = `${state.rally.rallyNumber}:${state.rally.touchCount}:${state.ball.lastTouchPlayerId ?? ''}:${state.phase}`;
    if (flightKey !== this.lastFlightKey) {
      this.lastFlightKey = flightKey;
      this.flightStartTick = state.tick;
      this.flightNoise = vec3(
        rng.nextGaussian(0, predictionNoiseM),
        rng.nextGaussian(0, predictionNoiseM * 0.4),
        rng.nextGaussian(0, predictionNoiseM),
      );
    }

    const reactedToFlight = state.tick - this.flightStartTick >= delayTicks;
    const targetTick = Math.max(0, state.tick - Math.min(delayTicks, 4));

    let sampledBall = state.ball;
    if (!reactedToFlight) {
      // Before reaction delay elapses, perception still holds the pre-reaction snapshot
      const preTick = Math.max(0, this.flightStartTick - 1);
      for (let i = this.history.length - 1; i >= 0; i--) {
        const entry = this.history[i];
        if (entry && entry.tick <= preTick) {
          sampledBall = entry.ball;
          break;
        }
        if (i === 0 && entry) {
          sampledBall = entry.ball;
        }
      }
    } else {
      for (let i = this.history.length - 1; i >= 0; i--) {
        const entry = this.history[i];
        if (entry && entry.tick <= targetTick) {
          sampledBall = entry.ball;
          break;
        }
      }
    }

    // Human depth perception sharpens as the ball gets closer
    const dist = Math.hypot(sampledBall.pos.x - observer.pos.x, sampledBall.pos.z - observer.pos.z);
    const noiseScale = sampledBall.inPlay ? clamp(dist / 3.8, 0.15, 1.0) : 0;

    return {
      pos: vec3(
        sampledBall.pos.x + this.flightNoise.x * noiseScale,
        Math.max(config.physics.ballRadius, sampledBall.pos.y + this.flightNoise.y * noiseScale),
        sampledBall.pos.z + this.flightNoise.z * noiseScale,
      ),
      vel: sampledBall.vel,
      spin: sampledBall.spin,
      inPlay: sampledBall.inPlay,
      delayedTicks: delayTicks,
      reactedToFlight,
    };
  }
}

/**
 * Lightweight online opponent model tracking a 3x2 landing grid (left/mid/right x short/deep).
 */
export class OpponentZoneModel {
  private readonly counts = new Float64Array(6);
  private totalSamples = 0;

  reset(): void {
    this.counts.fill(0);
    this.totalSamples = 0;
  }

  recordOpponentLanding(x: number, z: number, botTeam: TeamId, config: GameConfig): void {
    const sideSign = botTeam === 'A' ? 1 : -1;
    // Only learn from shots landing on the bot's side
    if (z * sideSign <= 0.1) {
      return;
    }

    const col = x < -config.court.halfWidth * 0.33 ? 0 : x > config.court.halfWidth * 0.33 ? 2 : 1;
    const row = Math.abs(z) > config.court.halfLength * 0.52 ? 1 : 0;
    const idx = row * 3 + col;
    this.counts[idx] = (this.counts[idx] ?? 0) + 1;
    this.totalSamples += 1;
  }

  getDefensiveBias(
    botTeam: TeamId,
    anticipation: number,
    config: GameConfig,
  ): { readonly x: number; readonly z: number } {
    if (this.totalSamples < 3) {
      return { x: 0, z: 0 };
    }

    let bestIdx = 0;
    let bestCount = -1;
    for (let i = 0; i < 6; i++) {
      const c = this.counts[i] ?? 0;
      if (c > bestCount) {
        bestCount = c;
        bestIdx = i;
      }
    }

    const col = bestIdx % 3;
    const row = Math.floor(bestIdx / 3);
    const sideSign = botTeam === 'A' ? 1 : -1;
    const colOffset = (col - 1) * (config.court.halfWidth * 0.25);
    const rowOffset = (row === 1 ? 0.6 : -0.5) * sideSign;
    const weight = clamp(anticipation * 0.65, 0, 0.75);

    return {
      x: colOffset * weight,
      z: rowOffset * weight,
    };
  }
}
