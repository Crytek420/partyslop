# ⏳ Zeitstrahl

> A historical event appears – sort it into your own timeline.

| Players | Teams | Audience | Pause |
| ------- | ----- | -------- | ----- |
| 1–16    | –     | –        | ✔    |

## How to play

Like the timeline mode of [Song Quiz](song-quiz.md), with history instead of songs. Everybody
starts with one event (e.g. _Beginn des Zweiten Weltkriegs – 1939_) in their own timeline. Every
round a new event is shown on the TV and on the phones, without its year. Place it between the
right neighbours; a correct placement adds the card (equal years count on either side). The first
to _Karten zum Sieg_ cards wins (otherwise most cards after _Max. Runden_). The reveal shows the
year and a fun fact.

- **Coins** 🪙: you start with 2 (max. 5). Optionally type the exact year: within ±2 years earns
  a coin. Years BC are entered with the _v. Chr._ switch.
- Spend 3 coins to **buy** the card without placing it, or 1 coin for the **decade** hint.
- Final score: cards × 10 + coins.

## Settings

| Setting         | Default | Range                  |
| --------------- | ------- | ---------------------- |
| Max. Runden     | 20      | 3–60                   |
| Karten zum Sieg | 8       | 3–20                   |
| Bedenkzeit      | 30 s    | 10–90 s                |
| Ereignislisten  | all     | built-in and own lists |

Built-in lists: world history, German history, inventions & science, antiquity & Middle Ages,
pop culture, sports & adventure (see [`content/de/zeitstrahl/`](../../content/de/zeitstrahl/)).
Events this VIP has not seen yet come first.

## Own events (`/content/zeitstrahl/`)

```
# Eigene Ereignisse: Ereignis | Jahr | Info (optional)
@titel: Unsere Familie
@icon: 🏡
Oma und Opa heiraten | 1962 | In der Dorfkirche.
Ermordung Julius Caesars | 44 v. Chr. | Jahre vor Christus als „44 v. Chr.“ oder -44.
```

General rules (headers, comments, folders): [Content files](../shares/content.md).

---

Developers: [how Zeitstrahl is built](../dev/games/zeitstrahl.md).
