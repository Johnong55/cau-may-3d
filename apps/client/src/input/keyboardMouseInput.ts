import * as THREE from 'three';
import {
  clamp,
  computeOscillatingCharge,
  createEmptyInput,
  type GameConfig,
  type PlayerInput,
  type TeamId,
} from '@caumay/sim';

export class KeyboardMouseInput {
  private readonly keysDown = new Set<string>();
  private readonly raycaster = new THREE.Raycaster();
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly ndcPointer = new THREE.Vector2(0, 0);
  private readonly hitPoint = new THREE.Vector3();

  private aimX = 0;
  private aimZ = -3.8;
  private actionHeld = false;
  private actionPressedPending = false;
  private actionReleasedPending = false;
  private jumpPressedPending = false;
  private divePressedPending = false;
  private trapPressedPending = false;
  private chargeElapsedSec = 0;
  private localTeam: TeamId = 'A';

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly camera: THREE.Camera,
    private readonly config: GameConfig,
    private readonly onToggleDebug: () => void,
    private readonly onToggleMute?: () => void,
    private readonly onToggleCamera?: () => void,
    private readonly onZoomCamera?: (delta: number) => void,
  ) {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    canvas.addEventListener('pointermove', this.handlePointerMove);
    canvas.addEventListener('pointerdown', this.handlePointerDown);
    canvas.addEventListener('contextmenu', this.handleContextMenu);
    canvas.addEventListener('wheel', this.handleWheel, { passive: false });
    window.addEventListener('pointerup', this.handlePointerUp);
  }

  setLocalTeam(team: TeamId): void {
    this.localTeam = team;
    this.aimZ = team === 'A' ? -3.8 : 3.8;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    this.canvas.removeEventListener('pointermove', this.handlePointerMove);
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvas.removeEventListener('contextmenu', this.handleContextMenu);
    this.canvas.removeEventListener('wheel', this.handleWheel);
    window.removeEventListener('pointerup', this.handlePointerUp);
  }

  private readonly handleBlur = (): void => {
    this.keysDown.clear();
    this.actionHeld = false;
    this.chargeElapsedSec = 0;
  };

  private readonly handleKeyDown = (ev: KeyboardEvent): void => {
    if (ev.target instanceof HTMLInputElement || ev.target instanceof HTMLTextAreaElement) {
      return;
    }
    if (ev.code === 'F3') {
      ev.preventDefault();
      this.onToggleDebug();
      return;
    }
    if (ev.code === 'KeyM' && !ev.repeat) {
      this.onToggleMute?.();
      return;
    }
    if (ev.code === 'KeyV' && !ev.repeat) {
      this.onToggleCamera?.();
      return;
    }

    this.keysDown.add(ev.code);

    if (ev.repeat) {
      return;
    }

    if (ev.code === 'Space') {
      ev.preventDefault();
      this.jumpPressedPending = true;
    } else if (ev.code === 'KeyE') {
      this.divePressedPending = true;
    } else if (ev.code === 'ShiftLeft' || ev.code === 'ShiftRight') {
      this.trapPressedPending = true;
    }
  };

  private readonly handleKeyUp = (ev: KeyboardEvent): void => {
    this.keysDown.delete(ev.code);
  };

  private readonly handlePointerMove = (ev: PointerEvent): void => {
    if (ev.pointerType === 'touch') {
      return;
    }
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return;
    }
    this.ndcPointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    this.ndcPointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.ndcPointer, this.camera);
    const maxX = this.config.court.halfWidth - 0.14;
    const maxZ = this.config.court.halfLength - 0.14;
    const hit = this.raycaster.ray.intersectPlane(this.groundPlane, this.hitPoint);
    const teamSign = this.localTeam === 'A' ? 1 : -1;
    if (hit && this.raycaster.ray.direction.y < -0.02) {
      this.aimX = clamp(hit.x, -maxX, maxX);
      // Full-court aim: own half (+teamSign*Z) = self-set / pass, opponent half = attack
      this.aimZ = clamp(hit.z, -maxZ, maxZ);
    } else if (this.raycaster.ray.direction.z * teamSign < -0.05) {
      // Horizon fallback for FPS POV when cursor points at or above the net/horizon
      const dir = this.raycaster.ray.direction;
      const origin = this.raycaster.ray.origin;
      const targetPlaneZ = -teamSign * maxZ;
      const t = (targetPlaneZ - origin.z) / dir.z;
      if (t > 0) {
        this.aimX = clamp(origin.x + dir.x * t, -maxX, maxX);
        this.aimZ = targetPlaneZ;
      }
    }
  };

  private readonly handleContextMenu = (ev: MouseEvent): void => {
    ev.preventDefault();
  };

  private readonly handleWheel = (ev: WheelEvent): void => {
    if (!this.onZoomCamera || ev.deltaY === 0) {
      return;
    }
    ev.preventDefault();
    const step = clamp(ev.deltaY * 0.0009, -0.18, 0.18);
    this.onZoomCamera(step);
  };

  private readonly handlePointerDown = (ev: PointerEvent): void => {
    if (ev.pointerType === 'touch') {
      return;
    }
    if (ev.button === 2) {
      ev.preventDefault();
      this.handlePointerMove(ev);
      this.trapPressedPending = true;
      return;
    }
    if (ev.button !== 0) {
      return;
    }
    this.handlePointerMove(ev);
    this.beginAction();
  };

  private readonly handlePointerUp = (ev: PointerEvent): void => {
    if (ev.pointerType === 'touch') {
      return;
    }
    if (ev.button !== 0) {
      return;
    }
    this.endAction();
  };

  private beginAction(): void {
    if (!this.actionHeld) {
      this.actionHeld = true;
      this.actionPressedPending = true;
      this.chargeElapsedSec = 0;
    }
  }

  private endAction(): void {
    if (this.actionHeld) {
      this.actionHeld = false;
      this.actionReleasedPending = true;
    }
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
    const teamSign = this.localTeam === 'A' ? 1 : -1;
    return {
      x: this.aimX,
      z: this.aimZ,
      charge,
      isOwnHalf: this.aimZ * teamSign > 0.15,
      charging: this.actionHeld,
    };
  }

  consumeFrameInput(tick: number, seq: number): PlayerInput {
    const dt = this.config.physics.fixedDt;
    if (this.actionHeld) {
      this.chargeElapsedSec += dt;
    }

    const left = this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft') ? 1 : 0;
    const right = this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight') ? 1 : 0;
    const up = this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp') ? 1 : 0;
    const down = this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown') ? 1 : 0;

    const charge =
      this.actionHeld || this.actionReleasedPending
        ? computeOscillatingCharge(this.chargeElapsedSec, this.config.hitModel.powerBarSweepSec)
        : 0;
    const teamSign = this.localTeam === 'A' ? 1 : -1;
    const rawMoveX = right - left;
    const rawMoveZ = down - up;
    const input: PlayerInput = {
      ...createEmptyInput(tick, seq),
      moveX: rawMoveX * teamSign,
      moveZ: rawMoveZ * teamSign,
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
