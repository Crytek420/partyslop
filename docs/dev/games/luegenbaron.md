# Lügenbaron – design

Game id `bluff` · [Player docs](../../games/luegenbaron.md) · general module contract:
[Writing a game](../../../server/games/README.md)

## Files

| File                                                                  |                                                                                                               |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| [`shared/games/bluff.ts`](../../../shared/games/bluff.ts)             | contract: host / player / **audience** views (`intro`, `write`, `vote`, `reveal`, `scores`), `RevealedOption` |
| [`server/games/bluff/index.ts`](../../../server/games/bluff/index.ts) | `Bluff`, `parseBluffFile`, `scoreBluff`, `isTruth`                                                            |
| [`client/games/bluff/`](../../../client/games/bluff/)                 | `host.ts`, `player.ts`                                                                                        |

## Flow

```
intro → write (writeTime) → vote (voteTime) → reveal → scores → write …
```

1. **write** – `{ a: 'lie', text }`. `isTruth()` compares the lie with the answer and its
   alternative spellings (`sameAnswer`, 85 % similarity); the truth is rejected (and unlocks a
   badge). Lies are cleaned and length-limited (`MAX_LIE`).
2. **vote** – the options are the truth plus all lies; **identical lies are merged** into one
   option with several authors. A player can't vote for their own lie (`validVote`).
   The host can censor an option (`onHost`): it disappears and its votes are void.
3. **reveal** – lies first (least convincing first), the truth last; every option shows its
   authors, voters and the audience count.

## Rules in code

`scoreBluff(options, votes, mult)` returns per player the points, whether they found the truth
and whom they fooled: `POINTS = { truth: 3, fooled: 2 }` per fooled voter (merged lies: each author
gets the fooled points). `mult` = 2 in the last round with `doubleLast` (only in games with more than two rounds).

## Audience

`audience: true` in the `GameDef`: watching phones get `BluffAudienceView`s and vote with
`onAudience`. Their votes are counted on the reveal but never scored.

## Content

`loadBluffSets` – built-in [`content/de/luegenbaron/`](../../../content/de/luegenbaron/) plus
`/content/luegenbaron/`, line format `Frage | Wahrheit | Alternativen | Info`.

## AI moderator

`ctx.moderate` moments: `question` and `reveal` (the lies, who fell for them, the truth). Besides these, the core offers a welcome and the podium.

## Tests

[`test/games.test.ts`](../../../test/games.test.ts) (`scoreBluff`, parser),
[`test/platform.test.ts`](../../../test/platform.test.ts).
