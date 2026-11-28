import { WebSocketServer } from 'ws';
import { clientIp, hostAllowed } from './util.js';

export function attachWs(server, role, deps) {
  const { config, room, auth, store } = deps;
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://localhost');
    // demo mode (player port only): no login, an isolated room with bots – see server/demo.js
    const demo = role === 'player' && url.pathname === '/ws/demo';
    if (url.pathname !== '/ws' && !demo) return socket.destroy();
    if (role === 'host' && !hostAllowed(clientIp(req, false), config.hostAllow)) return socket.destroy();
    // Block cross-site websocket hijacking
    const origin = req.headers.origin;
    if (origin && !config.trustProxy) {
      try {
        if (new URL(origin).host !== req.headers.host) return socket.destroy();
      } catch {
        return socket.destroy();
      }
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.isAlive = true;
      ws.on('pong', () => { ws.isAlive = true; });
      ws.on('error', () => {});
      if (demo) {
        deps.demos.start(ws, String(url.searchParams.get('game') || ''), clientIp(req, config.trustProxy));
        return;
      }
      const handle = (fn) => async (data) => {
        let msg;
        try {
          msg = JSON.parse(data);
        } catch {
          return;
        }
        if (!msg || typeof msg !== 'object') return;
        try {
          await fn(msg);
        } catch (e) {
          console.error(`[ws:${role}]`, e);
        }
      };

      if (role === 'host') {
        ws.hostHeader = req.headers.host;
        room.addHost(ws);
        ws.on('message', handle((msg) => room.onHostMessage(ws, msg)));
        ws.on('close', () => room.removeHost(ws));
        return;
      }

      const dev = auth.device(req);
      if (!dev) return ws.close(4002, 'unauthorized');
      const pid = dev.rec.profileId;
      if (!pid || !store.profile(pid)) return ws.close(4001, 'no_profile');
      room.addPlayer(ws, pid);
      ws.on('message', handle((msg) => room.onPlayerMessage(ws, msg)));
      ws.on('close', () => room.removePlayer(ws));
    });
  });

  const iv = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, 25_000);
  iv.unref();
  return wss;
}
