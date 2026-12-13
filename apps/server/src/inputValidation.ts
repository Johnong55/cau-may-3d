import { clamp, type GameConfig, type PlayerInput } from '@caumay/sim';

export type InputValidationResult =
  | { readonly ok: true; readonly input: PlayerInput }
  | { readonly ok: false; readonly reason: string };

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export function validateAndSanitizeInput(
  raw: unknown,
  lastAcceptedSeq: number,
  config: GameConfig,
): InputValidationResult {
  if (typeof raw !== 'object' || raw === null) {
    return { ok: false, reason: 'Input payload must be an object' };
  }

  const rec = raw as Record<string, unknown>;
  if (!isFiniteNumber(rec.tick) || !isFiniteNumber(rec.seq)) {
    return { ok: false, reason: 'Invalid tick or sequence number' };
  }

  const seq = Math.trunc(rec.seq);
  if (seq <= lastAcceptedSeq) {
    return { ok: false, reason: 'Stale or duplicate sequence number' };
  }

  if (
    !isFiniteNumber(rec.moveX) ||
    !isFiniteNumber(rec.moveZ) ||
    !isFiniteNumber(rec.aimX) ||
    !isFiniteNumber(rec.aimZ) ||
    !isFiniteNumber(rec.actionCharge)
  ) {
    return { ok: false, reason: 'Non-finite input numeric field' };
  }

  const maxAimX = config.court.halfWidth + config.court.freeZoneMargin;
  const maxAimZ = config.court.halfLength + config.court.freeZoneMargin;

  const input: PlayerInput = {
    tick: Math.max(0, Math.trunc(rec.tick)),
    seq,
    moveX: clamp(rec.moveX, -1, 1),
    moveZ: clamp(rec.moveZ, -1, 1),
    aimX: clamp(rec.aimX, -maxAimX, maxAimX),
    aimZ: clamp(rec.aimZ, -maxAimZ, maxAimZ),
    actionPressed: rec.actionPressed === true,
    actionHeld: rec.actionHeld === true,
    actionReleased: rec.actionReleased === true,
    actionCharge: clamp(rec.actionCharge, 0, 1),
    jumpPressed: rec.jumpPressed === true,
    divePressed: rec.divePressed === true,
    trapPressed: rec.trapPressed === true,
  };

  return { ok: true, input };
}

export class InputRateLimiter {
  private readonly timestampsMs: number[] = [];

  constructor(private readonly maxInputsPerSecond: number) {}

  allow(nowMs: number): boolean {
    const cutoff = nowMs - 1000;
    while (this.timestampsMs.length > 0 && (this.timestampsMs[0] ?? 0) <= cutoff) {
      this.timestampsMs.shift();
    }
    if (this.timestampsMs.length >= this.maxInputsPerSecond) {
      return false;
    }
    this.timestampsMs.push(nowMs);
    return true;
  }

  reset(): void {
    this.timestampsMs.length = 0;
  }
}
