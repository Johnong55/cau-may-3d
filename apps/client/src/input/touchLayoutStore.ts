export type TouchControlId = 'joystick' | 'kick' | 'jump' | 'trap' | 'dive';

export interface TouchControlLayout {
  readonly dx: number;
  readonly dy: number;
  readonly scale: number;
}

export type TouchHudLayout = Record<TouchControlId, TouchControlLayout>;

export const TOUCH_HUD_STORAGE_KEY = 'caumay-touch-layout-v1';

export const DEFAULT_TOUCH_HUD_LAYOUT: TouchHudLayout = {
  joystick: { dx: 0, dy: 0, scale: 1 },
  kick: { dx: 0, dy: 0, scale: 1 },
  jump: { dx: 0, dy: 0, scale: 1 },
  trap: { dx: 0, dy: 0, scale: 1 },
  dive: { dx: 0, dy: 0, scale: 1 },
};

const CONTROL_IDS: readonly TouchControlId[] = ['joystick', 'kick', 'jump', 'trap', 'dive'];

function clampFinite(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, val));
}

export function cloneTouchHudLayout(layout: TouchHudLayout): TouchHudLayout {
  return {
    joystick: { ...layout.joystick },
    kick: { ...layout.kick },
    jump: { ...layout.jump },
    trap: { ...layout.trap },
    dive: { ...layout.dive },
  };
}

export function sanitizeControlLayout(raw: unknown): TouchControlLayout {
  if (typeof raw !== 'object' || raw === null) {
    return { dx: 0, dy: 0, scale: 1 };
  }
  const obj = raw as Partial<TouchControlLayout>;
  return {
    dx: Math.round(clampFinite(obj.dx, -320, 320, 0)),
    dy: Math.round(clampFinite(obj.dy, -240, 240, 0)),
    scale: Number(clampFinite(obj.scale, 0.75, 1.4, 1).toFixed(2)),
  };
}

export function sanitizeTouchHudLayout(raw: unknown): TouchHudLayout {
  const base = cloneTouchHudLayout(DEFAULT_TOUCH_HUD_LAYOUT);
  if (typeof raw !== 'object' || raw === null) {
    return base;
  }
  const obj = raw as Partial<Record<TouchControlId, unknown>>;
  for (const id of CONTROL_IDS) {
    if (obj[id] !== undefined) {
      base[id] = sanitizeControlLayout(obj[id]);
    }
  }
  return base;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

function resolveStorage(storage?: StorageLike): StorageLike | null {
  if (storage) {
    return storage;
  }
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadTouchHudLayout(storage?: StorageLike): TouchHudLayout {
  const store = resolveStorage(storage);
  if (!store) {
    return cloneTouchHudLayout(DEFAULT_TOUCH_HUD_LAYOUT);
  }
  try {
    const raw = store.getItem(TOUCH_HUD_STORAGE_KEY);
    if (!raw) {
      return cloneTouchHudLayout(DEFAULT_TOUCH_HUD_LAYOUT);
    }
    return sanitizeTouchHudLayout(JSON.parse(raw));
  } catch {
    return cloneTouchHudLayout(DEFAULT_TOUCH_HUD_LAYOUT);
  }
}

export function saveTouchHudLayout(layout: TouchHudLayout, storage?: StorageLike): TouchHudLayout {
  const sanitized = sanitizeTouchHudLayout(layout);
  const store = resolveStorage(storage);
  if (store) {
    try {
      store.setItem(TOUCH_HUD_STORAGE_KEY, JSON.stringify(sanitized));
    } catch {
      // Ignore quota / privacy mode storage errors
    }
  }
  return sanitized;
}

export function resetTouchHudLayout(storage?: StorageLike): TouchHudLayout {
  const fresh = cloneTouchHudLayout(DEFAULT_TOUCH_HUD_LAYOUT);
  const store = resolveStorage(storage);
  if (store) {
    try {
      if (store.removeItem) {
        store.removeItem(TOUCH_HUD_STORAGE_KEY);
      } else {
        store.setItem(TOUCH_HUD_STORAGE_KEY, JSON.stringify(fresh));
      }
    } catch {
      // Ignore storage errors
    }
  }
  return fresh;
}
