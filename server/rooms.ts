import { EventEmitter } from 'node:events';
import { Room } from './room.ts';
import { genCode, hashPin, PIN_RE } from './auth.ts';
import type { Deps, LobbyEvent, Profile } from './types.ts';
import type {
  AdminContent,
  AdminLobby,
  AdminProfile,
  ProfileDetails,
  PublicProfile,
} from '../shared/protocol.ts';

export const CODE_RE = /^[A-Z]{5}$/;
/** Lobbies without any connection are removed after this long. */
const ABANDONED_MS = 30 * 60_000;
const SWEEP_MS = 2_000;

/**
 * All lobbies of the server. A VIP opens a lobby from the start page (HOST); the lobby code is its
 * address (host screen: /host/<CODE>, phones: /join/<CODE>). Only the VIP that opened a lobby may
 * show its host screen. Profiles are shared – but a profile can only be online in one lobby at a time.
 *
 * Idle detection (sweep): phones send heartbeats with their visibility. Outside of a running
 * game (lobby, podium, audience) a phone that stopped answering (no heartbeat for IDLE_TIMEOUT)
 * or that was in the background for AWAY_TIMEOUT is disconnected; it rejoins as soon as it is
 * back. Players of a running game are left alone (games have their own timeouts). A phone that
 * lost its connection stays in the lobby list for RECONNECT_GRACE (Room.reconnecting).
 *
 * Host screens send heartbeats too: a lobby without one from any TV for HOST_TIMEOUT is closed
 * (phones alone don't keep it open – no AI moderator tokens for lobbies nobody watches).
 */
export class RoomManager {
  deps: Deps;
  rooms = new Map<string, Room>();
  /** room-independent helpers (public profile, stats …): a room that is never opened */
  profiles: Room;
  timer: NodeJS.Timeout;
  /** 'lobby' events: a lobby opened, changed (players, game, phase …), got a new code or closed */
  events = new EventEmitter<{ lobby: [LobbyEvent] }>();

  constructor(deps: Deps) {
    this.deps = deps;
    this.profiles = new Room(deps);
    this.timer = setInterval(() => this.sweep(), SWEEP_MS);
    this.timer.unref();
  }

  get(code: string | null | undefined): Room | null {
    return this.rooms.get(String(code || '').toUpperCase()) || null;
  }

  newCode(): string {
    let code: string;
    do code = genCode();
    while (this.rooms.has(code));
    return code;
  }

  /** Opens a lobby for a VIP – with the given code when it is free (a TV reloading /host/<code> after a restart). */
  create(owner: string | null, code: string | null = null): Room {
    const c = code && CODE_RE.test(code) && !this.rooms.has(code) ? code : this.newCode();
    const room = new Room(this.deps, c, this);
    room.owner = owner;
    this.rooms.set(c, room);
    console.log(`[partyslop] Lobby ${c} geöffnet (${this.rooms.size} offen)`);
    this.events.emit('lobby', { type: 'open', code: c });
    return room;
  }

  /**
   * The lobby for a host screen of `owner`: the one in the URL – or, when it doesn't exist (any
   * more, e.g. after a restart), a new one with that code. Null: the lobby belongs to another VIP.
   */
  forHost(code: string | null, owner: string): Room | null {
    const room = this.get(code);
    if (room) return room.owner === owner ? room : null;
    return this.create(owner, String(code || '').toUpperCase());
  }

  /** Closes the host screens of a VIP (it was deleted or lost its VIP status). */
  disconnectHosts(owner: string, code = 4401, reason = 'host_revoked') {
    for (const r of this.rooms.values())
      for (const ws of [...r.hosts]) if (ws.hostPid === owner) ws.close(code, reason);
  }

  /** New code for a lobby (the paired phones move along). */
  rekey(room: Room) {
    const old = room.code;
    const code = this.newCode();
    this.rooms.delete(old);
    room.code = code;
    this.rooms.set(code, room);
    this.deps.auth.renameRoom(old, code);
    this.events.emit('lobby', { type: 'rekey', code, old });
  }

