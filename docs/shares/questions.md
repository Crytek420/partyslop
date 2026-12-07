# Question files (`/questions`)

Your own estimation questions, used by [Schätzomat](../games/schaetzomat.md) and
[Quiz Poker](../games/quiz-poker.md). Plain UTF-8 text files (`*.txt`, sub folders allowed) in
`/questions` (env `QUESTIONS_DIR`), rescanned every time the lobby is opened – no restart needed.

```
# Comments start with #
@titel: Unsere WG
@beschreibung: Fragen über uns
@icon: 🏠

Frage | Antwort | Einheit (optional) | Info / Fun-Fact (optional) | Hinweis 1 | Hinweis 2 (optional, Quiz Poker)
Wie viele Stufen hat unser Treppenhaus? | 64 | Stufen | Selbst gezählt!
Wie hoch ist die Zugspitze? | 2.962 | m
Wie lange brauchte Usain Bolt für 100 m? | 9,58 | Sekunden
```

- A **comma** is always the decimal separator (`9,58`). A dot followed by exactly three digits
  is a thousands separator (`2.962` = 2962). `161.5` also works. Spaces are ignored.
- **Year questions**: no unit, a whole number and "Jahr" in the question – shown as a year.
- **Hints** (Quiz Poker): without them, ranges are generated from the answer (see
  [Quiz Poker](../games/quiz-poker.md#hints)).
- The file name is used as the title if there is no `@titel`.
- Questions asked recently are only reused once all others have been played.

Headers, comments and error marks work like in all content files, see
[Content files](content.md#common-format).

Example: [`mounts/questions/beispiel.txt`](../../mounts/questions/beispiel.txt); built-in sets:
[`content/de/questions/`](../../content/de/questions/). [Preisfieber](../games/preisfieber.md) uses the same line
format in `/content/preisfieber/`.
