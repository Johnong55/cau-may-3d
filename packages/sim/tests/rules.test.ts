import { describe, expect, it } from 'vitest';
import {
  applyPointScored,
  createGameConfig,
  createInitialSimState,
  DEFAULT_GAME_CONFIG,
  evaluateGroundContact,
  evaluatePlayerTouch,
  evaluatePositionFault,
  isBodyPartLegal,
  isPointInBounds,
  vec3,
  ZERO_VEC3,
  type BallState,
  type PlayerState,
  type RallyState,
  type ScoreState,
} from '@caumay/sim';

describe('RulesEngine', () => {
  it('validates court bounds including line tolerance', () => {
    expect(isPointInBounds(vec3(0, 0, 0), DEFAULT_GAME_CONFIG)).toBe(true);
    expect(isPointInBounds(vec3(3.05, 0, 6.7), DEFAULT_GAME_CONFIG)).toBe(true);
    expect(isPointInBounds(vec3(3.08, 0, 6.72), DEFAULT_GAME_CONFIG)).toBe(true);
    expect(isPointInBounds(vec3(3.15, 0, 0), DEFAULT_GAME_CONFIG)).toBe(false);
    expect(isPointInBounds(vec3(0, 0, -6.8), DEFAULT_GAME_CONFIG)).toBe(false);
  });

  it('allows feet, knees, chest, head, shoulder and rejects hands and arms', () => {
    for (const part of ['foot', 'knee', 'chest', 'head', 'shoulder'] as const) {
      expect(isBodyPartLegal(part, DEFAULT_GAME_CONFIG)).toBe(true);
    }
    expect(isBodyPartLegal('hand', DEFAULT_GAME_CONFIG)).toBe(false);
    expect(isBodyPartLegal('arm', DEFAULT_GAME_CONFIG)).toBe(false);
  });

  it('enforces max 3 touches, illegal body parts, and configurable consecutive touches', () => {
    const rallyStart: RallyState = {
      touchCount: 0,
      touchingTeam: null,
      lastTouchPlayerId: null,
      phaseTimerTicks: 0,
      lastFault: null,
      lastPointWinner: null,
      lastHitTiming: null,
      lastHitBodyPart: null,
      serveTossPlayerId: null,
      rallyNumber: 1,
    };

    const illegalHand = evaluatePlayerTouch(
      rallyStart,
      'A_tekong',
      'A',
      'hand',
      DEFAULT_GAME_CONFIG,
    );
    expect(illegalHand).toEqual({
      legal: false,
      fault: 'ILLEGAL_BODY_PART',
      offendingTeam: 'A',
    });

    const t1 = evaluatePlayerTouch(rallyStart, 'A_tekong', 'A', 'foot', DEFAULT_GAME_CONFIG);
    expect(t1).toEqual({ legal: true, touchCount: 1 });

    const rallyAfter1: RallyState = {
      ...rallyStart,
      touchCount: 1,
      touchingTeam: 'A',
      lastTouchPlayerId: 'A_tekong',
    };
    const t2SamePlayer = evaluatePlayerTouch(
      rallyAfter1,
      'A_tekong',
      'A',
      'knee',
      DEFAULT_GAME_CONFIG,
    );
    expect(t2SamePlayer).toEqual({ legal: true, touchCount: 2 });

    const noConsecConfig = createGameConfig({ rules: { allowConsecutiveSamePlayer: false } });
    const t2Blocked = evaluatePlayerTouch(rallyAfter1, 'A_tekong', 'A', 'knee', noConsecConfig);
    expect(t2Blocked).toEqual({ legal: false, fault: 'FOURTH_TOUCH', offendingTeam: 'A' });

    const rallyAfter3: RallyState = {
      ...rallyStart,
      touchCount: 3,
      touchingTeam: 'A',
      lastTouchPlayerId: 'A_striker',
    };
    const t4 = evaluatePlayerTouch(rallyAfter3, 'A_feeder', 'A', 'head', DEFAULT_GAME_CONFIG);
    expect(t4).toEqual({ legal: false, fault: 'FOURTH_TOUCH', offendingTeam: 'A' });

    const opponentReset = evaluatePlayerTouch(
      rallyAfter3,
      'B_tekong',
      'B',
      'chest',
      DEFAULT_GAME_CONFIG,
    );
    expect(opponentReset).toEqual({ legal: true, touchCount: 1 });
  });

  it('detects centre line fault, net touch, and serve circle fault', () => {
    const baseState = createInitialSimState({ seed: 1, mode: '1v1' });
    const playerA = baseState.players[0] as PlayerState;

    const crossedCentre: PlayerState = { ...playerA, pos: vec3(0, 0, -0.2) };
    expect(evaluatePositionFault(crossedCentre, 'RALLY', 'A', DEFAULT_GAME_CONFIG)).toBe(
      'CENTRE_LINE_FAULT',
    );

    const netTouch: PlayerState = { ...playerA, pos: vec3(0, 0, 0.15) };
    // Disabled by default so net contact doesn't forfeit rallies prematurely
    expect(evaluatePositionFault(netTouch, 'RALLY', 'A', DEFAULT_GAME_CONFIG)).toBeNull();
    const strictNetCfg = createGameConfig({ rules: { enableNetTouchFault: true } });
    expect(evaluatePositionFault(netTouch, 'RALLY', 'A', strictNetCfg)).toBe('NET_TOUCH');

    const midCourtServePos: PlayerState = { ...playerA, pos: vec3(0, 0, 4.25) };
    expect(evaluatePositionFault(midCourtServePos, 'SERVE_TOSS', 'A', DEFAULT_GAME_CONFIG)).toBe(
      'SERVE_FAULT',
    );

    const outsideServeCircle: PlayerState = { ...playerA, pos: vec3(2.0, 0, 4.25) };
    const classicCircleCfg = createGameConfig({ rules: { serveFromBaseline: false } });
    expect(evaluatePositionFault(outsideServeCircle, 'SERVE_TOSS', 'A', classicCircleCfg)).toBe(
      'SERVE_FAULT',
    );
    expect(evaluatePositionFault(midCourtServePos, 'SERVE_TOSS', 'A', classicCircleCfg)).toBeNull();

    expect(evaluatePositionFault(playerA, 'SERVE_TOSS', 'A', DEFAULT_GAME_CONFIG)).toBeNull();
  });

  it('resolves ground contact for in-bounds winners, BALL_OUT, and BALL_INTO_NET', () => {
    const ballFromA: BallState = {
      pos: vec3(0, 0.068, -3),
      vel: ZERO_VEC3,
      spin: ZERO_VEC3,
      inPlay: true,
      lastTouchTeam: 'A',
      lastTouchPlayerId: 'A_tekong',
      touchedNetThisFlight: false,
      sideOnLastHit: 'A',
      isPowerShot: false,
    };

    const pointA = evaluateGroundContact(
      ballFromA,
      vec3(1.0, 0, -3.5),
      'RALLY',
      'A',
      DEFAULT_GAME_CONFIG,
    );
    expect(pointA).toEqual({
      scoringTeam: 'A',
      fault: null,
      offendingTeam: 'B',
      inBounds: true,
    });

    const outFault = evaluateGroundContact(
      ballFromA,
      vec3(4.2, 0, -2.0),
      'RALLY',
      'A',
      DEFAULT_GAME_CONFIG,
    );
    expect(outFault).toEqual({
      scoringTeam: 'B',
      fault: 'BALL_OUT',
      offendingTeam: 'A',
      inBounds: false,
    });

    const netDrop = evaluateGroundContact(
      { ...ballFromA, touchedNetThisFlight: true },
      vec3(0.2, 0, 0.4),
      'RALLY',
      'A',
      DEFAULT_GAME_CONFIG,
    );
    expect(netDrop).toEqual({
      scoringTeam: 'B',
      fault: 'BALL_INTO_NET',
      offendingTeam: 'A',
      inBounds: true,
    });
  });

  it('handles 21-point sets, win-by-2 deuce, cap 25, serve rotation, and best-of-3 match win', () => {
    let score: ScoreState = {
      pointsA: 0,
      pointsB: 0,
      setsA: 0,
      setsB: 0,
      currentSet: 1,
      servingTeam: 'A',
      servesRemainingInTurn: 3,
      winner: null,
    };

    // Verify 3-serve rotation before deuce
    score = applyPointScored(score, 'A', DEFAULT_GAME_CONFIG).score; // 1-0, 2 left
    expect(score.servingTeam).toBe('A');
    expect(score.servesRemainingInTurn).toBe(2);
    score = applyPointScored(score, 'B', DEFAULT_GAME_CONFIG).score; // 1-1, 1 left
    expect(score.servingTeam).toBe('A');
    expect(score.servesRemainingInTurn).toBe(1);
    score = applyPointScored(score, 'A', DEFAULT_GAME_CONFIG).score; // 2-1, rotates to B
    expect(score.servingTeam).toBe('B');
    expect(score.servesRemainingInTurn).toBe(3);

    // Deuce 20-20: rotates every 1 serve, requires win by 2
    const deuce20: ScoreState = {
      pointsA: 20,
      pointsB: 20,
      setsA: 0,
      setsB: 0,
      currentSet: 1,
      servingTeam: 'A',
      servesRemainingInTurn: 1,
      winner: null,
    };
    const advA = applyPointScored(deuce20, 'A', DEFAULT_GAME_CONFIG);
    expect(advA.setWonBy).toBeNull();
    expect(advA.score.pointsA).toBe(21);
    expect(advA.score.servingTeam).toBe('B');

    const win22 = applyPointScored(advA.score, 'A', DEFAULT_GAME_CONFIG);
    expect(win22.setWonBy).toBe('A');
    expect(win22.score.setsA).toBe(1);
    expect(win22.score.currentSet).toBe(2);
    expect(win22.score.pointsA).toBe(0);

    // Cap at 25: 24-24 -> 25 wins immediately
    const cap24: ScoreState = {
      pointsA: 24,
      pointsB: 24,
      setsA: 1,
      setsB: 0,
      currentSet: 2,
      servingTeam: 'B',
      servesRemainingInTurn: 1,
      winner: null,
    };
    const matchWin = applyPointScored(cap24, 'A', DEFAULT_GAME_CONFIG);
    expect(matchWin.setWonBy).toBe('A');
    expect(matchWin.matchWonBy).toBe('A');
    expect(matchWin.score.winner).toBe('A');
  });
});
