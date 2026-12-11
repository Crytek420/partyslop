# Pointen Duell – design

Game id `quip` · [Player docs](../../games/pointen-duell.md) · general module contract:
[Writing a game](../../../server/games/README.md)

## Files

| File                                                                |                                                                                                                             |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| [`shared/games/quip.ts`](../../../shared/games/quip.ts)             | contract: `QuipHostView` (`intro`, `write`, `vote`, `result`, `scores`), `QuipPlayerView`, `QuipAudienceView`, `VoteOption` |
| [`server/games/quip/index.ts`](../../../server/games/quip/index.ts) | `Quip`, `parsePromptFile`, `assignPrompts`, `scoreDuel`                                                                     |
| [`client/games/quip/`](../../../client/games/quip/)                 | `host.ts`, `player.ts`                                                                                                      |

## Flow

```
intro → [round: write (writeTime) → duel 1: vote → result → duel 2 … → scores] × rounds → final round → finish
```

- `assignPrompts(players, prompts)` – prompt _i_ goes to players _i_ and _i + 1_ (in a shuffled
  circle), so every player gets two prompts and every prompt has two authors.
- **write**: the phone shows the player's open prompts one after the other (`todo(pid)`);
  `{ a: 'answer', i, text }` per prompt.
- **vote**: duels one by one (`nextDuel`); the options are the two answers in random order without
  names. Authors can't vote in their own duel; the audience votes along (`onAudience`). A duel
  without two real answers (or without voters) is skipped to the result.
- **final round** (`finalRound`): everybody answers the same prompt; each vote is worth
  `finalVote`.

## Rules in code

`scoreDuel(authors, answers, votes, mult)`:

- identical answers (after normalising case, accents, punctuation) cancel each other (`jinx`);
- a missing answer → the other wins by default (`win + sweep`);
- otherwise `vote` (100) per vote, `win` (100) for more votes, `sweep` (200) for all votes
  (at least two);
- `mult` = the round number.

## Content

`loadPromptSets` – built-in [`content/de/pointenduell/`](../../../content/de/pointenduell/) plus
`/content/pointenduell/`; `___` marks the gap, otherwise the line is a question.

## AI moderator

`ctx.moderate` moments: `duel` and `result`. Besides these, the core offers a welcome and the podium.

## Tests

[`test/games.test.ts`](../../../test/games.test.ts) (`assignPrompts`, `scoreDuel`, parser).
