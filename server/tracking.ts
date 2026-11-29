import type { Store } from './store.ts';
import type { ContentTrackData } from './types.ts';

/** Tracking bucket of rooms without a VIP owner (demo rooms). */
export const NO_OWNER = '_';

/**
 * Per-VIP content tracking: which content (questions, words, songs, …) was already used in the
 * lobbies of one VIP. Pickers prefer unused content; once a game has used up everything it can
 * pick from, a new cycle starts (counted in `resets`) and all content is available again,
 * in random order. The admin page shows the progress and can reset it per VIP.
 *
 * One tracker per room and namespace (usually the game id; games that share content share
 * the namespace, e.g. Quiz Poker uses the Schätzomat questions → 'quiz').
 */
export class ContentTrack {
  readonly ns: string;
  private store: Store;
  private owner: string;
  private d: ContentTrackData;
  private usedSet: Set<string>;
  /** every key the game could pick from (collected by the pickers) */
  readonly pool = new Set<string>();

  constructor(store: Store, owner: string | null, ns: string) {
    this.store = store;
    this.ns = ns;
    this.owner = owner || NO_OWNER;
    this.d = store.contentTrack(this.owner, ns);
    this.usedSet = new Set(this.d.used);
  }

  isUsed(key: string): boolean {
    return this.usedSet.has(key);
  }

  get resets(): number {
    return this.d.resets;
  }

  get usedCount(): number {
    return this.usedSet.size;
  }

  /** Remember what the game picks from (needed to notice that everything was used). */
  addPool(keys: Iterable<string>) {
    for (const k of keys) this.pool.add(k);
  }

  /**
   * Marks content as used. When this uses up the whole pool, a new cycle starts: the pool is
   * available again, except what was just used in this game (so the next game does not repeat it).
   */
  markUsed(keys: Iterable<string>) {
    const now = [...new Set(keys)];
    if (!now.length) return;
    // the admin may have reset the tracking while the game ran
    const d = this.store.contentTrack(this.owner, this.ns);
    if (d !== this.d) {
      this.d = d;
      this.usedSet = new Set(d.used);
    }
    for (const k of now) this.usedSet.add(k);
    if (this.pool.size && [...this.pool].every((k) => this.usedSet.has(k))) {
      this.d.resets++;
      this.d.lastReset = Date.now();
      for (const k of this.pool) this.usedSet.delete(k);
      // keep the just used ones blocked – unless that would block the whole pool again
      if (![...this.pool].every((k) => now.includes(k))) for (const k of now) this.usedSet.add(k);
    }
    this.d.used = [...this.usedSet];
    if (this.pool.size) this.d.total = this.pool.size;
    this.d.updatedAt = Date.now();
    this.store.save();
  }
}
