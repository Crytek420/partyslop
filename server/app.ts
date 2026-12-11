import fs from 'node:fs';
import { serveKaraokeAudio } from './games/karaoke/library.ts';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import {
  sendJson,
  readJson,
  readBody,
  clientIp,
  cleanName,
  PALETTE,
  type HttpError,
} from './util.ts';
import { createAdminApp } from './admin.ts';
import { verifyPin, hashPin, PIN_RE, LOCK_RULES, failDelay } from './auth.ts';
import { isBuild, isFaceEmotion, glassesYOf } from '../shared/items.ts';
import type { Deps } from './types.ts';
import { arcadeBest, arcadeGame, recordArcade } from './arcade.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
/** Compiled browser code (tsc → dist/web): /js/… and /games/…/*.js from client/, /shared/… from shared/. */
const WEB = path.join(ROOT, 'dist', 'web');
const STATIC_ROOTS = [path.join(WEB, 'client'), WEB, PUBLIC];
/** Third-party browser modules (only what games import, e.g. PixiJS for Bowling): /vendor/<name> → file. */
const VENDOR: Record<string, string> = {
  'pixi.mjs': path.join(ROOT, 'node_modules/pixi.js/dist/pixi.min.mjs'),
};
/** PixiJS 3D (Schnappschuss): its browser builds import `pixi.js`, mapped to /vendor/pixi.mjs by the import map of the pages. */
const PIXI3D = path.join(ROOT, 'node_modules/@pixi/3d/dist');
const FONT_DIRS = [
  path.join(ROOT, 'node_modules/@fontsource/press-start-2p/files'),
  path.join(ROOT, 'node_modules/@fontsource/vt323/files'),
];

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.webmanifest': 'application/manifest+json',
};

function serveFile(res: ServerResponse, file: string, cache = 'no-cache'): boolean {
  let st;
  try {
    st = fs.statSync(file);
  } catch {
    return false;
  }
  if (!st.isFile()) return false;
  res.writeHead(200, {
    'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
    'Content-Length': st.size,
    'Cache-Control': cache,
    'X-Content-Type-Options': 'nosniff',
  });
  fs.createReadStream(file).pipe(res);
  return true;
}

/**
 * The games with sample screens for the TV preview (/preview.html): every client/games/<id>/ with a
 * fixtures.ts, i.e. a compiled dist/web/client/games/<id>/fixtures.js. Read from disk on each
 * request, so a game opts in by adding the file – no list to keep.
 */
function previewGames(): string[] {
  const dir = path.join(WEB, 'client', 'games');
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && fs.existsSync(path.join(dir, e.name, 'fixtures.js')))
      .map((e) => e.name)
      .sort();
  } catch {
    return [];
  }
}

function serveStatic(res: ServerResponse, pathname: string): boolean {
  let rel: string;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    return false;
  }
  if (rel === '/preview/games.json') {
    const body = JSON.stringify({ games: previewGames() });
    res.writeHead(200, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-cache' });
    res.end(body);
    return true;
  }
  if (rel.startsWith('/vendor/pixi3d/')) {
    // PixiJS 3D: the core loads its WebGL/WebGPU backend from the same folder
    const name = rel.slice('/vendor/pixi3d/'.length);
    return (
      /^pixijs-3d(-[a-z]+)?\.min\.mjs$/.test(name) &&
      serveFile(res, path.join(PIXI3D, name), 'public, max-age=604800')
    );
  }
  if (rel.startsWith('/vendor/')) {
    const file = VENDOR[rel.slice('/vendor/'.length)];
    return !!file && serveFile(res, file, 'public, max-age=604800');
  }
  if (rel.startsWith('/fonts/')) {
    const name = path.basename(rel);
    if (!/^[\w.-]+\.woff2?$/.test(name)) return false;
    for (const dir of FONT_DIRS)
      if (serveFile(res, path.join(dir, name), 'public, max-age=604800')) return true;
    return false;
  }
  for (const root of STATIC_ROOTS) {
    const file = path.normalize(path.join(root, rel));
    if (file.startsWith(root + path.sep) && serveFile(res, file)) return true;
  }
  return false;
}

