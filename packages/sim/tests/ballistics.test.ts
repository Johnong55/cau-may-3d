import { describe, expect, it } from 'vitest';
import {
  computeBlockOutcome,
  computeHitOutcome,
  computeOscillatingCharge,
  createEmptyInput,
  createInitialSimState,
  DEFAULT_GAME_CONFIG,
  evaluatePowerBarZone,
  evaluateStrikeReadiness,
  isInPowerGreenZone,
  SeededRng,
  solveBallisticLaunch,
  stepBallPhysics,
  stepSimulation,
  vec3,
  ZERO_VEC3,
  type BallState,
  type PlayerState,
} from '@caumay/sim';

describe('solveBallisticLaunch', () => {
  const g = DEFAULT_GAME_CONFIG.physics.gravity;

  it('matches analytical landing under zero drag in apex mode', () => {
    const from = vec3(-1.2, 1.1, 4.0);
    const to = vec3(1.5, 0.1, -4.5);
    const sol = solveBallisticLaunch(from, to, { apexHeight: 3.2 }, g, 0);

    expect(sol.reachable).toBe(true);
    const xEnd = from.x + sol.velocity.x * sol.flightTime;
    const yEnd =
      from.y + sol.velocity.y * sol.flightTime - 0.5 * g * sol.flightTime * sol.flightTime;
    const zEnd = from.z + sol.velocity.z * sol.flightTime;

    expect(Math.abs(xEnd - to.x)).toBeLessThan(1e-4);
    expect(Math.abs(yEnd - to.y)).toBeLessThan(1e-4);
    expect(Math.abs(zEnd - to.z)).toBeLessThan(1e-4);
  });

  it('solves low-arc and high-arc trajectories in speed mode and flags unreachable targets', () => {
    const from = vec3(0, 1.0, 4.0);
    const to = vec3(0, 0.1, -3.0);

    const lowArc = solveBallisticLaunch(from, to, { speed: 12, preferHighArc: false }, g, 0);
    const highArc = solveBallisticLaunch(from, to, { speed: 12, preferHighArc: true }, g, 0);

    expect(lowArc.reachable).toBe(true);
    expect(highArc.reachable).toBe(true);
    expect(highArc.flightTime).toBeGreaterThan(lowArc.flightTime);

    const lowSpeed = Math.hypot(lowArc.velocity.x, lowArc.velocity.y, lowArc.velocity.z);
    expect(Math.abs(lowSpeed - 12)).toBeLessThan(1e-4);

    const impossible = solveBallisticLaunch(from, vec3(0, 0.1, -40), { speed: 8 }, g, 0);
    expect(impossible.reachable).toBe(false);
  });

  it('lands within 0.15m of target when stepped through stepBallPhysics with air drag', () => {
    const from = vec3(-1.5, 1.2, 4.2);
    const to = vec3(1.8, DEFAULT_GAME_CONFIG.physics.ballRadius, -4.8);
    const sol = solveBallisticLaunch(
      from,
      to,
      { apexHeight: 3.4 },
      g,
      DEFAULT_GAME_CONFIG.physics.airDragCoeff,
      DEFAULT_GAME_CONFIG.physics.fixedDt,
      DEFAULT_GAME_CONFIG.hitModel.dragCompensationIters,
    );

    let ball: BallState = {
      pos: from,
      vel: sol.velocity,
      spin: ZERO_VEC3,
      inPlay: true,
      lastTouchTeam: 'A',
      lastTouchPlayerId: 'A_tekong',
      touchedNetThisFlight: false,
      sideOnLastHit: 'A',
      isPowerShot: false,
    };

    let groundPos = vec3(0, 0, 0);
    let landed = false;
    for (let i = 0; i < 300; i++) {
      const step = stepBallPhysics(ball, DEFAULT_GAME_CONFIG);
      ball = step.ball;
      if (step.hitGround && step.groundPos) {
        groundPos = step.groundPos;
        landed = true;
        break;
      }
    }

    expect(landed).toBe(true);
    const errXZ = Math.hypot(groundPos.x - to.x, groundPos.z - to.z);
    expect(errXZ).toBeLessThan(0.15);
  });
});

