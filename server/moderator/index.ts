/**
 * The AI moderator: watches the games and makes (spoken) comments on the TV.
 *
 *   game ── ctx.moderate(event) ──▶ RoomModerator (one per lobby)
 *                                    • speak now? (weights, chattiness of game + VIP, pauses, limits)
 *                                    • prompt (persona + game + facts [+ picture]) → model
 *                                    • spoiler filter, stale check → speech (OpenAI TTS or the TV's voice)
 *                                    ▼
 *                                  TV: { t: 'mod', text, audio? } → speech bubble + voice
 *
 * The API key and the limits are server-wide (ENV, see config.ts → moderatorConfig); mood and
 * behaviour are settings of each VIP (stored in their profile).
 */
import sharp from 'sharp';
import { DRAW_W, DRAW_H, rasterize, type DrawOp } from '../../shared/draw-core.ts';
import { createLlm, createTts, type Llm, type Tts } from './providers.ts';
import { DEFAULT_PREFS, MOODS, TALK, VOICES, gameProfile, normalizePrefs, systemPrompt, userPrompt, voiceInstructions } from './persona.ts';
import { cleanComment, leaksSecret } from './spoiler.ts';
import type { Config } from '../config.ts';
import type { Store } from '../store.ts';
import type { ModEvent } from '../types.ts';
import type { ModeratorInfo, ModeratorPrefs, ModeratorSay } from '../../shared/protocol.ts';

/** after this many ms of speech (estimated from the text) the moderator may talk again */
const MS_PER_CHAR = 70;
const SPEECH_PAD_MS = 1200;
const HISTORY = 6;

/** Server-wide: the providers and the comment limit (shared by all lobbies). */
export class ModeratorService {
  cfg: Config['moderator'];
  store: Store;
  llm: Llm | null;
  tts: Tts | null;
  lastError = 0;

  constructor(cfg: Config['moderator'], store: Store, { llm, tts }: { llm?: Llm | null; tts?: Tts | null } = {}) {
    this.cfg = cfg;
    this.store = store;
    this.llm = llm !== undefined ? llm : createLlm(cfg);
    this.tts = tts !== undefined ? tts : createTts(cfg);
    if (this.llm) {
      const speech = this.tts ? `Sprache: OpenAI ${cfg.ttsModel}` : cfg.tts === 'off' ? 'ohne Sprache' : 'Sprache: Browser-Stimme';
      console.log(`[moderator] KI-Moderator aktiv: ${cfg.provider} ${cfg.model}, ${speech}, max. ${cfg.maxPerHour || '∞'}/h, ${cfg.maxPerDay || '∞'}/Tag`);
    }
  }

  get enabled(): boolean {
    return !!this.llm;
  }

  usage() {
    const now = new Date();
    const hour = Math.floor(now.getTime() / 3_600_000);
    const day = now.toISOString().slice(0, 10);
    const u = (this.store.data.moderatorUsage ??= { hour, hourCount: 0, day, dayCount: 0 });
    if (u.hour !== hour) Object.assign(u, { hour, hourCount: 0 });
    if (u.day !== day) Object.assign(u, { day, dayCount: 0 });
    return u;
  }

  /** The limit (MODERATOR_MAX_PER_HOUR / _DAY) is reached. */
  get limited(): boolean {
    const u = this.usage();
    return (this.cfg.maxPerHour > 0 && u.hourCount >= this.cfg.maxPerHour) || (this.cfg.maxPerDay > 0 && u.dayCount >= this.cfg.maxPerDay);
  }

  /** Counts one comment; false if the limit is reached. */
  take(): boolean {
    if (this.limited) return false;
    const u = this.usage();
    u.hourCount++;
    u.dayCount++;
    this.store.save();
    return true;
  }

  logError(e: unknown) {
    // at most one log line per minute (a wrong key would flood the log otherwise)
    if (Date.now() - this.lastError < 60_000) return;
    this.lastError = Date.now();
    console.warn('[moderator] Kommentar fehlgeschlagen:', (e as Error)?.message || e);
  }

  info(prefs: ModeratorPrefs, moodName: (id: string) => string): ModeratorInfo {
    return {
      prefs,
      moods: MOODS.map((m) => ({ id: m.id, name: moodName(m.id) })),
      voices: this.tts ? VOICES : null,
      limited: this.limited,
    };
  }
}

