import fs from 'node:fs';
import path from 'node:path';
import { exportTraining, listTraining } from './games/bowling/training.ts';
import { fileURLToPath } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  sendJson,
  readJson,
  clientIp,
  hostAllowed,
  cleanName,
  PALETTE,
  type HttpError,
} from './util.ts';
import { PIN_RE } from './auth.ts';
import type { Deps } from './types.ts';
import type { AdminModerator, AdminOverview } from '../shared/protocol.ts';
import { ModeratorService } from './moderator/index.ts';
import { EmoteError, MAX_UPLOAD_BYTES } from './emotelib.ts';

const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

interface StaticHelpers {
  serveFile(res: ServerResponse, file: string): boolean;
  serveStatic(res: ServerResponse, pathname: string): boolean;
  notFound(res: ServerResponse): void;
}

/**
 * Changing requests must come from the admin page itself: JSON (a cross-site form can't send it
 * without a preflight) and – when the browser says where it comes from – from this very host.
 */
function sameOrigin(req: IncomingMessage): boolean {
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) return false;
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

/**
 * The admin page (admin port, LAN only – see HOST_ALLOW): profiles (VIP on/off, delete, new VIP),
 * the open lobbies with their games (close them), Song Quiz downloads / YouTube cookies and the
 * running version. Hosting itself happens
 * on the start page of the player port (HOST → VIP login).
 */
