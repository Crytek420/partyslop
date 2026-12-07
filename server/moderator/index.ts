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
import { DEFAULT_PREFS, MOODS, TALK, VOICES, gameProfile, normalizePrefs, spokenLanguage, splitDelivery, systemPrompt, userPrompt, voiceInstructions } from './persona.ts';
import { cleanComment, leaksSecret } from './spoiler.ts';
import { ModeratorUsage, emptyCounters } from './usage.ts';
import type { Config } from '../config.ts';
import type { Store } from '../store.ts';
import type { ModEvent } from '../types.ts';
import type { AdminModerator, ModeratorInfo, ModeratorPrefs, ModeratorSay, ModUsageEntry } from '../../shared/protocol.ts';

/** after this many ms of speech (estimated from the text) the moderator may talk again */
const MS_PER_CHAR = 70;
const SPEECH_PAD_MS = 1200;
const HISTORY = 6;

/** Server-wide: the providers, the comment limit and the usage (shared by all lobbies). */
export class ModeratorService {
  cfg: Config['moderator'];
  store: Store;
  llm: Llm | null;
  tts: Tts | null;
  usage: ModeratorUsage;
  lastLog = 0;

  constructor(cfg: Config['moderator'], store: Store, { llm, tts }: { llm?: Llm | null; tts?: Tts | null } = {}) {
    this.cfg = cfg;
    this.store = store;
    this.usage = new ModeratorUsage(cfg, store);
    this.llm = llm !== undefined ? llm : createLlm(cfg);
    this.tts = tts !== undefined ? tts : createTts(cfg);
    if (this.llm) {
      const speech = this.tts ? `Sprache: OpenAI ${cfg.ttsModel}` : this.speech === 'browser' ? 'Sprache: Browser-Stimme' : 'ohne Sprache (nur Untertitel – für Sprache OPENAI_API_KEY setzen)';
      console.log(`[moderator] KI-Moderator aktiv: ${cfg.provider} ${cfg.model}, ${speech}, max. ${cfg.maxPerHour || '∞'}/h, ${cfg.maxPerDay || '∞'}/Tag`);
    }
  }

  get enabled(): boolean {
    return !!this.llm;
  }

  /** how comments are heard */
  get speech(): 'openai' | 'browser' | 'off' {
    if (this.tts) return 'openai';
    return this.cfg.tts === 'browser' ? 'browser' : 'off';
  }

  /** The limit (MODERATOR_MAX_PER_HOUR / _DAY) is reached. */
  get limited(): boolean {
    return this.usage.limited;
  }

  /** Counts one comment; false if the limit is reached. */
  take(): boolean {
    return this.usage.take();
  }

  logError(e: unknown) {
    // at most one log line per minute (a wrong key would flood the log otherwise)
    if (Date.now() - this.lastLog < 60_000) return;
    this.lastLog = Date.now();
    console.warn('[moderator] Kommentar fehlgeschlagen:', errorText(e));
  }

  info(prefs: ModeratorPrefs, moodName: (id: string) => string): ModeratorInfo {
    return {
      prefs,
      moods: MOODS.map((m) => ({ id: m.id, name: moodName(m.id) })),
      voices: this.tts ? VOICES : null,
      speech: this.speech,
      limited: this.limited,
    };
  }

