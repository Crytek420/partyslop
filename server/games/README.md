# Writing a game

A game consists of four parts:

```
shared/games/<id>.ts              the contract: views, events and messages (types only)
server/games/<id>/index.ts        game logic (authoritative, runs on the server)
server/games/<id>/i18n/de.json    texts: name, tagline, settings.*, ach.*, stats.*, …
client/games/<id>/host.ts         renders the TV screen
client/games/<id>/player.ts       renders the phone controller
client/games/<id>/fixtures.ts     sample TV screens for the preview (optional, recommended)
public/games/<id>/<id>.css        styles (optional)
server/games/<id>/bot.ts          the bot player, GameDef.bot (optional, recommended)
scripts/game-icons/<id>.ts        the pixel-art icon → public/img/games/<id>.svg
docs/games/<page>.md              the player docs
```

There is no list to register in: `server/games/index.ts` picks up every `server/games/<id>/`
folder (the folder name must equal the `id`), and `order` in the `GameDef` sets its place in the
game selection (gaps of 10, so pick a free number in between). That's it: the lobby, settings form,
podium (with poses + crown), stats screen, achievements and emotes are provided by the core.

### Keep a new game in its own files

Several games are often developed in parallel branches. Everything a game needs is a field of its
`GameDef` or a file in its own folders, so two game branches never edit the same file:

| What                                                  | Where                                                                        |
| ----------------------------------------------------- | ---------------------------------------------------------------------------- |
| place in the game selection                           | `order`                                                                      |
| bot player (demo mode, lobby bots, `scripts/bots.ts`) | `bot(kit)` in `server/games/<id>/bot.ts` (see `BotKit` in `server/types.ts`) |
| 60-second demo on the join page                       | `demo: { …short settings }`                                                  |
| AI moderator: how chatty, what the game is            | `moderator: { talk, about }`                                                 |
| TV preview                                            | `client/games/<id>/fixtures.ts`                                              |
| pixel-art icon                                        | `scripts/game-icons/<id>.ts`, then `node scripts/game-icons.ts`              |
| beta                                                  | `beta: true` – new games start in beta                                       |

Don't add the game to shared lists: the README's games table and the "N games" in
`docs/partyslop.svg` only count released games, and `STABLE` in `test/channels.test.ts` only
changes when a game leaves beta – those edits belong in that later change.

## The contract

Everything the server sends to the screens and back is described once, in
`shared/games/<id>.ts`. Server and browser both import it, so a renamed field is a build error
on both sides.

```ts
export type DrawingHostView =
  | { screen: 'intro'; key: string; endsAt: number; rounds: number }
  | { screen: 'vote'; key: string; drawings: { pid: string; likes: number }[] };

export type DrawingPlayerView =
  | { screen: 'intro'; key: string }
  | { screen: 'vote'; key: string; voted: boolean };

export type DrawingTypes = {
  host: DrawingHostView; // ctx.host(…)
  player: DrawingPlayerView; // ctx.player(…) / ctx.allPlayers(…)
  hostEvent: { e: 'liked'; pid: string }; // ctx.hostEvent(…)
  playerMsg: { a: 'like'; pid: string }; // what the phone sends (onPlayer)
  // optional: audience, playerEvent, hostMsg
};
```

Views are plain JSON. Give each view a `screen` and a `key` that changes whenever the screen
should be rebuilt (e.g. `q3`), and keep it the same for updates of the same screen.

## Server module

```ts
import { RoundGame } from '../base.ts';
import type { GameDef } from '../../types.ts';
import type { DrawingTypes } from '../../../shared/games/drawing.ts';

interface DrawingSettings {
  rounds: number;
}

class Drawing extends RoundGame<DrawingTypes, DrawingSettings> {
  override start() {
    this.ctx.host({
      screen: 'intro',
      key: 'intro',
      endsAt: Date.now() + 10_000,
      rounds: this.s.rounds,
    });
  }

  onPlayer(pid: string, msg: DrawingTypes['playerMsg']) {
    // msg comes from a phone: check every field before using it
  }
}

const drawing: GameDef<DrawingSettings, DrawingTypes> = {
  id: 'drawing',
  icon: '🎨', // emoji, rendered as pixel art
  minPlayers: 3,
  maxPlayers: 12,
  achievements: [{ id: 'liked_by_all', icon: '❤️' }], // texts in i18n: ach.<id>.name/desc
  // a crude name: { id, icon, nsfw: true } – SFW lobbies show ach.<id>.sfwName/sfwDesc (else ★-masked)
  stats: ['likes'], // keys of profile.stats.games.<id> shown in the profile (i18n: stats.<key>)

  // Settings shown in the lobby. Types: number {min,max,step,default,unit}, multi {options,default},
  // select {options,default}, bool {default}, info {text,warn} (display only).
  async settingsSchema({ config }) {
    return [{ key: 'rounds', type: 'number', min: 1, max: 10, step: 1, default: 3 }];
  },

  create(ctx, settings) {
    return new Drawing(ctx, settings);
  },
};
export default drawing;
```