function notFound(res: ServerResponse) {
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Nicht gefunden');
}

/** /join/ABCDE – a phone joins the lobby (the QR code), /host/ABCDE – the host screen of its VIP. */
const JOIN_PATH = /^\/join\/[A-Za-z]{5}$/;
const HOST_PATH = /^\/host\/[A-Za-z]{5}$/;
/** /tv/ABCDE – the read-only TV view for anyone who joined the lobby (watch the game on an own screen). */
const TV_PATH = /^\/tv\/[A-Za-z]{5}$/;
/** /ABCDE – the old lobby address (QR codes printed before /join/…). */
const OLD_LOBBY_PATH = /^\/([A-Za-z]{5})$/;

/**
 * The HTTP app of a port: "player" is the public app (start page with HOST/JOIN, phones, host
 * screens of VIPs), "host" the LAN-only admin page (see server/admin.ts).
 */
export function createApp(role: 'player' | 'host', deps: Deps) {
  if (role === 'host') return createAdminApp(deps, { serveFile, serveStatic, notFound });
  const { config, media, i18n, auth } = deps;
  /** the device entered the code of a lobby that is still open */
  const inOpenLobby = (req: IncomingMessage) => {
    const room = auth.device(req)?.rec.room;
    return !!room && !!deps.rooms?.get(room);
  };
  return async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const p = url.pathname;
      const ip = clientIp(req, config.trustProxy);
      if (req.method === 'GET' || req.method === 'HEAD') {
        if (p === '/' || p === '/index.html' || JOIN_PATH.test(p))
          return void serveFile(res, path.join(PUBLIC, 'player.html'));
        if (HOST_PATH.test(p) || TV_PATH.test(p))
          return void serveFile(res, path.join(PUBLIC, 'host.html'));
        const old = p.match(OLD_LOBBY_PATH);
        if (old) {
          res.writeHead(302, { Location: `/join/${old[1].toUpperCase()}` });
          res.end();
          return;
        }
        if (p === '/i18n.json') return sendJson(res, 200, i18n.bundle());
        if (p === '/healthz') return sendJson(res, 200, { ok: true });
        // songs, karaoke audio and the QR code only for host screens (a VIP's host login) and the
        // TV views of devices that joined an open lobby (/tv/<CODE>)
        const hostMedia =
          p.startsWith('/media/songs/') ||
          p.startsWith('/media/karaoke/') ||
          p === '/api/host/qr.svg';
        if (hostMedia && !auth.hostSession(req) && !inOpenLobby(req))
          return sendJson(res, 401, { error: 'host_login' });
        if (p.startsWith('/media/songs/')) {
          if (deps.music?.serve(req, res, p)) return;
          return notFound(res);
        }
        if (p.startsWith('/media/karaoke/')) {
          if (serveKaraokeAudio(req, res, p)) return;
          return notFound(res);
        }
        if (p.startsWith('/media/')) {
          if (media.serve(res, p)) return;
          return notFound(res);
        }
        if (p === '/api/host/qr.svg') {
          const target = String(url.searchParams.get('url') || '').slice(0, 500);
          const svg = await QRCode.toString(target, {
            type: 'svg',
            margin: 1,
            errorCorrectionLevel: 'M',
            color: { dark: '#140c1c', light: '#ffffff' },
          });
          res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store' });
          res.end(svg);
          return;
        }
        // the admin page only lives on the admin port
        const adminOnly = p === '/admin.html' || p.startsWith('/js/admin/');
        if (!p.startsWith('/api/') && !adminOnly && serveStatic(res, p)) return;
      }
      if (p.startsWith('/api/host/')) return await hostApi(req, res, p, deps, ip);
      if (p.startsWith('/api/')) return await playerApi(req, res, p, deps, ip, url.searchParams);
      notFound(res);
    } catch (e) {
      const err = e as HttpError;
      if (!err.status) console.error(e);
      if (!res.headersSent)
        sendJson(res, err.status || 500, { error: err.status ? err.message : 'server_error' });
      else res.end();
    }
  };
}

