import os from 'node:os';
import fs from 'node:fs';

import { genCode } from './auth.ts';
import { PALETTE, randomId } from './util.ts';
import { payouts } from './gold.ts';
import { saveDrawing } from './drawings.ts';
import { CORE_ACHIEVEMENTS, achText, missingCoreAchievements } from './achievements.ts';
import { ARCADE_GAMES } from './arcade.ts';
import { issueUrl, isReportKind, type ContentReport } from './report.ts';
import { LobbyBots } from './lobbybots.ts';
import { RoomModerator, normalizePrefs, DEFAULT_PREFS, type ModPlayer } from './moderator/index.ts';
import type { Slot } from '../shared/items.ts';

const MOTION_STATES: MotionState[] = ['ok', 'none', 'ask', 'denied', 'insecure', 'unknown'];
import { ContentTrack } from './tracking.ts';
import { isUntranslated } from './content.ts';
import { balanceTeams, shuffleTeams, TEAM_COLORS, MAX_TEAMS } from './teams.ts';
import type { RoomManager } from './rooms.ts';
import type { LobbySnapshot } from './discord/card.ts';
import type {
  Deps,
  GameCtx,
  GameDef,
  GameInstance,
  ModEvent,
  PlayerSocket,
  Profile,
  Socket,
} from './types.ts';
import type {
  AchievementInfo,
  GameInfo,
  HostRoomMsg,
  HostToServer,
  HostView,
  Phase,
  PlayerRoomMsg,
  PlayerToServer,
  Emote,
  ModeratorInfo,
  MotionState,
  PlayerView,
  ProfileDetails,
  PublicProfile,
  RankEntry,
  RankingInput,
  RoomPlayer,
  SchemaField,
  ServerToHost,
  ServerToPlayer,
  MusicState,
  Settings,
  StatLine,
  StatsCard,
  Team,
  TeamsInfo,
} from '../shared/protocol.ts';

/** Messages without the server clock (send() adds it). */
type Unstamped<T> = T extends unknown ? Omit<T, 'now'> : never;
type HostOut = Unstamped<ServerToHost>;
type PlayerOut = Unstamped<ServerToPlayer>;

const IN_DOCKER = fs.existsSync('/.dockerenv');

/** Host commands a VIP may send from their phone. */
const VIP_COMMANDS = new Set<string>([
  'settings',
  'select',
  'start',
  'again',
  'next',
  'pause',
  'resume',
  'lobby',
  'abort',
  'newCode',
  'teamCount',
  'teamMode',
  'shuffleTeams',
  'setTeam',
  'closeLobby',
  'discord',
  'newProfiles',
  'sfw',
]);
/** Remote commands only the lobby owner's phone may send (the AI moderator settings are stored on its profile). */
const OWNER_COMMANDS = new Set<string>(['moderator', 'moderatorTest']);
/** Remote commands that only the TV can execute (sound toggles; musicVol is checked separately). */
const REMOTE_ONLY = new Set<string>(['music', 'sfx']);

/** Game timers that can be frozen while the host pauses the game. */
interface GameClock {
  pause(): void;
  resume(): void;
}

/** Timestamps (keys ending in "At") further in the future than this are not game deadlines. */
const MAX_DEADLINE_MS = 24 * 3_600_000;

const EMOTE_RATE = 5; // tokens per second
const EMOTE_BURST = 10;
/** At most this many guest profiles per lobby. */
export const MAX_GUESTS = 200;

function lanAddress(): string | null {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) return a.address;
    }
  }
  return null;
}

/**
 * The one and only game room. Holds connected hosts & players, the running game and
 * routes messages between them. Games are plugged in via the game module interface
 * (see server/games/README.md).
 */
/** Shop slots as the moderator reads them (German, like the rest of its prompt). */
const SLOT_LABELS: Record<Slot, string> = {
  hat: 'Hut',
  hair: 'Frisur',
  glasses: 'Brille',
  outfit: 'Outfit',
  pants: 'Hose',
  arms: 'Ärmel',
  cape: 'Umhang',
  boots: 'Schuhe',
};

/** at most this many lobby remarks in a row (reset when a game ends) */
const LOBBY_TALK_MAX = 20;

export class Room {
  d: Deps;
  /** the lobby code, also the URL (/<code>) */
  code: string;
  manager: RoomManager | null;
  /** the VIP profile that opened the lobby – only it may show the host screen */
  owner: string | null = null;
  createdAt = Date.now();
  lastActive = Date.now();
  /** last heartbeat of any host screen (or its connect) – see RoomManager.sweep / HOST_TIMEOUT */
  hostSeen = Date.now();
  hosts = new Set<Socket>();
  /** profileId → its sockets (a phone may be connected twice for a moment) */
  socks = new Map<string, Set<PlayerSocket>>();
  phase: Phase = 'lobby';
  selectedGame: string;
  lastSettings: Record<string, Settings> = {};
  /** the running game – game specific messages are checked by the game itself */
  game: GameInstance<any> | null = null;
  gameId: string | null = null;
  ctx: GameCtx | null = null;
  participants = new Set<string>();
  hostView: HostView | null = null;
  playerViews = new Map<string, PlayerView>();
  /** pid → achievement key → { first, count } (this game) */
  earned = new Map<string, Map<string, { first: boolean; count: number }>>();
  /** the last finished game: ranking and the gold each player won */
  result: { gameId: string; ranking: RankEntry[]; gold: Map<string, number> } | null = null;
  emoteBuckets = new Map<string, { tokens: number; at: number }>();
  /** the last emote of every player (GameDef.emoteCooldown) */
  emoteAt = new Map<string, number>();
  /** "<pid>|<size>" → when that player last sent an emote of that size (M / L have a cooldown) */
  emoteSizeAt = new Map<string, number>();
  /** what the phones were last told about the emotes (a new list or SFW switch: they get it again) */
  emoteState: { list: Emote[]; sfw: boolean } | null = null;
  teamCount = 2;
  /** pid → team index (lobby choice, kept between games) */
  teamOf = new Map<string, number>();
  /** game id → played in teams (only for games with optional teams) */
  teamMode: Record<string, boolean> = {};
  /** the running game is played in teams */
  teamsActive = false;
  /** players who chose to only watch (audience) */
  watchers = new Set<string>();
  audienceView: PlayerView | null = null;
  settingsTimer?: NodeJS.Timeout;
  /** bots the host added to try out games */
  bots: LobbyBots = new LobbyBots(this);
  /** the lobby is not shown in the Discord channels (server/discord/) unless the VIP opts in */
  discordHidden = true;
  /** phones may create new profiles here (off by default – config NEW_PROFILES – existing profiles and guests only; the VIP can switch it) */
  newProfiles = false;
  /** the host switched the lobby to SFW (🔞 in the lobby; 18+ is the default) – see `sfw` */
  sfwChosen = false;
  /** guest profiles of this lobby (Store.transient, removed when the lobby closes) */
  guests = new Set<string>();
  /** pid → motion sensors of the phone (reported by the phone, see client/js/common/motion.ts) */
  motion = new Map<string, MotionState>();
  /** the AI moderator of this lobby (created on first use; never in demo rooms) */
  modInst: RoomModerator | null = null;
  modSeq = 0;
  /** pid → grace timer: lost the connection, keeps its place until the phone is back (RECONNECT_GRACE) */
  reconnecting = new Map<string, NodeJS.Timeout>();
  /** when the host paused the running game (null: running) */
  pausedAt: number | null = null;
  /** the TV's music (volume, track) as it last reported it – for the VIP remotes */
  music: MusicState | null = null;
  /** when the running game started (older timestamps are not shifted on resume) */
  gameStartedAt = 0;
  clocks = new WeakMap<GameCtx, GameClock>();

  /**
   * @param deps shared services (store, games, i18n, …); `manager` is the RoomManager (null for demo rooms)
   * @param code the lobby code (also the URL: /<code>)
   */
  constructor(deps: Deps, code = genCode(), manager: RoomManager | null = null) {
    this.d = deps;
    this.code = code;
    this.manager = manager;
    // the first game that can be played in the configured language
    this.selectedGame = (
      [...deps.games.values()].find((g) => !isUntranslated(g, deps.config)) ||
      [...deps.games.values()][0]
    )?.id;
    this.newProfiles = !!deps.config?.newProfiles;
  }

  // ------------------------------------------------------------------ AI moderator

  /** lobby small talk (MODERATOR_LOBBY_SECONDS): the timer, since when nobody plays, remarks so far, who was there last time */
  lobbyTalkTimer: NodeJS.Timeout | null = null;
  lobbySince = Date.now();
  lobbyTalks = 0;
  lobbySeen = new Set<string>();