  /** The admin page: APIs, limits, usage. */
  admin(names: { game: (id: string) => string; vip: (id: string) => string }): AdminModerator {
    const { cfg, usage } = this;
    const u = usage.data();
    const hint = (k: string) => (k ? `…${k.slice(-4)}` : null);
    const textBy = this.enabled ? cfg.provider : null;
    const apis: AdminModerator['apis'] = [
      { id: 'anthropic', name: 'Anthropic (Claude)', configured: !!cfg.keys.anthropic, keyHint: hint(cfg.keys.anthropic), usedFor: textBy === 'anthropic' ? ['text'] : [] },
      { id: 'openai', name: 'OpenAI', configured: !!cfg.keys.openai, keyHint: hint(cfg.keys.openai), usedFor: [...(textBy === 'openai' ? ['text' as const] : []), ...(this.tts ? ['voice' as const] : [])] },
    ];
    const days: AdminModerator['days'] = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86_400_000);
      const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      days.push({ day, ...(u.days?.[day] || emptyCounters()) });
    }
    const byCost = <T extends { comments: number; costUsd: number }>(a: T, b: T) => b.costUsd - a.costUsd || b.comments - a.comments;
    return {
      enabled: this.enabled,
      switchedOff: cfg.off && !!(cfg.keys.anthropic || cfg.keys.openai),
      apis,
      provider: this.enabled ? cfg.provider : null,
      model: this.enabled ? cfg.model : null,
      effort: this.enabled && cfg.provider === 'anthropic' ? cfg.effort : null,
      speech: this.enabled ? this.speech : 'off',
      ttsModel: this.tts ? cfg.ttsModel : null,
      prices: this.enabled ? usage.prices() : null,
      limit: { perHour: cfg.maxPerHour, perDay: cfg.maxPerDay, hour: u.hourCount, day: u.dayCount, reached: usage.limited },
      today: u.days?.[u.day] || emptyCounters(),
      last30: usage.lastDays(30),
      total: u.total || null,
      days,
      games: Object.entries(u.games || {}).map(([game, c]) => ({ game, name: names.game(game), ...c })).sort(byCost),
      vips: Object.entries(u.vips || {}).map(([id, c]) => ({ name: names.vip(id), ...c })).sort(byCost),
      recent: usage.recent,
      lastError: usage.lastError,
    };
  }

  /** Admin "test connection": one tiny call to the chat model (and the voice). */
  async check(): Promise<{ ok: boolean; text?: string; ms: number; audio?: boolean; error?: string }> {
    const t0 = Date.now();
    if (!this.llm) return { ok: false, ms: 0, error: 'Kein API-Key gesetzt.' };
    if (!this.take()) return { ok: false, ms: 0, error: 'Das Kommentar-Limit ist erreicht.' };
    const rec = { lobby: 'Admin', vip: null, game: null, kind: 'check', image: false };
    try {
      const r = await this.llm.comment({ system: `Du testest eine Verbindung. Antworte mit einem kurzen, fröhlichen Satz auf ${spokenLanguage()}.`, user: 'Sag Hallo zur Party!' });
      let ttsChars = 0;
      let audio: boolean | undefined;
      if (this.tts && r.text) {
        await this.tts.speak(r.text.slice(0, 80), DEFAULT_PREFS.voice, `Sprich ${spokenLanguage()}.`);
        ttsChars = Math.min(80, r.text.length);
        audio = true;
      }
      const ms = Date.now() - t0;
      this.usage.record({ ...rec, outcome: r.text ? 'said' : 'empty', text: r.text, ms, inTokens: r.inTokens, outTokens: r.outTokens, ttsChars });
      return { ok: !!r.text, text: r.text, ms, audio, error: r.text ? undefined : 'Leere Antwort.' };
    } catch (e) {
      const ms = Date.now() - t0;
      this.usage.record({ ...rec, outcome: 'error', error: errorText(e), ms, inTokens: 0, outTokens: 0, ttsChars: 0 });
      return { ok: false, ms, error: errorText(e) };
    }
  }
}

function errorText(e: unknown): string {
  return String((e as Error)?.message || e).slice(0, 300);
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
  /** for the usage log: lobby code and the VIP (id + name) */
  lobby(): string;
  vip(): { id: string; name: string } | null;
  /** SFW lobby: no swearing, nothing suggestive (default: SFW) */
  sfw?(): boolean;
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
    const t0 = Date.now();
    const vip = this.host.vip();
    const rec = { lobby: this.host.lobby(), vip: vip?.id ?? null, vipName: vip?.name ?? null, game: this.host.gameId(), kind: ev.kind, image: !!ev.image };
    let tokens = { inTokens: 0, outTokens: 0 };
    let text = '';
    let ttsChars = 0;
    const done = (outcome: ModUsageEntry['outcome'], error?: string) => svc.usage.record({
      ...rec, outcome, text: text || undefined, error, ms: Date.now() - t0, ...tokens, ttsChars,
    });
    try {
      const image = ev.image ? await ev.image() : undefined;
      const r = await svc.llm!.comment({
        system: systemPrompt(prefs, this.host.gameName(), this.host.gameId(), { delivery: !!svc.tts, sfw: this.host.sfw?.() ?? true }),
        user: userPrompt(ev, this.history),
        image,
      });
      tokens = { inTokens: r.inTokens, outTokens: r.outTokens };
      const split = splitDelivery(r.text);
      text = cleanComment(split.text);
      if (!text) return done('empty');
      const secrets = [...(ev.secrets || []), ...(ev.hidden || [])];
      // the acting note is never shown, but it goes to the speech API – dropped if it names the solution
      const delivery = leaksSecret(split.delivery, secrets) ? '' : split.delivery;
      if (leaksSecret(text, secrets)) {
        console.warn('[moderator] Kommentar verworfen (verrät die Lösung)');
        return done('spoiler');
      }
      if (ev.stale?.() || !this.host.alive()) return done('stale');
      let audio: string | undefined;
      let ttsError: string | undefined;
      if (svc.tts) {
        try {
          audio = (await svc.tts.speak(text, prefs.voice, voiceInstructions(prefs, delivery))).toString('base64');
          ttsChars = text.length;
        } catch (e) {
          // no voice this time: the TV shows the subtitle only
          ttsError = `Stimme: ${errorText(e)}`;
          svc.logError(e);
        }
        if (ev.stale?.() || !this.host.alive()) return done('stale');
      }
      this.history = [...this.history, text].slice(-HISTORY);
      this.speakingUntil = Date.now() + SPEECH_PAD_MS + text.length * MS_PER_CHAR;
      this.host.send({ text, audio, browser: !audio && svc.speech === 'browser', mood: prefs.mood });
      done('said', ttsError);
    } catch (e) {
      svc.logError(e);
      done('error', errorText(e));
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
