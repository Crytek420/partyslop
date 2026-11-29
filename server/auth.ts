import crypto from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { parseCookies, randomId, sha256, isHttps } from './util.ts';
import type { Store } from './store.ts';
import type { Config } from './config.ts';
import type { Device, PinHash } from './types.ts';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const COOKIE = 'pp_token';

export function genCode(len = 5) {
  let s = '';
  for (let i = 0; i < len; i++) s += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  return s;
}

export class Auth {
  store: Store;
  config: Config;
  /** ip → failed code attempts in the current minute */
  attempts = new Map<string, { n: number; reset: number }>();

  constructor(store: Store, config: Config) {
    this.store = store;
    this.config = config;
    setInterval(() => {
      const now = Date.now();
      for (const [ip, a] of this.attempts) if (a.reset < now) this.attempts.delete(ip);
    }, 60_000).unref();
  }

  /** Returns { hash, rec } for the device cookie of the request, or null. */
  device(req: IncomingMessage): { hash: string; rec: Device } | null {
    const tok = parseCookies(req.headers.cookie)[COOKIE];
    if (!tok) return null;
    const hash = sha256(tok);
    const rec = this.store.data.devices[hash];
    return rec ? { hash, rec } : null;
  }

  /** Simple brute force protection: max 10 code attempts per minute and IP (AUTH_LIMIT). */
  limited(ip: string): boolean {
    const now = Date.now();
    let a = this.attempts.get(ip);
    if (!a || a.reset < now) {
      a = { n: 0, reset: now + 60_000 };
      this.attempts.set(ip, a);
    }
    a.n++;
    return a.n > (Number(process.env.AUTH_LIMIT) || 10);
  }

  /**
   * Creates a new device token and returns the Set-Cookie header value.
   * `room` is the lobby the device joined (a device is in one lobby at a time).
   */
  issue(req: IncomingMessage, room: string | null = null): string {
    const tok = randomId(32);
    this.store.data.devices[sha256(tok)] = { profileId: null, room, createdAt: Date.now(), lastSeen: Date.now() };
    this.store.save();
    const secure = isHttps(req, this.config.trustProxy) ? '; Secure' : '';
    return `${COOKIE}=${tok}; Path=/; Max-Age=${400 * 86400}; HttpOnly; SameSite=Lax${secure}`;
  }

  revokeAll() {
    this.store.data.devices = {};
    this.store.save();
  }

  /** Signs out every device of one lobby. */
  revokeRoom(code: string) {
    for (const [h, d] of Object.entries(this.store.data.devices)) if (d.room === code) delete this.store.data.devices[h];
    this.store.save();
  }

  /** Moves the devices of a lobby to its new code (when the host picks a new code, nobody is thrown out). */
  renameRoom(from: string, to: string) {
    for (const d of Object.values(this.store.data.devices)) if (d.room === from) d.room = to;
    this.store.save();
  }

  /** A lobby was closed: its devices have to enter a code again. */
  forgetRoom(code: string) {
    for (const d of Object.values(this.store.data.devices)) if (d.room === code) d.room = null;
    this.store.save();
  }

  revokeProfile(profileId: string) {
    for (const [h, d] of Object.entries(this.store.data.devices)) if (d.profileId === profileId) delete this.store.data.devices[h];
    this.store.save();
  }
}

/** VIP PINs (4–8 digits) are stored as salted scrypt hashes. */
export const PIN_RE = /^\d{4,8}$/;

export function hashPin(pin: string): PinHash {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(pin), salt, 32).toString('hex');
  return { salt, hash };
}

export function verifyPin(pin: unknown, rec: PinHash | null | undefined): boolean {
  if (!rec?.salt || !rec?.hash || !PIN_RE.test(String(pin ?? ''))) return false;
  const a = crypto.scryptSync(String(pin), rec.salt, 32);
  const b = Buffer.from(rec.hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
