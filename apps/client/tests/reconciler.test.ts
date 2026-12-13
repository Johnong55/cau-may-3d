import { describe, expect, it } from 'vitest';
import {
  createEmptyInput,
  createInitialSimState,
  DEFAULT_GAME_CONFIG,
  stepSimulation,
} from '@caumay/sim';
import { ClientNetReconciler } from '../src/net/reconciler.js';

describe('ClientNetReconciler', () => {
  it('predicts local movement immediately and reconciles cleanly against authoritative snapshots', () => {
    const reconciler = new ClientNetReconciler();
    const s0 = createInitialSimState({ seed: 101, mode: '1v1' });
    reconciler.initFromSnapshot(s0, 'A_tekong', 1000);

    // Move local player forward (-Z) for 5 unacknowledged frames
    for (let i = 1; i <= 5; i++) {
      reconciler.recordAndPredictInput(
        {
          ...createEmptyInput(i, i),
          moveX: 0.4,
          moveZ: -1.0,
        },
        DEFAULT_GAME_CONFIG,
      );
    }
    expect(reconciler.getPendingInputCount()).toBe(5);

    const predSample = reconciler.sampleRenderState(1080, 0.016, DEFAULT_GAME_CONFIG);
    const localBefore = predSample?.players.find((p) => p.id === 'A_tekong');
    const startZ = s0.players[0]?.pos.z ?? 0;
    expect(localBefore?.pos.z ?? 99).toBeLessThan(startZ);

    // Authoritative server processes seq 1..3 and sends snapshot
    let auth = s0;
    for (let i = 1; i <= 3; i++) {
      auth = stepSimulation(
        auth,
        {
          A_tekong: {
            ...createEmptyInput(i, i),
            moveX: 0.4,
            moveZ: -1.0,
          },
        },
        DEFAULT_GAME_CONFIG,
      ).state;
    }

    reconciler.onServerSnapshot(auth, 3, 1050, 1090, DEFAULT_GAME_CONFIG);
    expect(reconciler.getPendingInputCount()).toBe(2); // only seq 4 and 5 remain
    expect(reconciler.getLatestAuthoritativeTick()).toBe(3);

    const afterSample = reconciler.sampleRenderState(1095, 0.016, DEFAULT_GAME_CONFIG);
    const localAfter = afterSample?.players.find((p) => p.id === 'A_tekong');
    expect(Number.isFinite(localAfter?.pos.x)).toBe(true);
    expect(Number.isFinite(localAfter?.pos.z)).toBe(true);
    expect(Math.abs((localAfter?.pos.z ?? 0) - (localBefore?.pos.z ?? 0))).toBeLessThan(0.2);
  });

  it('interpolates remote players smoothly across the ~100ms interpolation buffer', () => {
    const reconciler = new ClientNetReconciler();
    const s0 = createInitialSimState({ seed: 202, mode: '1v1' });
    reconciler.initFromSnapshot(s0, 'A_tekong', 1000);

    const movedB = stepSimulation(
      s0,
      { B_tekong: { ...createEmptyInput(1, 1), moveX: 1, moveZ: 0.5 } },
      DEFAULT_GAME_CONFIG,
    ).state;
    const movedBMore = stepSimulation(
      movedB,
      { B_tekong: { ...createEmptyInput(2, 2), moveX: 1, moveZ: 0.5 } },
      DEFAULT_GAME_CONFIG,
    ).state;

    reconciler.onServerSnapshot(movedB, 0, 1100, 1100, DEFAULT_GAME_CONFIG);
    reconciler.onServerSnapshot(movedBMore, 0, 1200, 1200, DEFAULT_GAME_CONFIG);

    // At nowMs = 1250 and 100ms interp delay, renderTime = 1150 -> halfway between 1100 and 1200
    const mid = reconciler.sampleRenderState(1250, 0.016, DEFAULT_GAME_CONFIG);
    const remoteMid = mid?.players.find((p) => p.id === 'B_tekong');
    const p1 = movedB.players.find((p) => p.id === 'B_tekong');
    const p2 = movedBMore.players.find((p) => p.id === 'B_tekong');
    expect(p1).toBeDefined();
    expect(p2).toBeDefined();
    const expectedX = ((p1?.pos.x ?? 0) + (p2?.pos.x ?? 0)) * 0.5;
    expect(remoteMid?.pos.x).toBeCloseTo(expectedX, 3);
  });
});
