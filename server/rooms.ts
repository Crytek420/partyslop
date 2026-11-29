import { Room } from './room.ts';
import { genCode } from './auth.ts';
import type { Deps, Profile } from './types.ts';
import type { ProfileDetails, PublicProfile } from '../shared/protocol.ts';

export const CODE_RE = /^[A-Z]{5}$/;
/** Lobbies without any connection are removed after this long. */
const ABANDONED_MS = 30 * 60_000;
const SWEEP_MS = 2_000;

/**
 * All lobbies of the server. Every TV opens its own lobby; the lobby code is its address
 * (host: http://…:8081/<CODE>, phones: http://…:8080/<CODE>). Profiles are shared – but a
 * profile can only be online in one lobby at a time.
 *
 * Idle detection (sweep): phones send heartbeats with their visibility. Outside of a running
 * game (lobby, podium, audience) a phone that stopped answering (no heartbeat for IDLE_TIMEOUT)
 * or that was in the background for AWAY_TIMEOUT is removed from the lobby; it rejoins as soon
 * as it is back. Players of a running game are left alone (games have their own timeouts).
 */
export class RoomManager {
  deps: Deps;
  rooms = new Map<string, Room>();
  /** room-independent helpers (public profile, stats …): a room that is never opened */
  profiles: Room;
  timer: NodeJS.Timeout;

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
    do code = genCode(); while (this.rooms.has(code));
    return code;
  }

  /** Opens a lobby – with the given code when it is free (a TV reloading /<code> after a restart). */
  create(code: string | null = null): Room {
    const c = code && CODE_RE.test(code) && !this.rooms.has(code) ? code : this.newCode();
    const room = new Room(this.deps, c, this);
    this.rooms.set(c, room);
    console.log(`[partypack] Lobby ${c} geöffnet (${this.rooms.size} offen)`);
    return room;
  }

  /** The lobby for a host screen: the one in the URL, or a new one. */
  forHost(code: string | null): Room {
    return this.get(code) || this.create(String(code || '').toUpperCase());
  }

  /** New code for a lobby (the paired phones move along). */
  rekey(room: Room) {
    const old = room.code;
    const code = this.newCode();
    this.rooms.delete(old);
    room.code = code;
    this.rooms.set(code, room);
    this.deps.auth.renameRoom(old, code);
  }

  /** Closes a lobby: all phones are sent back to the code entry, the TVs get the "closed" screen. */
  close(room: Room, reason = 'closed') {
    if (this.rooms.get(room.code) !== room) return;
    this.rooms.delete(room.code);
    room.disposeGame();
    this.deps.auth.forgetRoom(room.code);
    for (const pid of [...room.socks.keys()]) room.disconnectProfile(pid, 4004, reason);
    for (const ws of [...room.hosts]) ws.close(4004, reason);
    console.log(`[partypack] Lobby ${room.code} geschlossen (${this.rooms.size} offen)`);
  }

  // ------------------------------------------------------------ profiles

  roomOf(pid: string): Room | null {
    for (const r of this.rooms.values()) if (r.isOnline(pid)) return r;
    return null;
  }

  isOnline(pid: string): boolean {
    return !!this.roomOf(pid);
  }

  publicProfile(p: Profile): PublicProfile {
    return this.profiles.publicProfile(p);
  }

  profileDetails(p: Profile): ProfileDetails {
    return this.profiles.profileDetails(p);
  }

  /** A profile changed (name, look …): every lobby that shows it updates. */
  profileChanged(pid: string) {
    for (const r of this.rooms.values()) if (r.socks.has(pid) || r.participants.has(pid)) r.broadcastRoom();
  }

  disconnectProfile(pid: string, code: number, reason: string) {
    for (const r of this.rooms.values()) r.disconnectProfile(pid, code, reason);
  }

  settingsChanged(gameId: string) {
    for (const r of this.rooms.values()) r.settingsChanged(gameId);
  }

  // ------------------------------------------------------------ idle detection

  sweep(now = Date.now()) {
    const { idleTimeout, awayTimeout } = this.deps.config;
    for (const room of [...this.rooms.values()]) {
      for (const [pid, set] of room.socks) {
        // players of a running game may lock their phone while waiting – leave them alone
        if (room.phase === 'game' && room.participants.has(pid)) continue;
        for (const ws of set) {
          if (idleTimeout && now - (ws.lastHb ?? now) > idleTimeout * 1000) ws.close(4003, 'idle');
          else if (awayTimeout && ws.hiddenSince && now - ws.hiddenSince > awayTimeout * 1000) ws.close(4003, 'away');
        }
      }
      // forgotten lobbies (no TV, no phone) are closed after a while
      if (room.hosts.size || room.socks.size) room.lastActive = now;
      else if (now - room.lastActive > ABANDONED_MS) this.close(room, 'abandoned');
    }
  }
}
