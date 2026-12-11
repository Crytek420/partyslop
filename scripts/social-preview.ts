// docs/partyslop.svg: the feature overview in the README and the repository's social preview
// (1280×640), plus docs/partyslop.png rendered from it (GitHub's social preview takes PNG/JPG only).
//
// Generated, don't edit the SVG by hand: the branding comes from the app itself – the PARTY📺SLOP
// wordmark with the TV buddy of shared/tvbuddy.ts, the English app.tagline from i18n/en.json, the
// count of stable games from server/games/index.ts (beta ones left out, so adding a beta game
// doesn't change the image), the colours of public/css/pixel.css and the fonts of
// @fontsource (embedded). The feature tiles are the TILES list below.
//
//   node scripts/social-preview.ts            writes docs/partyslop.svg and docs/partyslop.png
//   node scripts/social-preview.ts --no-png   only the SVG (no chromium needed)
//   node scripts/social-preview.ts --check    fails if the committed SVG is out of date
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { tvFavicon, tvRects } from '../shared/tvbuddy.ts';
import { enabledGames } from '../server/games/index.ts';

/** The games a release (:latest) offers: beta games don't count until they ship. */
const STABLE_GAMES = enabledGames(false).size;

const ROOT = path.resolve(import.meta.dirname, '..');
export const SVG_FILE = path.join(ROOT, 'docs/partyslop.svg');
const PNG_FILE = path.join(ROOT, 'docs/partyslop.png');

const W = 1280,
  H = 640;

/** The colours of public/css/pixel.css. */
const C = {
  bg: '#1a1033',
  line: '#0d0820',
  panel: '#2e2157',
  text: '#f4f0ff',
  muted: '#a99cd6',
  yellow: '#ffd23f',
  pink: '#ff4f9a',
  cyan: '#3ee0d0',
  orange: '#ff9a3c',
  green: '#6fdc4a',
  purple: '#b36bff',
  red: '#ff4057',
  blue: '#4a8cff',
};
const ACCENTS = ['cyan', 'yellow', 'pink', 'orange', 'green', 'purple', 'red', 'blue'] as const;
type Accent = (typeof ACCENTS)[number];

/** Feature tiles, row by row on a 4×3 grid. Titles fit ~16 characters, subtitles ~20. */
const TILES: { icon: string; title: string; sub: string; accent: Accent }[] = [
  { icon: '📱', title: 'Phones = pads', sub: 'join via QR, no app', accent: 'cyan' },
  { icon: '🎮', title: `${STABLE_GAMES} games`, sub: 'quiz, draw, cards …', accent: 'yellow' },
  { icon: '👾', title: 'Pixel avatars', sub: 'your selfie, 9 moods', accent: 'pink' },
  { icon: '🎩', title: 'Gold & shop', sub: 'win gold, buy hats', accent: 'orange' },
  { icon: '🏆', title: 'Achievements', sub: 'stats for everyone', accent: 'green' },
  { icon: '🎵', title: 'Chiptune', sub: '8-bit music, live', accent: 'purple' },
  { icon: '🎙️', title: 'AI moderator', sub: 'Claude/OpenAI voice', accent: 'red' },
  { icon: '🕹️', title: 'Arcade', sub: 'while you wait', accent: 'blue' },
  { icon: '⭐', title: 'VIP remote', sub: 'TV from your phone', accent: 'yellow' },
  { icon: '👥', title: 'Teams & fans', sub: 'or just watch along', accent: 'cyan' },
  { icon: '💬', title: 'Discord bot', sub: 'posts open lobbies', accent: 'purple' },
  { icon: '🐳', title: 'Self-hosted', sub: 'Docker, arm64 too', accent: 'green' },
];
/** Second half of the tagline, after app.tagline, in cyan. */
const TAGLINE_HL = 'phones are the controllers';

