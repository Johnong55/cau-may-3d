import { describe, expect, it } from 'vitest';
import {
  computeInterceptPlan,
  computeRoleZonePenalty,
  createGameConfig,
  createInitialSimState,
  DEFAULT_GAME_CONFIG,
  evaluateTeamCoordination,
  hashSimState,
  predictBallTrajectory,
  RuleBasedBotPolicy,
  runHeadlessBenchmark,
  stepBallPhysics,
  stepSimulation,
  vec3,
  ZERO_VEC3,
  type BallState,
  type PlayerInput,
  type PlayerState,
} from '@caumay/sim';

describe('Bot AI Layer 2: Trajectory Prediction & Reachability', () => {
  it('matches stepBallPhysics landing within 0.08m and detects net hits', () => {
    const startPos = vec3(-1.1, 1.4, 3.8);
    const startVel = vec3(0.8, 5.2, -5.6);
    const startSpin = vec3(5, 0, -2);

    const pred = predictBallTrajectory(startPos, startVel, startSpin, DEFAULT_GAME_CONFIG, 240, 1);

    let ball: BallState = {
      pos: startPos,
      vel: startVel,
      spin: startSpin,
      inPlay: true,
      lastTouchTeam: 'A',
      lastTouchPlayerId: 'A_tekong',
      touchedNetThisFlight: false,
      sideOnLastHit: 'A',
      isPowerShot: false,
    };

    let ground = vec3(0, 0, 0);
    let netHit = false;
    for (let i = 0; i < 240; i++) {
      const res = stepBallPhysics(ball, DEFAULT_GAME_CONFIG);
      ball = res.ball;
      if (res.hitNet) netHit = true;
      if (res.hitGround && res.groundPos) {
        ground = res.groundPos;
        break;
      }
    }

    expect(pred.hitsNet).toBe(netHit);
    expect(Math.hypot(pred.landingPos.x - ground.x, pred.landingPos.z - ground.z)).toBeLessThan(
      0.08,
    );

    // Net hit test
    const intoNet = predictBallTrajectory(
      vec3(0, 1.15, 0.3),
      vec3(0, 0, -18),
      ZERO_VEC3,
      DEFAULT_GAME_CONFIG,
      60,
      1,
    );
    expect(intoNet.hitsNet).toBe(true);
    expect(intoNet.landingPos.z).toBeGreaterThan(0);
  });

  it('classifies standing, jump, dive, and unreachable intercept plans accurately', () => {
    const state = createInitialSimState({ seed: 1, mode: '1v1' });
    const playerA = state.players[0] as PlayerState; // at (0, 0, 4.25)

    // Standing reachable ball coming straight to playerA
    const easyBallPred = predictBallTrajectory(
      vec3(0, 1.6, 1.0),
      vec3(0, 3.2, 3.8),
      ZERO_VEC3,
      DEFAULT_GAME_CONFIG,
      180,
      1,
    );
    const easyPlan = computeInterceptPlan(playerA, easyBallPred, DEFAULT_GAME_CONFIG, 0.8);
    expect(easyPlan.reachable).toBe(true);
    expect(easyPlan.needsDive).toBe(false);

    // Unreachable far corner fast drop
    const farPred = predictBallTrajectory(
      vec3(2.9, 0.6, 0.4),
      vec3(0, -1.5, 1.2),
      ZERO_VEC3,
      DEFAULT_GAME_CONFIG,
      60,
      1,
    );
    const farPlan = computeInterceptPlan(playerA, farPred, DEFAULT_GAME_CONFIG, 0.5);
    expect(farPlan.reachable).toBe(false);
  });
});