/** What the moderator needs from its lobby. */
export interface ModeratorHost {
  /** the VIP's settings (stored) */
  prefs(): ModeratorPrefs;
  gameId(): string | null;
  gameName(): string;
  /** to the TV(s) of the lobby */
  send(msg: Omit<ModeratorSay, 't' | 'id'>): void;
  /** the lobby still exists */
  alive(): boolean;
}

/** One lobby's moderator: decides when to speak and does it. */
export class RoomModerator {
  svc: ModeratorService;
  host: ModeratorHost;
  /** a comment is being made (model / speech) */
  busy = false;
  /** the TV is (probably) still speaking until then */
  speakingUntil = 0;
  lastAt = 0;
  history: string[] = [];
  /** an important moment that came while busy – said afterwards if it is still current */
  queued: ModEvent | null = null;
  random: () => number = Math.random;

  constructor(svc: ModeratorService, host: ModeratorHost) {
    this.svc = svc;
    this.host = host;
  }

  get active(): boolean {
    return this.svc.enabled && this.host.prefs().on;
  }

  /** A game moment: maybe comment on it. */
  offer(ev: ModEvent, { force = false } = {}): boolean {
    if (!this.active) return false;
    const prefs = this.host.prefs();
    const now = Date.now();
    if (this.busy || now < this.speakingUntil) {
      // important moments wait for the current comment (the newest one wins)
      if (ev.weight >= 1 && (!this.queued || this.queued.weight <= ev.weight)) {
        this.queued = ev;
        if (!this.busy) this.scheduleQueued();
      }
      return false;
    }
    if (!force) {
      if (ev.weight < 1 && now - this.lastAt < TALK.gapMs[prefs.talk]) return false;
      const chance = ev.weight * gameProfile(this.host.gameId()).talk * TALK.chance[prefs.talk];
      if (ev.weight < 1 && this.random() >= chance) return false;
    }
    if (!this.svc.take()) return false;
    this.busy = true;
    this.lastAt = now;
    void this.run(ev, prefs).finally(() => {
      this.busy = false;
      this.lastAt = Date.now();
      this.scheduleQueued();
    });
    return true;
  }

  queueTimer: NodeJS.Timeout | null = null;

  /** Says the queued moment once the TV has (probably) finished speaking. */
  scheduleQueued() {
    if (this.queueTimer || !this.queued) return;
    const wait = Math.max(0, this.speakingUntil - Date.now()) + 300;
    this.queueTimer = setTimeout(() => {
      this.queueTimer = null;
      const q = this.queued;
      this.queued = null;
      if (q && !q.stale?.() && this.host.alive()) this.offer(q);
    }, wait);
    this.queueTimer.unref?.();
  }

  async run(ev: ModEvent, prefs: ModeratorPrefs): Promise<void> {
    const { svc } = this;
    try {
      const image = ev.image ? await ev.image() : undefined;
      const raw = await svc.llm!.comment({
        system: systemPrompt(prefs, this.host.gameName(), this.host.gameId()),
        user: userPrompt(ev, this.history),
        image,
      });
      const text = cleanComment(raw);
      if (!text || leaksSecret(text, [...(ev.secrets || []), ...(ev.hidden || [])])) {
        if (text) console.warn('[moderator] Kommentar verworfen (verrät die Lösung)');
        return;
      }
      if (ev.stale?.() || !this.host.alive()) return;
      let audio: string | undefined;
      if (svc.tts) {
        try {
          audio = (await svc.tts.speak(text, prefs.voice, voiceInstructions(prefs))).toString('base64');
        } catch (e) {
          // no server voice this time: the TV reads it with the browser voice
          svc.logError(e);
        }
        if (ev.stale?.() || !this.host.alive()) return;
      }
      this.history = [...this.history, text].slice(-HISTORY);
      this.speakingUntil = Date.now() + SPEECH_PAD_MS + text.length * MS_PER_CHAR;
      this.host.send({ text, audio, mood: prefs.mood });
    } catch (e) {
      svc.logError(e);
    }
  }
}

/** A Kritzeln drawing as PNG for the model: white background, 2× (nearest neighbour). */
export async function drawingPng(ops: DrawOp[]): Promise<Buffer> {
  const px = rasterize(ops);
  return sharp(Buffer.from(px.buffer), { raw: { width: DRAW_W, height: DRAW_H, channels: 4 } })
    .flatten({ background: '#ffffff' })
    .resize(DRAW_W * 2, DRAW_H * 2, { kernel: 'nearest' })
    .png()
    .toBuffer();
}

export { DEFAULT_PREFS, normalizePrefs };
