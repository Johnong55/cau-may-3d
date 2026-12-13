import type { Vec3 } from './math/vec3.js';

export type TeamId = 'A' | 'B';
export type PlayerRole = 'tekong' | 'feeder' | 'striker';
export type MatchMode = '1v1' | '2v2' | '3v3';
export type BodyPart = 'foot' | 'knee' | 'chest' | 'head' | 'shoulder' | 'hand' | 'arm';
export type TimingQuality = 'perfect' | 'good' | 'late' | 'miss';

export type FaultType =
  | 'BALL_OUT'
  | 'BALL_INTO_NET'
  | 'NET_TOUCH'
  | 'FOURTH_TOUCH'
  | 'ILLEGAL_BODY_PART'
  | 'CENTRE_LINE_FAULT'
  | 'SERVE_FAULT';

export type MatchPhase =
  'PRE_SERVE' | 'SERVE_TOSS' | 'RALLY' | 'POINT_OVER' | 'SET_OVER' | 'MATCH_OVER';

export type ActionState =
  | 'idle'
  | 'run'
  | 'jump'
  | 'block'
  | 'dive'
  | 'serve_toss'
  | 'serve_kick'
  | 'receive'
  | 'set'
  | 'spike_bicycle'
  | 'spike_roll'
  | 'celebrate'
  | 'lose';

export interface PlayerInput {
  readonly tick: number;
  readonly seq: number;
  readonly moveX: number;
  readonly moveZ: number;
  readonly aimX: number;
  readonly aimZ: number;
  readonly actionPressed: boolean;
  readonly actionHeld: boolean;
  readonly actionReleased: boolean;
  readonly actionCharge: number;
  readonly jumpPressed: boolean;
  readonly divePressed: boolean;
  readonly trapPressed: boolean;
}

export function createEmptyInput(tick = 0, seq = 0): PlayerInput {
  return {
    tick,
    seq,
    moveX: 0,
    moveZ: 0,
    aimX: 0,
    aimZ: 0,
    actionPressed: false,
    actionHeld: false,
    actionReleased: false,
    actionCharge: 0,
    jumpPressed: false,
    divePressed: false,
    trapPressed: false,
  };
}

export type HitActionType = 'serve' | 'receive' | 'set' | 'spike' | 'dive' | 'block';

export interface PlayerState {
  readonly id: string;
  readonly team: TeamId;
  readonly role: PlayerRole;
  readonly isBot: boolean;
  readonly pos: Vec3;
  readonly vel: Vec3;
  readonly facingYaw: number;
  readonly grounded: boolean;
  readonly actionState: ActionState;
  readonly actionTimerSec: number;
  readonly diveCooldownSec: number;
  readonly hitCooldownTicks: number;
  readonly diveTimerSec: number;
  readonly diveDirX: number;
  readonly diveDirZ: number;
  readonly lastActionCharge: number;
  readonly swingBufferTicks: number;
  readonly bufferedAimX: number;
  readonly bufferedAimZ: number;
  readonly bufferedCharge: number;
  readonly bufferedTrap: boolean;
  readonly ignoreNextRelease: boolean;
}

export interface BallState {
  readonly pos: Vec3;
  readonly vel: Vec3;
  readonly spin: Vec3;
  readonly inPlay: boolean;
  readonly lastTouchTeam: TeamId | null;
  readonly lastTouchPlayerId: string | null;
  readonly touchedNetThisFlight: boolean;
  readonly sideOnLastHit: TeamId | null;
  readonly isPowerShot: boolean;
}

export interface ScoreState {
  readonly pointsA: number;
  readonly pointsB: number;
  readonly setsA: number;
  readonly setsB: number;
  readonly currentSet: number;
  readonly servingTeam: TeamId;
  readonly servesRemainingInTurn: number;
  readonly winner: TeamId | null;
}

export interface RallyState {
  readonly touchCount: number;
  readonly touchingTeam: TeamId | null;
  readonly lastTouchPlayerId: string | null;
  readonly phaseTimerTicks: number;
  readonly lastFault: FaultType | null;
  readonly lastPointWinner: TeamId | null;
  readonly lastHitTiming: TimingQuality | null;
  readonly lastHitBodyPart: BodyPart | null;
  readonly serveTossPlayerId: string | null;
  readonly rallyNumber: number;
}

export interface SimState {
  readonly tick: number;
  readonly mode: MatchMode;
  readonly phase: MatchPhase;
  readonly rngState: number;
  readonly players: readonly PlayerState[];
  readonly ball: BallState;
  readonly score: ScoreState;
  readonly rally: RallyState;
}

export type SimEvent =
  | { readonly type: 'TICK_STARTED'; readonly tick: number }
  | {
      readonly type: 'SERVE_TOSSED';
      readonly tick: number;
      readonly team: TeamId;
      readonly highToss: boolean;
    }
  | {
      readonly type: 'BALL_HIT';
      readonly tick: number;
      readonly playerId: string;
      readonly team: TeamId;
      readonly bodyPart: BodyPart;
      readonly timing: TimingQuality;
      readonly targetPos: Vec3;
      readonly actionType: HitActionType;
      readonly superKick: boolean;
    }
  | {
      readonly type: 'BALL_GROUND';
      readonly tick: number;
      readonly pos: Vec3;
      readonly inBounds: boolean;
    }
  | {
      readonly type: 'NET_CONTACT';
      readonly tick: number;
      readonly pos: Vec3;
      readonly tape: boolean;
    }
  | {
      readonly type: 'FAULT';
      readonly tick: number;
      readonly fault: FaultType;
      readonly offendingTeam: TeamId;
    }
  | {
      readonly type: 'POINT_SCORED';
      readonly tick: number;
      readonly scoringTeam: TeamId;
      readonly pointsA: number;
      readonly pointsB: number;
    }
  | {
      readonly type: 'SET_WON';
      readonly tick: number;
      readonly winningTeam: TeamId;
      readonly setNumber: number;
    }
  | { readonly type: 'MATCH_WON'; readonly tick: number; readonly winningTeam: TeamId };
