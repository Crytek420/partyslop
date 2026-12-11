import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  parseFigureFile,
  loadFigureSets,
  matchesFigure,
  nameMask,
  maskView,
  answerVariants,
} from '../server/games/whoami/figures.ts';
import { pointsFor, speedBonus } from '../server/games/whoami/index.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('figure file parsing', () => {
  const r = parseFigureFile(`@titel: Test
@icon: 🧪
= Angela Merkel
auch: Angie, Mutti
wiki: de:Angela Merkel
ausschnitt: 0.5 0.1 0.6
- Hinweis eins
- Hinweis zwei
= Nur ein Hinweis
- zu wenig
= Ohne
foo: bar
- a
- b
`);
  assert.equal(r.title, 'Test');
  assert.equal(r.figures.length, 2);
  assert.deepEqual(r.figures[0].aliases, ['Angie', 'Mutti']);
  assert.equal(r.figures[0].wiki, 'de:Angela Merkel');
  assert.deepEqual(r.figures[0].crop, [0.5, 0.1, 0.6]);
  assert.equal(r.errors.length, 2, 'too few hints + unknown field');
});

test('built-in figures are valid', () => {
  const sets = loadFigureSets(path.join(ROOT, 'content/de/figures'), null);
  assert.ok(sets.length >= 6);
  const names = new Set();
  for (const s of sets) {
    assert.deepEqual(s.errors, [], s.file);
    for (const f of s.figures) {
      assert.ok(f.hints.length >= 4, f.name);
      assert.ok(!names.has(f.name), `duplicate ${f.name}`);
      names.add(f.name);
      // a hint must never contain the full name
      for (const h of f.hints)
        assert.ok(!h.toLowerCase().includes(f.name.toLowerCase()), `${f.name}: "${h}"`);
      assert.ok(matchesFigure(f.name, f), f.name);
    }
  }
  assert.ok(names.size >= 60);
});

test('answer matching is forgiving but not too forgiving', () => {
  const merkel = { name: 'Angela Merkel', aliases: ['Angie'] };
  for (const ok of [
    'Angela Merkel',
    'angela merkl',
    'Merkel',
    'ANGIE',
    'Angela Dorothea Merkel',
    'die Merkel',
  ])
    assert.ok(matchesFigure(ok, merkel), ok);
  for (const no of ['Angela', 'Helmut Kohl', 'Merkur', 'a', ''])
    assert.ok(!matchesFigure(no, merkel), no);
  const mlk = { name: 'Martin Luther King', aliases: ['MLK'], surname: false };
  assert.ok(matchesFigure('Martin Luther King', mlk));
  assert.ok(matchesFigure('mlk', mlk));
  assert.ok(!matchesFigure('Martin Luther', mlk), 'the reformer is someone else');
  assert.ok(!matchesFigure('King', mlk));
  const bond = { name: 'James Bond', aliases: ['Bond', '007'] };
  assert.ok(matchesFigure('007', bond));
  assert.ok(!matchesFigure('008', bond), 'short answers must match exactly');
  assert.deepEqual(
    answerVariants({ name: 'Johnny Depp', aliases: [] }),
    ['johnny depp'],
    'short surnames are not added automatically',
  );
});

test('name mask shows the initials and hides the rest', () => {
  const { chars, hidden } = nameMask('Angela Merkel');
  assert.equal(hidden.length, 10);
  assert.deepEqual(maskView(chars, new Set(hidden)).join(','), 'A,,,,,, ,M,,,,,');
  const e = nameMask('Elizabeth II.');
  assert.deepEqual(maskView(e.chars, new Set(e.hidden)), [
    'E',
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    ' ',
    'I',
    null,
    '.',
  ]);
  assert.deepEqual(nameMask('Asterix').hidden.length, 6);
});

test('points go down with every hint', () => {
  assert.equal(pointsFor(1, 5), 6);
  assert.equal(pointsFor(5, 5), 2);
  assert.equal(pointsFor(6, 5), 1);
  assert.deepEqual([0, 1, 2, 3].map(speedBonus), [3, 2, 1, 0]);
});
