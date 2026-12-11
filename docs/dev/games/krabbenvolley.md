# Krabbenvolley – design

Game id `volley` · [Player docs](../../games/krabbenvolley.md) · general module contract:
[Writing a game](../../../server/games/README.md)

Side-view beach volleyball with crabs: two teams on one court on the TV, one crab per player, the
phone as a pad (stick + jump button). Volleyball with round "shells" that the ball bounces off is a
genre of its own; the name, art, sounds and rules here are our own. Server-side simulation at 30
ticks per second. `pausable: false`, `beta: true`, `teams: { min: 2, max: 2, minPerTeam: 1 }`
(team 0 plays left, team 1 right), 2–8 players.

## Files

| File                                                                          |                                                                                                                                                           |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`shared/games/volley.ts`](../../../shared/games/volley.ts)                   | **the court and the contract**: sizes, physics constants, `moveBall()`, `hitShell()`, `keepInCourt()`, `predictBall()`, the wire format, views and events |
| [`server/games/volley/world.ts`](../../../server/games/volley/world.ts)       | `World`: crabs, ball, touches, serves – plain state + `step(dt) → WorldEvent[]`, its own clock, no timers                                                 |
| [`server/games/volley/index.ts`](../../../server/games/volley/index.ts)       | `Volley`: sides from the lobby teams, tick loop, countdown → serve → rally → point → … → over, serve rotation, CPU takeover, views, achievements          |
| [`server/games/volley/ai.ts`](../../../server/games/volley/ai.ts)             | the crab brain (`aiInput`): plays CPU crabs on the server and the bots                                                                                    |
| [`server/games/volley/bot.ts`](../../../server/games/volley/bot.ts)           | `volleyBot` (`GameDef.bot`): rebuilds the court from the phone ticks, extrapolates, asks the brain                                                        |
| [`client/games/volley/sprites.ts`](../../../client/games/volley/sprites.ts)   | the pixel art, drawn in code on small grids with the avatar outline: crabs in any colour (4 frames), ball, gulls, clouds, boat, the whole beach, the net  |
| [`client/games/volley/scene.ts`](../../../client/games/volley/scene.ts)       | `VolleyStage` (PixiJS): the 480×270 court scaled up pixelated, interpolation, waves and foam, gulls, eyes that follow the ball, particles, shake          |
| [`client/games/volley/host.ts`](../../../client/games/volley/host.ts)         | TV: intro with the teams, scoreboard, name tags, touch dots, banners, the sea and gull sounds, whistle                                                    |
| [`client/games/volley/player.ts`](../../../client/games/volley/player.ts)     | phone: `<pp-joystick>` (x only) + a big jump `<pp-button>` (hold = higher), score, serve hint, keyboard, emotes, vibration                                |
| [`client/games/volley/fixtures.ts`](../../../client/games/volley/fixtures.ts) | TV preview: intro, 1 vs 1, serve 3 vs 2, 4 vs 4 with a CPU crab and set ball, an ace, the end                                                             |

## The court and the physics

Everything is in **court pixels**: the TV renders exactly 480 × 270 and scales the canvas up with
`image-rendering: pixelated`, so even the turning ball stays pixel art. The crabs walk on
`GROUND = 232`; the net is a 4 px post from `NET_TOP = 150` down to the sand.

- **A crab** is a half circle of radius 17 around its feet. It walks with a quick acceleration and
  jumps with `JUMP_V`; letting go of the button while rising cuts the rest of the rise
  (`JUMP_CUT`), and a press shortly before landing still jumps (`JUMP_BUFFER_MS`). Crabs never
  leave their half (`sideRange`); teammates push apart instead of standing in each other.
- **The ball** falls more slowly than the crabs (`BALL_GRAV`), bounces off the side walls and the
  net post (`moveBall`; closest point on the post), has no ceiling, and is capped at `BALL_MAX`
  and `BALL_UP_MAX` (upwards).
- **Shell hits** (`hitShell`): the ball is pushed out along the normal and leaves at least
  `BOUNCE_MIN` fast (or 88 % of its incoming speed), keeps 70 % of its speed along the shell and
  takes 80 % of the crab's sideways and 45 % of its upward speed – running into the ball gives
  power, jumping gives height. A bump from a crab standing on the sand always goes up.
  `keepInCourt` afterwards keeps a crab at the wall or at the net from pushing the ball into them
  (or under the net).
- `World.step` cuts every tick into four substeps, so a fast ball can't slip through a shell or
  the post. The pace setting scales `dt`.

**Touches** are counted per team: the same crab touching again within `TOUCH_SAME_MS` is still the
same touch (a ball rolling on a rising shell), the ball going over the net above its edge gives it
to the other team. With the rule on, a fourth touch is a fault.

## Flow

intro (12 s, teams shown) → countdown (3 s, everything frozen) → **serve** (the ball hangs
`SERVE_HOLD_MS` over the server, a touch releases it early) → **rally** → **point** (2.3 s, the
ball rolls out, the crabs can still move) → next serve, … → **over** (5.5 s) → podium.

The winner of a point serves; when the serve changes sides, `rot[side]` moves on to the next crab of
that team. `World.serve()` puts everybody back into a formation (server at the back). A set is won
at `points` with two ahead, or at `points + 4`.

## Wire

The TV gets every tick: per crab `[x×10, y×10, vx×10, vy×10, flags]` (on the ground, CPU, serving,
just hit), the ball the same (held, dead), and the touches of the side that has the ball. Phones get
every third tick (the bots need it). The TV draws one tick behind, interpolated, and snaps on jumps
of more than 40 px (a new serve).

## CPU and bots

`aiInput` predicts where the ball comes down to the height of a shell top; if that is on its side
and it is the closest of its team, the crab runs there, a little behind the ball, and jumps into it
when it comes close – on the last touch (from the second touch on) it runs into the ball towards the
net. A small error that changes every second or so makes it miss now and then (`skill`). The server
uses it for crabs whose player is offline or left (`C_CPU`), the bots (`volleyBot`) with a random
skill per bot, from the phone ticks.

## Look and sound

The beach is one static canvas (dithered sky, sun, island, sea, sand with footprints, shells, a
starfish, a palm, an umbrella, a sand castle); on top, per frame: glittering wave lines, the foam
running up the wet sand, drifting clouds and a boat, gulls every 7–19 s. Crabs are drawn per player
colour (walk ×2, jump, cheer), their pupils follow the ball, they squash on landing and on hits and
cheer after a point. Sounds (host): a looping low-passed noise that swells like waves (built on the
chip engine's audio context), gull cries when a gull passes, a whistle for serves and points, a
"pock" per touch (higher the harder), a thud for spikes, sand for a landing ball; the `sunny` tune
plays underneath.
