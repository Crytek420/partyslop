# Kritzeln – design

Game id `draw` · [Player docs](../../games/kritzeln.md) · general module contract:
[Writing a game](../../../server/games/README.md)

## Files

| File                                                                |                                                                                                           |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| [`shared/games/draw.ts`](../../../shared/games/draw.ts)             | contract: `DrawHostView`, `DrawPlayerView` (roles `drawer` / `guesser`), `DrawAudienceView`, `DrawStream` |
| [`shared/draw-core.ts`](../../../shared/draw-core.ts)               | drawing operations (`DrawOp`, `PaintOp`), shared by phone, TV and server                                  |
| [`server/games/draw/index.ts`](../../../server/games/draw/index.ts) | `Draw`, word lists, `guessPoints`, `drawerPoints`, letter hints                                           |
| [`server/drawings.ts`](../../../server/drawings.ts)                 | saving a turn's picture as PNG to `/drawings`                                                             |
| [`client/js/common/draw.ts`](../../../client/js/common/draw.ts)     | the drawing pad                                                                                           |
| [`client/games/draw/`](../../../client/games/draw/)                 | `host.ts`, `player.ts`                                                                                    |

## Live drawing

The drawer's phone sends drawing operations (`{ a: 'draw', ops }`), the server validates them
(`onOps`), appends them to the turn's operation log and broadcasts them as a fire-and-forget
`DrawStream` event `{ e: 'ops' }` to the TV and every phone. A screen that (re)connects asks with
`{ a: 'sync' }` and gets `{ e: 'sync', ops }` – the whole drawing – so views stay small and the
picture is never part of a view. All screens render the same ops with `draw-core.ts`.

## Flow

```
intro → turn: choose word (15 s) → draw (drawTime) ─(time up / all guessed)→ end (7 s) → next drawer …
```

- `nextTurn()` rotates the drawer; every player draws once per round. `choices` fresh words are
  offered (content tracking, no word twice per game); without a choice after 15 s a random one is
  taken. Small custom lists run out: then words may repeat.
- `hint()` reveals letters over the drawing time in `hintOrder(word)`, never all of them (at most
  all but two, or half of short words); `maskWord` builds the `_ _ e _` view.
- `onGuess`: correct guesses (`sameAnswer` with the alternatives) score and are hidden in the feed;
  near misses return "knapp daneben!" to the guesser only. The audience guesses along without
  points (`onAudience`).
- `save(pid)`: VIPs can save the finished picture (`server/drawings.ts`, 768×576 PNG).

## Rules in code

- `guessPoints(left, total, order)` = 50 + 250 × remaining share of the time + 50 for the first
  correct guess.
- `drawerPoints(guesserPoints, possible)` = average of the guessers' points × (0.5 + 0.5 × share of
  players who got it).

## AI moderator

Kritzeln is the moderator's main game: `turnStart`, two looks at the picture per turn
(`moderateDrawing`, with `image` = a lazily rendered PNG and `wrongGuesses`), `firstGuess` and
`turnEnd`. The word and its alternatives are passed as `secrets` – the spoiler filter removes them
from every comment.

## Tests

[`test/games.test.ts`](../../../test/games.test.ts) (scoring, hints, parser),
[`test/moderator.test.ts`](../../../test/moderator.test.ts) (secrets never spoken).
