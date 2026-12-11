/**
 * The contract between server, TV (host) and phones (players): what the server sends, what the
 * clients send back. Types only – nothing in here exists at runtime.
 *
 * Game specific data (the `data` of game views and events) is described per game in
 * shared/games/<id>.ts.
 */
import type { Build, Emotion, FaceEmotion, Item, Pose, Skin, Slot } from './items.ts';

export type Phase = 'lobby' | 'game' | 'podium' | 'stats';

// ------------------------------------------------------------------ profiles

export interface Title {
  key: string;
  text: string;
  icon: string;
}

/** What everybody may see of a profile. */
export interface PublicProfile {
  id: string;
  name: string;
  color: string;
  /** profile picture (null = pixel face) */
  avatar: string | null;
  /** selfies per emotion (optional, fall back to `avatar`) */
  faces: Partial<Record<FaceEmotion, string>>;
  equip: Partial<Record<Slot, string>>;
  title: Title | null;
  build: Build;
  /** head skin instead of the pixel face (only when set; bots: robot) */
  skin?: Skin;
  /** glasses moved up (−) or down (+), art pixels (only when not 0) */
  glassesY?: number;
  vip: boolean;
  /** guest profile: only exists for the current lobby */
  guest?: boolean;
}

/** A player in the lobby list. */
export interface RoomPlayer extends PublicProfile {
  online: boolean;
  /** lost the connection a moment ago: keeps its place while the phone reconnects (grace period) */
  reconnecting: boolean;
  playing: boolean;
  watching: boolean;
  team: number | null;
  /** a bot the host added (server/lobbybots.ts) */
  bot: boolean;
  /** motion sensors of the phone (games with `needs: ['motion']`); bots always 'ok' */
  motion: MotionState;
}

/**
 * Motion sensors of a phone, probed when it connects (client/js/common/motion.ts):
 * ok, none (no gyroscope/accelerometer data), ask (iOS: needs a tap to allow), denied,
 * insecure (only over HTTPS), unknown (not reported yet).
 */
export type MotionState = 'ok' | 'none' | 'ask' | 'denied' | 'insecure' | 'unknown';

/** What a game needs from the phones (shown in the lobby next to players that lack it). */
export type GameNeed = 'motion';

/** A profile on the admin page. */
export interface AdminProfile extends PublicProfile {
  online: boolean;
  gamesPlayed: number;
  gamesWon: number;
  devices: number;
  /** the lobby the profile plays in right now */
  lobby: string | null;
  /** lobbies this (VIP) profile hosts */
  hosting: string[];
  /** content tracking of the lobbies this VIP hosted (null: nothing tracked yet) */
  content: AdminContent | null;
  /** VIPs: their lobbies are always SFW (no 18+ switch) */
  sfwOnly: boolean;
}

/** Content tracking of one VIP on the admin page. */
export interface AdminContent {
  /** how often the admin reset it */
  adminResets: number;
  lastAdminReset: number | null;
  games: AdminContentGame[];
}

export interface AdminContentGame {
  /** content namespace = game id (Quiz Poker shares 'quiz') */
  ns: string;
  /** content used in the current cycle */
  used: number;
  /** size of the content pool of the last game (the selected sets) */
  total: number;
  /** how often everything was used up and a new cycle started */
  cycles: number;
  updatedAt: number | null;
}

/** An open lobby on the admin page. */
export interface AdminLobby {
  code: string;
  owner: { id: string; name: string } | null;
  phase: Phase;
  /** the running game (or the one selected in the lobby) */
  gameId: string | null;
  selectedGame: string;
  players: { id: string; name: string; online: boolean; playing: boolean }[];
  /** connected host screens */
  hosts: number;
  createdAt: number;
  lastActive: number;
  /** Discord channels that show this lobby (bot on) */
  discord?: number;
}

/** The Discord bot on the admin page (null in the overview: DISCORD is off). */
export interface AdminDiscord {
  state: 'connecting' | 'online' | 'error';
  error?: string;
  /** the bot user, e.g. "PartyBot#1234" */
  user?: string;
  /** OAuth URL that adds the bot to a server */
  inviteUrl?: string;
  /** without PUBLIC_URL the join button leads to the TV's (LAN) address */
  publicUrlMissing: boolean;
  guilds: { id: string; name: string }[];
  channels: {
    id: string;
    guildName: string;
    channelName: string;
    addedBy: string;
    addedAt: number;
  }[];
}

