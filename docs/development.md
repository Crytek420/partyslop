# Development

Everything is TypeScript (strict). Node ≥ 24 runs the server's `.ts` files directly (type
stripping – no compile step for the server); the browser code is compiled with plain `tsc` (no
bundler) to ES modules in `dist/web`. The only additions for TypeScript are three dev
dependencies: `typescript`, `@types/node`, `@types/ws`.

## Running without Docker

### Prerequisites

|                                            |                                                                                                                                              |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| **Node.js ≥ 24** (with npm)                | required – the server relies on Node's TypeScript type stripping                                                                             |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | optional, for [Song Quiz](games/song-quiz.md) downloads (on the `PATH`, or `YTDLP_PATH=/path/to/yt-dlp`); without it use `MUSIC_MODE=stream` |
| Chrome / Chromium                          | optional, for debugging the browser code from VS Code                                                                                        |

### Start

```bash
git clone https://github.com/teasit/partyslop.git
cd partyslop
npm install
npm run dev
```

`npm run dev` ([`scripts/dev.ts`](../scripts/dev.ts)) compiles the browser code on every change
(`tsc --watch` → `dist/web`) and runs the server with `node --watch` (restarts on changes).
`npm run dev -- --inspect` adds the Node debugger on port 9229.

Then:

1. Open the admin page <http://localhost:8081> and create a VIP (name + PIN).
2. Open `http://<your-lan-ip>:8080` → **HOSTEN** → your VIP → the TV screen of a new lobby. The QR
   code uses the address the TV page was opened with, so open it via the LAN IP (not `localhost`)
   when real phones should join, or set `PUBLIC_URL`.
3. Join with phones on the same Wi-Fi, or with simulated players:
   `node scripts/bots.ts <CODE> 5` (code = the TV's address `/host/ABCDE`).

For a production-like run without the watchers: `npm run build && npm start`.

### Folders

Outside Docker the server uses folders in the repository instead of the container mounts – the
[`mounts/`](../mounts/) examples work out of the box:

| Container mount               | Local default                       | Variable        |
| ----------------------------- | ----------------------------------- | --------------- |
| `/data`                       | `data/`                             | `DATA_DIR`      |
| `/questions`                  | `mounts/questions/`                 | `QUESTIONS_DIR` |
| `/emotes`                     | `mounts/emotes/`                    | `EMOTES_DIR`    |
| `/music`                      | `mounts/music/`                     | `MUSIC_DIR`     |
| `/drawings`                   | `mounts/drawings/`                  | `DRAWINGS_DIR`  |
| `/songs`                      | `mounts/songs/`                     | `SONGS_DIR`     |
| `/figures`                    | `mounts/figures/`                   | `FIGURES_DIR`   |
| `/content`                    | `mounts/content/`                   | `CONTENT_DIR`   |
| `/config/youtube-cookies.txt` | `mounts/config/youtube-cookies.txt` | `YTDLP_COOKIES` |

Paths are relative to the working directory (start the server from the repository root).
`data/`, `dist/`, `mounts/music/` and `mounts/drawings/` are gitignored.

### Configuration

There is no `.env` file: set [environment variables](configuration.md) in the
shell, e.g.

```bash
HTTPS_PORT=8443 GAME_LANG=de ANTHROPIC_API_KEY=sk-ant-… npm run dev
```

`HTTPS_PORT` is needed to test the microphone ([Karaoke](games/karaoke.md)) and motion sensors
([Bowling](games/bowling.md), [Schnappschuss Spektakel](games/schnappschuss-spektakel.md)) on real
phones – the self-signed certificate is created in `data/tls`.

### Without Node on the host

- **Dev container:** open the folder in VS Code and run **Dev Containers: Reopen in Container**
  ([`.devcontainer/`](../.devcontainer/), Node 24, runs `npm ci`).
- **Plain Docker:**
  `docker run --rm -it -v "$PWD":/app -w /app -p 8080:8080 -p 8081:8081 node:24-slim sh -c "npm install && npm run dev"`

## VS Code & debugging

With the dev container or a local Node 24 ([`.vscode/launch.json`](../.vscode/launch.json)):

- **F5 → "Server"**: the server with breakpoints in `server/` and `shared/` (restarts on changes,
  the browser code is compiled in the background).
- **"TV (Chrome)" / "Phone (Chrome)"**: Chrome with breakpoints in `client/` (source maps).
- **"Server + TV"**: both at once. **"Bots"**: simulated players. **"Tests: all"** /
  **"Tests: current file"**.

Editor features come from VS Code's own TypeScript (the TypeScript 7 package that builds the
project ships no language server for the editor).

### Formatting

Run `npm ci`, trust the workspace, and install the recommended Prettier VS Code extension. VS Code
formats JavaScript, TypeScript, CSS, HTML, JSON and JSONC files on save using the project's pinned
Prettier version and configuration. Agents use the same commands:

