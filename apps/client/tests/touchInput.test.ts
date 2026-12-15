import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DEFAULT_GAME_CONFIG } from '@caumay/sim';
import { KeyboardMouseInput } from '../src/input/keyboardMouseInput.js';
import {
  DEFAULT_TOUCH_HUD_LAYOUT,
  loadTouchHudLayout,
  resetTouchHudLayout,
  sanitizeControlLayout,
  saveTouchHudLayout,
  TOUCH_HUD_STORAGE_KEY,
  type StorageLike,
} from '../src/input/touchLayoutStore.js';
import {
  computeJoystickVector,
  computeKickStickAim,
  mapScreenDragToCourtAim,
} from '../src/input/touchMath.js';

describe('touchMath', () => {
  it('applies deadzone, clamps to unit circle, and scales smoothly', () => {
    const dead = computeJoystickVector(3, 2, 50, 0.12); // dist ~3.6 < 6
    expect(dead.moveX).toBe(0);
    expect(dead.moveZ).toBe(0);
    expect(dead.active).toBe(true);

    const mid = computeJoystickVector(28, 0, 50, 0.12);
    expect(mid.moveX).toBeGreaterThan(0.4);
    expect(mid.moveX).toBeLessThan(0.7);
    expect(mid.moveZ).toBe(0);

    const maxed = computeJoystickVector(120, -120, 50, 0.12);
    expect(Math.hypot(maxed.moveX, maxed.moveZ)).toBeCloseTo(1, 5);
    expect(Math.hypot(maxed.knobX, maxed.knobY)).toBeCloseTo(50, 4);
  });

  it('maps Kick Skill-Stick drag into opponent corners, sidelines, and own-half self-set', () => {
    // Tap inside deadzone -> smart default attack
    const tap = computeKickStickAim(2, -1, 40, DEFAULT_GAME_CONFIG);
    expect(tap.isAiming).toBe(false);
    expect(tap.isOwnHalf).toBe(false);
    expect(tap.aimZ).toBeLessThan(0);

    // Drag up-right -> opponent far right corner
    const farRight = computeKickStickAim(36, -36, 40, DEFAULT_GAME_CONFIG);
    expect(farRight.isAiming).toBe(true);
    expect(farRight.isOwnHalf).toBe(false);
    expect(farRight.aimX).toBeGreaterThan(2.0);
    expect(farRight.aimZ).toBeLessThan(-4.5);

    // Pull straight down -> own-half self-set
    const selfSet = computeKickStickAim(0, 38, 40, DEFAULT_GAME_CONFIG);
    expect(selfSet.isAiming).toBe(true);
    expect(selfSet.isOwnHalf).toBe(true);
    expect(selfSet.aimZ).toBeGreaterThan(2.0);
  });

  it('maps normalized screen drag coords onto full court including own half self-set', () => {
    const topLeft = mapScreenDragToCourtAim(0, 0, DEFAULT_GAME_CONFIG);
    expect(topLeft.aimX).toBeLessThan(-3.0);
    expect(topLeft.aimZ).toBeLessThan(-6.0);

    const bottomRight = mapScreenDragToCourtAim(1, 1, DEFAULT_GAME_CONFIG);
    expect(bottomRight.aimX).toBeGreaterThan(3.0);
    expect(bottomRight.aimZ).toBeGreaterThan(4.0);

    const center = mapScreenDragToCourtAim(0.5, 0.5, DEFAULT_GAME_CONFIG);
    expect(Math.abs(center.aimX)).toBeLessThan(1e-6);
  });

  it('ignores touch pointer events on canvas so tapping empty court never triggers power bar', () => {
    const winListeners = new Map<string, (ev: unknown) => void>();
    const canvasListeners = new Map<string, (ev: unknown) => void>();

    const originalWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window: unknown }).window = {
      addEventListener(type: string, fn: (ev: unknown) => void): void {
        winListeners.set(type, fn);
      },
      removeEventListener(type: string): void {
        winListeners.delete(type);
      },
    };

    const fakeCanvas = {
      addEventListener(type: string, fn: (ev: unknown) => void): void {
        canvasListeners.set(type, fn);
      },
      removeEventListener(type: string): void {
        canvasListeners.delete(type);
      },
      getBoundingClientRect(): { left: number; top: number; width: number; height: number } {
        return { left: 0, top: 0, width: 800, height: 400 };
      },
    } as unknown as HTMLCanvasElement;

    try {
      const camera = new THREE.PerspectiveCamera(50, 2, 0.1, 100);
      camera.position.set(0, 8, 12);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();

      const kb = new KeyboardMouseInput(fakeCanvas, camera, DEFAULT_GAME_CONFIG, () => {});
      const down = canvasListeners.get('pointerdown');
      expect(down).toBeDefined();

      // Touch tap on canvas must be ignored completely
      down?.({ button: 0, pointerType: 'touch', clientX: 400, clientY: 200 });
      expect(kb.getAimPreview().charging).toBe(false);
      const touchTick = kb.consumeFrameInput(1, 1);
      expect(touchTick.actionPressed).toBe(false);
      expect(touchTick.actionHeld).toBe(false);

      // Mouse click on canvas should still start action charge normally
      down?.({ button: 0, pointerType: 'mouse', clientX: 400, clientY: 200 });
      expect(kb.getAimPreview().charging).toBe(true);
      const mouseTick = kb.consumeFrameInput(2, 2);
      expect(mouseTick.actionPressed).toBe(true);
      expect(mouseTick.actionHeld).toBe(true);

      kb.dispose();
    } finally {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  });

  it('sanitizes, saves, loads, and resets custom mobile HUD layouts cleanly', () => {
    const map = new Map<string, string>();
    const storage: StorageLike = {
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => {
        map.set(k, v);
      },
      removeItem: (k) => {
        map.delete(k);
      },
    };

    expect(loadTouchHudLayout(storage)).toEqual(DEFAULT_TOUCH_HUD_LAYOUT);

    expect(sanitizeControlLayout({ dx: 999, dy: -999, scale: 3 })).toEqual({
      dx: 320,
      dy: -240,
      scale: 1.4,
    });
    expect(sanitizeControlLayout({ dx: Number.NaN, scale: 0.2 })).toEqual({
      dx: 0,
      dy: 0,
      scale: 0.75,
    });

    const custom = {
      ...DEFAULT_TOUCH_HUD_LAYOUT,
      trap: { dx: 24, dy: -16, scale: 1.2 },
      kick: { dx: -10, dy: 8, scale: 0.9 },
    };
    saveTouchHudLayout(custom, storage);
    expect(map.has(TOUCH_HUD_STORAGE_KEY)).toBe(true);

    const loaded = loadTouchHudLayout(storage);
    expect(loaded.trap).toEqual({ dx: 24, dy: -16, scale: 1.2 });
    expect(loaded.kick).toEqual({ dx: -10, dy: 8, scale: 0.9 });

    const reset = resetTouchHudLayout(storage);
    expect(reset).toEqual(DEFAULT_TOUCH_HUD_LAYOUT);
    expect(loadTouchHudLayout(storage)).toEqual(DEFAULT_TOUCH_HUD_LAYOUT);
  });
});
