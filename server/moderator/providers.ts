/**
 * The model behind the moderator: Claude (official SDK) or OpenAI (chat + speech over plain
 * fetch), plus a mock for tests. Each call is one short comment, so no streaming, no retries
 * (a late comment is worthless) and a hard timeout.
 */
import Anthropic from '@anthropic-ai/sdk';
import type { Config } from '../config.ts';
import { RealtimeTts } from './realtime.ts';

export interface CommentRequest {
  system: string;
  user: string;
  /** PNG */
  image?: Buffer;
}

/** The answer plus what it cost (tokens as the API reports them; thinking counts as output). */
export interface CommentResult {
  text: string;
  inTokens: number;
  outTokens: number;
}

export interface Llm {
  comment(req: CommentRequest): Promise<CommentResult>;
}

export interface SpeakOpts {
  /** words the reader must not add on its own (see readVerbatim – only the Realtime API can check) */
  banned?: RegExp;
}

export interface Tts {
  /** WAV (Realtime API) or MP3 (old speech API) */
  speak(text: string, voice: string, instructions: string, opts?: SpeakOpts): Promise<Buffer>;
}

type ModConfig = Config['moderator'];

/** Claude models that take the server-side refusal fallback (`fallbacks: 'default'`). */
const FALLBACK_MODELS = /^claude-(fable-5|mythos-5|opus-5|sonnet-5-5)/;

export class AnthropicLlm implements Llm {
  client: Anthropic;
  cfg: ModConfig;

  constructor(cfg: ModConfig) {
    this.cfg = cfg;
    this.client = new Anthropic({ apiKey: cfg.apiKey, maxRetries: 0, timeout: cfg.timeoutMs });
  }

  async comment({ system, user, image }: CommentRequest): Promise<CommentResult> {
    const content: Anthropic.Beta.BetaContentBlockParam[] = [];
    if (image)
      content.push({
        type: 'image',
        source: { type: 'base64', media_type: 'image/png', data: image.toString('base64') },
      });
    content.push({ type: 'text', text: user });
    const fallback = FALLBACK_MODELS.test(this.cfg.model);
    const res = await this.client.beta.messages.create({
      model: this.cfg.model,
      // thinking (on by default on current models) counts against max_tokens; the comment itself is short
      max_tokens: 2000,
      output_config: { effort: this.cfg.effort },
      system,
      messages: [{ role: 'user', content }],
      ...(fallback
        ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }
        : {}),
    });
    const u = res.usage;
    const inTokens =
      (u.input_tokens || 0) +
      (u.cache_read_input_tokens || 0) +
      (u.cache_creation_input_tokens || 0);
    const text =
      res.stop_reason === 'refusal'
        ? ''
        : res.content
            .map((b) => (b.type === 'text' ? b.text : ''))
            .join(' ')
            .trim();
    return { text, inTokens, outTokens: u.output_tokens || 0 };
  }
}

