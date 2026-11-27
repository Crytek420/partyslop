import path from 'node:path';

const env = process.env;
const list = (v, d) => String(v ?? d).split(',').map((s) => s.trim()).filter(Boolean);
const int = (v, d) => (Number.isFinite(parseInt(v, 10)) ? parseInt(v, 10) : d);

export const config = {
  /** Port for players (smartphones). May be exposed to the internet. */
  playerPort: int(env.PLAYER_PORT, 8080),
  /** Port for the host screen / admin. Keep this LAN-only. */
  hostPort: int(env.HOST_PORT, 8081),
  /** Public base URL players use to join, e.g. https://party.example.com (used for QR code). */
  publicUrl: (env.PUBLIC_URL || '').replace(/\/+$/, ''),
  /** If PUBLIC_URL is not set: the player port as reachable from the LAN (when docker maps it differently). */
  publicPlayerPort: int(env.PUBLIC_PLAYER_PORT, 0),
  /** UI language (translation file in /i18n). */
  lang: env.GAME_LANG || 'de',
  dataDir: path.resolve(env.DATA_DIR || 'data'),
  questionsDir: path.resolve(env.QUESTIONS_DIR || 'mounts/questions'),
  galleryDir: path.resolve(env.AVATARS_DIR || 'mounts/avatars'),
  emotesDir: path.resolve(env.EMOTES_DIR || 'mounts/emotes'),
  /** Comma separated list of emoji emotes. */
  emotes: list(env.EMOTES, '😂,❤️,🔥,👏,😮,🤔,😱,🎉,👍,👎,💩,🤡,🐐,💀'),
  /** Who may access the host port: "private" (LAN ranges), "any", or comma separated IPs/CIDRs (may include "private"). */
  hostAllow: list(env.HOST_ALLOW, 'private'),
  /** Trust X-Forwarded-For / X-Forwarded-Proto from a reverse proxy in front of the player port. */
  trustProxy: env.TRUST_PROXY === '1' || env.TRUST_PROXY === 'true',
};
