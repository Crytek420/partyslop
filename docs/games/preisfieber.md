# 🏷️ Preisfieber

> Guess prices and fees – the closest guess _without going over_ wins.

| Players | Teams | Audience | Pause |
| ------- | ----- | -------- | ----- |
| 1–24    | –     | –        | ✔    |

## How to play

Like [Schätzomat](schaetzomat.md), with products, fees and curiosities: everybody types a price
(sent automatically when the time runs out), the reveal shows all guesses next to the real price.

## Scoring

Only guesses **not higher** than the real price count; over-bidders get nothing.

|                                                      | Points   |
| ---------------------------------------------------- | -------- |
| Closest guess not over the price (ties share)        | +3       |
| Second closest not over the price (3+ valid guesses) | +1       |
| Exact price                                          | +2 bonus |

## Settings

| Setting     | Default | Range                 |
| ----------- | ------- | --------------------- |
| Runden      | 10      | 1–40                  |
| Antwortzeit | 25 s    | 10–120 s              |
| Kategorien  | all     | built-in and own sets |

## Own prices (`/content/preisfieber/`)

Same line format as the [question files](../shares/questions.md):

```
# Eigene Preise: Produkt | Preis | Einheit | Info (Dezimalkomma oder -punkt)
@titel: Unser Kiosk
@icon: 🧃
Eine Kugel Eis in der Eisdiele um die Ecke | 1,80 | € | Stand: Sommer 2025
```

General rules (headers, comments, folders): [Content files](../shares/content.md). Examples:
[`mounts/content/preisfieber/`](../../mounts/content/preisfieber/).

---

Developers: [how Preisfieber is built](../dev/games/preisfieber.md).
