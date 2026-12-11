import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  parseNumber,
  parseQuestionFile,
  loadSets,
  pickQuestions,
} from '../server/games/quiz/questions.ts';
import quiz, { scoreRound } from '../server/games/quiz/index.ts';
import { builtinDir, isUntranslated } from '../server/content.ts';
import { isPrivateIp, hostAllowed, cleanName, parseCookies } from '../server/util.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('games without content in the selected language count as untranslated', () => {
  const de = { questionsDir: null } as any;
  assert.equal(builtinDir('questions', 'de'), path.join(ROOT, 'content', 'de', 'questions'));
  assert.equal(isUntranslated(quiz, de), false, 'German has built-in questions');
  const xx = { contentDirs: (c: any) => [builtinDir('questions', 'xx'), c.questionsDir] };
  assert.equal(isUntranslated(xx, de), true, 'no content for an unknown language');
  assert.equal(
    isUntranslated(xx, { questionsDir: path.join(ROOT, 'mounts', 'questions') } as any),
    false,
    'custom content counts for every language',
  );
  assert.equal(isUntranslated({}, de), false, 'games without content are always available');
});

test('parseNumber handles German and plain formats', () => {
  const cases = {
    '3': 3,
    '3,5': 3.5,
    '161.5': 161.5,
    '1.000': 1000,
    '1.000.000': 1e6,
    '1 000': 1000,
    '1.000,5': 1000.5,
    '-2': -2,
    '−7': -7,
    '0.125': 0.125,
    '9,58': 9.58,
    ',5': 0.5,
    '2200000': 2200000,
    "1'000": 1000,
    '+4': 4,
  };
  for (const [s, v] of Object.entries(cases)) assert.equal(parseNumber(s), v, s);
  for (const bad of ['', 'abc', '1,2,3', '1e5', '--1', '12a'])
    assert.ok(Number.isNaN(parseNumber(bad)), bad);
});

test('parseQuestionFile marks year questions (shown without thousands separator)', () => {
  const qs = parseQuestionFile(
    [
      'In welchem Jahr fiel die Berliner Mauer? | 1989',
      'In which year did Apollo 11 land? | 1969 | | info',
      'Wie viele Liter Bier pro Jahr? | 88 | Liter',
      'Wie viele Menschen sterben pro Jahr? | 1000000',
      'Wie hoch ist die Zugspitze? | 2962',
    ].join('\n'),
  ).questions;
  assert.deepEqual(
    qs.map((q) => !!q.year),
    [true, true, false, false, false],
  );
});

test('parseQuestionFile reads meta, questions and reports errors', () => {
  const txt =
    '﻿# Kommentar\n@titel: Test\n@icon: 🐘\n\nWie viele? | 3 | Stück | Info\nOhne Einheit | 1.000\nKaputt\nFalsch | abc\n';
  const s = parseQuestionFile(txt, 'fallback');
  assert.equal(s.title, 'Test');
  assert.equal(s.icon, '🐘');
  assert.equal(s.questions.length, 2);
  assert.deepEqual(s.questions[0], { q: 'Wie viele?', a: 3, unit: 'Stück', info: 'Info' });
  assert.equal(s.questions[1].a, 1000);
  assert.equal(s.errors.length, 2);
  assert.equal(s.errors[0].line, 7);
  assert.equal(parseQuestionFile('A | 1').title, 'Fragen');
});

test('all built-in question files parse without errors', () => {
  const sets = loadSets(path.join(ROOT, 'content/de/questions'), null);
  assert.ok(sets.length >= 6);
  for (const s of sets) {
    assert.deepEqual(s.errors, [], s.file);
    assert.ok(s.questions.length >= 10, `${s.title} has enough questions`);
    for (const q of s.questions) assert.ok(Number.isFinite(q.a));
  }
  const texts = sets.flatMap((s) => s.questions.map((q) => q.q));
  assert.equal(new Set(texts).size, texts.length, 'no duplicate questions');
});

test('custom questions are loaded and marked custom', () => {
  const sets = loadSets(
    path.join(ROOT, 'content/de/questions'),
    path.join(ROOT, 'mounts', 'questions'),
  );
  const custom = sets.filter((s) => s.custom);
  assert.ok(custom.length >= 1);
  assert.ok(custom[0].id.startsWith('custom/'));
  // custom sets are sorted after built-in sets
  assert.ok(sets.findIndex((s) => s.custom) > sets.findLastIndex((s) => !s.custom));
});

test('pickQuestions prefers questions not asked recently', () => {
  const sets = [
    {
      title: 'S',
      icon: 'x',
      questions: [
        { q: 'a', a: 1 },
        { q: 'b', a: 2 },
        { q: 'c', a: 3 },
      ],
    },
  ];
  const first = pickQuestions(sets, 2, []);
  assert.equal(first.length, 2);
  const recent = first.map((q) => q.key);
  const second = pickQuestions(sets, 2, recent);
  assert.ok(!recent.includes(second[0].key), 'fresh question comes first');
  assert.equal(pickQuestions(sets, 10, []).length, 3, 'capped by pool size');
});