/** What the AI moderator used (one day, a period or in total). */
export interface ModUsageCounters {
  /** comment attempts (each counts against the limit) */
  comments: number;
  /** … of which were shown / spoken */
  said: number;
  /** model calls that returned something */
  calls: number;
  inTokens: number;
  /** incl. thinking tokens (Claude) */
  outTokens: number;
  /** calls with a picture (Kritzeln) */
  images: number;
  ttsCalls: number;
  ttsChars: number;
  errors: number;
  /** dropped because they named the solution */
  spoilers: number;
  /** estimate (price table / MODERATOR_PRICE_*) */
  costUsd: number;
}

/** One comment attempt (admin page: the last ones). */
export interface ModUsageEntry {
  at: number;
  lobby: string;
  /** VIP name */
  vip: string | null;
  game: string | null;
  kind: string;
  outcome: 'said' | 'spoiler' | 'stale' | 'empty' | 'error';
  text?: string;
  error?: string;
  ms: number;
  inTokens: number;
  outTokens: number;
  image: boolean;
  audio: boolean;
  costUsd: number;
}

/** The AI moderator on the admin page: APIs, limits and usage. */
export interface AdminModerator {
  enabled: boolean;
  /** MODERATOR=0 although there is a key */
  switchedOff: boolean;
  apis: {
    id: 'anthropic' | 'openai';
    name: string;
    configured: boolean;
    keyHint: string | null;
    usedFor: ('text' | 'voice')[];
  }[];
  provider: string | null;
  model: string | null;
  effort: string | null;
  speech: 'openai' | 'browser' | 'off';
  ttsModel: string | null;
  /** USD per million input / output tokens and per million speech characters (null: unknown model) */
  prices: { in: number; out: number; tts: number } | null;
  limit: { perHour: number; perDay: number; hour: number; day: number; reached: boolean };
  today: ModUsageCounters;
  last30: ModUsageCounters;
  total: (ModUsageCounters & { since: number }) | null;
  /** the last 14 days, oldest first */
  days: ({ day: string } & ModUsageCounters)[];
  games: ({ game: string; name: string } & ModUsageCounters)[];
  vips: ({ name: string } & ModUsageCounters)[];
  recent: ModUsageEntry[];
  lastError: { at: number; message: string } | null;
}

/** YouTube cookies (Netscape cookies.txt) yt-dlp downloads with. */
export interface AdminMusicCookies {
  /** admin: uploaded on the admin page (wins) · config: the YTDLP_COOKIES file · null: none */
  source: 'admin' | 'config' | null;
  /** the YTDLP_COOKIES path (shown as an alternative to uploading) */
  configPath: string;
  updatedAt: number | null;
  count: number;
  /** cookies of youtube.com / google.com */
  youtube: number;
  /** the login cookies of a YouTube account are there */
  loggedIn: boolean;
  /** when the first login cookie expires (ms), null: unknown / session cookies */
  expiresAt: number | null;
}

/** "Test" on the admin page: yt-dlp asks YouTube for one video with the cookies. */
export interface AdminMusicTest {
  at: number;
  ok: boolean;
  ms: number;
  cookies: boolean;
  /** YouTube offered the Premium audio formats (= a logged-in Premium account) */
  premium: boolean;
  videoTitle?: string;
  /** the test used a song that had failed as age-restricted: ok = YouTube accepts the login */
  ageCheck?: boolean;
  error?: string;
}

export interface AdminMusicSong {
  key: string;
  artist: string;
  title: string;
  year: number;
  list: string;
  status: 'pending' | 'resolving' | 'resolved' | 'downloading' | 'ready' | 'error';
  /** how the host plays it right now: file (downloaded), local (audio file in the folder), youtube (embed) */
  play: 'file' | 'local' | 'youtube' | null;
  videoId: string | null;
  /** the title of the YouTube video found for it */
  ytTitle: string | null;
  duration: number | null;
  /** the video was picked on the admin page */
  manual: boolean;
  error: string | null;
  attempts: number;
  bytes: number;
}