A game instance (`GameInstance` in `server/types.ts`) has `start()` and optionally
`onPlayer(pid, msg)`, `onHost(msg)` (`{ a: 'next' }` when the host presses "Weiter"),
`onAudience(pid, msg)`, `onJoin(pid)` (late joiner; return false → spectator), `onLeave(pid)`,
`onReconnect(pid)` and `dispose()`. `RoundGame` (`games/base.ts`) adds one pending step at a time
(`after(ms, fn)`, skipped by "Weiter"), scores and tie-aware standings.

The server runs its TypeScript directly (Node type stripping): only syntax that can simply be
erased – no `enum`, `namespace` or constructor parameter properties.

### `ctx` API (`GameCtx<DrawingTypes>`)

|                                                                                   |                                                                                                                                                                                                                                                                                                                                                         |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ctx.host(data)`                                                                  | Set the current host view (sent to all host screens, re-sent on reconnect)                                                                                                                                                                                                                                                                              |
| `ctx.player(pid, data)` / `ctx.allPlayers(pid => data)`                           | Set the view of one/all players                                                                                                                                                                                                                                                                                                                         |
| `ctx.audience(data)`                                                              | Set the view of watching phones (`audience: true` in the game definition)                                                                                                                                                                                                                                                                               |
| `ctx.hostEvent(data)`                                                             | Fire-and-forget event to the host (sounds etc.)                                                                                                                                                                                                                                                                                                         |
| `ctx.playerEvent(pid, data)` / `ctx.broadcastEvent(data)`                         | Fire-and-forget events to phones                                                                                                                                                                                                                                                                                                                        |
| `ctx.timer(ms, fn)`                                                               | Timer that is cleared automatically when the game ends; returns a cancel function                                                                                                                                                                                                                                                                       |
| `ctx.participants()` / `ctx.onlineParticipants()` / `ctx.isOnline(pid)`           | Players                                                                                                                                                                                                                                                                                                                                                 |
| `ctx.teams()` / `ctx.teamOf(pid)`                                                 | Teams (`teams: { min, max }` in the game definition; with `optional: true` the lobby chooses free-for-all or teams, and in free-for-all `teams()` is `[]` / `teamOf()` is `null`)                                                                                                                                                                       |
| `ctx.profile(pid)`                                                                | The public profile (name, color, avatar …)                                                                                                                                                                                                                                                                                                              |
| `ctx.unlock(pid, achId)`                                                          | Unlock an achievement (shows toasts on TV + phone)                                                                                                                                                                                                                                                                                                      |
| `ctx.stat(pid, key, n=1)` / `ctx.getStat(pid, key)`                               | Persistent per-game stats                                                                                                                                                                                                                                                                                                                               |
| `ctx.data()` / `ctx.save()`                                                       | Persistent per-game storage, shared by all lobbies                                                                                                                                                                                                                                                                                                      |
| `ctx.content(ns?)`                                                                | Content tracking of the hosting VIP: pass it to `pickFresh` (unused content first) and call `.markUsed(keys)` at the end – a new cycle starts once everything was used (admin page shows progress)                                                                                                                                                      |
| `ctx.moderate({ kind, what, facts?, secrets?, hidden?, weight, image?, stale? })` | Offer a moment to the AI moderator (no-op without API key): `what` in plain German, player **names** in `facts`, the still-secret solution in `secrets` (never said – also filtered from the answer), `weight` 0…1 (1 = always, queued if it is talking), `image` a lazy PNG, `stale` → stay silent once the moment has passed. See `server/moderator/` |
| `this.pname(pid)` / `this.modStandings(round, rounds, deltas?)`                   | `RoundGame` helpers: a player's name for `facts`, and a low-weight comment on the standings between rounds. Don't comment while players need to listen or talk (song playing, explaining) – comment before or after.                                                                                                                                    |
| `ctx.finish([{ id, score, rank?, label? }])`                                      | End the game → podium, stats, core achievements. Optional `rank` (e.g. elimination order) and `label` ("1.200 Chips")                                                                                                                                                                                                                                   |
| `ctx.music`                                                                       | Song library (Song Quiz)                                                                                                                                                                                                                                                                                                                                |
| `ctx.t(key, params)`                                                              | Server-side translation                                                                                                                                                                                                                                                                                                                                 |

## Frontend modules

Both `host.ts` and `player.ts` export `mount(root, api)` and return `{ update(data), onEvent?(e),
destroy?() }`; `update` is called with every new view. `screenRouter` (`/js/common/ui.js`) does
the usual work: one function per screen, rebuilt when the key changes.

```ts
import { h } from '/js/common/dom.js';
import { useCss, screenRouter } from '/js/common/ui.js';
import type { GamePart } from '/shared/protocol.js';
import type { HostApi } from '/js/common/api.js';
import type { DrawingHostView, DrawingTypes } from '/shared/games/drawing.js';