  /** Starts the lobby small talk (once per room; it checks the phase itself). */
  startLobbyTalk() {
    const svc = this.d.moderator;
    const sec = svc?.cfg.lobbySeconds || 0;
    if (this.lobbyTalkTimer || !sec || !svc?.enabled || !this.manager) return;
    this.lobbyTalkTimer = setInterval(() => this.lobbyTalk(), sec * 1000);
    this.lobbyTalkTimer.unref?.();
  }

  /** In the lobby: a remark about the players there or how long everybody has been waiting. */
  lobbyTalk() {
    if (this.manager?.rooms.get(this.code) !== this) {
      clearInterval(this.lobbyTalkTimer!);
      this.lobbyTalkTimer = null;
      return;
    }
    // an abandoned lobby (TV left on overnight) must not use up the comment limit
    if (
      this.phase !== 'lobby' ||
      !this.tvCount() ||
      this.lobbyTalks >= LOBBY_TALK_MAX ||
      !this.mod?.active
    )
      return;
    const online = this.playerList().filter((p) => p.online);
    if (!online.length) return;
    const fresh = online.filter((p) => !this.lobbySeen.has(p.id)).map((p) => p.name);
    const first = this.lobbyTalks === 0;
    const minutes = Math.round((Date.now() - this.lobbySince) / 60_000);
    const said = this.mod.offer(
      {
        kind: 'lobby',
        what:
          first && this.result === null
            ? 'Die Party fängt gerade an, noch läuft kein Spiel. Sag kurz etwas über die Leute in der Lobby.'
            : `Noch läuft kein Spiel – ihr wartet seit ${minutes} Minute(n) in der Lobby. Mach einen kurzen Spruch: über einen der Spieler, über neue Gäste oder darüber, wie lange du schon auf den Start wartest. Nicht immer dasselbe Thema.`,
        facts: {
          spieler: online.map((p) => p.name),
          neuDazu: fresh.length && !first ? fresh : undefined,
          wartezeitMinuten: minutes,
          ausgewaehltesSpiel: this.d.i18n.t(`${this.selectedGame}.name`),
          letztesSpiel: this.result ? this.d.i18n.t(`${this.result.gameId}.name`) : undefined,
        },
        weight: 1,
        stale: () => this.phase !== 'lobby',
      },
      { force: true },
    );
    if (!said) return;
    this.lobbyTalks++;
    this.lobbySeen = new Set(online.map((p) => p.id));
  }

  /** The moderator of this lobby – null without API key or in demo rooms. */
  get mod(): RoomModerator | null {
    const svc = this.d.moderator;
    if (!svc?.enabled || !this.manager) return null;
    if (!this.modInst) {
      const room = this;
      this.modInst = new RoomModerator(svc, {
        prefs: () => room.modPrefs(),
        gameId: () => room.gameId,
        gameProfile: () => (room.gameId ? room.d.games.get(room.gameId)?.moderator : undefined),
        gameName: () =>
          room.gameId ? room.d.i18n.t(`${room.gameId}.name`) : room.d.i18n.t('moderator.lobby'),
        send: (msg) => room.toHosts({ t: 'mod', id: ++room.modSeq, ...msg }),
        sfw: () => room.sfw,
        alive: () => room.manager?.rooms.get(room.code) === room,
        lobby: () => room.code,
        vip: () => {
          const p = room.d.store.profile(room.owner);
          return p ? { id: p.id, name: p.name } : null;
        },
        players: () => room.modPlayers(),
      });
    }
    return this.modInst;
  }

  // ------------------------------------------------------------------ SFW / 18+

  /** The admin limited the VIP hosting this lobby to SFW: always SFW, no switch. */
  get sfwLocked(): boolean {
    return !!this.d.store.profile(this.owner)?.sfwOnly;
  }

  /**
   * SFW lobby: adult content sets and shop items are hidden (worn ones are taken off), offensive
   * words in player texts are masked and the AI moderator keeps it clean.
   */
  get sfw(): boolean {
    return this.sfwChosen || this.sfwLocked;
  }

  /** SFW: takes the adult items off everybody here (stored – they put them on again themselves). */
  enforceSfw(): boolean {
    const shop = this.d.shop;
    if (!this.sfw || !shop) return false;
    let changed = false;
    for (const pid of new Set([...this.socks.keys(), ...this.participants])) {
      const p = this.d.store.profile(pid);
      if (p && shop.stripNsfw(p)) changed = true;
    }
    if (changed) this.d.store.save();
    return changed;
  }

  /** The settings of a game as this lobby offers them: SFW drops the 18+ options (content sets). */
  sfwSchema(schema: SchemaField[]): SchemaField[] {
    if (!this.sfw) return schema;
    return schema.map((f) => {
      if (f.type === 'multi') {
        const options = f.options.filter((o) => !o.nsfw);
        const ok = new Set(options.map((o) => o.value));
        return { ...f, options, default: f.default.filter((v) => ok.has(v)) };
      }
      if (f.type === 'select') {
        const options = f.options.filter((o) => !o.nsfw);
        return {
          ...f,
          options,
          default: options.some((o) => o.value === f.default)
            ? f.default
            : (options[0]?.value ?? f.default),
        };
      }
      return f;
    });
  }

  /** The moderator settings of the VIP hosting this lobby. */
  modPrefs() {
    return normalizePrefs(this.d.store.profile(this.owner)?.moderator, DEFAULT_PREFS);
  }

  /** The players of the lobby as the moderator sees them: name, worn items, title, profile picture. */
  modPlayers(): ModPlayer[] {
    const { store, shop, media } = this.d;
    const out: ModPlayer[] = [];
    for (const rp of this.playerList()) {
      const p = store.profile(rp.id);
      if (!p) continue;
      const gear: string[] = [];
      for (const [slot, id] of Object.entries(shop ? shop.equipOf(p, { sfw: this.sfw }) : {})) {
        const it = id && shop!.item(id);
        if (it) gear.push(`${SLOT_LABELS[slot as Slot] || slot}: ${it.name}`);
      }
      out.push({
        id: p.id,
        name: p.name,
        gear,
        title: shop?.titleOf(p, { sfw: this.sfw })?.text || null,
        picture: p.image ? { file: media.avatarPath(p.id), v: p.image } : null,
      });
    }
    return out;
  }

  /** Offers a moment to the moderator (if there is one). */
  moderate(ev: ModEvent, opts?: { force?: boolean }) {
    this.mod?.offer(ev, opts);
  }

  nameOf(pid: string): string {
    return this.d.store.profile(pid)?.name || '?';
  }

  // ------------------------------------------------------------------ teams

  gameDef(id: string = this.gameId || this.selectedGame): GameDef | null {
    return this.d.games.get(id) || null;
  }

  isTeamGame(id?: string): boolean {
    const def = this.gameDef(id);
    if (!def?.teams) return false;
    return !def.teams.optional || !!this.teamMode[def.id];
  }

  teamName(i: number): string {
    return this.d.i18n.t(`teams.names.${i}`);
  }

  teamsInfo(): TeamsInfo {
    const def = this.gameDef(this.selectedGame);
    const min = def?.teams?.min || 2;
    const max = Math.min(MAX_TEAMS, def?.teams?.max || MAX_TEAMS);
    // the room keeps its team count between games; a game may allow fewer teams
    const count = Math.max(min, Math.min(max, this.teamCount));
    return {
      enabled: this.isTeamGame(this.selectedGame),
      optional: !!def?.teams?.optional,
      count,
      min,
      max,
      list: TEAM_COLORS.slice(0, count).map((color, id) => ({
        id,
        color,
        name: this.teamName(id),
      })),
      of: Object.fromEntries(this.teamOf),
    };
  }

  /** Teams of the running game: [{ id, name, color, members }] (only teams with members). */
  teamsList(): Team[] {
    const out: Team[] = [];
    for (let id = 0; id < this.teamCount; id++) {
      const members = [...this.participants].filter((pid) => this.teamOf.get(pid) === id);
      if (members.length)
        out.push({ id, name: this.teamName(id), color: TEAM_COLORS[id], members });
    }
    return out;
  }

  isAudience(pid: string): boolean {
    return this.phase !== 'lobby' && !this.participants.has(pid) && this.isOnline(pid);
  }

  audienceMembers(): string[] {
    return [...this.socks.keys()].filter((pid) => this.isAudience(pid));
  }

  // ---------------------------------------------------------------- helpers

  send(ws: Socket, obj: HostOut | PlayerOut) {
    if (ws.readyState === 1) ws.send(JSON.stringify({ ...obj, now: Date.now() }));
  }

  toHosts(obj: HostOut) {
    for (const ws of this.hosts) this.send(ws, obj);
  }

  toPlayer(pid: string, obj: PlayerOut) {
    for (const ws of this.socks.get(pid) || []) this.send(ws, obj);
  }

  toPlayers(obj: PlayerOut) {
    for (const pid of this.socks.keys()) this.toPlayer(pid, obj);
  }