describe('stepBallPhysics net collision', () => {
  it('catches fast spikes hitting the net mesh without tunneling', () => {
    let ball: BallState = {
      pos: vec3(0, 1.15, 0.2),
      vel: vec3(0, 0, -24.0),
      spin: ZERO_VEC3,
      inPlay: true,
      lastTouchTeam: 'A',
      lastTouchPlayerId: 'A_tekong',
      touchedNetThisFlight: false,
      sideOnLastHit: 'A',
      isPowerShot: false,
    };

    const step = stepBallPhysics(ball, DEFAULT_GAME_CONFIG);
    ball = step.ball;

    expect(step.hitNet).toBe(true);
    expect(step.hitNetTape).toBe(false);
    expect(ball.touchedNetThisFlight).toBe(true);
    expect(ball.pos.z).toBeGreaterThan(0);
    expect(ball.vel.z).toBeGreaterThan(0);
  });

  it('detects top net tape contact separately from mesh contact', () => {
    const ball: BallState = {
      pos: vec3(0.4, DEFAULT_GAME_CONFIG.court.netHeight - 0.02, 0.12),
      vel: vec3(0, 0, -10.0),
      spin: ZERO_VEC3,
      inPlay: true,
      lastTouchTeam: 'A',
      lastTouchPlayerId: 'A_tekong',
      touchedNetThisFlight: false,
      sideOnLastHit: 'A',
      isPowerShot: false,
    };

    const step = stepBallPhysics(ball, DEFAULT_GAME_CONFIG);
    expect(step.hitNet).toBe(true);
    expect(step.hitNetTape).toBe(true);
  });

  it('lets high shots above the net pass cleanly', () => {
    const ball: BallState = {
      pos: vec3(0, 2.0, 0.15),
      vel: vec3(0, 0, -12.0),
      spin: ZERO_VEC3,
      inPlay: true,
      lastTouchTeam: 'A',
      lastTouchPlayerId: 'A_tekong',
      touchedNetThisFlight: false,
      sideOnLastHit: 'A',
      isPowerShot: false,
    };

    const step = stepBallPhysics(ball, DEFAULT_GAME_CONFIG);
    expect(step.hitNet).toBe(false);
    expect(step.ball.pos.z).toBeLessThan(0);
  });
});

describe('computeHitOutcome 1v1 3-touch self-set', () => {
  it('supports aiming on own half for self-set during RALLY while keeping SERVE_TOSS over the net', () => {
    const state = createInitialSimState({ seed: 42, mode: '1v1' });
    const playerA = state.players[0] as PlayerState;
    const ballNearA: BallState = {
      pos: vec3(playerA.pos.x, 1.15, playerA.pos.z - 0.25),
      vel: vec3(0, -1.5, 2.0),
      spin: ZERO_VEC3,
      inPlay: true,
      lastTouchTeam: 'B',
      lastTouchPlayerId: 'B_tekong',
      touchedNetThisFlight: false,
      sideOnLastHit: 'B',
      isPowerShot: false,
    };

    const selfSetInput = {
      ...createEmptyInput(10, 10),
      aimX: 0.2,
      aimZ: 2.2, // Team A's own half (+Z)
      actionPressed: true,
    };

    const rng = new SeededRng(100);
    const selfReceive = computeHitOutcome(
      playerA,
      ballNearA,
      selfSetInput,
      'RALLY',
      state.rally,
      rng,
      DEFAULT_GAME_CONFIG,
    );

    expect(selfReceive).not.toBeNull();
    expect(selfReceive?.actionType).toBe('receive');
    expect(selfReceive?.targetPos.z).toBeGreaterThan(0);
    expect(selfReceive?.newBallVel.y ?? 0).toBeGreaterThan(5.0);

    // During SERVE_TOSS, even if cursor is on own half, serve still targets opponent half (-Z)
    const serveRes = computeHitOutcome(
      playerA,
      ballNearA,
      selfSetInput,
      'SERVE_TOSS',
      state.rally,
      rng,
      DEFAULT_GAME_CONFIG,
    );
    expect(serveRes).not.toBeNull();
    expect(serveRes?.actionType).toBe('serve');
    expect(serveRes?.targetPos.z).toBeLessThan(0);
  });
});

