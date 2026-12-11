# Wer bin ich? – design

Game id `whoami` · [Player docs](../../games/wer-bin-ich.md) · general module contract:
[Writing a game](../../../server/games/README.md)

## Files

| File                                                                        |                                                                                                              |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| [`shared/games/whoami.ts`](../../../shared/games/whoami.ts)                 | contract: `WhoAmIHostView` (`intro`, `play`, `reveal`), `WhoAmIPlayerView`, `Guess`, `Solved`, `WhoAmIPhase` |
| [`server/games/whoami/index.ts`](../../../server/games/whoami/index.ts)     | `WhoAmI`, `pointsFor`, `speedBonus`                                                                          |
| [`server/games/whoami/figures.ts`](../../../server/games/whoami/figures.ts) | figure file parser, answer matching (`answerVariants`, `matchesFigure`), name mask                           |
| [`server/games/whoami/faces.ts`](../../../server/games/whoami/faces.ts)     | `FaceCache`: portrait lookup and head crop, served at `/media/faces/<id>.png`                                |
| [`client/games/whoami/`](../../../client/games/whoami/)                     | `host.ts` (question-mark avatar, hints, letter tiles), `player.ts`                                           |

## Flow (`WhoAmIPhase`)

```
intro → [figure: hint 1 → hint 2 → … → letters (one per letterTime) → reveal (9 s)] × figures → done
```

- `nextStep()` shows the next hint every `hintTime` seconds. `checkAllTried()` skips ahead (after
  1.2 s) when everybody still guessing has used their try for this hint.
- After the last hint `nameMask(name)` covers the name except the first letter of every word;
  `popLetter()` uncovers one letter at a time (faster once nobody is left to guess). When the name
  is complete and nobody got it, nobody scores.
- The figure always runs to the end, also when everybody solved it.
- A guess (`{ a: 'guess', text }`, max 60 characters) is one try per step. Correct guesses are
  shown without text on the TV (`Guess.ok`), wrong ones with text.
- `reveal()` waits briefly for the face if a very quick game outran the lookup.

## Rules in code

- `pointsFor(step, hints)` = `hints − step + 2` during the hints, 1 in the letter round.
- `speedBonus(order)` = 3 / 2 / 1 for the first three correct players of a figure.
- `matchesFigure(guess, fig)`: small typos (Levenshtein), extra words around the name ("angela
  dorothea merkel"), aliases (`auch:`) and the surname alone if it has 5+ letters.

## Faces

`FaceCache` (on `WikiImageCache`, shared with Kartenraten) starts looking up the faces of the
picked figures while the intro runs: the `bild:` file next to the `.txt`, an https URL, or the
Wikipedia page image of `wiki:` (default `en:<name>`). The head is cropped (default: a square of
70 % of the width, a little below the top; `ausschnitt` overrides it), scaled to 96 px and cached
in `<DATA_DIR>/cache/faces`. Without a face the TV shows a plain head. `FACE_LOOKUP=0` disables the
network lookup. The TV uses `avatarEl(p, { head: 'mystery' })` while guessing and
`{ hd: 4 }` for the revealed face.

## Content

`loadFigureSets` – built-in [`content/de/figures/`](../../../content/de/figures/) + `/figures`; block format (`= Name`,
`auch:`, `wiki:`, `bild:`, `ausschnitt:`, `- hint`). `pickFigures` prefers figures the VIP hasn't
played yet.

## AI moderator

`ctx.moderate` moments: `solved` and `reveal`; the name is passed as a secret, so the spoiler filter keeps it out of comments while others still guess. Besides these, the core offers a welcome and the podium.

## Tests

[`test/whoami.test.ts`](../../../test/whoami.test.ts) – parser, matching, mask, points;
[`test/e2e.test.ts`](../../../test/e2e.test.ts).