  isOnline(pid: string): boolean {
    return this.socks.has(pid);
  }

  /** `sfw`: without adult items, family-friendly title (default: this lobby). */
  publicProfile(p: Profile, sfw = this.sfw): PublicProfile {
    return {
      id: p.id,
      name: p.name,
      color: p.color,
      avatar: p.image ? `/media/avatars/${p.id}.png?v=${p.image}` : null,
      // selfies for emotions (optional, see FACE_EMOTIONS) – the avatar falls back to `avatar`
      faces: Object.fromEntries(
        Object.entries(p.faces || {})
          .filter(([, v]) => v)
          .map(([e, v]) => [e, `/media/avatars/${p.id}-${e}.png?v=${v}`]),
      ),
      equip: this.d.shop ? this.d.shop.equipOf(p, { sfw }) : {},
      title: this.d.shop ? this.d.shop.titleOf(p, { sfw }) : null,
      build: p.build || 'normal',
      ...(p.skin ? { skin: p.skin } : {}),
      ...(p.glassesY ? { glassesY: p.glassesY } : {}),
      vip: !!p.vip,
      ...(p.guest ? { guest: true } : {}),
    };
  }

  playerList(): RoomPlayer[] {
    const ids = new Set([...this.socks.keys(), ...this.reconnecting.keys(), ...this.participants]);
    const out: RoomPlayer[] = [];
    for (const id of ids) {
      const p = this.d.store.profile(id);
      if (!p) continue;
      out.push({
        ...this.publicProfile(p),
        online: this.isOnline(id),
        reconnecting: this.reconnecting.has(id),
        playing: this.participants.has(id),
        watching: this.watchers.has(id),
        team: this.teamOf.get(id) ?? null,
        bot: this.bots.has(id),
        motion: this.bots.has(id) ? 'ok' : this.motion.get(id) || 'unknown',
      });
    }
    return out;
  }

  /**
   * The game selection as `pid` (a VIP) sees it: their favorites first, sorted by name, then the
   * other games in their usual order. Without `pid` (or favorites) the usual order.
   */
  gamesList(pid: string | null = null): GameInfo[] {
    const t = this.d.i18n.t;
    const favs = new Set(this.d.store.profile(pid)?.favorites);
    const list = [...this.d.games.values()].map((g) => ({
      id: g.id,
      icon: g.icon,
      name: t(`${g.id}.name`),
      tagline: t(`${g.id}.tagline`),
      minPlayers: g.minPlayers,
      maxPlayers: g.maxPlayers,
      teams: g.teams || null,
      audience: !!g.audience,
      needs: g.needs || [],
      beta: !!g.beta,
      untranslated: this.untranslated(g),
      favorite: favs.has(g.id),
    }));
    const byName = new Intl.Collator(this.d.config?.lang || undefined).compare;
    return [
      ...list.filter((g) => g.favorite).sort((a, b) => byName(a.name, b.name)),
      ...list.filter((g) => !g.favorite),
    ];
  }

  /** ♥ on a game card: marks the game as one of the VIP's favorites (stored on the profile) or unmarks it. */
  setFavorite(pid: string | null, gameId: unknown, on: unknown) {
    const p = this.d.store.profile(pid);
    if (!p?.vip || p.guest || typeof gameId !== 'string' || !this.d.games.has(gameId)) return;
    const favs = new Set(p.favorites);
    if (on) favs.add(gameId);
    else favs.delete(gameId);
    if (favs.size) p.favorites = [...favs];
    else delete p.favorites;
    this.d.store.save();
    this.broadcastRoom();
  }

  /** A content game without any content in the configured language (and no custom content). */
  untranslated(g: GameDef): boolean {
    return isUntranslated(g, this.d.config);
  }

  joinUrl(ws?: Socket): string {
    const { config } = this.d;
    if (config.publicUrl) return config.publicUrl;
    let hostname = String(ws?.hostHeader || 'localhost').replace(/:\d+$/, '');
    // outside of docker we can guess the LAN address; inside a container we would only see the container IP
    if (/^(localhost|127\.|\[::1\])/.test(hostname) && !IN_DOCKER)
      hostname = lanAddress() || hostname;
    // built-in HTTPS: phones only allow the microphone (Karaoke) on secure pages
    if (config.httpsPort) {
      const sp = config.publicHttpsPort || config.httpsPort;
      return `https://${hostname}${sp === 443 ? '' : `:${sp}`}`;
    }
    const port = config.publicPlayerPort || config.playerPort;
    return `http://${hostname}${port === 80 ? '' : `:${port}`}`;
  }

  /** The address for links outside of the TV (Discord): PUBLIC_URL or what the TV was opened with; null without TV. */
  externalJoinBase(): string | null {
    if (this.d.config.publicUrl) return this.d.config.publicUrl;
    const tv = [...this.hosts].find((ws) => !ws.viewer);
    return tv ? this.joinUrl(tv) : null;
  }

  /** What the Discord bot shows of this lobby. */
  discordSnapshot(): LobbySnapshot {
    const { store, i18n, media } = this.d;
    const id = this.gameId || this.selectedGame;
    const def = this.gameDef(id);
    const players = this.playerList().map((p) => {
      const prof = store.profile(p.id);
      const image = prof?.image || 0;
      return {
        id: p.id,
        name: p.name,
        color: p.color,
        avatar: image ? media.avatarPath(p.id) : null,
        avatarV: image,
        online: p.online,
        playing: p.playing,
        watching: p.watching,
        bot: p.bot,
      };
    });
    return {
      code: this.code,
      hidden: this.discordHidden,
      joinBase: this.externalJoinBase(),
      phase: this.phase,
      host: (this.owner && store.profile(this.owner)?.name) || null,
      createdAt: this.createdAt,
      game: {
        id,
        icon: def?.icon || '🎮',
        name: i18n.t(`${id}.name`),
        tagline: i18n.t(`${id}.tagline`),
        minPlayers: def?.minPlayers ?? 1,
        maxPlayers: def?.maxPlayers ?? 1,
      },
      players,
    };
  }

  /** Tells the Discord bot (via the RoomManager) that something about this lobby changed. */
  notifyLobby() {
    if (this.manager?.rooms.get(this.code) === this)
      this.manager.events.emit('lobby', { type: 'change', code: this.code });
  }

  /** The "Auf Discord" switch: only while the bot is online. */
  discordInfo(): { hidden: boolean } | undefined {
    return this.d.discord?.online && this.manager ? { hidden: this.discordHidden } : undefined;
  }

  roomMsgForHost(ws: Socket): HostRoomMsg {
    return {
      t: 'room',
      code: this.code,
      joinUrl: this.joinUrl(ws),
      repoUrl: this.d.config?.reportUrl || '',
      phase: this.phase,
      gameId: this.gameId,
      selectedGame: this.selectedGame,
      players: this.playerList(),
      games: this.gamesList(this.owner),
      teams: this.teamsInfo(),
      emotes: this.emotes(),
      discord: this.discordInfo(),
      newProfiles: this.newProfiles,
      sfw: this.sfw,
      sfwLocked: this.sfwLocked,
      moderator: this.moderatorInfo(),
      paused: this.pausedAt !== null,
      pausable: this.canPause(),
    };
  }

  roomMsgForPlayer(
    pid: string,
    players = this.playerList(),
    teams = this.teamsInfo(),
  ): PlayerRoomMsg {
    const msg: PlayerRoomMsg = {
      t: 'room',
      phase: this.phase,
      gameId: this.gameId,
      selectedGame: this.selectedGame,
      selectedName: this.d.i18n.t(`${this.selectedGame}.name`),
      selectedNeeds: this.gameDef(this.selectedGame)?.needs || [],
      players,
      teams,
      paused: this.pausedAt !== null,
    };
    // the VIP remote control needs what the TV lobby shows
    if (this.d.store.profile(pid)?.vip) {
      msg.vip = {
        code: this.code,
        games: this.gamesList(pid),
        canAgain: !!this.result,
        canReport: !!this.d.config.reportUrl,
        discord: this.discordInfo(),
        newProfiles: this.newProfiles,
        pausable: this.canPause(),
        sfw: this.sfw,
        sfwLocked: this.sfwLocked,
      };
      // the lobby owner's phone can change the AI moderator (its own stored settings)
      if (pid === this.owner) msg.vip.moderator = this.moderatorInfo();
      if (this.music) msg.vip.music = this.music;
    }
    return msg;
  }

  /** The AI moderator for the settings (TV modal, owner's remote) – only when the server has one. */
  moderatorInfo(): ModeratorInfo | undefined {
    return this.mod
      ? this.d.moderator!.info(this.modPrefs(), (id) => this.d.i18n.t(`moderator.moods.${id}`))
      : undefined;
  }

