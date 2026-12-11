import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSongFile, youtubeId, MusicLibrary } from '../server/music.ts';
import type { Config } from '../server/config.ts';
import { matches, norm } from '../server/games/songs/match.ts';
import { slotCorrect, yearPoints } from '../server/games/songs/index.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('parseSongFile reads songs, sources and errors', () => {
  const s = parseSongFile(
    '@titel: X\n@icon: 📼\nQueen | Bohemian Rhapsody | 1975\nA | B | 1999 | https://youtu.be/dQw4w9WgXcQ | 42\nC | D | 1999 | lied.mp3\nKaputt | | 1990\nE | F | neun\n',
  );
  assert.equal(s.title, 'X');
  assert.equal(s.songs.length, 3);
  assert.deepEqual(s.songs[0], {
    artist: 'Queen',
    title: 'Bohemian Rhapsody',
    year: 1975,
    source: null,
    start: null,
    key: s.songs[0].key,
  });
  assert.equal(s.songs[1].start, 42);
  assert.equal(s.songs[2].source, 'lied.mp3');
  assert.equal(s.errors.length, 2);
  assert.notEqual(s.songs[0].key, s.songs[1].key);
});

test('built-in song lists are valid and unique', () => {
  // only what the song lists need (no custom folder)
  const lib = new MusicLibrary({
    musicDir: path.join(ROOT, 'mounts/music'),
    songsDir: null,
    musicMode: 'auto',
  } as unknown as Config);
  const lists = lib.loadLists();
  assert.ok(lists.length >= 2);
  const all = lists.flatMap((l) => l.songs);
  assert.ok(all.length >= 80);
  for (const l of lists) assert.deepEqual(l.errors, [], l.file);
  const keys = all.map((s) => `${s.artist}|${s.title}`.toLowerCase());
  assert.equal(new Set(keys).size, keys.length, 'no duplicates');
});

test('youtubeId understands links and ids', () => {
  assert.equal(youtubeId('dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(youtubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10'), 'dQw4w9WgXcQ');
  assert.equal(youtubeId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(youtubeId('https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=x'), 'dQw4w9WgXcQ');
  assert.equal(youtubeId('lied.mp3'), null);
  assert.equal(youtubeId(null), null);
});

test('fuzzy title/artist matching', () => {
  assert.ok(matches('bohemian rapsody', 'Bohemian Rhapsody'));
  assert.ok(matches('Satisfaction', "(I Can't Get No) Satisfaction"));
  assert.ok(matches('i cant get no satisfaction', "(I Can't Get No) Satisfaction"));
  assert.ok(matches('Bruno Mars', 'Mark Ronson feat. Bruno Mars', true));
  assert.ok(matches('mark ronson', 'Mark Ronson feat. Bruno Mars', true));
  assert.ok(matches('Beyonce', 'Beyoncé', true));
  assert.ok(matches('Die Ärzte', 'Die Ärzte', true));
  assert.ok(matches('teen spirit', 'Smells Like Teen Spirit') === false, 'too short partial');
  assert.ok(matches('smells like teen', 'Smells Like Teen Spirit'));
  assert.ok(!matches('queen', 'ABBA', true));
  assert.ok(!matches('a', 'ABBA', true));
  assert.ok(!matches('', 'X'));
  assert.equal(norm('The Beatles'), 'beatles');
});

test('timeline slots and year points', () => {
  const tl = [{ year: 1980 }, { year: 1990 }, { year: 2000 }];
  assert.ok(slotCorrect(tl, 0, 1975));
  assert.ok(!slotCorrect(tl, 0, 1985));
  assert.ok(slotCorrect(tl, 1, 1985));
  assert.ok(slotCorrect(tl, 1, 1990), 'same year counts on both sides');
  assert.ok(slotCorrect(tl, 2, 1990));
  assert.ok(slotCorrect(tl, 3, 2010));
  assert.ok(!slotCorrect(tl, 3, 1999));
  assert.ok(slotCorrect([], 0, 1999));
  assert.deepEqual([0, 1, 2, 3, 5, 6].map(yearPoints), [5, 3, 2, 2, 1, 0]);
});