test('scoreRound: closest wins, ties share, exact bonus, second place', () => {
  const g = scoreRound(100, [
    { pid: 'a', value: 100, at: 3000 },
    { pid: 'b', value: 90, at: 1000 },
    { pid: 'c', value: 110, at: 2000 },
    { pid: 'd', value: 5000, at: 500 },
  ]);
  const by = Object.fromEntries(g.map((x) => [x.pid, x]));
  assert.equal(g[0].pid, 'a');
  assert.equal(by.a.points, 5); // 3 + 2 exact
  assert.equal(by.a.exact, true);
  assert.equal(by.b.place, 2);
  assert.equal(by.c.place, 2);
  assert.equal(by.b.points, 1);
  assert.equal(by.c.points, 1);
  assert.equal(by.d.points, 0);
  assert.equal(by.d.wayOff, true);
  assert.equal(by.b.wayOff, false);

  const two = scoreRound(10, [
    { pid: 'a', value: 12, at: 0 },
    { pid: 'b', value: 7, at: 0 },
  ]);
  assert.equal(two.find((x) => x.pid === 'a')!.points, 3);
  assert.equal(
    two.find((x) => x.pid === 'b')!.points,
    0,
    'no second-place points with only 2 answers',
  );

  const close = scoreRound(1000, [{ pid: 'a', value: 1005, at: 0 }]);
  assert.equal(close[0].closeCall, true);
  assert.equal(close[0].exact, false);

  const dec = scoreRound(9.58, [{ pid: 'a', value: 9.58, at: 0 }]);
  assert.equal(dec[0].exact, true);
  assert.deepEqual(scoreRound(5, []), []);
});

test('private IP detection and host allow-list', () => {
  for (const ip of [
    '127.0.0.1',
    '::1',
    '10.1.2.3',
    '172.16.0.1',
    '172.31.255.1',
    '192.168.178.20',
    '::ffff:192.168.1.5',
    'fd00::1',
    'fe80::1',
    '100.64.0.1',
  ]) {
    assert.ok(isPrivateIp(ip), ip);
  }
  for (const ip of ['8.8.8.8', '172.32.0.1', '::ffff:1.2.3.4', '2001:db8::1', '193.168.1.1'])
    assert.ok(!isPrivateIp(ip), ip);
  assert.ok(hostAllowed('8.8.8.8', ['any']));
  assert.ok(!hostAllowed('8.8.8.8', ['private']));
  assert.ok(hostAllowed('203.0.113.7', ['private', '203.0.113.0/24']));
  assert.ok(!hostAllowed('203.0.114.7', ['203.0.113.0/24']));
  assert.ok(hostAllowed('5.5.5.5', ['5.5.5.5']));
});

test('cleanName and parseCookies', () => {
  assert.equal(cleanName('  <b>Max</b>  Mustermann der Große '), 'bMax/b Musterman');
  assert.equal(cleanName('\u0000\u0007'), '');
  assert.deepEqual(parseCookies('a=1; pp_token=abc%3D; x'), { a: '1', pp_token: 'abc=' });
});

test('problem reports: prefilled GitHub issues per category, markdown is escaped', async () => {
  const { issueUrl } = await import('../server/report.ts');
  const ui = new URL(
    issueUrl('https://github.com/a/b', 'ui', 'Lobby', { lines: [['Gerät', 'X']] }),
  );
  assert.equal(ui.searchParams.get('title'), '[Darstellung] Lobby');
  assert.equal(ui.searchParams.get('labels'), 'darstellung');
  const bug = new URL(issueUrl('https://github.com/a/b', 'bug', 'Quiz', { lines: [] }));
  assert.ok((bug.searchParams.get('body') || '').includes('### Was hätte passieren sollen?'));
  const u = new URL(
    issueUrl('https://github.com/a/b', 'content', 'Quiz', {
      set: 'Set *1*',
      lines: [
        ['Frage', 'Was ist <b>2</b>?'],
        ['Leer', ''],
        ['Antwort', 4],
      ],
    }),
  );
  assert.equal(u.pathname, '/a/b/issues/new');
  assert.equal(u.searchParams.get('title'), '[Inhalt] Quiz: Was ist <b>2</b>?');
  assert.equal(u.searchParams.get('labels'), 'inhalt');
  const body = u.searchParams.get('body') || '';
  assert.ok(body.includes('**Set:** Set \\*1\\*'));
  assert.ok(body.includes('**Frage:** Was ist \\<b\\>2\\</b\\>?'));
  assert.ok(!body.includes('**Leer:**'), 'empty lines are left out');
  assert.ok(body.includes('**Antwort:** 4'));
});

test('pickFresh remembers whether an entry comes from a custom set (also when picked again)', async () => {
  const { pickFresh } = await import('../server/content.ts');
  const picked = pickFresh<{ q: string }>(
    [
      { title: 'Mitgeliefert', icon: 'x', custom: false, items: [{ q: 'a' }] },
      { title: 'Eigenes', icon: 'y', custom: true, items: [{ q: 'b' }] },
    ],
    10,
  );
  assert.equal(picked.find((p) => p.q === 'a')!.setCustom, false);
  assert.equal(picked.find((p) => p.q === 'b')!.setCustom, true);
  // reshuffled into a set without metadata (Wortverbot does that): origin is kept
  const again = pickFresh<{ q: string }>([{ title: '', icon: '', items: picked }], 10);
  assert.equal(again.find((p) => p.q === 'b')!.setCustom, true);
  assert.equal(again.find((p) => p.q === 'b')!.setTitle, 'Eigenes');
});