  broadcastRoom() {
    for (const ws of this.hosts) this.send(ws, this.roomMsgForHost(ws));
    const players = this.playerList();
    const teams = this.teamsInfo();
    for (const pid of this.socks.keys())
      this.toPlayer(pid, this.roomMsgForPlayer(pid, players, teams));
    this.syncEmotes();
    this.notifyLobby();
  }

  /** The emote bar of this lobby: no 18+ emotes in SFW lobbies. */
  emotes(): Emote[] {
    const all = this.d.media.emotes;
    return this.sfw ? all.filter((e) => !e.nsfw) : all;
  }

  /** Phones get the emote bar again when the admin changed it or the lobby switched SFW. */
  syncEmotes() {
    const now = { list: this.d.media.emotes, sfw: this.sfw };
    const prev = this.emoteState;
    this.emoteState = now;
    if (prev && (prev.list !== now.list || prev.sfw !== now.sfw))
      this.toPlayers({ t: 'emotes', emotes: this.emotes() });
  }

  playerView(pid: string): PlayerView {
    if (this.phase === 'lobby') return { screen: 'lobby' };
    const v = this.playerViews.get(pid);
    if (v) return v;
    if (this.phase === 'game' && !this.participants.has(pid)) {
      return this.audienceView
        ? ({ ...this.audienceView, audience: true } as PlayerView)
        : { screen: 'spectate', audience: true };
    }
    return { screen: 'spectate' };
  }

  sendPlayerView(pid: string) {
    this.toPlayer(pid, { t: 'view', view: this.playerView(pid) });
  }

  sendHostView() {
    this.toHosts({ t: 'view', view: this.phase === 'lobby' ? null : this.hostView });
  }

  // ------------------------------------------------------------ connections

  /** The VIP's TV screens (host sockets without the read-only TV views of players, see Socket.viewer). */
  tvCount(): number {
    let n = 0;
    for (const ws of this.hosts) if (!ws.viewer) n++;
    return n;
  }

  /** A host screen – or a read-only TV view (`ws.viewer`, /tv/<CODE>): it gets the same messages. */
  addHost(ws: Socket) {
    this.hosts.add(ws);
    if (!ws.viewer) {
      this.hostAlive(ws);
      this.startLobbyTalk();
      // the first TV gives the lobby its address (without PUBLIC_URL)
      if (this.tvCount() === 1) this.notifyLobby();
    }
    this.send(ws, this.roomMsgForHost(ws));
    this.send(ws, { t: 'view', view: this.phase === 'lobby' ? null : this.hostView });
  }

  removeHost(ws: Socket) {
    this.hosts.delete(ws);
  }

  /** A host screen sent something (heartbeat or command): it is still there. Read-only TV views don't count. */
  hostAlive(ws: Socket) {
    if (ws.viewer) return;
    ws.lastHb = Date.now();
    this.hostSeen = ws.lastHb;
  }

  addPlayer(socket: Socket, pid: string): PlayerSocket {
    const ws: PlayerSocket = Object.assign(socket, { pid });
    // idle detection (see RoomManager.sweep): phones send heartbeats with their visibility
    ws.lastHb = Date.now();
    ws.hiddenSince = null;
    this.lastActive = Date.now();
    let set = this.socks.get(pid);
    const fresh = !set;
    // back within the grace period: no "joined" fanfare on the TV
    const back = this.endGrace(pid);
    if (!set) this.socks.set(pid, (set = new Set()));
    set.add(ws);
    const def = this.gameDef();
    const full = def && this.participants.size >= def.maxPlayers;
    if (
      def &&
      this.game &&
      !this.participants.has(pid) &&
      this.phase === 'game' &&
      !this.watchers.has(pid) &&
      !full
    ) {
      this.participants.add(pid);
      if (this.teamsActive)
        this.teamOf = balanceTeams([...this.participants], this.teamOf, this.teamCount);
      if (this.game.onJoin?.(pid) === false) this.participants.delete(pid);
    } else if (this.game && fresh) {
      this.game.onReconnect?.(pid);
    }
    if (fresh && !back) this.toHosts({ t: 'joined', pid });
    if (fresh) {
      this.grantRetroactive(pid);
      // SFW lobby: adult items come off when you join
      const p = this.d.store.profile(pid);
      if (this.sfw && p && this.d.shop?.stripNsfw(p)) this.d.store.save();
    }
    this.broadcastRoom();
    this.send(ws, { t: 'view', view: this.playerView(pid) });
    return ws;
  }

  removePlayer(ws: PlayerSocket) {
    const set = this.socks.get(ws.pid);
    if (!set) return;
    set.delete(ws);
    if (set.size === 0) {
      this.socks.delete(ws.pid);
      // lost connection (network, browser in the background …): the player keeps their place for a
      // while. A running game goes on without them (onLeave) – they are back in it when they reconnect.
      if (!ws.final && !ws.bot) this.startGrace(ws.pid);
      this.game?.onLeave?.(ws.pid);
      this.broadcastRoom();
    }
  }

  /**
   * Close all sockets of a profile on purpose (code 4001 = choose profile again, 4002 =
   * re-authenticate, 4004 = lobby closed): no grace period, the player leaves the lobby list.
   */
  disconnectProfile(pid: string, code: number, reason: string) {
    if (this.endGrace(pid)) this.broadcastRoom();
    for (const ws of [...(this.socks.get(pid) || [])]) {
      ws.final = true;
      ws.close(code, reason);
    }
  }

  // ------------------------------------------------------- reconnect grace

  startGrace(pid: string) {
    const sec = this.d.config.reconnectGrace;
    if (!sec || !this.d.store.profile(pid)) return;
    this.endGrace(pid);
    const timer = setTimeout(() => {
      this.reconnecting.delete(pid);
      this.broadcastRoom();
    }, sec * 1000);
    timer.unref?.();
    this.reconnecting.set(pid, timer);
  }

  /** Ends the grace period of a player (back or gone for good); true if there was one. */
  endGrace(pid: string): boolean {
    const timer = this.reconnecting.get(pid);
    if (!timer) return false;
    clearTimeout(timer);
    this.reconnecting.delete(pid);
    return true;
  }

  dropReconnecting() {
    for (const timer of this.reconnecting.values()) clearTimeout(timer);
    this.reconnecting.clear();
  }

  // ----------------------------------------------------------------- pause

  /** A game is running that the host may pause (real-time games opt out with `pausable: false`). */
  canPause(): boolean {
    return (
      this.phase === 'game' && !!this.game && this.gameDef(this.gameId || '')?.pausable !== false
    );
  }

  /** The host pauses the game: its timers stand still and phones can't play until it goes on. */
  pauseGame() {
    if (this.pausedAt !== null || !this.canPause() || !this.ctx) return;
    this.pausedAt = Date.now();
    this.clocks.get(this.ctx)?.pause();
    this.broadcastRoom();
  }

  /**
   * The game goes on: deadlines and start times move by the paused time, the timers run on with
   * what was left, and every screen gets its view again (TV and phones redraw their countdowns).
   */
  resumeGame() {
    if (this.pausedAt === null) return;
    const at = this.pausedAt;
    const delta = Date.now() - at;
    this.pausedAt = null;
    if (this.ctx) {
      this.shiftDeadlines(delta, at);
      this.clocks.get(this.ctx)?.resume();
    }
    // views first, then the room message: the screens redraw with the moved deadlines
    this.sendHostView();
    for (const pid of this.socks.keys()) this.sendPlayerView(pid);
    this.broadcastRoom();
  }

  /**
   * Games keep their deadlines as absolute timestamps (endsAt, turnEndsAt, startedAt …) in their
   * state and in the views they sent. After a pause all of them move by the paused time.
   */
  shiftDeadlines(delta: number, pausedAt: number) {
    const lo = this.gameStartedAt;
    const hi = pausedAt + MAX_DEADLINE_MS;
    const seen = new Set<object>();
    const walk = (o: unknown, depth: number) => {
      if (!o || typeof o !== 'object' || depth > 10 || seen.has(o)) return;
      seen.add(o);
      if (o instanceof Map || o instanceof Set || Array.isArray(o)) {
        for (const v of o.values()) walk(v, depth + 1);
        return;
      }
      // only game state: plain objects and the game itself – never class instances like engines,
      // content trackers or services (they may reach the store with its persistent timestamps)
      const proto = Object.getPrototypeOf(o);
      if (o !== this.game && proto !== Object.prototype && proto !== null) return;
      const rec = o as Record<string, unknown>;
      for (const k of Object.keys(rec)) {
        if (k === 'ctx') continue;
        const v = rec[k];
        if (typeof v === 'number') {
          if (/At$/.test(k) && v >= lo && v <= hi) rec[k] = v + delta;
        } else walk(v, depth + 1);
      }
    };
    walk(this.game, 0);
    walk(this.hostView, 0);
    walk(this.audienceView, 0);
    for (const v of this.playerViews.values()) walk(v, 0);
  }