/**
 * HOST on the start page: the VIP profiles, the host login (PIN – or a session that is still valid)
 * and opening a lobby. The host login is separate from the player login of the device, so a VIP
 * can host on the TV and play on their phone at the same time.
 */
async function hostApi(
  req: IncomingMessage,
  res: ServerResponse,
  p: string,
  deps: Deps,
  ip: string,
) {
  const { auth, store } = deps;
  const rooms = deps.rooms!;
  const m = req.method;
  const session = auth.hostSession(req);

  if (p === '/api/host/vips' && m === 'GET') {
    const vips = store
      .profiles()
      .filter((x) => x.vip)
      .map((x) => rooms.publicProfile(x));
    return sendJson(res, 200, { vips, current: session?.rec.profileId ?? null });
  }

  if (p === '/api/host/login' && m === 'POST') {
    const body = await readJson(req);
    const target = store.profile(String(body.id || ''));
    if (!target?.vip) return sendJson(res, 404, { error: 'not_found' });
    const profile = rooms.publicProfile(target);
    if (session?.rec.profileId === target.id) {
      // still logged in – a session from the player login gets its own host cookie
      if (session.hash) return sendJson(res, 200, { profile });
      return sendJson(res, 200, { profile }, { 'Set-Cookie': auth.issueHost(req, target.id) });
    }
    // same brute force protection as the VIP login on phones
    const wait = Math.max(auth.lockedFor(`pin:${target.id}`), auth.lockedFor(`pin-ip:${ip}`));
    if (wait) return sendJson(res, 429, { error: 'locked', retry: Math.ceil(wait / 1000) });
    if (!verifyPin(body.pin, target.vip)) {
      auth.fail(`pin:${target.id}`, LOCK_RULES.pinProfile);
      auth.fail(`pin-ip:${ip}`, LOCK_RULES.pinIp);
      await failDelay();
      return sendJson(res, 403, { error: 'bad_pin' });
    }
    auth.clearFailures(`pin:${target.id}`);
    if (session?.hash) auth.endHost(req);
    return sendJson(res, 200, { profile }, { 'Set-Cookie': auth.issueHost(req, target.id) });
  }

  if (p === '/api/host/logout' && m === 'POST')
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': auth.endHost(req) });

  if (!session) return sendJson(res, 401, { error: 'host_login' });

  if (p === '/api/host/lobby' && m === 'POST') {
    const room = rooms.create(session.rec.profileId);
    return sendJson(res, 200, { code: room.code });
  }

  return sendJson(res, 404, { error: 'not_found' });
}

