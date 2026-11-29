import http from 'node:http';
import fs from 'node:fs';
import { config } from './config.js';
import { Store } from './store.js';
import { Media } from './media.js';
import { I18n } from './i18n.js';
import { Auth } from './auth.js';
import { RoomManager } from './rooms.js';
import { games } from './games/index.js';
import { buildRegistry } from './achievements.js';
import { createApp } from './app.js';
import { attachWs } from './ws.js';
import { MusicLibrary } from './music.js';
import { Shop } from './shop.js';
import { DemoManager } from './demo.js';

/** Fails early with a helpful message instead of a stack trace when a folder isn't writable. */
function checkWritable(dir, what) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.W_OK);
  } catch (e) {
    const uid = process.getuid?.();
    const gid = process.getgid?.();
    console.error(`[partypack] ${what} (${dir}) ist nicht beschreibbar: ${e.code || e.message}`);
    console.error(`[partypack] Der Server läuft als uid ${uid}, gid ${gid}. Lösungen:`);
    console.error('  - Container ohne --user starten: er passt die Rechte dann selbst an (PUID/PGID, Unraid: PUID=99 PGID=100)');
    console.error(`  - oder auf dem Host: chown -R ${uid}:${gid} <Ordner>`);
    process.exit(1);
  }
}
checkWritable(config.dataDir, 'Datenordner');
checkWritable(config.musicDir, 'Musikordner');

const store = new Store(config.dataDir);
const media = new Media(config, store);
await media.prepare();
const i18n = new I18n(config.lang, games);
const auth = new Auth(store, config);
const achievements = buildRegistry(games, i18n.t);
const deps = { config, store, media, i18n, auth, games, achievements };
deps.shop = new Shop(deps);
deps.music = new MusicLibrary(config, () => deps.rooms?.settingsChanged('songs'));
// every TV opens its own lobby (see server/rooms.js)
deps.rooms = new RoomManager(deps);
deps.demos = new DemoManager(deps);
deps.music.init().catch((e) => console.error('[music]', e));

const servers = [];
for (const [role, port] of [['player', config.playerPort], ['host', config.hostPort]]) {
  const server = http.createServer(createApp(role, deps));
  attachWs(server, role, deps);
  server.listen(port, () => console.log(`[partypack] ${role === 'host' ? 'Host (nur LAN)' : 'Spieler'} auf Port ${port}`));
  servers.push(server);
}
console.log(`[partypack] Host-Bildschirm öffnen: http://<server>:${config.hostPort}/ (jede Lobby hat ihre eigene Adresse)`);

function shutdown() {
  console.log('[partypack] Beende…');
  try { store.flush(); } catch (e) { console.error(e); }
  for (const s of servers) s.close();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
