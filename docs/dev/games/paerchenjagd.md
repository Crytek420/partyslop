# Pärchenjagd – design

Game id `memory` · [Player docs](../../games/paerchenjagd.md) · general module contract:
[Writing a game](../../../server/games/README.md)

The example for **optional teams**: `teams: { min: 2, max: 2, minPerTeam: 1, optional: true }` –
the lobby chooses free-for-all or two teams; in free-for-all `ctx.teams()` is `[]`.

## Files

| File                                                                    |                                                                                                                                                                    |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [`shared/games/memory.ts`](../../../shared/games/memory.ts)             | contract: `MemoryBoard` (cards, turn, scores), `MemoryCard`, `MemoryMode` (`ffa` / `teams`)                                                                        |
| [`server/games/memory/index.ts`](../../../server/games/memory/index.ts) | `Memory`, `SYMBOLS`, `makeDeck`                                                                                                                                    |
| [`client/games/memory/`](../../../client/games/memory/)                 | `board.ts` (card grid, shared by TV and phone – one aspect, so both show the same columns), `host.ts`, `player.ts` (`landscapeOnly`: the phone is played sideways) |

## Flow

```
intro (12 s) → turn → flip → flip ─┬─ pair → same player/team again
                                    └─ miss → both shown 2.2 s → next turn
                     … last pair → game over (3.5 s) → finish
```

- `makeDeck(pairs)` picks `pairs` symbols from `SYMBOLS` (distinct shapes and colours that stay
  readable as tiny pixel emojis) and shuffles each twice into the deck.
- The board is one view for everybody (`board()`); `playerView` adds whether this phone may flip
  (`mayFlip`: the player at turn, or any member of the team at turn).
- `nextTurn()` moves to the next player, or the next team; players/teams without anybody online
  are skipped.
- `armTimer()` – `turnTime` per card; a timeout passes the turn on (host event `timeout`: the TV
  sounds sad – a wrong pair (`miss`) stays silent, a pair (`match`) plays the coin). "Weiter" on the TV ends the
  intro / the miss display or passes the turn on (`onHost`).

## Rules in code

`match()` – 1 point for the player who found the pair (and 1 for their team in team mode), the
turn stays. Achievements: `lucky` (the first card of the pair had never been seen), `streak` (three pairs in a
row; in team mode for the whole team).

## AI moderator

`ctx.moderate` moments: `lucky`, `streak` and `forgot` (a pair that was seen before but missed). Besides these, the core offers a welcome and the podium.

## Tests

[`test/memory.test.ts`](../../../test/memory.test.ts) – deck, free-for-all turns, team mode.