describe('stepBallPhysics ground settle', () => {
  it('settles cleanly to vel.y === 0 after low-energy ground bounces without micro-jitter', () => {
    let ball: BallState = {
      pos: vec3(0, 0.12, 2.0),
      vel: vec3(1.5, -0.4, -0.8),
      spin: ZERO_VEC3,
      inPlay: true,
      lastTouchTeam: 'A',
      lastTouchPlayerId: 'A_tekong',
      touchedNetThisFlight: false,
      sideOnLastHit: 'A',
      isPowerShot: false,
    };

    for (let i = 0; i < 120; i++) {
      ball = stepBallPhysics(ball, DEFAULT_GAME_CONFIG).ball;
    }

    expect(ball.pos.y).toBeCloseTo(DEFAULT_GAME_CONFIG.physics.ballRadius, 4);
    expect(ball.vel.y).toBe(0);
  });
});

describe('cushion trap, aerial volley, and swing buffer feel', () => {
  it('supports dedicated cushion trap on chest-height balls regardless of cursor aim half', () => {
    const state = createInitialSimState({ seed: 7, mode: '1v1' });
    const playerA = state.players[0] as PlayerState;
    const chestBall: BallState = {
      pos: vec3(playerA.pos.x, playerA.pos.y + 1.35, playerA.pos.z - 0.2),
      vel: vec3(0, -1.2, 4.0),
      spin: ZERO_VEC3,
      inPlay: true,
      lastTouchTeam: 'B',
      lastTouchPlayerId: 'B_tekong',
      touchedNetThisFlight: false,
      sideOnLastHit: 'B',
      isPowerShot: false,
    };

    const trapInput = {
      ...createEmptyInput(10, 10),
      aimX: 0.4,
      aimZ: -4.0, // Cursor still on opponent half
      trapPressed: true,
    };

    const rng = new SeededRng(101);
    const outcome = computeHitOutcome(
      playerA,
      chestBall,
      trapInput,
      'RALLY',
      state.rally,
      rng,
      DEFAULT_GAME_CONFIG,
    );

    expect(outcome).not.toBeNull();
    expect(outcome?.bodyPart).toBe('chest');
    expect(outcome?.actionType).toBe('receive');
    expect(outcome?.targetPos.z).toBeGreaterThan(0);
    expect(outcome?.newBallVel.y ?? 0).toBeGreaterThan(4.5);
  });

  it('triggers foot spike (never head) on aerial volleys and reports volley readiness', () => {
    const state = createInitialSimState({ seed: 12, mode: '1v1' });
    const playerA: PlayerState = {
      ...(state.players[0] as PlayerState),
      pos: vec3(0, 0.75, 1.8),
      grounded: false,
    };
    const aerialBall: BallState = {
      pos: vec3(0, 1.9, 1.55),
      vel: vec3(0, -0.5, 0.8),
      spin: ZERO_VEC3,
      inPlay: true,
      lastTouchTeam: 'A',
      lastTouchPlayerId: 'A_tekong',
      touchedNetThisFlight: false,
      sideOnLastHit: 'A',
      isPowerShot: false,
    };

    expect(evaluateStrikeReadiness(playerA, aerialBall, DEFAULT_GAME_CONFIG)).toBe('volley');

    const spikeInput = {
      ...createEmptyInput(20, 20),
      aimX: 1.5,
      aimZ: -4.5,
      actionPressed: true,
    };
    const outcome = computeHitOutcome(
      playerA,
      aerialBall,
      spikeInput,
      'RALLY',
      { ...state.rally, touchingTeam: 'A', touchCount: 1 },
      new SeededRng(102),
      DEFAULT_GAME_CONFIG,
    );

    expect(outcome).not.toBeNull();
    expect(outcome?.actionType).toBe('spike');
    expect(outcome?.bodyPart).toBe('foot');
  });

  it('buffers early kick inputs so clicking 6 ticks early connects when ball enters reach', () => {
    const base = createInitialSimState({ seed: 55, mode: '1v1' });
    const playerA = base.players[0] as PlayerState;
    let simState = {
      ...base,
      phase: 'RALLY' as const,
      ball: {
        pos: vec3(playerA.pos.x, 1.25, playerA.pos.z - 1.8),
        vel: vec3(0, 0.8, 7.5),
        spin: ZERO_VEC3,
        inPlay: true,
        lastTouchTeam: 'B' as const,
        lastTouchPlayerId: 'B_tekong',
        touchedNetThisFlight: false,
        sideOnLastHit: 'B' as const,
        isPowerShot: false,
      },
    };

    let hitTriggered = false;
    for (let t = 1; t <= 12; t++) {
      const inpA = {
        ...createEmptyInput(simState.tick + 1, t),
        aimX: 0.5,
        aimZ: -4.2,
        actionPressed: t === 1, // Pressed 6+ ticks before ball enters reach
      };
      const step = stepSimulation(simState, { A_tekong: inpA }, DEFAULT_GAME_CONFIG);
      simState = step.state;
      if (step.events.some((e) => e.type === 'BALL_HIT' && e.playerId === 'A_tekong')) {
        hitTriggered = true;
        break;
      }
    }

    expect(hitTriggered).toBe(true);
  });

  it('auto-connects dive saves (E) toward the ball and launches cleanly over the net', () => {
    const base = createInitialSimState({ seed: 88, mode: '1v1' });
    const playerA = {
      ...(base.players[0] as PlayerState),
      pos: vec3(0, 0, 3.6),
    };
    let simState = {
      ...base,
      phase: 'RALLY' as const,
      players: [playerA, base.players[1] as PlayerState],
      ball: {
        pos: vec3(1.15, 0.75, 2.7),
        vel: vec3(0.4, -1.6, 1.5),
        spin: ZERO_VEC3,
        inPlay: true,
        lastTouchTeam: 'B' as const,
        lastTouchPlayerId: 'B_tekong',
        touchedNetThisFlight: false,
        sideOnLastHit: 'B' as const,
        isPowerShot: false,
      },
    };

    let diveSaveHit: { targetZ: number; velY: number } | null = null;
    for (let t = 1; t <= 14; t++) {
      const inpA = {
        ...createEmptyInput(simState.tick + 1, t),
        aimX: 0.2,
        aimZ: 2.5, // Even if cursor was on own half, dive save must clear over the net
        divePressed: t === 1,
      };
      const step = stepSimulation(simState, { A_tekong: inpA }, DEFAULT_GAME_CONFIG);
      simState = step.state;
      const hitEv = step.events.find((e) => e.type === 'BALL_HIT' && e.playerId === 'A_tekong');
      if (hitEv && hitEv.type === 'BALL_HIT') {
        expect(hitEv.actionType).toBe('dive');
        diveSaveHit = { targetZ: hitEv.targetPos.z, velY: simState.ball.vel.y };
        break;
      }
    }

    expect(diveSaveHit).not.toBeNull();
    expect(diveSaveHit?.targetZ ?? 0).toBeLessThan(0);
    expect(diveSaveHit?.velY ?? 0).toBeGreaterThan(5.0);
  });

  it('blocks incoming opponent spikes back onto the opponent court when jumping at the net', () => {
    const base = createInitialSimState({ seed: 99, mode: '1v1' });
    const blockerA: PlayerState = {
      ...(base.players[0] as PlayerState),
      pos: vec3(0.2, 0.55, 0.72),
      vel: vec3(0, 1.8, 0),
      grounded: false,
      actionState: 'jump',
    };
    const simState = {
      ...base,
      phase: 'RALLY' as const,
      players: [blockerA, base.players[1] as PlayerState],
      ball: {
        pos: vec3(0.25, 1.72, 0.38),
        vel: vec3(0, -1.2, 11.5),
        spin: ZERO_VEC3,
        inPlay: true,
        lastTouchTeam: 'B' as const,
        lastTouchPlayerId: 'B_tekong',
        touchedNetThisFlight: false,
        sideOnLastHit: 'B' as const,
        isPowerShot: false,
      },
    };

    const step = stepSimulation(
      simState,
      { A_tekong: createEmptyInput(simState.tick + 1, 1) },
      DEFAULT_GAME_CONFIG,
    );

    const blockEv = step.events.find((e) => e.type === 'BALL_HIT' && e.playerId === 'A_tekong');
    expect(blockEv).toBeDefined();
    if (blockEv && blockEv.type === 'BALL_HIT') {
      expect(blockEv.actionType).toBe('block');
      expect(blockEv.targetPos.z).toBeLessThan(0);
      expect(step.state.ball.vel.z).toBeLessThan(-2.0);
    }
  });

  it('oscillates Power Bar needle, triggers blazing fast Power Kick ONLY in Green Zone, and requires Dive (E) to defend', () => {
    const sweep = DEFAULT_GAME_CONFIG.hitModel.powerBarSweepSec;
    expect(computeOscillatingCharge(0, sweep)).toBeCloseTo(0, 4);
    expect(computeOscillatingCharge(sweep * 0.5, sweep)).toBeCloseTo(0.5, 4);
    expect(computeOscillatingCharge(sweep, sweep)).toBeCloseTo(1.0, 4);
    expect(computeOscillatingCharge(sweep * 1.5, sweep)).toBeCloseTo(0.5, 4);
    expect(computeOscillatingCharge(sweep * 2, sweep)).toBeCloseTo(0, 4);

    expect(isInPowerGreenZone(0.8, DEFAULT_GAME_CONFIG)).toBe(true);
    expect(isInPowerGreenZone(0.5, DEFAULT_GAME_CONFIG)).toBe(false);
    expect(isInPowerGreenZone(0.95, DEFAULT_GAME_CONFIG)).toBe(false);
    expect(evaluatePowerBarZone(0.8, DEFAULT_GAME_CONFIG)).toBe('green');
    expect(evaluatePowerBarZone(0.95, DEFAULT_GAME_CONFIG)).toBe('over');

    const state = createInitialSimState({ seed: 33, mode: '1v1' });
    const playerA: PlayerState = {
      ...(state.players[0] as PlayerState),
      pos: vec3(0, 0.55, 2.2),
      grounded: false,
    };
    const ballNearA: BallState = {
      pos: vec3(playerA.pos.x, 1.75, playerA.pos.z - 0.25),
      vel: vec3(0, -0.8, 2.0),
      spin: ZERO_VEC3,
      inPlay: true,
      lastTouchTeam: 'B',
      lastTouchPlayerId: 'B_tekong',
      touchedNetThisFlight: false,
      sideOnLastHit: 'B',
      isPowerShot: false,
    };

    const greenCharge =
      (DEFAULT_GAME_CONFIG.hitModel.powerGreenMin + DEFAULT_GAME_CONFIG.hitModel.powerGreenMax) *
      0.5;
    const baseInput = {
      ...createEmptyInput(15, 15),
      aimX: 1.0,
      aimZ: -4.2,
      actionReleased: true,
    };

    const normalHit = computeHitOutcome(
      playerA,
      ballNearA,
      { ...baseInput, actionCharge: 0.4 },
      'RALLY',
      state.rally,
      new SeededRng(301),
      DEFAULT_GAME_CONFIG,
    );
    const overHit = computeHitOutcome(
      playerA,
      ballNearA,
      { ...baseInput, actionCharge: 0.98 },
      'RALLY',
      state.rally,
      new SeededRng(301),
      DEFAULT_GAME_CONFIG,
    );
    const powerHit = computeHitOutcome(
      playerA,
      ballNearA,
      { ...baseInput, actionCharge: greenCharge },
      'RALLY',
      state.rally,
      new SeededRng(301),
      DEFAULT_GAME_CONFIG,
    );

    expect(normalHit?.superKick).toBe(false);
    expect(overHit?.superKick).toBe(false);
    expect(powerHit?.superKick).toBe(true);

    const normalSpeed = Math.hypot(
      normalHit?.newBallVel.x ?? 0,
      normalHit?.newBallVel.y ?? 0,
      normalHit?.newBallVel.z ?? 0,
    );
    const powerSpeed = Math.hypot(
      powerHit?.newBallVel.x ?? 0,
      powerHit?.newBallVel.y ?? 0,
      powerHit?.newBallVel.z ?? 0,
    );
    expect(powerSpeed).toBeGreaterThan(normalSpeed * 1.45);

    if (powerHit) {
      let simBall: BallState = {
        ...ballNearA,
        vel: powerHit.newBallVel,
        spin: powerHit.newBallSpin,
        lastTouchTeam: 'A',
        lastTouchPlayerId: 'A_tekong',
        sideOnLastHit: 'A',
        isPowerShot: true,
      };
      let hitNet = false;
      let landed = false;
      let groundPos = ZERO_VEC3;
      for (let i = 0; i < 180; i++) {
        const s = stepBallPhysics(simBall, DEFAULT_GAME_CONFIG);
        simBall = s.ball;
        if (s.hitNet) hitNet = true;
        if (s.hitGround && s.groundPos) {
          landed = true;
          groundPos = s.groundPos;
          break;
        }
      }
      expect(hitNet).toBe(false);
      expect(landed).toBe(true);
      expect(groundPos.z).toBeLessThan(0);
      expect(
        Math.hypot(groundPos.x - powerHit.targetPos.x, groundPos.z - powerHit.targetPos.z),
      ).toBeLessThan(0.35);
    }

    const selfSetGreen = computeHitOutcome(
      playerA,
      ballNearA,
      { ...baseInput, aimZ: 2.2, actionCharge: greenCharge },
      'RALLY',
      state.rally,
      new SeededRng(302),
      DEFAULT_GAME_CONFIG,
    );
    expect(selfSetGreen?.superKick).toBe(false);

    const playerBStanding = state.players[1] as PlayerState;
    const incomingPowerBall: BallState = {
      pos: vec3(playerBStanding.pos.x, 1.15, playerBStanding.pos.z + 0.25),
      vel: vec3(0, -1.5, -16.0),
      spin: ZERO_VEC3,
      inPlay: true,
      lastTouchTeam: 'A',
      lastTouchPlayerId: 'A_tekong',
      touchedNetThisFlight: false,
      sideOnLastHit: 'A',
      isPowerShot: true,
    };
    const standingAttempt = computeHitOutcome(
      playerBStanding,
      incomingPowerBall,
      { ...createEmptyInput(25, 25), aimX: 0, aimZ: 3.5, actionPressed: true },
      'RALLY',
      state.rally,
      new SeededRng(303),
      DEFAULT_GAME_CONFIG,
    );
    expect(standingAttempt).toBeNull();

    const jumpingBlockerB: PlayerState = {
      ...playerBStanding,
      pos: vec3(0, 0.55, -0.7),
      grounded: false,
      actionState: 'jump',
    };
    const blockAttempt = computeBlockOutcome(
      jumpingBlockerB,
      { ...incomingPowerBall, pos: vec3(0, 1.72, -0.35), vel: vec3(0, -1.0, -16.0) },
      new SeededRng(304),
      DEFAULT_GAME_CONFIG,
    );
    expect(blockAttempt).toBeNull();

    const divingDefenderB: PlayerState = {
      ...playerBStanding,
      grounded: false,
      actionState: 'dive',
      diveTimerSec: 0.3,
    };
    const diveSaveAttempt = computeHitOutcome(
      divingDefenderB,
      incomingPowerBall,
      createEmptyInput(26, 26),
      'RALLY',
      state.rally,
      new SeededRng(305),
      DEFAULT_GAME_CONFIG,
    );
    expect(diveSaveAttempt).not.toBeNull();
    expect(diveSaveAttempt?.actionType).toBe('dive');
    expect(diveSaveAttempt?.superKick).toBe(false);
  });

  it('keeps well-timed corner shots in bounds and clears the net cleanly on baseline serves', () => {
    const state = createInitialSimState({ seed: 77, mode: '1v1' });
    const serverA = state.players[0] as PlayerState; // baseline at z = halfLength - 0.15
    const tossBall: BallState = {
      pos: vec3(serverA.pos.x, 1.3, serverA.pos.z - 0.35),
      vel: vec3(0, -0.5, 0),
      spin: ZERO_VEC3,
      inPlay: true,
      lastTouchTeam: null,
      lastTouchPlayerId: null,
      touchedNetThisFlight: false,
      sideOnLastHit: 'A',
      isPowerShot: false,
    };

    const cornerInput = {
      ...createEmptyInput(10, 10),
      aimX: DEFAULT_GAME_CONFIG.court.halfWidth,
      aimZ: -DEFAULT_GAME_CONFIG.court.halfLength,
      actionPressed: true,
    };

    const rng = new SeededRng(404);
    for (let i = 0; i < 20; i++) {
      const outcome = computeHitOutcome(
        serverA,
        tossBall,
        cornerInput,
        'SERVE_TOSS',
        state.rally,
        rng,
        DEFAULT_GAME_CONFIG,
      );
      expect(outcome).not.toBeNull();
      if (outcome) {
        expect(Math.abs(outcome.targetPos.x)).toBeLessThanOrEqual(
          DEFAULT_GAME_CONFIG.court.halfWidth,
        );
        expect(outcome.targetPos.z).toBeLessThan(0);
        expect(Math.abs(outcome.targetPos.z)).toBeLessThanOrEqual(
          DEFAULT_GAME_CONFIG.court.halfLength,
        );
        expect(outcome.newBallVel.y).toBeGreaterThan(5.0);
      }
    }
  });

  it('steers directional TRAP along joystick/WASD move vector within own court half', () => {
    const state = createInitialSimState({ seed: 88, mode: '1v1' });
    const playerA: PlayerState = {
      ...(state.players[0] as PlayerState),
      pos: vec3(0, 0, 3.8),
      grounded: true,
    };
    const ballNear: BallState = {
      pos: vec3(0, 1.3, 3.5),
      vel: vec3(0, -0.8, 1.2),
      spin: ZERO_VEC3,
      inPlay: true,
      lastTouchTeam: 'B',
      lastTouchPlayerId: 'B_tekong',
      touchedNetThisFlight: false,
      sideOnLastHit: 'B',
      isPowerShot: false,
    };

    const trapRight = computeHitOutcome(
      playerA,
      ballNear,
      { ...createEmptyInput(10, 10), moveX: 1, moveZ: -0.4, trapPressed: true },
      'RALLY',
      state.rally,
      new SeededRng(501),
      DEFAULT_GAME_CONFIG,
    );
    const trapLeftBack = computeHitOutcome(
      playerA,
      ballNear,
      { ...createEmptyInput(11, 11), moveX: -1, moveZ: 0.8, trapPressed: true },
      'RALLY',
      state.rally,
      new SeededRng(501),
      DEFAULT_GAME_CONFIG,
    );

    expect(trapRight).not.toBeNull();
    expect(trapLeftBack).not.toBeNull();
    expect(trapRight?.targetPos.x).toBeGreaterThan(1.2);
    expect(trapRight?.targetPos.z).toBeGreaterThan(0.5);
    expect(trapRight?.targetPos.z).toBeLessThan(playerA.pos.z);

    expect(trapLeftBack?.targetPos.x).toBeLessThan(-1.2);
    expect(trapLeftBack?.targetPos.z).toBeGreaterThan(playerA.pos.z);
    expect(trapLeftBack?.targetPos.z).toBeLessThan(DEFAULT_GAME_CONFIG.court.halfLength);
  });

  it('reaches overhead balls passing slightly above standing player head', () => {
    const state = createInitialSimState({ seed: 91, mode: '1v1' });
    const playerA: PlayerState = {
      ...(state.players[0] as PlayerState),
      pos: vec3(0, 0, 3.2),
      grounded: true,
    };
    const overheadBall: BallState = {
      pos: vec3(0.1, 2.25, 3.35),
      vel: vec3(0, -0.4, 2.5),
      spin: ZERO_VEC3,
      inPlay: true,
      lastTouchTeam: 'B',
      lastTouchPlayerId: 'B_tekong',
      touchedNetThisFlight: false,
      sideOnLastHit: 'B',
      isPowerShot: false,
    };

    const readiness = evaluateStrikeReadiness(playerA, overheadBall, DEFAULT_GAME_CONFIG);
    const hit = computeHitOutcome(
      playerA,
      overheadBall,
      { ...createEmptyInput(15, 15), aimX: 0, aimZ: 1.8, actionPressed: true },
      'RALLY',
      state.rally,
      new SeededRng(601),
      DEFAULT_GAME_CONFIG,
    );

    expect(readiness).not.toBe('none');
    expect(hit).not.toBeNull();
  });
});
