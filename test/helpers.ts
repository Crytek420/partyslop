// Shared end-to-end test harness: boots the real server on random ports and simulates the
// host screen and phones over HTTP + WebSockets.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import type { SchemaField } from '../shared/protocol.ts';

/**
 * A message as the tests see it: raw JSON from the server. Tests check fields directly, so this
 * is deliberately untyped (the real clients use the types of shared/protocol.ts).
 */
export type Msg = any;
type Pred = (m: Msg) => boolean;

export interface TestServer {
  PP: number;
  HP: number;
  /** player and host base URLs */
  P: string;
  H: string;
  tmp: string;
  logs(): string;
  stop(): Promise<void>;
}

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Starts a server with its own temp dirs. `prepare(tmp)` may create files before the start.
 * Returns { P, H, PP, HP, tmp, logs(), stop() }.
 */
export async function startServer({
  env = {},
  prepare = null,
}: {
  env?: Record<string, string>;
  prepare?: ((tmp: string) => unknown) | null;
} = {}): Promise<TestServer> {
  const PP = 20000 + Math.floor(Math.random() * 20000);
  const HP = PP + 1;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-e2e-'));
  for (const d of ['data', 'emotes', 'music', 'songs', 'figures', 'content'])
    fs.mkdirSync(path.join(tmp, d));
  // the emote bar of the tests: two emojis (stored in the emotes folder like the admin page does)
  fs.writeFileSync(
    path.join(tmp, 'emotes', 'emotes.json'),
    JSON.stringify({
      version: 2,
      items: [
        { type: 'emoji', value: '😂' },
        { type: 'emoji', value: '🔥' },
      ],
    }),
  );
  if (prepare) await prepare(tmp);
  let logs = '';
  const proc = spawn(process.execPath, ['server/index.ts'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PLAYER_PORT: String(PP),
      HOST_PORT: String(HP),
      DATA_DIR: path.join(tmp, 'data'),
      QUESTIONS_DIR: path.join(ROOT, 'mounts/questions'),
      EMOTES_DIR: path.join(tmp, 'emotes'),
      MUSIC_DIR: path.join(tmp, 'music'),
      DRAWINGS_DIR: path.join(tmp, 'drawings'),
      SONGS_DIR: path.join(tmp, 'songs'),
      FIGURES_DIR: path.join(tmp, 'figures'),
      CONTENT_DIR: path.join(tmp, 'content'),
      FACE_LOOKUP: '0',
      YTDLP_PATH: '/nonexistent/yt-dlp',
      YTDLP_COOKIES: path.join(tmp, 'config', 'youtube-cookies.txt'),
      MUSIC_PRELOAD: '0',
      AUTH_LIMIT: '40',
      PROFILE_LIMIT: '1000',
      // new profiles can buy three items right away (gold is won in games)
      START_GOLD: '100',
      // failed logins are answered with a delay – not needed in tests
      AUTH_FAIL_DELAY: '0',
      // test clients don't send heartbeats – idle detection is tested separately
      IDLE_TIMEOUT: '0',
      // most tests create profiles on the fly (production default: off, see test/guests.test.ts)
      NEW_PROFILES: '1',
      AWAY_TIMEOUT: '0',
      HOST_TIMEOUT: '0',
      // the moderator's lobby small talk only where a test turns it on
      MODERATOR_LOBBY_SECONDS: '0',
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  proc.stdout.on('data', (d) => {
    logs += d;
  });
  proc.stderr.on('data', (d) => {
    logs += d;
  });
  const t0 = Date.now();
  while (!(logs.includes(`Port ${PP}`) && logs.includes(`Port ${HP}`))) {
    if (Date.now() - t0 > 15000) throw new Error(`server did not start:\n${logs}`);
    await new Promise((r) => setTimeout(r, 50));
  }
  return {
    PP,
    HP,
    P: `http://127.0.0.1:${PP}`,
    H: `http://127.0.0.1:${HP}`,
    tmp,
    logs: () => logs,
    /** Stops the server and waits for it to exit before removing its files (it flushes db.json on shutdown). */
    async stop() {
      if (process.env.E2E_LOGS) console.log(logs);
      if (proc.exitCode === null && proc.signalCode === null) {
        const exited = new Promise((r) => proc.once('exit', r));
        proc.kill('SIGTERM');
        await Promise.race([exited, new Promise((r) => setTimeout(r, 5000))]);
      }
      fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}

export class Client {
  msgs: Msg[] = [];
  waiters: { pred: Pred; resolve: (m: Msg) => void }[] = [];
  ws: WebSocket;
  closed: Promise<number>;
  opened: Promise<unknown>;

  constructor(url: string, cookie?: string) {
    this.ws = new WebSocket(url, { headers: cookie ? { Cookie: cookie } : {} });
    this.ws.on('message', (d) => {
      const m = JSON.parse(String(d));
      this.msgs.push(m);
      this.waiters = this.waiters.filter((w) => {
        if (w.pred(m)) {
          w.resolve(m);
          return false;
        }
        return true;
      });
    });
    this.closed = new Promise((r) => this.ws.on('close', (code) => r(code)));
    this.opened = new Promise((r, j) => {
      this.ws.on('open', r);
      this.ws.on('error', j);
    });
  }

  /** Wait for a message (searching already received ones first, then consuming). */
  wait(pred: Pred, ms = 5000, label = 'message'): Promise<Msg> {
    const i = this.msgs.findIndex(pred);
    if (i >= 0) {
      const [m] = this.msgs.splice(0, i + 1).slice(-1);
      return Promise.resolve(m);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout waiting for ${label}`)), ms);
      this.waiters.push({
        pred,
        resolve: (m) => {
          clearTimeout(timer);
          this.msgs = [];
          resolve(m);
        },
      });
    });
  }

  view(screen: string, ms?: number): Promise<Msg> {
    return this.wait(
      (m) => m.t === 'view' && (m.view?.data?.screen === screen || m.view?.screen === screen),
      ms,
      `view ${screen}`,
    );
  }

  /** Wait for a game view with the given screen matching pred(data). */
  game(screen: string, pred: Pred = () => true, ms = 8000, label = screen): Promise<Msg> {
    return this.wait(
      (m) =>
        m.t === 'view' &&
        m.view?.screen === 'game' &&
        m.view.data?.screen === screen &&
        pred(m.view.data),
      ms,
      label,
    ).then((m) => m.view.data);
  }

  event(pred: Pred = () => true, ms = 5000, label = 'event'): Promise<Msg> {
    return this.wait((m) => m.t === 'gameEvent' && pred(m.data), ms, label).then((m) => m.data);
  }

  send(o: object) {
    this.ws.send(JSON.stringify(o));
  }
  close() {
    this.ws.close();
  }
}

export async function req(
  method: string,
  url: string,
  { body, cookie, raw }: { body?: unknown; cookie?: string; raw?: boolean } = {},
) {
  const headers: Record<string, string> = {};
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined && !raw) headers['Content-Type'] = 'application/json';
  if (raw) headers['Content-Type'] = 'image/png';
  const res = await fetch(url, {
    method,
    headers,
    body: raw
      ? (body as RequestInit['body'])
      : body !== undefined
        ? JSON.stringify(body)
        : undefined,
  });
  const text = await res.text();
  let json: Msg = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not json */
  }
  return { status: res.status, json, text, headers: res.headers };
}

/** A request to the admin API (admin port) – JSON like the admin page sends it. */
export async function adminReq(srv: TestServer, method: string, p: string, body?: unknown) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const res = await fetch(`${srv.H}${p}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: Msg = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not json */
  }
  return { status: res.status, json, text };
}

/** Makes a profile VIP (pin) or a normal profile again (null) – on the admin page. */
export async function setVip(srv: TestServer, id: string, pin: string | null) {
  return adminReq(srv, 'POST', '/api/admin/vip', { id, pin });
}

let hostSeq = 0;
const hostCookies = new WeakMap<TestServer, Promise<{ cookie: string; id: string }>>();

/** Creates a VIP on the admin page and logs in as it for hosting; returns its pp_host cookie. */
export async function newHost(
  srv: TestServer,
  name = `TV${++hostSeq}`,
  pin = '1357',
): Promise<{ cookie: string; id: string }> {
  const created = await adminReq(srv, 'POST', '/api/admin/profiles', { name, pin });
  assert.equal(created.status, 200, created.text);
  const r = await req('POST', `${srv.P}/api/host/login`, {
    body: { id: created.json.profile.id, pin },
  });
  assert.equal(r.status, 200, r.text);
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  assert.match(cookie, /^pp_host=/);
  return { cookie, id: created.json.profile.id };
}

/** The host login every test of a server shares (one VIP "TV…"). */
export function hostCookie(srv: TestServer): Promise<{ cookie: string; id: string }> {
  let p = hostCookies.get(srv);
  if (!p) hostCookies.set(srv, (p = newHost(srv)));
  return p;
}

/** A host screen: the lobby `code` (/host/<code>) – or, without, a new lobby. */
export async function openHost(
  srv: TestServer,
  code: string | null = null,
  cookie?: string,
): Promise<Client> {
  const c = cookie ?? (await hostCookie(srv)).cookie;
  const host = new Client(`ws://127.0.0.1:${srv.PP}/ws/host${code ? `?room=${code}` : ''}`, c);
  await host.opened;
  return host;
}

export async function newDevice(srv: TestServer, code: string): Promise<string> {
  const r = await req('POST', `${srv.P}/api/auth`, { body: { code } });
  assert.equal(r.status, 200);
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  assert.match(cookie, /^pp_token=/);
  return cookie;
}

/** Host + one connected phone per name. */
export interface Phone {
  name: string;
  cookie: string;
  prof: Msg;
  ws: Client;
  pid: string;
}

export async function setupTable(srv: TestServer, names: string[]) {
  const host = await openHost(srv);
  const room = await host.wait((m) => m.t === 'room');
  const phones: Phone[] = [];
  for (const name of names) {
    const cookie = await newDevice(srv, room.code);
    const prof = (await req('POST', `${srv.P}/api/profiles`, { cookie, body: { name } })).json
      .profile;
    const ws = new Client(`ws://127.0.0.1:${srv.PP}/ws`, cookie);
    await ws.opened;
    phones.push({ name, cookie, prof, ws, pid: prof.id });
  }
  await host.wait(
    (m) =>
      m.t === 'room' && names.every((n) => m.players.some((p: Msg) => p.name === n && p.online)),
    3000,
    'all online',
  );
  return { host, phones, room, by: (pid: string) => phones.find((x) => x.pid === pid)! };
}

/** Requests the settings schema of a game and returns it. */
export async function schemaOf(host: Client, gameId: string): Promise<SchemaField[] & Msg> {
  host.send({ t: 'settings', gameId });
  return (
    await host.wait((m) => m.t === 'settings' && m.gameId === gameId, 5000, `settings ${gameId}`)
  ).schema;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
