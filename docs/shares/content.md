# Content files (`/content`)

Your own content for the games: one sub folder per game in `/content` (env `CONTENT_DIR`). Files
are rescanned whenever the lobby shows the game – no restart needed. Your sets appear next to the
built-in ones in the game's settings.

| Folder                      | Game                                                                       | Line format                                                                 |
| --------------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `luegenbaron/`              | [Lügenbaron](../games/luegenbaron.md#own-questions-contentluegenbaron)     | `Frage \| Wahrheit \| weitere richtige Schreibweisen (Komma) \| Info`       |
| `preisfieber/`              | [Preisfieber](../games/preisfieber.md#own-prices-contentpreisfieber)       | `Produkt \| Preis \| Einheit \| Info`                                       |
| `kritzeln/`                 | [Kritzeln](../games/kritzeln.md#own-words-contentkritzeln)                 | `Wort \| weitere richtige Antworten (Komma)`                                |
| `wortverbot/`               | [Wortverbot](../games/wortverbot.md#own-cards-contentwortverbot)           | `Begriff \| verbotenes Wort, verbotenes Wort, …` (3–6)                      |
| `kartenraten/`              | [Kartenraten](../games/kartenraten.md#own-places-contentkartenraten)       | `Ort \| Breite \| Länge \| Info \| Wikipedia-Artikel` + `@karte:` header    |
| `pointenduell/`             | [Pointen Duell](../games/pointen-duell.md#own-prompts-contentpointenduell) | one sentence per line, `___` marks the gap                                  |
| `wortsalat/`, `eisbrecher/` | [Wortsalat](../games/wortsalat.md#own-questions-and-icebreakers)           | one question / icebreaker per line                                          |
| `reimschlacht/`             | [Reimschlacht](../games/reimschlacht.md#own-battles-contentreimschlacht)   | `Thema \| Frage [Beispiele] :: Zeile ___ \| Frage [Beispiele] :: Zeile ___` |
| `karaoke/`                  | [Karaoke](../games/karaoke.md#songs-contentkaraoke)                        | UltraStar song folders (not a line format)                                  |
| `shop/`                     | all (profiles)                                                             | PNG images, see [Own shop items](shop-items.md)                             |

Examples of every folder: [`mounts/content/`](../../mounts/content/). The built-in sets are in
[`content/de/`](../../content/de/).

## Common format

All text content – the folders above, [question files](questions.md) (`/questions`),
[song lists](../games/song-quiz.md#song-lists-songs) (`/songs`) and
[figures](../games/wer-bin-ich.md#own-figures-figures) (`/figures`) – shares these rules:

```
# Comments start with #
@titel: Unsere WG
@beschreibung: Fragen über uns
@icon: 🏠
@reihenfolge: 1

Feld 1 | Feld 2 | Feld 3
```

- Plain **UTF-8** text files ending in `.txt`; sub folders are allowed.
- **One entry per line**, fields separated by `|` (surrounding spaces are ignored). Empty lines
  and `#` comments are skipped.
- **Headers** (`@key: value`):

  | Header          |                                                                                                                  |
  | --------------- | ---------------------------------------------------------------------------------------------------------------- |
  | `@titel`        | name of the set in the settings (default: the file name)                                                         |
  | `@beschreibung` | short description                                                                                                |
  | `@icon`         | emoji shown next to the set                                                                                      |
  | `@reihenfolge`  | sort order among the sets (default 100; your sets come after the built-in ones)                                  |
  | `@nsfw: ja`     | an 18+ set: hidden in [SFW lobbies](../features.md#18-and-sfw-lobbies), marked with a red **18+** chip otherwise |

- Invalid lines are skipped and marked with a red `!` in the lobby (details in the container log).
- Content the hosting VIP has already played comes last: a new cycle starts once everything was
  used. The admin page shows the progress per VIP.

Contributing to the built-in sets? `node scripts/check-content.ts` checks them for parse errors and
duplicates (see [Development](../development.md#content)).
