# Quiz Poker – design

Game id `poker` · [Player docs](../../games/quiz-poker.md) · general module contract:
[Writing a game](../../../server/games/README.md)

No-limit hold'em without cards: the "hand" is a numeric guess, the hints are the streets.

## Files

| File                                                                    |                                                                                                         |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| [`shared/games/poker.ts`](../../../shared/games/poker.ts)               | contract: `PokerHostView` (`intro`, `table`), `PokerPlayerView`, `BetOptions`, `SeatView`, `PokerPhase` |
| [`server/games/poker/engine.ts`](../../../server/games/poker/engine.ts) | `PokerTable`: pure betting engine, no I/O                                                               |
| [`server/games/poker/hints.ts`](../../../server/games/poker/hints.ts)   | automatic hints (`hintsFor`, `autoHints`, `answerBounds`)                                               |
| [`server/games/poker/index.ts`](../../../server/games/poker/index.ts)   | `QuizPoker`: timers, views, achievements                                                                |
| [`client/games/poker/`](../../../client/games/poker/)                   | `host.ts` (table), `player.ts` (estimate + bet controls), `fixtures.ts` (TV preview)                    |

## Separation of concerns

`PokerTable` knows seats, chips, blinds, bets and pots – nothing about questions, time or screens.
`QuizPoker` drives it: it asks `options(pid)` what the player to act may do, feeds `act(pid,
action, amount)` and reads `bettingDone()`, `pots()` and `settle(answer)`. This keeps the poker
rules unit-testable without a room.

Engine notes:

- Streets: 0 = after the question, 1 = after hint 1, 2 = after hint 2, then showdown.
- Preflop the first player after the big blind acts, later streets start after the dealer;
  heads-up the dealer posts the small blind.
- An all-in that doesn't reach the current bet is a partial call; a raise reopens the action.
- `pots()` builds side pots from the contributions; chips only folded players put in go to the
  best remaining contenders. Odd chips go to the first winner left of the dealer.
- `foldMissingGuesses()` folds everybody without an estimate when the guess phase ends.

## Flow (`PokerPhase`)

```
intro → [hand: blinds → guess → bet(street 0) → hint 1 → bet → hint 2 → bet → showdown] → … → done
                                     └─ everybody else folded → win (no showdown, "bluff")
                                     └─ nobody can act any more → runout (hints shown one by one)
```

- One hand per question; enough questions for `maxHands` plus spares are picked at the start.
- Blinds rise every `blindEvery` hands (`roundBlind` keeps them round).
- `autoAct` checks or folds for a player who is offline when it is their turn (after 6 s) or whose
  action timer runs out.
- Late joiners get `watch` – the table is fixed. Busted players get `out`.
- The game ends when one player has chips or after `maxHands`; the chip count is the score
  (`label` "1.200 Chips" on the podium).

## Hints

`hintsFor(q)` uses the file's hints, or generates them: hint 1 is a wide range containing the
answer (the answer sits between 15 % and 85 % of it, never in the middle), hint 2 a narrower range
inside it or the first digit. `answerBounds` derives natural limits from unit and question
(percent ≤ 100, hours per day ≤ 24 …) so a range never says nothing.

## Achievements

`bluff`, `all_in_win`, `bullseye`, `big_pot`, `poker_champ`, `comeback`, `folded_winner` (folded
although the guess would have won), `busted`; stats `handsPlayed`, `handsWon`, `bluffs`,
`biggestPot`.

## AI moderator

`ctx.moderate` moments: `showdown`, `win` (incl. bluffs) and `busted`. Besides these, the core offers a welcome and the podium.

## Tests

[`test/e2e.test.ts`](../../../test/e2e.test.ts), [`test/platform.test.ts`](../../../test/platform.test.ts);
TV layouts: `scripts/shoot.sh poker` (fixtures incl. `showdown`, which animates from the previous
state).
