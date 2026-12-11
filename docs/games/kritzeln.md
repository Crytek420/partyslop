# 🖍️ Kritzeln

> One player draws a secret word, everybody else guesses.

| Players | Teams | Audience      | Pause |
| ------- | ----- | ------------- | ----- |
| 2–16    | –     | guesses along | ✔    |

## How to play

1. The drawer picks one of _Wörter zur Auswahl_ words (or gets one) and draws it on their phone.
   The picture appears **live on the TV and on every phone**.
2. Everybody else types guesses. Letters of the word are revealed over time (_Buchstaben-Hinweise_,
   never all of them). A guess that is almost right shows "knapp daneben!" – only to the guesser.
3. The turn ends when the time is up or everybody guessed it. Everyone draws once per round.

The audience guesses along without points.

## Scoring

|                     | Points                                                                          |
| ------------------- | ------------------------------------------------------------------------------- |
| Correct guess       | 50 + up to 250 for the remaining time                                           |
| First correct guess | +50                                                                             |
| Drawer              | the average of the guessers' points × (0.5 + 0.5 × share of players who got it) |

## Settings

| Setting             | Default | Range                  |
| ------------------- | ------- | ---------------------- |
| Runden              | 2       | 1–6                    |
| Zeit zum Malen      | 80 s    | 30–180 s               |
| Wörter zur Auswahl  | 3       | 1–4                    |
| Buchstaben-Hinweise | 2       | 0–5                    |
| Wortlisten          | all     | built-in and own lists |

The built-in _Ab 18_ sets are hidden in [SFW lobbies](../features.md#18-and-sfw-lobbies); mark own 18+ files with `@nsfw: ja`.

The [AI moderator](../ai-moderator.md) comments most on Kritzeln: it looks at the picture twice
per turn (never giving the word away) and judges the finished picture.

## Own words (`/content/kritzeln/`)

```
# Wort | weitere richtige Antworten (Komma)
@titel: Insider
@icon: 🤫
Grillparty | Grillen, Barbecue
Bällebad
```

General rules (headers, comments, folders): [Content files](../shares/content.md). Examples:
[`mounts/content/kritzeln/`](../../mounts/content/kritzeln/). Small lists run out: then words repeat.

## Saved pictures (`/drawings`)

VIPs can save the picture of a turn (_Bild speichern_ at the end of the turn) as a 768×576
pixel-art PNG named like `2026-11-29_16-05_Giraffe_von-Anna.png`. They are written to
`/drawings` (env `DRAWINGS_DIR`) – mount a NAS share there. The folder must be writable; the
container fixes its owner on start like `/data`.

---

Developers: [how Kritzeln is built](../dev/games/kritzeln.md).
