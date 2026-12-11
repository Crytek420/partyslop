# Hordenalarm – design

Game id `horde` · [Player docs](../../games/hordenalarm.md) · general module contract:
[Writing a game](../../../server/games/README.md)

A co-op top-down wave shooter: everybody on **one shared arena** on the TV (no split screen), seen
from a slanted view, with their own avatar. The map is bigger than the screen: the camera follows the
middle of the players. The phones are twin-stick pads. The name,
art, maps, weapons and rules are our own. Server-side simulation at 30 ticks per second.
`pausable: false`, `beta: true`, no teams (all co-op), 1–8 players.

## Files

| File                                                                        |                                                                                                                                                                                                                     |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`shared/games/horde.ts`](../../../shared/games/horde.ts)                   | **the world and the contract**: constants, weapons, zombie kinds, `wavePlan()`, the maps as ASCII rows and `buildMap()`, `distanceField()`, `lineFree()`, the wire format (rows, flags), views, messages and events |
| [`server/games/horde/world.ts`](../../../server/games/horde/world.ts)       | `World`: the simulation – plain state + `step(dt, now) → WorldEvent[]`, no timers, no I/O. Movement and walls, shooting and bullets, levels, zombies with a flow field, the boss, bites, revives, pickups, spawning |
| [`server/games/horde/index.ts`](../../../server/games/horde/index.ts)       | `Horde`: the tick loop, intro → countdown → wave → break → … → won / overrun, scoring, views, late joins, achievements                                                                                              |
| [`server/games/horde/bot.ts`](../../../server/games/horde/bot.ts)           | `botInput()` (shoot the nearest zombie in sight, back off, revive, pickups, stay with the group) and `hordeBot` (`GameDef.bot`)                                                                                     |
| [`client/games/horde/sprites.ts`](../../../client/games/horde/sprites.ts)   | the pixel art drawn into canvases: floor, gates, wall and crate blocks in three neon themes, zombie sheets, guns, pickups                                                                                           |
| [`client/games/horde/scene.ts`](../../../client/games/horde/scene.ts)       | `HordeStage`: the arena on the TV (PixiJS) – blocks and everything standing sorted by depth, the avatars with guns, zombies, bullets, splats, particles, shake                                                      |
| [`client/games/horde/host.ts`](../../../client/games/horde/host.ts)         | TV: intro, the game (stage, wave + zombies left, boss bar, player cards, banners, labels, sounds)                                                                                                                   |
| [`client/games/horde/player.ts`](../../../client/games/horde/player.ts)     | phone: the twin-stick pad (two `<pp-joystick>`, the ⇄ `<pp-button>`), health / XP / ammo, keyboard, emote strip, vibration                                                                                          |
| [`client/games/horde/fixtures.ts`](../../../client/games/horde/fixtures.ts) | TV preview: intro, one player, four with one down, a boss wave with eight, the break, overrun                                                                                                                       |

## The view and the camera

The maps are 44 × 26 tiles, bigger than the screen. One world unit is one **logical avatar pixel**:
a tile is 32 units, and at zoom 1 the stage draws 2 screen pixels per unit (a 1792 × 1008 canvas,
scaled to the 16:9 stage), so the players' own avatars (`avatarEl`, front and back) are drawn 1:1
and the zombies have the same pixel size. The **camera** (`HordeStage.updateCamera`) looks at the
middle of the bounding box of all standing players (everybody, when nobody stands) and zooms out
until they all fit with a margin of 6 × 4 tiles – never further out than the whole map, never
closer than zoom 1. It glides there (exponential smoothing, zoom a little slower than position) and
stops at the edges of the map. DOM labels and emotes use `rel()`, which knows the camera.

Blocks are drawn from a slanted view: a wall is a full-tile top face that reaches 16 units up into
the tile above, plus a front face where the tile below is no wall. Walls, crates, players, zombies
and pickups share one container sorted by where they touch the floor, so a zombie behind a wall is
hidden by it.

**Effects** (all on the TV, nothing on the wire beyond the `shot` / `boom` events): tracers with a
glowing core, a white-hot head and a fading trail (long and cyan for the rifle), a muzzle-flash star
and recoil per shot, shell casings that fly out sideways and bounce on the floor, sparks where a bullet
ends, green splashes on hits, smoke for the big guns, a spinning, blinking, smoking grenade, and a
flash + shock wave + fire + smoke + black mark for its burst. Glows are drawn additively.

## Maps

Three hand-made, symmetric maps (`MAP_QUARTERS`): each is written as its top-left 22 × 13 quarter
and mirrored right and down (`mapRows`). `#` wall, `o` crate (lower, also solid and also cover), `.`
floor, `Z` gate (zombies come in here), `P` player spawn (the four tiles in the middle). Each map has
a neon colour. The tests build every map and check that every free tile can be reached from the
spawn.

