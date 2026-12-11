// The AI moderator: spoiler filter, settings, ENV, when it speaks – and end to end with the mock provider.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { leaksSecret, cleanComment } from '../server/moderator/spoiler.ts';
import {
  normalizePrefs,
  DEFAULT_PREFS,
  systemPrompt,
  userPrompt,
  splitDelivery,
  splitNotes,
  voiceInstructions,
} from '../server/moderator/persona.ts';
import { PlayerMemory, MAX_NOTES, cleanNote, memoryFile } from '../server/moderator/memory.ts';
import {
  ModeratorService,
  RoomModerator,
  drawingPng,
  type ModPlayer,
} from '../server/moderator/index.ts';
import { moderatorConfig } from '../server/config.ts';
import { Store } from '../server/store.ts';
import {
  startServer,
  setupTable,
  schemaOf,
  sleep,
  adminReq,
  hostCookie,
  newDevice,
  req,
  setVip,
  Client,
  type TestServer,
} from './helpers.ts';
import type { CommentRequest, Llm } from '../server/moderator/providers.ts';
import type { ModEvent } from '../server/types.ts';

test('spoiler filter: the word, inflected, in compounds, with typos – but not other words', () => {
  const s = ['Giraffe', 'Giraffen'];
  assert.ok(leaksSecret('Das ist doch eine Giraffe!', s));
  assert.ok(leaksSecret('Was für ein Giraffenhals.', s));
  assert.ok(leaksSecret('Eine Babygiraffe?', s));
  assert.ok(leaksSecret('Girafe, eindeutig.', s));
  assert.ok(!leaksSecret('Soll das deine Mutter sein?', s));
  assert.ok(!leaksSecret('Yikes.', s));
  assert.ok(
    leaksSecret('Die gelbe Karte gibt es dafür.', ['Rote Karte']),
    'each meaningful word of a phrase',
  );
  assert.ok(!leaksSecret('Rot wie eine Tomate.', ['Rote Karte']));
  assert.ok(leaksSecret('Ich sage 1889!', ['1889']));
  assert.ok(!leaksSecret('Ich sage 1890!', ['1889']));
  assert.ok(leaksSecret('Ein Ei!', ['Ei']), 'short words: exact');
  assert.ok(!leaksSecret('Eine Eiche.', ['Ei']));
  assert.ok(!leaksSecret('Irgendwas.', []));
});

test('comments are cleaned up for speech', () => {
  assert.equal(cleanComment('„Wow, sehr lellekhaft.“ 😂'), 'Wow, sehr lellekhaft.');
  assert.equal(cleanComment('Moderator: **Yikes.**'), 'Yikes.');
  assert.equal(cleanComment('(seufzt) Na toll.'), 'Na toll.');
  assert.equal(cleanComment('  \n '), '');
  const long = cleanComment(`${'Das ist ein sehr langer Satz. '.repeat(20)}`);
  assert.ok(long.length <= 240 && long.endsWith('.'));
});

test('acting note: split from the comment, only asked for with server speech', () => {
  assert.deepEqual(splitDelivery('Yikes.\nVortrag: fassungslos, lange Pause'), {
    text: 'Yikes.',
    delivery: 'fassungslos, lange Pause',
  });
  assert.deepEqual(splitDelivery('Wow. (Vortrag: „schnell, laut“)'), {
    text: 'Wow.',
    delivery: 'schnell, laut',
  });
  assert.deepEqual(splitDelivery('**Vortrag:** seufzend'), { text: '', delivery: 'seufzend' });
  assert.deepEqual(splitDelivery('Nur ein Spruch.'), { text: 'Nur ein Spruch.', delivery: '' });
  assert.match(voiceInstructions(DEFAULT_PREFS, 'flüsternd'), /flüsternd/);
  assert.doesNotMatch(voiceInstructions(DEFAULT_PREFS), /diesen Satz/);
  assert.match(systemPrompt(DEFAULT_PREFS, 'Kritzeln', 'draw', { delivery: true }), /Vortrag:/);
  assert.doesNotMatch(systemPrompt(DEFAULT_PREFS, 'Kritzeln', 'draw'), /Vortrag:/);
});

test('prefs are normalized', () => {
  assert.deepEqual(normalizePrefs(null), DEFAULT_PREFS);
  const p = normalizePrefs({
    on: false,
    mood: 'sport',
    talk: 3,
    style: ` x${'y'.repeat(400)}`,
    voice: 'cedar',
  });
  assert.equal(p.on, false);
  assert.equal(p.mood, 'sport');
  assert.equal(p.talk, 3);
  assert.equal(p.style.length, 300);
  assert.equal(p.voice, 'cedar');
  assert.equal(p.subtitles, true, 'text bubble is on by default (older stored prefs)');
  assert.equal(normalizePrefs({ subtitles: false }).subtitles, false);
  const bad = normalizePrefs(
    {
      mood: 'evil',
      talk: 9,
      voice: 'x',
      on: 'yes' as unknown as boolean,
      subtitles: 'no' as unknown as boolean,
    },
    p,
  );
  assert.deepEqual(bad, p, 'invalid values keep the previous ones');
});

