# Zeitstrahl – design

Game id `zeitstrahl` · [Player docs](../../games/zeitstrahl.md) · general module contract:
[Writing a game](../../../server/games/README.md)

## Files

| File                                                                            |                                                                                     |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| [`shared/games/zeitstrahl.ts`](../../../shared/games/zeitstrahl.ts)             | contract: `ZeitHostView` (`intro`, `place`, `reveal`), `ZeitPlayerView`, coin rules |
| [`server/games/zeitstrahl/index.ts`](../../../server/games/zeitstrahl/index.ts) | `Zeitstrahl`, `parseZeitFile`, `parseYear`, `loadZeitSets`                          |
| [`server/games/zeitstrahl/bot.ts`](../../../server/games/zeitstrahl/bot.ts)     | the bot: random slot, sometimes a year guess between the neighbours                 |
| [`client/games/zeitstrahl/`](../../../client/games/zeitstrahl/)                 | `host.ts`, `player.ts` (timeline + year pad), `fixtures.ts`                         |
| [`public/games/zeitstrahl/`](../../../public/games/zeitstrahl/)                 | styles on top of Song Quiz's `songs.css` (`sq-*` / `sqp-*` classes)                 |

## Relation to Song Quiz

Zeitstrahl is Song Quiz's timeline mode without the music: the same flow, coins and layout. It
reuses `slotCorrect` from [`server/games/songs/index.ts`](../../../server/games/songs/index.ts)
and loads `songs.css` next to its own CSS. Instead of naming title and artist, a player earns a
coin with a year guess within `GUESS_TOLERANCE` (±2).

## Flow

```
intro (14 s) → place (answerTime) ─(all done)→ reveal (10 s) → place … → finish
```

- Starting cards and round events are drawn from the same deck, so an event never comes up twice
  in a game. Events this VIP has not seen yet come first (content tracking).
- The year (and the fun fact) only leaves the server in the `reveal` views.
- Years are integers, negative = BC (`44 v. Chr.`, `44 BC` or `-44` in the files); there is no
  year 0. The clients format BC years with `zeitstrahl.bc`.
- Phone messages: `place` (slot in the timeline), `guess` (year, once), `buy` (3 coins), `decade`
  (1 coin hint).

## AI moderator

`ctx.moderate` moments: `reveal` (the event, its year and how the players did).

## Tests

[`test/zeitstrahl.test.ts`](../../../test/zeitstrahl.test.ts): year parsing, event files, the
built-in lists (valid, unique, with fun facts) and a round over the wire with a custom list.
