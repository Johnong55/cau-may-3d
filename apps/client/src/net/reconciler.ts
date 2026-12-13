import {
  stepSimulation,
  vec3,
  ZERO_VEC3,
  type GameConfig,
  type PlayerInput,
  type PlayerState,
  type SimState,
  type Vec3,
} from '@caumay/sim';

interface BufferedSnapshot {
  readonly serverTimeMs: number;
  readonly receivedAtMs: number;
  readonly state: SimState;
}

export interface RenderedPlayerPose {
  readonly id: string;
  readonly pos: Vec3;
  readonly facingYaw: number;
  readonly player: PlayerState;
}

export interface SampledNetRenderState {
  readonly state: SimState;
  readonly ballPos: Vec3;
  readonly players: readonly RenderedPlayerPose[];
}

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpAngleShortest(from: number, to: number, t: number): number {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return from + diff * t;
}

export class ClientNetReconciler {
  private localPlayerId = 'A_tekong';
  private latestAuthState: SimState | null = null;
  private predictedState: SimState | null = null;
  private readonly pendingInputs: PlayerInput[] = [];
  private readonly interpBuffer: BufferedSnapshot[] = [];

  private localPosError: Vec3 = ZERO_VEC3;
  private ballPosError: Vec3 = ZERO_VEC3;

  initFromSnapshot(state: SimState, localPlayerId: string, receivedAtMs: number): void {
    this.localPlayerId = localPlayerId;
    this.latestAuthState = state;
    this.predictedState = state;
    this.pendingInputs.length = 0;
    this.interpBuffer.length = 0;
    this.localPosError = ZERO_VEC3;
    this.ballPosError = ZERO_VEC3;
    this.interpBuffer.push({
      serverTimeMs: receivedAtMs,
      receivedAtMs,
      state,
    });
  }

  getLocalPlayerId(): string {
    return this.localPlayerId;
  }

  getPendingInputCount(): number {
    return this.pendingInputs.length;
  }

  getLatestAuthoritativeTick(): number {
    return this.latestAuthState?.tick ?? 0;
  }

  getLatestAuthoritativeState(): SimState | null {
    return this.latestAuthState;
  }

  recordAndPredictInput(input: PlayerInput, config: GameConfig): void {
    if (!this.predictedState) {
      return;
    }
    this.pendingInputs.push(input);
    while (this.pendingInputs.length > 120) {
      this.pendingInputs.shift();
    }
    const step = stepSimulation(this.predictedState, { [this.localPlayerId]: input }, config);
    this.predictedState = step.state;
  }

  onServerSnapshot(
    snapshotState: SimState,
    lastProcessedSeq: number,
    serverTimeMs: number,
    receivedAtMs: number,
    config: GameConfig,
  ): void {
    this.interpBuffer.push({
      serverTimeMs,
      receivedAtMs,
      state: snapshotState,
    });
    while (this.interpBuffer.length > 32) {
      this.interpBuffer.shift();
    }

    while (this.pendingInputs.length > 0 && (this.pendingInputs[0]?.seq ?? 0) <= lastProcessedSeq) {
      this.pendingInputs.shift();
    }

    const beforeLocal = this.predictedState?.players.find((p) => p.id === this.localPlayerId);
    const beforeBall = this.predictedState?.ball;

    let reconciled = snapshotState;
    for (const pending of this.pendingInputs) {
      reconciled = stepSimulation(reconciled, { [this.localPlayerId]: pending }, config).state;
    }

    const afterLocal = reconciled.players.find((p) => p.id === this.localPlayerId);
    if (beforeLocal && afterLocal) {
      const dx = beforeLocal.pos.x + this.localPosError.x - afterLocal.pos.x;
      const dy = beforeLocal.pos.y + this.localPosError.y - afterLocal.pos.y;
      const dz = beforeLocal.pos.z + this.localPosError.z - afterLocal.pos.z;
      const errDist = Math.hypot(dx, dy, dz);
      this.localPosError = errDist > 2.2 ? ZERO_VEC3 : vec3(dx, dy, dz);
    } else {
      this.localPosError = ZERO_VEC3;
    }

    if (beforeBall && snapshotState.phase === reconciled.phase) {
      const bdx = beforeBall.pos.x + this.ballPosError.x - reconciled.ball.pos.x;
      const bdy = beforeBall.pos.y + this.ballPosError.y - reconciled.ball.pos.y;
      const bdz = beforeBall.pos.z + this.ballPosError.z - reconciled.ball.pos.z;
      const bErr = Math.hypot(bdx, bdy, bdz);
      this.ballPosError = bErr > 2.5 ? ZERO_VEC3 : vec3(bdx, bdy, bdz);
    } else {
      this.ballPosError = ZERO_VEC3;
    }

    this.latestAuthState = snapshotState;
    this.predictedState = reconciled;
  }

