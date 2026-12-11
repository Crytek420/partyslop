# 🎵 Song Quiz

> A song plays on the TV – sort it into your timeline or guess the release year.

| Players | Teams | Audience | Pause |
| ------- | ----- | -------- | ----- |
| 1–16    | –     | –        | ✔    |

## How to play

A clip of a song plays on the TV. Everybody can additionally type **title and artist**.

**Zeitstrahl** (timeline) mode: everybody starts with one card in their own timeline. Place the
song between the right neighbours; a correct placement adds the card. The first to _Karten zum
Sieg_ cards wins (otherwise most cards after _Max. Runden_).

- **Coins** 🪙: you start with 2 (max. 5). Naming title _and_ artist correctly earns a coin.
- Spend 3 coins to **buy** the card without placing it, or 1 coin for the **decade** hint.
- Final score: cards × 10 + coins.

**Jahr schätzen** (year) mode: type the release year.

| Difference           | Points  |
| -------------------- | ------- |
| exact                | 5       |
| ±1 year              | 3       |
| ±3 years             | 2       |
| ±5 years             | 1       |
| title / artist right | +1 each |

Typed titles and artists are matched forgivingly: case, accents, small typos, bracket parts
("(I Can't Get No) Satisfaction") and long enough partial titles count.

## Settings

| Setting                      | Default    | Range                                                                   |
| ---------------------------- | ---------- | ----------------------------------------------------------------------- |
| Spielmodus                   | Zeitstrahl | Zeitstrahl / Jahr schätzen                                              |
| Max. Runden                  | 15         | 3–60                                                                    |
| Karten zum Sieg (Zeitstrahl) | 8          | 3–20                                                                    |
| Hörzeit                      | 30 s       | 10–90 s                                                                 |
| Ausschnitt                   | auto       | auto (about a third into the song, usually the chorus) / start / random |
| Songlisten                   | all        | built-in and own lists                                                  |

The _Musik_ line shows how many songs are playable per list (`ready/total`) and the download
progress. Songs this VIP has not heard yet come first.

## Song lists (`/songs`)

Plain UTF-8 text files (`*.txt`) in `/songs`, one song per line:

```
@titel: Partyklassiker
@icon: 🪩
Interpret | Titel | Jahr | Quelle (optional) | Start in Sekunden (optional)
ABBA | Dancing Queen | 1976
Queen | Bohemian Rhapsody | 1975 | https://www.youtube.com/watch?v=fJ9rUzIMcZQ | 60
Unsere Band | Proberaum-Hit | 2019 | proberaum/hit.mp3
```

- **Quelle** empty → yt-dlp searches YouTube for "Interpret - Titel audio" (works well for known
  songs). A YouTube link/id pins the exact video, a file name refers to an audio file in `/music`.
- **Start** sets where the clip begins; otherwise the _Ausschnitt_ setting decides.
- Built-in lists ship with the image (international and German hits, rock, film songs …, see
  [`content/de/songs/`](../../content/de/songs/)). Example: [`mounts/songs/beispiel.txt`](../../mounts/songs/beispiel.txt).
- Header lines and comments work like in all content files, see
  [Content files](../shares/content.md#common-format).

## Music (`/music`)

Downloaded songs (~4 MB each) and `library.json` live in `/music` (writable). Your own audio
files (mp3/m4a/ogg/…) can be placed here as well and referenced from a song list. Downloaded
audio is only served to host screens (a VIP's host login), never to phones.

Where the audio comes from is set with `MUSIC_MODE`:

| Mode             |                                                                          |
| ---------------- | ------------------------------------------------------------------------ |
| `download`       | yt-dlp downloads the audio into `/music`                                 |
| `stream`         | the YouTube embed plays in the host browser; only video ids are resolved |
| `auto` (default) | download, stream if a download fails                                     |

`MUSIC_PRELOAD=1` (default) downloads/resolves all songs of all lists in the background, on start
and whenever the lobby is opened. With `0`, songs are fetched when a Song Quiz starts.
`YTDLP_UPDATE=1` runs `yt-dlp -U` on every start (recommended, YouTube changes often),
`YTDLP_ARGS` passes extra arguments (e.g. `--extractor-args youtube:player_client=web`).

## YouTube cookies (`/config`)

Not required. If downloads fail with _"Sign in to confirm you're not a bot"_, or you want
age-restricted songs and the higher-bitrate Premium audio formats, export the cookies of a
(Premium) YouTube account in Netscape format to `/config/youtube-cookies.txt` (path:
`YTDLP_COOKIES`):

```bash
# on a computer where you are logged in to YouTube in Firefox:
yt-dlp --cookies-from-browser firefox --cookies youtube-cookies.txt --skip-download "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
```

Or upload/paste the file on the **admin page** (section _Song Quiz – YouTube downloads_): it is
stored as `DATA_DIR/youtube-cookies.txt` and takes precedence over `YTDLP_COOKIES`. There you can
also test the cookies (does YouTube offer the Premium audio formats?), see when they expire,
update yt-dlp, and retry, re-search or pick another video for single songs.

The file is copied before use, so the mount can be read-only. Cookies expire from time to time;
re-export them when downloads start failing again. In **stream** mode no cookies are needed on
the server: the YouTube player runs in the host's browser, so whoever is logged in there (e.g.
with Premium → no ads) is used.

Please respect YouTube's terms of service and copyright: downloads are meant for private use at
your own party (see [License & legal](../../README.md#license--legal)).

---

Developers: [how Song Quiz is built](../dev/games/song-quiz.md).
