import { randomUUID } from 'node:crypto';
import type { WebSocket } from 'ws';
import {
  computeHitOutcome,
  createEmptyInput,
  createInitialSimState,
  DEFAULT_GAME_CONFIG,
  RuleBasedBotPolicy,
  SeededRng,
  stepSimulation,
  type BallState,
  type BotDifficulty,
  type GameConfig,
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
import { InputRateLimiter, validateAndSanitizeInput } from './inputValidation.js';

interface SeatState {
  readonly playerId: string;
  readonly team: TeamId;
  socket: WebSocket | null;
  reconnectToken: string | null;
  disconnectDeadlineMs: number | null;
  lastAcceptedSeq: number;
  latestInput: PlayerInput | null;
  latestRenderTick: number | null;
  rateLimiter: InputRateLimiter;
}

interface BallHistoryEntry {
  readonly tick: number;
  readonly ball: BallState;
}

interface ActiveProposal {
  readonly proposalId: string;
  readonly kind: RoomProposalKind;
  readonly mode: MatchMode;
  readonly requestedByPlayerId: string;
  readonly requestedByTeam: TeamId;
  readonly acceptedBy: Set<string>;
  readonly requiredPlayerIds: string[];
}

const SEAT_ASSIGNMENT_ORDER = [
  'A_tekong',
  'B_tekong',
  'A_striker',
  'B_striker',
  'A_feeder',
  'B_feeder',
] as const;

export interface GameRoomOptions {
  readonly roomCode: string;
  readonly mode: MatchMode;
  readonly isPublic: boolean;
  readonly botDifficulty?: BotDifficulty | undefined;
  readonly seed?: number | undefined;
  readonly config?: GameConfig | undefined;
  readonly autoStartLoop?: boolean | undefined;
  readonly onEmpty?: ((roomCode: string) => void) | undefined;
}

export class GameRoom {
  readonly roomCode: string;
  mode: MatchMode;
  readonly isPublic: boolean;
  readonly config: GameConfig;

  private state: SimState;
  private botPolicy: RuleBasedBotPolicy;
  private readonly botDifficulty: BotDifficulty;
  private matchSeed: number;
  private activeProposal: ActiveProposal | null = null;
  private readonly seats = new Map<string, SeatState>();
  private readonly socketToPlayerId = new Map<WebSocket, string>();
  private readonly ballHistory: BallHistoryEntry[] = [];
  private readonly maxLagCompTicks: number;
  private readonly snapshotIntervalTicks: number;
  private readonly onEmpty: ((roomCode: string) => void) | undefined;

  private loopTimer: ReturnType<typeof setInterval> | null = null;
  private lastWallMs = Date.now();
  private accumulatorSec = 0;
  private ticksSinceSnapshot = 0;
  private disposed = false;

  constructor(options: GameRoomOptions) {
    this.roomCode = options.roomCode;
    this.mode = options.mode;
    this.isPublic = options.isPublic;
    this.config = options.config ?? DEFAULT_GAME_CONFIG;
    this.onEmpty = options.onEmpty;

    this.matchSeed = options.seed ?? Math.floor(Date.now() % 1_000_000) + 1;
    this.botDifficulty = options.botDifficulty ?? 'medium';

    this.state = createInitialSimState({
      seed: this.matchSeed,
      mode: this.mode,
      config: this.config,
    });
    this.botPolicy = new RuleBasedBotPolicy(this.botDifficulty, this.matchSeed + 77);
    this.maxLagCompTicks = Math.max(
      1,
      Math.floor(
        (this.config.netcode.maxLagCompensationMs / 1000) * this.config.physics.tickRateHz,
      ),
    );
    this.snapshotIntervalTicks = Math.max(
      1,
      Math.round(this.config.physics.tickRateHz / Math.max(1, this.config.netcode.snapshotRateHz)),
    );

    for (const p of this.state.players) {
      this.seats.set(p.id, {
        playerId: p.id,
        team: p.team,
        socket: null,
        reconnectToken: null,
        disconnectDeadlineMs: null,
        lastAcceptedSeq: -1,
        latestInput: null,
        latestRenderTick: null,
        rateLimiter: new InputRateLimiter(this.config.netcode.maxInputsPerSecond),
      });
    }

    this.recordBallHistory(this.state.tick, this.state.ball);

    if (options.autoStartLoop !== false) {
      this.loopTimer = setInterval(() => this.tickFromClock(), 16);
    }
  }

  getState(): SimState {
    return this.state;
  }

  getMaxLagCompensationTicks(): number {
    return this.maxLagCompTicks;
  }

  getPlayersMeta(): readonly RoomPlayerMeta[] {
    return Array.from(this.seats.values()).map((seat) => ({
      playerId: seat.playerId,
      team: seat.team,
      controlledBy: seat.socket ? 'human' : 'bot',
      connected: seat.socket !== null,
    }));
  }

  hasOpenSeat(nowMs = Date.now()): boolean {
    this.expireStaleTokens(nowMs);
    for (const playerId of SEAT_ASSIGNMENT_ORDER) {
      const seat = this.seats.get(playerId);
      if (seat && !seat.socket && seat.reconnectToken === null) {
        return true;
      }
    }
    return false;
  }

  hasActiveOrGraceHumans(nowMs = Date.now()): boolean {
    this.expireStaleTokens(nowMs);
    for (const seat of this.seats.values()) {
      if (seat.socket !== null || seat.reconnectToken !== null) {
        return true;
      }
    }
    return false;
  }

  joinSeat(
    socket: WebSocket,
    nowMs = Date.now(),
  ): {
    readonly playerId: string;
    readonly team: TeamId;
    readonly reconnectToken: string;
  } | null {
    this.expireStaleTokens(nowMs);
    for (const playerId of SEAT_ASSIGNMENT_ORDER) {
      const seat = this.seats.get(playerId);
      if (seat && !seat.socket && seat.reconnectToken === null) {
        const token = randomUUID();
        seat.socket = socket;
        seat.reconnectToken = token;
        seat.disconnectDeadlineMs = null;
        seat.lastAcceptedSeq = -1;
        seat.latestInput = null;
        seat.latestRenderTick = null;
        seat.rateLimiter.reset();
        this.socketToPlayerId.set(socket, playerId);
        return { playerId: seat.playerId, team: seat.team, reconnectToken: token };
      }
    }
    return null;
  }

  tryReconnect(
    socket: WebSocket,
    reconnectToken: string,
    nowMs = Date.now(),
  ): { readonly playerId: string; readonly team: TeamId } | null {
    this.expireStaleTokens(nowMs);
    for (const seat of this.seats.values()) {
      if (seat.reconnectToken === reconnectToken) {
        if (seat.socket && seat.socket !== socket) {
          this.socketToPlayerId.delete(seat.socket);
        }
        seat.socket = socket;
        seat.disconnectDeadlineMs = null;
        seat.rateLimiter.reset();
        this.socketToPlayerId.set(socket, seat.playerId);
        return { playerId: seat.playerId, team: seat.team };
      }
    }
    return null;
  }

  handleDisconnect(socket: WebSocket, nowMs = Date.now()): void {
    const playerId = this.socketToPlayerId.get(socket);
    if (!playerId) {
      return;
    }
    this.socketToPlayerId.delete(socket);
    const seat = this.seats.get(playerId);
    if (seat && seat.socket === socket) {
      seat.socket = null;
      seat.latestInput = null;
      seat.disconnectDeadlineMs = nowMs + this.config.netcode.reconnectGraceSec * 1000;
    }
    this.cancelProposalIfAffected(playerId, 'Player disconnected');
  }

  leaveSeat(socket: WebSocket): void {
    const playerId = this.socketToPlayerId.get(socket);
    if (!playerId) {
      return;
    }
    this.socketToPlayerId.delete(socket);
    const seat = this.seats.get(playerId);
    if (seat) {
      seat.socket = null;
      seat.reconnectToken = null;
      seat.disconnectDeadlineMs = null;
      seat.latestInput = null;
    }
    this.cancelProposalIfAffected(playerId, 'Player left');
    if (!this.hasActiveOrGraceHumans()) {
      this.onEmpty?.(this.roomCode);
    }
  }

  private cancelProposalIfAffected(playerId: string, reason: string): void {
    if (!this.activeProposal) {
      return;
    }
    if (
      this.activeProposal.requestedByPlayerId === playerId ||
      this.activeProposal.requiredPlayerIds.includes(playerId)
    ) {
      const p = this.activeProposal;
      this.activeProposal = null;
      this.broadcast({
        type: 'match_change_resolved',
        proposalId: p.proposalId,
        accepted: false,
        kind: p.kind,
        mode: p.mode,
        reason,
      });
    }
  }

  proposeMatchChange(socket: WebSocket, kind: RoomProposalKind, targetMode: MatchMode): void {
    const requesterId = this.socketToPlayerId.get(socket);
    if (!requesterId) {
      return;
    }
    const requesterSeat = this.seats.get(requesterId);
    if (!requesterSeat) {
      return;
    }

    const connectedSeats = Array.from(this.seats.values()).filter(
      (s) => s.socket !== null && s.socket.readyState === 1,
    );
    const proposalId = randomUUID();
    if (connectedSeats.length <= 1) {
      this.activeProposal = null;
      this.applyMatchReset(targetMode, kind, proposalId);
      return;
    }

    const acceptedBy = new Set<string>([requesterId]);
    const requiredPlayerIds = connectedSeats.map((s) => s.playerId);
    this.activeProposal = {
      proposalId,
      kind,
      mode: targetMode,
      requestedByPlayerId: requesterId,
      requestedByTeam: requesterSeat.team,
      acceptedBy,
      requiredPlayerIds,
    };

    const payload: RoomProposal = {
      proposalId,
      kind,
      mode: targetMode,
      requestedByPlayerId: requesterId,
      requestedByTeam: requesterSeat.team,
      acceptedBy: Array.from(acceptedBy),
      requiredPlayerIds,
    };
    this.broadcast({
      type: 'match_change_proposed',
      proposal: payload,
    });
  }

  respondMatchChange(socket: WebSocket, proposalId: string, accept: boolean): void {
    const responderId = this.socketToPlayerId.get(socket);
    if (!responderId || !this.activeProposal || this.activeProposal.proposalId !== proposalId) {
      return;
    }

    const proposal = this.activeProposal;
    if (!accept) {
      this.activeProposal = null;
      this.broadcast({
        type: 'match_change_resolved',
        proposalId: proposal.proposalId,
        accepted: false,
        kind: proposal.kind,
        mode: proposal.mode,
        reason: 'Request declined',
      });
      return;
    }

    proposal.acceptedBy.add(responderId);
    const allAccepted = proposal.requiredPlayerIds.every((id) => {
      const seat = this.seats.get(id);
      return !seat?.socket || seat.socket.readyState !== 1 || proposal.acceptedBy.has(id);
    });
    if (allAccepted) {
      this.activeProposal = null;
      this.applyMatchReset(proposal.mode, proposal.kind, proposal.proposalId);
    }
  }

  private applyMatchReset(nextMode: MatchMode, kind: RoomProposalKind, proposalId: string): void {
    const existingHumans: Array<{
      readonly team: TeamId;
      readonly socket: WebSocket;
      readonly reconnectToken: string;
    }> = [];
    for (const playerId of SEAT_ASSIGNMENT_ORDER) {
      const seat = this.seats.get(playerId);
      if (seat && seat.socket && seat.socket.readyState === 1) {
        existingHumans.push({
          team: seat.team,
          socket: seat.socket,
          reconnectToken: seat.reconnectToken ?? randomUUID(),
        });
      }
    }

    this.matchSeed += 1;
    this.mode = nextMode;
    this.state = createInitialSimState({
      seed: this.matchSeed,
      mode: nextMode,
      config: this.config,
    });
    this.botPolicy = new RuleBasedBotPolicy(this.botDifficulty, this.matchSeed + 77);
    this.ballHistory.length = 0;
    this.ticksSinceSnapshot = 0;
    this.seats.clear();
    this.socketToPlayerId.clear();

    for (const p of this.state.players) {
      this.seats.set(p.id, {
        playerId: p.id,
        team: p.team,
        socket: null,
        reconnectToken: null,
        disconnectDeadlineMs: null,
        lastAcceptedSeq: -1,
        latestInput: null,
        latestRenderTick: null,
        rateLimiter: new InputRateLimiter(this.config.netcode.maxInputsPerSecond),
      });
    }

    const assignedSockets: Array<{
      readonly socket: WebSocket;
      readonly playerId: string;
      readonly team: TeamId;
      readonly reconnectToken: string;
    }> = [];

    for (const human of existingHumans) {
      let chosenSeat: SeatState | undefined;
      for (const id of SEAT_ASSIGNMENT_ORDER) {
        const s = this.seats.get(id);
        if (s && !s.socket && s.team === human.team) {
          chosenSeat = s;
          break;
        }
      }
      if (!chosenSeat) {
        for (const id of SEAT_ASSIGNMENT_ORDER) {
          const s = this.seats.get(id);
          if (s && !s.socket) {
            chosenSeat = s;
            break;
          }
        }
      }
      if (chosenSeat) {
        chosenSeat.socket = human.socket;
        chosenSeat.reconnectToken = human.reconnectToken;
        this.socketToPlayerId.set(human.socket, chosenSeat.playerId);
        assignedSockets.push({
          socket: human.socket,
          playerId: chosenSeat.playerId,
          team: chosenSeat.team,
          reconnectToken: human.reconnectToken,
        });
      }
    }

    this.recordBallHistory(this.state.tick, this.state.ball);

    const resolvedMsg: ServerToClientMessage = {
      type: 'match_change_resolved',
      proposalId,
      accepted: true,
      kind,
      mode: this.mode,
    };
    const playersMeta = this.getPlayersMeta();
    for (const entry of assignedSockets) {
      this.sendToSocket(entry.socket, resolvedMsg);
      this.sendToSocket(entry.socket, {
        type: 'room_joined',
        roomCode: this.roomCode,
        slotPlayerId: entry.playerId,
        team: entry.team,
        mode: this.mode,
        reconnectToken: entry.reconnectToken,
        snapshot: this.state,
        playersMeta,
      });
    }
  }

  private sendToSocket(socket: WebSocket, msg: ServerToClientMessage): void {
    if (socket.readyState === 1) {
      socket.send(JSON.stringify(msg));
    }
  }

  private broadcast(msg: ServerToClientMessage): void {
    const raw = JSON.stringify(msg);
    for (const seat of this.seats.values()) {
      if (seat.socket && seat.socket.readyState === 1) {
        seat.socket.send(raw);
      }
    }
  }

  handleClientInput(
    socket: WebSocket,
    rawInput: unknown,
    clientRenderTick?: number,
    nowMs = Date.now(),
  ): { readonly accepted: boolean; readonly reason?: string } {
    const playerId = this.socketToPlayerId.get(socket);
    if (!playerId) {
      return { accepted: false, reason: 'Not seated in room' };
    }
    const seat = this.seats.get(playerId);
    if (!seat) {
      return { accepted: false, reason: 'Missing seat' };
    }
    if (!seat.rateLimiter.allow(nowMs)) {
      return { accepted: false, reason: 'Input rate limit exceeded' };
    }

    const parsed = validateAndSanitizeInput(rawInput, seat.lastAcceptedSeq, this.config);
    if (!parsed.ok) {
      return { accepted: false, reason: parsed.reason };
    }

    const prev = seat.latestInput;
    seat.lastAcceptedSeq = parsed.input.seq;
    seat.latestInput = prev
      ? {
          ...parsed.input,
          actionPressed: prev.actionPressed || parsed.input.actionPressed,
          actionReleased: prev.actionReleased || parsed.input.actionReleased,
          jumpPressed: prev.jumpPressed || parsed.input.jumpPressed,
          divePressed: prev.divePressed || parsed.input.divePressed,
          trapPressed: prev.trapPressed || parsed.input.trapPressed,
          actionCharge: prev.actionReleased
            ? Math.max(prev.actionCharge, parsed.input.actionCharge)
            : parsed.input.actionCharge,
        }
      : parsed.input;
    seat.latestRenderTick =
      typeof clientRenderTick === 'number' && Number.isFinite(clientRenderTick)
        ? Math.trunc(clientRenderTick)
        : null;

    return { accepted: true };
  }

  stepOnce(nowMs = Date.now()): readonly SimEvent[] {
    this.expireStaleTokens(nowMs);

    const nextTick = this.state.tick + 1;
    const inputs: Record<string, PlayerInput> = {};

    for (const player of this.state.players) {
      const seat = this.seats.get(player.id);
      if (seat && seat.socket !== null) {
        if (seat.latestInput) {
          inputs[player.id] = seat.latestInput;
          // Clear one-shot edge triggers so a single client packet cannot fire repeatedly across server ticks
          seat.latestInput = {
            ...seat.latestInput,
            actionPressed: false,
            actionReleased: false,
            jumpPressed: false,
            divePressed: false,
            trapPressed: false,
          };
        } else {
          inputs[player.id] = createEmptyInput(nextTick, Math.max(0, seat.lastAcceptedSeq));
        }
      } else {
        inputs[player.id] = this.botPolicy.computeInput(this.state, player.id, this.config);
      }
    }

    const simInputState = this.resolveBoundedLagCompensatedState(inputs);
    const step = stepSimulation(simInputState, inputs, this.config);
    this.state = step.state;
    this.recordBallHistory(this.state.tick, this.state.ball);

    return step.events;
  }

  private resolveBoundedLagCompensatedState(
    inputs: Readonly<Record<string, PlayerInput>>,
  ): SimState {
    if (this.state.phase !== 'RALLY' || !this.state.ball.inPlay) {
      return this.state;
    }

    for (const player of this.state.players) {
      const seat = this.seats.get(player.id);
      if (!seat || !seat.socket || seat.latestRenderTick === null) {
        continue;
      }

      const deltaTicks = this.state.tick - seat.latestRenderTick;
      if (deltaTicks < 1 || deltaTicks > this.maxLagCompTicks) {
        continue;
      }

      const input = inputs[player.id];
      if (!input) {
        continue;
      }

      const freshTrigger =
        (input.actionPressed && !input.actionHeld) ||
        (!player.ignoreNextRelease && input.actionReleased) ||
        input.trapPressed;
      if (!freshTrigger || player.hitCooldownTicks > 0) {
        continue;
      }

      // If current authoritative ball already hits, no compensation needed
      const currentHit = computeHitOutcome(
        player,
        this.state.ball,
        input,
        this.state.phase,
        this.state.rally,
        SeededRng.fromState(this.state.rngState),
        this.config,
      );
      if (currentHit) {
        continue;
      }

      const histEntry = this.ballHistory.find((entry) => entry.tick === seat.latestRenderTick);
      if (!histEntry || !histEntry.ball.inPlay || histEntry.ball.lastTouchPlayerId === player.id) {
        continue;
      }

      const histHit = computeHitOutcome(
        player,
        histEntry.ball,
        input,
        this.state.phase,
        this.state.rally,
        SeededRng.fromState(this.state.rngState),
        this.config,
      );
      if (histHit) {
        return {
          ...this.state,
          ball: histEntry.ball,
        };
      }
    }

    return this.state;
  }

  private recordBallHistory(tick: number, ball: BallState): void {
    this.ballHistory.push({ tick, ball });
    while (this.ballHistory.length > this.maxLagCompTicks + 4) {
      this.ballHistory.shift();
    }
  }

  private tickFromClock(): void {
    if (this.disposed) {
      return;
    }

    const nowMs = Date.now();
    const dtSec = Math.min((nowMs - this.lastWallMs) / 1000, 0.1);
    this.lastWallMs = nowMs;
    this.accumulatorSec += dtSec;

    let stepped = 0;
    const fixedDt = this.config.physics.fixedDt;
    while (this.accumulatorSec >= fixedDt && stepped < 4) {
      const events = this.stepOnce(nowMs);
      this.ticksSinceSnapshot += 1;
      this.accumulatorSec -= fixedDt;
      stepped += 1;

      const hasImportantEvent = events.some(
        (ev) =>
          ev.type === 'BALL_HIT' ||
          ev.type === 'BALL_GROUND' ||
          ev.type === 'SERVE_TOSSED' ||
          ev.type === 'POINT_SCORED' ||
          ev.type === 'SET_WON' ||
          ev.type === 'MATCH_WON' ||
          ev.type === 'FAULT',
      );

      if (hasImportantEvent || this.ticksSinceSnapshot >= this.snapshotIntervalTicks) {
        this.ticksSinceSnapshot = 0;
        this.broadcastSnapshot(nowMs, events);
      }
    }

    if (!this.hasActiveOrGraceHumans(nowMs)) {
      this.onEmpty?.(this.roomCode);
    }
  }

  broadcastSnapshot(nowMs = Date.now(), events: readonly SimEvent[] = []): void {
    const playersMeta = this.getPlayersMeta();
    for (const seat of this.seats.values()) {
      if (seat.socket && seat.socket.readyState === 1) {
        const msg: ServerToClientMessage = {
          type: 'snapshot',
          serverTimeMs: nowMs,
          tick: this.state.tick,
          lastProcessedSeq: seat.lastAcceptedSeq,
          state: this.state,
          events,
          playersMeta,
        };
        seat.socket.send(JSON.stringify(msg));
      }
    }
  }

  private expireStaleTokens(nowMs: number): void {
    for (const seat of this.seats.values()) {
      if (
        seat.socket === null &&
        seat.disconnectDeadlineMs !== null &&
        nowMs >= seat.disconnectDeadlineMs
      ) {
        seat.reconnectToken = null;
        seat.disconnectDeadlineMs = null;
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.loopTimer !== null) {
      clearInterval(this.loopTimer);
      this.loopTimer = null;
    }
    this.seats.clear();
    this.socketToPlayerId.clear();
  }
}