  private sampleRemotePair(renderTimeMs: number): {
    readonly from: BufferedSnapshot;
    readonly to: BufferedSnapshot;
    readonly t: number;
  } | null {
    const n = this.interpBuffer.length;
    if (n === 0) {
      return null;
    }
    const first = this.interpBuffer[0] as BufferedSnapshot;
    const last = this.interpBuffer[n - 1] as BufferedSnapshot;
    if (n === 1 || renderTimeMs <= first.receivedAtMs) {
      return { from: first, to: first, t: 0 };
    }
    if (renderTimeMs >= last.receivedAtMs) {
      return { from: last, to: last, t: 1 };
    }
    for (let i = 0; i < n - 1; i++) {
      const s0 = this.interpBuffer[i] as BufferedSnapshot;
      const s1 = this.interpBuffer[i + 1] as BufferedSnapshot;
      if (renderTimeMs >= s0.receivedAtMs && renderTimeMs <= s1.receivedAtMs) {
        const span = Math.max(1, s1.receivedAtMs - s0.receivedAtMs);
        const t = Math.max(0, Math.min(1, (renderTimeMs - s0.receivedAtMs) / span));
        return { from: s0, to: s1, t };
      }
    }
    return { from: last, to: last, t: 1 };
  }

  sampleRenderState(
    nowMs: number,
    dtSec: number,
    config: GameConfig,
  ): SampledNetRenderState | null {
    const auth = this.latestAuthState;
    const pred = this.predictedState;
    if (!auth || !pred) {
      return null;
    }

    const decay = Math.exp(-16 * Math.max(0, dtSec));
    this.localPosError = vec3(
      this.localPosError.x * decay,
      this.localPosError.y * decay,
      this.localPosError.z * decay,
    );
    this.ballPosError = vec3(
      this.ballPosError.x * decay,
      this.ballPosError.y * decay,
      this.ballPosError.z * decay,
    );

    const renderTimeMs = nowMs - config.netcode.interpolationDelayMs;
    const remotePair = this.sampleRemotePair(renderTimeMs);

    const players: RenderedPlayerPose[] = auth.players.map((authPlayer) => {
      if (authPlayer.id === this.localPlayerId) {
        const localPred = pred.players.find((p) => p.id === this.localPlayerId) ?? authPlayer;
        return {
          id: localPred.id,
          pos: vec3(
            localPred.pos.x + this.localPosError.x,
            Math.max(0, localPred.pos.y + this.localPosError.y),
            localPred.pos.z + this.localPosError.z,
          ),
          facingYaw: localPred.facingYaw,
          player: localPred,
        };
      }

      if (remotePair) {
        const p0 = remotePair.from.state.players.find((p) => p.id === authPlayer.id) ?? authPlayer;
        const p1 = remotePair.to.state.players.find((p) => p.id === authPlayer.id) ?? p0;
        const frac = remotePair.t;
        return {
          id: p1.id,
          pos: vec3(
            lerpNum(p0.pos.x, p1.pos.x, frac),
            lerpNum(p0.pos.y, p1.pos.y, frac),
            lerpNum(p0.pos.z, p1.pos.z, frac),
          ),
          facingYaw: lerpAngleShortest(p0.facingYaw, p1.facingYaw, frac),
          player: p1,
        };
      }

      return {
        id: authPlayer.id,
        pos: authPlayer.pos,
        facingYaw: authPlayer.facingYaw,
        player: authPlayer,
      };
    });

    const ballPos = pred.ball.inPlay
      ? vec3(
          pred.ball.pos.x + this.ballPosError.x,
          Math.max(config.physics.ballRadius, pred.ball.pos.y + this.ballPosError.y),
          pred.ball.pos.z + this.ballPosError.z,
        )
      : pred.ball.pos;

    return {
      state: auth,
      ballPos,
      players,
    };
  }
}
