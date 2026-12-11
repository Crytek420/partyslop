/**
 * What game screens get from the TV / phone app (`api`) and what they return from mount().
 * Types only. G is the game's types from shared/games/<id>.ts, e.g. PokerTypes.
 */
import type {
  Emote,
  GamePart,
  HostMsg,
  HostRoomMsg,
  HostToServer,
  PlayerRoomMsg,
  PublicProfile,
  RoomPlayer,
} from '/shared/protocol.js';
import type { Attention } from './attention.js';
import type { audio } from './audio.js';
import type { h } from './dom.js';
import type { fmt, points, t } from './i18n.js';
import type {
  avatarEl,
  chipStack,
  crownEl,
  emojiImg,
  emoteImg,
  faceEl,
  gameIcon,
  iconText,
  rawEmojiImg,
} from './pixel.js';

/** What both sides offer. */
export interface BaseApi {
  /** a player of the room (a grey stand-in if unknown) */
  player(pid: string): PublicProfile;
  t: typeof t;
  fmt: typeof fmt;
  points: typeof points;
  h: typeof h;
  /** server time (ms) – for countdowns */
  serverNow(): number;
  avatarEl: typeof avatarEl;
  faceEl: typeof faceEl;
  /** an emoji of the interface: shown as its pixel-art UI icon (shared/ui-icons.ts) */
  emojiImg: typeof emojiImg;
  /** an emoji that is content (memory cards …): always the emoji itself */
  rawEmojiImg: typeof rawEmojiImg;
  /** text whose emoji become inline UI icons */
  iconText: typeof iconText;
  gameIcon: typeof gameIcon;
}

/** The TV. */
export interface HostApi<G = {}> extends BaseApi {
  /** a lobby command (next, abort …) */
  send(msg: HostToServer): void;
  /** a message to the running game (onHost) */
  game(msg: HostMsg<G>): void;
  players(): RoomPlayer[];
  room(): HostRoomMsg | null;
  audio: typeof audio;
  crownEl: typeof crownEl;
  chipStack: typeof chipStack;
}

/** A phone. */
export interface PlayerApi<G = {}> extends BaseApi {
  /** a message to the running game (onPlayer / onAudience) */
  send(msg: GamePart<G, 'playerMsg'>): void;
  me(): PublicProfile | null;
  room(): PlayerRoomMsg | null;
  /** watching instead of playing (the audience view) */
  audience: boolean;
  vibrate(pattern: number | number[]): void;
  /**
   * 📳 The player owes an action (answer, vote, move, drawing …): buzz now if `turn`, and again
   * shortly before `endsAt` if it is still pending. null once done. Cleared by the app whenever
   * the game's screen (screen/key of the view) changes. Does nothing for the audience.
   */
  attention(a: Attention | null): void;
  /** the round trip to the server in ms (one ping; see ping.ts for a meter) */
  ping(): Promise<number>;
  /** the emotes of this server, and sending one (for games that hide the emote bar behind a pad) */
  emotes(): Emote[];
  emote(id: string): void;
  emoteImg: typeof emoteImg;
}

/** What mount() returns: the app calls update() with every new view of the game. */
export interface GameScreen<D, E = unknown> {
  update(data: D): void;
  onEvent?(e: E): void;
  destroy?(): void;
  /** false: avatars on these TV screens don't act out the emotions of emotes */
  reactions?: boolean;
  /** TV: an emote of a player – return true when the game shows it itself (no pop-up emote) */
  onEmote?(pid: string, emote: Emote): boolean;
  /**
   * TV: emotes pop up only into empty space – never over texts, pictures, canvases, buttons or
   * small painted boxes (rows, cards, chips, bars); that is found on its own. Big things drawn with
   * CSS (a board, a figure, a large panel that matters) must be named here: return what is shown
   * right now, e.g. `[...root.querySelectorAll('.xy-board')]` (asked for each emote).
   */
  emoteKeepOut?(): Element[];
}

/** client/games/<id>/host.ts */
export interface HostModule<G = any> {
  mount(
    root: HTMLElement,
    api: HostApi<G>,
  ): GameScreen<GamePart<G, 'host'>, GamePart<G, 'hostEvent'>>;
}

/** client/games/<id>/player.ts (also used for the audience view) */
export interface PlayerModule<G = any> {
  mount(
    root: HTMLElement,
    api: PlayerApi<G>,
  ): GameScreen<GamePart<G, 'player'> | GamePart<G, 'audience'>, GamePart<G, 'playerEvent'>>;
}

/**
 * The JSON answer of a phone API call (/api/…): ok/status plus the fields of the endpoint, or
 * `error` when it failed. Unchecked JSON – the fields depend on the endpoint.
 */
export type ApiResult = { ok: boolean; status: number; error?: string; [field: string]: any };
export type ApiCall = (
  method: string,
  url: string,
  body?: unknown,
  raw?: boolean,
) => Promise<ApiResult>;

/** A stand-in for players the app doesn't know (yet). */
export function unknownPlayer(id: string): PublicProfile {
  return {
    id,
    name: '?',
    color: '#888888',
    avatar: null,
    faces: {},
    equip: {},
    title: null,
    build: 'normal',
    vip: false,
  };
}
