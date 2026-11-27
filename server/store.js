import fs from 'node:fs';
import path from 'node:path';
import { randomId } from './util.js';

/**
 * Tiny JSON-file database. Everything lives in memory and is flushed (debounced) to <dataDir>/db.json.
 */
export class Store {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'db.json');
    fs.mkdirSync(dir, { recursive: true });
    this.data = { version: 1, profiles: {}, devices: {}, gameData: {} };
    if (fs.existsSync(this.file)) {
      try {
        Object.assign(this.data, JSON.parse(fs.readFileSync(this.file, 'utf8')));
      } catch (e) {
        const backup = `${this.file}.corrupt-${Date.now()}`;
        console.error(`[store] db.json konnte nicht gelesen werden, Sicherung unter ${backup}`, e);
        fs.copyFileSync(this.file, backup);
      }
    }
    this.timer = null;
  }

  save() {
    if (this.timer) return;
    this.timer = setTimeout(() => this.flush(), 300);
  }

  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 1));
    fs.renameSync(tmp, this.file);
  }

  profile(id) {
    return (id && this.data.profiles[id]) || null;
  }

  profiles() {
    return Object.values(this.data.profiles).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  }

  findByName(name) {
    const n = name.toLocaleLowerCase('de');
    return this.profiles().find((p) => p.name.toLocaleLowerCase('de') === n) || null;
  }

  createProfile({ name, color }) {
    const p = {
      id: randomId(9),
      name,
      color,
      image: 0,
      createdAt: Date.now(),
      stats: { gamesPlayed: 0, gamesWon: 0, games: {} },
      achievements: {},
    };
    this.data.profiles[p.id] = p;
    this.save();
    return p;
  }

  deleteProfile(id) {
    delete this.data.profiles[id];
    for (const d of Object.values(this.data.devices)) if (d.profileId === id) d.profileId = null;
    this.save();
  }

  /** Bind a device to a profile and unbind any other device from it. */
  bindDevice(hash, profileId) {
    for (const [h, d] of Object.entries(this.data.devices)) {
      if (h !== hash && profileId && d.profileId === profileId) d.profileId = null;
    }
    if (this.data.devices[hash]) this.data.devices[hash].profileId = profileId;
    this.save();
  }

  gameData(gameId) {
    this.data.gameData[gameId] ??= {};
    return this.data.gameData[gameId];
  }
}