/** GET /api/admin/music: Song Quiz downloads (yt-dlp), YouTube cookies, every song's state. */
export interface AdminMusic {
  /** yt-dlp version, null: not installed */
  version: string | null;
  mode: 'download' | 'stream' | 'auto';
  preload: boolean;
  queued: number;
  running: number;
  /** bytes of all downloaded songs */
  bytes: number;
  cookies: AdminMusicCookies;
  test: AdminMusicTest | null;
  lists: { title: string; icon: string; total: number; ready: number; failed: number }[];
  songs: AdminMusicSong[];
}

/** GET /api/admin/overview (admin port). */
export interface AdminOverview {
  version: string;
  startedAt: number;
  profiles: AdminProfile[];
  lobbies: AdminLobby[];
  discord: AdminDiscord | null;
  moderator: AdminModerator;
}

export interface StatLine {
  label: string;
  value: number;
  game?: string;
  /** id of the game, for its icon (absent for the arcade) */
  gameId?: string;
  icon?: string;
}

export interface AchievementInfo {
  key: string;
  icon: string;
  name: string;
  desc: string;
  /** unlocked for the first time */
  first?: boolean;
  count?: number;
  /** shop items this achievement unlocks */
  items?: string[];
}

export interface ProfileAchievement extends AchievementInfo {
  unlocked: boolean;
  /** a hidden achievement that is still locked (name and description are not revealed) */
  secret?: boolean;
  count: number;
  at: number | null;
  /** name of the game (null: core achievement) */
  game: string | null;
  /** id of the game ('arcade' for the minigames, null: core achievement) */
  gameId: string | null;
  /** the game's emoji icon (fallback for its pixel icon) */
  gameIcon?: string;
}

export interface ProfileDetails {
  profile: PublicProfile;
  stats: StatLine[];
  achievements: ProfileAchievement[];
  /** the profile's gold (only sent to the profile itself) */
  gold: number;
}

// ------------------------------------------------------------------ arcade (minigames on the phone)

export type ArcadeGameId = 'hoops' | 'jump' | 'chickens';

/** GET /api/arcade */
export interface ArcadeInfo {
  best: Record<ArcadeGameId, number>;
}

/** POST /api/arcade/score { game, score } */
export interface ArcadeScoreResult {
  best: number;
  /** a new personal best */
  record: boolean;
  /** an achievement this run unlocked */
  ach?: AchievementInfo;
}

// ------------------------------------------------------------------ lobby

/** Team settings of a game module: `teams: { min, max, minPerTeam }`. */
export interface TeamRule {
  min?: number;
  max?: number;
  minPerTeam?: number;
  /** teams are a lobby choice: free-for-all (default) or teams */
  optional?: boolean;
}

export interface GameInfo {
  id: string;
  icon: string;
  name: string;
  tagline: string;
  minPlayers: number;
  maxPlayers: number;
  teams: TeamRule | null;
  audience: boolean;
  needs: GameNeed[];
  /** beta game: the game selection shows a BETA badge */
  beta: boolean;
  /** no content in the server's language yet (GAME_LANG): greyed out, can't be started */
  untranslated: boolean;
  /** a favorite of the VIP this list is for (TV: the lobby owner, remote: the VIP's own) – listed first */
  favorite: boolean;
}

export interface TeamRef {
  id: number;
  name: string;
  color: string;
}

export interface Team extends TeamRef {
  members: string[];
}

export interface TeamsInfo {
  /** the selected game is played in teams (lobby shows the team tools) */
  enabled: boolean;
  /** the selected game can be played free-for-all or in teams (TeamRule.optional) */
  optional: boolean;
  count: number;
  min: number;
  max: number;
  list: TeamRef[];
  /** pid → team index */
  of: Record<string, number>;
}

