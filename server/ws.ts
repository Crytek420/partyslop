import type { Server } from 'node:http';
import { WebSocketServer, type RawData } from 'ws';
import { clientIp } from './util.ts';
import type { Deps, Socket } from './types.ts';
import type { HostToServer, PlayerToServer } from '../shared/protocol.ts';

export function attachWs(server: Server, role: 'player' | 'host', deps: Deps): WebSocketServer {
  const { config, auth, store } = deps;
  const rooms = deps.rooms!;
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    // demo mode (player port only): no login, an isolated room with bots – see server/demo.ts
    const demo = url.pathname === '/ws/demo';
    // the host screen of a lobby (/host/<CODE>) – needs a VIP host login, see Auth.hostSession
    const hosting = url.pathname === '/ws/host';
    // the read-only TV view (/tv/<CODE>): any device that entered the lobby code
    const viewing = url.pathname === '/ws/tv';
    // the admin port has no websockets (the admin page polls its overview)
    if (role !== 'player' || (url.pathname !== '/ws' && !demo && !hosting && !viewing))
      return socket.destroy();
    // Block cross-site websocket hijacking
    const origin = req.headers.origin;
    if (origin && !config.trustProxy) {
      try {
        if (new URL(origin).host !== req.headers.host) return socket.destroy();
      } catch {
        return socket.destroy();
      }
    }
    wss.handleUpgrade(req, socket, head, (client) => {
      const ws: Socket = client;
      ws.isAlive = true;
      ws.on('pong', () => {
        ws.isAlive = true;
      });
      ws.on('error', () => {});
      if (demo) {
        deps.demos!.start(
          ws,
          String(url.searchParams.get('game') || ''),
          clientIp(req, config.trustProxy),
        );
        return;
      }
      // messages are untrusted JSON: parsed here, every handler checks the fields it uses
      const handle =
        <M>(fn: (msg: M) => unknown) =>
        async (data: RawData) => {
          let msg;
          try {
            msg = JSON.parse(String(data));
          } catch {
            return;
          }
          if (!msg || typeof msg !== 'object') return;
          try {
            await fn(msg);
          } catch (e) {
            console.error(`[ws:${hosting ? 'host' : 'player'}]`, e);
          }
        };

      if (hosting) {
        const session = auth.hostSession(req);
        if (!session) return ws.close(4401, 'host_login');
        // the lobby in the URL (/host/ABCDE) – only its VIP may show it
        const room = rooms.forHost(url.searchParams.get('room'), session.rec.profileId);
        if (!room) return ws.close(4403, 'not_owner');
        session.rec.lastSeen = Date.now();
        ws.hostHeader = req.headers.host;
        ws.hostPid = session.rec.profileId;
        room.addHost(ws);
        ws.on(
          'message',
          handle((msg: HostToServer) => {
            room.hostAlive(ws);
            return room.onHostMessage(ws, msg);
          }),
        );
        ws.on('close', () => room.removeHost(ws));
        return;
      }

      if (viewing) {
        const dev = auth.device(req);
        if (!dev) return ws.close(4002, 'unauthorized');
        const room = rooms.get(String(url.searchParams.get('room') || '').toUpperCase());
        if (!room) return ws.close(4004, 'closed');
        if (dev.rec.room !== room.code) return ws.close(4002, 'unauthorized');
        ws.hostHeader = req.headers.host;
        ws.viewer = true;
        room.addHost(ws);
        // read-only: only Kritzeln's canvas re-sync (needed to draw the picture so far) gets through
        ws.on(
          'message',
          handle((msg: HostToServer) => {
            if (msg.t === 'game' && (msg as { a?: unknown }).a === 'sync')
              return room.onHostMessage(ws, msg);
            return undefined;
          }),
        );
        ws.on('close', () => room.removeHost(ws));
        return;
      }

      const dev = auth.device(req);
      if (!dev) return ws.close(4002, 'unauthorized');
      const pid = dev.rec.profileId;
      if (!pid || !store.profile(pid)) return ws.close(4001, 'no_profile');
      // phones join the lobby they entered the code for
      const code = String(url.searchParams.get('room') || dev.rec.room || '').toUpperCase();
      const room = rooms.get(code);
      if (!room) return ws.close(4004, 'closed');
      if (dev.rec.room !== room.code) return ws.close(4002, 'unauthorized');
      // guest profiles only exist in their own lobby
      if (store.profile(pid)?.guest && !room.guests.has(pid)) return ws.close(4001, 'no_profile');
      const player = room.addPlayer(ws, pid);
      ws.on(
        'message',
        handle((msg: PlayerToServer) => room.onPlayerMessage(player, msg)),
      );
      ws.on('close', () => room.removePlayer(player));
    });
  });

  const iv = setInterval(() => {
    for (const ws of wss.clients as Set<Socket>) {
      if (!ws.isAlive) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, 10_000);
  iv.unref();
  return wss;
}
