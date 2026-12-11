# 🤥 Lügenbaron

> An obscure question with a surprising true answer – lie so well that everybody believes you.

| Players | Teams | Audience    | Pause |
| ------- | ----- | ----------- | ----- |
| 2–12    | –     | votes along | ✔    |

## How to play

1. **Write:** a question with a surprising true answer appears. Everyone types a believable lie.
   Typing the truth is not allowed (but earns a badge for knowing it). A typed but unsent lie is
   sent automatically when the time runs out.
2. **Vote:** all lies and the truth are shown in random order; everybody looks for the truth.
   Identical lies are merged (their authors share the fooled players). The host can **censor** an
   answer during the vote: it disappears, its votes are void.
3. **Reveal:** the lies are uncovered one by one (least convincing first), the truth last, with an
   optional fun fact. The audience's votes are shown too, without points.

## Scoring

|                                                           | Points         |
| --------------------------------------------------------- | -------------- |
| Found the truth                                           | +3             |
| Per player who fell for your lie                          | +2             |
| Last round (_Letzte Runde doppelt_, games with 3+ rounds) | everything × 2 |

## Settings

| Setting              | Default | Range                 |
| -------------------- | ------- | --------------------- |
| Runden               | 6       | 1–20                  |
| Zeit zum Lügen       | 60 s    | 20–180 s              |
| Zeit zum Abstimmen   | 30 s    | 10–90 s               |
| Letzte Runde doppelt | on      |                       |
| Fragenkategorien     | all     | built-in and own sets |

## Own questions (`/content/luegenbaron/`)

```
# Frage | Wahrheit | weitere richtige Schreibweisen (Komma) | Info
@titel: Unsere WG
@icon: 🏠
Was hat Jonas 2019 beim Umzug verloren? | Den Kühlschrank | Kühlschrank | Er stand noch zwei Wochen vor der alten Wohnung.
```

The truth should be surprising – otherwise it is too easy to find. The alternative spellings are used to reject lies that are really the truth. General rules
(headers, comments, folders): [Content files](../shares/content.md). Examples:
[`mounts/content/luegenbaron/`](../../mounts/content/luegenbaron/).

---

Developers: [how Lügenbaron is built](../dev/games/luegenbaron.md).
