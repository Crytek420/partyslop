# Wortverbot – design

Game id `taboo` · [Player docs](../../games/wortverbot.md) · general module contract:
[Writing a game](../../../server/games/README.md)

The only game with mandatory teams: `teams: { min: 2, max: 4, minPerTeam: 2 }` in the
`GameDef`. The lobby takes care of team colours and assignment; the game reads them with
`ctx.teams()` / `ctx.teamOf(pid)`.

## Files

| File                                                                  |                                                                                                                             |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| [`shared/games/taboo.ts`](../../../shared/games/taboo.ts)             | contract: `TabooHostView`, `TabooPlayerView` with a `role` (`explainer` / `guesser` / `watcher`), `TabooCard`, `CardResult` |
| [`server/games/taboo/index.ts`](../../../server/games/taboo/index.ts) | `Taboo`, `parseTabooFile`                                                                                                   |
| [`client/games/taboo/`](../../../client/games/taboo/)                 | `host.ts`, `player.ts` (card + ✔/skip for the explainer, buzzer for watchers)                                              |

## Flow

```
intro → turn (team A): ready (12 s, explainer taps "go") → play (turnTime) → summary (8 s) → turn (team B) …
```

- `nextTurn()` cycles through the teams (`turnNo % teams`) and, per team, through its **online**
  members as explainers (`nextExplainer`). Teams without anybody online are skipped. Total turns =
  `rounds × teams`.
- The phone's `role` decides what it shows: the explainer sees the card with ✔ / skip, the own team
  (`guesser`) only the timer, the other teams (`watcher`) the card and the buzzer.
- The TV only shows finished terms (`results`), so the explaining team can look at it.

## Rules in code

`resolve(res)` with `res` = `ok` (+1), `buzz` (−1) or `skip` (−1 with `skipPenalty`, else 0), then
the next card. Buzzes are only accepted from other teams, for the card on the table, and with a
`BUZZ_COOLDOWN_MS` (1.5 s) so several watchers buzzing at once cost one point. The deck is
reshuffled from the used cards when it runs out.

`finish()` gives every player the score of their team and passes the team scores to
`ctx.finish(ranking, { teams })` for the team podium.

## Content

`loadTabooSets` – built-in [`content/de/wortverbot/`](../../../content/de/wortverbot/) plus
`/content/wortverbot/`, `Begriff | 3–6 verbotene Wörter`.

## AI moderator

`ctx.moderate` moments: `turn` (who explains) and `summary` (how the turn went). Besides these, the core offers a welcome and the podium.

## Tests

[`test/games.test.ts`](../../../test/games.test.ts), [`test/platform.test.ts`](../../../test/platform.test.ts).
