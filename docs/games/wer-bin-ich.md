# 🕵️ Wer bin ich?

> One hint after the other – who guesses the mystery figure first?

| Players | Teams | Audience | Pause |
| ------- | ----- | -------- | ----- |
| 1–24    | –     | –        | ✔    |

## How to play

A mystery figure (pop culture, music, film, politics, fiction, sports legends …) is described
hint by hint while a question-mark avatar waits on the TV.

- Hints come from hard to easy, one every _Zeit pro Hinweis_ seconds. Each player has **one guess
  per hint**. A correct guess is hidden from the others (the TV only shows "hat's erraten") and
  the round goes on. When everybody still guessing has used their try, the next hint comes right
  away.
- After the last hint the name is shown as initials (`F______ M______`) and the remaining letters
  pop in one at a time – one last try per player. If the name is complete and nobody got it,
  nobody scores.
- At the end the figure's face is revealed on the avatar.

Small typos, the surname alone (5+ letters) and aliases count.

## Scoring

|                                                 | Points                                     |
| ----------------------------------------------- | ------------------------------------------ |
| Correct at hint _n_ of _h_ hints                | _h_ − _n_ + 2 (6 for the first of 5 hints) |
| Correct in the letter round                     | 1                                          |
| Speed bonus for the first three correct players | +3 / +2 / +1                               |

## Settings

| Setting            | Default | Range                        |
| ------------------ | ------- | ---------------------------- |
| Figuren            | 1       | 1–20                         |
| Zeit pro Hinweis   | 15 s    | 5–60 s                       |
| Zeit pro Buchstabe | 3 s     | 1–10 s                       |
| Kategorien         | all     | built-in and own figure sets |

## Own figures (`/figures`)

UTF-8 text files (`*.txt`) in `/figures`, one block per figure, hints from hard to easy:

```
@titel: Musik
@beschreibung: Popstars und Rocklegenden
@icon: 🎤

= Michael Jackson                 name (shown letter by letter in the last round)
auch: Jacko, MJ                   optional: other accepted answers
wiki: en:Michael Jackson          optional: Wikipedia article for the face (default: en:<name>)
bild: mj.png                      optional: image file next to the .txt, an https URL, or "keins"
ausschnitt: 0.5 0.1 0.6           optional face crop: centre x, top y, size (fractions)
- Ich habe schon als Kind …       hints (at least 2)
- …
```

**Faces** come from the figure's Wikipedia article (cropped to the head: a square of 70 % of the
width, a little below the top – `ausschnitt` overrides it) or from a picture next to the file.
They are looked up once and cached in `/data/cache/faces`. `FACE_LOOKUP=0` switches the Wikipedia
lookup off; figures without a local picture then get a plain head.

Header lines and comments work like in all content files, see
[Content files](../shares/content.md#common-format). Example:
[`mounts/figures/beispiel.txt`](../../mounts/figures/beispiel.txt); built-in sets:
[`content/de/figures/`](../../content/de/figures/).

---

Developers: [how Wer bin ich? is built](../dev/games/wer-bin-ich.md).
