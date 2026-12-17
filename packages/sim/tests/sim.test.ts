import { describe, expect, it } from 'vitest';
import {
  computeSparringBotInput,
  createEmptyInput,
  createGameConfig,
  createInitialSimState,
  DEFAULT_GAME_CONFIG,
  deserializeSimState,
  hashSimState,
  SeededRng,
  serializeSimState,
  stepSimulation,
  vec3,
  ZERO_VEC3,
  type BallState,
  type PlayerInput,
  type PlayerState,
} from '@caumay/sim';

describe('SeededRng', () => {
  it('produces identical sequences for the same seed and state snapshot', () => {
    const a = new SeededRng(123456);
    const b = new SeededRng(123456);

    for (let i = 0; i < 20; i++) {
      expect(a.nextUint32()).toBe(b.nextUint32());
    }

    const saved = a.getState();
    const restored = SeededRng.fromState(saved);
    for (let i = 0; i < 10; i++) {
      expect(a.nextFloat()).toBe(restored.nextFloat());
    }
  });

  it('produces values inside bounds and reasonable Gaussian distribution', () => {
    const rng = new SeededRng(99);
    let sum = 0;
    const n = 2000;
    for (let i = 0; i < n; i++) {
      const f = rng.nextFloat();
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThan(1);
      const r = rng.nextRange(-5, 5);
      expect(r).toBeGreaterThanOrEqual(-5);
      expect(r).toBeLessThan(5);
      sum += rng.nextGaussian(0, 1);
    }
    const mean = sum / n;
    expect(Math.abs(mean)).toBeLessThan(0.12);
  });
});

describe('GameConfig', () => {
  it('exposes official sepak takraw defaults and supports partial overrides', () => {
    expect(DEFAULT_GAME_CONFIG.court.length).toBe(13.4);
    expect(DEFAULT_GAME_CONFIG.court.width).toBe(6.1);
    expect(DEFAULT_GAME_CONFIG.court.netHeight).toBe(1.52);
    expect(DEFAULT_GAME_CONFIG.rules.pointsToWin).toBe(21);
    expect(DEFAULT_GAME_CONFIG.rules.pointCap).toBe(25);

    const custom = createGameConfig({
      court: { netHeight: DEFAULT_GAME_CONFIG.court.altNetHeight },
      rules: { allowConsecutiveSamePlayer: false },
    });
    expect(custom.court.netHeight).toBe(1.42);
    expect(custom.court.length).toBe(13.4);
    expect(custom.rules.allowConsecutiveSamePlayer).toBe(false);
    expect(custom.rules.pointsToWin).toBe(21);
  });
});

