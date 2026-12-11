# Bombenstimmung – design

Game id `blast` · [Player docs](../../games/bombenstimmung.md) · general module contract:
[Writing a game](../../../server/games/README.md)

A grid arena game in the spirit of the bomb-laying genre. The name, art, maps, items and rules are
our own. Up to **8 players per arena**; with 9–16 players **two arenas run in parallel**, side by
side on the TV. Server-side simulation at 30 ticks per second; the TV draws it, the phones are
game pads. `pausable: false`, `beta: true`, `teams: { min: 2, max: 4, minPerTeam: 1, optional: true }`.

## Files

| File                                                                        |                                                                                                                                                                                                                                    |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`shared/games/blast.ts`](../../../shared/games/blast.ts)                   | **the world and the contract**: constants, tile codes, items and curses, layouts, `buildArena(seed, layout)`, `spiral()` (sudden death), `cross()` (the flame cross), the wire format (`ArenaTick`, rows, flags), views and events |
| [`server/games/blast/arena.ts`](../../../server/games/blast/arena.ts)       | `Arena`: the simulation of **one** arena – plain state + `step(dt, now) → ArenaEvent[]`, no timers, no I/O                                                                                                                         |
| [`server/games/blast/index.ts`](../../../server/games/blast/index.ts)       | `Blast`: one or two arenas, the tick loop, rounds, the split (ladder / shuffle / fixed, teams), grand final, scoring, views, achievements                                                                                          |
| [`server/games/blast/bot.ts`](../../../server/games/blast/bot.ts)           | `botPad()`: the bot – danger map + breadth-first search (used by [`botbrain.ts`](../../../server/botbrain.ts))                                                                                                                     |
| [`client/games/blast/sprites.ts`](../../../client/games/blast/sprites.ts)   | the pixel art (16 px tiles) drawn into canvases: two themes, crates, item icons, bombs, flames, bombers with the player's face                                                                                                     |
| [`client/games/blast/scene.ts`](../../../client/games/blast/scene.ts)       | `BlastStage`: one arena on the TV (PixiJS), players interpolated one tick behind, particles, shake                                                                                                                                 |
| [`client/games/blast/host.ts`](../../../client/games/blast/host.ts)         | TV: intro, the round (one or two stages + rosters, countdown, clock, banners), the break                                                                                                                                           |
| [`client/games/blast/player.ts`](../../../client/games/blast/player.ts)     | phone: the pad (`<pp-joystick>`, bomb + detonator buttons), kit HUD, ping, ⚙ pad settings, emote strip, vibration, ghost pad                                                                                                      |
| [`client/games/blast/fixtures.ts`](../../../client/games/blast/fixtures.ts) | TV preview: intro, small / wide / two arenas, waiting for arena B, the break                                                                                                                                                       |

## Arenas

| Layout   | Size    | Used for                                       |
| -------- | ------- | ---------------------------------------------- |
| `small`  | 19 × 13 | one arena with ≤ 4 players                     |
| `wide`   | 31 × 19 | one arena with 5–8 players (fills the 16:9 TV) |
| `square` | 19 × 19 | two arenas side by side                        |

Pillars on the border and on every tile with both coordinates even; crates on ~70 % of the rest
(`buildArena`, seeded `rng` = mulberry32). The 8 spawns (corners first, then the edge middles) keep
up to 2 free tiles in every direction. Tile index = `y × w + x`; the centre of tile (x, y) is at
(x, y).

The server sends the **tiles themselves**, not the seed: views carry them as a string (one
character per tile, `48 + code`), ticks carry the changed tiles `d: [index, code][]`, and every
`FULL_EVERY` (60) ticks the whole string, so a reconnected TV catches up.

## The simulation (`Arena.step`)

1. **Moving – tile by tile** (`walk`). At rest a player stands in the middle of a tile. The stick
   picks one of 4 directions (dominant axis, dead zone 0.35; a diagonal stick takes the other axis
   when the main one is blocked). A free neighbour becomes the target (`mdir`) and the player walks
   into its middle, whatever the stick does meanwhile – except pushing the other way while still
   less than half way there (turns back), or the target getting blocked (a bomb laid there: back).
   Holding the stick goes on into the next tile without a stop. `pad()` remembers the last stick
   outside the dead zone (`nx/ny`) until the next step, so a flick shorter than a tick still
   moves a tile. Only `mdir` is stored; the from/to tiles follow from the position, so placing a
   player (spawn, tests) needs nothing else. Speed 3.5 + 0.5 per level (max 6). Ghosts float freely
   inside the border.
