import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { uiIcons } from '../scripts/ui-icons.ts';
import { UI_ICONS, uiIconFor, splitIcons } from '../shared/ui-icons.ts';
import { DEFAULT_EMOJI_EMOTIONS } from '../server/emotes.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('ui icons: every icon has art, and the committed SVGs are up to date', () => {
  const icons = uiIcons();
  assert.equal(icons.size, Object.keys(UI_ICONS).length);
  for (const [name, svg] of icons) {
    const file = path.join(ROOT, 'public/img/icons', `${name}.svg`);
    assert.ok(fs.existsSync(file), `missing ${name}.svg – run node scripts/ui-icons.ts`);
    assert.equal(
      fs.readFileSync(file, 'utf8'),
      svg,
      `${name}.svg is stale – run node scripts/ui-icons.ts`,
    );
  }
});

test('ui icons: an emoji belongs to one icon only', () => {
  const seen = new Map<string, string>();
  for (const [name, list] of Object.entries(UI_ICONS)) {
    for (const e of list) {
      assert.ok(!seen.has(e), `${e} is listed for ${seen.get(e)} and ${name}`);
      seen.set(e, name);
    }
  }
});

test('ui icons: emoji are found with or without variation selector, others stay emoji', () => {
  assert.equal(uiIconFor('⚠️'), 'warning');
  assert.equal(uiIconFor('⚠'), 'warning');
  assert.equal(uiIconFor('🎙️'), 'studio-mic');
  assert.equal(uiIconFor('👨‍🍳'), 'chef');
  assert.equal(uiIconFor('🦄'), null);
  // emotes go through rawEmojiImg; their faces have no icons, so a reaction is never mistaken for UI
  for (const e of ['😂', '🤣', '😮', '😱', '🤔', '😍', '😭', '😡'])
    assert.ok(e in DEFAULT_EMOJI_EMOTIONS && uiIconFor(e) === null, e);
});

test('ui icons: running text is split around the emoji that have icons', () => {
  assert.deepEqual(splitIcons('🏆 Final'), [{ icon: 'trophy', emoji: '🏆' }, ' Final']);
  assert.deepEqual(splitIcons('⏸ Pause'), [{ icon: 'pause', emoji: '⏸' }, ' Pause']);
  assert.deepEqual(splitIcons('won 🦄!'), ['won 🦄!']);
  assert.deepEqual(splitIcons('a ⚠️ b 🎉'), [
    'a ',
    { icon: 'warning', emoji: '⚠️' },
    ' b ',
    { icon: 'party', emoji: '🎉' },
  ]);
});
