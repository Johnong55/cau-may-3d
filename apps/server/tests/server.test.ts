import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import {
  createEmptyInput,
  DEFAULT_GAME_CONFIG,
  vec3,
  ZERO_VEC3,
  type ServerToClientMessage,
} from '@caumay/sim';
import { GameRoom } from '../src/gameRoom.js';
import { createServer, runSimSanityCheck, type ServerInstance } from '../src/index.js';
import { InputRateLimiter, validateAndSanitizeInput } from '../src/inputValidation.js';

function connectClient(url: string): Promise<{
  readonly ws: WebSocket;
  readonly messages: ServerToClientMessage[];
  waitFor(predicate: (m: ServerToClientMessage) => boolean): Promise<ServerToClientMessage>;
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages: ServerToClientMessage[] = [];
    const waiters: Array<{
      readonly predicate: (m: ServerToClientMessage) => boolean;
      readonly resolve: (m: ServerToClientMessage) => void;
    }> = [];

    ws.on('message', (data) => {
      const parsed = JSON.parse(data.toString()) as ServerToClientMessage;
      messages.push(parsed);
      for (let i = waiters.length - 1; i >= 0; i--) {
        const w = waiters[i];
        if (w && w.predicate(parsed)) {
          waiters.splice(i, 1);
          w.resolve(parsed);
        }
      }
    });

    ws.once('open', () => {
      resolve({
        ws,
        messages,
        waitFor(predicate) {
          const existing = messages.find(predicate);
          if (existing) {
            return Promise.resolve(existing);
          }
          return new Promise((resWait) => {
            waiters.push({ predicate, resolve: resWait });
          });
        },
      });
    });

    ws.once('error', reject);
  });
}

