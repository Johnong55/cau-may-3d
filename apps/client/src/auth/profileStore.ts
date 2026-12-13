export interface PlayerProfile {
  readonly username: string;
  readonly isGuest: boolean;
  readonly wins: number;
  readonly losses: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

interface StoredAccount {
  readonly username: string;
  readonly passwordHash: string;
  readonly wins: number;
  readonly losses: number;
}

const ACTIVE_KEY = 'caumay-active-profile-v1';
const ACCOUNTS_KEY = 'caumay-local-accounts-v1';

function simpleHash(raw: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function defaultGuestName(): string {
  const num = Math.floor(1000 + (Date.now() % 9000));
  return `Guest_${num}`;
}

function sanitizeGuestName(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_\- ]/g, '')
    .slice(0, 16);
  return cleaned.length >= 2 ? cleaned : defaultGuestName();
}

export type AuthActionResult =
  | { readonly ok: true; readonly profile: PlayerProfile }
  | { readonly ok: false; readonly error: string };

export class ProfileStore {
  private readonly memory = new Map<string, string>();
  private readonly storage: StorageLike;

  constructor(customStorage?: StorageLike) {
    if (customStorage) {
      this.storage = customStorage;
    } else if (typeof globalThis.localStorage !== 'undefined') {
      this.storage = globalThis.localStorage;
    } else {
      this.storage = {
        getItem: (k) => this.memory.get(k) ?? null,
        setItem: (k, v) => {
          this.memory.set(k, v);
        },
      };
    }
  }

  private readJson<T>(key: string, fallback: T): T {
    try {
      const raw = this.storage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  private writeJson(key: string, value: unknown): void {
    try {
      this.storage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore storage quota errors gracefully
    }
  }

  private loadAccounts(): Record<string, StoredAccount> {
    return this.readJson<Record<string, StoredAccount>>(ACCOUNTS_KEY, {});
  }

  getActiveProfile(): PlayerProfile {
    const saved = this.readJson<PlayerProfile | null>(ACTIVE_KEY, null);
    if (saved && typeof saved.username === 'string' && saved.username.length > 0) {
      return saved;
    }
    const guest: PlayerProfile = {
      username: defaultGuestName(),
      isGuest: true,
      wins: 0,
      losses: 0,
    };
    this.writeJson(ACTIVE_KEY, guest);
    return guest;
  }

  playAsGuest(customName?: string): PlayerProfile {
    const current = this.getActiveProfile();
    const profile: PlayerProfile = {
      username: customName
        ? sanitizeGuestName(customName)
        : current.isGuest
          ? current.username
          : defaultGuestName(),
      isGuest: true,
      wins: current.isGuest ? current.wins : 0,
      losses: current.isGuest ? current.losses : 0,
    };
    this.writeJson(ACTIVE_KEY, profile);
    return profile;
  }

  registerLocal(usernameRaw: string, password: string): AuthActionResult {
    const username = usernameRaw.trim();
    if (!/^[a-zA-Z0-9_]{3,18}$/.test(username)) {
      return {
        ok: false,
        error: 'Username must be 3-18 letters, numbers, or underscore (_).',
      };
    }
    if (password.length < 4) {
      return { ok: false, error: 'Password must be at least 4 characters.' };
    }

    const accounts = this.loadAccounts();
    const key = username.toLowerCase();
    if (accounts[key]) {
      return { ok: false, error: 'Username already exists.' };
    }

    const stored: StoredAccount = {
      username,
      passwordHash: simpleHash(`${key}:${password}`),
      wins: 0,
      losses: 0,
    };
    accounts[key] = stored;
    this.writeJson(ACCOUNTS_KEY, accounts);

    const profile: PlayerProfile = { username, isGuest: false, wins: 0, losses: 0 };
    this.writeJson(ACTIVE_KEY, profile);
    return { ok: true, profile };
  }

  loginLocal(usernameRaw: string, password: string): AuthActionResult {
    const username = usernameRaw.trim();
    const key = username.toLowerCase();
    const accounts = this.loadAccounts();
    const acc = accounts[key];
    if (!acc || acc.passwordHash !== simpleHash(`${key}:${password}`)) {
      return { ok: false, error: 'Invalid username or password.' };
    }

    const profile: PlayerProfile = {
      username: acc.username,
      isGuest: false,
      wins: acc.wins,
      losses: acc.losses,
    };
    this.writeJson(ACTIVE_KEY, profile);
    return { ok: true, profile };
  }

  setAuthenticatedAccount(usernameRaw: string): PlayerProfile {
    const username = usernameRaw.trim() || defaultGuestName();
    const current = this.getActiveProfile();
    const sameAccount =
      !current.isGuest && current.username.toLowerCase() === username.toLowerCase();
    const profile: PlayerProfile = {
      username,
      isGuest: false,
      wins: sameAccount ? current.wins : 0,
      losses: sameAccount ? current.losses : 0,
    };
    this.writeJson(ACTIVE_KEY, profile);
    return profile;
  }

  recordMatchResult(won: boolean): PlayerProfile {
    const curr = this.getActiveProfile();
    const next: PlayerProfile = {
      ...curr,
      wins: curr.wins + (won ? 1 : 0),
      losses: curr.losses + (won ? 0 : 1),
    };
    this.writeJson(ACTIVE_KEY, next);

    if (!curr.isGuest) {
      const accounts = this.loadAccounts();
      const key = curr.username.toLowerCase();
      const acc = accounts[key];
      if (acc) {
        accounts[key] = { ...acc, wins: next.wins, losses: next.losses };
        this.writeJson(ACCOUNTS_KEY, accounts);
      }
    }
    return next;
  }

  logoutToGuest(): PlayerProfile {
    const guest: PlayerProfile = {
      username: defaultGuestName(),
      isGuest: true,
      wins: 0,
      losses: 0,
    };
    this.writeJson(ACTIVE_KEY, guest);
    return guest;
  }
}
