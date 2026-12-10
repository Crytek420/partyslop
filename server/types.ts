/**
 * Server-side types: the stored data, the shared services (`deps`) and the game module contract.
 * Types only – nothing in here exists at runtime.
 */
import type { TranscribeHandlers, TranscribeSession } from './moderator/transcribe.ts';
import type { WebSocket } from 'ws';
import type { Config } from './config.ts';
import type { Store } from './store.ts';
import type { Media } from './media.ts';
import type { I18n, Translate } from './i18n.ts';
import type { Auth } from './auth.ts';
import type { Shop } from './shop.ts';
import type { MusicLibrary } from './music.ts';
import type { RoomManager } from './rooms.ts';
import type { DemoManager } from './demo.ts';
import type { AchievementDef } from './achievements.ts';
import type { DrawOp } from '../shared/draw-core.ts';
import type { ContentReport } from './report.ts';
import type { ContentTrack } from './tracking.ts';
import type { Build, FaceEmotion, Skin, Slot } from '../shared/items.ts';
import type {
  AdminDiscord,
  GameNeed,
  GamePart,
  HostMsg,
  ModeratorPrefs,
  PublicProfile,
  RankingInput,
  SchemaField,
  Settings,
  Team,
  TeamRule,
} from '../shared/protocol.ts';
import type { ModeratorService } from './moderator/index.ts';
import type { StoredUsage } from './moderator/usage.ts';

export type { GamePart, GameTypes, HostMsg } from '../shared/protocol.ts';

// ------------------------------------------------------------------ stored data (data/db.json)

export interface PinHash {
  salt: string;
  hash: string;
}

/** Per-game stats of a profile: played, won and whatever the game counts (`ctx.stat`). */
export type GameStats = { played: number; won: number; [key: string]: number };

export interface Profile {
  id: string;
  name: string;
  color: string;
  /** version of the profile picture (0 = none) */
  image: number;
  /** versions of the emotion selfies */
  faces?: Partial<Record<FaceEmotion, number>>;
  equip?: Partial<Record<Slot, string>>;
  title?: string;
  build?: Build;
  /** head skin instead of the pixel face (bots: robot) */
  skin?: Skin;
  /** glasses moved up (−) or down (+) by this many art pixels (GLASSES_Y_MAX) */
  glassesY?: number;
  /** VIP profiles are protected by a PIN */
  vip?: PinHash;
  gold?: number;
  owned?: string[];
  createdAt: number;
  stats: { gamesPlayed: number; gamesWon: number; games: Record<string, GameStats> };
  achievements: Record<string, { at: number; count: number }>;
  /** best scores of the arcade minigames (server/arcade.ts) */
  arcade?: Partial<Record<string, number>>;
  /** guest profile: only lives in memory for one lobby (Room.guests), gone when the lobby closes */
  guest?: boolean;
  /** what the AI moderator saw on the profile picture (`v`: the picture version it describes) */
  moderatorLook?: { v: number; text: string };
  /** VIPs: how the AI moderator of their lobbies behaves (server/moderator/) */
  moderator?: ModeratorPrefs;
  /** VIPs: the admin limited their lobbies to SFW (no 18+ switch, see Room.sfw) */
  sfwOnly?: boolean;
  /** VIPs: game ids they marked with ♥ – listed first in the game selection (Room.gamesList) */
  favorites?: string[];
}

export interface Device {
  profileId: string | null;
  /** the lobby the device entered the code for */
  room: string | null;
  createdAt: number;
  lastSeen: number;
}

/** A device that is logged in as a VIP to host lobbies (separate from its player login). */
export interface HostSession {
  profileId: string;
  createdAt: number;
  lastSeen: number;
}

export interface DbData {
  version: number;
  profiles: Record<string, Profile>;
  /** sha256(device token) → device */
  devices: Record<string, Device>;
  /** sha256(host token) → host session */
  hostSessions: Record<string, HostSession>;
  /** persistent storage of each game (`ctx.data()`) */
  gameData: Record<string, Record<string, any>>;
  /** per-VIP content tracking (server/tracking.ts): VIP profile id → tracking */
  contentTracking?: Record<string, VipContentTracking>;
  /** Discord bot (server/discord/): subscribed channels and the posted lobby cards */
  discord?: DiscordState;
  /** AI moderator: the limit (MODERATOR_MAX_PER_HOUR/_DAY) and usage counters (server/moderator/usage.ts) */
  moderatorUsage?: StoredUsage;
}