  /** Closes a lobby: all phones are sent back to the code entry, the TVs get the "closed" screen. */
  close(room: Room, reason = 'closed') {
    if (this.rooms.get(room.code) !== room) return;
    this.rooms.delete(room.code);
    this.events.emit('lobby', { type: 'close', code: room.code });
    room.disposeGame();
    room.bots.removeAll();
    room.dropGuests();
    room.dropReconnecting();
    this.deps.auth.forgetRoom(room.code);
    for (const pid of [...room.socks.keys()]) room.disconnectProfile(pid, 4004, reason);
    for (const ws of [...room.hosts]) ws.close(4004, reason);
    console.log(`[partyslop] Lobby ${room.code} geschlossen (${this.rooms.size} offen)`);
  }

  // ------------------------------------------------------------ profiles

  roomOf(pid: string): Room | null {
    for (const r of this.rooms.values()) if (r.isOnline(pid)) return r;
    return null;
  }

  isOnline(pid: string): boolean {
    return !!this.roomOf(pid);
  }

  /** A profile outside of a lobby view (`sfw`: as a SFW lobby shows it – the device's lobby). */
  publicProfile(p: Profile, sfw = false): PublicProfile {
    return this.profiles.publicProfile(p, sfw);
  }

  profileDetails(p: Profile, sfw = false): ProfileDetails {
    return this.profiles.profileDetails(p, sfw);
  }

  /** A profile changed (name, look …): every lobby that shows it updates. */
  profileChanged(pid: string) {
    for (const r of this.rooms.values())
      if (r.socks.has(pid) || r.participants.has(pid)) r.broadcastRoom();
  }

  disconnectProfile(pid: string, code: number, reason: string) {
    for (const r of this.rooms.values()) r.disconnectProfile(pid, code, reason);
  }

  settingsChanged(gameId: string) {
    for (const r of this.rooms.values()) r.settingsChanged(gameId);
  }

  // ------------------------------------------------------------ admin (admin port)

  adminProfiles(): AdminProfile[] {
    const { store } = this.deps;
    const devices = Object.values(store.data.devices);
    return store.profiles().map((p) => ({
      ...this.publicProfile(p),
      online: this.isOnline(p.id),
      vip: !!p.vip,
      gamesPlayed: p.stats.gamesPlayed,
      gamesWon: p.stats.gamesWon,
      devices: devices.filter((d) => d.profileId === p.id).length,
      lobby: this.roomOf(p.id)?.code ?? null,
      hosting: [...this.rooms.values()].filter((r) => r.owner === p.id).map((r) => r.code),
      content: this.adminContent(p.id),
      sfwOnly: !!p.sfwOnly,
    }));
  }

  /** The content tracking of a VIP for the admin page. */
  adminContent(id: string): AdminContent | null {
    const v = this.deps.store.data.contentTracking?.[id];
    if (!v) return null;
    return {
      adminResets: v.adminResets,
      lastAdminReset: v.lastAdminReset ?? null,
      games: Object.entries(v.games)
        .map(([ns, g]) => ({
          ns,
          used: g.used.length,
          total: Math.max(g.total || 0, g.used.length),
          cycles: g.resets,
          updatedAt: g.updatedAt ?? null,
        }))
        .sort((a, b) => a.ns.localeCompare(b.ns)),
    };
  }

  adminLobbies(): AdminLobby[] {
    const { store } = this.deps;
    return [...this.rooms.values()].map((r) => {
      const owner = r.owner ? store.profile(r.owner) : null;
      const ids = new Set([...r.socks.keys(), ...r.participants]);
      return {
        code: r.code,
        owner: owner ? { id: owner.id, name: owner.name } : null,
        phase: r.phase,
        gameId: r.gameId,
        selectedGame: r.selectedGame,
        players: [...ids].map((id) => ({
          id,
          name: store.profile(id)?.name ?? '?',
          online: r.isOnline(id),
          playing: r.participants.has(id),
        })),
        hosts: r.tvCount(),
        createdAt: r.createdAt,
        lastActive: r.lastActive,
        discord: this.deps.discord?.channelsOf(r.code),
      };
    });
  }

