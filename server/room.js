import os from 'node:os';
import fs from 'node:fs';

import { genCode, hashPin, PIN_RE } from './auth.js';
import { PALETTE } from './util.js';
import { balanceTeams, shuffleTeams, TEAM_COLORS, MAX_TEAMS } from './teams.js';

const IN_DOCKER = fs.existsSync('/.dockerenv');

/** Host commands a VIP may send from their phone. */
const VIP_COMMANDS = new Set(['settings', 'select', 'start', 'again', 'next', 'lobby', 'abort', 'newCode', 'teamCount', 'shuffleTeams', 'setTeam', 'closeLobby']);
/** Remote commands that only the TV can execute (sound toggles). */
const REMOTE_ONLY = new Set(['music', 'sfx']);

const EMOTE_RATE = 5; // tokens per second
const EMOTE_BURST = 10;

function lanAddress() {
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
export class Room {
  /**
   * @param deps shared services (store, games, i18n, …); `manager` is the RoomManager (null for demo rooms)
   * @param code the lobby code (also the URL: /<code>)
   */
  constructor(deps, code = genCode(), manager = null) {
    this.d = deps; // { store, media, games, i18n, config, auth, achievements }
    this.code = code;
    this.manager = manager;
    this.lastActive = Date.now();
    this.hosts = new Set();
    this.socks = new Map(); // profileId -> Set<ws>
    this.phase = 'lobby'; // lobby | game | podium | stats
    this.selectedGame = [...deps.games.keys()][0];
    this.lastSettings = {};
    this.game = null;
    this.gameId = null;
    this.ctx = null;
    this.participants = new Set();
    this.hostView = null;
    this.playerViews = new Map();
    this.earned = new Map(); // pid -> Map(key -> { first, count })
    this.result = null;
    this.emoteBuckets = new Map();
    this.teamCount = 2;
    this.teamOf = new Map(); // pid -> team index (lobby choice, kept between games)
    this.watchers = new Set(); // players who chose to only watch (audience)
    this.audienceView = null;
  }

  // ------------------------------------------------------------------ teams

  gameDef(id = this.gameId || this.selectedGame) {
    return this.d.games.get(id) || null;
  }

  isTeamGame(id) {
    return !!this.gameDef(id)?.teams;
  }

  teamName(i) {
    return this.d.i18n.t(`teams.names.${i}`);
  }

  teamsInfo() {
    const def = this.gameDef(this.selectedGame);
    return {
      enabled: !!def?.teams,
      count: this.teamCount,
      min: def?.teams?.min || 2,
      max: Math.min(MAX_TEAMS, def?.teams?.max || MAX_TEAMS),
      list: TEAM_COLORS.slice(0, this.teamCount).map((color, id) => ({ id, color, name: this.teamName(id) })),
      of: Object.fromEntries(this.teamOf),
    };
  }

  /** Teams of the running game: [{ id, name, color, members }] (only teams with members). */
  teamsList() {
    const out = [];
    for (let id = 0; id < this.teamCount; id++) {
      const members = [...this.participants].filter((pid) => this.teamOf.get(pid) === id);
      if (members.length) out.push({ id, name: this.teamName(id), color: TEAM_COLORS[id], members });
    }
    return out;
  }

  isAudience(pid) {
    return this.phase !== 'lobby' && !this.participants.has(pid) && this.isOnline(pid);
  }

  audienceMembers() {
    return [...this.socks.keys()].filter((pid) => this.isAudience(pid));
  }

  // ---------------------------------------------------------------- helpers

  send(ws, obj) {
    if (ws.readyState === 1) ws.send(JSON.stringify({ ...obj, now: Date.now() }));
  }

  toHosts(obj) {
    for (const ws of this.hosts) this.send(ws, obj);
  }

  toPlayer(pid, obj) {
    for (const ws of this.socks.get(pid) || []) this.send(ws, obj);
  }

  toPlayers(obj) {
    for (const pid of this.socks.keys()) this.toPlayer(pid, obj);
  }

  isOnline(pid) {
    return this.socks.has(pid);
  }

  publicProfile(p) {
    return {
      id: p.id,
      name: p.name,
      color: p.color,
      avatar: p.image ? `/media/avatars/${p.id}.png?v=${p.image}` : null,
      // selfies for emotions (optional, see FACE_EMOTIONS) – the avatar falls back to `avatar`
      faces: Object.fromEntries(Object.entries(p.faces || {}).filter(([, v]) => v).map(([e, v]) => [e, `/media/avatars/${p.id}-${e}.png?v=${v}`])),
      equip: this.d.shop ? this.d.shop.equipOf(p) : {},
      title: this.d.shop ? this.d.shop.titleOf(p) : null,
      build: p.build || 'normal',
      vip: !!p.vip,
    };
  }

  playerList() {
    const ids = new Set([...this.socks.keys(), ...this.participants]);
    const out = [];
    for (const id of ids) {
      const p = this.d.store.profile(id);
      if (!p) continue;
      out.push({
        ...this.publicProfile(p),
        online: this.isOnline(id),
        playing: this.participants.has(id),
        watching: this.watchers.has(id),
        team: this.teamOf.has(id) ? this.teamOf.get(id) : null,
      });
    }
    return out;
  }

  gamesList() {
    const t = this.d.i18n.t;
    return [...this.d.games.values()].map((g) => ({
      id: g.id,
      icon: g.icon,
      name: t(`${g.id}.name`),
      tagline: t(`${g.id}.tagline`),
      minPlayers: g.minPlayers,
      maxPlayers: g.maxPlayers,
      teams: g.teams || null,
      audience: !!g.audience,
    }));
  }

  joinUrl(ws) {
    const { config } = this.d;
    if (config.publicUrl) return config.publicUrl;
    let hostname = String(ws?.hostHeader || 'localhost').replace(/:\d+$/, '');
    // outside of docker we can guess the LAN address; inside a container we would only see the container IP
    if (/^(localhost|127\.|\[::1\])/.test(hostname) && !IN_DOCKER) hostname = lanAddress() || hostname;
    const port = config.publicPlayerPort || config.playerPort;
    return `http://${hostname}${port === 80 ? '' : `:${port}`}`;
  }

  roomMsgForHost(ws) {
    return {
      t: 'room',
      code: this.code,
      joinUrl: this.joinUrl(ws),
      phase: this.phase,
      gameId: this.gameId,
      selectedGame: this.selectedGame,
      players: this.playerList(),
      games: this.gamesList(),
      teams: this.teamsInfo(),
      emotes: this.d.media.emotes,
    };
  }

  roomMsgForPlayer(pid, players = this.playerList(), teams = this.teamsInfo()) {
    const msg = {
      t: 'room', phase: this.phase, gameId: this.gameId, selectedGame: this.selectedGame,
      selectedName: this.d.i18n.t(`${this.selectedGame}.name`), players, teams,
    };
    // the VIP remote control needs what the TV lobby shows
    if (this.d.store.profile(pid)?.vip) msg.vip = { code: this.code, games: this.gamesList(), canAgain: !!this.result };
    return msg;
  }

  broadcastRoom() {
    for (const ws of this.hosts) this.send(ws, this.roomMsgForHost(ws));
    const players = this.playerList();
    const teams = this.teamsInfo();
    for (const pid of this.socks.keys()) this.toPlayer(pid, this.roomMsgForPlayer(pid, players, teams));
  }

  playerView(pid) {
    if (this.phase === 'lobby') return { screen: 'lobby' };
    const v = this.playerViews.get(pid);
    if (v) return v;
    if (this.phase === 'game' && !this.participants.has(pid)) {
      return this.audienceView ? { ...this.audienceView, audience: true } : { screen: 'spectate', audience: true };
    }
    return { screen: 'spectate' };
  }

  sendPlayerView(pid) {
    this.toPlayer(pid, { t: 'view', view: this.playerView(pid) });
  }

  sendHostView() {
    this.toHosts({ t: 'view', view: this.phase === 'lobby' ? null : this.hostView });
  }

  // ------------------------------------------------------------ connections

  addHost(ws) {
    this.hosts.add(ws);
    this.send(ws, this.roomMsgForHost(ws));
    this.send(ws, { t: 'view', view: this.phase === 'lobby' ? null : this.hostView });
  }

  removeHost(ws) {
    this.hosts.delete(ws);
  }

  addPlayer(ws, pid) {
    ws.pid = pid;
    // idle detection (see RoomManager.sweep): phones send heartbeats with their visibility
    ws.lastHb = Date.now();
    ws.hiddenSince = null;
    this.lastActive = Date.now();
    let set = this.socks.get(pid);
    const fresh = !set;
    if (!set) this.socks.set(pid, (set = new Set()));
    set.add(ws);
    const def = this.gameDef();
    const full = def && this.participants.size >= def.maxPlayers;
    if (this.game && !this.participants.has(pid) && this.phase === 'game' && !this.watchers.has(pid) && !full) {
      this.participants.add(pid);
      if (def.teams) this.teamOf = balanceTeams([...this.participants], this.teamOf, this.teamCount);
      if (this.game.onJoin?.(pid) === false) this.participants.delete(pid);
    } else if (this.game && fresh) {
      this.game.onReconnect?.(pid);
    }
    if (fresh) this.toHosts({ t: 'joined', pid });
    this.broadcastRoom();
    this.send(ws, { t: 'view', view: this.playerView(pid) });
  }

  removePlayer(ws) {
    const set = this.socks.get(ws.pid);
    if (!set) return;
    set.delete(ws);
    if (set.size === 0) {
      this.socks.delete(ws.pid);
      this.game?.onLeave?.(ws.pid);
      this.broadcastRoom();
    }
  }

  /** Close all sockets of a profile (code 4001 = choose profile again, 4002 = re-authenticate). */
  disconnectProfile(pid, code, reason) {
    for (const ws of [...(this.socks.get(pid) || [])]) ws.close(code, reason);
  }

  profileChanged() {
    this.broadcastRoom();
  }

  // --------------------------------------------------------------- messages

  async onHostMessage(ws, msg) {
    const { store, games, auth, media } = this.d;
    switch (msg.t) {
      case 'settings': {
        const g = games.get(msg.gameId);
        if (!g) return;
        const schema = await g.settingsSchema(this.d);
        this.send(ws, { t: 'settings', gameId: g.id, schema, values: this.lastSettings[g.id] || null });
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
        if (this.result) await this.startGame(this.result.gameId, this.lastSettings[this.result.gameId] || {}, ws);
        break;
      case 'next':
        if (this.phase === 'podium') this.showStats();
        else if (this.phase === 'stats') this.toLobby();
        else this.game?.onHost?.({ a: 'next' });
        break;
      case 'game':
        this.game?.onHost?.(msg);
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
      case 'profiles':
        this.sendProfiles(ws);
        break;
      case 'deleteProfile': {
        const p = store.profile(msg.id);
        if (!p) return;
        this.disconnectProfile(p.id, 4001, 'deleted');
        media.removeAvatar(p, null, { all: true });
        store.deleteProfile(p.id);
        this.participants.delete(p.id);
        this.teamOf.delete(p.id);
        this.watchers.delete(p.id);
        this.broadcastRoom();
        for (const h of this.hosts) this.sendProfiles(h);
        break;
      }
      case 'kick':
        auth.revokeProfile(msg.id);
        this.disconnectProfile(msg.id, 4002, 'kicked');
        for (const h of this.hosts) this.sendProfiles(h);
        break;
      case 'revokeAll':
        // signs out every device of this lobby (they need the new code to come back)
        auth.revokeRoom(this.code);
        for (const pid of [...this.socks.keys()]) this.disconnectProfile(pid, 4002, 'revoked');
        if (this.manager) this.manager.rekey(this);
        else this.code = genCode();
        this.broadcastRoom();
        break;
      case 'setVip': {
        // VIP profiles can remote-control the game from their phone and are protected by a PIN
        const p = store.profile(msg.id);
        if (!p) return;
        if (msg.pin === null) delete p.vip;
        else if (PIN_RE.test(String(msg.pin ?? ''))) p.vip = hashPin(msg.pin);
        else return this.send(ws, { t: 'error', key: 'admin.badPin' });
        store.save();
        this.broadcastRoom();
        for (const h of this.hosts) this.sendProfiles(h);
        break;
      }
      case 'teamCount': {
        const info = this.teamsInfo();
        const n = Math.max(info.min, Math.min(info.max, Number(msg.n) || 2));
        if (n === this.teamCount || this.phase === 'game') return;
        this.teamCount = n;
        for (const [pid, team] of this.teamOf) if (team >= n) this.teamOf.delete(pid);
        this.broadcastRoom();
        break;
      }
      case 'shuffleTeams':
        if (this.phase === 'game') return;
        this.teamOf = shuffleTeams([...this.socks.keys()].filter((pid) => !this.watchers.has(pid)), this.teamCount);
        this.broadcastRoom();
        break;
      case 'setTeam': {
        if (this.phase === 'game' || !store.profile(msg.pid)) return;
        const team = Number(msg.team);
        if (Number.isInteger(team) && team >= 0 && team < this.teamCount) this.teamOf.set(msg.pid, team);
        this.broadcastRoom();
        break;
      }
      default:
    }
  }

  /** A VIP phone sends host commands; sound toggles are forwarded to the TV. */
  async onVipMessage(ws, msg) {
    const cmd = msg?.cmd;
    if (!this.d.store.profile(ws.pid)?.vip || typeof cmd?.t !== 'string') return;
    if (REMOTE_ONLY.has(cmd.t)) {
      this.toHosts({ t: 'remote', cmd: cmd.t });
      return;
    }
    if (!VIP_COMMANDS.has(cmd.t)) return;
    this.toHosts({ t: 'remote', cmd: 'wake' });
    await this.onHostMessage(ws, cmd);
  }

  /** Tell host screens that the settings schema of a game changed (e.g. download progress). */
  settingsChanged(gameId) {
    clearTimeout(this.settingsTimer);
    this.settingsTimer = setTimeout(() => this.toHosts({ t: 'settingsChanged', gameId }), 1500);
  }

  sendProfiles(ws) {
    const list = this.d.store.profiles().map((p) => ({
      ...this.publicProfile(p),
      online: this.isOnline(p.id),
      vip: !!p.vip,
      gamesPlayed: p.stats.gamesPlayed,
      gamesWon: p.stats.gamesWon,
      devices: Object.values(this.d.store.data.devices).filter((d) => d.profileId === p.id).length,
    }));
    this.send(ws, { t: 'profiles', list });
  }

  onPlayerMessage(ws, msg) {
    const pid = ws.pid;
    ws.lastHb = Date.now();
    this.lastActive = ws.lastHb;
    switch (msg.t) {
      case 'hb':
        // heartbeat: is the app in the foreground?
        if (msg.v === false) ws.hiddenSince ??= Date.now();
        else ws.hiddenSince = null;
        break;
      case 'emote': {
        if (!this.d.media.emotes.some((e) => e.id === msg.id)) return;
        const now = Date.now();
        const b = this.emoteBuckets.get(pid) || { tokens: EMOTE_BURST, at: now };
        b.tokens = Math.min(EMOTE_BURST, b.tokens + ((now - b.at) / 1000) * EMOTE_RATE);
        b.at = now;
        this.emoteBuckets.set(pid, b);
        if (b.tokens < 1) return;
        b.tokens -= 1;
        this.toHosts({ t: 'emote', id: msg.id, pid });
        break;
      }
      case 'game':
        if (this.participants.has(pid)) this.game?.onPlayer?.(pid, msg);
        else if (this.isAudience(pid)) this.game?.onAudience?.(pid, msg);
        break;
      case 'team': {
        // lobby: pick a team for the selected team game
        const team = Number(msg.team);
        if (this.phase === 'game' || !Number.isInteger(team) || team < 0 || team >= this.teamCount) return;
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
      case 'vip':
        return this.onVipMessage(ws, msg);
      default:
    }
  }

  // ------------------------------------------------------------- game flow

  normalizeSettings(schema, raw) {
    const out = {};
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
        out[f.key] = f.options.some((o) => o.value === v) ? v : f.default;
      } else if (f.type === 'info') {
        // display only
      } else if (f.type === 'bool') {
        out[f.key] = typeof v === 'boolean' ? v : f.default;
      }
    }
    return out;
  }

  makeCtx(gameId, def) {
    const timers = new Set();
    const room = this;
    const { store, i18n } = this.d;
    const ctx = {
      gameId,
      t: i18n.t,
      config: this.d.config,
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
      teams: () => room.teamsList(),
      teamOf: (pid) => (room.teamOf.has(pid) ? room.teamOf.get(pid) : null),
      timer(ms, fn) {
        const h = setTimeout(() => {
          timers.delete(h);
          if (!ctx.disposed) fn();
        }, ms);
        timers.add(h);
        return () => {
          clearTimeout(h);
          timers.delete(h);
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
      /** Persistent per-game storage (e.g. recently asked questions) */
      data: () => store.gameData(gameId),
      save: () => store.save(),
      /** extra.teams: [{ id, score }] for team games (shown on the podium) */
      finish: (ranking, extra = {}) => {
        if (!ctx.disposed) room.finishGame(ranking, extra);
      },
      dispose() {
        ctx.disposed = true;
        for (const h of timers) clearTimeout(h);
        timers.clear();
      },
    };
    return ctx;
  }

  async startGame(gameId, raw, ws) {
    const def = this.d.games.get(gameId);
    if (!def) return;
    const online = [...this.socks.keys()].filter((pid) => !this.watchers.has(pid));
    if (online.length < def.minPlayers) {
      this.send(ws, { t: 'error', key: 'errors.notEnoughPlayers', params: { n: def.minPlayers } });
      return;
    }
    const schema = await def.settingsSchema(this.d);
    const settings = this.normalizeSettings(schema, raw);
    this.lastSettings[gameId] = settings;
    this.disposeGame();
    this.participants = new Set(online.slice(0, def.maxPlayers));
    if (def.teams) {
      const info = this.teamsInfo();
      this.teamCount = Math.max(info.min, Math.min(info.max, this.teamCount));
      if (this.participants.size < this.teamCount * (def.teams.minPerTeam || 1)) {
        this.send(ws, { t: 'error', key: 'errors.notEnoughForTeams', params: { n: this.teamCount * (def.teams.minPerTeam || 1) } });
        return;
      }
      this.teamOf = new Map([...balanceTeams([...this.participants], this.teamOf, this.teamCount), ...[...this.teamOf].filter(([pid]) => !this.participants.has(pid))]);
    }
    this.earned = new Map();
    this.playerViews = new Map();
    this.audienceView = null;
    this.result = null;
    const ctx = this.makeCtx(gameId, def);
    let game;
    try {
      game = def.create(ctx, settings);
    } catch (e) {
      ctx.dispose();
      if (!e.i18nKey) console.error(e);
      this.send(ws, { t: 'error', key: e.i18nKey || 'errors.startFailed', params: { msg: e.message } });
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
  }

  toLobby() {
    this.disposeGame();
    this.phase = 'lobby';
    this.gameId = null;
    this.participants = new Set();
    this.playerViews = new Map();
    this.audienceView = null;
    this.hostView = null;
    this.broadcastRoom();
    this.sendHostView();
    for (const pid of this.socks.keys()) this.sendPlayerView(pid);
  }

  // ------------------------------------------------------ achievements & results

  achInfo(key) {
    const a = this.d.achievements.get(key);
    return a ? { key, icon: a.icon, name: a.name, desc: a.desc } : null;
  }

  unlock(pid, key, { once = false } = {}) {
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
    const info = { ...this.achInfo(key), first: !cur };
    this.toPlayer(pid, { t: 'achievement', ach: info });
    this.toHosts({ t: 'achievement', pid, ach: info });
  }

  finishGame(input, extra = {}) {
    const { store } = this.d;
    const def = this.d.games.get(this.gameId);
    // Games may provide their own ranks (e.g. elimination order) and a score label ("1.200 Chips").
    const custom = input.some((r) => Number.isFinite(r.rank));
    const sorted = [...input].filter((r) => store.profile(r.id))
      .sort((a, b) => (custom ? a.rank - b.rank : 0) || b.score - a.score);
    const n = sorted.length;
    if (!custom) {
      let lastScore = null;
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

      const p = store.profile(r.id);
      p.stats.gamesPlayed++;
      const g = (p.stats.games[this.gameId] ??= { played: 0, won: 0 });
      g.played++;
      const won = r.rank === 1 && n > 1 && !allTied;
      if (won) {
        p.stats.gamesWon++;
        g.won++;
      }
      this.unlock(r.id, 'core:first_game', { once: true });
      if (p.stats.gamesPlayed >= 10) this.unlock(r.id, 'core:games_10', { once: true });
      if (p.stats.gamesPlayed >= 50) this.unlock(r.id, 'core:games_50', { once: true });
      if (won) this.unlock(r.id, 'core:first_win', { once: true });
      if (p.stats.gamesWon >= 10) this.unlock(r.id, 'core:wins_10', { once: true });
    }
    store.save();
    this.disposeGame();
    this.result = { gameId: def.id, ranking: sorted };
    this.phase = 'podium';
    this.hostView = {
      screen: 'podium',
      gameId: def.id,
      ranking: sorted.map(({ id, score, rank, pose, label }) => ({ id, score, rank, pose, label })),
      noWinner: allTied,
      teams: extra.teams ? extra.teams.map((tm) => ({ ...tm, name: this.teamName(tm.id), color: TEAM_COLORS[tm.id] })) : null,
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
      });
    }
    this.broadcastRoom();
    this.sendHostView();
    for (const pid of this.socks.keys()) this.sendPlayerView(pid);
  }

  earnedList(pid) {
    return [...(this.earned.get(pid) || new Map())].map(([key, e]) => ({ ...this.achInfo(key), first: e.first, count: e.count }));
  }

  /** Stat lines for a profile: core stats + stats of each game the player has played. */
  statLines(p) {
    const { t } = this.d.i18n;
    const lines = [
      { label: t('stats.gamesPlayed'), value: p.stats.gamesPlayed },
      { label: t('stats.gamesWon'), value: p.stats.gamesWon },
    ];
    for (const g of this.d.games.values()) {
      const s = p.stats.games[g.id];
      if (!s) continue;
      for (const key of ['played', 'won', ...(g.stats || [])]) {
        lines.push({ game: t(`${g.id}.name`), icon: g.icon, label: t(`${g.id}.stats.${key}`), value: s[key] || 0 });
      }
    }
    return lines;
  }

  profileDetails(p) {
    const achievements = [...this.d.achievements.values()].map((a) => {
      const u = p.achievements[a.key];
      return {
        key: a.key,
        icon: a.icon,
        name: a.name,
        desc: a.desc,
        unlocked: !!u,
        count: u?.count || 0,
        at: u?.at || null,
        game: a.game === 'core' ? null : this.d.i18n.t(`${a.game}.name`),
      };
    });
    return { profile: this.publicProfile(p), stats: this.statLines(p), achievements };
  }

  showStats() {
    if (!this.result) return;
    const { store } = this.d;
    this.phase = 'stats';
    this.hostView = {
      screen: 'stats',
      cards: this.result.ranking.map((r) => {
        const p = store.profile(r.id);
        return p ? { id: r.id, rank: r.rank, score: r.score, label: r.label, stats: this.statLines(p), earned: this.earnedList(r.id) } : null;
      }).filter(Boolean),
    };
    this.broadcastRoom();
    this.sendHostView();
  }

  static randomColor() {
    return PALETTE[Math.floor(Math.random() * PALETTE.length)];
  }
}
