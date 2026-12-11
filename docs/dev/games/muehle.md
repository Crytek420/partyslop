# Mühle – design

Game id `muehle` · [Player docs](../../games/muehle.md) · general module contract:
[Writing a game](../../../server/games/README.md)

## Files

| File                                                                      |                                                                                       |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| [`shared/games/muehle.ts`](../../../shared/games/muehle.ts)               | board geometry (used by server, TV, phones and bots) and the contract                 |
| [`server/games/muehle/engine.ts`](../../../server/games/muehle/engine.ts) | `MuehleEngine`: the rules of one board                                                |
| [`server/games/muehle/index.ts`](../../../server/games/muehle/index.ts)   | `Muehle`: pairing, parallel boards, timers, views                                     |
| [`client/games/muehle/`](../../../client/games/muehle/)                   | `board.ts` (the board with SVG lines, shared by TV and phone), `host.ts`, `player.ts` |

## Geometry

The 24 points are three rings of 8, numbered clockwise from the top left corner
(`index = ring × 8 + position`):

```
0 ------- 1 ------- 2
|  8 ---- 9 ---- 10 |
|  | 16- 17 -18  |  |
7-15-23      19-11- 3
|  | 22- 21 -20  |  |
| 14 ---- 13 --- 12 |
6 ------- 5 ------- 4
```

`XY` (grid coordinates for drawing), `ADJ` (neighbours; the midpoints connect the rings), `MILLS`
(all 16), `MILLS_AT` (the two mills of every point) and `LINES` are computed once and shared.

## Engine

`MuehleEngine` holds one board: `cells`, stones in `hand`, whose `turn`, whether a capture is
pending (`removing`). `act()` tells the side to move what it may do – `place` (free points),
`move` (per stone its targets; `fly` with three stones and `flying` on) or `remove` (opponent
stones not in a mill, unless all are). `place` / `move` / `remove` validate and return events.

Ends (`MuehleEnd`): `pieces` (fewer than three), `blocked` (no move), `quiet` (draw after
`QUIET_LIMIT` moves without a capture), `repeat` (draw when a position comes up the third time).
`randomAction()` is used for offline players and bots.

## Parallel boards

`Muehle` shuffles the players into pairs – up to `MAX_BOARDS` (4) boards, with an odd number one
player sits on the `bench`. Every board has its own move timer (`arm(b)`: `moveTime`, or 3 s for an
offline player, then a random move). The TV shows all boards in one `play` view; each phone gets
only its board and its `act`. The game ends when the last board is decided (`allOver`); the
ranking orders winners, draws and losers.

## AI moderator

`ctx.moderate` moments: `mill` and `over` (the end of a board). Besides these, the core offers a welcome and the podium.

## Tests

[`test/muehle.test.ts`](../../../test/muehle.test.ts) – geometry, mills and protected pieces,
moving and flying, losing by pieces or blockade, random games always end.
