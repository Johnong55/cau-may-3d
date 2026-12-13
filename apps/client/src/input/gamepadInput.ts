import { clamp, createEmptyInput, type GameConfig, type PlayerInput } from '@caumay/sim';

export class GamepadInput {
  private prevAction = false;
  private prevJump = false;
  private prevDive = false;
  private aimX = 0;
  private aimZ = -3.8;
  private chargeSec = 0;

  poll(tick: number, seq: number, config: GameConfig): PlayerInput | null {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return null;
    }
    const pads = navigator.getGamepads();
    const pad = pads?.[0];
    if (!pad || !pad.connected) {
      return null;
    }

    const deadzone = 0.16;
    const rawMx = pad.axes[0] ?? 0;
    const rawMz = pad.axes[1] ?? 0;
    const moveX = Math.abs(rawMx) > deadzone ? clamp(rawMx, -1, 1) : 0;
    const moveZ = Math.abs(rawMz) > deadzone ? clamp(rawMz, -1, 1) : 0;

    const rawAx = pad.axes[2] ?? 0;
    const rawAz = pad.axes[3] ?? 0;
    const dt = config.physics.fixedDt;
    if (Math.abs(rawAx) > deadzone || Math.abs(rawAz) > deadzone) {
      this.aimX = clamp(
        this.aimX + rawAx * 6.5 * dt,
        -config.court.halfWidth - 0.3,
        config.court.halfWidth + 0.3,
      );
      this.aimZ = clamp(
        this.aimZ + rawAz * 8.0 * dt,
        -config.court.halfLength - 0.3,
        config.court.halfLength - 0.5,
      );
    }

    const actionNow = Boolean(pad.buttons[0]?.pressed || pad.buttons[7]?.pressed);
    const jumpNow = Boolean(pad.buttons[1]?.pressed || pad.buttons[2]?.pressed);
    const diveNow = Boolean(pad.buttons[4]?.pressed || pad.buttons[3]?.pressed);

    const actionPressed = actionNow && !this.prevAction;
    const actionReleased = !actionNow && this.prevAction;
    const jumpPressed = jumpNow && !this.prevJump;
    const divePressed = diveNow && !this.prevDive;

    if (actionNow) {
      this.chargeSec = Math.min(config.hitModel.chargeDurationSec, this.chargeSec + dt);
    }
    const charge = clamp(this.chargeSec / config.hitModel.chargeDurationSec, 0, 1);
    if (!actionNow) {
      this.chargeSec = 0;
    }

    this.prevAction = actionNow;
    this.prevJump = jumpNow;
    this.prevDive = diveNow;

    const hasSignal =
      Math.hypot(moveX, moveZ) > 0.05 ||
      Math.hypot(rawAx, rawAz) > deadzone ||
      actionNow ||
      actionReleased ||
      jumpPressed ||
      divePressed;

    if (!hasSignal) {
      return null;
    }

    return {
      ...createEmptyInput(tick, seq),
      moveX,
      moveZ,
      aimX: this.aimX,
      aimZ: this.aimZ,
      actionPressed,
      actionHeld: actionNow,
      actionReleased,
      actionCharge: charge,
      jumpPressed,
      divePressed,
    };
  }
}
