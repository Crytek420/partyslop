# Schätzomat – design

Game id `quiz` · [Player docs](../../games/schaetzomat.md) · general module contract:
[Writing a game](../../../server/games/README.md)

## Files

| File                                                                        |                                                                                                  |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| [`shared/games/quiz.ts`](../../../shared/games/quiz.ts)                     | contract: `QuizHostView`, `QuizPlayerView`, `QuizGuess`, `QuizPoints` – also used by Preisfieber |
| [`server/games/quiz/index.ts`](../../../server/games/quiz/index.ts)         | the `Quiz` class, `scoreRound`, `scorePrice`, the `QuizVariant` hook                             |
| [`server/games/quiz/questions.ts`](../../../server/games/quiz/questions.ts) | question file parser, `parseNumber`, `isYearQuestion`, `pickQuestions`                           |
| [`client/games/quiz/`](../../../client/games/quiz/)                         | `host.ts` (TV), `player.ts` (keypad)                                                             |
| [`public/games/quiz/quiz.css`](../../../public/games/quiz/quiz.css)         | styles (Preisfieber reuses them)                                                                 |

## Flow

`Quiz` extends `RoundGame`; every step is one pending `after(ms, fn)`, so "Weiter" on the TV skips
it.

```
start → intro (14 s) → question ─(answerTime or all answered)→ reveal → scores (6.5 s) ─┐
                          ▲                                                             │
                          └──────────────────── next round ◀────────────────────────────┘
                                                last round → finish → podium
```

| Screen     | TV                                    | Phone                                 |
| ---------- | ------------------------------------- | ------------------------------------- |
| `intro`    | rules, points table                   | rules                                 |
| `question` | question, timer, who answered         | keypad (`submitted`, current `value`) |
| `wait`     | –                                     | late joiners until the next question  |
| `reveal`   | all guesses, answer, fun fact         | own guess and points                  |
| `scores`   | standings with the delta of the round | own rank                              |

A phone sends `{ a: 'answer', value }` once (the keypad formats it; the server only accepts a
finite number and ignores a second answer). When every online player answered, the reveal follows
after a short moment.

## Rules in code

- `scoreRound(correct, answers)` sorts by distance (ties by time), assigns places over the
  _distinct_ distances (so ties share a place) and gives `POINTS = { closest: 3, second: 1,
exactBonus: 2 }`. It also marks `wayOff` (factor 10 off) and `closeCall` (within 1 %) for
  achievements.
- `parseNumber` (content files) implements the German number rules: a comma is always
  decimal, dots followed by groups of exactly three digits are thousands separators.
- `isYearQuestion` – no unit, a whole number below 10000 and "Jahr"/"year" in the text – switches
  the formatting to years on both screens.

## The variant hook

`QuizVariant` (`ns`, `icon`, `loadSets`, `score`) is what makes a quiz game: its i18n namespace,
its content and its scoring. `QUIZ_VARIANT` is the Schätzomat; [Preisfieber](preisfieber.md)
creates `new Quiz(ctx, settings, VARIANT)` with its own content folder and `scorePrice`. A new
estimation game with different content or scoring needs only a variant, not a new engine.

## Content

`loadSets` reads the built-in [`content/de/questions/`](../../../content/de/questions/) and the `/questions` mount
(`config.questionsDir`) through the shared [`server/content.ts`](../../../server/content.ts)
loader. `pickQuestions` uses `ctx.content()` (per-VIP content tracking): unplayed questions first,
then a new cycle.

## AI moderator

`ctx.moderate` moments: `question` (without the answer – the model can only comment on the
question), `reveal` and `standings`.

## Tests

Covered by the generic suites ([`test/e2e.test.ts`](../../../test/e2e.test.ts),
[`test/platform.test.ts`](../../../test/platform.test.ts), [`test/bots.test.ts`](../../../test/bots.test.ts),
[`test/reconnect.test.ts`](../../../test/reconnect.test.ts) …) – Schätzomat is the default game of
most of them.