2. **Bombs** – button A (a rising edge, remembered by `pad()` until the step) drops a bomb on the
   rounded tile, up to `kit.bombs` at a time, fuse 2.5 s. Players standing on it when it is laid
   (`inside`) may walk off; nobody walks onto it. Boots: walking against a bomb kicks it. It slides
   (8 tiles/s) until a wall, crate, bomb or player. Detonator: button B sets off the oldest own
   bomb.
3. **Explosions** – due bombs, and bombs in a burning flame, go off in one queue: `cross()` stops at
   pillars and burns the first crate (all of them with the drill), an item or another bomb (which
   joins the queue: a chain, counted per starting bomb). Flames burn 0.5 s. A burning crate stays
   a crate until its flame is out, then it leaves floor or an item (30 %, weighted, rolled on the
   server).
4. **Items** – picked up by stepping on them. _Mystery_ gives a random curse for 10 s (reversed,
   short flames, leaky = drops bombs by itself, turbo, slow).
5. **Hits** – a player whose tile burns is out (`out()`), unless the bubble pops (then 1.5 s of
   grace). The flame's owner gets the kill (not for themselves or a teammate).
6. **Sudden death** – from `suddenAt` (60 s before the end) the `spiral()` tiles turn into pillars,
   all of them within 55 s, crushing players and removing bombs.
7. **Over** – one side left (a player, or a team: its members who are out win too), or the time is
   up (the survivors share the win), or everybody went out in the same step (they share it).
   Places: 1 + everybody who lasted longer; out in the same step = the same place.

## Two arenas

`Blast` ticks **all arenas in one `ctx.timer` loop** (33 ms, `dt` from the clock), so they never
drift apart. Both start together after a 3 s countdown and share `endsAt` / `suddenAt`, so the
first one never waits long for the other. When all are over → 3 s → the break (9 s, "Weiter" skips
it) → the next round.

- **Split** (`split`): one arena up to 8 players (`auto`: two from 9; `two`: from 4). Random, or
  with teams round-robin over the teams and then alternating, so every team is in both arenas.
- **Between rounds** (`nextGroups`): `ladder` – the last 2 of A ↔ the best 2 of B (1 each when an
  arena has 2 players); `shuffle` (also always with teams); `fixed`.
- **Grand final** (`final`, two arenas, ≥ 2 rounds): the last round puts the best 4 (by total) of
  each arena into one wide arena, for double points. The others get the `watch` view.
- **Scoring**: places 5/3/2/1, +1 per kill, +1 for the top 4 of arena A; ×2 in the final.
- Late joiners (`onJoin` → true) watch, then join the smaller arena (with the ladder: B).
- A phone gone for 10 s during a round: out ("fell asleep").

## The wire

```
phone ── PadState {x, y, b} ──▶ Blast.onPlayer → Arena.pad (stick, A/B edges)
                                 every 33 ms: Arena.step for every arena
TV     ◀── { e: 'tick', t: ArenaTick[] }   every tick (all arenas)
phones ◀── { e: 'tick', …ArenaTick }       every 2nd tick, only their arena (for the bots)
```

`ArenaTick` = `{ a, p: [x×100, y×100, dir, flags][], b: [id, x×100, y×100, range, ms left÷100][],
f: [tile, shape][], d, full? }` – flags: alive, moving, bubble, ghost, curse, gift left, grace. TV
and phones keep separate buffers of changed tiles (`diffHost` / `diffPhone`) because they get
ticks at different rates. Discrete changes (out, pickups, the end of an arena) go out as views.
Host events (`boom`, `out`, `pickup`, `pop`, `gift`, `chain`, `sudden`, `over`) drive sounds and
effects.

There is no prediction: everybody watches the TV, which draws the players one tick behind,
interpolated between the last two ticks.

## TV