export interface Emote {
  id: string;
  type: 'emoji' | 'img';
  /** emoji emotes */
  value?: string;
  /** image emotes */
  name?: string;
  url?: string;
  /** image emotes: an animated GIF (pixelated like the still ones) */
  animated?: boolean;
  /** the avatar acts it out on the TV */
  emotion: Emotion | null;
  /** how big it shows on the TV (S if missing) */
  size?: EmoteSize;
  /** ms a player waits before sending another emote of this size (0 / missing: none) */
  cooldown?: number;
  /** ms it stays on the TV before fading (GIFs: until they looped often enough) */
  hold?: number;
  /** 18+: not in SFW lobbies */
  nsfw?: boolean;
}

export const EMOTE_SIZES = ['S', 'M', 'L'] as const;
export type EmoteSize = (typeof EMOTE_SIZES)[number];
/** How much bigger a size is than S – on the TV *and* in pixels: a bigger emote has more pixels,
 *  not bigger ones (pictures 32/64/128 px, emojis 18/36/72 px; every pixel the same size). */
export const EMOTE_SCALE: Record<EmoteSize, number> = { S: 1, M: 2, L: 4 };

/** Admin page: how emotes behave. */
export interface EmoteSettings {
  /** a GIF stays on the TV until it played this often */
  loops: number;
  /** ms between two emotes of a size (per player) */
  cooldowns: Record<EmoteSize, number>;
}

/** An emote on the admin page: an emoji or a picture in EMOTES_DIR (the order is the emote bar's). */
export interface AdminEmote {
  id: string;
  type: 'emoji' | 'img';
  /** emoji */
  value?: string;
  /** pictures: the path in the emotes folder */
  file?: string;
  name: string;
  defaultName?: string;
  emotion: Emotion | null;
  /** the emotion was chosen on the admin page (else: the default of the emoji / the file's folder) */
  emotionSet: boolean;
  defaultEmotion: Emotion | null;
  hidden: boolean;
  size: EmoteSize;
  /** the size was chosen on the admin page (else: S, animated pictures M) */
  sizeSet: boolean;
  nsfw: boolean;
  /** pictures: frames of the original (> 1: animated) */
  frames?: number;
  /** pictures: changed in the sticker editor */
  edited?: boolean;
  /** pictures: size of the original (one frame) */
  width?: number;
  height?: number;
  /** pictures: the prepared emote (null: the picture couldn't be read) */
  url?: string | null;
  /** pictures: the original (for the sticker editor) */
  sourceUrl?: string;
  error?: string;
}

/** Where the emotes are stored: EMOTES_DIR. */
export interface EmoteStorage {
  /** false: read-only (e.g. mounted with :ro) – nothing can be changed */
  writable: boolean;
  /** in a container: false = no volume, changes are gone after a rebuild; null: not in a container */
  mounted: boolean | null;
}

export interface AdminEmotes {
  emotes: AdminEmote[];
  /** EMOTES_DIR on the server */
  dir: string;
  storage: EmoteStorage;
  settings: EmoteSettings;
  /** largest upload in bytes */
  maxBytes: number;
  /** emote size in pixels */
  size: number;
}

// ------------------------------------------------------------------ game settings

export interface SettingOption {
  value: string;
  label: string;
  icon?: string;
  desc?: string;
  count?: number;
  custom?: boolean;
  errors?: number;
  badge?: string;
  badgeTitle?: string;
  /** adult content: not offered in SFW lobbies (shown with an 18+ mark otherwise) */
  nsfw?: boolean;
}

export type SchemaField =
  | {
      key: string;
      type: 'number';
      min: number;
      max: number;
      step?: number;
      default: number;
      unit?: string;
    }
  | { key: string; type: 'multi'; options: SettingOption[]; default: string[] }
  | { key: string; type: 'select'; options: SettingOption[]; default: string }
  | { key: string; type: 'bool'; default: boolean }
  | { key: string; type: 'info'; text: string; icon?: string; warn?: boolean };

export type SettingValue = number | string | boolean | string[];
export type Settings = Record<string, SettingValue>;

// ------------------------------------------------------------------ results

/** What a game reports when it ends (`ctx.finish`). */
export interface RankingInput {
  id: string;
  score: number;
  /** own ranks (e.g. elimination order); otherwise ranked by score */
  rank?: number;
  /** score text, e.g. "1.200 Chips" */
  label?: string;
  /** a hat the avatar wears on the podium (e.g. the Dummkopf's clown hat) */
  hat?: PodiumHat;
}

