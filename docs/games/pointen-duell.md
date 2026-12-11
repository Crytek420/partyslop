# 🎤 Pointen Duell

> Complete the sentence – funnier than the others!

| Players | Teams | Audience    | Pause |
| ------- | ----- | ----------- | ----- |
| 3–12    | –     | votes along | ✔    |

## How to play

1. **Write:** every player gets two prompts ("Der schlechteste Name für ein Haustier: \_\_\_"),
   every prompt goes to two players. Typed but unsent answers are sent automatically when the time
   runs out.
2. **Vote:** the two answers to a prompt face off on the TV (without names), everybody else votes
   for the funnier one. Then the authors are revealed.
3. **Final round** (optional): everybody answers the same prompt and votes for the best answer.

Identical answers (after normalising case, accents and punctuation) cancel each other out (jinx).
Without an answer the other player wins by default.

## Scoring

|                         | Points |
| ----------------------- | ------ |
| Per vote                | 100    |
| Winning the duel        | +100   |
| All votes (**POINTE!**) | +200   |
| Final round, per vote   | 300    |

Duel points are multiplied by the round number (round 2 counts double).

## Settings

| Setting            | Default | Range                 |
| ------------------ | ------- | --------------------- |
| Runden             | 2       | 1–3                   |
| Zeit zum Schreiben | 90 s    | 30–180 s              |
| Zeit zum Abstimmen | 20 s    | 10–60 s               |
| Finalrunde         | on      |                       |
| Satzsammlungen     | all     | built-in and own sets |

The built-in _Ab 18_ sets are hidden in [SFW lobbies](../features.md#18-and-sfw-lobbies); mark own 18+ files with `@nsfw: ja`.

## Own prompts (`/content/pointenduell/`)

One sentence per line; `___` marks the gap (without it, the line is a question):

```
# Pointen Duell: ein Satz pro Zeile, ___ markiert die Lücke
@titel: Alltag & Absurdes
@icon: 🎤
Das Schlimmste, was man auf einer Hochzeit sagen kann: „___“
Der schlechteste Name für ein Haustier: ___
```

General rules (headers, comments, folders): [Content files](../shares/content.md). Built-in sets:
[`content/de/pointenduell/`](../../content/de/pointenduell/).

---

Developers: [how Pointen Duell is built](../dev/games/pointen-duell.md).