async function openaiFetch(
  key: string,
  timeoutMs: number,
  path: string,
  body: unknown,
): Promise<Response> {
  const res = await fetch(`https://api.openai.com/v1/${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`OpenAI ${path}: HTTP ${res.status} ${text.slice(0, 300)}`);
  }
  return res;
}

export class OpenAiLlm implements Llm {
  cfg: ModConfig;

  constructor(cfg: ModConfig) {
    this.cfg = cfg;
  }

  async comment({ system, user, image }: CommentRequest): Promise<CommentResult> {
    const content: unknown[] = [{ type: 'text', text: user }];
    if (image)
      content.push({
        type: 'image_url',
        image_url: { url: `data:image/png;base64,${image.toString('base64')}`, detail: 'low' },
      });
    const res = await openaiFetch(this.cfg.apiKey, this.cfg.timeoutMs, 'chat/completions', {
      model: this.cfg.model,
      max_completion_tokens: 400,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content },
      ],
    });
    const json = (await res.json()) as {
      choices?: { message?: { content?: string | null; refusal?: string | null } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const msg = json.choices?.[0]?.message;
    const text = !msg || msg.refusal ? '' : String(msg.content || '').trim();
    return {
      text,
      inTokens: json.usage?.prompt_tokens || 0,
      outTokens: json.usage?.completion_tokens || 0,
    };
  }
}

/** The old speech API (tts-1, gpt-4o-mini-tts) – shuts down 2027-01-06, kept for comparison until then. */
export class OpenAiTts implements Tts {
  cfg: ModConfig;

  constructor(cfg: ModConfig) {
    this.cfg = cfg;
  }

  async speak(text: string, voice: string, instructions: string): Promise<Buffer> {
    const res = await openaiFetch(this.cfg.ttsKey, this.cfg.timeoutMs, 'audio/speech', {
      model: this.cfg.ttsModel,
      voice,
      input: text,
      instructions,
      response_format: 'mp3',
    });
    return Buffer.from(await res.arrayBuffer());
  }
}

/** Tests: answers MODERATOR_MOCK_REPLY ("{kind}" and "{n}" are replaced) and records the requests. */
export class MockLlm implements Llm {
  reply: string;
  n = 0;
  requests: CommentRequest[] = [];

  constructor(reply: string) {
    this.reply = reply || 'Testkommentar Nummer {n} zu {kind}.';
  }

  async comment(req: CommentRequest): Promise<CommentResult> {
    this.requests.push(req);
    this.n++;
    const kind = /Ereignis-Art: (\S+)/.exec(req.user)?.[1] || '?';
    await new Promise((r) => setTimeout(r, 20));
    // made-up token counts so the admin page has something to show in tests
    return {
      text: this.reply.replace('{n}', String(this.n)).replace('{kind}', kind),
      inTokens: 500 + req.user.length,
      outTokens: 40,
    };
  }
}

export function createLlm(cfg: ModConfig): Llm | null {
  if (!cfg.enabled) return null;
  if (cfg.provider === 'anthropic') return new AnthropicLlm(cfg);
  if (cfg.provider === 'openai') return new OpenAiLlm(cfg);
  if (cfg.provider === 'mock') return new MockLlm(cfg.mockReply);
  return null;
}

/**
 * A silent MP3 (MPEG-1 Layer III, 128 kbit/s, 44.1 kHz) of about `ms` – frames with a valid header
 * and an empty body. For tests.
 */
export function silentMp3(ms: number): Buffer {
  const FRAME = 417;
  const frames = Math.max(1, Math.round(ms / (1152 / 44.1)));
  const buf = Buffer.alloc(FRAME * frames);
  for (let i = 0; i < frames; i++) buf.set([0xff, 0xfb, 0x90, 0x00], i * FRAME);
  return buf;
}

/** Tests: "speaks" 400 ms of silence per line and records what it was asked. */
export class MockTts implements Tts {
  requests: { text: string; voice: string }[] = [];

  async speak(text: string, voice: string): Promise<Buffer> {
    this.requests.push({ text, voice });
    await new Promise((r) => setTimeout(r, 20));
    return silentMp3(400 * text.split('\n').length);
  }
}

/** Models of /v1/audio/speech – everything else goes over the Realtime API. */
export const isSpeechApiModel = (model: string) => /^(tts-|gpt-4o-mini-tts)/.test(model);

export function createTts(cfg: ModConfig): Tts | null {
  if (cfg.enabled && cfg.provider === 'mock' && cfg.mockTts) return new MockTts();
  if (!cfg.enabled || cfg.tts !== 'openai' || !cfg.ttsKey) return null;
  if (isSpeechApiModel(cfg.ttsModel)) return new OpenAiTts(cfg);
  return new RealtimeTts({ key: cfg.ttsKey, model: cfg.ttsModel, timeoutMs: cfg.timeoutMs });
}
