// Pixel-art UI icons (shared/ui-icons.ts lists which emoji each one replaces): 16×16 grids in the UI
// palette, drawn in scripts/ui-icons/*.ts, outlined and compiled to SVGs like the game icons.
//
//   node scripts/ui-icons.ts            writes public/img/icons/<name>.svg
//   node scripts/ui-icons.ts --check    fails if a committed SVG is out of date, missing or orphaned
import fs from 'node:fs';
import path from 'node:path';
import { outline, toSvg, type Grid } from './game-icons.ts';
import { UI_ICONS } from '../shared/ui-icons.ts';
import { CHROME } from './ui-icons/chrome.ts';
import { PLAY } from './ui-icons/play.ts';
import { AWARDS } from './ui-icons/awards.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'public/img/icons');

const ART: Record<string, string[]> = { ...CHROME, ...PLAY, ...AWARDS };

function grid(name: string, rows: string[]): Grid {
  const bad =
    rows.length !== 16
      ? `${rows.length} rows`
      : rows
          .map((r, i) => ([...r].length !== 16 ? `row ${i} has ${[...r].length}` : ''))
          .find(Boolean);
  if (bad) throw new Error(`${name}: needs 16×16 pixels (${bad})`);
  return rows.map((r) => [...r]);
}

export function uiIcons(): Map<string, string> {
  const names = Object.keys(UI_ICONS);
  const missing = names.filter((n) => !ART[n]);
  const extra = Object.keys(ART).filter((n) => !(n in UI_ICONS));
  if (missing.length || extra.length)
    throw new Error(
      `icons without art: ${missing.join(', ') || '–'}; art without an entry in shared/ui-icons.ts: ${extra.join(', ') || '–'}`,
    );
  return new Map(names.map((n) => [n, toSvg(outline(grid(n, ART[n])), n)]));
}

if (import.meta.main) {
  const check = process.argv.includes('--check');
  const icons = uiIcons();
  fs.mkdirSync(OUT, { recursive: true });
  let stale = 0;
  for (const [name, svg] of icons) {
    const file = path.join(OUT, `${name}.svg`);
    if (check) {
      if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== svg) {
        console.error(`stale: ${file}`);
        stale++;
      }
    } else fs.writeFileSync(file, svg);
  }
  for (const f of fs.readdirSync(OUT)) {
    if (icons.has(f.replace(/\.svg$/, ''))) continue;
    if (check) {
      console.error(`orphaned: ${f}`);
      stale++;
    } else fs.rmSync(path.join(OUT, f));
  }
  if (stale) process.exit(1);
  if (!check) console.log(`wrote ${icons.size} icons to ${path.relative(ROOT, OUT)}/`);
}