describe('Simulation skeleton', () => {
  it('spawns correct player counts on valid team halves for 1v1, 2v2, and 3v3', () => {
    const s1 = createInitialSimState({ seed: 1, mode: '1v1' });
    const s2 = createInitialSimState({ seed: 1, mode: '2v2' });
    const s3 = createInitialSimState({ seed: 1, mode: '3v3' });

    expect(s1.players).toHaveLength(2);
    expect(s2.players).toHaveLength(4);
    expect(s3.players).toHaveLength(6);

    for (const p of s3.players) {
      if (p.team === 'A') {
        expect(p.pos.z).toBeGreaterThan(0);
      } else {
        expect(p.pos.z).toBeLessThan(0);
      }
    }
  });

  it('steps deterministically across independent runs and round-trips serialization', () => {
    let runA = createInitialSimState({ seed: 4242, mode: '3v3' });
    let runB = createInitialSimState({ seed: 4242, mode: '3v3' });

    for (let tick = 1; tick <= 300; tick++) {
      const inputs: Record<string, PlayerInput> = {
        A_tekong: {
          ...createEmptyInput(tick, tick),
          moveX: tick < 120 ? 1 : -0.5,
          moveZ: -0.7,
          jumpPressed: tick === 45,
        },
        B_striker: {
          ...createEmptyInput(tick, tick),
          moveX: -0.4,
          moveZ: 0.6,
        },
      };

      runA = stepSimulation(runA, inputs).state;
      runB = stepSimulation(runB, inputs).state;

      if (tick === 150) {
        const serialized = serializeSimState(runA);
        const restored = deserializeSimState(serialized);
        expect(hashSimState(restored)).toBe(hashSimState(runA));
        runA = restored;
      }
    }

    expect(hashSimState(runA)).toBe(hashSimState(runB));
    expect(runA.tick).toBe(300);

    const movedPlayer = runA.players.find((p) => p.id === 'A_tekong');
    expect(movedPlayer).toBeDefined();
    expect(movedPlayer?.pos.z).toBeGreaterThan(0);
  });

  it('diverges when seed or inputs differ', () => {
    const base = createInitialSimState({ seed: 100, mode: '1v1' });
    const diffSeed = createInitialSimState({ seed: 101, mode: '1v1' });

    const r1 = stepSimulation(base, {}).state;
    const r2 = stepSimulation(diffSeed, {}).state;
    expect(hashSimState(r1)).not.toBe(hashSimState(r2));

    const r3 = stepSimulation(base, {
      A_tekong: { ...createEmptyInput(1, 1), moveX: 1 },
    }).state;
    expect(hashSimState(r1)).not.toBe(hashSimState(r3));
  });

  it('plays a deterministic 1v1 bot rally with serve toss, kick, and scoring', () => {
    let run1 = createInitialSimState({ seed: 777, mode: '1v1' });
    let run2 = createInitialSimState({ seed: 777, mode: '1v1' });
    let sawServeToss = false;
    let sawBallHit = false;
    let sawPoint = false;

    for (let i = 0; i < 600; i++) {
      const inputs1: Record<string, PlayerInput> = {
        A_tekong: computeSparringBotInput(run1, 'A_tekong'),
        B_tekong: computeSparringBotInput(run1, 'B_tekong'),
      };
      const inputs2: Record<string, PlayerInput> = {
        A_tekong: computeSparringBotInput(run2, 'A_tekong'),
        B_tekong: computeSparringBotInput(run2, 'B_tekong'),
      };

      const res1 = stepSimulation(run1, inputs1);
      const res2 = stepSimulation(run2, inputs2);
      run1 = res1.state;
      run2 = res2.state;

      for (const ev of res1.events) {
        if (ev.type === 'SERVE_TOSSED') sawServeToss = true;
        if (ev.type === 'BALL_HIT') sawBallHit = true;
        if (ev.type === 'POINT_SCORED') sawPoint = true;
      }
    }

    expect(hashSimState(run1)).toBe(hashSimState(run2));
    expect(sawServeToss).toBe(true);
    expect(sawBallHit).toBe(true);
    expect(sawPoint || run1.phase === 'RALLY').toBe(true);
  });

  it('prevents double-touch when holding/releasing click or rapidly clicking on an outgoing shot, while keeping self-sets legal', () => {
    const base = createInitialSimState({ seed: 912, mode: '1v1' });
    const playerA = base.players[0] as PlayerState;
    const incomingBall: BallState = {
      pos: vec3(playerA.pos.x, 1.15, playerA.pos.z - 0.25),
      vel: vec3(0, -0.4, 2.0),
      spin: ZERO_VEC3,
      inPlay: true,
      lastTouchTeam: 'B',
      lastTouchPlayerId: 'B_tekong',
      touchedNetThisFlight: false,
      sideOnLastHit: 'B',
      isPowerShot: false,
    };

    let simState = {
      ...base,
      phase: 'RALLY' as const,
      ball: incomingBall,
    };

    // Frame 1: hold click while charging (actionPressed=true, actionHeld=true) -> must NOT hit yet
    const s1 = stepSimulation(
      simState,
      {
        A_tekong: {
          ...createEmptyInput(1, 1),
          aimX: 0.4,
          aimZ: -4.2,
          actionPressed: true,
          actionHeld: true,
          actionCharge: 0.2,
        },
      },
      DEFAULT_GAME_CONFIG,
    );
    expect(s1.events.filter((e) => e.type === 'BALL_HIT')).toHaveLength(0);
    simState = s1.state;

    // Frame 2: release click inside Green Zone -> fires ONCE (touchCount === 1)
    const s2 = stepSimulation(
      simState,
      {
        A_tekong: {
          ...createEmptyInput(2, 2),
          aimX: 0.4,
          aimZ: -4.2,
          actionReleased: true,
          actionHeld: false,
          actionCharge: 0.8,
        },
      },
      DEFAULT_GAME_CONFIG,
    );
    const hits2 = s2.events.filter((e) => e.type === 'BALL_HIT');
    expect(hits2).toHaveLength(1);
    expect(s2.state.rally.touchCount).toBe(1);
    expect(s2.state.ball.isPowerShot).toBe(true);
    simState = s2.state;

    // Even if hitCooldown were somehow bypassed on rapid 2nd click while ball leaves toward opponent,
    // isOwnFastOutgoing blocks an accidental 2nd touch
    const forcedRapidSecondClick = stepSimulation(
      {
        ...simState,
        players: simState.players.map((p) =>
          p.id === 'A_tekong' ? { ...p, hitCooldownTicks: 0 } : p,
        ),
      },
      {
        A_tekong: {
          ...createEmptyInput(3, 3),
          aimX: 0.4,
          aimZ: -4.2,
          actionPressed: true,
          actionHeld: false,
          actionCharge: 0.1,
        },
      },
      DEFAULT_GAME_CONFIG,
    );
    expect(forcedRapidSecondClick.events.filter((e) => e.type === 'BALL_HIT')).toHaveLength(0);
    expect(forcedRapidSecondClick.state.rally.touchCount).toBe(1);
  });

  it('produces varied low and high serve tosses and supports jump volley serves during SERVE_TOSS', () => {
    let sawLow = false;
    let sawHigh = false;
    for (let seed = 1; seed <= 30; seed++) {
      const s0 = createInitialSimState({ seed, mode: '1v1' });
      const tossed = stepSimulation(
        s0,
        { A_tekong: { ...createEmptyInput(1, 1), actionPressed: true, actionHeld: false } },
        DEFAULT_GAME_CONFIG,
      );
      const ev = tossed.events.find((e) => e.type === 'SERVE_TOSSED');
      if (ev && ev.type === 'SERVE_TOSSED') {
        if (ev.highToss) {
          sawHigh = true;
          expect(tossed.state.ball.vel.y).toBeGreaterThanOrEqual(5.2);
        } else {
          sawLow = true;
          expect(tossed.state.ball.vel.y).toBeLessThan(4.6);
        }
      }
      if (sawLow && sawHigh) break;
    }
    expect(sawLow).toBe(true);
    expect(sawHigh).toBe(true);

    // Jump volley serve while airborne during SERVE_TOSS triggers bicycle/roll spike pose
    const base = createInitialSimState({ seed: 404, mode: '1v1' });
    const serverA = base.players[0] as PlayerState;
    const airServer: PlayerState = {
      ...serverA,
      pos: vec3(serverA.pos.x, 0.72, serverA.pos.z - 0.15),
      vel: vec3(0, 0.5, 0),
      grounded: false,
      actionState: 'jump',
    };
    const highBall: BallState = {
      pos: vec3(airServer.pos.x, 1.95, airServer.pos.z - 0.22),
      vel: vec3(0, -0.4, 0),
      spin: ZERO_VEC3,
      inPlay: true,
      lastTouchTeam: null,
      lastTouchPlayerId: null,
      touchedNetThisFlight: false,
      sideOnLastHit: 'A',
      isPowerShot: false,
    };
    const serveVolley = stepSimulation(
      {
        ...base,
        phase: 'SERVE_TOSS',
        players: [airServer, base.players[1] as PlayerState],
        ball: highBall,
        rally: { ...base.rally, serveTossPlayerId: 'A_tekong' },
      },
      {
        A_tekong: {
          ...createEmptyInput(10, 10),
          aimX: 0.8,
          aimZ: -4.5,
          actionReleased: true,
          actionHeld: false,
          actionCharge: 0.8,
        },
      },
      DEFAULT_GAME_CONFIG,
    );
    const hitEv = serveVolley.events.find((e) => e.type === 'BALL_HIT');
    expect(hitEv).toBeDefined();
    if (hitEv && hitEv.type === 'BALL_HIT') {
      expect(hitEv.actionType).toBe('serve');
      expect(hitEv.superKick).toBe(true);
    }
    const afterA = serveVolley.state.players.find((p) => p.id === 'A_tekong');
    expect(afterA?.actionState === 'spike_bicycle' || afterA?.actionState === 'spike_roll').toBe(
      true,
    );
  });

  it('clears ignoreNextRelease when actionHeld drops without a release packet so iOS serve kicks work', () => {
    let state = createInitialSimState({ seed: 222, mode: '1v1' });

    // Tick 1: touchstart holds action to toss serve (sets ignoreNextRelease = true)
    state = stepSimulation(
      state,
      {
        A_tekong: { ...createEmptyInput(1, 1), actionPressed: true, actionHeld: true },
      },
      DEFAULT_GAME_CONFIG,
    ).state;
    expect(state.phase).toBe('SERVE_TOSS');
    expect(state.players[0]?.ignoreNextRelease).toBe(true);

    // Simulate iOS dropping pointerup so actionHeld becomes false without actionReleased=true
    for (let t = 2; t <= 16; t++) {
      state = stepSimulation(
        state,
        { A_tekong: { ...createEmptyInput(t, t), actionHeld: false } },
        DEFAULT_GAME_CONFIG,
      ).state;
    }
    expect(state.players[0]?.ignoreNextRelease).toBe(false);

    // User taps again to kick the tossed ball -> must connect and transition to RALLY!
    const kickStep = stepSimulation(
      state,
      {
        A_tekong: {
          ...createEmptyInput(17, 17),
          aimX: 0,
          aimZ: -3.5,
          actionPressed: true,
          actionHeld: true,
        },
      },
      DEFAULT_GAME_CONFIG,
    );
    const hitDuringHeldOrRelease = kickStep.events.some((e) => e.type === 'BALL_HIT')
      ? kickStep
      : stepSimulation(
          kickStep.state,
          {
            A_tekong: {
              ...createEmptyInput(18, 18),
              aimX: 0,
              aimZ: -3.5,
              actionReleased: true,
              actionHeld: false,
            },
          },
          DEFAULT_GAME_CONFIG,
        );

    expect(hitDuringHeldOrRelease.events.some((e) => e.type === 'BALL_HIT')).toBe(true);
    expect(hitDuringHeldOrRelease.state.phase).toBe('RALLY');
  });

  it('rotates 3v3 and 2v2 roles clockwise on serve-turn changes so players cycle to net attack', () => {
    const scoreOneOutPoint = (
      initState: ReturnType<typeof createInitialSimState>,
    ): ReturnType<typeof createInitialSimState> => {
      let s = {
        ...initState,
        phase: 'RALLY' as const,
        ball: {
          ...initState.ball,
          pos: vec3(10, 0.04, -2),
          vel: vec3(0, -4, 0),
          inPlay: true,
          lastTouchTeam: 'B' as const,
        },
      };
      for (let i = 0; i < 120; i++) {
        s = stepSimulation(s, {}, DEFAULT_GAME_CONFIG).state;
        if (s.phase === 'PRE_SERVE') {
          break;
        }
      }
      return s;
    };

    let s3 = createInitialSimState({ seed: 55, mode: '3v3' });
    expect(s3.players.find((p) => p.id === 'A_tekong')?.role).toBe('tekong');

    // Score 3 points so Team A's 3-serve turn ends and servingTeam flips to B -> triggers rotation
    s3 = scoreOneOutPoint(s3);
    expect(s3.players.find((p) => p.id === 'A_tekong')?.role).toBe('tekong');
    s3 = scoreOneOutPoint(s3);
    s3 = scoreOneOutPoint(s3);

    expect(s3.score.servingTeam).toBe('B');
    expect(s3.players.find((p) => p.id === 'A_tekong')?.role).toBe('striker');
    expect(s3.players.find((p) => p.id === 'A_tekong')?.pos.z).toBeCloseTo(2.0, 2);
    expect(s3.players.find((p) => p.id === 'A_striker')?.role).toBe('feeder');
    expect(s3.players.find((p) => p.id === 'A_feeder')?.role).toBe('tekong');
    expect(s3.players.find((p) => p.id === 'A_feeder')?.pos.z).toBeCloseTo(6.55, 2);

    // 2v2 swaps tekong <-> striker on serve turn change
    let s2 = createInitialSimState({ seed: 56, mode: '2v2' });
    s2 = scoreOneOutPoint(scoreOneOutPoint(scoreOneOutPoint(s2)));
    expect(s2.players.find((p) => p.id === 'A_tekong')?.role).toBe('striker');
    expect(s2.players.find((p) => p.id === 'A_striker')?.role).toBe('tekong');
  });
});