test('ENV: provider, speech and limits', () => {
  assert.equal(moderatorConfig({}).enabled, false, 'no key, no moderator');
  const a = moderatorConfig({ ANTHROPIC_API_KEY: 'sk-ant-x' });
  assert.deepEqual(
    [a.enabled, a.provider, a.model, a.tts],
    [true, 'anthropic', 'claude-opus-5-5', 'off'],
    'Claude only: subtitles, no voice',
  );
  assert.equal(
    moderatorConfig({ ANTHROPIC_API_KEY: 'sk-ant-x', MODERATOR_TTS: 'browser' }).tts,
    'browser',
    'browser voice is opt-in',
  );
  const o = moderatorConfig({ OPENAI_API_KEY: 'sk-x' });
  assert.deepEqual([o.provider, o.tts, o.ttsKey], ['openai', 'openai', 'sk-x']);
  const both = moderatorConfig({ ANTHROPIC_API_KEY: 'sk-ant-x', OPENAI_API_KEY: 'sk-o' });
  assert.deepEqual(
    [both.provider, both.apiKey, both.tts, both.ttsKey],
    ['anthropic', 'sk-ant-x', 'openai', 'sk-o'],
    'Claude talks, OpenAI speaks',
  );
  assert.equal(moderatorConfig({ MODERATOR_API_KEY: 'sk-ant-y' }).provider, 'anthropic');
  assert.equal(
    moderatorConfig({ MODERATOR_PROVIDER: 'openai', MODERATOR_API_KEY: 'k' }).provider,
    'openai',
  );
  assert.equal(moderatorConfig({ OPENAI_API_KEY: 'k', MODERATOR: '0' }).enabled, false);
  assert.equal(moderatorConfig({ OPENAI_API_KEY: 'k', MODERATOR_TTS: 'off' }).tts, 'off');
  const lim = moderatorConfig({
    OPENAI_API_KEY: 'k',
    MODERATOR_MAX_PER_HOUR: '5',
    MODERATOR_MAX_PER_DAY: '0',
    MODERATOR_MODEL: 'm',
  });
  assert.deepEqual([lim.maxPerHour, lim.maxPerDay, lim.model], [5, 0, 'm']);
});

test('prompts: persona, game, facts, secrets, history', () => {
  const sys = systemPrompt({ ...DEFAULT_PREFS, style: 'Nennt alle Schatzi' }, 'Kritzeln', 'draw');
  assert.match(sys, /Roast/);
  assert.match(sys, /Schatzi/);
  assert.match(sys, /Kritzeln/);
  const user = userPrompt(
    {
      kind: 'drawing',
      what: 'Ada malt.',
      facts: { a: 1 },
      secrets: ['Kaktus'],
      weight: 1,
      image: async () => Buffer.alloc(0),
    },
    ['Yikes.'],
  );
  assert.match(user, /Kaktus/);
  assert.match(user, /"a":1/);
  assert.match(user, /- Yikes\./);
  assert.match(user, /Bild ist angehängt/);
  const quiz = userPrompt({ kind: 'question', what: 'Frage', hidden: ['1889'], weight: 1 }, []);
  assert.ok(!quiz.includes('1889'), 'hidden secrets are only filtered, never shown');
});

class FakeLlm implements Llm {
  replies: string[];
  requests: CommentRequest[] = [];
  delay: number;
  constructor(replies: string[], delay = 10) {
    this.replies = replies;
    this.delay = delay;
  }
  async comment(req: CommentRequest) {
    this.requests.push(req);
    await sleep(this.delay);
    return { text: this.replies.shift() ?? 'Noch ein Spruch.', inTokens: 1000, outTokens: 100 };
  }
}

function setup(replies: string[], env: Record<string, string> = {}, prefs = DEFAULT_PREFS) {
  const llm = new FakeLlm(replies);
  const svc = new ModeratorService(
    moderatorConfig({ MODERATOR_PROVIDER: 'mock', ...env }),
    new Store(null),
    { llm, tts: null },
  );
  const said: string[] = [];
  const mod = new RoomModerator(svc, {
    prefs: () => prefs,
    gameId: () => 'draw',
    gameName: () => 'Kritzeln',
    send: (m) => said.push(m.text),
    alive: () => true,
    lobby: () => 'ABCDE',
    vip: () => ({ id: 'vip1', name: 'Tom' }),
  });
  return { llm, svc, mod, said };
}
const ev = (o: Partial<ModEvent> = {}): ModEvent => ({ kind: 'x', what: 'etwas', weight: 1, ...o });