/** Hats a game can put on a player for the podium. */
export type PodiumHat = 'clown';

export interface RankEntry {
  id: string;
  score: number;
  rank: number;
  pose: Pose;
  label?: string;
  hat?: PodiumHat;
}

export interface TeamResult extends TeamRef {
  score: number;
}

export interface StatsCard {
  id: string;
  rank: number;
  score: number;
  /** gold won in this game */
  gold: number;
  label?: string;
  stats: StatLine[];
  earned: AchievementInfo[];
}

// ------------------------------------------------------------------ views

/** A view that a game module sets (`data` is game specific). */
export interface GameView<D = unknown> {
  screen: 'game';
  game: string;
  data: D;
}

export type HostView =
  | { screen: 'loading' }
  | GameView
  | {
      screen: 'podium';
      gameId: string;
      ranking: RankEntry[];
      noWinner: boolean;
      teams: TeamResult[] | null;
    }
  | { screen: 'stats'; cards: StatsCard[] };

export type PlayerView =
  | { screen: 'lobby' }
  | { screen: 'spectate'; audience?: boolean }
  | (GameView & { audience?: boolean })
  | {
      screen: 'result';
      rank: number;
      score: number;
      label?: string;
      total: number;
      pose: Pose;
      noWinner: boolean;
      earned: AchievementInfo[];
      /** gold won in this game */
      gold: number;
    };

// ------------------------------------------------------------------ game types

/**
 * What a game sends and receives. A game declares the parts it uses, e.g.
 *   type PokerTypes = { host: PokerHostView; player: PokerPlayerView; playerMsg: PokerMsg };
 * and gets a typed `ctx` (server: GameCtx<PokerTypes>) and typed screens on the client.
 */
export interface GameTypes {
  /** the TV view (`ctx.host`) */
  host: unknown;
  /** a phone view (`ctx.player`) */
  player: unknown;
  /** the view of watching phones (`ctx.audience`) */
  audience: unknown;
  /** fire-and-forget events to the TV (`ctx.hostEvent`) */
  hostEvent: unknown;
  /** fire-and-forget events to phones (`ctx.playerEvent`, `ctx.broadcastEvent`) */
  playerEvent: unknown;
  /** what phones send (`onPlayer` / `onAudience`) */
  playerMsg: unknown;
  /** what the TV sends (`onHost`) */
  hostMsg: unknown;
}

/** The type of one part of a game's GameTypes (unknown if the game doesn't declare it). */
export type GamePart<G, K extends keyof GameTypes> = K extends keyof G ? G[K] : unknown;

/** Messages from the TV to a game: its own ones plus "Weiter". */
export type HostMsg<G> = (G extends { hostMsg: infer M } ? M : never) | { a: 'next' };

// ------------------------------------------------------------------ messages: server → clients

/** The server adds its clock to every message (clients sync timers with it). */
type Stamped<T> = T & { now: number };

export interface HostRoomMsg {
  t: 'room';
  code: string;
  joinUrl: string;
  /** project page (REPORT_URL): where to help, e.g. with translations */
  repoUrl: string;
  phase: Phase;
  gameId: string | null;
  selectedGame: string;
  players: RoomPlayer[];
  games: GameInfo[];
  teams: TeamsInfo;
  emotes: Emote[];
  /** Discord bot online: whether this lobby is hidden there ("Auf Discord" switch, hidden by default) */
  discord?: { hidden: boolean };
  /** phones may create new profiles in this lobby (otherwise only existing profiles and guests) */
  newProfiles: boolean;
  /** SFW lobby: no 18+ content (sets, shop items), masked swear words, a tame moderator */
  sfw: boolean;
  /** the admin limited the VIP to SFW: no 18+ switch */
  sfwLocked: boolean;
  /** the AI moderator (only when the server has an API key, see server/moderator/) */
  moderator?: ModeratorInfo;
  /** the running game is paused by the host / can be paused at all */
  paused: boolean;
  pausable: boolean;
}

// ------------------------------------------------------------------ AI moderator

