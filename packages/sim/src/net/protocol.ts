import type { BotDifficulty } from '../config/gameConfig.js';
import type { MatchMode, PlayerInput, SimEvent, SimState, TeamId } from '../types.js';

export interface RoomPlayerMeta {
  readonly playerId: string;
  readonly team: TeamId;
  readonly controlledBy: 'human' | 'bot';
  readonly connected: boolean;
}

export type ClientToServerMessage =
  | {
      readonly type: 'quick_match';
      readonly mode: MatchMode;
      readonly difficulty?: BotDifficulty | undefined;
    }
  | {
      readonly type: 'create_room';
      readonly mode: MatchMode;
      readonly difficulty?: BotDifficulty | undefined;
    }
  | {
      readonly type: 'join_room';
      readonly roomCode: string;
    }
  | {
      readonly type: 'reconnect';
      readonly roomCode: string;
      readonly reconnectToken: string;
    }
  | {
      readonly type: 'input';
      readonly input: PlayerInput;
      readonly clientRenderTick?: number | undefined;
    }
  | {
      readonly type: 'ping';
      readonly clientTimeMs: number;
    }
  | {
      readonly type: 'leave_room';
    };

export type ServerToClientMessage =
  | {
      readonly type: 'hello';
      readonly tickRateHz: number;
      readonly snapshotRateHz: number;
    }
  | {
      readonly type: 'room_joined';
      readonly roomCode: string;
      readonly slotPlayerId: string;
      readonly team: TeamId;
      readonly mode: MatchMode;
      readonly reconnectToken: string;
      readonly snapshot: SimState;
      readonly playersMeta: readonly RoomPlayerMeta[];
    }
  | {
      readonly type: 'snapshot';
      readonly serverTimeMs: number;
      readonly tick: number;
      readonly lastProcessedSeq: number;
      readonly state: SimState;
      readonly events: readonly SimEvent[];
      readonly playersMeta: readonly RoomPlayerMeta[];
    }
  | {
      readonly type: 'pong';
      readonly clientTimeMs: number;
      readonly serverTimeMs: number;
    }
  | {
      readonly type: 'error';
      readonly code: string;
      readonly message: string;
    };

export function sanitizeRoomCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
}

export function isValidMatchMode(raw: unknown): raw is MatchMode {
  return raw === '1v1' || raw === '2v2' || raw === '3v3';
}

export function isValidBotDifficulty(raw: unknown): raw is BotDifficulty {
  return raw === 'easy' || raw === 'medium' || raw === 'hard' || raw === 'pro';
}