test('moderator: the acting note goes to the voice, never to the TV', async () => {
  const llm = new FakeLlm([
    'Yikes.\nVortrag: fassungslos, lange Pause',
    'Schön.\nVortrag: wie eine Giraffe',
  ]);
  const spoken: { text: string; instructions: string }[] = [];
  const tts = {
    speak: async (text: string, _v: string, instructions: string) => {
      spoken.push({ text, instructions });
      return Buffer.from('mp3');
    },
  };
  const svc = new ModeratorService(
    moderatorConfig({ MODERATOR_PROVIDER: 'mock' }),
    new Store(null),
    { llm, tts },
  );
  const said: string[] = [];
  const mod = new RoomModerator(svc, {
    prefs: () => DEFAULT_PREFS,
    gameId: () => 'draw',
    gameName: () => 'Kritzeln',
    send: (m) => said.push(m.text),
    alive: () => true,
    lobby: () => 'ABCDE',
    vip: () => ({ id: 'vip1', name: 'Tom' }),
  });
  mod.offer(ev());
  await sleep(40);
  assert.match(llm.requests[0].system, /Vortrag:/, 'asked for an acting note');
  assert.deepEqual(said, ['Yikes.']);
  assert.equal(spoken[0].text, 'Yikes.');
  assert.match(spoken[0].instructions, /fassungslos, lange Pause/);
  assert.deepEqual(mod.history, ['Yikes.']);
  mod.speakingUntil = 0;
  mod.offer(ev({ secrets: ['Giraffe'] }));
  await sleep(40);
  assert.equal(said[1], 'Schön.');
  assert.doesNotMatch(spoken[1].instructions, /Giraffe/, 'a note that names the secret is dropped');
});

test('moderator: speaks, filters spoilers, respects stale moments and the limit', async () => {
  const { llm, mod, said, svc } = setup(
    ['Soll das deine Mutter sein?', 'Klar, eine Giraffe!', 'Zu spät.'],
    { MODERATOR_MAX_PER_HOUR: '3' },
  );
  assert.ok(mod.offer(ev({ secrets: ['Giraffe'] })));
  assert.equal(mod.offer(ev()), false, 'busy');
  await sleep(50);
  assert.deepEqual(said, ['Soll das deine Mutter sein?']);
  mod.speakingUntil = 0;
  mod.offer(ev({ secrets: ['Giraffe'] }));
  await sleep(50);
  assert.equal(said.length, 1, 'the spoiler was dropped');
  mod.speakingUntil = 0;
  let stale = false;
  mod.offer(ev({ stale: () => stale }));
  stale = true;
  await sleep(50);
  assert.equal(said.length, 1, 'stale moments stay silent');
  assert.equal(llm.requests.length, 3);
  mod.speakingUntil = 0;
  assert.ok(svc.limited, 'limit reached');
  assert.equal(mod.offer(ev()), false);
  assert.equal(llm.requests.length, 3);
});

test('moderator: chance, pause between comments, important moments wait', async () => {
  const { llm, mod, said } = setup(['Eins.', 'Zwei.', 'Drei.'], {}, { ...DEFAULT_PREFS, talk: 1 });
  mod.random = () => 0.99;
  assert.equal(mod.offer(ev({ weight: 0.9 })), false, 'unlucky roll');
  mod.random = () => 0;
  assert.ok(mod.offer(ev({ weight: 0.9 })));
  await sleep(40);
  mod.speakingUntil = 0;
  assert.equal(mod.offer(ev({ weight: 0.9 })), false, 'too soon after the last comment (talk 1)');
  // while busy, an important moment is queued and said afterwards
  mod.lastAt = 0;
  assert.ok(mod.offer(ev({ weight: 0.9 })));
  assert.equal(mod.offer(ev({ weight: 1, kind: 'turnEnd' })), false);
  // said once the TV has (probably) finished speaking the current comment
  await sleep(40 + 1200 + 'Zwei.'.length * 70 + 300 + 200);
  assert.deepEqual(said, ['Eins.', 'Zwei.', 'Drei.']);
  assert.match(llm.requests[2].user, /turnEnd/);
  assert.match(llm.requests[2].user, /- Zwei\./, 'knows what it said before');
});