## The simulation (`World.step`)

1. **Spawning** – `startWave(plan)` queues the kinds of the wave (the first three are walkers; a
   boss wave puts the boss fifth). One comes every `plan.every` s (±40 %) through a gate at least 5
   tiles from every survivor, while fewer than `MAX_ZOMBIES` (45) are on the map.
2. **Survivors** move with circle-vs-tile collision, one axis after the other (slides along walls),
   at 4 tiles/s.
3. **Shooting** – the aim stick past `FIRE_DEAD` fires. Aim assist: a zombie in sight within
   `AIM_ASSIST` (0.18 rad) of the stick is aimed at. Bullets are projectiles, moved in 0.2-tile steps:
   walls stop them, `pierce` counts the zombies they go through, the launcher's grenade bursts at
   the first zombie, a wall or the end of its range.
4. **Zombies** follow a **flow field** (BFS from all standing survivors, rebuilt every 250 ms): each
   steers to the best of its 8 neighbour tiles (no corner cutting); closer than 2.5 tiles with a free
   line it goes straight at the survivor. Against walls a zombie never uses a radius above 0.45, so
   the big ones fit through every gap. They push each other apart (the heavier one moves less) and
   are pushed out of the survivors.
5. **The boss** – every 5 s, with a survivor in sight within 9 tiles: 0.9 s windup (flashing red on
   the TV), then a 0.8 s charge at 7 tiles/s in a straight line, stopped by walls; bites ×1.3 while
   charging. Every 8 s it calls 4 walkers.
6. **Bites** – on contact, once per `cd` of the kind. At 0 health a survivor goes **down**; an
   alive teammate within 1.2 tiles for 2.5 s brings them back at 40 %.
7. **Kills** give XP and points to the shooter (the boss: a quarter of its XP to everybody else
   standing); 5 % drop a first-aid kit, 9 % an ammo box.

**Levels**: `xpFor(level) = 8 + 6 · level`, up to level 10. +10 max health, +30 health, +6 % damage
per level; levels 2, 3, 5, 7 unlock a weapon (half full, straight into the hand).

**Waves** (`wavePlan`): `(4 + 3n) · (0.7 + 0.3 · players)` zombies (×0.6 in a boss wave), health
×(1 + 0.1 (n − 1)), runners from wave 2, brutes from wave 4; difficulty scales health, damage and
count.

## The game (`index.ts`)

Intro (12 s, "Weiter" skips) → countdown (3 s) → wave → when `left()` is 0: +50 points for everybody
standing, the break (7 s, the downed get up, everybody heals 25) → the next wave. The last wave
beaten → won; nobody standing → overrun. Then 4.5 s on the TV and the podium.

## The wire

```
phone ── { a: 'in', mx, my, ax, ay } ──▶ World.input      (at most every 50 ms, heartbeat 1 s)
phone ── { a: 'weapon', d: ±1 }     ──▶ World.cycle
TV     ◀── { e: 'tick', p, z, b, k }        every tick
phones ◀── { e: 'tick', p, z, b, k, me }    every 3rd tick (own numbers; the bots use the rest)
```

Rows: players `[x·100, y·100, aim 0–63, flags, hp, maxHp, weapon, revive %]`, zombies
`[id, x·100, y·100, kind, flags, hp %]`, bullets `[id, x·100, y·100, angle, weapon]`, pickups
`[id, x·100, y·100, kind]`. Discrete moments are events (`shot`, `kill`, `boom`, `hit`, `level`,
`down`, `revive`, `pickup`, `wave`, `clear`, `summon`) for sounds and effects; the hero list (level,
XP, points) goes out with the host view at most every 500 ms. The TV draws everything one tick
behind, interpolated.

## Bots

`botInput()`: aims at the nearest zombie in sight within 9 tiles; backs off from zombies closer than
3.2 tiles (turning until the way is free); otherwise walks to a downed teammate, a pickup within 8
tiles or the group (BFS step). Sends the sticks 10 times a second.

## Tests

[`test/horde.test.ts`](../../../test/horde.test.ts): every map, walking and walls, the pistol, levels
and weapon unlock and running out of ammo, the launcher's burst, pathing around a wall, down and
revive, a wave through the gates, the boss's charge, the bot; over the network: views, ticks, the
sticks, the weapon switch, and three bots beating wave 1.

## Open questions (first prototype)

- Balance (zombie counts, health, XP curve, drop rates) is a first guess – needs play-testing.
- More maps, maybe generated ones; destructible crates; placeable things (barricades, mines).
- Bigger players counts: 8 avatars + 45 zombies on a weak TV browser (Chromecast) – measure.
- A ⚙ for the pad (sizes, left-handed) like Bombenstimmung.
