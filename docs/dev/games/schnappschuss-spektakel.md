# Schnappschuss Spektakel – design

Game id `snapshot` · [Player docs](../../games/schnappschuss-spektakel.md) · general module
contract: [Writing a game](../../../server/games/README.md)

The only real-time action game: a server-side simulation at 20 ticks per second, a deterministic
procedural map, client-side prediction on the phones and two renderers (2D map on the TV, 3D forest
on the phones). `pausable: false`, `needs: ['motion']`.

## Files

| File                                                                                                                              |                                                                                                                                                                                          |
| --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`shared/games/snapshot.ts`](../../../shared/games/snapshot.ts)                                                                   | **the world**: sizes, `buildMap(seed)`, `heightAt`, movement `step()`, line of sight, `photo()`, scoring, pickups, contract (`TickRow`, `PhotoInfo` …) – shared by server, TV and phones |
| [`server/games/snapshot/index.ts`](../../../server/games/snapshot/index.ts)                                                       | `Snapshot`: the simulation loop, pickups, items, photos, slideshow                                                                                                                       |
| [`server/games/snapshot/grenade.ts`](../../../server/games/snapshot/grenade.ts)                                                   | grenade ballistics (Worms-like arcs, bounces off ground, walls, roofs, trunks)                                                                                                           |
| [`shared/controller.ts`](../../../shared/controller.ts) + [`client/js/common/controller/`](../../../client/js/common/controller/) | the game pad: `<pp-joystick>`, `<pp-button>`, `<pp-tilt>`, `PadState`                                                                                                                    |
| [`client/games/snapshot/scene.ts`](../../../client/games/snapshot/scene.ts)                                                       | TV: the map from above (PixiJS, 960×640 = 8 px/m, scaled up pixelated)                                                                                                                   |
| [`client/games/snapshot/ground.ts`](../../../client/games/snapshot/ground.ts)                                                     | the ground texture (heights, hill shading, contours, paths, water, gardens, shadows) – TV map and 3D terrain                                                                             |
| [`client/games/snapshot/world3d.ts`](../../../client/games/snapshot/world3d.ts)                                                   | the 3D forest (PixiJS 3D)                                                                                                                                                                |
| [`client/games/snapshot/phone3d.ts`](../../../client/games/snapshot/phone3d.ts)                                                   | phone view: behind the own avatar, first person while zooming; predicts the own player                                                                                                   |
| [`client/games/snapshot/photo3d.ts`](../../../client/games/snapshot/photo3d.ts)                                                   | renders a photo from the photographer's camera (offscreen 448×252) for the slideshow                                                                                                     |
| [`client/games/snapshot/icons.ts`](../../../client/games/snapshot/icons.ts)                                                       | 12×12 pixel icons of the pickups                                                                                                                                                         |
| [`client/games/snapshot/dev3d.ts`](../../../client/games/snapshot/dev3d.ts)                                                       | dev scenes for `scripts/scene3d.ts` (not used by the game)                                                                                                                               |

## A deterministic world

The map (120×80 m: terrain heights, firs, the manor with its gardens and hedge maze, shacks,
creek, pond, spawn and pickup spots) is built from a **seed** with arithmetic only – no `sin`/`exp`
in decisions – so the server and every browser build exactly the same forest from the seed in the
view. Nothing but the seed travels over the network.

## Simulation

```
phones ── PadState { x, y, p, b } ──▶ server tick (50 ms) ──▶ { e: 'tick' }: TickRow per player ──▶ phones
          (every 50 ms when changed,          step() for every runner,
           at once on buttons, 1/s heartbeat)  pickups, traps, grenades
```

- Pads are checked with `cleanPad`. A player whose phone dropped stands still; stunned players
  can only look up and down.
- `TickRow` = `[x, y, yaw, pitch, moving, flash ready, zoom×10, status, item, dazzled]` – compact
  arrays instead of objects, 20 times a second.
- The phone runs the same `step()` as the server on its own pad (**prediction**), so walking feels
  instant; the other players come from the server's rows.
- The ticks are phone events only – the TV never gets positions (showing them would give everybody
  away). It gets views and host events: photos, explosions, traps, pickups.

## Photos

`shoot(pid)` (shutter released, flash charged): `photo(map, me, others, album)` checks every
other player with `sight()` – in the camera's horizontal/vertical field of view (16:9, narrower
with zoom), in range, and not hidden behind trees, hedges, buildings or the terrain. For each:

- `counted` = not yet in the photographer's album;
- points `10 + 2 × (distLevel + aimLevel)` (levels 1…5: apparent distance, centrality);
- every caught player is dazzled for 3 s.

A photo is **kept** only if it has somebody new on it. Points are added at once but hidden: the TV
gets `PhotoInfo` with `pts = 0` while the round runs.

## Items

Boosts (`speed`, `cloak`, `tiny`) are statuses with a timer; items (`grenade`, `banana`, `claymore`)
are held and used with the item button. Grenades follow `grenade.ts` (power = how long the button
was held, elevation = camera pitch); `trip()` handles bananas and traps. Taking a photo removes the
cloak.

## End: slideshow

`timeUp()` → "Zeit um!" → `showPhoto(i)` for every kept photo (points count up, then the picture
stays; any player can stop it) → `showFinal()` with the totals. The round itself is not a pending
step, so "Weiter" on the TV can't end it.

## Tests

[`test/snapshot.test.ts`](../../../test/snapshot.test.ts) – pad messages and tilt, map determinism
(the same seed builds the same forest), terrain, spawns, and more. 3D dev scenes: `node scripts/scene3d.ts`.