/** How the AI moderator of a VIP's lobbies behaves (stored per VIP). */
export interface ModeratorPrefs {
  on: boolean;
  /** a mood preset id (ModeratorInfo.moods) */
  mood: string;
  /** how much it talks: 1 = little, 2 = normal, 3 = a lot */
  talk: number;
  /** free text: extra wishes for its behaviour ("calls everybody 'Schatzi'") */
  style: string;
  /** voice of the server-side speech (ModeratorInfo.voices); ignored for the browser voice */
  voice: string;
  /** show the comment as a text bubble on the TV (off: voice only) */
  subtitles: boolean;
}

export interface ModeratorInfo {
  prefs: ModeratorPrefs;
  moods: { id: string; name: string }[];
  /** voices to choose from (server speech only) */
  voices: string[] | null;
  /** how it is heard: server speech (OpenAI), the TV browser's own voice, or subtitles only */
  speech: 'openai' | 'browser' | 'off';
  /** the comment limit of the server is used up (for now) */
  limited: boolean;
}

/** A comment of the AI moderator for the TV: subtitle + (optional) speech as MP3 or WAV. */
export interface ModeratorSay {
  t: 'mod';
  id: number;
  text: string;
  /** base64 audio (server speech): WAV from the Realtime API, MP3 from the old speech API */
  audio?: string;
  /** no MP3: the TV reads it with the browser's own voice (MODERATOR_TTS=browser) – otherwise subtitle only */
  browser?: boolean;
  mood: string;
}

export interface PlayerRoomMsg {
  t: 'room';
  phase: Phase;
  gameId: string | null;
  selectedGame: string;
  selectedName: string;
  /** what the selected game needs from the phones */
  selectedNeeds: GameNeed[];
  players: RoomPlayer[];
  teams: TeamsInfo;
  /** the running game is paused by the host */
  paused: boolean;
  /** VIP phones: what the TV lobby shows (remote control) */
  vip?: {
    code: string;
    games: GameInfo[];
    canAgain: boolean;
    canReport: boolean;
    discord?: { hidden: boolean };
    newProfiles: boolean;
    pausable: boolean;
    sfw: boolean;
    sfwLocked: boolean;
    /** only the lobby owner's phone: the AI moderator settings (same as the TV's 🎙️ modal) */
    moderator?: ModeratorInfo;
    /** the TV's background music (once the TV reported it) */
    music?: MusicState;
  };
}

/** The TV's background music as the remote shows it. */
export interface MusicState {
  /** volume 0–100 (0 when muted) */
  vol: number;
  muted: boolean;
  /** SONGS key of the playing track, null when none plays */
  track: string | null;
}

export interface GameEventMsg<D = unknown> {
  t: 'gameEvent';
  game: string;
  data: D;
}

export type ErrorMsg = { t: 'error'; key: string; params?: Record<string, string | number> };
export type AchievementMsg = { t: 'achievement'; pid?: string; ach: AchievementInfo };

export type ServerToHost = Stamped<
  | HostRoomMsg
  | { t: 'view'; view: HostView | null }
  | { t: 'joined'; pid: string }
  | SettingsMsg
  | { t: 'settingsChanged'; gameId: string }
  | { t: 'emote'; id: string; pid: string }
  | { t: 'remote'; cmd: 'music' | 'sfx' | 'wake' }
  /** the VIP's remote sets the music volume (0–100) */
  | { t: 'remote'; cmd: 'musicVol'; vol: number }
  /** demo mode (the viewer is a host screen) */
  | { t: 'demo'; gameId: string; endsAt: number }
  | { t: 'demoEnd'; reason: string }
  | ErrorMsg
  | AchievementMsg
  | GameEventMsg
  | ModeratorSay
>;

export type ReportKind = 'ui' | 'bug' | 'content';

/** 🚩 on VIP phones: the category and what the phone shows (for display and function reports). */
export interface ReportRequest {
  t: 'report';
  kind: ReportKind;
  client?: { screen: string; ua: string; size: string };
}

export type ReportResult = {
  t: 'report';
  kind: ReportKind;
  url?: string;
  /** off: reporting switched off, nothing: no content on screen, custom: an own set */
  problem?: 'off' | 'nothing' | 'custom';
  set?: string;
};