async function playerApi(
  req: IncomingMessage,
  res: ServerResponse,
  p: string,
  deps: Deps,
  ip: string,
  query = new URLSearchParams(),
) {
  const { auth, store, media } = deps;
  const rooms = deps.rooms!;
  const shop = deps.shop!;
  // profile helpers work across all lobbies
  const room = rooms;
  const m = req.method;
  const dev = auth.device(req);

  if (p === '/api/me' && m === 'GET') {
    // a device counts as signed in while the lobby it joined is open
    const lobby = dev?.rec.room ? rooms.get(dev.rec.room) : null;
    if (!dev || !lobby) return sendJson(res, 200, { authed: false });
    dev.rec.lastSeen = Date.now();
    const prof = store.profile(dev.rec.profileId);
    return sendJson(res, 200, {
      authed: true,
      room: lobby.code,
      profile: prof ? room.publicProfile(prof, lobby.sfw) : null,
      newProfiles: lobby.newProfiles,
      // the emote bar of this lobby (no 18+ emotes in SFW lobbies)
      emotes: lobby.emotes(),
      palette: PALETTE,
    });
  }

  // demo mode: the games that can be watched (no login needed)
  if (p === '/api/demo' && m === 'GET') return sendJson(res, 200, { games: deps.demos!.games() });

  if (p === '/api/auth' && m === 'POST') {
    const wait = Math.max(auth.lockedFor(`code-m:${ip}`), auth.lockedFor(`code-h:${ip}`));
    if (wait) return sendJson(res, 429, { error: 'too_many', retry: Math.ceil(wait / 1000) });
    const body = await readJson(req);
    const code = String(body.code || '')
      .toUpperCase()
      .replace(/[^A-Z]/g, '');
    const lobby = code && rooms.get(code);
    if (!lobby) {
      // only wrong codes count (a whole party behind one IP can join)
      auth.fail(`code-m:${ip}`, LOCK_RULES.codeMinute);
      auth.fail(`code-h:${ip}`, LOCK_RULES.codeHour);
      await failDelay();
      return sendJson(res, 403, { error: 'bad_code' });
    }
    if (dev) {
      // the device switches to this lobby (a profile can only be in one lobby at a time)
      if (dev.rec.room !== lobby.code && dev.rec.profileId) {
        rooms.disconnectProfile(dev.rec.profileId, 4002, 'other_lobby');
        // a guest profile stays behind in its own lobby
        if (store.profile(dev.rec.profileId)?.guest && !lobby.guests.has(dev.rec.profileId))
          dev.rec.profileId = null;
      }
      dev.rec.room = lobby.code;
      store.save();
      return sendJson(res, 200, { ok: true, room: lobby.code });
    }
    return sendJson(
      res,
      200,
      { ok: true, room: lobby.code },
      { 'Set-Cookie': auth.issue(req, lobby.code) },
    );
  }

  if (!dev) return sendJson(res, 401, { error: 'unauthorized' });
  dev.rec.lastSeen = Date.now();
  const prof = store.profile(dev.rec.profileId);
  /** the lobby this device entered the code for */
  const lobby = rooms.get(dev.rec.room);
  /** a name is taken by a saved profile or by a guest of this lobby */
  const nameTaken = (name: string, self?: string) => {
    const other = store.findByName(name) || lobby?.guestByName(name);
    return !!other && other.id !== self;
  };

  if (p === '/api/profiles/free' && m === 'GET') {
    // VIP profiles are listed too (with their ⭐) – taking one needs the PIN
    // plus the guests of this lobby that nobody uses right now (a guest who switched away can come back)
    const guests = [...(lobby?.guests || [])]
      .map((id) => store.profile(id))
      .filter((x): x is NonNullable<typeof x> => !!x);
    const list = [...store.profiles(), ...guests]
      .filter((x) => !room.isOnline(x.id) && x.id !== prof?.id)
      .map((x) => room.publicProfile(x, !!lobby?.sfw));
    return sendJson(res, 200, { profiles: list, newProfiles: lobby?.newProfiles ?? true });
  }

  if (p === '/api/profiles' && m === 'POST') {
    const body = await readJson(req);
    const name = cleanName(body.name);
    if (!name) return sendJson(res, 400, { error: 'name_empty' });
    if (nameTaken(name)) return sendJson(res, 409, { error: 'name_taken' });
    const color = PALETTE.includes(body.color) ? body.color : PALETTE[0];
    if (body.guest) {
      // a guest profile only lives in this lobby (no IP limit: a big party shares one Wi-Fi)
      if (!lobby) return sendJson(res, 409, { error: 'no_lobby' });
      const guest = lobby.addGuest(name, color);
      if (!guest) return sendJson(res, 429, { error: 'too_many_guests' });
      if (isBuild(body.build)) guest.build = body.build;
      if (deps.config.startGold > 0) guest.gold = deps.config.startGold;
      store.bindDevice(dev.hash, guest.id);
      return sendJson(res, 200, { profile: room.publicProfile(guest, !!lobby?.sfw) });
    }
    // the VIP locked new profiles for this lobby: existing profiles and guests only
    if (lobby && !lobby.newProfiles) return sendJson(res, 403, { error: 'new_profiles_off' });
    const wait = auth.lockedFor(`profiles:${ip}`);
    if (wait) return sendJson(res, 429, { error: 'too_many', retry: Math.ceil(wait / 1000) });
    auth.fail(`profiles:${ip}`, LOCK_RULES.profiles);
    const created = store.createProfile({ name, color });
    if (isBuild(body.build)) created.build = body.build;
    if (deps.config.startGold > 0) created.gold = deps.config.startGold;
    store.bindDevice(dev.hash, created.id);
    return sendJson(res, 200, { profile: room.publicProfile(created, !!lobby?.sfw) });
  }

  if (p === '/api/profile/claim' && m === 'POST') {
    const body = await readJson(req);
    const target = store.profile(String(body.id || ''));
    // guests can only be taken back in their own lobby
    if (!target || (target.guest && !lobby?.guests.has(target.id)))
      return sendJson(res, 404, { error: 'not_found' });
    // VIP profiles can only be taken with their PIN (POST /api/profile/vip)
    if (target.vip) return sendJson(res, 403, { error: 'vip' });
    if (room.isOnline(target.id)) return sendJson(res, 409, { error: 'taken' });
    store.bindDevice(dev.hash, target.id);
    return sendJson(res, 200, { profile: room.publicProfile(target, !!lobby?.sfw) });
  }

  if (p === '/api/profile/vip' && m === 'POST') {
    const body = await readJson(req);
    const target = store.profile(String(body.id || ''));
    if (!target?.vip) return sendJson(res, 404, { error: 'not_found' });
    // locked: too many wrong PINs for this profile (from anywhere) or from this IP
    const wait = Math.max(auth.lockedFor(`pin:${target.id}`), auth.lockedFor(`pin-ip:${ip}`));
    if (wait) return sendJson(res, 429, { error: 'locked', retry: Math.ceil(wait / 1000) });
    if (!verifyPin(body.pin, target.vip)) {
      auth.fail(`pin:${target.id}`, LOCK_RULES.pinProfile);
      auth.fail(`pin-ip:${ip}`, LOCK_RULES.pinIp);
      await failDelay();
      return sendJson(res, 403, { error: 'bad_pin' });
    }
    auth.clearFailures(`pin:${target.id}`);
    if (room.isOnline(target.id)) room.disconnectProfile(target.id, 4001, 'vip_login');
    store.bindDevice(dev.hash, target.id);
    return sendJson(res, 200, { profile: room.publicProfile(target, !!lobby?.sfw) });
  }

  if (!prof) return sendJson(res, 409, { error: 'no_profile' });

  if (p === '/api/profile/release' && m === 'POST') {
    store.bindDevice(dev.hash, null);
    room.disconnectProfile(prof.id, 4001, 'released');
    return sendJson(res, 200, { ok: true });
  }

  // a VIP changes the own PIN (with the current one – a phone left lying around can't change it;
  // a forgotten PIN is reset on the admin page). Wrong current PINs count like wrong logins.
  if (p === '/api/profile/pin' && m === 'POST') {
    if (!prof.vip) return sendJson(res, 403, { error: 'not_vip' });
    const body = await readJson(req);
    const wait = Math.max(auth.lockedFor(`pin:${prof.id}`), auth.lockedFor(`pin-ip:${ip}`));
    if (wait) return sendJson(res, 429, { error: 'locked', retry: Math.ceil(wait / 1000) });
    if (!verifyPin(body.current, prof.vip)) {
      auth.fail(`pin:${prof.id}`, LOCK_RULES.pinProfile);
      auth.fail(`pin-ip:${ip}`, LOCK_RULES.pinIp);
      await failDelay();
      return sendJson(res, 403, { error: 'bad_pin' });
    }
    auth.clearFailures(`pin:${prof.id}`);
    if (!PIN_RE.test(String(body.pin ?? ''))) return sendJson(res, 400, { error: 'bad_new_pin' });
    prof.vip = hashPin(String(body.pin));
    store.save();
    return sendJson(res, 200, { ok: true });
  }

  if (p === '/api/profile' && m === 'PATCH') {
    const body = await readJson(req);
    if (body.name !== undefined) {
      const name = cleanName(body.name);
      if (!name) return sendJson(res, 400, { error: 'name_empty' });
      if (nameTaken(name, prof.id)) return sendJson(res, 409, { error: 'name_taken' });
      prof.name = name;
    }
    if (body.color !== undefined && PALETTE.includes(body.color)) prof.color = body.color;
    // body build: slim, normal or fat
    if (isBuild(body.build)) prof.build = body.build;
    // glasses higher or lower on the face (wardrobe slider)
    const gy = glassesYOf(body.glassesY);
    if (gy !== null) prof.glassesY = gy || undefined;
    store.save();
    room.profileChanged(prof.id);
    return sendJson(res, 200, { profile: room.publicProfile(prof, !!lobby?.sfw) });
  }

  // ?face=<emotion> sets the selfie for one emotion (happy, laughing, …), without it the normal face
  const rawFace = query.get('face') || null;
  const face = isFaceEmotion(rawFace) ? rawFace : null;
  if (p.startsWith('/api/profile/image')) {
    if (rawFace && !face) return sendJson(res, 400, { error: 'bad_face' });
  }

  if (p === '/api/profile/image' && m === 'POST') {
    const buf = await readBody(req, 6 * 1024 * 1024);
    try {
      await media.saveAvatar(prof, buf, face);
    } catch {
      return sendJson(res, 400, { error: 'bad_image' });
    }
    room.profileChanged(prof.id);
    return sendJson(res, 200, { profile: room.publicProfile(prof, !!lobby?.sfw) });
  }

  if (p === '/api/profile/image' && m === 'DELETE') {
    media.removeAvatar(prof, face);
    room.profileChanged(prof.id);
    return sendJson(res, 200, { profile: room.publicProfile(prof, !!lobby?.sfw) });
  }

  if (p === '/api/profile/details' && m === 'GET')
    return sendJson(res, 200, room.profileDetails(prof, !!lobby?.sfw));

  // ------------------------------------------------------------ arcade (minigames on the phone)
  if (p === '/api/arcade' && m === 'GET') return sendJson(res, 200, { best: arcadeBest(prof) });

  if (p === '/api/arcade/score' && m === 'POST') {
    const body = await readJson(req);
    const game = arcadeGame(body.game);
    const score = Number(body.score);
    if (!game) return sendJson(res, 404, { error: 'not_found' });
    if (!Number.isInteger(score) || score < 0 || score > game.max)
      return sendJson(res, 400, { error: 'bad_score' });
    const r = recordArcade(prof, game, score);
    if (r.record || r.achKey) store.save();
    const ach = r.achKey ? room.profiles.achInfo(r.achKey, !!lobby?.sfw) : null;
    const items = r.achKey ? shop.itemsFor(r.achKey) : [];
    return sendJson(res, 200, {
      best: r.best,
      record: r.record,
      ...(ach ? { ach: { ...ach, first: true, ...(items.length ? { items } : {}) } } : {}),
    });
  }

  // ------------------------------------------------------------ accessory shop & titles
  // SFW lobbies hide adult items completely
  const sfw = { sfw: !!lobby?.sfw };
  if (p === '/api/shop' && m === 'GET') return sendJson(res, 200, shop.listing(prof, sfw));

  if (p === '/api/shop/buy' && m === 'POST') {
    const body = await readJson(req);
    const err = shop.buy(prof, body.id);
    if (err) return sendJson(res, err === 'not_found' ? 404 : 409, { error: err });
    store.save();
    return sendJson(res, 200, {
      profile: room.publicProfile(prof, !!lobby?.sfw),
      shop: shop.listing(prof, sfw),
    });
  }

  if (p === '/api/profile/equip' && m === 'POST') {
    const body = await readJson(req);
    const err = shop.equip(
      prof,
      String(body.slot || ''),
      body.id === null || body.id === undefined ? null : String(body.id),
      sfw,
    );
    if (err) return sendJson(res, err === 'locked' ? 403 : 400, { error: err });
    store.save();
    room.profileChanged(prof.id);
    return sendJson(res, 200, { profile: room.publicProfile(prof, !!lobby?.sfw) });
  }

  if (p === '/api/profile/title' && m === 'POST') {
    const body = await readJson(req);
    const err = shop.setTitle(
      prof,
      body.key === null || body.key === undefined ? null : String(body.key),
    );
    if (err) return sendJson(res, 403, { error: err });
    store.save();
    room.profileChanged(prof.id);
    return sendJson(res, 200, { profile: room.publicProfile(prof, !!lobby?.sfw) });
  }

  return sendJson(res, 404, { error: 'not_found' });
}