describe('Bot AI Layer 3: Team Coordination', () => {
  it('assigns exactly one "mine" caller in 3v3 and separates off-ball teammates', () => {
    const state = createInitialSimState({ seed: 10, mode: '3v3' });
    const pred = predictBallTrajectory(
      vec3(-1.2, 1.8, -1.0),
      vec3(0.4, 3.5, 4.8),
      ZERO_VEC3,
      DEFAULT_GAME_CONFIG,
      180,
      2,
    );

    const coord = evaluateTeamCoordination(
      { ...state, phase: 'RALLY' },
      'A',
      pred,
      DEFAULT_GAME_CONFIG,
      0.8,
      { x: 0, z: 0 },
    );

    expect(coord.callerId).not.toBeNull();
    expect(coord.callerId?.startsWith('A_')).toBe(true);

    const coverA = coord.coverPositions.A_tekong;
    const coverB = coord.coverPositions.A_feeder;
    const coverC = coord.coverPositions.A_striker;
    expect(coverA).toBeDefined();
    expect(coverB).toBeDefined();
    expect(coverC).toBeDefined();
    if (coverA && coverB && coverC) {
      expect(Math.hypot(coverA.x - coverB.x, coverA.z - coverB.z)).toBeGreaterThan(1.0);
      expect(Math.hypot(coverB.x - coverC.x, coverB.z - coverC.z)).toBeGreaterThan(1.0);
    }
  });

  it('enforces 3v3 role zones (tekong backcourt, feeder front-left, striker front-right)', () => {
    // Deep backcourt favors tekong, penalizes feeder/striker
    expect(computeRoleZonePenalty('tekong', 'A', vec3(0, 0.6, 4.6), 0, false)).toBeLessThan(0);
    expect(computeRoleZonePenalty('feeder', 'A', vec3(0, 0.6, 4.6), 0, false)).toBeGreaterThan(1);
    expect(computeRoleZonePenalty('striker', 'A', vec3(0, 0.6, 4.6), 0, false)).toBeGreaterThan(1);

    // Front-left favors feeder (especially touch 2)
    expect(computeRoleZonePenalty('feeder', 'A', vec3(-1.5, 1.4, 1.8), 1, true)).toBeLessThan(
      computeRoleZonePenalty('striker', 'A', vec3(-1.5, 1.4, 1.8), 1, true),
    );

    // Front-right favors striker (especially touch 3)
    expect(computeRoleZonePenalty('striker', 'A', vec3(1.5, 1.6, 1.4), 2, true)).toBeLessThan(
      computeRoleZonePenalty('feeder', 'A', vec3(1.5, 1.6, 1.4), 2, true),
    );
  });
});

describe('RuleBasedBotPolicy determinism, legality & ladder', () => {
  it('produces finite legal PlayerInputs and bit-identical deterministic matches', () => {
    const runMatch = (): string => {
      const botA = new RuleBasedBotPolicy('hard', 555);
      const botB = new RuleBasedBotPolicy('medium', 666);
      let state = createInitialSimState({ seed: 1234, mode: '2v2' });

      for (let t = 0; t < 400; t++) {
        const inputs: Record<string, PlayerInput> = {};
        for (const p of state.players) {
          const inp =
            p.team === 'A'
              ? botA.computeInput(state, p.id, DEFAULT_GAME_CONFIG)
              : botB.computeInput(state, p.id, DEFAULT_GAME_CONFIG);
          expect(Number.isFinite(inp.moveX)).toBe(true);
          expect(Number.isFinite(inp.moveZ)).toBe(true);
          expect(Math.hypot(inp.moveX, inp.moveZ)).toBeLessThanOrEqual(1.0001);
          expect(inp.actionCharge).toBeGreaterThanOrEqual(0);
          expect(inp.actionCharge).toBeLessThanOrEqual(1);
          inputs[p.id] = inp;
        }
        state = stepSimulation(state, inputs, DEFAULT_GAME_CONFIG).state;
      }

      return hashSimState(state);
    };

    expect(runMatch()).toBe(runMatch());
  });

  it('shows Pro bots clearly outperforming Easy bots with multi-hit rallies', () => {
    const quickCfg = createGameConfig({
      rules: { pointsToWin: 11, pointCap: 15, deuceThreshold: 10, bestOfSets: 1 },
    });

    const report = runHeadlessBenchmark({
      matches: 30,
      mode: '1v1',
      difficultyA: 'pro',
      difficultyB: 'easy',
      baseSeed: 5000,
      config: quickCfg,
    });

    expect(report.winRateA).toBeGreaterThan(0.65);
    expect(report.avgRallyHits).toBeGreaterThan(1.5);
  }, 15_000);
});