export function createAdminApp(deps: Deps, { serveFile, serveStatic, notFound }: StaticHelpers) {
  const { config, i18n, store } = deps;
  const rooms = deps.rooms!;
  const startedAt = Date.now();

  /** The AI moderator panel (also without key: then it explains how to switch it on). */
  function moderatorAdmin(): AdminModerator {
    const svc =
      deps.moderator ?? new ModeratorService(config.moderator, store, { llm: null, tts: null });
    return svc.admin({
      game: (id) => i18n.t(`${id}.name`),
      vip: (id) => store.profile(id)?.name || '?',
    });
  }

  async function api(req: IncomingMessage, res: ServerResponse, p: string) {
    const m = req.method;
    if (p === '/api/admin/overview' && m === 'GET') {
      const overview: AdminOverview = {
        version: config.version,
        startedAt,
        profiles: rooms.adminProfiles(),
        lobbies: rooms.adminLobbies(),
        discord: deps.discord?.status() ?? null,
        moderator: moderatorAdmin(),
      };
      return sendJson(res, 200, overview);
    }
    // Bowling training data (training mode): the list and everything as one JSON file
    if (p === '/api/admin/bowling-training' && m === 'GET')
      return sendJson(res, 200, { throws: listTraining(config.dataDir) });
    if (p === '/api/admin/bowling-training/export' && m === 'GET') {
      const body = exportTraining(config.dataDir);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="bowling-training-${new Date().toISOString().slice(0, 10)}.json"`,
        'Cache-Control': 'no-store',
      });
      res.end(body);
      return;
    }
    // Song Quiz: yt-dlp downloads, YouTube cookies, every song's state
    if (p === '/api/admin/music' && m === 'GET') {
      if (!deps.music) return sendJson(res, 404, { error: 'music_off' });
      return sendJson(res, 200, deps.music.admin());
    }
    if (m !== 'GET' && !sameOrigin(req)) return sendJson(res, 403, { error: 'forbidden' });

    if (p.startsWith('/api/admin/music/')) {
      const music = deps.music;
      if (!music) return sendJson(res, 404, { error: 'music_off' });
      const action = p.slice('/api/admin/music/'.length);
      if (action === 'cookies' && m === 'POST') {
        // a whole browser export can be big
        const body = await readJson(req, 2 * 1024 * 1024);
        const r = music.setCookies(String(body.text ?? ''));
        if (r !== 'ok') return sendJson(res, 400, { error: r });
        return sendJson(res, 200, { ok: true, cookies: music.cookieInfo() });
      }
      if (action === 'cookies' && m === 'DELETE') {
        if (!music.removeCookies()) return sendJson(res, 404, { error: 'not_found' });
        return sendJson(res, 200, { ok: true });
      }
      if (action === 'test' && m === 'POST') return sendJson(res, 200, await music.testCookies());
      if (action === 'update' && m === 'POST') return sendJson(res, 200, await music.updateYtdlp());
      if (action === 'preload' && m === 'POST') {
        music.ensure(music.allSongs());
        return sendJson(res, 200, { ok: true });
      }
      if (action === 'retry-failed' && m === 'POST') {
        music.retryFailed(music.allSongs());
        return sendJson(res, 200, { ok: true });
      }
      if (action === 'song' && m === 'POST') {
        const body = await readJson(req);
        const what = body.action;
        if (what !== 'retry' && what !== 'redownload' && what !== 'video')
          return sendJson(res, 400, { error: 'bad_action' });
        const r = music.songAction(String(body.key ?? ''), what, String(body.video ?? ''));
        if (r !== 'ok') return sendJson(res, r === 'not_found' ? 404 : 400, { error: r });
        return sendJson(res, 200, { ok: true });
      }
    }

    // custom emotes (NAS folder + uploads): list, original picture for the crop editor
    const emotes = deps.media.emoteLib;
    if (p === '/api/admin/emotes' && m === 'GET') return sendJson(res, 200, emotes.admin());
    const src = p.match(/^\/api\/admin\/emotes\/([\w-]+)\/source$/);
    if (src && m === 'GET') {
      const f = emotes.source(src[1]);
      if (!f) return sendJson(res, 404, { error: 'not_found' });
      res.writeHead(200, { 'Content-Type': f.type, 'Cache-Control': 'no-store' });
      fs.createReadStream(f.file).pipe(res);
      return;
    }
    // the sticker editor's layers of an edited picture
    const proj = p.match(/^\/api\/admin\/emotes\/([\w-]+)\/project$/);
    if (proj && m === 'GET') {
      const f = emotes.project(proj[1]);
      if (!f) return sendJson(res, 404, { error: 'not_found' });
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      fs.createReadStream(f).pipe(res);
      return;
    }
    if (p.startsWith('/api/admin/emotes')) {
      try {
        // picture + edited frames + editor layers, base64 (a third bigger)
        const big = Math.ceil(MAX_UPLOAD_BYTES * 4 * 1.4);
        if (p === '/api/admin/emotes' && m === 'POST') {
          const body = await readJson(req, big);
          const emote =
            body.type === 'emoji' ? await emotes.addEmoji(body) : await emotes.upload(body);
          return sendJson(res, 200, { emote });
        }
        if (p === '/api/admin/emotes/rescan' && m === 'POST') {
          await emotes.load();
          return sendJson(res, 200, emotes.admin());
        }
        if (p === '/api/admin/emotes/settings' && m === 'POST')
          return sendJson(res, 200, { settings: await emotes.setSettings(await readJson(req)) });
        if (p === '/api/admin/emotes/order' && m === 'POST') {
          await emotes.reorder((await readJson(req)).ids);
          return sendJson(res, 200, { ok: true });
        }
        const one = p.match(/^\/api\/admin\/emotes\/([\w-]+)$/);
        if (one && m === 'POST')
          return sendJson(res, 200, { emote: await emotes.edit(one[1], await readJson(req, big)) });
        if (one && m === 'DELETE') {
          await emotes.remove(one[1]);
          return sendJson(res, 200, { ok: true });
        }
      } catch (e) {
        if (e instanceof EmoteError) return sendJson(res, e.status, { error: e.message });
        throw e;
      }
      return sendJson(res, 404, { error: 'not_found' });
    }

    // a new VIP profile – the first one can only be made here (phones need a lobby to make profiles)
    if (p === '/api/admin/profiles' && m === 'POST') {
      const body = await readJson(req);
      const name = cleanName(body.name);
      if (!name) return sendJson(res, 400, { error: 'name_empty' });
      if (store.findByName(name)) return sendJson(res, 409, { error: 'name_taken' });
      if (!PIN_RE.test(String(body.pin ?? ''))) return sendJson(res, 400, { error: 'bad_pin' });
      const created = store.createProfile({
        name,
        color: PALETTE[Math.floor(Math.random() * PALETTE.length)],
      });
      if (config.startGold > 0) created.gold = config.startGold;
      rooms.setVip(created.id, String(body.pin));
      return sendJson(res, 200, { profile: rooms.publicProfile(created) });
    }

    if (p === '/api/admin/vip' && m === 'POST') {
      const body = await readJson(req);
      const r = rooms.setVip(
        String(body.id || ''),
        body.pin === null ? null : String(body.pin ?? ''),
      );
      if (r !== 'ok') return sendJson(res, r === 'not_found' ? 404 : 400, { error: r });
      return sendJson(res, 200, { ok: true });
    }

    // limit a VIP's lobbies to SFW (no 18+ switch in their lobby)
    if (p === '/api/admin/sfw' && m === 'POST') {
      const body = await readJson(req);
      if (!rooms.setSfwOnly(String(body.id || ''), !!body.on))
        return sendJson(res, 404, { error: 'not_found' });
      return sendJson(res, 200, { ok: true });
    }

    const prof = p.match(/^\/api\/admin\/profiles\/([\w-]+)$/);
    if (prof && m === 'DELETE') {
      if (!rooms.deleteProfile(prof[1])) return sendJson(res, 404, { error: 'not_found' });
      return sendJson(res, 200, { ok: true });
    }

    // content tracking of a VIP: reset everything or one game (ns)
    if (p === '/api/admin/tracking/reset' && m === 'POST') {
      const body = await readJson(req);
      const id = String(body.id || '');
      if (!store.profile(id)) return sendJson(res, 404, { error: 'not_found' });
      store.resetTracking(id, typeof body.ns === 'string' && body.ns ? body.ns : undefined);
      return sendJson(res, 200, { ok: true });
    }

    // stop posting lobbies in a Discord channel (like /leave there)
    // AI moderator: one tiny real call (counts as a comment)
    if (p === '/api/admin/moderator/check' && m === 'POST') {
      if (!deps.moderator?.enabled) return sendJson(res, 404, { error: 'moderator_off' });
      return sendJson(res, 200, await deps.moderator.check());
    }
    if (p === '/api/admin/discord/unsubscribe' && m === 'POST') {
      const body = await readJson(req);
      if (!deps.discord) return sendJson(res, 404, { error: 'discord_off' });
      if (!deps.discord.unsubscribe(String(body.channelId || '')))
        return sendJson(res, 404, { error: 'not_found' });
      return sendJson(res, 200, { ok: true });
    }

    const close = p.match(/^\/api\/admin\/lobbies\/([A-Za-z]{5})\/close$/);
    if (close && m === 'POST') {
      const room = rooms.get(close[1]);
      if (!room) return sendJson(res, 404, { error: 'not_found' });
      rooms.close(room, 'killed');
      return sendJson(res, 200, { ok: true });
    }

    return sendJson(res, 404, { error: 'not_found' });
  }

  return async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const p = url.pathname;
      if (!hostAllowed(clientIp(req, false), config.hostAllow)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Die Admin-Seite ist nur im lokalen Netzwerk erreichbar.');
        return;
      }
      if (p.startsWith('/api/admin/')) return await api(req, res, p);
      if (req.method === 'GET' || req.method === 'HEAD') {
        if (p === '/' || p === '/index.html')
          return void serveFile(res, path.join(PUBLIC, 'admin.html'));
        if (p === '/i18n.json') return sendJson(res, 200, i18n.bundle());
        if (p === '/healthz') return sendJson(res, 200, { ok: true });
        // avatars etc. for the profile list
        if (
          p.startsWith('/media/') &&
          !p.startsWith('/media/songs/') &&
          !p.startsWith('/media/karaoke/')
        ) {
          if (deps.media.serve(res, p)) return;
          return notFound(res);
        }
        if (!p.startsWith('/api/') && serveStatic(res, p)) return;
      }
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