  profileChanged() {
    this.broadcastRoom();
  }

  // ----------------------------------------------------------------- guests

  /** A guest of this lobby with that name (case-insensitive). */
  guestByName(name: string): Profile | null {
    const n = name.toLocaleLowerCase('de');
    for (const id of this.guests) {
      const p = this.d.store.profile(id);
      if (p?.name.toLocaleLowerCase('de') === n) return p;
    }
    return null;
  }

  /** Creates a guest profile that only exists for this lobby (never saved). Null: too many guests. */
  addGuest(name: string, color: string): Profile | null {
    if (this.guests.size >= MAX_GUESTS) return null;
    const id = `guest-${randomId(8)}`;
    const p: Profile = {
      id,
      name,
      color,
      image: 0,
      guest: true,
      createdAt: Date.now(),
      stats: { gamesPlayed: 0, gamesWon: 0, games: {} },
      achievements: {},
    };
    this.d.store.transient.set(id, p);
    this.guests.add(id);
    return p;
  }

  /** The lobby closes: its guest profiles (and their pictures) are gone. */
  dropGuests() {
    const { store, media } = this.d;
    for (const id of this.guests) {
      const p = store.profile(id);
      if (p?.image || Object.keys(p?.faces || {}).length) {
        try {
          media.removeAvatar(p!, null, { all: true });
        } catch (e) {
          console.error(e);
        }
      }
      store.dropTransient(id);
    }
    this.guests.clear();
  }

  // --------------------------------------------------------------- messages

  async onHostMessage(ws: Socket, msg: HostToServer) {
    const { store, games, auth } = this.d;
    switch (msg.t) {
      // heartbeat: counted in ws.ts (Room.hostAlive) – VIP phones can't send it (not in VIP_COMMANDS)
      case 'hb':
        break;
      // the TV's music changed: the VIP remotes show volume and track (VIP phones can't send it)
      case 'audio': {
        const m = msg.music;
        const vol = Number(m?.vol);
        if (!Number.isFinite(vol)) return;
        const track = typeof m.track === 'string' ? m.track.slice(0, 40) : null;
        const music: MusicState = {
          vol: Math.round(Math.max(0, Math.min(100, vol))),
          muted: !!m.muted,
          track,
        };
        if (JSON.stringify(music) === JSON.stringify(this.music)) return;
        this.music = music;
        const players = this.playerList();
        const teams = this.teamsInfo();
        for (const pid of this.socks.keys())
          if (store.profile(pid)?.vip)
            this.toPlayer(pid, this.roomMsgForPlayer(pid, players, teams));
        break;
      }
      case 'settings': {
        const g = games.get(msg.gameId);
        if (!g) return;
        const schema = this.sfwSchema(await g.settingsSchema(this.d));
        this.send(ws, {
          t: 'settings',
          gameId: g.id,
          schema,
          values: this.lastSettings[g.id]
            ? this.normalizeSettings(schema, this.lastSettings[g.id])
            : null,
        });
        break;
      }
      case 'select':
        if (games.has(msg.gameId)) {
          this.selectedGame = msg.gameId;
          this.broadcastRoom();
        }
        break;
      case 'start':
        await this.startGame(msg.gameId, msg.settings || {}, ws);
        break;
      case 'again':
        if (this.result)
          await this.startGame(this.result.gameId, this.lastSettings[this.result.gameId] || {}, ws);
        break;
      case 'next':
        if (this.phase === 'podium') this.showStats();
        else if (this.phase === 'stats') this.toLobby();
        else if (this.pausedAt === null) this.game?.onHost?.({ a: 'next' });
        break;
      case 'pause':
        this.pauseGame();
        break;
      case 'resume':
        this.resumeGame();
        break;
      case 'game':
        if (this.pausedAt === null) this.game?.onHost?.(msg);
        break;
      case 'lobby':
      case 'abort':
        this.toLobby();
        break;
      case 'newCode':
        // the code is also the lobby's address – the manager re-registers it
        if (this.manager) this.manager.rekey(this);
        else this.code = genCode();
        this.broadcastRoom();
        break;
      case 'closeLobby':
        this.manager?.close(this);
        break;
      case 'kick':
        // only players of this lobby (the profile has to enter the code again)
        if (!this.socks.has(msg.id) && !this.participants.has(msg.id)) return;
        auth.revokeProfile(msg.id);
        this.disconnectProfile(msg.id, 4002, 'kicked');
        break;
      case 'addBot':
        if (this.phase !== 'game') this.bots.add();
        break;
      case 'removeBot':
        this.bots.remove(msg.id);
        break;
      case 'revokeAll':
        // signs out every device of this lobby (they need the new code to come back)
        auth.revokeRoom(this.code);
        for (const pid of [...this.socks.keys()]) this.disconnectProfile(pid, 4002, 'revoked');
        if (this.manager) this.manager.rekey(this);
        else this.code = genCode();
        this.broadcastRoom();
        break;
      case 'teamCount': {
        const info = this.teamsInfo();
        const n = Math.max(info.min, Math.min(info.max, Number(msg.n) || 2));
        if (n === info.count || this.phase === 'game') return;
        this.teamCount = n;
        for (const [pid, team] of this.teamOf) if (team >= n) this.teamOf.delete(pid);
        this.broadcastRoom();
        break;
      }
      case 'teamMode': {
        const def = this.gameDef(this.selectedGame);
        if (this.phase === 'game' || !def?.teams?.optional) return;
        this.teamMode[def.id] = !!msg.on;
        this.broadcastRoom();
        break;
      }
      case 'shuffleTeams':
        if (this.phase === 'game') return;
        this.teamOf = shuffleTeams(
          [...this.socks.keys()].filter((pid) => !this.watchers.has(pid)),
          this.teamsInfo().count,
        );
        this.broadcastRoom();
        break;
      case 'discord':
        this.discordHidden = !!msg.hidden;
        this.broadcastRoom();
        break;
      case 'newProfiles':
        this.newProfiles = !!msg.on;
        this.broadcastRoom();
        break;
      case 'sfw':
        // a VIP the admin limited to SFW has no switch
        if (this.sfwLocked) return;
        this.sfwChosen = !!msg.on;
        this.enforceSfw();
        this.broadcastRoom();
        // open settings screens reload (the 18+ sets come and go)
        this.toHosts({ t: 'settingsChanged', gameId: this.selectedGame });
        break;
      case 'moderator': {
        const vip = store.profile(this.owner);
        if (!this.mod || !vip || vip.guest) return;
        vip.moderator = normalizePrefs(msg.prefs, this.modPrefs());
        store.save();
        this.broadcastRoom();
        break;
      }
      // the TV marks the lobby owner's favorites (a VIP phone its own, see onVipMessage)
      case 'favorite':
        this.setFavorite(this.owner, msg.gameId, msg.on);
        break;
      case 'moderatorTest': {
        const players = this.playerList()
          .filter((p) => p.online)
          .map((p) => p.name);
        this.moderate(
          {
            kind: 'test',
            what: 'Der Gastgeber probiert dich gerade aus. Stell dich in deinem Stil kurz vor und begrüße die Runde.',
            facts: { spieler: players },
            weight: 1,
          },
          { force: true },
        );
        break;
      }
      case 'setTeam': {
        if (this.phase === 'game' || !store.profile(msg.pid)) return;
        const team = Number(msg.team);
        if (Number.isInteger(team) && team >= 0 && team < this.teamsInfo().count)
          this.teamOf.set(msg.pid, team);
        this.broadcastRoom();
        break;
      }
      default:
    }
  }

  /** A VIP phone sends host commands; sound toggles are forwarded to the TV. */
  async onVipMessage(ws: PlayerSocket, msg: Extract<PlayerToServer, { t: 'vip' }>) {
    const cmd = msg?.cmd;
    if (!this.d.store.profile(ws.pid)?.vip || typeof cmd?.t !== 'string') return;
    if (REMOTE_ONLY.has(cmd.t)) {
      this.toHosts({ t: 'remote', cmd: cmd.t as 'music' | 'sfx' });
      return;
    }
    if (cmd.t === 'musicVol') {
      const vol = Number((cmd as { vol?: unknown }).vol);
      if (Number.isFinite(vol))
        this.toHosts({
          t: 'remote',
          cmd: 'musicVol',
          vol: Math.round(Math.max(0, Math.min(100, vol))),
        });
      return;
    }
    if (cmd.t === 'report') return this.sendReport(ws, cmd);
    if (cmd.t === 'favorite')
      return this.setFavorite(
        ws.pid,
        (cmd as { gameId?: unknown }).gameId,
        (cmd as { on?: unknown }).on,
      );
    if (OWNER_COMMANDS.has(cmd.t) ? ws.pid !== this.owner : !VIP_COMMANDS.has(cmd.t)) return;
    this.toHosts({ t: 'remote', cmd: 'wake' });
    await this.onHostMessage(ws, cmd as HostToServer);
  }

