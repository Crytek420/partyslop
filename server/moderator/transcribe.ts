/**
 * Speech to text (Deine Mutter Battle: a player freestyles into the phone mic) over the OpenAI
 * Realtime API in transcription mode:
 *
 *   phone ──PCM16 24 kHz──▶ game ──▶ wss://api.openai.com/v1/realtime?intent=transcription
 *     session.update                 transcription model + language, server VAD
 *     input_audio_buffer.append      audio chunks as they come
 *   ◀── conversation.item.input_audio_transcription.delta / .completed, input_audio_buffer.speech_stopped
 *
 * The server VAD notices the end of a sentence: after the first completed transcript the session
 * ends itself (the player can also stop it). One connection per freestyle.
 */
import WebSocket from 'ws';
import type { Config } from '../config.ts';

export interface TranscribeHandlers {
  /** the transcript so far (live) */
  onText(text: string): void;
  /** done: the whole transcript ('' if nothing was understood) – called exactly once */
  onEnd(text: string): void;
}

export interface TranscribeSession {
  /** PCM16 mono, 24 kHz */
  push(pcm: Buffer): void;
  /** the speaker is done: transcribe what is left, then onEnd */
  stop(): void;
}

export interface Transcriber {
  start(h: TranscribeHandlers, opts?: { language?: string }): TranscribeSession;
}

/** After stop(): give the last words this long before ending with what is there. */
const FINISH_MS = 4_000;

export class RealtimeTranscriber implements Transcriber {
  key: string;
  model: string;
  url: string;

  constructor(
    key: string,
    model: string,
    url = 'wss://api.openai.com/v1/realtime?intent=transcription',
  ) {
    this.key = key;
    this.model = model;
    this.url = url;
  }

  start(h: TranscribeHandlers, { language = 'de' } = {}): TranscribeSession {
    const ws = new WebSocket(this.url, { headers: { authorization: `Bearer ${this.key}` } });
    /** finished segments + the one being transcribed */
    const done: string[] = [];
    let live = '';
    let open = false;
    let ended = false;
    let stopping: NodeJS.Timeout | null = null;
    const queue: Buffer[] = [];
    const text = () => [...done, live].filter(Boolean).join(' ').trim();
    const send = (ev: unknown) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(ev));
    const end = () => {
      if (ended) return;
      ended = true;
      if (stopping) clearTimeout(stopping);
      try {
        ws.close();
      } catch {
        // closed already
      }
      h.onEnd(text());
    };
    const append = (pcm: Buffer) =>
      send({ type: 'input_audio_buffer.append', audio: pcm.toString('base64') });
    ws.on('open', () => {
      open = true;
      send({
        type: 'session.update',
        session: {
          type: 'transcription',
          audio: {
            input: {
              format: { type: 'audio/pcm', rate: 24_000 },
              noise_reduction: { type: 'near_field' },
              transcription: { model: this.model, language },
              turn_detection: {
                type: 'server_vad',
                silence_duration_ms: 1200,
                prefix_padding_ms: 300,
              },
            },
          },
        },
      });
      for (const b of queue.splice(0)) append(b);
    });
    ws.on('message', (data) => {
      let ev: { type?: string; delta?: string; transcript?: string };
      try {
        ev = JSON.parse(String(data));
      } catch {
        return;
      }
      if (ev.type === 'conversation.item.input_audio_transcription.delta') {
        live += ev.delta || '';
        h.onText(text());
      } else if (ev.type === 'conversation.item.input_audio_transcription.completed') {
        done.push((ev.transcript || live).trim());
        live = '';
        h.onText(text());
        // the end of a sentence (the VAD heard a pause): the freestyle is over
        end();
      } else if (ev.type === 'error') {
        console.warn('[stt]', String(data).slice(0, 300));
        end();
      }
    });
    ws.on('error', () => end());
    ws.on('close', () => end());
    return {
      push(pcm) {
        if (ended) return;
        if (open) append(pcm);
        else queue.push(pcm);
      },
      stop() {
        if (ended || stopping) return;
        // what was said since the last pause is still in the buffer: transcribe it now
        send({ type: 'input_audio_buffer.commit' });
        stopping = setTimeout(end, FINISH_MS);
      },
    };
  }
}

/** Tests: everything sounds like `text`, word by word while audio comes in; ends on stop(). */
export class MockTranscriber implements Transcriber {
  text: string;

  constructor(text: string) {
    this.text = text;
  }

  start(h: TranscribeHandlers): TranscribeSession {
    const words = this.text.split(/\s+/);
    let n = 0;
    let ended = false;
    return {
      push() {
        if (ended || n >= words.length) return;
        n++;
        h.onText(words.slice(0, n).join(' '));
      },
      stop: () => {
        if (ended) return;
        ended = true;
        setTimeout(() => h.onEnd(this.text), 20);
      },
    };
  }
}

export function createTranscriber(cfg: Config['moderator']): Transcriber | null {
  if (cfg.enabled && cfg.provider === 'mock' && cfg.mockStt)
    return new MockTranscriber(cfg.mockStt);
  if (!cfg.enabled || !cfg.keys.openai) return null;
  return new RealtimeTranscriber(cfg.keys.openai, cfg.sttModel);
}
