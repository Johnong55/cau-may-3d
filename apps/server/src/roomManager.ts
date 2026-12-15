import type { WebSocket } from 'ws';
import {
  DEFAULT_GAME_CONFIG,
  isValidBotDifficulty,
  isValidMatchMode,
  sanitizeRoomCode,
  type BotDifficulty,
  type ClientToServerMessage,
  type GameConfig,
  type MatchMode,
  type ServerToClientMessage,
} from '@caumay/sim';
import { GameRoom } from './gameRoom.js';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface RoomManagerOptions {
  readonly config?: GameConfig | undefined;
  readonly autoStartLoops?: boolean | undefined;
}

export class RoomManager {
  private readonly config: GameConfig;
  private readonly autoStartLoops: boolean;
  private readonly rooms = new Map<string, GameRoom>();
  private readonly socketToRoom = new Map<WebSocket, GameRoom>();
  private readonly connectedSockets = new Set<WebSocket>();
  private nextRoomSeq = 1;

  constructor(options: RoomManagerOptions = {}) {
    this.config = options.config ?? DEFAULT_GAME_CONFIG;
    this.autoStartLoops = options.autoStartLoops ?? true;
  }

  registerClient(socket: WebSocket): void {
    this.connectedSockets.add(socket);
  }

  getStats(): { readonly activeRooms: number; readonly connectedClients: number } {
    return {
      activeRooms: this.rooms.size,
      connectedClients: this.connectedSockets.size,
    };
  }

  getRoom(roomCode: string): GameRoom | undefined {
    return this.rooms.get(sanitizeRoomCode(roomCode));
  }

  private send(socket: WebSocket, msg: ServerToClientMessage): void {
    if (socket.readyState === 1) {
      socket.send(JSON.stringify(msg));
    }
  }

  private sendError(socket: WebSocket, code: string, message: string): void {
    this.send(socket, { type: 'error', code, message });
  }

  private generateRoomCode(): string {
    for (let attempt = 0; attempt < 20; attempt++) {
      let code = '';
      let n = (Date.now() ^ (this.nextRoomSeq * 7919) ^ (attempt * 313)) >>> 0;
      for (let i = 0; i < 6; i++) {
        code += ROOM_CODE_ALPHABET[n % ROOM_CODE_ALPHABET.length] ?? 'A';
        n = Math.floor(n / ROOM_CODE_ALPHABET.length) + (i + 1) * 17;
      }
      this.nextRoomSeq += 1;
      if (!this.rooms.has(code)) {
        return code;
      }
    }
    const fallback = `RM${String(this.nextRoomSeq++).padStart(4, '0')}`;
    return fallback;
  }

  private removeRoom(roomCode: string): void {
    const room = this.rooms.get(roomCode);
    if (!room) {
      return;
    }
    room.dispose();
    this.rooms.delete(roomCode);
    for (const [sock, r] of this.socketToRoom.entries()) {
      if (r === room) {
        this.socketToRoom.delete(sock);
      }
    }
  }

  private leaveCurrentRoom(socket: WebSocket): void {
    const existing = this.socketToRoom.get(socket);
    if (!existing) {
      return;
    }
    this.socketToRoom.delete(socket);
    existing.leaveSeat(socket);
  }

  private attachToRoom(socket: WebSocket, room: GameRoom): void {
    const seat = room.joinSeat(socket);
    if (!seat) {
      this.sendError(socket, 'ROOM_FULL', `Room ${room.roomCode} is full.`);
      return;
    }
    this.socketToRoom.set(socket, room);
    this.send(socket, {
      type: 'room_joined',
      roomCode: room.roomCode,
      slotPlayerId: seat.playerId,
      team: seat.team,
      mode: room.mode,
      reconnectToken: seat.reconnectToken,
      snapshot: room.getState(),
      playersMeta: room.getPlayersMeta(),
    });
  }

  quickMatch(socket: WebSocket, mode: MatchMode, difficulty?: BotDifficulty): void {
    this.leaveCurrentRoom(socket);

    for (const room of this.rooms.values()) {
      if (room.isPublic && room.mode === mode && room.hasOpenSeat()) {
        this.attachToRoom(socket, room);
        return;
      }
    }

    const roomCode = this.generateRoomCode();
    const room = new GameRoom({
      roomCode,
      mode,
      isPublic: true,
      botDifficulty: difficulty,
      config: this.config,
      autoStartLoop: this.autoStartLoops,
      onEmpty: (code) => this.removeRoom(code),
    });
    this.rooms.set(roomCode, room);
    this.attachToRoom(socket, room);
  }

  createPrivateRoom(socket: WebSocket, mode: MatchMode, difficulty?: BotDifficulty): void {
    this.leaveCurrentRoom(socket);
    const roomCode = this.generateRoomCode();
    const room = new GameRoom({
      roomCode,
      mode,
      isPublic: false,
      botDifficulty: difficulty,
      config: this.config,
      autoStartLoop: this.autoStartLoops,
      onEmpty: (code) => this.removeRoom(code),
    });
    this.rooms.set(roomCode, room);
    this.attachToRoom(socket, room);
  }