```bash
npm run format -- path/to/file.ts path/to/file.css
npm run format:check -- path/to/file.ts path/to/file.css
```

Formatting rewrites whole files. Apply it only to files you change and review the diff, especially
when a file contains unrelated work. Existing files are adopted gradually; pull requests check
formatting only for changed files in these languages, not the entire repository.
Generated files, runtime data, and mounts are ignored by Prettier.

## Build, type check, tests

```bash
npm run build        # type-check everything, compile the browser code
npm run typecheck    # type-check only
npm test             # build + unit tests + end-to-end tests (real server, simulated phones)
node --test test/poker.test.ts   # one test file
```

**Which checks for which change:** the full `npm test` takes ~5 min (e2e, one after another).
While iterating, run what the change can break – `npm run typecheck`, the game's own tests, and for
TV layouts `scripts/shoot.sh <id>` – and the full suite once before pushing.

Server code uses only TypeScript syntax that can simply be erased (no `enum`, `namespace` or
constructor parameter properties – `erasableSyntaxOnly` enforces it). Server and test imports end
in `.ts`; browser imports use the URLs they are served at (`/js/common/dom.js`,
`/shared/items.js`), which `client/tsconfig.json` maps to the sources.

### TV layouts without playing

`/preview.html` renders a game's TV screens from sample data (`client/games/<id>/fixtures.ts`) for
any number of fake players – no lobby, bots or timers. `scripts/shoot.sh poker --players 3,8
--size 16:9,4:3` takes screenshots of all of them into `shots/` (needs Docker: Playwright image,
`node_modules` cached in a volume per lockfile, ~20 s for 32 shots) and fails on page errors.
Details in [Writing a game](../server/games/README.md#tv-preview--screenshots-fixturests).

### Content

`node scripts/check-content.ts` checks the built-in content of all games (parse errors, number of
entries per game and set, duplicates); `-v` lists every set, `-s` also warns about similar
questions. The formats are described in [Content files](shares/content.md).

## Project layout

```
server/            Node.js server (no framework): HTTP, WebSockets (ws), JSON store
  types.ts         stored data, services (deps) and the game module contract (GameDef, GameCtx)
  room.ts          room / game orchestration, teams, audience, VIP, achievements, results
  rooms.ts         all lobbies (owned by the VIP that opened them), idle detection, admin actions
  arcade.ts        arcade minigames: best scores and hidden achievements (games run in client/js/player/arcade/)
  admin.ts         the admin page's HTTP API (admin port, LAN only)
  content.ts       loader for the *.txt content files (shared by all games)
  text.ts          cleaning, profanity filter and forgiving matching of typed answers
  cards.ts         decks, hands and cheat tracking for card games
  geo.ts           pixel maps (Natural Earth) and distances for Kartenraten
  wikiimg.ts       cached Wikipedia pictures (faces, photos)
  botbrain.ts      bot players (scripts/bots.ts, demo mode); newer games bring theirs (GameDef.bot)
  discord/         optional Discord bot, see docs/discord-bot.md
  moderator/       optional AI moderator, see docs/ai-moderator.md
  games/base.ts    base class for round based games (timers, scores)
  games/<id>/      server side of each game (+ i18n/<lang>.json)
shared/            code and types for server and browser
  protocol.ts      every websocket message, view and profile (types only)
  games/<id>.ts    the views, events and messages of each game (+ small rule helpers the phone shares)
  items.ts         shop items and avatar constants
  draw-core.ts     drawing operations (Kritzeln)
client/            browser code (compiled to dist/web, served as /js/… and /games/…)
  js/common/       pixel renderer (avatars, crown, emoji), chiptune engine, websocket, i18n,
                   ui.ts (screens, timers, intros, standings), api.ts (what game screens get),
                   drawing pad, cards (hands, piles, touch drag & drop), text input, settings form
  js/host/         host screen: lobby, podium, stats
  js/player/       start page (HOST / JOIN, host login), phone app: auth, profiles, selfies (common/sticker-editor.ts), emote bar
  js/admin/        admin page: lobbies, Discord bot, profiles, version
  js/preview/      TV preview (/preview.html): game screens from fixtures, fake players
  games/<id>/      host.ts + player.ts of each game (+ fixtures.ts: sample TV screens)
public/            static files: HTML, CSS (incl. games/<id>/*.css), images
types/             declarations for the untyped bits of packages (qrcode)
content/<lang>/    built-in content per language: questions/, songs/, figures/ and one folder per game
mounts/            examples of every share (also the local defaults, see above)
i18n/              core translations
test/              node:test unit + e2e tests
scripts/           bots.ts (simulated players), dev.ts (npm run dev), shoot.ts/.sh (TV screenshots),
                   check-content.ts (content checks), avatars.ts (contact sheet of avatars wearing items)
docs/              this documentation
```

## Adding a game

See [Writing a game](../server/games/README.md) for the module contract, and the design docs of
the existing games (linked from each [game page](../README.md#games)) for worked examples. Ideas
for future games are collected in [`IDEAS.md`](../IDEAS.md).

## Translations

The language is server-wide: `GAME_LANG=<lang>` (default `de`, currently `de` and `en`).

**UI strings**

- Core strings: `i18n/<lang>.json` (`_locale` drives number formatting and speech, `_language`
  is the language's own name, `bots` the bot texts, `items` the shop item names)
- Per game: `server/games/<id>/i18n/<lang>.json`
- A missing file or key falls back to German, key by key.

**Content** (questions, words, figures, songs, …) lives in `content/<lang>/<kind>/` – e.g.
`content/en/questions/`, `content/en/wortverbot/`. There is no fallback to German content: a game
with no content files for the selected language is greyed out in the lobby, shows a "not
translated yet" note and cannot be started. Custom content from the mounts (`/questions`,
`/content/<game>`, …) counts for every language. Check new files with
`GAME_LANG=<lang> npm run check-content`.

Translating a game: copy the German folder, adapt the items to the target culture (don't
translate 1:1 what only makes sense in Germany), and run the check.

## CI / Docker image

[`.github/workflows/docker.yml`](../.github/workflows/docker.yml) runs the type check and the tests
on every push/PR and publishes a multi-arch image (amd64 + arm64, so it runs on a Raspberry Pi/NAS)
to GHCR:

| Trigger                    | Tags                                                       | Channel                                     |
| -------------------------- | ---------------------------------------------------------- | ------------------------------------------- |
| every commit to `main`     | `:beta`, `:sha-<commit>`                                   | `RELEASE_CHANNEL=beta`: beta games included |
| a release (release-please) | `:latest`, `:<version>` (e.g. `0.1.0`), `:<major>.<minor>` | `RELEASE_CHANNEL=stable`: beta games hidden |

`:latest` only ever moves with a release.

## Beta games

A game with `beta: true` in its `GameDef` (`server/games/<id>/index.ts`) is only offered in the
beta channel (`:beta` image, dev checkouts) or with `BETA_GAMES=1`, and gets a **BETA** badge in
the game selection (TV lobby and VIP remote). Its texts and achievements stay registered in every
channel (`allGames` in [`server/games/index.ts`](../server/games/index.ts)), so earned titles and
items don't disappear; only the picker, demo mode and everything else that uses `deps.games`
leave it out. New games start with the flag. When a game is ready, remove the flag and add its id
to `STABLE` in `test/channels.test.ts` – it ships with the next release.

## Commits & releases

Commits on `main` follow [Conventional Commits](https://www.conventionalcommits.org/), with the
game or area as scope:

```
feat(bowling): training mode with target per throw
fix(lobby): keep the game tiles' gap on 4:3
docs: split the README
chore(deps): bump sharp
```

- `feat` → minor version, `fix` / `perf` → patch, `feat!:` or a `BREAKING CHANGE:` footer →
  breaking (minor while below 1.0). Only `feat`, `fix`, `perf` and `revert` show up in the
  changelog; `docs`, `refactor`, `test`, `build`, `ci`, `chore`, `style` don't trigger a release.
- PRs are squash-merged, so the **PR title** is what counts: the _PR title_ workflow checks it.
  Commits pushed straight to `main` need the format too – nothing enforces it there.

[release-please](https://github.com/googleapis/release-please) (config:
[`release-please-config.json`](../release-please-config.json), current version:
[`.release-please-manifest.json`](../.release-please-manifest.json)) keeps a release PR open that
collects every `feat`/`fix` since the last release, with the next version, `CHANGELOG.md` and the
`package.json` version. Merging it tags `vX.Y.Z`, publishes the GitHub release and builds
`:latest`. To force a version, add a `Release-As: 1.0.0` footer to a commit.

## Social preview

[`docs/partyslop.svg`](partyslop.svg) is the feature overview in the README and the repository's
social preview (1280×640). It is generated by [`scripts/social-preview.ts`](../scripts/social-preview.ts)
from the app's own branding: the PARTY📺SLOP wordmark with the TV buddy (`shared/tvbuddy.ts`), the
English `app.tagline`, the game count from `server/games/index.ts`, the `pixel.css` colours and the
embedded fonts. The feature tiles are the `TILES` list in the script – edit that, never the SVG.
A test fails when the committed SVG is stale (e.g. after adding a game).

GitHub's social preview only accepts PNG/JPG, so the script also renders
[`docs/partyslop.png`](partyslop.png) with headless Chromium; upload it under
_Settings → General → Social preview_:

```bash
node scripts/social-preview.ts            # SVG + PNG (set CHROMIUM=… if it isn't on PATH)
node scripts/social-preview.ts --no-png   # SVG only
node scripts/social-preview.ts --check    # fails if the SVG is out of date
```
