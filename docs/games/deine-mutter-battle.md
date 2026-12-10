# 👵 Deine Mutter Battle `BETA`

> Roast-Battle eins gegen eins: Wer feuert die gemeinsten „Deine Mutter …“-Witze?

| Players | Teams | Audience    | Pause |
| ------- | ----- | ----------- | ----- |
| 2–12    | –     | votes along | ✔    |

## How to play

1. **Load up:** everybody writes a pool of yo-mama jokes on their phone. Five random sentence
   starters ("Deine Mutter ist so fett, …") can be tapped in as a start (_Mischen_ draws five new ones), or write from scratch. The
   phone shows how many jokes one battle takes. Used jokes are gone; short **top-up** breaks between
   tournament stages / quick battle matchdays let everybody still in the game reload (knocked-out
   players just watch and vote).
2. **Battle:** two players face each other on the TV – avatars, round pips, score. A coin flip
   decides who opens. The attacker taps one of their jokes; it pops onto the TV word by word while
   the AI voice reads it (without a voice at reading pace, so you can deliver it yourself – in the
   room or on Discord). Then the crowd has 3–5 s to throw **up to 3× 🔥 and 1× 🍅** each. Then the
   other one answers.
3. **Rounds:** a round (_Schlagabtausch_) is one joke from each player – more net 🔥 wins it, a tie
   counts for nobody. A battle is best of 3/5/7/9 rounds: in a best of 5 each player tells up to 5
   jokes, whoever wins 3 rounds first wins the battle. If all rounds are played without that (ties),
   more rounds won, then more 🔥 in the battle decide, else sudden death.
4. **Freestyle:** instead of a prepared joke, tap 🎤 _Freestyle_ and talk into the phone; your words
   appear on the TV live. Tap _Fertig_ when you're through (the AI also notices the end of the
   sentence). Out of jokes? Then you **have** to freestyle – after a 3-second countdown. Without an
   OpenAI key on the server nothing is transcribed: just say it out loud and the crowd votes on what
   it heard.

### The roast on the TV

| Joke landed       | Target                                         | Attacker                          |
| ----------------- | ---------------------------------------------- | --------------------------------- |
| a bit             | angry face                                     | sunglasses                        |
| well              | dies, falls over                               | sunglasses + flames               |
| hard (≥ ⅔ of 🔥)  | explodes, burnt skeleton crumbles to the floor | sunglasses + super-saiyan aura    |
| flopped (🍅 > 🔥) | laughs                                         | sad, tomatoes splat all over them |

### Who votes

Everybody not in the battle plus the audience. With fewer than two such voters an **AI judge** rates
every joke 1–10 (when the server has an AI key – counts like three voters). Without AI the two
battlers rate each other's jokes.

### Scoring

Score = 🔥 received − 🍅 received + **hype**: win rounds in a row and the bonus stacks (2nd in a
row +2, 3rd +4, …).

## Modes

- **Turnier** (default): knockout. 2 players: the final; 4: semis + final; 8: quarters, semis, final.
  Other numbers play a **qualifier** first (every one against every other, like Quick Battle) – the
  best by score fill the bracket (5 → 4, 12 → 8), seeded 1 vs last. Battles are decided by rounds,
  the score breaks ties and ranks the knocked out.
- **Quick Battle:** everyone against everyone, matchday by matchday with the table in between. The
  highest score wins.

At the end the AI moderator sums up the best and the worst joke of the night (also on the TV).

## Achievements

|     |                  |                                                                                                                                                        |
| --- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 👵  | **Mutterficker** | Won the game. In [SFW lobbies](../features.md#18-and-sfw-lobbies) the name shows as **Mutter★★★★★** – toast, podium, profile and title under the name. |
| 💥  | Mama-Bombe       | Burnt the opponent to ash (the hardest roast).                                                                                                         |
| 🔥  | Hype-Train       | Won three rounds in a row.                                                                                                                             |
| 🎤  | Freestyler       | Won a round with a freestyle.                                                                                                                          |

## Settings

| Setting                                        |                                                                     |
| ---------------------------------------------- | ------------------------------------------------------------------- |
| Modus                                          | Turnier / Quick Battle                                              |
| Länge eines Battles                            | best of 3, 5, 7, 9 rounds                                           |
| Turnier: Längere Battles jede Stufe            | each later stage best of 2 more (e.g. quarter 3 → semi 5 → final 7) |
| Zeit zum Witzeschreiben (am Anfang)            | 60–600 s                                                            |
| Zeit zum Witzeschreiben (zwischen den Battles) | 0–180 s between stages / matchdays (0: none)                        |
| Zeit zum Abstimmen                             | 3–5 s per joke                                                      |
| Präsentation durch KI                          | the TV reads the jokes (needs an OpenAI key, else a hint)           |
| Satzanfänge                                    | Klassiker, Vergleiche & Übertreibungen, Alltag, Ab 18 (SFW: hidden) |

## Own sentence starters (`/content/deinemutter/`)

One starter per line:

```
# Deine Mutter Battle: Satzanfänge
@titel: Insider
@icon: 🤫
Deine Mutter ist so pünktlich wie
```

Mark own 18+ files with `@nsfw: ja`. General rules: [Content files](../shares/content.md). Built-in
sets: [`content/de/deinemutter/`](../../content/de/deinemutter/).

---

Developers: [how Deine Mutter Battle is built](../dev/games/deine-mutter-battle.md).
