# 🤐 Wortverbot

> Explain the term – but not with these words!

| Players | Teams                              | Audience | Pause |
| ------- | ---------------------------------- | -------- | ----- |
| 4–24    | 2–4 teams, at least 2 players each | –        | ✔    |

## How to play

Teams take turns; the explainer rotates within the team.

1. The explainer sees a term and the **forbidden words** on their phone and explains it out loud.
   Their team shouts guesses.
2. The explainer taps ✔ when the team got it, or skips the card.
3. The **other teams** see the same card on their phones and hit the **buzzer** when a forbidden
   word is said (several buzzes at once count once).
4. When the time is up, the TV shows the summary of the turn, including the card that was on the
   table.

The TV only shows terms that are done, so the explaining team can watch it too.

## Scoring

|                                              | Points (for the team) |
| -------------------------------------------- | --------------------- |
| Guessed term                                 | +1                    |
| Buzzed                                       | −1                    |
| Skipped (with _Überspringen kostet 1 Punkt_) | −1                    |

Every player gets their team's score at the end.

## Settings

| Setting                     | Default | Range                  |
| --------------------------- | ------- | ---------------------- |
| Runden pro Team             | 2       | 1–6                    |
| Zeit pro Zug                | 60 s    | 30–120 s               |
| Überspringen kostet 1 Punkt | off     |                        |
| Kartenstapel                | all     | built-in and own decks |

The built-in _Ab 18_ sets are hidden in [SFW lobbies](../features.md#18-and-sfw-lobbies); mark own 18+ files with `@nsfw: ja`.

## Own cards (`/content/wortverbot/`)

```
# Eigene Wortverbot-Karten: Begriff | 3–6 verbotene Wörter (Komma)
@titel: Insider
@icon: 🤫
Spieleabend | Spiele, Abend, Freunde, Brettspiel, Party
```

General rules (headers, comments, folders): [Content files](../shares/content.md). Examples:
[`mounts/content/wortverbot/`](../../mounts/content/wortverbot/).

---

Developers: [how Wortverbot is built](../dev/games/wortverbot.md).