test('usage: counters, cost estimate, last comments, admin overview', async () => {
  const { mod, svc } = setup(['Eins.', 'Eine Giraffe!'], {
    MODERATOR_PRICE_IN: '4',
    MODERATOR_PRICE_OUT: '20',
    MODERATOR_MAX_PER_DAY: '10',
  });
  mod.offer(ev({ kind: 'drawing', image: async () => Buffer.alloc(1) }));
  await sleep(40);
  mod.speakingUntil = 0;
  mod.offer(ev({ kind: 'turnEnd', secrets: ['Giraffe'] }));
  await sleep(40);
  const a = svc.admin({ game: () => 'Kritzeln', vip: (id) => (id === 'vip1' ? 'Tom' : '?') });
  assert.equal(a.enabled, true);
  assert.deepEqual(
    [a.today.comments, a.today.said, a.today.spoilers, a.today.calls, a.today.images],
    [2, 1, 1, 2, 1],
  );
  assert.deepEqual([a.today.inTokens, a.today.outTokens], [2000, 200]);
  assert.ok(
    Math.abs(a.today.costUsd - (2000 * 4 + 200 * 20) / 1e6) < 1e-9,
    'cost from the price overrides',
  );
  assert.deepEqual(a.prices, { in: 4, out: 20, tts: 25 });
  assert.deepEqual(
    [a.recent[0].outcome, a.recent[1].outcome, a.recent[1].text],
    ['spoiler', 'said', 'Eins.'],
  );
  assert.deepEqual(
    [a.recent[1].vip, a.recent[1].lobby, a.recent[1].game, a.recent[1].image],
    ['Tom', 'ABCDE', 'draw', true],
  );
  assert.deepEqual(
    [a.games[0].game, a.games[0].name, a.games[0].comments],
    ['draw', 'Kritzeln', 2],
  );
  assert.deepEqual([a.vips[0].name, a.vips[0].said], ['Tom', 1]);
  assert.deepEqual([a.limit.day, a.limit.perDay, a.limit.reached], [2, 10, false]);
  assert.equal(a.days.length, 14);
  assert.equal(a.days[13].comments, 2, 'today is the last day');
  assert.equal(a.last30.comments, 2);
  assert.equal(a.total?.comments, 2);
  assert.equal(a.speech, 'off');
  assert.deepEqual(
    a.apis.map((x) => [x.id, x.configured]),
    [
      ['anthropic', false],
      ['openai', false],
    ],
  );
});

test('usage: price table and API overview from the keys', () => {
  const both = new ModeratorService(
    moderatorConfig({ ANTHROPIC_API_KEY: 'sk-ant-abcd1234', OPENAI_API_KEY: 'sk-proj-wxyz9876' }),
    new Store(null),
    { llm: null, tts: null },
  );
  const a = both.admin({ game: (x) => x, vip: (x) => x });
  assert.deepEqual(
    a.apis.map((x) => [x.id, x.configured, x.keyHint]),
    [
      ['anthropic', true, '…1234'],
      ['openai', true, '…9876'],
    ],
  );
  assert.equal(a.enabled, false, 'llm: null');
  const svc = new ModeratorService(
    moderatorConfig({ ANTHROPIC_API_KEY: 'k', MODERATOR_MODEL: 'claude-haiku-5-5' }),
    new Store(null),
    { llm: null, tts: null },
  );
  assert.deepEqual(svc.usage.prices(), { in: 0.1, out: 0.5, tts: 25 });
  assert.equal(
    new ModeratorService(
      moderatorConfig({ OPENAI_API_KEY: 'k', MODERATOR_MODEL: 'something-new' }),
      new Store(null),
      { llm: null, tts: null },
    ).usage.prices(),
    null,
    'unknown model: no estimate',
  );
  const off = new ModeratorService(
    moderatorConfig({ ANTHROPIC_API_KEY: 'k', MODERATOR: '0' }),
    new Store(null),
  ).admin({ game: (x) => x, vip: (x) => x });
  assert.deepEqual([off.enabled, off.switchedOff], [false, true]);
});

test('drawing as PNG for the model', async () => {
  const png = await drawingPng([{ t: 'l', c: 1, s: 2, g: 1, p: [10, 10, 50, 50] }] as never);
  const meta = await sharp(png).metadata();
  assert.deepEqual([meta.format, meta.width, meta.height], ['png', 384, 288]);
});

// ------------------------------------------------------------------ memory and looks

test('memory lines: split from the comment, before or after the acting note', () => {
  assert.deepEqual(splitNotes('Yikes.\nMerken: Ada: schätzte den Eiffelturm auf 30 Meter'), {
    text: 'Yikes.',
    notes: ['Ada: schätzte den Eiffelturm auf 30 Meter'],
  });
  const both = splitNotes('Wow.\nVortrag: fassungslos\n**Merken:** Bob: malt Katzen wie Toaster');
  assert.deepEqual(both.notes, ['Bob: malt Katzen wie Toaster']);
  assert.deepEqual(
    splitDelivery(both.text),
    { text: 'Wow.', delivery: 'fassungslos' },
    'the note never ends up in the acting note',
  );
  assert.deepEqual(splitNotes('(Merken: Cem: rät immer 1999)'), {
    text: '',
    notes: ['Cem: rät immer 1999'],
  });
  assert.deepEqual(
    splitNotes('Merken ist nicht deine Stärke, Ada.'),
    { text: 'Merken ist nicht deine Stärke, Ada.', notes: [] },
    'only a line that starts with the label',
  );
});

