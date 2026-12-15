import {
  sanitizeRoomCode,
  type BotDifficulty,
  type ClientToServerMessage,
  type MatchMode,
  type PlayerInput,
  type RoomPlayerMeta,
  type RoomProposal,
  type RoomProposalKind,
  type ServerToClientMessage,
  type SimEvent,
  type SimState,
  type TeamId,
} from '@caumay/sim';

export type OnlineStatus = 'offline' | 'connecting' | 'in_room' | 'reconnecting';

export interface OnlineClientCallbacks {
  readonly onStatusChange?: (status: OnlineStatus, message?: string) => void;
  readonly onRoomJoined?: (msg: {
    readonly roomCode: string;
    readonly slotPlayerId: string;
    readonly team: TeamId;
    readonly mode: MatchMode;
    readonly snapshot: SimState;
    readonly playersMeta: readonly RoomPlayerMeta[];
  }) => void;
  readonly onSnapshot?: (msg: {
    readonly serverTimeMs: number;
    readonly tick: number;
    readonly lastProcessedSeq: number;
    readonly state: SimState;
    readonly events: readonly SimEvent[];
    readonly playersMeta: readonly RoomPlayerMeta[];
  }) => void;
  readonly onError?: (message: string) => void;
  readonly onMatchChangeProposed?: (proposal: RoomProposal) => void;
  readonly onMatchChangeResolved?: (res: {
    readonly proposalId: string;
    readonly accepted: boolean;
    readonly kind: RoomProposalKind;
    readonly mode: MatchMode;
    readonly reason?: string | undefined;
  }) => void;
}

export class OnlineGameClient {
  private socket: WebSocket | null = null;
  private status: OnlineStatus = 'offline';
  private serverUrl = '';
  private roomCode = '';
  private slotPlayerId = '';
  private team: TeamId = 'A';
  private reconnectToken = '';
  private pingMs = 0;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private manualClose = false;

  constructor(private readonly callbacks: OnlineClientCallbacks) {}

  getStatus(): OnlineStatus {
    return this.status;
  }

  isInRoom(): boolean {
    return this.status === 'in_room' && this.socket?.readyState === WebSocket.OPEN;
  }

  getRoomCode(): string {
    return this.roomCode;
  }

  getSlotPlayerId(): string {
    return this.slotPlayerId;
  }

  getTeam(): TeamId {
    return this.team;
  }

  getPingMs(): number {
    return this.pingMs;
  }

  private setStatus(status: OnlineStatus, message?: string): void {
    this.status = status;
    this.callbacks.onStatusChange?.(status, message);
  }

  private clearTimers(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private send(msg: ClientToServerMessage): void {
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(msg));
    }
  }

  private connectAndSend(url: string, initialMsg: ClientToServerMessage): void {
    this.manualClose = true;
    this.clearTimers();
    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }

    this.manualClose = false;
    this.serverUrl = url.trim();
    this.setStatus('connecting', 'Connecting to server...');

    let ws: WebSocket;
    try {
      ws = new WebSocket(this.serverUrl);
    } catch {
      this.setStatus('offline', 'Invalid WebSocket URL');
      this.callbacks.onError?.('Invalid WebSocket URL');
      return;
    }

    this.socket = ws;

    ws.addEventListener('open', () => {
      if (this.socket !== ws) {
        return;
      }
      this.send(initialMsg);
      this.pingTimer = setInterval(() => {
        this.send({ type: 'ping', clientTimeMs: Date.now() });
      }, 1500);
      this.send({ type: 'ping', clientTimeMs: Date.now() });
    });

    ws.addEventListener('message', (ev) => {
      if (typeof ev.data !== 'string') {
        return;
      }
      let msg: ServerToClientMessage;
      try {
        msg = JSON.parse(ev.data) as ServerToClientMessage;
      } catch {
        return;
      }

      if (msg.type === 'room_joined') {
        this.roomCode = msg.roomCode;
        this.slotPlayerId = msg.slotPlayerId;
        this.team = msg.team;
        this.reconnectToken = msg.reconnectToken;
        this.setStatus('in_room', `Connected • Room ${msg.roomCode}`);
        this.callbacks.onRoomJoined?.(msg);
      } else if (msg.type === 'snapshot') {
        this.callbacks.onSnapshot?.(msg);
      } else if (msg.type === 'pong') {
        const rtt = Math.max(1, Date.now() - msg.clientTimeMs);
        this.pingMs = this.pingMs === 0 ? rtt : Math.round(this.pingMs * 0.65 + rtt * 0.35);
      } else if (msg.type === 'match_change_proposed') {
        this.callbacks.onMatchChangeProposed?.(msg.proposal);
      } else if (msg.type === 'match_change_resolved') {
        this.callbacks.onMatchChangeResolved?.(msg);
      } else if (msg.type === 'error') {
        this.callbacks.onError?.(msg.message);
        if (this.status === 'connecting') {
          this.disconnect();
        }
      }
    });

    ws.addEventListener('close', () => {
      if (this.socket !== ws) {
        return;
      }
      this.clearTimers();
      this.socket = null;
      if (!this.manualClose && this.roomCode && this.reconnectToken) {
        this.setStatus('reconnecting', `Reconnecting to ${this.roomCode}...`);
        const code = this.roomCode;
        const token = this.reconnectToken;
        this.reconnectTimer = setTimeout(() => {
          this.connectAndSend(this.serverUrl, {
            type: 'reconnect',
            roomCode: code,
            reconnectToken: token,
          });
        }, 900);
      } else {
        this.roomCode = '';
        this.reconnectToken = '';
        this.pingMs = 0;
        this.setStatus('offline');
      }
    });

    ws.addEventListener('error', () => {
      this.callbacks.onError?.('Could not reach server');
    });
  }

  quickMatch(url: string, mode: MatchMode, difficulty: BotDifficulty): void {
    this.connectAndSend(url, { type: 'quick_match', mode, difficulty });
  }

  createRoom(url: string, mode: MatchMode, difficulty: BotDifficulty): void {
    this.connectAndSend(url, { type: 'create_room', mode, difficulty });
  }

  joinRoom(url: string, rawCode: string): void {
    const roomCode = sanitizeRoomCode(rawCode);
    if (!roomCode) {
      this.callbacks.onError?.('Please enter a room code');
      return;
    }
    this.connectAndSend(url, { type: 'join_room', roomCode });
  }

  sendInput(input: PlayerInput, clientRenderTick: number): void {
    this.send({ type: 'input', input, clientRenderTick });
  }

  proposeMatchChange(kind: RoomProposalKind, mode: MatchMode): void {
    this.send({ type: 'propose_match_change', kind, mode });
  }

  respondMatchChange(proposalId: string, accept: boolean): void {
    this.send({ type: 'respond_match_change', proposalId, accept });
  }

  disconnect(): void {
    this.manualClose = true;
    this.clearTimers();
    if (this.socket) {
      if (this.socket.readyState === WebSocket.OPEN) {
        this.send({ type: 'leave_room' });
      }
      this.socket.close();
      this.socket = null;
    }
    this.roomCode = '';
    this.reconnectToken = '';
    this.pingMs = 0;
    this.setStatus('offline');
  }
}