  joinRoom(socket: WebSocket, rawCode: string): void {
    const roomCode = sanitizeRoomCode(rawCode);
    const room = this.rooms.get(roomCode);
    if (!room) {
      this.sendError(socket, 'ROOM_NOT_FOUND', `Room ${roomCode || '(empty)'} does not exist.`);
      return;
    }
    if (!room.hasOpenSeat()) {
      this.sendError(socket, 'ROOM_FULL', `Room ${roomCode} has no open human slots.`);
      return;
    }
    this.leaveCurrentRoom(socket);
    this.attachToRoom(socket, room);
  }

  reconnect(socket: WebSocket, rawCode: string, reconnectToken: string): void {
    const roomCode = sanitizeRoomCode(rawCode);
    const room = this.rooms.get(roomCode);
    if (!room) {
      this.sendError(socket, 'ROOM_NOT_FOUND', `Room ${roomCode} expired or closed.`);
      return;
    }
    const reclaimed = room.tryReconnect(socket, reconnectToken);
    if (!reclaimed) {
      this.sendError(socket, 'RECONNECT_EXPIRED', 'Reconnect token expired or invalid.');
      return;
    }
    this.socketToRoom.set(socket, room);
    this.send(socket, {
      type: 'room_joined',
      roomCode: room.roomCode,
      slotPlayerId: reclaimed.playerId,
      team: reclaimed.team,
      mode: room.mode,
      reconnectToken,
      snapshot: room.getState(),
      playersMeta: room.getPlayersMeta(),
    });
  }

  handleMessage(socket: WebSocket, rawText: string): void {
    let parsed: ClientToServerMessage;
    try {
      parsed = JSON.parse(rawText) as ClientToServerMessage;
    } catch {
      this.sendError(socket, 'BAD_JSON', 'Malformed JSON message.');
      return;
    }

    if (typeof parsed !== 'object' || parsed === null || typeof parsed.type !== 'string') {
      this.sendError(socket, 'BAD_MESSAGE', 'Missing message type.');
      return;
    }

    switch (parsed.type) {
      case 'ping': {
        this.send(socket, {
          type: 'pong',
          clientTimeMs: typeof parsed.clientTimeMs === 'number' ? parsed.clientTimeMs : 0,
          serverTimeMs: Date.now(),
        });
        return;
      }
      case 'quick_match': {
        const mode = isValidMatchMode(parsed.mode) ? parsed.mode : '1v1';
        const diff = isValidBotDifficulty(parsed.difficulty) ? parsed.difficulty : undefined;
        this.quickMatch(socket, mode, diff);
        return;
      }
      case 'create_room': {
        const mode = isValidMatchMode(parsed.mode) ? parsed.mode : '1v1';
        const diff = isValidBotDifficulty(parsed.difficulty) ? parsed.difficulty : undefined;
        this.createPrivateRoom(socket, mode, diff);
        return;
      }
      case 'join_room': {
        this.joinRoom(socket, typeof parsed.roomCode === 'string' ? parsed.roomCode : '');
        return;
      }
      case 'reconnect': {
        this.reconnect(
          socket,
          typeof parsed.roomCode === 'string' ? parsed.roomCode : '',
          typeof parsed.reconnectToken === 'string' ? parsed.reconnectToken : '',
        );
        return;
      }
      case 'leave_room': {
        this.leaveCurrentRoom(socket);
        return;
      }
      case 'input': {
        const room = this.socketToRoom.get(socket);
        if (!room) {
          this.sendError(socket, 'NOT_IN_ROOM', 'Join a room before sending inputs.');
          return;
        }
        const res = room.handleClientInput(socket, parsed.input, parsed.clientRenderTick);
        if (!res.accepted && res.reason) {
          this.sendError(socket, 'INPUT_REJECTED', res.reason);
        }
        return;
      }
      case 'propose_match_change': {
        const room = this.socketToRoom.get(socket);
        if (!room) {
          this.sendError(socket, 'NOT_IN_ROOM', 'Join a room first.');
          return;
        }
        const kind =
          parsed.kind === 'restart' || parsed.kind === 'change_mode' ? parsed.kind : 'restart';
        const mode = isValidMatchMode(parsed.mode) ? parsed.mode : room.mode;
        room.proposeMatchChange(socket, kind, mode);
        return;
      }
      case 'respond_match_change': {
        const room = this.socketToRoom.get(socket);
        if (!room) {
          this.sendError(socket, 'NOT_IN_ROOM', 'Join a room first.');
          return;
        }
        if (typeof parsed.proposalId !== 'string' || typeof parsed.accept !== 'boolean') {
          this.sendError(socket, 'BAD_MESSAGE', 'Invalid proposal response.');
          return;
        }
        room.respondMatchChange(socket, parsed.proposalId, parsed.accept);
        return;
      }
      default: {
        this.sendError(socket, 'UNKNOWN_TYPE', 'Unsupported message type.');
      }
    }
  }

  handleDisconnect(socket: WebSocket): void {
    this.connectedSockets.delete(socket);
    const room = this.socketToRoom.get(socket);
    if (room) {
      this.socketToRoom.delete(socket);
      room.handleDisconnect(socket);
      if (!room.hasActiveOrGraceHumans()) {
        this.removeRoom(room.roomCode);
      }
    }
  }

  disposeAll(): void {
    for (const room of this.rooms.values()) {
      room.dispose();
    }
    this.rooms.clear();
    this.socketToRoom.clear();
    this.connectedSockets.clear();
  }
}