/** A Discord channel the bot posts lobbies to (/join there). */
export interface DiscordChannel {
  guildId: string;
  guildName: string;
  channelName: string;
  addedBy: string;
  addedAt: number;
}

export interface DiscordState {
  /** channel id → channel */
  channels: Record<string, DiscordChannel>;
  /** lobby code → channel id → message id of its card */
  messages: Record<string, Record<string, string>>;
}

/** RoomManager.events: what happened to a lobby (the Discord bot listens). */
export type LobbyEvent =
  | { type: 'open' | 'change' | 'close'; code: string }
  | { type: 'rekey'; code: string; old: string };

/** The running Discord bot (server/discord/index.ts) as the rest of the server sees it. */
export interface DiscordService {
  /** logged in and ready (the "Auf Discord" switch is only shown then) */
  readonly online: boolean;
  status(): AdminDiscord;
  unsubscribe(channelId: string): boolean;
  /** number of channels that show this lobby */
  channelsOf(code: string): number;
  stop(): void;
}

/** Content used in the lobbies of one VIP, per content namespace (usually the game id). */
export interface ContentTrackData {
  /** keys of the used content in the current cycle */
  used: string[];
  /** how often everything was used up and a new cycle started */
  resets: number;
  /** size of the pool the last game picked from (the selected sets) */
  total?: number;
  lastReset?: number;
  updatedAt?: number;
}

export interface VipContentTracking {
  games: Record<string, ContentTrackData>;
  /** how often the admin reset the tracking of this VIP */
  adminResets: number;
  lastAdminReset?: number;
}

// ------------------------------------------------------------------ services

/** The shared services every room, route and game can use. */
export interface Deps {
  config: Config;
  store: Store;
  media: Media;
  i18n: I18n;
  auth: Auth;
  games: Map<string, GameDef>;
  achievements: Map<string, AchievementDef>;
  shop?: Shop;
  music?: MusicLibrary;
  rooms?: RoomManager;
  demos?: DemoManager;
  discord?: DiscordService;
  /** the AI moderator (always there; `enabled` is false without an API key) */
  moderator?: ModeratorService;
}

// ------------------------------------------------------------------ websockets

/** A websocket plus what the server remembers about it. */
export type Socket = WebSocket & {
  isAlive?: boolean;
  /** host sockets: the Host header (for the join URL) */
  hostHeader?: string;
  /** host sockets: the VIP profile that hosts */
  hostPid?: string;
  /** a read-only TV view (/tv/<CODE>): gets everything a host screen gets, may send nothing */
  viewer?: boolean;
  /** player sockets: the profile */
  pid?: string;
  /** idle detection (see RoomManager.sweep): last heartbeat of a phone or host screen */
  lastHb?: number;
  hiddenSince?: number | null;
  /** closed on purpose by the server (kicked, released, other lobby …): no reconnect grace */
  final?: boolean;
  /** lobby bots (server/lobbybots.ts): in-process, no heartbeats */
  bot?: boolean;
};

/** A player socket (always has a profile). */
export type PlayerSocket = Socket & { pid: string };

// ------------------------------------------------------------------ game modules

/**
 * Something the AI moderator may comment on (`ctx.moderate`). Games describe what happens in
 * plain words + facts; the moderator decides whether it says something (see server/moderator/).
 */
export interface ModEvent {
  /** short id of the moment, e.g. 'drawing', 'reveal' */
  kind: string;
  /** what happens, in plain words for the model (German, like the rest of the prompt) */
  what: string;
  /** details: names, answers, points … (player names, never pids) */
  facts?: Record<string, unknown>;
  /** the solution while it is still secret: never said (prompt + filter on the answer) */
  secrets?: string[];
  /** checked against the answer like `secrets`, but never shown to the model (it doesn't need to know) */
  hidden?: string[];
  /** 0…1: how worth a comment the moment is (1 = comment whenever possible) */
  weight: number;
  /** a picture to look at (PNG) – only rendered when the moderator actually comments */
  image?: () => Promise<Buffer>;
  /** checked before speaking: the moment has passed (next turn …) → stay silent */
  stale?: () => boolean;
}