  /**
   * Problem report (🚩 on VIP phones): a link to a prefilled GitHub issue. Display and function
   * reports get the context (screen, game, device); content reports what the game shows right now
   * – only if it is shipped with partyslop (own sets are fixed in their own files).
   */
  sendReport(
    ws: PlayerSocket,
    cmd: { kind?: unknown; client?: { screen?: unknown; ua?: unknown; size?: unknown } },
  ) {
    const kind = isReportKind(cmd.kind) ? cmd.kind : 'bug';
    const repo = this.d.config.reportUrl;
    if (!repo) return this.send(ws, { t: 'report', kind, problem: 'off' });
    const t = this.d.i18n.t;
    const gameName = this.gameId ? t(`${this.gameId}.name`) : null;
    if (kind === 'content') {
      const r = this.gameId ? this.game?.report?.() : null;
      if (!r || !gameName) return this.send(ws, { t: 'report', kind, problem: 'nothing' });
      if (r.custom)
        return this.send(ws, { t: 'report', kind, problem: 'custom', set: r.set || '' });
      return this.send(ws, { t: 'report', kind, url: issueUrl(repo, kind, gameName, r) });
    }
    const where = gameName || t(`report.phase.${this.phase}`);
    const c = cmd.client || {};
    const r: ContentReport = {
      lines: [
        ['Phase', this.phase],
        ['Ausgewähltes Spiel', this.phase === 'lobby' ? t(`${this.selectedGame}.name`) : null],
        ['Ansicht', typeof c.screen === 'string' ? c.screen : null],
        ['Gerät', typeof c.ua === 'string' ? c.ua : null],
        ['Bildschirm', typeof c.size === 'string' ? c.size : null],
        ['Spieler online', this.socks.size],
      ],
    };
    this.send(ws, { t: 'report', kind, url: issueUrl(repo, kind, where, r) });
  }

  /** Tell host screens that the settings schema of a game changed (e.g. download progress). */
  settingsChanged(gameId: string) {
    clearTimeout(this.settingsTimer);
    this.settingsTimer = setTimeout(() => this.toHosts({ t: 'settingsChanged', gameId }), 1500);
  }

  onPlayerMessage(ws: PlayerSocket, msg: PlayerToServer) {
    const pid = ws.pid;
    ws.lastHb = Date.now();
    this.lastActive = ws.lastHb;
    switch (msg.t) {
      case 'hb':
        // heartbeat: is the app in the foreground?
        if (msg.v === false) ws.hiddenSince ??= Date.now();
        else ws.hiddenSince = null;
        break;
      case 'ping':
        if (Number.isFinite(msg.n)) this.send(ws, { t: 'pong', n: msg.n });
        break;
      case 'emote': {
        // 18+ emotes are not part of SFW lobbies
        const emote = this.emotes().find((e) => e.id === msg.id);
        if (!emote) return;
        const now = Date.now();
        // a game may ask for a slower pace (emotes over the players' heads)
        const cd = this.phase === 'game' ? (this.gameDef()?.emoteCooldown ?? 0) : 0;
        if (cd && now - (this.emoteAt.get(pid) ?? 0) < cd) return;
        // big emotes (M / L) only every few seconds (admin page)
        const sizeKey = `${pid}|${emote.size ?? 'S'}`;
        if (emote.cooldown && now - (this.emoteSizeAt.get(sizeKey) ?? 0) < emote.cooldown) return;
        this.emoteAt.set(pid, now);
        const b = this.emoteBuckets.get(pid) || { tokens: EMOTE_BURST, at: now };
        b.tokens = Math.min(EMOTE_BURST, b.tokens + ((now - b.at) / 1000) * EMOTE_RATE);
        b.at = now;
        this.emoteBuckets.set(pid, b);
        if (b.tokens < 1) return;
        b.tokens -= 1;
        if (emote.cooldown) this.emoteSizeAt.set(sizeKey, now);
        this.toHosts({ t: 'emote', id: msg.id, pid });
        break;
      }
      case 'game':
        // paused: nobody plays until the host lets the game go on
        if (this.pausedAt !== null) return;
        if (this.participants.has(pid)) this.game?.onPlayer?.(pid, msg);
        else if (this.isAudience(pid)) this.game?.onAudience?.(pid, msg);
        break;
      case 'team': {
        // lobby: pick a team for the selected team game
        const team = Number(msg.team);
        if (
          this.phase === 'game' ||
          !Number.isInteger(team) ||
          team < 0 ||
          team >= this.teamsInfo().count
        )
          return;
        this.teamOf.set(pid, team);
        this.broadcastRoom();
        break;
      }
      case 'watch':
        // lobby: only watch the next games (audience mode)
        if (msg.on) this.watchers.add(pid);
        else this.watchers.delete(pid);
        this.broadcastRoom();
        break;
      case 'caps': {
        const m = MOTION_STATES.find((s) => s === msg.motion);
        if (!m || this.motion.get(pid) === m) return;
        this.motion.set(pid, m);
        this.broadcastRoom();
        break;
      }
      case 'vip':
        return this.onVipMessage(ws, msg);
      default:
    }
  }

  // ------------------------------------------------------------- game flow

  normalizeSettings(schema: SchemaField[], raw: Record<string, unknown>): Settings {
    const out: Settings = {};
    for (const f of schema) {
      const v = raw[f.key];
      if (f.type === 'number') {
        let n = Number(v);
        if (!Number.isFinite(n)) n = f.default;
        n = Math.min(f.max, Math.max(f.min, Math.round(n / (f.step || 1)) * (f.step || 1)));
        out[f.key] = n;
      } else if (f.type === 'multi') {
        const valid = new Set(f.options.map((o) => o.value));
        const arr = Array.isArray(v) ? v.filter((x) => valid.has(x)) : [];
        out[f.key] = arr.length ? arr : f.default;
      } else if (f.type === 'select') {
        out[f.key] = typeof v === 'string' && f.options.some((o) => o.value === v) ? v : f.default;
      } else if (f.type === 'info') {
        // display only
      } else if (f.type === 'bool') {
        out[f.key] = typeof v === 'boolean' ? v : f.default;
      }
    }
    return out;
  }