  /** Deletes a profile everywhere (its phones go back to the profile choice, its host screens close). */
  deleteProfile(id: string): boolean {
    const { store, media } = this.deps;
    const p = store.profile(id);
    if (!p) return false;
    this.disconnectProfile(id, 4001, 'deleted');
    this.disconnectHosts(id);
    media.removeAvatar(p, null, { all: true });
    store.deleteProfile(id);
    // what the AI moderator noted about the player goes with the profile
    this.deps.moderator?.memory.remove(id);
    for (const r of this.rooms.values()) {
      r.participants.delete(id);
      r.teamOf.delete(id);
      r.watchers.delete(id);
      r.broadcastRoom();
    }
    return true;
  }

  /** Makes a profile VIP with this PIN (4–8 digits) – or, with null, a normal profile again. */
  setVip(id: string, pin: string | null): 'ok' | 'not_found' | 'bad_pin' {
    const { store, auth } = this.deps;
    const p = store.profile(id);
    if (!p) return 'not_found';
    if (pin === null) {
      delete p.vip;
      auth.revokeHostSessions(id);
      this.disconnectHosts(id);
    } else if (PIN_RE.test(String(pin))) p.vip = hashPin(pin);
    else return 'bad_pin';
    store.save();
    // the ⭐ shows in every lobby list (also offline players), the VIP phone gets its remote
    for (const r of this.rooms.values()) r.broadcastRoom();
    return 'ok';
  }

  /** The admin limits a VIP to SFW lobbies (or lifts it): their open lobbies follow at once. */
  setSfwOnly(id: string, on: boolean): boolean {
    const p = this.deps.store.profile(id);
    if (!p || p.guest) return false;
    if (on) p.sfwOnly = true;
    else delete p.sfwOnly;
    this.deps.store.save();
    for (const r of this.rooms.values()) {
      if (r.owner !== id) continue;
      r.enforceSfw();
      r.broadcastRoom();
    }
    return true;
  }

  /** The admin changed the emotes: TVs get them with the room, phones their new emote bar. */
  emotesChanged() {
    const emotes = this.deps.media.emotes;
    for (const r of this.rooms.values()) {
      r.broadcastRoom();
      r.toPlayers({ t: 'emotes', emotes });
    }
  }

  // ------------------------------------------------------------ idle detection

  sweep(now = Date.now()) {
    const { idleTimeout, awayTimeout, hostTimeout } = this.deps.config;
    for (const room of [...this.rooms.values()]) {
      // no heartbeat from a TV for HOST_TIMEOUT: the lobby is dead – close it before it spends more
      // AI tokens. A TV that is still there (e.g. a laptop that slept) opens it again with the same code.
      if (hostTimeout) {
        const limit = hostTimeout * 1000;
        if (now - room.hostSeen > limit) {
          this.close(room, 'host_gone');
          continue;
        }
        // (read-only TV views /tv/<CODE> don't beat and don't keep a lobby open)
        // a silent second TV next to a live one: drop it (it reconnects if it is still there)
        for (const ws of [...room.hosts])
          if (!ws.viewer && now - (ws.lastHb ?? now) > limit) ws.terminate();
      }
      for (const [pid, set] of room.socks) {
        // players of a running game may lock their phone while waiting – leave them alone
        if (room.phase === 'game' && room.participants.has(pid)) continue;
        for (const ws of set) {
          if (ws.bot) continue;
          // a phone in the background sends no heartbeats (Android freezes the tab): only AWAY_TIMEOUT counts
          if (idleTimeout && !ws.hiddenSince && now - (ws.lastHb ?? now) > idleTimeout * 1000)
            ws.close(4003, 'idle');
          else if (awayTimeout && ws.hiddenSince && now - ws.hiddenSince > awayTimeout * 1000)
            ws.close(4003, 'away');
        }
      }
      // forgotten lobbies (no TV, no phone) are closed after a while
      if (room.tvCount() || room.socks.size > room.bots.size) room.lastActive = now;
      else if (now - room.lastActive > ABANDONED_MS) this.close(room, 'abandoned');
    }
  }
}
