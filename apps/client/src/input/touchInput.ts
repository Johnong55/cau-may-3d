import {
  computeOscillatingCharge,
  createEmptyInput,
  type GameConfig,
  type PlayerInput,
  type TeamId,
} from '@caumay/sim';
import { computeJoystickVector, computeKickStickAim } from './touchMath.js';
import type { TouchControlId, TouchHudLayout } from './touchLayoutStore.js';

export class TouchInputController {
  private readonly mobileControlsEl = document.getElementById('mobile-controls');
  private readonly joystickEl = document.getElementById('touch-joystick');
  private readonly knobEl = document.getElementById('joystick-knob');
  private readonly btnKickEl = document.getElementById('btn-kick');
  private readonly kickKnobEl = document.getElementById('kick-knob');
  private readonly btnJumpEl = document.getElementById('btn-jump');
  private readonly btnDiveEl = document.getElementById('btn-dive');
  private readonly btnTrapEl = document.getElementById('btn-trap');
  private readonly rotateOverlayEl = document.getElementById('rotate-overlay');
  private readonly rotateDismissEl = document.getElementById('rotate-dismiss-btn');
  private readonly legendEl = document.querySelector('.controls-legend');

  private touchUiActive = false;
  private portraitDismissed = false;

  private joyPointerId: number | null = null;
  private joyOriginX = 0;
  private joyOriginY = 0;
  private joyRadius = 44;
  private moveX = 0;
  private moveZ = 0;

  private kickPointerId: number | null = null;
  private kickOriginX = 0;
  private kickOriginY = 0;
  private kickRadius = 36;
  private aimX = 0;
  private aimZ = -3.6;
  private isKickAiming = false;
  private isOwnHalfAim = false;

  private actionHeld = false;
  private actionPressedPending = false;
  private actionReleasedPending = false;
  private jumpPressedPending = false;
  private divePressedPending = false;
  private trapPressedPending = false;
  private chargeElapsedSec = 0;
  private localTeam: TeamId = 'A';
  private editMode = false;

  constructor(private readonly config: GameConfig) {
    const isTouchDevice =
      (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) ||
      (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0);

    if (isTouchDevice) {
      this.activateTouchUi();
    }

    window.addEventListener('pointerdown', this.handleGlobalPointerDown, { passive: true });
    window.addEventListener('resize', this.updateOrientationPrompt);

    this.rotateDismissEl?.addEventListener('click', () => {
      this.portraitDismissed = true;
      this.rotateOverlayEl?.classList.add('hidden');
    });

    this.joystickEl?.addEventListener('pointerdown', this.onJoyDown);
    this.joystickEl?.addEventListener('lostpointercapture', this.onGlobalPointerUp);
    this.joystickEl?.addEventListener('touchstart', this.preventTouchDefault, { passive: false });
    window.addEventListener('pointermove', this.onGlobalPointerMove);
    window.addEventListener('pointerup', this.onGlobalPointerUp);
    window.addEventListener('pointercancel', this.onGlobalPointerUp);

    this.btnKickEl?.addEventListener('pointerdown', this.onKickDown);
    this.btnKickEl?.addEventListener('lostpointercapture', this.onGlobalPointerUp);
    this.btnKickEl?.addEventListener('touchstart', this.preventTouchDefault, { passive: false });
    this.btnJumpEl?.addEventListener('pointerdown', this.onJumpDown);
    this.btnJumpEl?.addEventListener('touchstart', this.preventTouchDefault, { passive: false });
    this.btnDiveEl?.addEventListener('pointerdown', this.onDiveDown);
    this.btnDiveEl?.addEventListener('touchstart', this.preventTouchDefault, { passive: false });
    this.btnTrapEl?.addEventListener('pointerdown', this.onTrapDown);
    this.btnTrapEl?.addEventListener('touchstart', this.preventTouchDefault, { passive: false });

    this.updateOrientationPrompt();
  }

  setLocalTeam(team: TeamId): void {
    this.localTeam = team;
    this.aimZ = team === 'A' ? -3.6 : 3.6;
  }

