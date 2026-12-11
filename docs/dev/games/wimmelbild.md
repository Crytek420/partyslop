# Wimmelbild – design

Game id `wimmel` · [Player docs](../../games/wimmelbild.md) · general module contract:
[Writing a game](../../../server/games/README.md)

## Files

| File                                                                    |                                                                                                                                         |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| [`shared/games/wimmel.ts`](../../../shared/games/wimmel.ts)             | contract: views, `XY` (0…1 of the picture), `FBox`, `Hint`, scoring constants, `findPoints`                                             |
| [`shared/wimmel/raster.ts`](../../../shared/wimmel/raster.ts)           | `Raster` (RGBA, rects/lines/polygons/blit), seeded `rnd`                                                                                |
| [`shared/wimmel/people.ts`](../../../shared/wimmel/people.ts)           | `Look`, 18 poses, `personSprite` / `drawPerson`, `signature`, `wantedLook` / `decoyLook`, animals                                       |
| [`shared/wimmel/kit.ts`](../../../shared/wimmel/kit.ts)                 | `MapBuilder`: walk/water masks, houses, trees, benches, stalls … and the spots people use (seats, leans, windows, shop insides, towels) |
| [`shared/wimmel/maps/`](../../../shared/wimmel/maps/)                   | the eight base maps (`town.ts`: castle, village, city, mall · `outdoor.ts`: farm, winter, beach, fair)                                  |
| [`shared/wimmel/scene.ts`](../../../shared/wimmel/scene.ts)             | `generateScene(map, seed, difficulty)`: people, animals, the wanted person, `hitsWanted`                                                |
| [`server/games/wimmel/index.ts`](../../../server/games/wimmel/index.ts) | `Wimmel` (flow, lock-ins, scoring), PNG writing (sharp)                                                                                 |
| [`server/games/wimmel/bot.ts`](../../../server/games/wimmel/bot.ts)     | bots guess (inside the hint circle once there is one)                                                                                   |
| [`client/games/wimmel/`](../../../client/games/wimmel/)                 | `host.ts`, `player.ts`, `view.ts` (pan/zoom picture, poster), `fixtures.ts`                                                             |

## Pictures

A map is drawn once per process (`builtMap`, cached): terrain, buildings and everything flat go
into the base raster; things people can stand behind (trees, stalls, lamps, carousels …) are
**props** with a base line, drawn later, y-sorted together with people and animals. Each prop
gets its own seed, so redrawing it per round is deterministic.

`generateScene` clones the base and places, from one seed:

1. **the wanted person** – a full-body pose on a bench (20 %), at a wall (15 %) or free on a
   walkable spot, never behind a prop's base line;
2. people in windows, shops, on seats, leaning, on towels, swimming; animals; **look-alikes**
   (`decoyLook`: exactly one attribute changed); the free crowd.

Every candidate goes through one check: it is rejected if it would be drawn in front of the wanted
person and overlap them, and its look is re-rolled while its `signature` (the sprite's pixels in
its pose) equals the wanted person's. So the poster matches **exactly one** person, and that
person is fully visible. `test/wimmel.test.ts` checks the visibility pixel by pixel on every map.

The server writes the picture as a PNG to `/data/cache/wimmel/w<random>.png` (served via
`/media/wimmel/…`, deleted after the game; leftovers older than 6 h are swept). Pictures are
painted one round ahead. The wanted person's position never leaves the server until the reveal.

## Flow

```
intro (12 s) → wanted (6 s) → search (searchTime) ─(all found/out)→ reveal (9 s) → scores (6 s) → wanted …
```

- Phones send `{ a: 'lock', x, y }` (0…1). Ignored while frozen, after finding or when out.
- Hit: `hitsWanted(box, x, y, HIT_MARGIN = 4 px)`. Points `findPoints(ms, total)` = 1000 → 200
  linear, +150 for the first finder.
- Miss: freeze 3 s / 6 s (`frozenUntil` in server time, the phone counts down with `serverNow`),
  the third miss is out.
- Hints (setting): at 50 % / 75 % of the time a circle (r = 0.2 / 0.1 of the width) that contains
  the person but isn't centred on them.

## Client

`sceneView` holds the `<img>` plus an SVG overlay (hint circle / reveal spotlight as an
even-odd hole) and markers (scaled by `1/--zoom`, so pins stay the same size). Phones start
zoomed to the picture's height (cover), pan with one finger, pinch/wheel/± to zoom (max 14×).
A tap only moves the crosshair; LOCK IN sends it.
