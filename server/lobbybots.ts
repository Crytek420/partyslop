import { createBotBrain, type BotBrain } from './botbrain.ts';
import { BUILTIN_ITEMS, SLOTS, type Slot } from '../shared/items.ts';
import { randomId } from './util.ts';
import type { Room } from './room.ts';
import type { PlayerSocket, Profile } from './types.ts';

/** At most this many bots per lobby. */
export const MAX_BOTS = 8;
const NAMES = ['Bit', 'Byte', 'Pixel', 'Chip', 'Robo', 'Servo', 'Turbo', 'Gizmo'];
const COLORS = [
  '#3ee0d0',
  '#ff4f9a',
  '#ffd23f',
  '#b36bff',
  '#6fdc4a',
  '#4a8cff',
  '#ff9a3c',
  '#e05050',
];

/** A random outfit from the built-in shop items (bots and demo players show off the shop). */
export function randomOutfit(): Partial<Record<Slot, string>> {
  const equip: Partial<Record<Slot, string>> = {};
  for (const slot of SLOTS) {
    const items = BUILTIN_ITEMS.filter((it) => it.slot === slot);
    if (items.length && Math.random() < 0.6)
      equip[slot] = items[Math.floor(Math.random() * items.length)].id;
  }
  return equip;
}

interface LobbyBot {
  sock: PlayerSocket;
  brain: BotBrain;
}

/**
 * Bots the host adds to a lobby to try out games without a pile of phones. They play with the
 * same brain as the demo mode (server/botbrain.ts), connected in-process through a socket
 * stand-in. Their profiles only live in memory (Store.transient): never saved, never listed in
 * the profile picker or the admin list, gone when the lobby closes.
 */
export class LobbyBots {
  room: Room;
  /** active bots: pid → bot */
  bots = new Map<string, LobbyBot>();
  /** every profile this lobby created (kept while a removed bot still sits in a running game) */
  created = new Set<string>();

  constructor(room: Room) {
    this.room = room;
  }

  get size(): number {
    return this.bots.size;
  }

  has(pid: string): boolean {
    return this.created.has(pid);
  }

  add(): string | null {
    if (this.bots.size >= MAX_BOTS) return null;
    const { store } = this.room.d;
    const used = new Set([...this.bots.keys()].map((id) => store.profile(id)?.name));
    const i = NAMES.findIndex((n) => !used.has(`🤖 ${n}`));
    const id = `bot-${randomId(6)}`;
    const prof: Profile = {
      id,
      name: `🤖 ${NAMES[i < 0 ? 0 : i]}`,
      color: COLORS[(i < 0 ? this.bots.size : i) % COLORS.length],
      image: 0,
      skin: 'robot',
      equip: randomOutfit(),
      createdAt: Date.now(),
      stats: { gamesPlayed: 0, gamesWon: 0, games: {} },
      achievements: {},
    };
    store.transient.set(id, prof);
    this.created.add(id);
    const ref: { brain?: BotBrain } = {};
    // only send and close are used by the room; send delivers what a phone would get to the brain
    const sock = {
      readyState: 1,
      bot: true,
      send: (raw: string) => ref.brain?.onMessage(JSON.parse(raw)),
      close: () => this.remove(id),
    } as unknown as PlayerSocket;
    const brain = createBotBrain({
      texts: this.room.d.i18n.list,
      send: (o) => this.room.onPlayerMessage(sock, { t: 'game', ...o }),
    });
    ref.brain = brain;
    this.bots.set(id, { sock, brain });
    this.room.addPlayer(sock, id);
    return id;
  }

  remove(pid: string) {
    const b = this.bots.get(pid);
    if (!b) return;
    this.bots.delete(pid);
    b.brain.stop();
    (b.sock as { readyState: number }).readyState = 3;
    const { room } = this;
    room.teamOf.delete(pid);
    room.watchers.delete(pid);
    room.removePlayer(b.sock);
    this.prune();
  }

  /** Forget the profiles of removed bots that are no longer part of a game. */
  prune() {
    for (const id of this.created) {
      if (this.bots.has(id) || this.room.participants.has(id)) continue;
      this.created.delete(id);
      this.room.d.store.transient.delete(id);
    }
  }

  removeAll() {
    for (const id of [...this.bots.keys()]) this.remove(id);
    for (const id of this.created) this.room.d.store.transient.delete(id);
    this.created.clear();
  }
}