  setEditMode(enabled: boolean): void {
    this.editMode = enabled;
    if (enabled) {
      this.joyPointerId = null;
      this.kickPointerId = null;
      this.moveX = 0;
      this.moveZ = 0;
      this.actionHeld = false;
      this.isKickAiming = false;
      if (this.knobEl) {
        this.knobEl.style.transform = 'translate(0px, 0px)';
      }
      if (this.kickKnobEl) {
        this.kickKnobEl.style.transform = 'translate(0px, 0px)';
      }
      this.btnKickEl?.classList.remove('pressed', 'own-half');
      this.btnKickEl?.style.setProperty('--charge', '0');
    }
  }

  applyHudLayout(layout: TouchHudLayout): void {
    const entries: ReadonlyArray<readonly [TouchControlId, HTMLElement | null]> = [
      ['joystick', this.joystickEl],
      ['kick', this.btnKickEl],
      ['jump', this.btnJumpEl],
      ['trap', this.btnTrapEl],
      ['dive', this.btnDiveEl],
    ];
    for (const [id, el] of entries) {
      if (!el) continue;
      const item = layout[id];
      el.style.setProperty('--hud-x', `${item.dx.toFixed(0)}px`);
      el.style.setProperty('--hud-y', `${item.dy.toFixed(0)}px`);
      el.style.setProperty('--hud-scale', item.scale.toFixed(2));
    }
  }

  dispose(): void {
    window.removeEventListener('pointerdown', this.handleGlobalPointerDown);
    window.removeEventListener('resize', this.updateOrientationPrompt);
    this.joystickEl?.removeEventListener('pointerdown', this.onJoyDown);
    this.joystickEl?.removeEventListener('lostpointercapture', this.onGlobalPointerUp);
    this.joystickEl?.removeEventListener('touchstart', this.preventTouchDefault);
    window.removeEventListener('pointermove', this.onGlobalPointerMove);
    window.removeEventListener('pointerup', this.onGlobalPointerUp);
    window.removeEventListener('pointercancel', this.onGlobalPointerUp);
    this.btnKickEl?.removeEventListener('pointerdown', this.onKickDown);
    this.btnKickEl?.removeEventListener('lostpointercapture', this.onGlobalPointerUp);
    this.btnKickEl?.removeEventListener('touchstart', this.preventTouchDefault);
    this.btnJumpEl?.removeEventListener('pointerdown', this.onJumpDown);
    this.btnJumpEl?.removeEventListener('touchstart', this.preventTouchDefault);
    this.btnDiveEl?.removeEventListener('pointerdown', this.onDiveDown);
    this.btnDiveEl?.removeEventListener('touchstart', this.preventTouchDefault);
    this.btnTrapEl?.removeEventListener('pointerdown', this.onTrapDown);
    this.btnTrapEl?.removeEventListener('touchstart', this.preventTouchDefault);
  }

  private readonly preventTouchDefault = (ev: TouchEvent): void => {
    ev.preventDefault();
  };

  private activateTouchUi(): void {
    if (this.touchUiActive) {
      return;
    }
    this.touchUiActive = true;
    this.mobileControlsEl?.classList.remove('hidden');
    this.legendEl?.classList.add('hidden');
    this.updateOrientationPrompt();
  }

  private readonly handleGlobalPointerDown = (ev: PointerEvent): void => {
    if (ev.pointerType === 'touch') {
      this.activateTouchUi();
    }
  };

  private readonly updateOrientationPrompt = (): void => {
    if (!this.rotateOverlayEl) {
      return;
    }
    const isPortrait = window.innerHeight > window.innerWidth;
    const shouldShow = this.touchUiActive && isPortrait && !this.portraitDismissed;
    this.rotateOverlayEl.classList.toggle('hidden', !shouldShow);
  };

