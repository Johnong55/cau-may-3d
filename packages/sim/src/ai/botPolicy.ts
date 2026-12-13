import type { BotDifficulty, GameConfig } from '../config/gameConfig.js';
import type { Vec3 } from '../math/vec3.js';
import type {
  MatchPhase,
  PlayerInput,
  PlayerState,
  RallyState,
  ScoreState,
  SimState,
} from '../types.js';

export type BotIntent = 'idle' | 'defend' | 'chase' | 'set' | 'spike' | 'dive' | 'serve' | 'cover';

export interface BotDebugInfo {
  readonly playerId: string;
  readonly difficulty: BotDifficulty;
  readonly intent: BotIntent;
  readonly calledMine: boolean;
  readonly targetX: number;
  readonly targetZ: number;
  readonly interceptTimeSec: number | null;
  readonly reachable: boolean;
}

export interface BotObservation {
  readonly tick: number;
  readonly phase: MatchPhase;
  readonly self: PlayerState;
  readonly teammates: readonly PlayerState[];
  readonly opponents: readonly PlayerState[];
  readonly perceivedBallPos: Vec3;
  readonly perceivedBallVel: Vec3;
  readonly score: ScoreState;
  readonly rally: RallyState;
  readonly opponentHotZone: { readonly x: number; readonly z: number };
}

/**
 * Shared Bot AI policy interface.
 * Bots must interact with the simulation exclusively through PlayerInput.
 * Kept clean for future RL / self-play policy drop-ins.
 */
export interface BotPolicy {
  readonly id: string;
  reset(seed: number): void;
  computeInput(state: SimState, playerId: string, config: GameConfig): PlayerInput;
  getDebugInfo(playerId: string): BotDebugInfo | null;
}