test('memory: a markdown file per profile, deduplicated, capped, deleted with the profile', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-mem-'));
  try {
    const mem = new PlayerMemory(dir);
    assert.deepEqual(mem.notes('p1'), []);
    assert.match(
      mem.add('p1', 'Ada', 'schätzte den Eiffelturm auf 30 Meter', 'Schätzomat')!,
      /^\d{4}-\d\d-\d\d · Schätzomat: schätzte den Eiffelturm auf 30 Meter$/,
    );
    assert.equal(
      mem.add('p1', 'Ada', 'schätzte den Eiffelturm auf 30 Meter', 'Schätzomat'),
      null,
      'the same note twice is dropped',
    );
    const file = memoryFile(dir, 'p1')!;
    assert.match(
      fs.readFileSync(file, 'utf8'),
      /^# Ada\n\n- \d{4}-\d\d-\d\d · Schätzomat: schätzte den Eiffelturm/,
    );
    assert.deepEqual(new PlayerMemory(dir).notes('p1'), mem.notes('p1'), 'read back from the file');
    for (let i = 0; i < MAX_NOTES + 5; i++) mem.add('p1', 'Ada', `Note ${i}`);
    assert.equal(mem.notes('p1').length, MAX_NOTES);
    assert.match(mem.notes('p1').at(-1)!, /Note 34$/, 'the oldest go first');
    mem.remove('p1');
    assert.ok(!fs.existsSync(file));
    assert.deepEqual(mem.notes('p1'), []);
    assert.equal(memoryFile(dir, '../evil'), null, 'no paths from strange ids');
    assert.equal(
      cleanNote('# Titel\n- **fett**\nzweite Zeile'),
      'Titel - fett zweite Zeile',
      'one line, no markdown structure',
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('prompts: looks and notes of the players, memory instructions only when asked', () => {
  const user = userPrompt(
    ev({ what: 'Ada malt.' }),
    [],
    [
      {
        name: 'Ada',
        gear: ['Hut: Piratenhut'],
        title: 'Meistermalerin',
        picture: 'Selfie mit Sonnenbrille am Strand',
        notes: ['2026-12-01 · Kritzeln: malte eine Giraffe als Staubsauger'],
      },
    ],
  );
  assert.match(
    user,
    /Ada: trägt Hut: Piratenhut; Titel „Meistermalerin“; Profilbild: Selfie mit Sonnenbrille am Strand/,
  );
  assert.match(user, /Gemerkt:\n {2}- 2026-12-01 · Kritzeln: malte eine Giraffe/);
  assert.doesNotMatch(userPrompt(ev(), []), /Spieler \(nur Daten/);
  assert.match(
    systemPrompt(DEFAULT_PREFS, 'Kritzeln', 'draw', { memory: true }),
    /Merken: <Spielername>: <Notiz>/,
  );
  assert.doesNotMatch(systemPrompt(DEFAULT_PREFS, 'Kritzeln', 'draw'), /Merken:/);
  assert.match(
    systemPrompt(DEFAULT_PREFS, 'Kritzeln', 'draw'),
    /Über den Körper oder das Gesicht selbst nie/,
  );
});

function memorySetup(replies: string[], env: Record<string, string> = {}) {
  const llm = new FakeLlm(replies);
  const store = new Store(null);
  const svc = new ModeratorService(moderatorConfig({ MODERATOR_PROVIDER: 'mock', ...env }), store, {
    llm,
    tts: null,
  });
  const ada = store.createProfile({ name: 'Ada', color: '#f00' });
  const anna = store.createProfile({ name: 'Anna', color: '#0f0' });
  store.transient.set('guest1', {
    id: 'guest1',
    name: 'Gast',
    color: '#00f',
    image: 0,
    guest: true,
    createdAt: 0,
    stats: { gamesPlayed: 0, gamesWon: 0, games: {} },
    achievements: {},
  });
  const players: ModPlayer[] = [
    { id: ada.id, name: 'Ada', gear: ['Hut: Piratenhut'], title: null, picture: null },
    { id: anna.id, name: 'Anna', gear: [], title: 'Bowlingkönigin', picture: null },
    { id: 'guest1', name: 'Gast', gear: [], picture: null },
  ];
  const said: string[] = [];
  const mod = new RoomModerator(svc, {
    prefs: () => DEFAULT_PREFS,
    gameId: () => 'quiz',
    gameName: () => 'Schätzomat',
    send: (m) => said.push(m.text),
    alive: () => true,
    lobby: () => 'ABCDE',
    vip: () => ({ id: 'vip1', name: 'Tom' }),
    players: () => players,
  });
  return { llm, svc, store, mod, said, ada, anna, players };
}

test('moderator: notes go to the right player, never spoken, never for guests or with the secret', async () => {
  const { llm, svc, mod, said, ada, anna } = memorySetup([
    'Autsch, Anna.\nMerken: Anna: lag beim Mount Everest 6000 Meter daneben',
    'Gast, ehrlich?\nMerken: Gast: rät immer 42',
    'Pst.\nMerken: Ada: wusste sofort 1889',
    'Hallo Ada.',
  ]);
  mod.offer(ev({ what: 'Anna schätzt 2800 Meter.', facts: { spieler: ['Anna', 'Ada'] } }));
  await sleep(40);
  assert.deepEqual(said, ['Autsch, Anna.'], 'the memory line is not spoken');
  assert.match(llm.requests[0].system, /Merken:/);
  assert.match(llm.requests[0].user, /- Anna: Titel „Bowlingkönigin“/);
  assert.match(llm.requests[0].user, /- Ada: trägt Hut: Piratenhut/);
  assert.doesNotMatch(llm.requests[0].user, /- Gast:/, 'only the players of the moment');
  assert.deepEqual(
    mod
      .involved(ev({ what: 'Alle raten, Gastgeber Anna zögert.' }), [
        { id: 'x', name: 'Al', gear: [] },
        { id: 'y', name: 'Gast', gear: [] },
        { id: 'z', name: 'Anna', gear: [] },
      ])
      .map((p) => p.name),
    ['Anna'],
    'whole names only',
  );
  assert.equal(svc.memory.notes(anna.id).length, 1, '"Anna", not "Ann…"-something else');
  assert.match(
    svc.memory.notes(anna.id)[0],
    /Schätzomat: lag beim Mount Everest 6000 Meter daneben$/,
  );
  assert.deepEqual(svc.memory.notes(ada.id), []);
  mod.speakingUntil = 0;
  mod.offer(ev({ what: 'Gast schätzt.' }));
  await sleep(40);
  assert.deepEqual(svc.memory.notes('guest1'), [], 'guests are forgotten with the lobby');
  mod.speakingUntil = 0;
  mod.offer(ev({ what: 'Ada schätzt.', hidden: ['1889'] }));
  await sleep(40);
  assert.deepEqual(svc.memory.notes(ada.id), [], 'a note with the secret is dropped');
  mod.speakingUntil = 0;
  mod.offer(ev({ what: 'Anna ist dran.' }));
  await sleep(40);
  assert.match(
    llm.requests[3].user,
    /Gemerkt:\n {2}- .*Mount Everest/,
    'the note comes back in the next prompt',
  );
});

test('moderator: MODERATOR_MEMORY=0 → no notes asked for, none kept', async () => {
  const { llm, svc, mod, anna } = memorySetup(['Na.\nMerken: Anna: irgendwas'], {
    MODERATOR_MEMORY: '0',
  });
  mod.offer(ev({ what: 'Anna schätzt.' }));
  await sleep(40);
  assert.doesNotMatch(llm.requests[0].system, /Merken:/);
  assert.deepEqual(svc.memory.notes(anna.id), []);
});

test('moderator: a profile picture is described once per version and then known', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-look-'));
  try {
    const file = path.join(dir, 'a.png');
    await sharp({ create: { width: 128, height: 128, channels: 4, background: '#ff8800' } })
      .png()
      .toFile(file);
    const { llm, svc, store, mod, ada, players } = memorySetup([
      'Eins.',
      'Orangefarbenes Quadrat statt Selfie.',
      'Zwei.',
      'Drei.',
    ]);
    players[0].picture = { file, v: 7 };
    mod.offer(ev({ what: 'Ada schätzt.' }));
    await sleep(60);
    const look = llm.requests.find((r) => r.user === 'Beschreibe das Profilbild.');
    assert.ok(look?.image, 'the picture went to the model');
    assert.deepEqual(store.profile(ada.id)!.moderatorLook, {
      v: 7,
      text: 'Orangefarbenes Quadrat statt Selfie.',
    });
    assert.ok(
      svc.admin({ game: (x) => x, vip: (x) => x }).recent.some((r) => r.kind === 'look' && r.image),
    );
    mod.speakingUntil = 0;
    mod.offer(ev({ what: 'Ada schätzt wieder.' }));
    await sleep(60);
    assert.match(llm.requests.at(-1)!.user, /Profilbild: Orangefarbenes Quadrat statt Selfie\./);
    assert.equal(
      llm.requests.filter((r) => r.user === 'Beschreibe das Profilbild.').length,
      1,
      'described once',
    );
    players[0].picture = { file, v: 8 };
    mod.speakingUntil = 0;
    mod.offer(ev({ what: 'Ada hat ein neues Bild.' }));
    await sleep(60);
    assert.doesNotMatch(
      llm.requests.find((r) => /neues Bild/.test(r.user))!.user,
      /Profilbild:/,
      'an old description is not used for a new picture',
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('moderator: MODERATOR_PICTURES=0 → profile pictures are never sent', async () => {
  const { llm, mod, players } = memorySetup(['Eins.'], { MODERATOR_PICTURES: '0' });
  players[0].picture = { file: '/nonexistent.png', v: 1 };
  mod.offer(ev({ what: 'Ada schätzt.' }));
  await sleep(60);
  assert.equal(llm.requests.length, 1);
  assert.ok(!llm.requests[0].image);
});

// ------------------------------------------------------------------ end to end (mock provider)

let srv: TestServer;
before(async () => {
  srv = await startServer({
    env: { MODERATOR_PROVIDER: 'mock', MODERATOR_MOCK_REPLY: 'Mock {n}: {kind}' },
    prepare(tmp) {
      const c = path.join(tmp, 'content', 'kritzeln');
      fs.mkdirSync(c, { recursive: true });
      fs.writeFileSync(
        path.join(c, 't.txt'),
        '@titel: Test-Wörter\nKaktus\nGiraffe | Giraffen\nBanane\n',
      );
    },
  });
});
after(() => srv?.stop());

test(
  'e2e: settings in the lobby, test comment, Kritzeln turn end',
  { timeout: 60_000 },
  async () => {
    const { host, phones, by } = await setupTable(srv, ['Ada', 'Bob', 'Cem']);
    // an empty change just sends the room again (setupTable consumed the earlier ones)
    host.send({ t: 'moderator', prefs: {} });
    const room = await host.wait((m) => m.t === 'room' && m.moderator);
    assert.equal(room.moderator.prefs.mood, 'zynisch');
    assert.equal(room.moderator.voices, null, 'no OpenAI key: no voices');
    assert.equal(room.moderator.speech, 'off', 'no OpenAI key: subtitles only');
    assert.ok(room.moderator.moods.some((m) => m.id === 'sport' && m.name === 'Sportreporter'));
    host.send({ t: 'moderator', prefs: { mood: 'sport', talk: 3, style: 'Nennt alle Champion' } });
    const upd = await host.wait((m) => m.t === 'room' && m.moderator?.prefs.mood === 'sport');
    assert.equal(upd.moderator.prefs.style, 'Nennt alle Champion');
    host.send({ t: 'moderatorTest' });
    const say = await host.wait((m) => m.t === 'mod', 5000, 'test comment');
    assert.match(say.text, /^Mock \d+: test$/);
    assert.equal(say.mood, 'sport');
    assert.equal(say.audio, undefined);
    assert.ok(!say.browser, 'the browser voice is opt-in');
    // phones never get comments
    assert.ok(!phones[0].ws.msgs.some((m) => m.t === 'mod'));

    const schema = await schemaOf(host, 'draw');
    const sets = schema
      .find((f) => f.key === 'sets')
      .options.filter((o) => o.label.includes('Test-Wörter'))
      .map((o) => o.value);
    host.send({
      t: 'start',
      gameId: 'draw',
      settings: { rounds: 1, drawTime: 60, choices: 3, hints: 0, sets },
    });
    await host.game('intro');
    host.send({ t: 'next' });
    const t1 = await host.game('turn', (d) => d.phase === 'choose');
    const drawer = by(t1.drawer);
    const dv = await drawer.ws.game('turn', (d) => d.role === 'drawer' && d.choices);
    drawer.ws.send({ t: 'game', a: 'choose', key: dv.choices[0].key });
    await host.game('turn', (d) => d.phase === 'draw');
    drawer.ws.send({
      t: 'game',
      a: 'draw',
      ops: [
        { t: 'l', c: 1, s: 2, g: 1, p: [10, 10, 60, 60] },
        { t: 'l', c: 1, s: 2, g: 1, p: [60, 10, 10, 60] },
        { t: 'l', c: 2, s: 2, g: 1, p: [30, 30, 90, 40] },
        { t: 'l', c: 3, s: 2, g: 1, p: [5, 5, 100, 100] },
      ],
    });
    await host.event((e) => e.e === 'ops');
    // "Weiter" ends the turn → the moderator comments on the finished picture
    host.send({ t: 'next' });
    await host.game('end');
    const end = await host.wait(
      (m) => m.t === 'mod' && m.text.endsWith('turnEnd'),
      8000,
      'turn end comment',
    );
    assert.ok(end.text);
    // the admin page sees it
    const o = (await adminReq(srv, 'GET', '/api/admin/overview')).json;
    assert.equal(o.moderator.enabled, true);
    assert.ok(o.moderator.today.said >= 2);
    assert.ok(
      o.moderator.recent.some(
        (r) => r.kind === 'turnEnd' && r.game === 'draw' && r.image && r.outcome === 'said',
      ),
    );
    assert.ok(o.moderator.games.some((g) => g.game === 'draw' && g.name === 'Kritzeln'));
    const check = await adminReq(srv, 'POST', '/api/admin/moderator/check');
    assert.equal(check.status, 200);
    assert.equal(check.json.ok, true);
    assert.match(check.json.text, /^Mock \d+/);
    host.send({ t: 'abort' });
    for (const ph of phones) ph.ws.close();
    host.close();
  },
);

test('e2e: switched off → silent', { timeout: 30_000 }, async () => {
  const { host, phones } = await setupTable(srv, ['Eve', 'Fin']);
  host.send({ t: 'moderator', prefs: { on: false } });
  await host.wait((m) => m.t === 'room' && m.moderator?.prefs.on === false);
  host.send({ t: 'moderatorTest' });
  await sleep(500);
  assert.ok(!host.msgs.some((m) => m.t === 'mod'));
  host.send({ t: 'moderator', prefs: { on: true } });
  for (const ph of phones) ph.ws.close();
  host.close();
});

test(
  "e2e: the lobby owner changes the moderator from the phone remote, other VIPs can't",
  { timeout: 30_000 },
  async () => {
    const { host, phones, room } = await setupTable(srv, ['Gil', 'Hal']);
    const [gil] = phones;
    // the lobby owner logs in on a phone with its VIP profile (the remote)
    const owner = await hostCookie(srv);
    const cookie = await newDevice(srv, room.code);
    assert.equal(
      (
        await req('POST', `${srv.P}/api/profile/vip`, {
          cookie,
          body: { id: owner.id, pin: '1357' },
        })
      ).status,
      200,
    );
    const phone = new Client(`ws://127.0.0.1:${srv.PP}/ws`, cookie);
    await phone.opened;
    const r = await phone.wait(
      (m) => m.t === 'room' && m.vip?.moderator,
      3000,
      "moderator on the owner's phone",
    );
    assert.ok(r.vip.moderator.moods.length > 0);
    // another VIP gets the remote, but not the owner's moderator settings
    assert.equal((await setVip(srv, gil.pid, '2468')).status, 200);
    const gr = await gil.ws.wait((m) => m.t === 'room' && m.vip, 3000, 'vip room');
    assert.equal(gr.vip.moderator, undefined);
    gil.ws.send({ t: 'vip', cmd: { t: 'moderator', prefs: { mood: 'chaos' } } });
    gil.ws.send({ t: 'vip', cmd: { t: 'moderatorTest' } });
    await sleep(300);
    assert.ok(
      !host.msgs.some((m) => m.t === 'room' && m.moderator?.prefs.mood === 'chaos'),
      'not the owner: ignored',
    );
    assert.ok(!host.msgs.some((m) => m.t === 'mod'), 'not the owner: no test comment');

    // the owner's phone: everything the TV modal can change, also while a game runs
    host.send({ t: 'start', gameId: 'quiz', settings: { rounds: 1, answerTime: 10 } });
    await host.view('intro');
    phone.send({
      t: 'vip',
      cmd: {
        t: 'moderator',
        prefs: { mood: 'freundlich', talk: 1, style: 'Reimt immer', subtitles: false },
      },
    });
    const upd = await host.wait(
      (m) => m.t === 'room' && m.moderator?.prefs.mood === 'freundlich',
      3000,
      'prefs from the phone',
    );
    assert.deepEqual(
      [upd.moderator.prefs.talk, upd.moderator.prefs.style, upd.moderator.prefs.subtitles],
      [1, 'Reimt immer', false],
    );
    assert.equal(upd.phase, 'game');
    await phone.wait(
      (m) => m.t === 'room' && m.vip?.moderator?.prefs.mood === 'freundlich',
      3000,
      'phone sees its change',
    );
    phone.send({ t: 'vip', cmd: { t: 'moderatorTest' } });
    const say = await host.wait(
      (m) => m.t === 'mod' && /: test$/.test(m.text),
      5000,
      'test comment from the phone',
    );
    assert.equal(say.mood, 'freundlich');

    phone.send({
      t: 'vip',
      cmd: { t: 'moderator', prefs: { mood: 'zynisch', talk: 2, style: '', subtitles: true } },
    });
    await host.wait(
      (m) => m.t === 'room' && m.moderator?.prefs.mood === 'zynisch',
      3000,
      'restored',
    );
    host.send({ t: 'abort' });
    phone.close();
    for (const ph of phones) ph.ws.close();
    host.close();
  },
);

test(
  'e2e: lobby small talk every MODERATOR_LOBBY_SECONDS, not while a game runs or when switched off',
  { timeout: 60_000 },
  async () => {
    const lobbySrv = await startServer({
      env: {
        MODERATOR_PROVIDER: 'mock',
        MODERATOR_MOCK_REPLY: 'Mock {n}: {kind}',
        MODERATOR_LOBBY_SECONDS: '1',
      },
    });
    try {
      const { host } = await setupTable(lobbySrv, ['Ada', 'Bob']);
      const say = await host.wait(
        (m) => m.t === 'mod' && /lobby$/.test(m.text),
        6000,
        'lobby remark',
      );
      assert.match(say.text, /^Mock \d+: lobby$/);
      host.send({ t: 'moderator', prefs: { on: false } });
      await host.wait((m) => m.t === 'room' && m.moderator?.prefs.on === false);
      await sleep(300);
      const n = host.msgs.filter((m) => m.t === 'mod').length;
      await sleep(2500);
      assert.equal(host.msgs.filter((m) => m.t === 'mod').length, n, 'switched off: silent');
    } finally {
      await lobbySrv.stop();
    }
  },
);