  private readonly onJoyDown = (ev: PointerEvent): void => {
    if (this.editMode) {
      return;
    }
    ev.preventDefault();
    this.activateTouchUi();
    if (this.joyPointerId !== null || !this.joystickEl) {
      return;
    }
    this.joyPointerId = ev.pointerId;
    try {
      this.joystickEl.setPointerCapture?.(ev.pointerId);
    } catch {
      // Ignore pointer capture rejection on unsupported browsers
    }
    const rect = this.joystickEl.getBoundingClientRect();
    this.joyOriginX = rect.left + rect.width * 0.5;
    this.joyOriginY = rect.top + rect.height * 0.5;
    this.joyRadius = Math.max(28, rect.width * 0.42);
    this.updateJoystick(ev.clientX, ev.clientY);
  };

  private updateJoystick(clientX: number, clientY: number): void {
    const res = computeJoystickVector(
      clientX - this.joyOriginX,
      clientY - this.joyOriginY,
      this.joyRadius,
    );
    this.moveX = res.moveX;
    this.moveZ = res.moveZ;
    if (this.knobEl) {
      this.knobEl.style.transform = `translate(${res.knobX.toFixed(1)}px, ${res.knobY.toFixed(1)}px)`;
    }
  }

  private readonly onKickDown = (ev: PointerEvent): void => {
    if (this.editMode) {
      return;
    }
    ev.preventDefault();
    this.activateTouchUi();
    if (!this.btnKickEl) {
      return;
    }
    // Self-heal stale pointer state (e.g. if iOS dropped pointerup/pointercancel)
    if (this.actionHeld && this.kickPointerId !== ev.pointerId) {
      this.actionHeld = false;
      this.kickPointerId = null;
    }
    if (!this.actionHeld) {
      this.kickPointerId = ev.pointerId;
      try {
        this.btnKickEl.setPointerCapture?.(ev.pointerId);
      } catch {
        // Ignore pointer capture rejection
      }
      const rect = this.btnKickEl.getBoundingClientRect();
      this.kickOriginX = rect.left + rect.width * 0.5;
      this.kickOriginY = rect.top + rect.height * 0.5;
      this.kickRadius = Math.max(26, rect.width * 0.4);

      this.actionHeld = true;
      this.actionPressedPending = true;
      this.chargeElapsedSec = 0;
      this.btnKickEl.classList.add('pressed');
      this.updateKickStick(ev.clientX, ev.clientY);
    }
  };

  private updateKickStick(clientX: number, clientY: number): void {
    const res = computeKickStickAim(
      clientX - this.kickOriginX,
      clientY - this.kickOriginY,
      this.kickRadius,
      this.config,
    );
    const teamSign = this.localTeam === 'A' ? 1 : -1;
    this.aimX = res.aimX * teamSign;
    this.aimZ = res.aimZ * teamSign;
    this.isKickAiming = res.isAiming;
    this.isOwnHalfAim = res.isOwnHalf;
    if (this.kickKnobEl) {
      this.kickKnobEl.style.transform = `translate(${res.knobX.toFixed(1)}px, ${res.knobY.toFixed(1)}px)`;
    }
    this.btnKickEl?.classList.toggle('own-half', res.isOwnHalf);
  }

  private readonly onJumpDown = (ev: PointerEvent): void => {
    if (this.editMode) {
      return;
    }
    ev.preventDefault();
    this.activateTouchUi();
    this.jumpPressedPending = true;
    this.btnJumpEl?.classList.add('pressed');
    window.setTimeout(() => this.btnJumpEl?.classList.remove('pressed'), 120);
  };

  private readonly onDiveDown = (ev: PointerEvent): void => {
    if (this.editMode) {
      return;
    }
    ev.preventDefault();
    this.activateTouchUi();
    this.divePressedPending = true;
    this.btnDiveEl?.classList.add('pressed');
    window.setTimeout(() => this.btnDiveEl?.classList.remove('pressed'), 120);
  };

  private readonly onTrapDown = (ev: PointerEvent): void => {
    if (this.editMode) {
      return;
    }
    ev.preventDefault();
    this.activateTouchUi();
    this.trapPressedPending = true;
    this.btnTrapEl?.classList.add('pressed');
    window.setTimeout(() => this.btnTrapEl?.classList.remove('pressed'), 120);
  };

