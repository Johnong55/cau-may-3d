import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export interface ServerUser {
  readonly username: string;
  readonly isGuest: false;
}

export type ServerAuthResult =
  | { readonly ok: true; readonly user: ServerUser }
  | { readonly ok: false; readonly status: number; readonly error: string };

interface UserRecord {
  readonly username: string;
  readonly saltHex: string;
  readonly hashHex: string;
}

function hashPassword(password: string, saltHex: string): string {
  return scryptSync(password, saltHex, 32).toString('hex');
}

export class ServerAuthStore {
  private readonly users = new Map<string, UserRecord>();

  register(usernameRaw: string, password: string): ServerAuthResult {
    const username = usernameRaw.trim();
    if (!/^[a-zA-Z0-9_]{3,18}$/.test(username)) {
      return {
        ok: false,
        status: 400,
        error: 'Username must be 3-18 letters, numbers, or underscore (_).',
      };
    }
    if (typeof password !== 'string' || password.length < 4) {
      return { ok: false, status: 400, error: 'Password must be at least 4 characters.' };
    }

    const key = username.toLowerCase();
    if (this.users.has(key)) {
      return { ok: false, status: 409, error: 'Username already exists.' };
    }

    const saltHex = randomBytes(16).toString('hex');
    const hashHex = hashPassword(password, saltHex);
    this.users.set(key, { username, saltHex, hashHex });
    return { ok: true, user: { username, isGuest: false } };
  }

  login(usernameRaw: string, password: string): ServerAuthResult {
    const username = usernameRaw.trim();
    const key = username.toLowerCase();
    const record = this.users.get(key);
    if (!record || typeof password !== 'string') {
      return { ok: false, status: 401, error: 'Invalid username or password.' };
    }

    const expected = Buffer.from(record.hashHex, 'hex');
    const actual = Buffer.from(hashPassword(password, record.saltHex), 'hex');
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      return { ok: false, status: 401, error: 'Invalid username or password.' };
    }

    return { ok: true, user: { username: record.username, isGuest: false } };
  }
}