One PixiJS `Application` per arena (16 px tiles, scaled up pixelated). The rosters, clock, banners
and labels are DOM around and over the canvases. Arena A is warm sandstone with a gold frame, arena B
cool slate with a silver frame. A bomber is a little body in the profile colour with the profile
face as its head (`faceEl`, painted again once it has loaded); ghosts are transparent and bob.
Every bomber is one sprite sheet (`paintBomber`: front/back × standing, two walking steps, dropping)
cut into frame textures: walking (`F_MOVING`) swings legs and arms 8 steps a second, a new bomb on
a bomber's tile shows the dropping pose for 0.3 s.

**Emotes** go over the heads: the TV app asks the game first (`GameScreen.onEmote`, forwarded by
`screenRouter`); Blast attaches the emote to the bomber or ghost (`BlastStage.attach`, a DOM element
that follows it in the label layer) and returns true, so nothing flies through the screen.
`GameDef.emoteCooldown` (5 s here) makes the room drop faster emotes during the game.

The TV previews: `/preview.html?game=blast` (the `wide` fixture shows two emotes), screenshots with
`scripts/shoot.sh blast`.

## Phone

A landscape pad (`padSession`, `landscapeOnly` – no portrait layout): stick left, 💣 right (as big as the corner allows), the detonator
button only with the item. The HUD shows the arena or round with the team colour, the clock, the
ping (`pingMeter` from [`ping.ts`](../../../client/js/common/ping.ts): a `{t:'ping'}` every second,
the average of 5 s shown every 3 s – reusable for any real-time game), the kit and an active curse.
⚙ opens the pad settings, kept in `localStorage` (`blast.pad`): size S / M / L (`--hud` and `--ctl`
CSS factors; S is the size of the first version, M the default) and left-handed (stick and buttons
swap sides). The pad covers the app's emote bar, so it has its own emote strip (`api.emotes()` /
`api.emote()`) with the 5 s cooldown shown as a shrinking bar. Vibration on explosions within 3
tiles, pickups, kills and being out. As a ghost the bomb button becomes 🎁 (once).

## Bots

`botPad()` builds a danger map (burning tiles + every bomb's cross), runs to the nearest safe tile
when it stands in danger, drops a bomb next to a crate or an opponent only if it still finds a way
out within 6 steps (planning with range 3), and otherwise walks to items, crates or opponents.
`botbrain.ts` keeps the arena from the view and the ticks and sends a pad 10 times a second.

## AI moderator

`ctx.moderate` moments: `round` (the start, the arenas), `chain` (4+ bombs), `standings` (the
break). Low weights: it shouldn't talk over the explosions.

## Tests

[`test/blast.test.ts`](../../../test/blast.test.ts) – map determinism and spawns, the spiral, the
flame cross, tile-by-tile movement (a flick moves one tile, turning back, holding), bombs (walk off, never back on, the cross), crates and
chains, items (bubble, boots, detonator), ghosts and places, teams and time up, sudden death, the
bot surviving its own bombs; over the network: one arena with views, ticks, a bomb, ping/pong and the
emote cooldown, and 10 bots
playing a round in two arenas with the ladder moving them.

## Changes against the plan

- A `small` layout for ≤ 4 players (the wide arena is too big for them).
- Tiles travel as strings and diffs, not as a seed rebuilt on every client.
- No _magnet_ item: button B belongs to the detonator.
- One PixiJS application per arena instead of one shared canvas: the DOM lays them out.
- After the first playtest: tile-by-tile movement instead of free movement with corner sliding; no
  mini map for ghosts; a bigger bomb button, pad sizes and left-handed mode; the ping meter; emotes
  over the heads; the trophy _veteran_ (10 round wins → the arm skin `arms-fusebomb`); a short
  intro with the items as a table.

## Open questions

- **Chromecast**: two WebGL stages at 30 ticks per second on a weak receiver – measure frame times
  with 16 players; fallbacks: 20 Hz, or every second tick to the TV.
- **Two arenas on a small TV**: 19 × 19 tiles per arena are fine at 1080p from the couch; check
  720p.
- **Where to switch to two arenas** (`TWO_FROM` = 9): 5 + 4 may feel quiet compared to one crowded
  arena. Decide after playtests.