// Grid: 4 tiles of 278×92 with 18px gaps, centred → x = 59 + col × 296, y = 300 + row × 108.
const TILE_X0 = 59,
  TILE_Y0 = 300,
  TILE_DX = 296,
  TILE_DY = 108;

// Wordmark: like .logo/.wordmark in pixel.css – PressStart (every glyph 1em wide) with
// letter-spacing .05em, text-shadow 4px pink + 8px line, the 16×16 favicon TV between the words.
const FONT = 96;
const SPACING = Math.round(FONT * 0.05);
const TV_SCALE = 8; // 16 art pixels × 8 = 128px ≈ 1.35em, whole pixels stay sharp
const TV = 16 * TV_SCALE;
const GAP = Math.round(FONT * 0.12);
/** Width of a word: every glyph 1em plus letter-spacing, minus the trailing spacing. */
const wordW = (s: string) => s.length * (FONT + SPACING) - SPACING;
const BASELINE = 196;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function fontFace(family: string, pkg: string, file: string): string {
  const b64 = fs
    .readFileSync(path.join(ROOT, 'node_modules/@fontsource', pkg, 'files', file))
    .toString('base64');
  return `    @font-face { font-family: '${family}'; src: url(data:font/woff2;base64,${b64}) format('woff2'); }`;
}

function wordmark(): string {
  const total = wordW('PARTY') + GAP + TV + GAP + wordW('SLOP');
  const x0 = Math.round((W - total) / 2);
  const tvX = x0 + wordW('PARTY') + GAP;
  const slopX = tvX + TV + GAP;
  // vertically: the TV's middle a bit above the letters' middle (margin-top: -.25em in pixel.css)
  const capTop = BASELINE - (FONT * 7) / 8;
  const tvY = Math.round(capTop + (FONT * 7) / 8 / 2 - TV / 2 - FONT * 0.12);
  const word = (s: string, x: number) =>
    [
      `    <text class="wm wm-line" x="${x + 8}" y="${BASELINE + 8}">${s}</text>`,
      `    <text class="wm wm-pink" x="${x + 4}" y="${BASELINE + 4}">${s}</text>`,
      `    <text class="wm" x="${x}" y="${BASELINE}">${s}</text>`,
    ].join('\n');
  return [
    `  <g id="wordmark" role="img" aria-label="PARTYSLOP">`,
    word('PARTY', x0),
    `    <g transform="translate(${tvX} ${tvY}) scale(${TV_SCALE})" shape-rendering="crispEdges">${tvRects(tvFavicon())}</g>`,
    word('SLOP', slopX),
    `  </g>`,
  ].join('\n');
}

function tile(t: (typeof TILES)[number], i: number): string {
  const x = TILE_X0 + (i % 4) * TILE_DX,
    y = TILE_Y0 + Math.floor(i / 4) * TILE_DY;
  return [
    `    <g class="tile" transform="translate(${x} ${y})"> <!-- ${esc(t.title)} -->`,
    `      <use href="#tile-frame" class="accent-${t.accent}"/>`,
    `      <text class="icon" x="40" y="58">${t.icon}</text>`,
    `      <text class="tile-title" x="70" y="42">${esc(t.title)}</text>`,
    `      <text class="tile-sub" x="70" y="70">${esc(t.sub)}</text>`,
    `    </g>`,
  ].join('\n');
}

