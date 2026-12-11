import {
  buildCard,
  cardPlayers,
  rosterKey,
  ROSTER_FILE,
  type LobbySnapshot,
  type Translate,
} from './card.ts';
import { renderRoster } from './roster.ts';
import type { DiscordChannel, DiscordState, LobbyEvent } from '../types.ts';
import type { SnapPlayer } from './card.ts';

/**
 * Keeps the lobby cards in Discord in line with the open lobbies: one message per
 * (visible open lobby × subscribed channel). Every change of a lobby schedules `sync(code)`, which
 * posts missing cards, edits outdated ones and deletes cards that are no longer wanted (lobby
 * closed or hidden, channel left). Talks to Discord only through a DiscordTransport, so this part
 * is tested without discord.js.
 */

export interface OutMessage {
  components: unknown[];
  flags: number;
  files: { name: string; data: Buffer }[];
}

export interface DiscordTransport {
  /** posts a message, returns its id */
  send(channelId: string, msg: OutMessage): Promise<string>;
  /** replaces a message (components and attachments) */
  edit(channelId: string, messageId: string, msg: OutMessage): Promise<void>;
  remove(channelId: string, messageId: string): Promise<void>;
}

export interface LobbySource {
  /** codes of the open lobbies */
  codes(): string[];
  /** null: the lobby is closed (or doesn't exist) */
  snapshot(code: string): LobbySnapshot | null;
}

export interface PosterOptions {
  t: Translate;
  /** upload selfies (DISCORD_AVATARS) */
  avatars?: boolean;
  /** at most one sync per lobby in this time (Discord: ~5 edits per 5 s and channel) */
  throttleMs?: number;
  /** changes within this time are bundled (players often join in bursts) */
  coalesceMs?: number;
  /** after a restart: how long cards of lobbies that don't exist (yet) are kept */
  graceMs?: number;
  render?: (players: SnapPlayer[], opts: { avatars: boolean }) => Promise<Buffer>;
  save?: () => void;
  log?: (...a: unknown[]) => void;
}

/** Discord API error codes */
const UNKNOWN_CHANNEL = 10003;
const UNKNOWN_MESSAGE = 10008;
const MISSING_ACCESS = 50001;
const MISSING_PERMISSIONS = 50013;
const CANNOT_SEND = 50008;
const GONE_CHANNEL = new Set([UNKNOWN_CHANNEL, MISSING_ACCESS, MISSING_PERMISSIONS, CANNOT_SEND]);

const errCode = (e: unknown) => Number((e as { code?: unknown })?.code) || 0;

export class LobbyPoster {
  state: DiscordState;
  source: LobbySource;
  transport: DiscordTransport | null = null;
  t: Translate;
  avatars: boolean;
  throttleMs: number;
  coalesceMs: number;
  graceMs: number;
  render: NonNullable<PosterOptions['render']>;
  save: () => void;
  log: (...a: unknown[]) => void;
  /** `${code}:${channel}` → hash of the card that message shows */
  applied = new Map<string, string>();
  /** code → the rendered roster */
  rosters = new Map<string, { key: string; png: Buffer }>();
  timers = new Map<string, { at: number; timer: NodeJS.Timeout }>();
  lastSync = new Map<string, number>();
  running = new Map<string, Promise<void>>();
  /** cards from before a restart whose lobby isn't open (yet) – kept until graceUntil */
  leftover = new Set<string>();
  graceUntil = 0;
  graceTimer: NodeJS.Timeout | null = null;

  constructor(state: DiscordState, source: LobbySource, opts: PosterOptions) {
    this.state = state;
    this.source = source;
    this.t = opts.t;
    this.avatars = opts.avatars ?? true;
    this.throttleMs = opts.throttleMs ?? 3000;
    this.coalesceMs = opts.coalesceMs ?? 500;
    this.graceMs = opts.graceMs ?? 120_000;
    this.render = opts.render ?? renderRoster;
    this.save = opts.save ?? (() => {});
    this.log = opts.log ?? ((...a) => console.log('[discord]', ...a));
  }

  /** The bot is online: catch up with everything that happened while it was away. */
  attach(transport: DiscordTransport) {
    this.transport = transport;
    const open = new Set(this.source.codes());
    this.leftover = new Set(Object.keys(this.state.messages).filter((c) => !open.has(c)));
    this.graceUntil = Date.now() + this.graceMs;
    if (this.graceTimer) clearTimeout(this.graceTimer);
    if (this.leftover.size) {
      this.graceTimer = setTimeout(() => {
        for (const c of this.leftover) this.schedule(c);
      }, this.graceMs + 10);
      this.graceTimer.unref?.();
    }
    for (const code of open) this.schedule(code);
  }

