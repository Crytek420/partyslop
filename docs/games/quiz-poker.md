# 🃏 Quiz Poker

> Estimation questions with no-limit poker betting. Your secret estimate is your "hand".

| Players | Teams | Audience           | Pause |
| ------- | ----- | ------------------ | ----- |
| 2–8     | –     | late joiners watch | ✔    |

## How to play

Every hand:

1. Blinds are posted, a question appears and everybody **secretly types an estimate**.
2. Betting round (fold, check, call, raise, all-in – no limit).
3. **Hint 1** is revealed → betting round → **hint 2** → betting round.
4. Answer and showdown: the closest estimate wins the pot (side pots and splits are handled).
   If everybody else folds, the last player wins without showing their estimate – a bluff.

- No estimate = folded for this hand. Players with 0 chips are out.
- The game ends when one player is left or after _Max. Hände_; then the chip count decides.
- Blinds rise every _n_ hands (_Blinds steigen alle_, 0 = never).
- A player who is offline when it is their turn checks or folds automatically after a few seconds.

## Hints

Question files may contain two extra columns (`… | Info | Hinweis 1 | Hinweis 2`). Otherwise
ranges are generated from the answer ("zwischen 100 und 800 kcal"): hint 1 is a wide range,
hint 2 a narrower range inside it (or the first digit). Natural limits from the unit and the
question are respected (percentages stay ≤ 100, "Stunden pro Tag" ≤ 24 …).

## Settings

| Setting                              | Default | Range                          |
| ------------------------------------ | ------- | ------------------------------ |
| Startchips                           | 1000    | 200–10000                      |
| Big Blind                            | 50      | 10–1000 (small blind = half)   |
| Blinds steigen alle (Hände, 0 = nie) | 3       | 0–10                           |
| Max. Hände                           | 15      | 3–60                           |
| Schätzzeit                           | 40 s    | 15–120 s                       |
| Zeit pro Zug                         | 30 s    | 10–120 s                       |
| Fragenkategorien                     | all     | built-in and own question sets |

The built-in _Ab 18_ sets are hidden in [SFW lobbies](../features.md#18-and-sfw-lobbies); mark own 18+ files with `@nsfw: ja`.

## Own questions

Quiz Poker reads the `/questions` share – the same files as [Schätzomat](schaetzomat.md). Format:
[Question files](../shares/questions.md).

---

Developers: [how Quiz Poker is built](../dev/games/quiz-poker.md).
