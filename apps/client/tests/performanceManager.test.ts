import { describe, expect, it } from 'vitest';
import { AdaptiveResolutionScaler, GRAPHICS_PRESETS } from '../src/render/performanceManager.js';

describe('AdaptiveResolutionScaler', () => {
  it('respects Low, Medium, and High DPR caps on initialization and preset switch', () => {
    const scaler = new AdaptiveResolutionScaler('high', 2.0);
    expect(scaler.getCurrentDpr()).toBe(GRAPHICS_PRESETS.high.maxDpr);

    const medDpr = scaler.setPreset('medium', 2.0);
    expect(medDpr).toBe(GRAPHICS_PRESETS.medium.maxDpr);

    const lowDpr = scaler.setPreset('low', 2.0);
    expect(lowDpr).toBe(GRAPHICS_PRESETS.low.maxDpr);
    expect(scaler.getSettings().shadows).toBe(false);
  });

  it('scales DPR down under sustained high frame time and triggers 30fps fallback at minDpr', () => {
    const scaler = new AdaptiveResolutionScaler('medium', 1.5);
    let sawDprDrop = false;
    let lastUpdate = scaler.update(16.67);

    // Simulate ~10.5 seconds of 35ms frames so DPR steps down to minDpr (0.75)
    for (let i = 0; i < 300; i++) {
      lastUpdate = scaler.update(35);
      if (lastUpdate.dprChanged) {
        sawDprDrop = true;
      }
    }

    expect(sawDprDrop).toBe(true);
    expect(scaler.getCurrentDpr()).toBeLessThan(1.5);
    expect(lastUpdate.fallback30Fps).toBe(true);
    expect(lastUpdate.shadowsRecommended).toBe(false);
  });

  it('recovers DPR and exits 30fps fallback when frame times return under 14ms', () => {
    const scaler = new AdaptiveResolutionScaler('high', 2.0);
    for (let i = 0; i < 120; i++) {
      scaler.update(34);
    }
    const droppedDpr = scaler.getCurrentDpr();
    expect(droppedDpr).toBeLessThan(2.0);

    // Simulate ~8 seconds of fast 10ms frames
    for (let i = 0; i < 800; i++) {
      scaler.update(10);
    }

    expect(scaler.getCurrentDpr()).toBeGreaterThan(droppedDpr);
    expect(scaler.isFallback30Fps()).toBe(false);
  });
});