  detach() {
    this.transport = null;
    for (const { timer } of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    if (this.graceTimer) clearTimeout(this.graceTimer);
    this.graceTimer = null;
  }

  onLobby(ev: LobbyEvent) {
    if (ev.type === 'rekey') {
      const msgs = this.state.messages[ev.old];
      if (msgs) {
        this.state.messages[ev.code] = msgs;
        delete this.state.messages[ev.old];
        for (const ch of Object.keys(msgs)) {
          const h = this.applied.get(`${ev.old}:${ch}`);
          this.applied.delete(`${ev.old}:${ch}`);
          if (h) this.applied.set(`${ev.code}:${ch}`, h);
        }
        this.save();
      }
      const roster = this.rosters.get(ev.old);
      this.rosters.delete(ev.old);
      if (roster) this.rosters.set(ev.code, roster);
      this.schedule(ev.code);
      return;
    }
    this.leftover.delete(ev.code);
    // open/close right away, ordinary changes are bundled and throttled
    this.schedule(ev.code, ev.type === 'change' ? this.coalesceMs : 0, ev.type === 'change');
  }

  // ------------------------------------------------------------ channels

  subscribe(channelId: string, info: DiscordChannel): 'ok' | 'already' {
    if (this.state.channels[channelId]) return 'already';
    this.state.channels[channelId] = info;
    this.save();
    for (const code of this.source.codes()) this.schedule(code);
    return 'ok';
  }

  unsubscribe(channelId: string): boolean {
    if (!this.state.channels[channelId]) return false;
    delete this.state.channels[channelId];
    this.save();
    for (const [code, msgs] of Object.entries(this.state.messages))
      if (msgs[channelId]) this.schedule(code);
    return true;
  }

  /** Number of channels that show this lobby. */
  channelsOf(code: string): number {
    return Object.keys(this.state.messages[code] || {}).length;
  }

  // ------------------------------------------------------------ scheduling

  /**
   * Syncs a lobby after `delay` ms – throttled: never sooner than throttleMs after its last sync
   * (unless `throttle` is false: opening, closing, hiding go out right away).
   */
  schedule(code: string, delay = 0, throttle = false) {
    if (!this.transport) return;
    let at = Date.now() + delay;
    if (throttle) at = Math.max(at, (this.lastSync.get(code) ?? 0) + this.throttleMs);
    const pending = this.timers.get(code);
    if (pending && pending.at <= at) return;
    if (pending) clearTimeout(pending.timer);
    const timer = setTimeout(() => this.run(code), Math.max(0, at - Date.now()));
    timer.unref?.();
    this.timers.set(code, { at, timer });
  }

  /** Runs the sync of a lobby – one at a time per lobby. */
  run(code: string): Promise<void> {
    this.timers.delete(code);
    this.lastSync.set(code, Date.now());
    const chain = (this.running.get(code) ?? Promise.resolve())
      .then(() => this.sync(code))
      .catch((e) => this.log(`Lobby ${code}:`, (e as Error)?.message || e));
    this.running.set(code, chain);
    void chain.finally(() => {
      if (this.running.get(code) === chain) this.running.delete(code);
    });
    return chain;
  }

  /** Runs everything that is scheduled now and waits until nothing is left (tests, shutdown). */
  async idle() {
    for (let i = 0; i < 20 && (this.timers.size || this.running.size); i++) {
      for (const code of [...this.timers.keys()]) {
        clearTimeout(this.timers.get(code)!.timer);
        void this.run(code);
      }
      await Promise.all([...this.running.values()]);
    }
  }

  // ------------------------------------------------------------ sync

  async sync(code: string) {
    const tr = this.transport;
    if (!tr) return;
    const snap = this.source.snapshot(code);
    // after a restart the TV reopens its lobby with the same code: keep the card for a while
    if (!snap && this.leftover.has(code) && Date.now() < this.graceUntil) return;
    if (!snap) this.leftover.delete(code);
    const want = snap && !snap.hidden && snap.joinBase ? Object.keys(this.state.channels) : [];
    const msgs = this.state.messages[code] || {};
    let dirty = false;

    for (const [ch, id] of Object.entries(msgs)) {
      if (want.includes(ch)) continue;
      try {
        await tr.remove(ch, id);
      } catch (e) {
        if (errCode(e) !== UNKNOWN_MESSAGE && !GONE_CHANNEL.has(errCode(e)))
          this.log(`Löschen in Kanal ${ch}:`, (e as Error)?.message || e);
      }
      delete msgs[ch];
      this.applied.delete(`${code}:${ch}`);
      dirty = true;
    }

    if (snap && want.length) {
      const card = buildCard(snap, this.t);
      const files: OutMessage['files'] = [];
      if (card.roster) {
        const players = cardPlayers(snap);
        const key = rosterKey(players);
        let roster = this.rosters.get(code);
        if (roster?.key !== key) {
          roster = { key, png: await this.render(players, { avatars: this.avatars }) };
          this.rosters.set(code, roster);
        }
        files.push({ name: ROSTER_FILE, data: roster.png });
      }
      const out: OutMessage = { components: card.components, flags: card.flags, files };
      for (const ch of want) {
        // the channel may have been dropped by an error in this very loop
        if (!this.state.channels[ch]) continue;
        const key = `${code}:${ch}`;
        if (msgs[ch] && this.applied.get(key) === card.hash) continue;
        try {
          if (msgs[ch]) {
            try {
              await tr.edit(ch, msgs[ch], out);
            } catch (e) {
              // somebody deleted the card: post it again
              if (errCode(e) !== UNKNOWN_MESSAGE) throw e;
              msgs[ch] = await tr.send(ch, out);
            }
          } else {
            msgs[ch] = await tr.send(ch, out);
          }
          this.applied.set(key, card.hash);
          dirty = true;
        } catch (e) {
          if (GONE_CHANNEL.has(errCode(e))) {
            // deleted channel or the bot lost its rights there: stop posting
            this.log(
              `Kanal ${this.state.channels[ch]?.channelName ?? ch} nicht mehr erreichbar (${errCode(e)}) – abgemeldet`,
            );
            delete this.state.channels[ch];
            delete msgs[ch];
            this.applied.delete(key);
            dirty = true;
          } else {
            this.log(`Lobby ${code} in Kanal ${ch}:`, (e as Error)?.message || e);
          }
        }
      }
    }

    if (Object.keys(msgs).length) this.state.messages[code] = msgs;
    else if (this.state.messages[code]) {
      delete this.state.messages[code];
      dirty = true;
    }
    if (!snap) {
      this.rosters.delete(code);
      this.lastSync.delete(code);
    }
    if (dirty) this.save();
  }
}
