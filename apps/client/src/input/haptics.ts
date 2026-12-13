export type HapticPattern = 'hit' | 'spike' | 'perfect' | 'dive';

const HAPTIC_DURATIONS: Readonly<Record<HapticPattern, number | number[]>> = {
  hit: 14,
  perfect: [14, 18, 18],
  spike: 34,
  dive: 22,
};

export function triggerHaptic(pattern: HapticPattern, enabled = true): void {
  if (!enabled || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
    return;
  }
  try {
    navigator.vibrate(HAPTIC_DURATIONS[pattern]);
  } catch {
    // Ignore vibration errors on browsers that restrict unprompted haptics
  }
}