type Api = HostApi<DrawingTypes>;
type Ev = GamePart<DrawingTypes, 'hostEvent'>;
type View = DrawingHostView;
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/drawing/drawing.css');

export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, Ev>(root, api, { intro, vote });
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  root.append(h('h1', api.t('drawing.name')));
  return {};
}
```

Browser imports use the URLs the files are served at (`/js/common/dom.js`, `/shared/items.js`,
`.js` endings); `client/tsconfig.json` maps them to the TypeScript sources.

Useful parts of `api` (`client/js/common/api.ts`): `send(msg)` (phone → `onPlayer`; host:
`api.game(msg)` → `onHost`), `player(pid)`, `t`, `fmt`, `points`, `serverNow()` (for timers),
`audio` (host: chiptune engine with `playMusic('tension')`, `setIntensity(0..1)`, `ding()`,
`fanfare()` …), `avatarEl`, `faceEl`, `emojiImg`, `crownEl`, `vibrate` (phone), `audience`
(phone: watching instead of playing). `avatarEl(p, { hd: 4, head: 'mystery' })` draws a
higher-res head (for real faces) or a question-mark head (see `client/games/whoami`).

Styling: the shared pixel CSS (`.panel`, `.btn`, `.chip`, `.card`, pixel fonts) is always loaded.
Game CSS lives in `public/games/<id>/` and is loaded with `useCss(…)`.

### Emotes on the TV

Players' emotes pop up on the TV only in empty space: never over texts, pictures, canvases,
buttons or small painted boxes (rows, cards, chips, bars) – the TV finds those on its own. Big
things drawn with CSS that it can't tell from a background (a board, a figure, a panel that fills
up later) must be named: `screenRouter(…, { keepOut: '.xy-board, .xy-feed' })`, or
`emoteKeepOut()` returning the elements. Check a screen with `&emotes=1` in the preview
(`/preview.html?game=<id>&emotes=1`) or the demo (`/demo.html?game=<id>&emotes=1`): red is kept
free, yellow shows where a burst of emotes would land. `onEmote(pid, emote)` returning true shows
an emote in the game itself instead (Bombenstimmung: over the player).

### TV preview & screenshots (`fixtures.ts`)

Working on a TV layout doesn't need a running game: `client/games/<id>/fixtures.ts` exports
`fixtures: Fixtures<XTypes>` – named host views built for any number of fake players (typed
against the contract, so they break the build instead of silently going stale). The preview finds
the file on its own (the server lists the games that have one at `/preview/games.json`). Then:

- `/preview.html` lists every fixture; `/preview.html?game=<id>&fixture=<name>&players=8`
  renders one, exactly as on the TV (reload after a change – `npm run dev` recompiles).
- `scripts/shoot.sh <id> --players 3,8 --size 16:9,4:3` screenshots every fixture into
  `shots/<id>/` and fails on page errors (see `scripts/shoot.ts --help`).

A fixture may return several views, applied in order – for screens that animate from the
previous state (see `showdown` in `client/games/poker/fixtures.ts`), plus `events` to fire.
Cover the states that stress the layout: min/max players, long texts, everybody out/all-in.

### Using a rendering engine (e.g. PixiJS)

The core deliberately uses plain DOM + small canvases: most party-game screens are text and UI.
For action-heavy games (many moving sprites, particles, physics), a game module can bring its
own engine: add it as a dependency, serve it as a static file and `import` it only inside that
game's `host.ts`. The rest of the app stays dependency-free.

Bowling does this with PixiJS: `pixi.js` is a dependency, `server/app.ts` serves its ESM bundle at
`/vendor/pixi.mjs` (the `VENDOR` map – only listed files, nothing else from `node_modules`), and
`client/tsconfig.json` maps that URL to the package's types. `client/games/bowling/scene.ts` renders
at 480×270 and scales up pixelated (`image-rendering: pixelated`), which keeps the pixel look.

### What a game needs from the phones

`needs: ['motion']` in the game definition (Bowling) tells the lobby that the phones must deliver
motion sensors. Every phone probes them after connecting (`client/js/common/motion.ts`) and reports
`{ t: 'caps', motion }`; `RoomPlayer.motion` carries it to the TV, which marks players whose phone
can't play while that game is selected. The game itself should still offer a fallback.

### Beta

`beta: true` in the definition keeps a new game out of release images (`:latest`): it is only
offered in the beta channel (`:beta`, dev checkouts) or with `BETA_GAMES=1`, with a **BETA** badge
in the game selection. Remove the flag once the game is ready. See
[docs/development.md](../../docs/development.md#beta-games).

### Pause

The host can pause any game unless its definition says `pausable: false` (real-time games:
music, physics, live movement). While paused, every `ctx.timer` (and so `after`) stands still,
player and host game messages are dropped, and the screens show a pause screen. On resume the room
moves every timestamp whose key ends in `At` (`endsAt`, `turnEndsAt`, `startedAt` …) in the game
object and in the sent views by the paused time and sends the views again – so keep deadlines as
absolute `Date.now()` timestamps under such names and schedule with `ctx.timer`/`after`, never
with `setTimeout`.

### Phone as a game pad (`/js/common/controller/`)

For action games the phone can be a game pad (Schnappschuss Spektakel uses it). The building blocks
are native custom elements (shadow DOM, Pointer Events) that work on their own:

|                 |                                                                                                                                                                                                                                                             |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<pp-joystick>` | thumb stick: appears where the thumb lands (`mode="fixed"`: stays in the middle), value x/y in −1 … 1 with a dead zone, `stick` events                                                                                                                      |
| `<pp-button>`   | action button around a native `<button>`: `press` on pointer down (no click delay), `cooldown(ms)` shows a ring that fills up again, `denied` while it runs                                                                                                 |
| `<pp-tilt>`     | tilt of the phone from gravity (DeviceMotion), relative to how it was held at the start (`calibrate()`, double tap); iOS gets a permission button, phones without sensors a native vertical `<input type="range">`; `setMarks()` shows targets on the gauge |

