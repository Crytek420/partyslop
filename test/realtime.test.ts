// Speech over the OpenAI Realtime API: WAV, verbatim check and the protocol against a fake server.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { WebSocketServer } from 'ws';
import {
  RealtimeTts,
  pcmToWav,
  wavDurationMs,
  readVerbatim,
  RATE,
} from '../server/moderator/realtime.ts';
import { createTts, isSpeechApiModel, OpenAiTts } from '../server/moderator/providers.ts';
import { moderatorConfig } from '../server/config.ts';
import { normalizePrefs } from '../server/moderator/persona.ts';

test('WAV: header and duration', () => {
  const wav = pcmToWav(Buffer.alloc(RATE * 2)); // 1 s of silence
  assert.equal(wav.toString('latin1', 0, 4), 'RIFF');
  assert.equal(wav.length, 44 + RATE * 2);
  assert.equal(wavDurationMs(wav), 1000);
  assert.equal(wavDurationMs(Buffer.from('not a wav file at all, definitely not, no no no')), 0);
});

test('verbatim check: lenient with numbers and small slips, strict with answers', () => {
  const line = 'Wow, Anna, 2000 Kilometer daneben – das ist ja fast eine Weltreise.';
  assert.ok(
    readVerbatim(line, 'Wow, Anna, zweitausend Kilometer daneben, das ist ja fast eine Weltreise.'),
  );
  assert.ok(
    readVerbatim(line, 'Wow Anna zweitausend Kilometer daneben das ist fast eine Weltreise'),
  );
  assert.ok(
    !readVerbatim(line, 'Gern! Hier ist ein lustiger Kommentar: Anna liegt leider weit daneben.'),
  );
  assert.ok(!readVerbatim(line, ''));
  assert.ok(
    !readVerbatim(
      'Ist das ein Hund?',
      'Das sieht für mich eher aus wie eine Katze mit sehr langen Beinen und einem großen Hut auf dem Kopf.',
    ),
  );
  // the rap voice must not shout "Reimt!" after a punchline – unless it is in the lines
  const verse = 'Ich bin hier der Chef, ich hab den größten Hammer\nWas für ein Jammer';
  assert.ok(
    readVerbatim(
      verse,
      'Ich bin hier der Chef, ich hab den größten Hammer. Reimt! Was für ein Jammer',
    ),
    'lenient without banned words',
  );
  assert.ok(
    !readVerbatim(
      verse,
      'Ich bin hier der Chef, ich hab den größten Hammer. Reimt! Was für ein Jammer',
      /^reim/,
    ),
  );
  assert.ok(
    !readVerbatim(
      verse,
      'Ich bin hier der Chef, ich hab den größten Hammer – was für ein Jammer, Reim!',
      /^reim/,
    ),
  );
  assert.ok(
    readVerbatim(
      verse,
      'Ich bin hier der Chef, ich hab den größten Hammer, was für ein Jammer!',
      /^reim/,
    ),
  );
  assert.ok(
    readVerbatim('Bei mir reimt sich alles', 'Bei mir reimt sich alles!', /^reim/),
    'a word of the line is fine',
  );
});

test('speech model: Realtime by default, the old API on request; marin is the default voice', () => {
  const rt = createTts(moderatorConfig({ OPENAI_API_KEY: 'sk-x' }));
  assert.ok(rt instanceof RealtimeTts);
  assert.equal(moderatorConfig({ OPENAI_API_KEY: 'sk-x' }).ttsModel, 'gpt-realtime-2.1-mini');
  assert.ok(
    createTts(
      moderatorConfig({ OPENAI_API_KEY: 'sk-x', MODERATOR_TTS_MODEL: 'gpt-4o-mini-tts' }),
    ) instanceof OpenAiTts,
  );
  assert.ok(isSpeechApiModel('tts-1-hd') && !isSpeechApiModel('gpt-realtime-2.1-mini'));
  assert.equal(normalizePrefs(null).voice, 'marin');
  assert.equal(
    normalizePrefs({ voice: 'onyx' }).voice,
    'marin',
    'voices the Realtime API lacks fall back',
  );
});

