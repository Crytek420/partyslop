import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readJson(file) {
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
}

/**
 * Translations. Core strings live in /i18n/<lang>.json, each game ships its own
 * server/games/<id>/i18n/<lang>.json which is merged under the key <id>.
 * Missing languages fall back to German.
 */
export class I18n {
  constructor(lang, games) {
    this.lang = lang;
    this.dict = readJson(path.join(ROOT, 'i18n', `${lang}.json`)) || readJson(path.join(ROOT, 'i18n', 'de.json'));
    for (const g of games.values()) {
      const dir = path.join(ROOT, 'server', 'games', g.id, 'i18n');
      this.dict[g.id] = readJson(path.join(dir, `${lang}.json`)) || readJson(path.join(dir, 'de.json')) || {};
    }
    this.t = this.t.bind(this);
  }

  bundle() {
    return this.dict;
  }

  t(key, params = {}) {
    const s = key.split('.').reduce((o, k) => (o == null ? o : o[k]), this.dict);
    if (typeof s !== 'string') return key;
    return s.replace(/\{(\w+)\}/g, (_, k) => (params[k] ?? `{${k}}`));
  }
}
