import crypto from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { parseCookies, randomId, sha256, isHttps } from './util.ts';
import type { Store } from './store.ts';
import type { Config } from './config.ts';
import type { Device, HostSession, PinHash } from './types.ts';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const COOKIE = 'pp_token';
/** Host login (a VIP hosting lobbies) – separate from the player login of the same device. */
export const HOST_COOKIE = 'pp_host';
const HOST_MAX_AGE = 30 * 86400;

export function genCode(len = 5) {
  let s = '';
  for (let i = 0; i < len; i++) s += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  return s;
}

/** Too many failures of a key within `windowMs` lock the key for `lockMs`. */
export interface LockRule {
  max: number;
  windowMs: number;
  lockMs: number;
}

const MIN = 60_000;
const envInt = (name: string, d: number) => Number(process.env[name]) || d;

/**
 * Brute force protection (low-hanging fruit – guessing lobby codes or VIP PINs should be slow and
 * pointless). Only failures count, so a whole party behind one IP can join without trouble.
 */
export const LOCK_RULES = {
  /** wrong lobby codes per IP: a short and a long window */
  codeMinute: { max: envInt('AUTH_LIMIT', 10), windowMs: MIN, lockMs: MIN },
  codeHour: { max: 40, windowMs: 60 * MIN, lockMs: 60 * MIN },
  /** wrong PINs for one VIP profile, from anywhere (stops guessing from many IPs) */
  pinProfile: { max: 5, windowMs: 15 * MIN, lockMs: 15 * MIN },
  /** wrong PINs per IP, for any profile */
  pinIp: { max: 15, windowMs: 60 * MIN, lockMs: 60 * MIN },
  /** new profiles per IP (every creation counts) */
  profiles: { max: envInt('PROFILE_LIMIT', 30), windowMs: 60 * MIN, lockMs: 60 * MIN },
} satisfies Record<string, LockRule>;

/** Answers to failed attempts take a moment – scripts get slow, people don't notice. */
export const failDelay = () =>
  process.env.AUTH_FAIL_DELAY === '0'
    ? Promise.resolve()
    : new Promise((r) => setTimeout(r, 300 + Math.random() * 400));

export class Auth {
  store: Store;
  config: Config;
  /** key (e.g. "code:<ip>", "pin:<profile>") → failures in the current window / lock */
  failures = new Map<string, { n: number; reset: number; until: number }>();

  constructor(store: Store, config: Config) {
    this.store = store;
    this.config = config;
    setInterval(() => {
      const now = Date.now();
      for (const [k, f] of this.failures)
        if (f.reset < now && f.until < now) this.failures.delete(k);
    }, MIN).unref();
  }

  /** Milliseconds the key is still locked (0 = not locked). */
  lockedFor(key: string): number {
    return Math.max(0, (this.failures.get(key)?.until ?? 0) - Date.now());
  }

  /** Counts a failure; reaching the rule's maximum locks the key. */
  fail(key: string, rule: LockRule) {
    const now = Date.now();
    let f = this.failures.get(key);
    if (!f || f.reset < now) {
      f = { n: 0, reset: now + rule.windowMs, until: f?.until ?? 0 };
      this.failures.set(key, f);
    }
    f.n++;
    if (f.n >= rule.max) {
      f.until = now + rule.lockMs;
      f.n = 0;
    }
  }

  clearFailures(key: string) {
    this.failures.delete(key);
  }

  /** Returns { hash, rec } for the device cookie of the request, or null. */
  device(req: IncomingMessage): { hash: string; rec: Device } | null {
    const tok = parseCookies(req.headers.cookie)[COOKIE];
    if (!tok) return null;
    const hash = sha256(tok);
    const rec = this.store.data.devices[hash];
    return rec ? { hash, rec } : null;
  }

  /**
   * Creates a new device token and returns the Set-Cookie header value.
   * `room` is the lobby the device joined (a device is in one lobby at a time).
   */
  issue(req: IncomingMessage, room: string | null = null): string {
    const tok = randomId(32);
    this.store.data.devices[sha256(tok)] = {
      profileId: null,
      room,
      createdAt: Date.now(),
      lastSeen: Date.now(),
    };
    this.store.save();
    const secure = isHttps(req, this.config.trustProxy) ? '; Secure' : '';
    return `${COOKIE}=${tok}; Path=/; Max-Age=${400 * 86400}; HttpOnly; SameSite=Lax${secure}`;
  }

  // ---------------------------------------------------------------- host sessions

  /**
   * The VIP this request may host as: its host cookie – or its player login, when that device is
   * bound to a VIP profile (a VIP who just played on this device doesn't need the PIN again).
   */
  hostSession(req: IncomingMessage): { hash: string | null; rec: HostSession } | null {
    const tok = parseCookies(req.headers.cookie)[HOST_COOKIE];
    if (tok) {
      const hash = sha256(tok);
      const rec = this.store.data.hostSessions[hash];
      if (
        rec &&
        Date.now() - rec.createdAt < HOST_MAX_AGE * 1000 &&
        this.store.profile(rec.profileId)?.vip
      )
        return { hash, rec };
    }
    const dev = this.device(req);
    const pid = dev?.rec.profileId;
    if (pid && this.store.profile(pid)?.vip)
      return {
        hash: null,
        rec: { profileId: pid, createdAt: dev.rec.createdAt, lastSeen: Date.now() },
      };
    return null;
  }

  /** Starts a host session for a VIP profile; returns the Set-Cookie header value. */
  issueHost(req: IncomingMessage, profileId: string): string {
    const tok = randomId(32);
    this.store.data.hostSessions[sha256(tok)] = {
      profileId,
      createdAt: Date.now(),
      lastSeen: Date.now(),
    };
    this.store.save();
    const secure = isHttps(req, this.config.trustProxy) ? '; Secure' : '';
    return `${HOST_COOKIE}=${tok}; Path=/; Max-Age=${HOST_MAX_AGE}; HttpOnly; SameSite=Lax${secure}`;
  }

  /** Ends the host session of this request; returns the Set-Cookie header that clears the cookie. */
  endHost(req: IncomingMessage): string {
    const tok = parseCookies(req.headers.cookie)[HOST_COOKIE];
    if (tok) {
      delete this.store.data.hostSessions[sha256(tok)];
      this.store.save();
    }
    return `${HOST_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`;
  }

  /** A profile lost its VIP status (or was deleted): it can't host any more. */
  revokeHostSessions(profileId: string) {
    for (const [h, s] of Object.entries(this.store.data.hostSessions))
      if (s.profileId === profileId) delete this.store.data.hostSessions[h];
    this.store.save();
  }

  revokeAll() {
    this.store.data.devices = {};
    this.store.save();
  }

  /** Signs out every device of one lobby. */
  revokeRoom(code: string) {
    for (const [h, d] of Object.entries(this.store.data.devices))
      if (d.room === code) delete this.store.data.devices[h];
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
    for (const [h, d] of Object.entries(this.store.data.devices))
      if (d.profileId === profileId) delete this.store.data.devices[h];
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
