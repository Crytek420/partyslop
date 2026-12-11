import { createHash } from 'node:crypto';
import type { Phase } from '../../shared/protocol.ts';

/**
 * The lobby card the Discord bot posts: a pure function of a lobby snapshot, built as raw Discord
 * API JSON (Components V2) so it can be tested without discord.js.
 */

export interface SnapPlayer {
  id: string;
  name: string;
  color: string;
  /** the selfie file (data/avatars/<id>.png) or null */
  avatar: string | null;
  /** changes whenever the selfie changes (profile.image) */
  avatarV: number;
  online: boolean;
  playing: boolean;
  watching: boolean;
  bot: boolean;
}

/** What the bot needs to know about an open lobby (Room.discordSnapshot()). */
export interface LobbySnapshot {
  code: string;
  /** the VIP switched "Auf Discord" off */
  hidden: boolean;
  /** base URL phones use (PUBLIC_URL or the TV's address); null until a TV is connected */
  joinBase: string | null;
  phase: Phase;
  host: string | null;
  createdAt: number;
  /** the running game, or the one selected in the lobby */
  game: {
    id: string;
    icon: string;
    name: string;
    tagline: string;
    minPlayers: number;
    maxPlayers: number;
  };
  players: SnapPlayer[];
}

export type Translate = (key: string, params?: Record<string, string | number>) => string;

/** MessageFlags.IsComponentsV2 */
export const IS_COMPONENTS_V2 = 1 << 15;
export const ROSTER_FILE = 'roster.png';

// component types of the Discord API
const ACTION_ROW = 1;
const BUTTON = 2;
const TEXT = 10;
const MEDIA_GALLERY = 12;
const SEPARATOR = 14;
const CONTAINER = 17;
const LINK = 5;

/** accent stripe of the card by phase (colors of the pixel UI) */
const ACCENT: Record<Phase, number> = {
  lobby: 0x38b764,
  game: 0xffcd75,
  podium: 0xb55088,
  stats: 0xb55088,
};

/** Escapes Discord markdown in player names. */
export function escapeMd(s: string): string {
  return s.replace(/([\\*_~`|>#\-[\]()<:])/g, '\\$1');
}

/** The part of a snapshot the roster image is made of (re-rendered only when this changes). */
export function rosterKey(players: SnapPlayer[]): string {
  return JSON.stringify(
    players.map((p) => [p.id, p.name, p.color, p.avatarV, p.online, p.playing, p.watching, p.bot]),
  );
}

export function joinLink(snap: LobbySnapshot): string {
  return `${snap.joinBase}/join/${snap.code}`;
}

/** The read-only TV view (/tv/<CODE>): remote players watch the TV picture without a screen share. */
export function tvLink(snap: LobbySnapshot): string {
  return `${snap.joinBase}/tv/${snap.code}`;
}

/** Discord only takes full http(s) URLs for link buttons – anything else would reject the whole card. */
export function validLink(url: string): boolean {
  try {
    return /^https?:$/.test(new URL(url).protocol);
  } catch {
    return false;
  }
}

function playerLine(p: SnapPlayer): string {
  return `${p.bot ? '🤖 ' : ''}${p.online ? '' : '💤 '}${escapeMd(p.name)}`;
}

export interface Card {
  components: unknown[];
  flags: number;
  /** changes whenever the message would look different */
  hash: string;
  /** the roster image is part of the card */
  roster: boolean;
}

/** Who the card shows: everyone online plus players of the running game who are offline for a moment. */
export function cardPlayers(snap: LobbySnapshot): SnapPlayer[] {
  return snap.players.filter((p) => p.online || p.playing);
}

export function buildCard(snap: LobbySnapshot, t: Translate): Card {
  const g = snap.game;
  const players = cardPlayers(snap);
  const active = players.filter((p) => !p.watching);
  const watchers = players.filter((p) => p.watching);
  const range =
    g.minPlayers === g.maxPlayers ? String(g.minPlayers) : `${g.minPlayers}–${g.maxPlayers}`;
  const gameLine =
    snap.phase === 'lobby'
      ? `${g.icon} ${t('discord.selected', { game: `**${g.name}**` })}\n-# ${g.tagline} · ${t('discord.range', { range })}`
      : snap.phase === 'game'
        ? `▶️ ${t('discord.running', { game: `${g.icon} **${g.name}**` })}`
        : `🏆 ${t('discord.podium', { game: `${g.icon} **${g.name}**` })}`;

  const inner: unknown[] = [
    {
      type: TEXT,
      content: `## 🎮 ${t('discord.title', { code: snap.code })}${snap.host ? `\n⭐ ${t('discord.host', { name: `**${escapeMd(snap.host)}**` })}` : ''}`,
    },
    { type: TEXT, content: gameLine },
    { type: SEPARATOR, divider: true, spacing: 1 },
  ];
  const roster = players.length > 0;
  if (roster) {
    inner.push({
      type: MEDIA_GALLERY,
      items: [
        {
          media: { url: `attachment://${ROSTER_FILE}` },
          description: players
            .map((p) => p.name)
            .join(', ')
            .slice(0, 1000),
        },
      ],
    });
    let list = `**${t('discord.players', { n: active.length })}:** ${active.map(playerLine).join(', ') || '–'}`;
    if (watchers.length)
      list += `\n👀 **${t('discord.watchers', { n: watchers.length })}:** ${watchers.map(playerLine).join(', ')}`;
    inner.push({ type: TEXT, content: list.slice(0, 3000) });
  } else {
    inner.push({ type: TEXT, content: t('discord.empty') });
  }
  inner.push(
    { type: SEPARATOR, divider: true, spacing: 1 },
    validLink(joinLink(snap))
      ? {
          type: ACTION_ROW,
          components: [
            {
              type: BUTTON,
              style: LINK,
              label: t(snap.phase === 'lobby' ? 'discord.join' : 'discord.joinRunning'),
              emoji: { name: '🎮' },
              url: joinLink(snap),
            },
            {
              type: BUTTON,
              style: LINK,
              label: t('discord.watch'),
              emoji: { name: '📺' },
              url: tvLink(snap),
            },
          ],
        }
      : { type: TEXT, content: t('discord.noLink', { code: snap.code }) },
    {
      type: TEXT,
      content: `-# ${t('discord.footer', { code: snap.code, since: `<t:${Math.floor(snap.createdAt / 1000)}:R>` })}`,
    },
  );
  const components = [{ type: CONTAINER, accent_color: ACCENT[snap.phase], components: inner }];
  const hash = createHash('sha1')
    .update(JSON.stringify(components))
    .update(roster ? rosterKey(players) : '')
    .digest('hex');
  return { components, flags: IS_COMPONENTS_V2, hash, roster };
}

/** Counts components like Discord does (nested ones included) – the API allows 40 per message. */
export function countComponents(list: unknown[]): number {
  let n = 0;
  for (const c of list as { components?: unknown[] }[]) {
    n++;
    if (Array.isArray(c.components)) n += countComponents(c.components);
  }
  return n;
}
