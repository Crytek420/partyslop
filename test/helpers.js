// Shared end-to-end test harness: boots the real server on random ports and simulates the
// host screen and phones over HTTP + WebSockets.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Starts a server with its own temp dirs. `prepare(tmp)` may create files before the start.
 * Returns { P, H, PP, HP, tmp, logs(), stop() }.
 */
export async function startServer({ env = {}, prepare = null } = {}) {
  const PP = 20000 + Math.floor(Math.random() * 20000);
  const HP = PP + 1;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-e2e-'));
  for (const d of ['data', 'avatars', 'emotes', 'music', 'songs', 'figures', 'content']) fs.mkdirSync(path.join(tmp, d));
  if (prepare) await prepare(tmp);
  let logs = '';
  const proc = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PLAYER_PORT: String(PP),
      HOST_PORT: String(HP),
      DATA_DIR: path.join(tmp, 'data'),
      QUESTIONS_DIR: path.join(ROOT, 'mounts/questions'),
      AVATARS_DIR: path.join(tmp, 'avatars'),
      EMOTES_DIR: path.join(tmp, 'emotes'),
      EMOTES: '😂,🔥',
      MUSIC_DIR: path.join(tmp, 'music'),
      SONGS_DIR: path.join(tmp, 'songs'),
      FIGURES_DIR: path.join(tmp, 'figures'),
      CONTENT_DIR: path.join(tmp, 'content'),
      FACE_LOOKUP: '0',
      YTDLP_PATH: '/nonexistent/yt-dlp',
      MUSIC_PRELOAD: '0',
      AUTH_LIMIT: '40',
      // test clients don't send heartbeats – idle detection is tested separately
      IDLE_TIMEOUT: '0',
      AWAY_TIMEOUT: '0',
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  proc.stdout.on('data', (d) => { logs += d; });
  proc.stderr.on('data', (d) => { logs += d; });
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
  constructor(url, cookie) {
    this.msgs = [];
    this.waiters = [];
    this.ws = new WebSocket(url, { headers: cookie ? { Cookie: cookie } : {} });
    this.ws.on('message', (d) => {
      const m = JSON.parse(d);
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
    this.opened = new Promise((r, j) => { this.ws.on('open', r); this.ws.on('error', j); });
  }

  /** Wait for a message (searching already received ones first, then consuming). */
  wait(pred, ms = 5000, label = 'message') {
    const i = this.msgs.findIndex(pred);
    if (i >= 0) {
      const [m] = this.msgs.splice(0, i + 1).slice(-1);
      return Promise.resolve(m);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout waiting for ${label}`)), ms);
      this.waiters.push({ pred, resolve: (m) => { clearTimeout(timer); this.msgs = []; resolve(m); } });
    });
  }

  view(screen, ms) {
    return this.wait((m) => m.t === 'view' && (m.view?.data?.screen === screen || m.view?.screen === screen), ms, `view ${screen}`);
  }

  /** Wait for a game view with the given screen matching pred(data). */
  game(screen, pred = () => true, ms = 8000, label = screen) {
    return this.wait((m) => m.t === 'view' && m.view?.screen === 'game' && m.view.data?.screen === screen && pred(m.view.data), ms, label).then((m) => m.view.data);
  }

  event(pred = () => true, ms = 5000, label = 'event') {
    return this.wait((m) => m.t === 'gameEvent' && pred(m.data), ms, label).then((m) => m.data);
  }

  send(o) { this.ws.send(JSON.stringify(o)); }
  close() { this.ws.close(); }
}

export async function req(method, url, { body, cookie, raw } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined && !raw) headers['Content-Type'] = 'application/json';
  if (raw) headers['Content-Type'] = 'image/png';
  const res = await fetch(url, { method, headers, body: raw ? body : body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, json, text, headers: res.headers };
}

export async function newDevice(srv, code) {
  const r = await req('POST', `${srv.P}/api/auth`, { body: { code } });
  assert.equal(r.status, 200);
  const cookie = r.headers.get('set-cookie').split(';')[0];
  assert.match(cookie, /^pp_token=/);
  return cookie;
}

/** Host + one connected phone per name. */
export async function setupTable(srv, names) {
  const host = new Client(`ws://127.0.0.1:${srv.HP}/ws`);
  await host.opened;
  const room = await host.wait((m) => m.t === 'room');
  const phones = [];
  for (const name of names) {
    const cookie = await newDevice(srv, room.code);
    const prof = (await req('POST', `${srv.P}/api/profiles`, { cookie, body: { name } })).json.profile;
    const ws = new Client(`ws://127.0.0.1:${srv.PP}/ws`, cookie);
    await ws.opened;
    phones.push({ name, cookie, prof, ws, pid: prof.id });
  }
  await host.wait((m) => m.t === 'room' && names.every((n) => m.players.some((p) => p.name === n && p.online)), 3000, 'all online');
  return { host, phones, room, by: (pid) => phones.find((x) => x.pid === pid) };
}

/** Requests the settings schema of a game and returns it. */
export async function schemaOf(host, gameId) {
  host.send({ t: 'settings', gameId });
  return (await host.wait((m) => m.t === 'settings' && m.gameId === gameId, 5000, `settings ${gameId}`)).schema;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
