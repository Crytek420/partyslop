# Writing a game

A game consists of three parts:

```
server/games/<id>/index.js        game logic (authoritative, runs on the server)
server/games/<id>/i18n/de.json    texts: name, tagline, settings.*, ach.*, stats.*, …
public/games/<id>/host.js         renders the TV screen
public/games/<id>/player.js       renders the phone controller
```

Register the server module in `server/games/index.js`. That's it: the lobby, settings form,
podium (with poses + crown), stats screen, achievements and emotes are provided by the core.

## Server module

```js
export default {
  id: 'drawing',
  icon: '🎨',               // emoji, rendered as pixel art
  minPlayers: 3,
  maxPlayers: 12,
  achievements: [{ id: 'liked_by_all', icon: '❤️' }],  // texts in i18n: ach.<id>.name/desc
  stats: ['likes'],         // keys of profile.stats.games.<id> shown in the profile (i18n: stats.<key>)

  // Settings shown in the lobby. Types: number {min,max,step,default,unit}, multi {options,default},
  // select {options,default}, info {text,warn} (display only). deps = { config, music, i18n, … }
  async settingsSchema({ config }) {
    return [{ key: 'rounds', type: 'number', min: 1, max: 10, step: 1, default: 3 }];
  },

  create(ctx, settings) {
    return {
      start() {},                 // called once after creation
      onPlayer(pid, msg) {},      // msg = whatever the phone sent with api.send({...})
      onHost(msg) {},             // {a:'next'} when the host presses "Weiter"
      onJoin(pid) { return true; },  // late joiner; return false → spectator
      onLeave(pid) {},
      dispose() {},
    };
  },
};
```

### `ctx` API

| | |
|-|-|
| `ctx.host(data)` | Set the current host view (sent to all host screens, re-sent on reconnect) |
| `ctx.player(pid, data)` / `ctx.allPlayers(pid => data)` | Set the view of one/all players |
| `ctx.hostEvent(data)` | Fire-and-forget event to the host (sounds etc.) |
| `ctx.timer(ms, fn)` | Timer that is cleared automatically when the game ends; returns a cancel function |
| `ctx.participants()` / `ctx.onlineParticipants()` / `ctx.isOnline(pid)` | Players |
| `ctx.profile(pid)` | `{id, name, color, avatar}` |
| `ctx.unlock(pid, achId)` | Unlock an achievement (shows toasts on TV + phone) |
| `ctx.stat(pid, key, n=1)` | Increment a persistent per-game stat |
| `ctx.data()` / `ctx.save()` | Persistent per-game storage (e.g. recently used prompts) |
| `ctx.finish([{ id, score, rank?, label? }])` | End the game → podium, stats, core achievements. Optional `rank` (e.g. elimination order) and `label` ("1.200 Chips") |
| `ctx.music` | Song library (Song Quiz) |
| `ctx.getStat(pid, key)` | Read a per-game stat |
| `ctx.t(key, params)` | Server-side translation |

Views are plain JSON. Give each view a `key` that changes whenever the screen should be rebuilt
(e.g. `q3`), and keep it the same for updates of the same screen.

## Frontend modules

Both `host.js` and `player.js` export `mount(root, api)` returning `{ update(data), destroy() }`
(host: optionally `onEvent(data)`). `update` is called with every new view.

Useful parts of `api`: `send(msg)` (player → `onPlayer`, host → use `api.game(msg)`),
`player(pid)`, `t`, `fmt`, `points`, `serverNow()` (for timers), `audio` (host: chiptune engine
with `playMusic('tension')`, `setIntensity(0..1)`, `ding()`, `fanfare()` …), `avatarEl`,
`faceEl`, `emojiImg`, `crownEl`, `vibrate` (phone). `avatarEl(p, { hd: 4, head: 'mystery' })` draws a higher-res
head (for real faces) or a question-mark head (see `public/games/whoami`).

Styling: the shared pixel CSS (`.panel`, `.btn`, `.chip`, `.card`, pixel fonts) is always loaded.
Add game CSS by injecting a `<link>` (see `public/games/quiz/host.js`).

### Using a rendering engine (e.g. PixiJS)

The core deliberately uses plain DOM + small canvases: most party-game screens are text and UI.
For action-heavy games (many moving sprites, particles, physics), a game module can bring its
own engine: add it as a dependency, serve it as a static file and `import` it only inside that
game's `host.js`. The rest of the app stays dependency-free.
