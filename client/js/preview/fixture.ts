/**
 * Sample data for the TV preview (/preview.html, client/js/preview/main.ts).
 *
 * A game opts in with client/games/<id>/fixtures.ts, exporting `fixtures: Fixtures<XTypes>` – the
 * index page finds it on its own (GET /preview/games.json). Each fixture builds one host view of the
 * game (typed against its contract in shared/games/<id>.ts, so a changed view shape breaks the
 * build, not the preview) for a given set of fake players.
 */
import { BUILTIN_ITEMS, SLOTS, BUILDS, type Slot } from '/shared/items.js';
import type { Emote, GamePart, RoomPlayer } from '/shared/protocol.js';

export interface PreviewCtx {
  /** the fake players (`?players=N`, else the fixture's default) */
  players: RoomPlayer[];
  /** Date.now() when the preview was built – for countdowns (`endsAt: now + 8000`) */
  now: number;
}

export interface Fixture<G> {
  /** one line for the index page */
  title: string;
  /** players when the URL doesn't say (default 4) */
  players?: number;
  /** allowed player counts (default 1–8) */
  min?: number;
  max?: number;
  /**
   * The host view to show – or several, applied one after the other (a frame apart): screens that
   * animate from the previous state (pot → winner) need what came before to look like on the TV.
   */
  view(ctx: PreviewCtx): GamePart<G, 'host'> | GamePart<G, 'host'>[];
  /** host events fired right after the view (bubbles, banners …) */
  events?(ctx: PreviewCtx): GamePart<G, 'hostEvent'>[];
  /** emotes of players right after the events (games that show them themselves: GameScreen.onEmote) */
  emotes?(ctx: PreviewCtx): { pid: string; emote: Emote }[];
}

export type Fixtures<G> = Record<string, Fixture<G>>;

const NAMES = [
  'Bit',
  'Byte',
  'Pixel',
  'Chip',
  'Robo',
  'Servo',
  'Turbo',
  'Gizmo',
  'Sprite',
  'Vektor',
  'Joy',
  'Glitch',
];
const COLORS = [
  '#3ee0d0',
  '#ff4f9a',
  '#ffd23f',
  '#b36bff',
  '#6fdc4a',
  '#4a8cff',
  '#ff8a3d',
  '#f4f0ff',
  '#ff5a5a',
  '#9be3ff',
  '#c7a8ff',
  '#a0e060',
];

/** A small seeded random (mulberry32) – the same players on every load. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** n fake players with names, colours and an outfit from the shop (seeded: stable screenshots). */
export function fakePlayers(n: number, seed = 1): RoomPlayer[] {
  const rand = rng(seed);
  return Array.from({ length: n }, (_, i) => {
    const equip: Partial<Record<Slot, string>> = {};
    for (const slot of SLOTS) {
      const items = BUILTIN_ITEMS.filter((it) => it.slot === slot && !it.unlock);
      if (items.length && rand() < 0.6) equip[slot] = items[Math.floor(rand() * items.length)].id;
    }
    return {
      id: `p${i + 1}`,
      name:
        NAMES[i % NAMES.length] + (i >= NAMES.length ? ` ${Math.floor(i / NAMES.length) + 1}` : ''),
      color: COLORS[i % COLORS.length],
      avatar: null,
      faces: {},
      equip,
      title: null,
      build: BUILDS[Math.floor(rand() * BUILDS.length)],
      vip: i === 0,
      online: true,
      reconnecting: false,
      playing: true,
      watching: false,
      team: null,
      bot: false,
      motion: 'ok',
    };
  });
}