export function socialPreviewSvg(): string {
  const en = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n/en.json'), 'utf8'));
  const accents = ACCENTS.map((k) => `      .accent-${k} { color: ${C[k]}; }`).join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <!--
    PARTYSLOP – feature overview, also the repository's social preview (${W}×${H}).
    GENERATED by scripts/social-preview.ts – edit that script, then run: node scripts/social-preview.ts
  -->
  <defs>
    <style>
      .bg { fill: ${C.bg}; }
      .star { fill: ${C.muted}; opacity: .35; }
      .wm { font: ${FONT}px 'PressStart', monospace; fill: ${C.yellow}; letter-spacing: ${SPACING}px; }
      .wm-pink { fill: ${C.pink}; }
      .wm-line { fill: ${C.line}; }
      .tagline { font: 34px 'VT323', monospace; fill: ${C.text}; }
      .tagline .hl { fill: ${C.cyan}; }
      .frame-fill { fill: ${C.panel}; }
      .frame-edge { fill: ${C.line}; }
      .icon { font: 34px 'Noto Color Emoji', 'Apple Color Emoji', 'Segoe UI Emoji', sans-serif; text-anchor: middle; }
      .tile-title { font: 14px 'PressStart', monospace; fill: ${C.text}; }
      .tile-sub { font: 23px 'VT323', monospace; fill: ${C.muted}; }
${accents}
    </style>

    <!-- pixel panel: dark outline with cut corners, accent bar on the left (currentColor) -->
    <g id="tile-frame">
      <path class="frame-edge" d="M4 0H274V4H278V88H274V92H4V88H0V4H4Z"/>
      <rect class="frame-fill" x="4" y="4" width="270" height="84"/>
      <rect x="4" y="4" width="8" height="84" fill="currentColor"/>
      <rect x="12" y="4" width="262" height="4" fill="currentColor" opacity=".35"/>
    </g>

    <pattern id="stars" width="160" height="160" patternUnits="userSpaceOnUse">
      <rect class="star" x="12" y="20" width="4" height="4"/>
      <rect class="star" x="96" y="52" width="4" height="4"/>
      <rect class="star" x="56" y="116" width="4" height="4"/>
      <rect class="star" x="140" y="140" width="4" height="4"/>
    </pattern>
  </defs>

  <rect class="bg" width="${W}" height="${H}"/>
  <rect fill="url(#stars)" width="${W}" height="${H}"/>

  <!-- PARTY📺SLOP wordmark (client/js/common/brand.ts), TV buddy from shared/tvbuddy.ts -->
${wordmark()}
  <text class="tagline" x="${W / 2}" y="262" text-anchor="middle">${esc(en.app.tagline)} · <tspan class="hl">${esc(TAGLINE_HL)}</tspan></text>

  <!-- feature tiles -->
  <g id="tiles">
${TILES.map(tile).join('\n')}
  </g>

  <!-- embedded fonts (base64 woff2, latin subset, SIL OFL) -->
  <style>
${fontFace('PressStart', 'press-start-2p', 'press-start-2p-latin-400-normal.woff2')}
${fontFace('VT323', 'vt323', 'vt323-latin-400-normal.woff2')}
  </style>
</svg>
`;
}

if (import.meta.main) {
  const svg = socialPreviewSvg();
  const rel = (f: string) => path.relative(ROOT, f);
  if (process.argv.includes('--check')) {
    if (fs.readFileSync(SVG_FILE, 'utf8') !== svg) {
      console.error(`stale: ${rel(SVG_FILE)} (run node scripts/social-preview.ts)`);
      process.exit(1);
    }
  } else {
    fs.writeFileSync(SVG_FILE, svg);
    console.log(`wrote ${rel(SVG_FILE)}`);
    if (!process.argv.includes('--no-png')) {
      const bin =
        process.env.CHROMIUM ??
        ['chromium', 'chromium-browser', 'google-chrome'].find((b) => {
          try {
            execFileSync('which', [b], { stdio: 'ignore' });
            return true;
          } catch {
            return false;
          }
        });
      if (!bin) {
        console.error('no chromium found (set CHROMIUM=…, or pass --no-png)');
        process.exit(1);
      }
      execFileSync(
        bin,
        [
          '--headless',
          '--hide-scrollbars',
          `--window-size=${W},${H}`,
          `--screenshot=${PNG_FILE}`,
          `file://${SVG_FILE}`,
        ],
        { stdio: 'ignore' },
      );
      console.log(`wrote ${rel(PNG_FILE)} – upload it under Settings → General → Social preview`);
    }
  }
}