  makeCtx(gameId: string): GameCtx {
    // timers can be frozen (host pause): each remembers what is left
    type Timer = { fn: () => void; left: number; due: number; h: NodeJS.Timeout | null };
    const timers = new Set<Timer>();
    const arm = (e: Timer) => {
      e.due = Date.now() + e.left;
      e.h = setTimeout(() => {
        timers.delete(e);
        if (!ctx.disposed) e.fn();
      }, e.left);
    };
    const room = this;
    const { store, i18n } = this.d;
    const tracks = new Map<string, ContentTrack>();
    const ctx: GameCtx = {
      gameId,
      t: i18n.t,
      config: this.d.config,
      get sfw() {
        return room.sfw;
      },
      music: this.d.music,
      disposed: false,
      participants: () => [...room.participants],
      isOnline: (pid) => room.isOnline(pid),
      onlineParticipants: () => [...room.participants].filter((pid) => room.isOnline(pid)),
      profile: (pid) => {
        const p = store.profile(pid);
        return p ? room.publicProfile(p) : null;
      },
      host(data) {
        if (ctx.disposed) return;
        room.hostView = { screen: 'game', game: gameId, data };
        room.sendHostView();
      },
      player(pid, data) {
        if (ctx.disposed) return;
        room.playerViews.set(pid, { screen: 'game', game: gameId, data });
        room.sendPlayerView(pid);
      },
      allPlayers(fn) {
        for (const pid of room.participants) ctx.player(pid, fn(pid));
      },
      /** Fire-and-forget event to host screens (e.g. sounds) */
      hostEvent(data) {
        if (!ctx.disposed) room.toHosts({ t: 'gameEvent', game: gameId, data });
      },
      /** Fire-and-forget event to one phone (e.g. live drawing strokes) */
      playerEvent(pid, data) {
        if (!ctx.disposed) room.toPlayer(pid, { t: 'gameEvent', game: gameId, data });
      },
      /** Fire-and-forget event to every connected phone (players and audience) */
      broadcastEvent(data) {
        if (!ctx.disposed) room.toPlayers({ t: 'gameEvent', game: gameId, data });
      },
      // ------------------------------------------------ audience (watchers, late or surplus players)
      audienceMembers: () => room.audienceMembers(),
      isAudience: (pid) => room.isAudience(pid),
      /** Set the view of all audience phones (game modules opt in with `audience: true`) */
      audience(data) {
        if (ctx.disposed) return;
        room.audienceView = { screen: 'game', game: gameId, data };
        for (const pid of room.audienceMembers()) room.sendPlayerView(pid);
      },
      // ------------------------------------------------ teams (game modules opt in with `teams: {min,max}`)
      teams: () => (room.teamsActive ? room.teamsList() : []),
      teamOf: (pid) => (room.teamsActive ? (room.teamOf.get(pid) ?? null) : null),
      timer(ms, fn) {
        const e: Timer = { fn, left: Math.max(0, ms), due: 0, h: null };
        timers.add(e);
        // a timer started during a pause (e.g. somebody left) waits for the game to go on
        if (room.pausedAt === null || room.ctx !== ctx) arm(e);
        return () => {
          if (e.h) clearTimeout(e.h);
          timers.delete(e);
        };
      },
      unlock: (pid, achId) => room.unlock(pid, `${gameId}:${achId}`),
      stat(pid, key, n = 1) {
        const p = store.profile(pid);
        if (!p) return;
        const g = (p.stats.games[gameId] ??= { played: 0, won: 0 });
        g[key] = (g[key] || 0) + n;
        store.save();
      },
      getStat(pid, key) {
        return store.profile(pid)?.stats.games[gameId]?.[key] || 0;
      },
      saveDrawing: (ops, meta) => saveDrawing(room.d.config.drawingsDir, ops, meta),
      moderate(ev) {
        if (ctx.disposed) return;
        // nothing of a game that has ended is said any more
        room.moderate({ ...ev, stale: () => ctx.disposed || !!ev.stale?.() });
      },
      canSpeak: () => !!room.d.moderator?.tts && !!room.manager,
      canTranscribe: () => !!room.d.moderator?.stt && !!room.manager,
      transcribe(h, opts) {
        const svc = room.d.moderator;
        if (!svc?.stt || !room.manager || ctx.disposed) return null;
        return svc.stt.start(h, opts);
      },
      canAsk: () => !!room.d.moderator?.llm && !!room.manager,
      async ask({ system, user, kind }) {
        const svc = room.d.moderator;
        if (!svc?.llm || !room.manager || ctx.disposed) return null;
        const vip = store.profile(room.owner);
        const rec = {
          lobby: room.code,
          vip: vip?.id ?? null,
          vipName: vip?.name ?? null,
          game: gameId,
          kind,
          image: false,
          ttsChars: 0,
        };
        const t0 = Date.now();
        try {
          const r = await svc.llm.comment({ system, user });
          svc.usage.record({
            ...rec,
            outcome: 'said',
            text: r.text,
            ms: Date.now() - t0,
            inTokens: r.inTokens,
            outTokens: r.outTokens,
          });
          return r.text;
        } catch (e) {
          svc.usage.record({
            ...rec,
            outcome: 'error',
            error: String((e as Error)?.message || e).slice(0, 300),
            ms: Date.now() - t0,
            inTokens: 0,
            outTokens: 0,
          });
          return null;
        }
      },
      async speak(text, { voice, instructions, kind, banned }) {
        const svc = room.d.moderator;
        if (!svc?.tts || !room.manager || ctx.disposed) return null;
        const vip = store.profile(room.owner);
        const rec = {
          lobby: room.code,
          vip: vip?.id ?? null,
          vipName: vip?.name ?? null,
          game: gameId,
          kind,
          image: false,
          inTokens: 0,
          outTokens: 0,
        };
        const t0 = Date.now();
        try {
          const mp3 = await svc.tts.speak(text, voice, instructions, { banned });
          svc.usage.record({
            ...rec,
            outcome: 'said',
            text,
            ms: Date.now() - t0,
            ttsChars: text.length,
          });
          return mp3;
        } catch (e) {
          svc.usage.record({
            ...rec,
            outcome: 'error',
            error: String((e as Error)?.message || e).slice(0, 300),
            ms: Date.now() - t0,
            ttsChars: 0,
          });
          return null;
        }
      },
      /** Persistent per-game storage (e.g. recently asked questions) */
      data: () => store.gameData(gameId),
      /** Content tracking of the VIP hosting this lobby (one tracker per namespace and game) */
      content(ns = gameId) {
        let tr = tracks.get(ns);
        if (!tr) tracks.set(ns, (tr = new ContentTrack(store, room.owner, ns)));
        return tr;
      },
      save: () => store.save(),
      /** extra.teams: [{ id, score }] for team games (shown on the podium) */
      finish: (ranking, extra = {}) => {
        if (!ctx.disposed) room.finishGame(ranking, extra);
      },
      dispose() {
        ctx.disposed = true;
        for (const e of timers) if (e.h) clearTimeout(e.h);
        timers.clear();
      },
    };
    this.clocks.set(ctx, {
      pause() {
        const now = Date.now();
        for (const e of timers) {
          if (!e.h) continue;
          clearTimeout(e.h);
          e.h = null;
          e.left = Math.max(0, e.due - now);
        }
      },
      resume() {
        for (const e of timers) if (!e.h) arm(e);
      },
    });
    return ctx;
  }

  async startGame(gameId: string, raw: Record<string, unknown>, ws: Socket) {
    const def = this.d.games.get(gameId);
    if (!def) return;
    if (this.untranslated(def)) {
      this.send(ws, {
        t: 'error',
        key: 'errors.untranslated',
        params: { language: this.d.i18n.t('_language'), url: this.d.config.reportUrl },
      });
      return;
    }
    const online = [...this.socks.keys()].filter((pid) => !this.watchers.has(pid));
    if (online.length < def.minPlayers) {
      this.send(ws, { t: 'error', key: 'errors.notEnoughPlayers', params: { n: def.minPlayers } });
      return;
    }
    const schema = this.sfwSchema(await def.settingsSchema(this.d));
    const settings = this.normalizeSettings(schema, raw);
    this.lastSettings[gameId] = settings;
    this.disposeGame();
    this.participants = new Set(online.slice(0, def.maxPlayers));
    this.teamsActive = this.isTeamGame(gameId);
    if (def.teams && this.teamsActive) {
      const info = this.teamsInfo();
      this.teamCount = Math.max(info.min, Math.min(info.max, this.teamCount));
      if (this.participants.size < this.teamCount * (def.teams.minPerTeam || 1)) {
        this.send(ws, {
          t: 'error',
          key: 'errors.notEnoughForTeams',
          params: { n: this.teamCount * (def.teams.minPerTeam || 1) },
        });
        return;
      }
      this.teamOf = new Map([
        ...balanceTeams([...this.participants], this.teamOf, this.teamCount),
        ...[...this.teamOf].filter(([pid]) => !this.participants.has(pid)),
      ]);
    }
    this.earned = new Map();
    this.playerViews = new Map();
    this.audienceView = null;
    this.result = null;
    this.pausedAt = null;
    this.gameStartedAt = Date.now();
    const ctx = this.makeCtx(gameId);
    let game: GameInstance<any>;
    try {
      game = def.create(ctx, settings);
    } catch (e) {
      ctx.dispose();
      const err = e as Error & { i18nKey?: string };
      if (!err.i18nKey) console.error(e);
      this.send(ws, {
        t: 'error',
        key: err.i18nKey || 'errors.startFailed',
        params: { msg: err.message },
      });
      return;
    }
    this.ctx = ctx;
    this.game = game;
    this.gameId = gameId;
    this.selectedGame = gameId;
    this.phase = 'game';
    this.hostView = { screen: 'loading' };
    this.broadcastRoom();
    this.sendHostView();
    game.start();
    this.moderate({
      kind: 'gameStart',
      what: `Das Spiel „${this.d.i18n.t(`${gameId}.name`)}“ beginnt. Begrüße die Spieler kurz und heize ein.`,
      facts: { spieler: [...this.participants].map((pid) => this.nameOf(pid)) },
      weight: 0.8,
      stale: () => ctx.disposed,
    });
    // everybody who is not playing watches (audience view or the spectator screen)
    for (const pid of this.audienceMembers()) this.sendPlayerView(pid);
  }

  disposeGame() {
    if (this.ctx) this.ctx.dispose();
    try {
      this.game?.dispose?.();
    } catch (e) {
      console.error(e);
    }
    this.game = null;
    this.ctx = null;
    this.pausedAt = null;
  }

  toLobby() {
    this.disposeGame();
    this.phase = 'lobby';
    this.lobbySince = Date.now();
    this.lobbyTalks = 0;
    this.gameId = null;
    this.participants = new Set();
    this.bots.prune();
    this.playerViews = new Map();
    this.audienceView = null;
    this.hostView = null;
    this.broadcastRoom();
    this.sendHostView();
    for (const pid of this.socks.keys()) this.sendPlayerView(pid);
  }

  // ------------------------------------------------------ achievements & results

  /** An achievement as this lobby shows it (`sfw`: family-friendly texts of `nsfw` achievements). */
  achInfo(key: string, sfw = this.sfw): AchievementInfo | null {
    const a = this.d.achievements.get(key);
    return a ? { key, icon: a.icon, ...achText(a, sfw) } : null;
  }