`new Controller({ send, stick, tilt, buttons })` collects them into one `PadState`
(`shared/controller.ts`: `{ x, y, p, b }`) and sends it as `{ a: 'pad', … }`: at most every 50 ms
when something changed, at once when a button changes, once a second as a heartbeat. Desktops play
with the keyboard (WASD/arrows, Q/E, Space). On the server `cleanPad(msg)` checks it.
`padSession(el)` keeps the screen on (Wake Lock) and, on the first touch, asks for full screen in
landscape (Fullscreen + Screen Orientation API) – all optional.

### Sideways only

A phone screen made for landscape (a game pad, or the same board as on the TV) calls
`landscapeOnly(root)` ([`client/js/common/landscape.ts`](../../client/js/common/landscape.ts)) and
calls the function it returns in `destroy()`. A touch device held upright then sees nothing of the
game but a full-screen "turn your phone" gate (with a "full screen & sideways" button where the
browser can lock the orientation) – **don't build a portrait layout for such a screen**. Desktop
browsers never see the gate. While it is active the player shell drops its width limit, slims the
header and moves the emote bar to the right. Pass `landscape: true` to `playerIntro()` so the
intro tells the players beforehand. Used by Pärchenjagd (board), Bombenstimmung and Schnappschuss
Spektakel (pads).
