export type GraphicsPreset = 'low' | 'medium' | 'high';

export interface GraphicsSettings {
  readonly preset: GraphicsPreset;
  readonly shadows: boolean;
  readonly shadowMapSize: number;
  readonly minDpr: number;
  readonly maxDpr: number;
  readonly trailSegments: number;
  readonly vfxScale: number;
}

export const GRAPHICS_PRESETS: Readonly<Record<GraphicsPreset, GraphicsSettings>> = {
  low: {
    preset: 'low',
    shadows: false,
    shadowMapSize: 256,
    minDpr: 0.65,
    maxDpr: 1.0,
    trailSegments: 10,
    vfxScale: 0.5,
  },
  medium: {
    preset: 'medium',
    shadows: true,
    shadowMapSize: 512,
    minDpr: 0.75,
    maxDpr: 1.25,
    trailSegments: 16,
    vfxScale: 0.8,
  },
  high: {
    preset: 'high',
    shadows: true,
    shadowMapSize: 1024,
    minDpr: 0.9,
    maxDpr: 1.5,
    trailSegments: 22,
    vfxScale: 1.0,
  },
};

export interface AdaptiveScalerUpdate {
  readonly dprChanged: boolean;
  readonly currentDpr: number;
  readonly emaFrameMs: number;
  readonly fallback30Fps: boolean;
  readonly shadowsRecommended: boolean;
}

function clampVal(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export class AdaptiveResolutionScaler {
  private settings: GraphicsSettings;
  private nativeDpr: number;
  private currentDpr: number;
  private emaFrameMs = 16.67;
  private highLoadElapsedSec = 0;
  private lowLoadElapsedSec = 0;
  private fallback30Fps = false;

  constructor(preset: GraphicsPreset = 'high', devicePixelRatio = 1) {
    this.settings = GRAPHICS_PRESETS[preset];
    this.nativeDpr = Math.max(1, devicePixelRatio);
    this.currentDpr = clampVal(this.nativeDpr, this.settings.minDpr, this.settings.maxDpr);
  }

  getSettings(): GraphicsSettings {
    return this.settings;
  }

  getCurrentDpr(): number {
    return this.currentDpr;
  }

  getEmaFrameMs(): number {
    return this.emaFrameMs;
  }

  isFallback30Fps(): boolean {
    return this.fallback30Fps;
  }

  setPreset(preset: GraphicsPreset, devicePixelRatio = this.nativeDpr): number {
    this.settings = GRAPHICS_PRESETS[preset];
    this.nativeDpr = Math.max(1, devicePixelRatio);
    this.currentDpr = clampVal(this.nativeDpr, this.settings.minDpr, this.settings.maxDpr);
    this.highLoadElapsedSec = 0;
    this.lowLoadElapsedSec = 0;
    this.fallback30Fps = false;
    return this.currentDpr;
  }

  update(rawFrameMs: number): AdaptiveScalerUpdate {
    const sampleMs = clampVal(rawFrameMs, 4, 100);
    const dtSec = sampleMs / 1000;
    this.emaFrameMs = this.emaFrameMs * 0.92 + sampleMs * 0.08;

    let dprChanged = false;
    const upperBound = Math.min(this.nativeDpr, this.settings.maxDpr);

    if (this.emaFrameMs > 20.5) {
      this.lowLoadElapsedSec = 0;
      this.highLoadElapsedSec += dtSec;

      if (this.highLoadElapsedSec >= 0.8) {
        this.highLoadElapsedSec = 0;
        const nextDpr = Math.max(this.settings.minDpr, Number((this.currentDpr - 0.15).toFixed(2)));
        if (nextDpr < this.currentDpr - 0.005) {
          this.currentDpr = nextDpr;
          dprChanged = true;
        }
        if (this.emaFrameMs > 30.0 && this.currentDpr <= this.settings.minDpr + 0.01) {
          this.fallback30Fps = true;
        }
      }
    } else if (this.emaFrameMs < 14.0) {
      this.highLoadElapsedSec = 0;
      this.lowLoadElapsedSec += dtSec;

      if (this.lowLoadElapsedSec >= 4.0) {
        this.lowLoadElapsedSec = 0;
        this.fallback30Fps = false;
        const nextDpr = Math.min(upperBound, Number((this.currentDpr + 0.1).toFixed(2)));
        if (nextDpr > this.currentDpr + 0.005) {
          this.currentDpr = nextDpr;
          dprChanged = true;
        }
      }
    } else {
      this.highLoadElapsedSec = Math.max(0, this.highLoadElapsedSec - dtSec * 0.5);
    }

    return {
      dprChanged,
      currentDpr: this.currentDpr,
      emaFrameMs: this.emaFrameMs,
      fallback30Fps: this.fallback30Fps,
      shadowsRecommended: this.settings.shadows && !this.fallback30Fps,
    };
  }
}
