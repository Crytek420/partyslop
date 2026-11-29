import fs from 'node:fs';
import path from 'node:path';
import { randomId } from './util.ts';
import type { DbData, Profile } from './types.ts';

/**
 * Tiny JSON-file database. Everything lives in memory and is flushed (debounced) to <dataDir>/db.json.
 * Without a folder (dir = null) nothing is ever written – used by the demo rooms.
 */
export class Store {
  dir: string | null;
  file: string | null;
  data: DbData = { version: 1, profiles: {}, devices: {}, hostSessions: {}, gameData: {} };
  timer: NodeJS.Timeout | null = null;
  /** profiles that only live in memory (lobby bots): never saved and not in profiles() */
  transient = new Map<string, Profile>();

  constructor(dir: string | null) {
    this.dir = dir;
    this.file = dir ? path.join(dir, 'db.json') : null;
    if (!dir || !this.file) return;
    fs.mkdirSync(dir, { recursive: true });
    if (fs.existsSync(this.file)) {
      try {
        Object.assign(this.data, JSON.parse(fs.readFileSync(this.file, 'utf8')));
      } catch (e) {
        const backup = `${this.file}.corrupt-${Date.now()}`;
        console.error(`[store] db.json konnte nicht gelesen werden, Sicherung unter ${backup}`, e);
        fs.copyFileSync(this.file, backup);
      }
    }
  }

  save() {
    if (this.timer || !this.file) return;
    this.timer = setTimeout(() => this.flush(), 300);
  }

  flush() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.file) return;
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 1));
    fs.renameSync(tmp, this.file);
  }

  profile(id: string | null | undefined): Profile | null {
    return (id && (this.data.profiles[id] || this.transient.get(id))) || null;
  }

  profiles(): Profile[] {
    return Object.values(this.data.profiles).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  }

  findByName(name: string): Profile | null {
    const n = name.toLocaleLowerCase('de');
    return this.profiles().find((p) => p.name.toLocaleLowerCase('de') === n) || null;
  }

  createProfile({ name, color }: { name: string; color: string }): Profile {
    const p: Profile = {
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

  deleteProfile(id: string) {
    delete this.data.profiles[id];
    for (const d of Object.values(this.data.devices)) if (d.profileId === id) d.profileId = null;
    for (const [h, s] of Object.entries(this.data.hostSessions)) if (s.profileId === id) delete this.data.hostSessions[h];
    this.save();
  }

  /** Bind a device to a profile and unbind any other device from it. */
  bindDevice(hash: string, profileId: string | null) {
    for (const [h, d] of Object.entries(this.data.devices)) {
      if (h !== hash && profileId && d.profileId === profileId) d.profileId = null;
    }
    if (this.data.devices[hash]) this.data.devices[hash].profileId = profileId;
    this.save();
  }

  gameData(gameId: string): Record<string, any> {
    this.data.gameData[gameId] ??= {};
    return this.data.gameData[gameId];
  }
}
