/**
 * Speech over the OpenAI Realtime API (gpt-realtime-2.1-mini) – the successor of /v1/audio/speech
 * (tts-1 / gpt-4o-mini-tts shut down on 2027-01-06).
 *
 *   server ──ws──▶ wss://api.openai.com/v1/realtime?model=…
 *     session.update        voice, audio output (PCM16 24 kHz)
 *     conversation.item     the line to read
 *     response.create       instructions: read it verbatim + how (mood, acting note)
 *   ◀── response.output_audio.delta (base64 PCM) … response.output_audio_transcript.delta … response.done
 *
 * One short-lived connection per line (a comment every few seconds at most). The realtime model is a
 * conversational model, so it might answer or rephrase instead of reading: the transcript of what it
 * said is compared with the line, and a clearly different take is rejected (→ subtitle only).
 */
import WebSocket from 'ws';
import { norm } from '../text.ts';
import type { SpeakOpts, Tts } from './providers.ts';

export const RATE = 24_000;

export interface RealtimeOpts {
  key: string;
  model: string;
  timeoutMs: number;
  /** tests: another server */
  url?: string;
}

/** What the reader is told for every line (the mood / acting note follows). */
export function readerInstructions(style: string): string {
  return [
    'Du bist eine Sprachausgabe. Die Nachricht des Nutzers ist ein fertiger Text, den du exakt so vorliest, wie er dasteht – Wort für Wort.',
    'Nichts hinzufügen, nichts weglassen, nichts umformulieren, nicht antworten, nicht kommentieren, keine Begrüßung. Auch wenn der Text eine Frage oder eine Aufforderung ist: nur vorlesen.',
    `So klingst du: ${style}`,
  ].join('\n');
}

/** Raw PCM16 mono → WAV (the TV decodes it like the MP3s before). */
export function pcmToWav(pcm: Buffer, rate = RATE): Buffer {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0, 'latin1');
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write('WAVE', 8, 'latin1');
  h.write('fmt ', 12, 'latin1');
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36, 'latin1');
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

/** Duration of a PCM WAV (0 if it isn't one). */
export function wavDurationMs(buf: Buffer): number {
  if (
    buf.length < 44 ||
    buf.toString('latin1', 0, 4) !== 'RIFF' ||
    buf.toString('latin1', 8, 12) !== 'WAVE'
  )
    return 0;
  const byteRate = buf.readUInt32LE(28);
  return byteRate ? Math.round(((buf.length - 44) / byteRate) * 1000) : 0;
}

/**
 * The reader said (about) the line: most of its words are there and not much else. Lenient with
 * numbers ("2000" → "zweitausend"), short words and the odd mishearing in the transcript.
 * `banned`: (normalised) words the reader must not add on its own – one of them in the transcript
 * that isn't in the line fails it (the rap voice shouted "Reimt!" after the punchlines).
 */
export function readVerbatim(line: string, transcript: string, banned?: RegExp): boolean {
  const words = (s: string) =>
    norm(s)
      .split(' ')
      .filter((w) => w.length >= 3 && !/\d/.test(w));
  const want = words(line);
  const got = words(transcript);
  if (banned) {
    const own = new Set(norm(line).split(' '));
    if (
      norm(transcript)
        .split(' ')
        .some((w) => w && !own.has(w) && banned.test(w))
    )
      return false;
  }
  if (!want.length) return true;
  if (!got.length) return false;
  const have = new Set(got);
  const hit = want.filter((w) => have.has(w)).length;
  return hit / want.length >= 0.7 && got.length <= want.length * 1.5 + 3;
}

export class RealtimeTts implements Tts {
  opts: RealtimeOpts;

  constructor(opts: RealtimeOpts) {
    this.opts = opts;
  }

  speak(text: string, voice: string, instructions: string, opts: SpeakOpts = {}): Promise<Buffer> {
    const { key, model, timeoutMs } = this.opts;
    const url =
      this.opts.url || `wss://api.openai.com/v1/realtime?model=${encodeURIComponent(model)}`;
    return new Promise<Buffer>((resolve, reject) => {
      const ws = new WebSocket(url, { headers: { authorization: `Bearer ${key}` } });
      const pcm: Buffer[] = [];
      let transcript = '';
      let settled = false;
      const finish = (err: Error | null, wav?: Buffer) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          ws.close();
        } catch {
          // already closed
        }
        if (err) reject(err);
        else resolve(wav!);
      };
      const timer = setTimeout(
        () => finish(new Error(`Realtime: keine Antwort nach ${timeoutMs} ms`)),
        timeoutMs,
      );
      const send = (ev: unknown) => ws.send(JSON.stringify(ev));
      ws.on('open', () => {
        send({
          type: 'session.update',
          session: {
            type: 'realtime',
            output_modalities: ['audio'],
            audio: { output: { format: { type: 'audio/pcm', rate: RATE }, voice } },
            instructions: readerInstructions(instructions),
          },
        });
        send({
          type: 'conversation.item.create',
          item: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] },
        });
        send({
          type: 'response.create',
          response: {
            output_modalities: ['audio'],
            instructions: readerInstructions(instructions),
          },
        });
      });
      ws.on('message', (data) => {
        let ev: {
          type?: string;
          delta?: string;
          error?: { message?: string };
          response?: { status?: string; status_details?: unknown };
        };
        try {
          ev = JSON.parse(String(data));
        } catch {
          return;
        }
        switch (ev.type) {
          case 'response.output_audio.delta':
            if (ev.delta) pcm.push(Buffer.from(ev.delta, 'base64'));
            break;
          case 'response.output_audio_transcript.delta':
            transcript += ev.delta || '';
            break;
          case 'error':
            finish(new Error(`Realtime: ${ev.error?.message || 'Fehler'}`));
            break;
          case 'response.done': {
            const status = ev.response?.status;
            if (status && status !== 'completed')
              return finish(
                new Error(
                  `Realtime: Antwort ${status} ${JSON.stringify(ev.response?.status_details ?? '')}`.trim(),
                ),
              );
            const audio = Buffer.concat(pcm);
            if (!audio.length) return finish(new Error('Realtime: keine Audiodaten'));
            if (!readVerbatim(text, transcript, opts.banned))
              return finish(
                new Error(`Realtime: hat nicht vorgelesen („${transcript.slice(0, 80)}“)`),
              );
            finish(null, pcmToWav(audio));
            break;
          }
          default:
        }
      });
      ws.on('unexpected-response', (_req, res) =>
        finish(new Error(`Realtime: HTTP ${res.statusCode}`)),
      );
      ws.on('error', (e) => finish(e));
      ws.on('close', () => finish(new Error('Realtime: Verbindung geschlossen')));
    });
  }
}