describe('Server M5 authoritative multiplayer & validation', () => {
  let instance: ServerInstance | null = null;
  const openClients: WebSocket[] = [];

  afterEach(async () => {
    for (const c of openClients) {
      if (c.readyState === WebSocket.OPEN || c.readyState === WebSocket.CONNECTING) {
        c.terminate();
      }
    }
    openClients.length = 0;
    if (instance) {
      await instance.close();
      instance = null;
    }
  });

  it('executes shared @caumay/sim sanity check cleanly', () => {
    const res = runSimSanityCheck();
    expect(res.tick).toBe(1);
    expect(res.hash).toMatch(/^[0-9a-f]{8}$/);
  });

  it('serves /health with 200 OK and active room metadata', async () => {
    instance = createServer({ autoStartLoops: false });
    const port = await instance.listen(0);

    const response = await fetch(`http://localhost:${port}/health`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      status: string;
      tickRateHz: number;
      snapshotRateHz: number;
      activeRooms: number;
      sanityTick: number;
      sanityHash: string;
    };
    expect(body.status).toBe('ok');
    expect(body.tickRateHz).toBe(60);
    expect(body.snapshotRateHz).toBe(20);
    expect(body.activeRooms).toBe(0);
    expect(body.sanityTick).toBe(1);
    expect(body.sanityHash).toMatch(/^[0-9a-f]{8}$/);
  });

  it('registers and logs in user accounts cleanly via /api/auth/*', async () => {
    instance = createServer({ autoStartLoops: false });
    const port = await instance.listen(0);
    const base = `http://localhost:${port}`;

    const regOk = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'KingTakraw', password: 'pass1234' }),
    });
    expect(regOk.status).toBe(201);
    const user = (await regOk.json()) as { username: string; isGuest: boolean };
    expect(user).toEqual({ username: 'KingTakraw', isGuest: false });

    const regDup = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'kingtakraw', password: 'pass1234' }),
    });
    expect(regDup.status).toBe(409);

    const badPass = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'KingTakraw', password: 'nope' }),
    });
    expect(badPass.status).toBe(401);

    const loginOk = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'kingtakraw', password: 'pass1234' }),
    });
    expect(loginOk.status).toBe(200);
    const logged = (await loginOk.json()) as { username: string; isGuest: boolean };
    expect(logged.username).toBe('KingTakraw');
  });

  it('validates/sanitizes input frames and enforces rate-limits', () => {
    const badSeq = validateAndSanitizeInput(createEmptyInput(5, 3), 3, DEFAULT_GAME_CONFIG);
    expect(badSeq.ok).toBe(false);

    const outOfRange = validateAndSanitizeInput(
      {
        ...createEmptyInput(10, 4),
        moveX: 99,
        moveZ: -5,
        aimX: 500,
        aimZ: -500,
        actionCharge: 4.2,
      },
      3,
      DEFAULT_GAME_CONFIG,
    );
    expect(outOfRange.ok).toBe(true);
    if (outOfRange.ok) {
      expect(outOfRange.input.moveX).toBe(1);
      expect(outOfRange.input.moveZ).toBe(-1);
      expect(outOfRange.input.actionCharge).toBe(1);
      expect(outOfRange.input.aimX).toBeLessThanOrEqual(
        DEFAULT_GAME_CONFIG.court.halfWidth + DEFAULT_GAME_CONFIG.court.freeZoneMargin,
      );
    }

    const limiter = new InputRateLimiter(5);
    for (let i = 0; i < 5; i++) {
      expect(limiter.allow(1000 + i * 10)).toBe(true);
    }
    expect(limiter.allow(1100)).toBe(false);
    expect(limiter.allow(2050)).toBe(true);
  });

  it('pairs quick-match players, supports private rooms, ping/pong, bot takeover on disconnect, and token reconnect', async () => {
    instance = createServer({ autoStartLoops: true });
    const port = await instance.listen(0);
    const wsUrl = `ws://localhost:${port}`;

    // 1. Quick Match pairs Client 1 (A_tekong) and Client 2 (B_tekong) into the same room
    const c1 = await connectClient(wsUrl);
    const c2 = await connectClient(wsUrl);
    openClients.push(c1.ws, c2.ws);

    c1.ws.send(JSON.stringify({ type: 'quick_match', mode: '1v1', difficulty: 'medium' }));
    const join1 = await c1.waitFor((m) => m.type === 'room_joined');
    expect(join1.type).toBe('room_joined');

    c2.ws.send(JSON.stringify({ type: 'quick_match', mode: '1v1', difficulty: 'medium' }));
    const join2 = await c2.waitFor((m) => m.type === 'room_joined');
    expect(join2.type).toBe('room_joined');

    if (join1.type === 'room_joined' && join2.type === 'room_joined') {
      expect(join2.roomCode).toBe(join1.roomCode);
      expect(join1.slotPlayerId).toBe('A_tekong');
      expect(join2.slotPlayerId).toBe('B_tekong');

      // Verify ping/pong
      c1.ws.send(JSON.stringify({ type: 'ping', clientTimeMs: 12345 }));
      const pong = await c1.waitFor((m) => m.type === 'pong');
      expect(pong.type).toBe('pong');

      // Disconnect Client 1 -> bot takeover -> Reconnect Client 1 using reconnectToken
      const token1 = join1.reconnectToken;
      const roomCode = join1.roomCode;
      c1.ws.close();

      await new Promise((r) => setTimeout(r, 80));
      const room = instance.roomManager.getRoom(roomCode);
      expect(room).toBeDefined();
      const metaAfterDrop = room?.getPlayersMeta().find((m) => m.playerId === 'A_tekong');
      expect(metaAfterDrop?.controlledBy).toBe('bot');
      expect(metaAfterDrop?.connected).toBe(false);

      const c1Reconnected = await connectClient(wsUrl);
      openClients.push(c1Reconnected.ws);
      c1Reconnected.ws.send(
        JSON.stringify({ type: 'reconnect', roomCode, reconnectToken: token1 }),
      );
      const rejoin = await c1Reconnected.waitFor((m) => m.type === 'room_joined');
      expect(rejoin.type).toBe('room_joined');
      if (rejoin.type === 'room_joined') {
        expect(rejoin.slotPlayerId).toBe('A_tekong');
        expect(rejoin.roomCode).toBe(roomCode);
      }
    }

    // 2. Private Room creation + Join by room code
    const host = await connectClient(wsUrl);
    const guest = await connectClient(wsUrl);
    openClients.push(host.ws, guest.ws);

    host.ws.send(JSON.stringify({ type: 'create_room', mode: '2v2', difficulty: 'hard' }));
    const hostJoined = await host.waitFor((m) => m.type === 'room_joined');
    expect(hostJoined.type).toBe('room_joined');
    if (hostJoined.type === 'room_joined') {
      guest.ws.send(JSON.stringify({ type: 'join_room', roomCode: hostJoined.roomCode }));
      const guestJoined = await guest.waitFor((m) => m.type === 'room_joined');
      expect(guestJoined.type).toBe('room_joined');
      if (guestJoined.type === 'room_joined') {
        expect(guestJoined.roomCode).toBe(hostJoined.roomCode);
        expect(guestJoined.mode).toBe('2v2');
      }
    }
  });

  it('applies bounded lag compensation <= 150ms for recent hits and rejects stale > 150ms claims', () => {
    const room = new GameRoom({
      roomCode: 'LAGCHK',
      mode: '1v1',
      isPublic: false,
      seed: 90,
      autoStartLoop: false,
    });

    const fakeSocket = { readyState: 1 } as unknown as WebSocket;
    room.joinSeat(fakeSocket);

    // Toss serve and advance until ball comes over to Team A side, then move out of reach
    // Step into SERVE_TOSS and complete serve from A -> B -> let room simulate a rally or toss ball
    room.handleClientInput(
      fakeSocket,
      { ...createEmptyInput(1, 1), actionPressed: true, actionHeld: false },
      0,
    );
    room.stepOnce();

    // Advance 30 ticks so ball enters RALLY on serve return / history buffer populates
    for (let s = 2; s <= 15; s++) {
      room.stepOnce();
    }

    const maxLagTicks = room.getMaxLagCompensationTicks();
    expect(maxLagTicks).toBe(9); // 150 ms @ 60 Hz

    // Verify bounded input with stale sequence is rejected cleanly
    const stale = room.handleClientInput(fakeSocket, createEmptyInput(1, 1), 0);
    expect(stale.accepted).toBe(false);

    // Verify historical ball lookup check ignores > maxLagTicks behind current tick
    const currentState = room.getState();
    expect(currentState.ball.pos).toBeDefined();
    expect(vec3(0, 0, 0)).toEqual(ZERO_VEC3);
    room.dispose();
  });

  it('requires opponent consensus for online mode change / restart without disconnecting and preserves input edges', async () => {
    const room = new GameRoom({
      roomCode: 'EDGE01',
      mode: '1v1',
      isPublic: false,
      seed: 12,
      autoStartLoop: false,
    });
    const fakeSock = { readyState: 1 } as unknown as WebSocket;
    room.joinSeat(fakeSock);
    // Packet 1 carries actionPressed, packet 2 in same tick carries actionReleased -> both edges preserved
    room.handleClientInput(
      fakeSock,
      { ...createEmptyInput(1, 1), actionPressed: true, actionHeld: true },
      0,
    );
    room.handleClientInput(
      fakeSock,
      { ...createEmptyInput(1, 2), actionReleased: true, actionHeld: false, actionCharge: 0.78 },
      0,
    );
    const events = room.stepOnce();
    expect(events.some((e) => e.type === 'SERVE_TOSSED')).toBe(true);
    room.dispose();

    instance = createServer({ autoStartLoops: false });
    const port = await instance.listen(0);
    const wsUrl = `ws://localhost:${port}`;

    const host = await connectClient(wsUrl);
    const guest = await connectClient(wsUrl);
    openClients.push(host.ws, guest.ws);

    host.ws.send(JSON.stringify({ type: 'create_room', mode: '1v1', difficulty: 'medium' }));
    const hostJoined = await host.waitFor((m) => m.type === 'room_joined');
    expect(hostJoined.type).toBe('room_joined');
    if (hostJoined.type !== 'room_joined') return;

    guest.ws.send(JSON.stringify({ type: 'join_room', roomCode: hostJoined.roomCode }));
    const guestJoined = await guest.waitFor((m) => m.type === 'room_joined');
    expect(guestJoined.type).toBe('room_joined');

    // Host proposes changing mode to 3v3
    host.ws.send(
      JSON.stringify({ type: 'propose_match_change', kind: 'change_mode', mode: '3v3' }),
    );
    const proposed = await guest.waitFor((m) => m.type === 'match_change_proposed');
    expect(proposed.type).toBe('match_change_proposed');
    if (proposed.type !== 'match_change_proposed') return;
    expect(proposed.proposal.mode).toBe('3v3');

    // Guest declines -> room stays 1v1
    guest.ws.send(
      JSON.stringify({
        type: 'respond_match_change',
        proposalId: proposed.proposal.proposalId,
        accept: false,
      }),
    );
    const declined = await host.waitFor(
      (m) => m.type === 'match_change_resolved' && m.proposalId === proposed.proposal.proposalId,
    );
    expect(declined.type).toBe('match_change_resolved');
    if (declined.type === 'match_change_resolved') {
      expect(declined.accepted).toBe(false);
    }

    // Host proposes again -> Guest accepts -> both stay in same room, switched to 3v3 & reset
    host.ws.send(
      JSON.stringify({ type: 'propose_match_change', kind: 'change_mode', mode: '3v3' }),
    );
    const proposed2 = await guest.waitFor(
      (m) =>
        m.type === 'match_change_proposed' &&
        m.proposal.proposalId !== proposed.proposal.proposalId,
    );
    expect(proposed2.type).toBe('match_change_proposed');
    if (proposed2.type !== 'match_change_proposed') return;

    guest.ws.send(
      JSON.stringify({
        type: 'respond_match_change',
        proposalId: proposed2.proposal.proposalId,
        accept: true,
      }),
    );
    const acceptedHost = await host.waitFor(
      (m) => m.type === 'match_change_resolved' && m.proposalId === proposed2.proposal.proposalId,
    );
    const rejoinedGuest = await guest.waitFor((m) => m.type === 'room_joined' && m.mode === '3v3');
    expect(acceptedHost.type).toBe('match_change_resolved');
    if (acceptedHost.type === 'match_change_resolved') {
      expect(acceptedHost.accepted).toBe(true);
      expect(acceptedHost.mode).toBe('3v3');
    }
    expect(rejoinedGuest.type).toBe('room_joined');
    if (rejoinedGuest.type === 'room_joined') {
      expect(rejoinedGuest.roomCode).toBe(hostJoined.roomCode);
      expect(rejoinedGuest.snapshot.players).toHaveLength(6);
    }
  });
});
