import http from 'node:http';
import { config } from './config.js';
import { Store } from './store.js';
import { Media } from './media.js';
import { I18n } from './i18n.js';
import { Auth } from './auth.js';
import { Room } from './room.js';
import { games } from './games/index.js';
import { buildRegistry } from './achievements.js';
import { createApp } from './app.js';
import { attachWs } from './ws.js';
import { MusicLibrary } from './music.js';

const store = new Store(config.dataDir);
const media = new Media(config, store);
await media.prepare();
const i18n = new I18n(config.lang, games);
const auth = new Auth(store, config);
const achievements = buildRegistry(games, i18n.t);
const deps = { config, store, media, i18n, auth, games, achievements };
deps.music = new MusicLibrary(config, () => deps.room?.settingsChanged('songs'));
deps.room = new Room(deps);
deps.music.init().catch((e) => console.error('[music]', e));

const servers = [];
for (const [role, port] of [['player', config.playerPort], ['host', config.hostPort]]) {
  const server = http.createServer(createApp(role, deps));
  attachWs(server, role, deps);
  server.listen(port, () => console.log(`[partypack] ${role === 'host' ? 'Host (nur LAN)' : 'Spieler'} auf Port ${port}`));
  servers.push(server);
}
console.log(`[partypack] Raum-Code: ${deps.room.code}`);

function shutdown() {
  console.log('[partypack] Beende…');
  try { store.flush(); } catch (e) { console.error(e); }
  for (const s of servers) s.close();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
