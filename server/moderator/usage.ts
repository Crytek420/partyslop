/**
 * What the AI moderator used: the limit (comments per hour / day), counters per day, game and VIP
 * (stored in db.json) and the last comments (memory only) – for the admin page. Costs are
 * estimates from a price table (USD per million tokens / characters), see MODERATOR_PRICE_*.
 */
import type { Config } from '../config.ts';
import type { Store } from '../store.ts';
import type { ModUsageCounters, ModUsageEntry } from '../../shared/protocol.ts';

/** USD per million input / output tokens (list prices; thinking counts as output). */
const PRICES: [RegExp, number, number][] = [
  [/^claude-fable-5-2/, 8, 40],
  [/^claude-(fable|mythos)-5/, 10, 50],
  [/^claude-opus-5-5/, 4, 20],
  [/^claude-opus-(5|4-[5-9])/, 5, 25],
  [/^claude-sonnet/, 2, 10],
  [/^claude-haiku-5/, 0.1, 0.5],
  [/^claude-haiku-4/, 1, 5],
  [/^gpt-4\.1-mini/, 0.4, 1.6],
  [/^gpt-4\.1-nano/, 0.1, 0.4],
  [/^gpt-4\.1/, 2, 8],
  [/^gpt-4o-mini/, 0.15, 0.6],
  [/^gpt-4o/, 2.5, 10],
];
/**
 * USD per million characters of speech (estimate: ~1000 characters per minute). gpt-4o-mini-tts:
 * 12 USD per 1M audio tokens ≈ 0.015 USD/min ≈ 15; gpt-realtime-2.1-mini: 20 USD per 1M audio
 * tokens ≈ 25 (+ a few text tokens for the instructions).
 */
const ttsPriceOf = (model: string) => (/^(tts-|gpt-4o-mini-tts)/.test(model) ? 15 : 25);
const KEEP_DAYS = 60;
const RECENT = 25;

export const emptyCounters = (): ModUsageCounters => ({
  comments: 0,
  said: 0,
  calls: 0,
  inTokens: 0,
  outTokens: 0,
  images: 0,
  ttsCalls: 0,
  ttsChars: 0,
  errors: 0,
  spoilers: 0,
  costUsd: 0,
});

/** Stored in db.json (`moderatorUsage`). */
export interface StoredUsage {
  /** the limit: comments in the current hour / day */
  hour: number;
  hourCount: number;
  day: string;
  dayCount: number;
  /** YYYY-MM-DD → counters (the last KEEP_DAYS days) */
  days?: Record<string, ModUsageCounters>;
  total?: ModUsageCounters & { since: number };
  /** game id → counters */
  games?: Record<string, ModUsageCounters>;
  /** VIP profile id → counters */
  vips?: Record<string, ModUsageCounters>;
}

/** One comment attempt as it is recorded. */
export interface UsageRecord {
  lobby: string;
  /** VIP profile id (counters) and name (log) */
  vip: string | null;
  vipName?: string | null;
  game: string | null;
  kind: string;
  outcome: ModUsageEntry['outcome'];
  text?: string;
  error?: string;
  ms: number;
  inTokens: number;
  outTokens: number;
  image: boolean;
  ttsChars: number;
}

const localDay = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export class ModeratorUsage {
  cfg: Config['moderator'];
  store: Store;
  recent: ModUsageEntry[] = [];
  lastError: { at: number; message: string } | null = null;

  constructor(cfg: Config['moderator'], store: Store) {
    this.cfg = cfg;
    this.store = store;
  }

  data(): StoredUsage {
    const now = new Date();
    const hour = Math.floor(now.getTime() / 3_600_000);
    const day = localDay(now);
    const u = (this.store.data.moderatorUsage ??= {
      hour,
      hourCount: 0,
      day,
      dayCount: 0,
    }) as StoredUsage;
    if (u.hour !== hour) Object.assign(u, { hour, hourCount: 0 });
    if (u.day !== day) Object.assign(u, { day, dayCount: 0 });
    return u;
  }

  get limited(): boolean {
    const u = this.data();
    return (
      (this.cfg.maxPerHour > 0 && u.hourCount >= this.cfg.maxPerHour) ||
      (this.cfg.maxPerDay > 0 && u.dayCount >= this.cfg.maxPerDay)
    );
  }

  /** Counts one comment against the limit; false if it is reached. */
  take(): boolean {
    if (this.limited) return false;
    const u = this.data();
    u.hourCount++;
    u.dayCount++;
    this.store.save();
    return true;
  }

  /** USD per million input / output tokens of the chat model (null: unknown model). */
  prices(): { in: number; out: number; tts: number } | null {
    const { priceIn, priceOut, ttsPrice, model, ttsModel } = this.cfg;
    const known = PRICES.find(([re]) => re.test(model));
    const pin = priceIn ?? known?.[1];
    const pout = priceOut ?? known?.[2];
    if (pin === undefined || pout === undefined) return null;
    return { in: pin, out: pout, tts: ttsPrice ?? ttsPriceOf(ttsModel) };
  }

  cost(inTokens: number, outTokens: number, ttsChars: number): number {
    const p = this.prices();
    if (!p) return 0;
    return (inTokens * p.in + outTokens * p.out + ttsChars * p.tts) / 1e6;
  }

  record(r: UsageRecord) {
    const costUsd = this.cost(r.inTokens, r.outTokens, r.ttsChars);
    const add = (c: ModUsageCounters) => {
      c.comments++;
      if (r.outcome === 'said') c.said++;
      if (r.inTokens || r.outTokens) c.calls++;
      c.inTokens += r.inTokens;
      c.outTokens += r.outTokens;
      if (r.image) c.images++;
      if (r.ttsChars) {
        c.ttsCalls++;
        c.ttsChars += r.ttsChars;
      }
      if (r.outcome === 'error') c.errors++;
      if (r.outcome === 'spoiler') c.spoilers++;
      c.costUsd += costUsd;
    };
    const u = this.data();
    const days = (u.days ??= {});
    add((days[u.day] ??= emptyCounters()));
    for (const d of Object.keys(days).sort().slice(0, -KEEP_DAYS)) delete days[d];
    if (!u.total) u.total = { ...emptyCounters(), since: Date.now() };
    add(u.total);
    if (r.game) add(((u.games ??= {})[r.game] ??= emptyCounters()));
    if (r.vip) add(((u.vips ??= {})[r.vip] ??= emptyCounters()));
    this.store.save();
    if (r.error) this.lastError = { at: Date.now(), message: r.error };
    this.recent = [
      {
        at: Date.now(),
        lobby: r.lobby,
        vip: r.vipName ?? null,
        game: r.game,
        kind: r.kind,
        outcome: r.outcome,
        text: r.text,
        error: r.error,
        ms: r.ms,
        inTokens: r.inTokens,
        outTokens: r.outTokens,
        image: r.image,
        audio: r.ttsChars > 0,
        costUsd,
      },
      ...this.recent,
    ].slice(0, RECENT);
  }

  /** Sum of the counters of the last `n` days (including today). */
  lastDays(n: number): ModUsageCounters {
    const u = this.data();
    const out = emptyCounters();
    const from = localDay(new Date(Date.now() - (n - 1) * 86_400_000));
    for (const [d, c] of Object.entries(u.days || {})) {
      if (d < from) continue;
      for (const k of Object.keys(out) as (keyof ModUsageCounters)[]) out[k] += c[k];
    }
    return out;
  }
}