/** A fake Realtime server: answers each response.create with `reply` (audio chunks + transcript). */
function fakeServer(reply: (ctx: { text: string; instructions: string }) => object[]) {
  const wss = new WebSocketServer({ port: 0 });
  const seen: { auth?: string; url?: string; events: { type: string; [k: string]: unknown }[] } = {
    events: [],
  };
  wss.on('connection', (ws, req) => {
    seen.auth = req.headers.authorization;
    seen.url = req.url;
    let text = '';
    ws.on('message', (data) => {
      const ev = JSON.parse(String(data));
      seen.events.push(ev);
      if (ev.type === 'conversation.item.create') text = ev.item.content[0].text;
      if (ev.type === 'response.create')
        for (const out of reply({ text, instructions: ev.response.instructions }))
          ws.send(JSON.stringify(out));
    });
  });
  const url = () =>
    `ws://127.0.0.1:${(wss.address() as AddressInfo).port}/v1/realtime?model=gpt-realtime-2.1-mini`;
  return { wss, seen, url };
}

const pcm = (ms: number) => Buffer.alloc(Math.round((RATE * 2 * ms) / 1000)).toString('base64');
const servers: WebSocketServer[] = [];
after(() => servers.forEach((s) => s.close()));

test('Realtime: reads the line and returns a WAV', async () => {
  const { wss, seen, url } = fakeServer(({ text }) => [
    { type: 'response.created' },
    { type: 'response.output_audio.delta', delta: pcm(250) },
    { type: 'response.output_audio_transcript.delta', delta: text.slice(0, 10) },
    { type: 'response.output_audio.delta', delta: pcm(250) },
    { type: 'response.output_audio_transcript.delta', delta: text.slice(10) },
    { type: 'response.done', response: { status: 'completed' } },
  ]);
  servers.push(wss);
  const tts = new RealtimeTts({
    key: 'sk-test',
    model: 'gpt-realtime-2.1-mini',
    timeoutMs: 3000,
    url: url(),
  });
  const wav = await tts.speak('Soll das etwa deine Mutter sein?', 'marin', 'trocken, mit Grinsen');
  assert.equal(wavDurationMs(wav), 500);
  assert.equal(seen.auth, 'Bearer sk-test');
  const types = seen.events.map((e) => e.type);
  assert.deepEqual(types, ['session.update', 'conversation.item.create', 'response.create']);
  const session = seen.events[0].session as {
    audio: { output: { voice: string; format: { type: string; rate: number } } };
    instructions: string;
  };
  assert.equal(session.audio.output.voice, 'marin');
  assert.deepEqual(session.audio.output.format, { type: 'audio/pcm', rate: RATE });
  const resp = seen.events[2].response as { instructions: string; output_modalities: string[] };
  assert.deepEqual(resp.output_modalities, ['audio']);
  assert.match(resp.instructions, /Wort für Wort/);
  assert.match(resp.instructions, /trocken, mit Grinsen/);
});

test('Realtime: an answer instead of the line, an error or silence are failures', async () => {
  const chatty = fakeServer(() => [
    { type: 'response.output_audio.delta', delta: pcm(300) },
    {
      type: 'response.output_audio_transcript.delta',
      delta: 'Klar, gerne! Hier kommt ein frecher Spruch über eure Runde und das Spiel.',
    },
    { type: 'response.done', response: { status: 'completed' } },
  ]);
  const broken = fakeServer(() => [{ type: 'error', error: { message: 'invalid voice' } }]);
  const mute = fakeServer(() => [{ type: 'response.done', response: { status: 'completed' } }]);
  servers.push(chatty.wss, broken.wss, mute.wss);
  const opts = { key: 'k', model: 'm', timeoutMs: 3000 };
  await assert.rejects(
    new RealtimeTts({ ...opts, url: chatty.url() }).speak(
      'Anna liegt meilenweit daneben.',
      'marin',
      '',
    ),
    /nicht vorgelesen/,
  );
  await assert.rejects(
    new RealtimeTts({ ...opts, url: broken.url() }).speak('Hallo.', 'marin', ''),
    /invalid voice/,
  );
  await assert.rejects(
    new RealtimeTts({ ...opts, url: mute.url() }).speak('Hallo.', 'marin', ''),
    /keine Audiodaten/,
  );
  const silent = fakeServer(() => []);
  servers.push(silent.wss);
  await assert.rejects(
    new RealtimeTts({ ...opts, timeoutMs: 200, url: silent.url() }).speak('Hallo.', 'marin', ''),
    /keine Antwort/,
  );
});