  private readonly onGlobalPointerMove = (ev: PointerEvent): void => {
    if (this.editMode) {
      return;
    }
    if (ev.pointerId === this.joyPointerId) {
      this.updateJoystick(ev.clientX, ev.clientY);
    } else if (ev.pointerId === this.kickPointerId) {
      this.updateKickStick(ev.clientX, ev.clientY);
    }
  };

  private readonly onGlobalPointerUp = (ev: PointerEvent): void => {
    if (this.editMode) {
      return;
    }
    if (ev.pointerId === this.joyPointerId) {
      this.joyPointerId = null;
      this.moveX = 0;
      this.moveZ = 0;
      if (this.knobEl) {
        this.knobEl.style.transform = 'translate(0px, 0px)';
      }
    }
    if (ev.pointerId === this.kickPointerId) {
      this.kickPointerId = null;
      if (this.kickKnobEl) {
        this.kickKnobEl.style.transform = 'translate(0px, 0px)';
      }
      if (this.actionHeld) {
        this.actionHeld = false;
        this.actionReleasedPending = true;
        this.isKickAiming = false;
        this.btnKickEl?.classList.remove('pressed', 'own-half');
        this.btnKickEl?.style.setProperty('--charge', '0');
      }
    }
  };

  isActive(): boolean {
    return this.touchUiActive;
  }

  hasMovementOrAction(): boolean {
    return (
      Math.hypot(this.moveX, this.moveZ) > 0.05 ||
      this.actionHeld ||
      this.actionPressedPending ||
      this.actionReleasedPending ||
      this.jumpPressedPending ||
      this.divePressedPending ||
      this.trapPressedPending
    );
  }

  hasAimOverride(): boolean {
    return this.isKickAiming || this.actionHeld || this.actionReleasedPending;
  }

  getAimPreview(): {
    readonly x: number;
    readonly z: number;
    readonly charge: number;
    readonly isOwnHalf: boolean;
    readonly charging: boolean;
  } {
    const charge =
      this.actionHeld || this.actionReleasedPending
        ? computeOscillatingCharge(this.chargeElapsedSec, this.config.hitModel.powerBarSweepSec)
        : 0;
    return {
      x: this.aimX,
      z: this.aimZ,
      charge,
      isOwnHalf: this.isOwnHalfAim,
      charging: this.actionHeld,
    };
  }

  consumeFrameInput(tick: number, seq: number): PlayerInput {
    const dt = this.config.physics.fixedDt;
    if (this.actionHeld) {
      this.chargeElapsedSec += dt;
      const c = computeOscillatingCharge(
        this.chargeElapsedSec,
        this.config.hitModel.powerBarSweepSec,
      );
      this.btnKickEl?.style.setProperty('--charge', c.toFixed(2));
    }

    const charge =
      this.actionHeld || this.actionReleasedPending
        ? computeOscillatingCharge(this.chargeElapsedSec, this.config.hitModel.powerBarSweepSec)
        : 0;
    const teamSign = this.localTeam === 'A' ? 1 : -1;
    const input: PlayerInput = {
      ...createEmptyInput(tick, seq),
      moveX: this.moveX * teamSign,
      moveZ: this.moveZ * teamSign,
      aimX: this.aimX,
      aimZ: this.aimZ,
      actionPressed: this.actionPressedPending,
      actionHeld: this.actionHeld,
      actionReleased: this.actionReleasedPending,
      actionCharge: charge,
      jumpPressed: this.jumpPressedPending,
      divePressed: this.divePressedPending,
      trapPressed: this.trapPressedPending,
    };

    this.actionPressedPending = false;
    this.actionReleasedPending = false;
    this.jumpPressedPending = false;
    this.divePressedPending = false;
    this.trapPressedPending = false;

    if (!this.actionHeld) {
      this.chargeElapsedSec = 0;
    }

    return input;
  }
}
