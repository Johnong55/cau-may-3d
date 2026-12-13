import { describe, expect, it } from 'vitest';
import { ProfileStore } from '../src/auth/profileStore.js';

describe('ProfileStore', () => {
  it('starts with a Guest profile and supports Play as Guest without registration', () => {
    const store = new ProfileStore();
    const initial = store.getActiveProfile();
    expect(initial.isGuest).toBe(true);
    expect(initial.username.startsWith('Guest_')).toBe(true);

    const customGuest = store.playAsGuest('TakrawFan');
    expect(customGuest.isGuest).toBe(true);
    expect(customGuest.username).toBe('TakrawFan');
  });

  it('registers, rejects duplicates/bad passwords, logs in, and tracks match wins/losses', () => {
    const store = new ProfileStore();
    expect(store.registerLocal('ab', '1234').ok).toBe(false);
    expect(store.registerLocal('PlayerOne', '12').ok).toBe(false);

    const reg = store.registerLocal('PlayerOne', 'secret99');
    expect(reg.ok).toBe(true);
    if (reg.ok) {
      expect(reg.profile.isGuest).toBe(false);
      expect(reg.profile.username).toBe('PlayerOne');
    }

    expect(store.registerLocal('playerone', 'secret99').ok).toBe(false);

    store.recordMatchResult(true);
    store.recordMatchResult(false);
    expect(store.getActiveProfile().wins).toBe(1);
    expect(store.getActiveProfile().losses).toBe(1);

    const guest = store.logoutToGuest();
    expect(guest.isGuest).toBe(true);

    expect(store.loginLocal('PlayerOne', 'wrong').ok).toBe(false);
    const login = store.loginLocal('playerone', 'secret99');
    expect(login.ok).toBe(true);
    if (login.ok) {
      expect(login.profile.username).toBe('PlayerOne');
      expect(login.profile.wins).toBe(1);
      expect(login.profile.losses).toBe(1);
    }
  });
});
