# 🥗 Wortsalat

> Your sentences, chopped up – answer with the words of the others!

| Players | Teams | Audience    | Pause |
| ------- | ----- | ----------- | ----- |
| 3–10    | –     | votes along | ✔    |

## How to play

1. **Icebreakers:** everybody answers icebreaker questions with whole sentences (at least five
   words). Typed but unsent sentences are sent automatically when the time runs out.
2. The sentences are cut into **word tiles** and dealt to the _other_ phones: every hand holds
   words of every other player, plus the words of the question (thin hands are filled from a
   reserve of common words).
3. **Build:** with those tiles players answer real questions.
4. **Vote:** two answers face off, everybody else votes. The result shows who supplied which word.
5. **Final round** (optional): everybody answers the same question.

## Scoring

|                                                                                | Points |
| ------------------------------------------------------------------------------ | ------ |
| Per vote                                                                       | 100    |
| Winning the duel                                                               | +100   |
| All votes                                                                      | +200   |
| **MIX**: words of three different players in one answer (two with few players) | +150   |
| Every player whose words are in the winning answer                             | +50    |
| Final round, per vote                                                          | 300    |

Duel points are multiplied by the round number.

## Settings

| Setting                 | Default | Range                 |
| ----------------------- | ------- | --------------------- |
| Runden                  | 2       | 1–3                   |
| Zeit für die Eisbrecher | 75 s    | 30–150 s              |
| Zeit zum Zusammenbauen  | 100 s   | 45–180 s              |
| Zeit zum Abstimmen      | 20 s    | 10–60 s               |
| Finalrunde              | on      |                       |
| Fragensammlungen        | all     | built-in and own sets |

The built-in _Ab 18_ sets are hidden in [SFW lobbies](../features.md#18-and-sfw-lobbies); mark own 18+ files with `@nsfw: ja`.

## Own questions and icebreakers

Two folders, one question per line each:

| Folder                 | Content                                      |
| ---------------------- | -------------------------------------------- |
| `/content/wortsalat/`  | the questions answered with the tiles        |
| `/content/eisbrecher/` | icebreakers – their answers become the tiles |

```
# Eigene Wortsalat-Fragen: eine Frage pro Zeile
@titel: Insider
@icon: 🤫
Was war der wahre Grund für unseren letzten Spieleabend?
```

```
# Eigene Eisbrecher: eine Frage pro Zeile – die Antworten werden zu Wort-Schnipseln
@titel: Insider
Was machst du als Erstes, wenn du zum Spieleabend kommst?
```

General rules (headers, comments, folders): [Content files](../shares/content.md). Examples:
[`mounts/content/wortsalat/`](../../mounts/content/wortsalat/),
[`mounts/content/eisbrecher/`](../../mounts/content/eisbrecher/).

---

Developers: [how Wortsalat is built](../dev/games/wortsalat.md).