  unlock(pid: string, key: string, { once = false } = {}) {
    const def = this.d.achievements.get(key);
    const p = this.d.store.profile(pid);
    if (!def || !p) return;
    const cur = p.achievements[key];
    if (once && cur) return;
    p.achievements[key] = { at: cur?.at ?? Date.now(), count: (cur?.count || 0) + 1 };
    this.d.store.save();
    const mine = this.earned.get(pid) || new Map();
    const e = mine.get(key) || { first: !cur, count: 0 };
    e.count++;
    mine.set(key, e);
    this.earned.set(pid, mine);
    const items = this.d.shop?.itemsFor(key) || [];
    const info = { ...this.achInfo(key)!, first: !cur, ...(items.length && !cur ? { items } : {}) };
    this.toPlayer(pid, { t: 'achievement', ach: info });
    this.toHosts({ t: 'achievement', pid, ach: info });
  }

  /**
   * Core achievements a profile has earned by its stats but not received yet (e.g. a rule added in
   * an update): granted when the phone connects – together with the items they unlock.
   */
  grantRetroactive(pid: string) {
    const p = this.d.store.profile(pid);
    if (!p) return;
    for (const key of missingCoreAchievements(p)) {
      p.achievements[key] = { at: Date.now(), count: 1 };
      const items = this.d.shop?.itemsFor(key) || [];
      this.toPlayer(pid, {
        t: 'achievement',
        ach: { ...this.achInfo(key)!, first: true, ...(items.length ? { items } : {}) },
      });
    }
    this.d.store.save();
  }

  finishGame(input: RankingInput[], extra: { teams?: { id: number; score: number }[] } = {}) {
    const { store } = this.d;
    const def = this.gameId ? this.d.games.get(this.gameId) : undefined;
    if (!def) return;
    // Games may provide their own ranks (e.g. elimination order) and a score label ("1.200 Chips").
    const custom = input.some((r) => Number.isFinite(r.rank));
    // rank and pose are filled in below
    const sorted = [...input]
      .filter((r) => store.profile(r.id))
      .map((r) => ({ ...r, rank: r.rank ?? 0, pose: 'idle' }) as RankEntry)
      .sort((a, b) => (custom ? a.rank - b.rank : 0) || b.score - a.score);
    const n = sorted.length;
    if (!custom) {
      let lastScore: number | null = null;
      let lastRank = 0;
      sorted.forEach((r, i) => {
        r.rank = r.score === lastScore ? lastRank : i + 1;
        lastScore = r.score;
        lastRank = r.rank;
      });
    }
    const worst = n ? sorted[n - 1].rank : 0;
    // a tie between everybody (e.g. nobody scored) is nobody's win
    const allTied = n > 1 && sorted.every((r) => r.rank === 1);
    for (const r of sorted) {
      if (allTied) r.pose = 'disappointed';
      else if (r.rank === 1) r.pose = 'happy';
      else if (r.rank === worst) r.pose = 'sad';
      else if (r.rank === 2) r.pose = 'proud';
      else r.pose = 'disappointed';

      const p = store.profile(r.id)!;
      p.stats.gamesPlayed++;
      const g = (p.stats.games[def.id] ??= { played: 0, won: 0 });
      g.played++;
      const won = r.rank === 1 && n > 1 && !allTied;
      if (won) {
        p.stats.gamesWon++;
        g.won++;
      }
      for (const a of CORE_ACHIEVEMENTS)
        if (a.earned(p)) this.unlock(r.id, `core:${a.id}`, { once: true });
    }
    // the prize pool (from 2 players): split by place, everybody gets something
    const gold = payouts(sorted);
    for (const [pid, n] of gold) {
      const p = store.profile(pid)!;
      p.gold = (p.gold || 0) + n;
    }
    store.save();
    this.disposeGame();
    this.result = { gameId: def.id, ranking: sorted, gold };
    this.phase = 'podium';
    this.hostView = {
      screen: 'podium',
      gameId: def.id,
      ranking: sorted.map(({ id, score, rank, pose, label, hat }) => ({
        id,
        score,
        rank,
        pose,
        label,
        ...(hat ? { hat } : {}),
      })),
      noWinner: allTied,
      teams: extra.teams
        ? extra.teams.map((tm) => ({
            ...tm,
            name: this.teamName(tm.id),
            color: TEAM_COLORS[tm.id],
          }))
        : null,
    };
    this.playerViews = new Map();
    this.audienceView = null;
    for (const r of sorted) {
      this.playerViews.set(r.id, {
        screen: 'result',
        rank: r.rank,
        score: r.score,
        label: r.label,
        total: n,
        pose: r.pose,
        noWinner: allTied,
        earned: this.earnedList(r.id),
        gold: gold.get(r.id) || 0,
      });
    }
    this.broadcastRoom();
    this.sendHostView();
    for (const pid of this.socks.keys()) this.sendPlayerView(pid);
    const result = this.result;
    this.moderate({
      kind: 'podium',
      what: allTied
        ? 'Das Spiel ist vorbei – alle haben gleich viele Punkte, es gibt keinen Sieger.'
        : 'Das Spiel ist vorbei, die Siegerehrung läuft. Gratuliere dem Sieger und stichel gegen den Letzten.',
      facts: {
        rangliste: sorted.map((r) => ({
          platz: r.rank,
          name: this.nameOf(r.id),
          punkte: r.label || r.score,
        })),
      },
      weight: 1,
      stale: () => this.result !== result,
    });
  }

  earnedList(pid: string): AchievementInfo[] {
    return [...(this.earned.get(pid) || new Map())].map(([key, e]) => ({
      ...this.achInfo(key)!,
      first: e.first,
      count: e.count,
    }));
  }

  /**
   * Stat lines for a profile: core stats + stats of each game the player has played.
   * With `gameId` (the stats screen after a game) only the core stats and that game's stats are listed,
   * otherwise the list grows with every game the player has ever played.
   */
  statLines(p: Profile, gameId?: string): StatLine[] {
    const { t } = this.d.i18n;
    const lines: StatLine[] = [
      { label: t('stats.gamesPlayed'), value: p.stats.gamesPlayed },
      { label: t('stats.gamesWon'), value: p.stats.gamesWon },
    ];
    for (const g of this.d.games.values()) {
      if (gameId && g.id !== gameId) continue;
      const s = p.stats.games[g.id];
      if (!s) continue;
      for (const key of ['played', 'won', ...(g.stats || [])]) {
        lines.push({
          game: t(`${g.id}.name`),
          gameId: g.id,
          icon: g.icon,
          label: t(`${g.id}.stats.${key}`),
          value: s[key] || 0,
        });
      }
    }
    // best scores of the arcade minigames (full profile only)
    if (!gameId)
      for (const g of ARCADE_GAMES) {
        const best = p.arcade?.[g.id];
        if (best)
          lines.push({
            game: t('arcade.name'),
            icon: '🕹️',
            label: t('arcade.best', { game: t(`arcade.${g.id}.name`) }),
            value: best,
          });
      }
    return lines;
  }

  profileDetails(p: Profile, sfw = this.sfw): ProfileDetails {
    const achievements = [...this.d.achievements.values()].map((a) => {
      const u = p.achievements[a.key];
      // hidden achievements stay a mystery until they are unlocked
      const hidden = a.secret && !u;
      const txt = achText(a, sfw);
      return {
        key: a.key,
        icon: hidden ? '❓' : a.icon,
        name: hidden ? '???' : txt.name,
        desc: hidden ? this.d.i18n.t('player.secretAch') : txt.desc,
        ...(hidden ? { secret: true } : {}),
        unlocked: !!u,
        count: u?.count || 0,
        at: u?.at || null,
        game: a.game === 'core' ? null : this.d.i18n.t(`${a.game}.name`),
        gameId: a.game === 'core' ? null : a.game,
        gameIcon: a.game === 'arcade' ? '🕹️' : this.d.games.get(a.game)?.icon,
      };
    });
    return {
      profile: this.publicProfile(p, sfw),
      stats: this.statLines(p),
      achievements,
      gold: p.gold || 0,
    };
  }

  showStats() {
    if (!this.result) return;
    const { store } = this.d;
    this.phase = 'stats';
    this.hostView = {
      screen: 'stats',
      cards: this.result.ranking.flatMap((r): StatsCard[] => {
        const p = store.profile(r.id);
        return p
          ? [
              {
                id: r.id,
                rank: r.rank,
                score: r.score,
                label: r.label,
                stats: this.statLines(p, this.result!.gameId),
                earned: this.earnedList(r.id),
                gold: this.result?.gold.get(r.id) || 0,
              },
            ]
          : [];
      }),
    };
    this.broadcastRoom();
    this.sendHostView();
  }

  static randomColor() {
    return PALETTE[Math.floor(Math.random() * PALETTE.length)];
  }
}
