# Bowling – design

Game id `bowling` · [Player docs](../../games/bowling.md) · general module contract:
[Writing a game](../../../server/games/README.md)

The throw is **measured on the phone, simulated on the server and replayed on the TV**.
`pausable: false`, `needs: ['motion']`.

## Files

| File                                                                            |                                                                                                                                                        |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [`shared/games/bowling.ts`](../../../shared/games/bowling.ts)                   | lane geometry (real sizes in metres), pin positions, splits, 10-pin scoring, contract                                                                  |
| [`shared/bowling-swing.ts`](../../../shared/bowling-swing.ts)                   | the swing model: motion sensor samples → start point, backswing, release, direction, speed, spin; the swing → lane mapping (also the TV's aiming line) |
| [`server/games/bowling/index.ts`](../../../server/games/bowling/index.ts)       | `Bowling`: turn order, frames, throws, views                                                                                                           |
| [`server/games/bowling/sim.ts`](../../../server/games/bowling/sim.ts)           | the physics: top-down 2D ball + 10 pins                                                                                                                |
| [`server/games/bowling/training.ts`](../../../server/games/bowling/training.ts) | training mode: one JSON file per throw in `<DATA_DIR>/bowling-training/`, export for the admin page                                                    |
| [`client/js/common/motion.ts`](../../../client/js/common/motion.ts)             | sensor probe (`caps`), iOS permission                                                                                                                  |
| [`client/games/bowling/player.ts`](../../../client/games/bowling/player.ts)     | the phone: red circle, live swing, swipe fallback, training labels                                                                                     |
| [`client/games/bowling/scene.ts`](../../../client/games/bowling/scene.ts)       | the TV stage (PixiJS, 480×270 scaled up pixelated): aim view behind the avatar, run-up, ball cam                                                       |
| [`client/games/bowling/effects.ts`](../../../client/games/bowling/effects.ts)   | the 10 pixel celebrations, each a step function `(t) => alive`                                                                                         |

## The throw

1. **Phone** – `bowling-swing.ts` turns the sensor stream into a throw: holding the red circle
   still sets X0; the hand position is integrated with zero-velocity corrections at rest and at the
   top of the backswing (X1); the release gives X2. Direction = angle between X1→X0 and X1→X2;
   wrist twist = spin. While swinging the phone streams the direction so the TV draws the live
   aiming line. Browsers disagree on the `rotationRate` axis order; the phone keeps the order that
   gives a level swing axis.
2. **Server** – `throwFor(pid, throw)` maps the swing to a launch and calls `simulate(launch,
standing)`: 240 Hz steps, the ball skids on the oiled front and hooks after `HOOK_FROM` (7 m),
   gutters, elastic ball/pin and pin/pin impulses, pins fall when hit hard enough and slide as lying
   pins, kickbacks and the pit. A little randomness – a real pin never stands exactly on its spot.
   The result (pins down, kind of roll) is decided here; **the server keeps the score**, nobody has
   to agree on floating point maths.
3. **TV** – replays the recorded frames (25 fps) after the run-up and shows the celebration.

Phones without sensors (or without HTTPS) throw by **swiping** (`swipe: true`); offline players
throw automatically after 2.5 s.

## Flow

```
intro → beginTurn (player at turn, throwTime) → throw → roll replay → effect (3.2 s) → advance → … → gameOver
```

`advance()` follows the 10-pin rules from `shared/games/bowling.ts`: two rolls per frame, strikes
and spares; in the last frame the pins are set up again after a strike or spare. The turn order
is fixed at the start – late joiners watch.

## Training mode

With `training: true` every throw gets a target, the phone sends its raw sensor recording along,
and `training.ts` saves it (atomically) with what the swing model made of it and what happened on
the lane; the player can label how it went (`onLabel`). The admin page lists and exports all
throws – to tune `bowling-swing.ts`; test fixtures can be made from them.

## Tests

[`test/bowling.test.ts`](../../../test/bowling.test.ts) – the swing model against recorded sensor
data ([`test/fixtures/`](../../../test/fixtures/)): stages, release timing, power, spin – and the game
around it.
