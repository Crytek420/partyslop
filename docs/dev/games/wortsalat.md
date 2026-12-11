# Wortsalat – design

Game id `salad` · [Player docs](../../games/wortsalat.md) · general module contract:
[Writing a game](../../../server/games/README.md)

Wortsalat follows the duel structure of [Pointen Duell](pointen-duell.md), but answers are built
from word tiles instead of typed.

## Files

| File                                                                  |                                                                                                                                          |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| [`shared/games/salad.ts`](../../../shared/games/salad.ts)             | contract: `Tile` (`by` = author, `null` for question/reserve words), `Word`, views `intro`, `write`, `build`, `vote`, `result`, `scores` |
| [`server/games/salad/index.ts`](../../../server/games/salad/index.ts) | `Salad`, `tokenize`, `dealHands`, `questionTiles`, `scoreDuel`, `mixNeeded`                                                              |
| [`client/games/salad/`](../../../client/games/salad/)                 | `host.ts`, `player.ts` (tile board: tap tiles into the answer, reorder)                                                                  |

## Flow

```
intro → [round: write icebreakers (writeTime) → deal → build (buildTime) → duels: vote → result → scores] × rounds → final → finish
```

1. **write** – every player answers icebreakers with at least `MIN_WORDS` (5) words, at most
   `MAX_SENTENCE` characters.
2. **deal** – `tokenize()` cuts the sentences into words (letters, digits, inner hyphens and
   apostrophes) and single punctuation marks. `dealHands()` deals `HAND_SIZE` (26) tiles to every
   player **from the others' words**, round robin over the authors – so every other player is in
   every hand and the MIX bonus is always possible – no word twice in a hand, at most 4
   punctuation marks. Thin hands (players who wrote nothing) are filled from `RESERVE`, marked as
   nobody's words.
3. **build** – each player answers their questions with up to `MAX_TILES` (18) tiles from their hand
   plus the tiles of the question (`questionTiles`, ids `q0`, `q1` …). The phone sends tile **ids**;
   the server maps them back to words and rejects unknown or reused ids – nobody can type free text.
4. **vote / result** – like Pointen Duell; the result shows every word with its author.

## Rules in code

`scoreDuel(authors, answers, votes, { mult, need, final })`:

- `vote` 100 per vote, `win` 100, `sweep` 200 (all votes), a missing answer forfeits;
- **MIX** 150 for an answer with words of `need` different other players –
  `mixNeeded(n) = max(2, min(3, n − 1))`;
- **suppliers**: every author of a word in the winning answer gets 50;
- `mult` = the round number (1 in the final); in the final each vote is worth `finalVote` (300).

## Content

Two content sets: questions (`loadQuestionSets`, built-in
[`content/de/wortsalat/`](../../../content/de/wortsalat/) + `/content/wortsalat/`) and icebreakers
(`loadIcebreakerSets`, [`content/de/eisbrecher/`](../../../content/de/eisbrecher/) +
`/content/eisbrecher/`), one line each, at most 140 characters.

## AI moderator

`ctx.moderate` moments: `result` of a duel. Besides these, the core offers a welcome and the podium.

## Tests

[`test/salad.test.ts`](../../../test/salad.test.ts) – tokenizer, dealing, tile validation, scoring.