/** The API a game module gets from its room. */
export interface GameCtx<G = {}> {
  gameId: string;
  t: Translate;
  config: Config;
  /**
   * The lobby is SFW (family friendly): no 18+ content, offensive words in player texts are
   * masked (playerText(…, ctx.sfw)). Read it when needed – the host may switch it in the lobby.
   */
  readonly sfw: boolean;
  music?: MusicLibrary;
  disposed: boolean;
  participants(): string[];
  isOnline(pid: string): boolean;
  onlineParticipants(): string[];
  profile(pid: string): PublicProfile | null;
  /** Set the current TV view (re-sent on reconnect). */
  host(data: GamePart<G, 'host'>): void;
  /** Set the view of one phone. */
  player(pid: string, data: GamePart<G, 'player'>): void;
  allPlayers(fn: (pid: string) => GamePart<G, 'player'>): void;
  /** Fire-and-forget event to the TV (e.g. sounds). */
  hostEvent(data: GamePart<G, 'hostEvent'>): void;
  /** Fire-and-forget event to one phone (e.g. live drawing strokes). */
  playerEvent(pid: string, data: GamePart<G, 'playerEvent'>): void;
  /** Fire-and-forget event to every connected phone (players and audience). */
  broadcastEvent(data: GamePart<G, 'playerEvent'>): void;
  audienceMembers(): string[];
  isAudience(pid: string): boolean;
  /** Set the view of all audience phones (game modules opt in with `audience: true`). */
  audience(data: GamePart<G, 'audience'>): void;
  teams(): Team[];
  teamOf(pid: string): number | null;
  /** A timer that is cleared when the game ends; returns a cancel function. */
  timer(ms: number, fn: () => void): () => void;
  unlock(pid: string, achId: string): void;
  stat(pid: string, key: string, n?: number): void;
  getStat(pid: string, key: string): number;
  /** Persistent per-game storage (shared by all lobbies). */
  data(): Record<string, any>;
  /**
   * Content tracking of the VIP that hosts the lobby: which content was already used
   * (`ns` defaults to the game id; games sharing content share a namespace).
   */
  content(ns?: string): ContentTrack;
  save(): void;
  /** Saves a drawing as PNG in DRAWINGS_DIR; resolves with the file name. */
  saveDrawing(ops: DrawOp[], meta: { word: string; artist: string }): Promise<string>;
  /** Offer a moment to the AI moderator (no-op when it is off). */
  moderate(ev: ModEvent): void;
  /** The server has a voice (OpenAI TTS of the AI moderator) and this lobby may use it (not in demo rooms). */
  canSpeak(): boolean;
  /** Text → audio (WAV / MP3) with the server's voice (null: no voice or it failed). Shown on the admin usage panel as `kind`. */
  speak(
    text: string,
    opts: { voice: string; instructions: string; kind: string; banned?: RegExp },
  ): Promise<Buffer | null>;
  /** The server can turn speech into text (OpenAI realtime transcription; not in demo rooms). */
  canTranscribe(): boolean;
  /** Live speech to text: push PCM16 24 kHz, stop() → onEnd(text) (null: not available). */
  transcribe(h: TranscribeHandlers, opts?: { language?: string }): TranscribeSession | null;
  /** The server has an AI (the moderator's model) this lobby may ask (not in demo rooms). */
  canAsk(): boolean;
  /** One question to the AI (e.g. a judge's rating) – null: no AI or it failed. Shown on the usage panel as `kind`. */
  ask(q: { system: string; user: string; kind: string }): Promise<string | null>;
  /** End the game → podium. `teams`: [{ id, score }] for team games. */
  finish(ranking: RankingInput[], extra?: { teams?: { id: number; score: number }[] }): void;
  dispose(): void;
}

/** A running game. */
export interface GameInstance<G = {}> {
  start(): void;
  onPlayer?(pid: string, msg: GamePart<G, 'playerMsg'>): void;
  onHost?(msg: HostMsg<G>): void;
  onAudience?(pid: string, msg: GamePart<G, 'playerMsg'>): void;
  /** A late joiner; return false → they watch. */
  onJoin?(pid: string): boolean | void;
  onLeave?(pid: string): void;
  onReconnect?(pid: string): void;
  dispose?(): void;
  /** What is on screen right now (question, figure …) – for content reports from the VIP remote. */
  report?(): ContentReport | null;
}

