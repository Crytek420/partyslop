import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { GameDef } from './types.ts';

/** A nested translation dictionary (lists: e.g. canned bot answers, see I18n.list). */
export interface Dict {
  [key: string]: string | string[] | Dict;
}
export type TParams = Record<string, string | number>;
export type Translate = (key: string, params?: TParams) => string;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** The source language: complete, every other language falls back to it key by key. */
const BASE = 'de';

function readJson(file: string): Dict | null {
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
}

const isDict = (v: unknown): v is Dict => !!v && typeof v === 'object' && !Array.isArray(v);

/** `over` on top of `base`, nested objects merged (a partial translation keeps the rest German). */
function merge(base: Dict | null, over: Dict | null): Dict {
  const out: Dict = { ...base };
  for (const [k, v] of Object.entries(over || {}))
    out[k] = isDict(v) && isDict(out[k]) ? merge(out[k] as Dict, v) : v;
  return out;
}

/** Number/date locale of the server's language (`_locale` of the translation, e.g. "en-GB"). */
let currentLocale = 'de-DE';
export const locale = () => currentLocale;

/**
 * Translations. Core strings live in /i18n/<lang>.json, each game ships its own
 * server/games/<id>/i18n/<lang>.json which is merged under the key <id>.
 * Missing files or keys fall back to German.
 */
export class I18n {
  lang: string;
  dict: Dict;

  constructor(lang: string, games: Map<string, GameDef>) {
    this.lang = lang;
    const file = (dir: string, l: string) => readJson(path.join(dir, `${l}.json`));
    const pick = (dir: string) =>
      lang === BASE ? file(dir, BASE) || {} : merge(file(dir, BASE), file(dir, lang));
    this.dict = pick(path.join(ROOT, 'i18n'));
    for (const g of games.values())
      this.dict[g.id] = pick(path.join(ROOT, 'server', 'games', g.id, 'i18n'));
    if (typeof this.dict._locale === 'string') currentLocale = this.dict._locale;
  }

  bundle(): Dict {
    return this.dict;
  }

  private get(key: string): string | string[] | Dict | undefined {
    return key
      .split('.')
      .reduce<
        string | string[] | Dict | undefined
      >((o, k) => (isDict(o) ? o[k] : undefined), this.dict);
  }

  t: Translate = (key, params = {}) => {
    const s = this.get(key);
    if (typeof s !== 'string') return key;
    return s.replace(/\{(\w+)\}/g, (_, k: string) => String(params[k] ?? `{${k}}`));
  };

  /** A list of texts (e.g. `bots.lies`); empty if there is none. */
  list = (key: string): string[] => {
    const s = this.get(key);
    return Array.isArray(s) ? s.filter((x) => typeof x === 'string') : [];
  };
}