export type SettingsMsg = {
  t: 'settings';
  gameId: string;
  schema: SchemaField[];
  values: Settings | null;
};

export type ServerToPlayer = Stamped<
  | PlayerRoomMsg
  | { t: 'view'; view: PlayerView }
  /** VIP phones: the settings of a game (remote control) */
  | SettingsMsg
  /** VIP phones: the link to a prefilled GitHub issue, or why there is none */
  | ReportResult
  | ErrorMsg
  | AchievementMsg
  | GameEventMsg
  /** the answer to a ping (round trip time, see client/js/common/ping.ts) */
  | { t: 'pong'; n: number }
  /** the admin changed the emotes: the new emote bar */
  | { t: 'emotes'; emotes: Emote[] }
>;

// ------------------------------------------------------------------ messages: clients → server

/** Game specific messages carry `t: 'game'` plus whatever the game module expects. */
export type GameMsg = { t: 'game'; [key: string]: unknown };

export type HostToServer =
  | { t: 'settings'; gameId: string }
  | { t: 'select'; gameId: string }
  | { t: 'start'; gameId: string; settings?: Settings }
  | {
      t:
        | 'again'
        | 'next'
        | 'lobby'
        | 'abort'
        | 'newCode'
        | 'closeLobby'
        | 'revokeAll'
        | 'shuffleTeams';
    }
  /** freeze the running game (timers, input) / let it go on */
  | { t: 'pause' | 'resume' }
  | { t: 'kick'; id: string }
  | { t: 'addBot' }
  | { t: 'removeBot'; id: string }
  | { t: 'teamCount'; n: number }
  | { t: 'teamMode'; on: boolean }
  /** hide this lobby from the Discord channels (or show it again) */
  | { t: 'discord'; hidden: boolean }
  /** allow or forbid creating new profiles in this lobby (guests are always possible) */
  | { t: 'newProfiles'; on: boolean }
  /** SFW lobby on/off (ignored when the VIP is limited to SFW) */
  | { t: 'sfw'; on: boolean }
  /** AI moderator: change the settings of the VIP (stored) / say something to try it out */
  | { t: 'moderator'; prefs: Partial<ModeratorPrefs> }
  | { t: 'moderatorTest' }
  /** ♥ on a game card: the VIP's favorite games come first (TV: the lobby owner's, remote: the VIP's own) */
  | { t: 'favorite'; gameId: string; on: boolean }
  | { t: 'setTeam'; pid: string; team: number }
  /** heartbeat of the host screen (every 5 s): without one for HOST_TIMEOUT the lobby is closed */
  | { t: 'hb' }
  /** the TV's music volume / track changed (shown on the VIP remote) */
  | { t: 'audio'; music: MusicState }
  | GameMsg;

export type PlayerToServer =
  | { t: 'hb'; v: boolean }
  /** measures the round trip: answered at once with { t: 'pong', n } */
  | { t: 'ping'; n: number }
  | { t: 'emote'; id: string }
  | { t: 'team'; team: number }
  | { t: 'watch'; on: boolean }
  /** the phone's sensors (sent after connecting and when they change) */
  | { t: 'caps'; motion: MotionState }
  | {
      t: 'vip';
      cmd: HostToServer | { t: 'music' | 'sfx' } | { t: 'musicVol'; vol: number } | ReportRequest;
    }
  | GameMsg;

// ------------------------------------------------------------------ shop

export interface ItemLock {
  reason: 'achievement' | 'price';
  key?: string;
  name?: string;
  price?: number;
}

export interface ShopListing {
  slots: readonly Slot[];
  gold: number;
  items: (Omit<Item, 'art' | 'arm' | 'pants'> & {
    lock: ItemLock | null;
    /** how it is obtained: an achievement reward, bought with gold, or free */
    kind: 'achievement' | 'gold' | 'free';
    /** gold items: bought already (others: true) */
    owned: boolean;
    /** an achievement reward that is still a secret (name empty, shown as "?") */
    hidden: boolean;
  })[];
  equip: Partial<Record<Slot, string>>;
  titles: Title[];
  title: string | null;
}