export interface GameAchievement {
  id: string;
  icon: string;
  secret?: boolean;
  /**
   * The name (or description) is not family friendly: SFW lobbies show `ach.<id>.sfwName` /
   * `ach.<id>.sfwDesc` instead (name fallback: masked like offensive player text). See achText().
   */
  nsfw?: boolean;
}

/** A game module (server/games/<id>/index.ts). */
export interface GameDef<S = any, G = any> {
  id: string;
  /**
   * Position in the game selection (ascending; games without one come last, by id). The registry
   * (server/games/index.ts) finds games by their folder, so this is where a game's place in the
   * list is set. Leave gaps (10, 20, …) so new games fit in between.
   */
  order?: number;
  /** emoji, rendered as pixel art */
  icon: string;
  minPlayers: number;
  maxPlayers: number;
  teams?: TeamRule;
  /** watching phones get their own view (`ctx.audience`) */
  audience?: boolean;
  /** what the phones need (e.g. motion sensors): the lobby marks players whose phone lacks it */
  needs?: GameNeed[];
  /** false: the host can't pause it (real-time games: music, physics, live movement) */
  pausable?: boolean;
  /** ms between two emotes of a player while this game runs (e.g. emotes shown over the players' heads) */
  emoteCooldown?: number;
  /**
   * Still being tested: only offered in the beta channel (`:beta` image, dev checkouts) or with
   * BETA_GAMES=1, and marked with a BETA badge in the game selection.
   */
  beta?: boolean;
  /**
   * Demo mode (server/demo.ts): short settings for the 60-second bot demo on the join page (the
   * rest are the game's defaults). Without it the game has no demo.
   */
  demo?: Settings;
  /**
   * AI moderator (server/moderator/): `talk` multiplies how often it comments during this game
   * (1 = a lot, quizzes and drawing; 0.25 = little, board and card games), `about` explains the
   * game to it in one or two German sentences.
   */
  moderator?: { talk: number; about: string };
  /**
   * Bot player (server/botbrain.ts: demo mode, lobby bots, scripts/bots.ts). Called once per bot
   * with its helpers; returns what to do with the phone views (and events) of this game. Put it in
   * server/games/<id>/bot.ts. Without one, bots only answer number questions (`estimate`).
   */
  bot?(kit: BotKit): GameBot;
  /**
   * Games that need content (questions, words, …): the folders it comes from, i.e. the built-in
   * one in the configured language (see builtinDir) and the custom one. Without a single content
   * file there the game is "not translated yet": greyed out in the lobby and can't be started.
   */
  contentDirs?(config: Config): (string | null | undefined)[];
  achievements?: GameAchievement[];
  /** keys of profile.stats.games.<id> shown in the profile */
  stats?: string[];
  settingsSchema(deps: Deps): SchemaField[] | Promise<SchemaField[]>;
  create(ctx: GameCtx<G>, settings: S): GameInstance<G>;
}

/** Normalized settings as the game receives them. */
export type { Settings };

/** A game message of a bot ({ a: 'answer', … }). */
export type BotMsg = { a: string; [key: string]: unknown };

/** What a game's bot (GameDef.bot) gets from the bot brain – all timers stop with the bot. */
export interface BotKit {
  /** sends a game message for this bot */
  send(msg: BotMsg): void;
  /** runs `fn` after a random human-ish delay between min and max ms (scaled by the bot's speed) */
  later(fn: () => void, min?: number, max?: number): void;
  /** runs `fn` every `ms` until it returns false */
  every(fn: () => boolean, ms: number): void;
  /** `later`, but only once per `key` in a row – views repeat, a bot shouldn't answer twice */
  once(key: string, fn: () => void, min?: number, max?: number): void;
  /** a random element */
  pick<T>(arr: T[]): T;
  /** canned texts in the server's language (i18n list `bots.<name>`), else `fallback` */
  list(name: string, fallback: string[]): string[];
  /** the bot was stopped (check it in long-running loops) */
  stopped(): boolean;
}

/** A game's bot: gets every phone view of the game (and its events, if it has any). */
export interface GameBot {
  view(data: any, audience: boolean): void;
  event?(data: any): void;
}
