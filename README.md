# PARTYPACK 🎮

Self-hosted pixel-art party minigames for game nights, in the spirit of Jackbox:
the **host screen** runs in a browser (TV, beamer or screen share), and every player
uses their **smartphone as the controller**. Everyone joins by scanning a QR code.

The UI is German, translations can be added (see [Translations](#translations)).

## Games

| | Game | Players |
|-|------|---------|
| 🔢 | **Schätzomat**: numeric estimation quiz. The closest answer wins, an exact answer gets a bonus. The music speeds up as the timer runs down. | 1–24 |
| 🃏 | **Quiz Poker**: estimation questions with no-limit poker betting. Your secret estimate is your "hand"; after each betting round a hint is revealed, then the closest estimate wins the pot – or you bluff everyone out. Blinds, side pots, rising blinds, eliminations. | 2–8 |
| 🎵 | **Song Quiz**: a song plays on the TV. **Zeitstrahl** mode: sort it into your own timeline (first to N cards wins, coins for naming title & artist, buy cards with coins). **Jahr schätzen** mode: guess the release year. Songs come from YouTube via yt-dlp or from your own audio files. | 1–16 |
| 🕵️ | **Wer bin ich?**: a mystery figure (pop culture, music, film, politics, fiction, sports legends) is described hint by hint while a question-mark avatar waits on the TV. Everybody has one guess per hint; the round always runs to the end, ending with the name popping in letter by letter. Earlier = more points, the quickest players get a bonus. At the end the figure's face is revealed on the avatar. | 1–24 |

All games share the question/song pools, the pixel avatars, podium, stats and achievements.

## Features

- **Profiles** with name, color and face: a selfie cut out with a **circle or lasso editor**,
  or a picture from a **gallery folder** (e.g. mounted from a NAS). Profiles survive lost cookies:
  players simply pick their (offline) profile again.
- **Pixel avatars** in poses: happy, proud, disappointed or sad at the award ceremony,
  with a crown animation for the winner.
- **Stats & achievements** per profile, defined by each game. Shown on the phone (profile
  icon top right) and after every game.
- **Emote spam**: players tap emojis that float up on the host screen. Configurable emoji
  list plus custom images.
- **8-bit everything**: pixel fonts, pixel UI, and chiptune music/SFX synthesized live with
  WebAudio (no audio files).
- One Docker image, **two ports**: player port (internet OK) and host port (LAN only).

## Quick start

```bash
docker run -d --name partypack \
  -p 8080:8080 \
  -p 192.168.1.10:8081:8081 \
  -v ./data:/data \
  -v ./questions:/questions:ro \
  -v /mnt/nas/avatars:/avatars:ro \
  -v ./emotes:/emotes:ro \
  -v ./music:/music \
  -v ./songs:/songs:ro \
  -v ./figures:/figures:ro \
  -v ./config:/config:ro \
  ghcr.io/teasit/partypack:main
```

Then open `http://<server-lan-ip>:8081` on the TV/laptop, click **PRESS START** (browsers
only allow audio after a click) and let everyone scan the QR code.

See [`docker-compose.yml`](docker-compose.yml) for a complete example.

### Ports & security

| Port | Purpose | Exposure |
|------|---------|----------|
| `8080` | Player app (phones), REST + WebSocket | may be published to the internet (ideally behind a TLS reverse proxy) |
| `8081` | Host screen & admin (profiles, kick, new code) | **LAN only** |

The host port is protected twice:
1. Only publish it on your LAN interface (`-p 192.168.1.10:8081:8081`) and don't forward it in your router.
2. The app itself rejects host requests from non-private IP addresses (`HOST_ALLOW`).

Players authenticate with the **room code** shown on the host screen (5 letters, a new one on
each server start or via the "Neuer Code" button) or with the QR code, which contains the code.
After that, a long-lived HttpOnly cookie identifies the device. Code attempts are rate-limited.
In the admin dialog the host can sign out single profiles or **all devices**.

### Environment variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PUBLIC_URL` | – | Address phones use to reach the player port, e.g. `https://party.example.com`. Used for the QR code. If unset, it is derived from the address the host screen was opened with plus the player port. |
| `PUBLIC_PLAYER_PORT` | `PLAYER_PORT` | Player port as seen from the LAN when Docker maps it to a different port (only without `PUBLIC_URL`). |
| `PLAYER_PORT` / `HOST_PORT` | `8080` / `8081` | Ports inside the container. |
| `EMOTES` | `😂,❤️,🔥,…` | Comma-separated emoji list for the emote bar. |
| `HOST_ALLOW` | `private` | Who may open the host port: `private` (RFC1918, loopback, link-local, CGNAT/Tailscale), `any`, or IPs/CIDRs, comma-separated (may include `private`). |
| `TRUST_PROXY` | `0` | Set to `1` when a reverse proxy sits in front of the player port (uses `X-Forwarded-For/-Proto`, sets `Secure` cookies on HTTPS). |
| `GAME_LANG` | `de` | UI language (file in `i18n/`). |
| `MUSIC_MODE` | `auto` | Song Quiz audio source: `download` (yt-dlp downloads audio into `/music`), `stream` (play via the YouTube embed in the host browser, only video ids are resolved), `auto` (download, stream if a download fails). |
| `MUSIC_PRELOAD` | `1` | Download/resolve all songs of all lists in the background (on start and whenever the lobby is opened). With `0`, songs are fetched when a Song Quiz is started. |
| `YTDLP_COOKIES` | `/config/youtube-cookies.txt` | Optional YouTube cookies (see below). |
| `YTDLP_UPDATE` | `0` | `1` runs `yt-dlp -U` on every start – recommended, YouTube changes often. |
| `YTDLP_ARGS` | – | Extra yt-dlp arguments, e.g. `--extractor-args youtube:player_client=web`. |
| `PUID` / `PGID` | `1000` / `1000` | User/group the server runs as. On start the container makes `/data` and `/music` belong to them. **Unraid: `99` / `100`** (nobody:users). Don't combine with `--user`. |
| `FACE_LOOKUP` | `1` | „Wer bin ich?“: fetch each figure's picture from Wikipedia (once, cached in `/data/cache/faces`). `0` = no internet lookups; figures without a local picture get a plain head. |

### Volumes

| Path | Content |
|------|---------|
| `/data` | Database (`db.json`: profiles, stats, achievements, devices), uploaded avatars, image cache. **Back this up.** The container fixes the owner of `/data` and `/music` on start and then runs as `PUID`:`PGID` (see below). |
| `/questions` | Your own question files (`*.txt`, subfolders allowed), used by Schätzomat and Quiz Poker. Rescanned every time the lobby is opened, no restart needed. |
| `/avatars` | Picture gallery for profile images (jpg/png/webp/gif/avif). Downscaled to 128×128 on start. |
| `/emotes` | Custom emote images, added after the emoji emotes. Downscaled to 32×32 on start (pixel look). |
| `/music` | Downloaded songs (~4 MB each) + `library.json`. Your own audio files (mp3/m4a/ogg/…) can be placed here as well. |
| `/songs` | Your own song lists (`*.txt`). |
| `/figures` | Your own figures for „Wer bin ich?“ (`*.txt`, pictures next to them). |
| `/config` | `youtube-cookies.txt` (optional). |

### Unraid

Add the container with repository `ghcr.io/teasit/partypack:main`, paths `/data`, `/music` (and
optionally `/questions`, `/avatars`, `/emotes`, `/songs`, `/figures`, `/config`) under
`/mnt/user/appdata/partypack/…`, and the variables `PUID=99`, `PGID=100`. With a custom `br0`
network and its own IP, open `http://<ip>:8081` for the host screen and set
`PUBLIC_URL` to the address phones use (e.g. `http://<ip>:8080` or your reverse-proxy URL).

### Reverse proxy (optional)

When exposing the player port via nginx, Caddy, Traefik etc., make sure WebSockets on `/ws`
are forwarded and set `TRUST_PROXY=1` and `PUBLIC_URL`. Caddy example:

```
party.example.com {
  reverse_proxy partypack:8080
}
```

Note: selfies use the phone's camera through the normal file picker (`capture="user"`), so they
work on plain HTTP in the LAN as well.

## Question file format

Plain UTF-8 text, one question per line, fields separated by `|`:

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
- The file name is used as the title if there is no `@titel`.
- Invalid lines are skipped and marked with a red `!` in the lobby (details in the container log).
- Questions asked recently are only reused once all others have been played.

See [`mounts/questions/beispiel.txt`](mounts/questions/beispiel.txt) and the built-in sets in
[`questions/`](questions/).

## Song lists & music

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
- **Start** sets where the clip begins; otherwise the clip starts about a third into the song
  (usually the chorus), or at the beginning/randomly depending on the game setting.
- Two built-in lists ship with the image (~90 international and German hits with release years).
- The lobby shows how many songs are playable per list (`ready/total`) and the download progress.
- Downloaded audio is only served on the LAN host port, never on the public player port.

### YouTube Premium / cookies

Not required. If downloads fail with *"Sign in to confirm you're not a bot"*, or you want
age-restricted songs and the higher-bitrate Premium audio formats, export the cookies of a
(Premium) YouTube account in Netscape format and put them at `/config/youtube-cookies.txt`:

```bash
# on a computer where you are logged in to YouTube in Firefox:
yt-dlp --cookies-from-browser firefox --cookies youtube-cookies.txt --skip-download "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
```

The file is copied before use, so the mount can be read-only. Cookies expire from time to time;
re-export them when downloads start failing again. In **stream** mode no cookies are needed on the
server: the YouTube player runs in the host's browser, so whoever is logged in there (e.g. with
Premium → no ads) is used.

Please respect YouTube's terms of service and copyright: downloads are meant for private use at
your own party.

## Quiz Poker

- Every hand: blinds → everybody secretly types an estimate → betting round → **hint 1** →
  betting round → **hint 2** → betting round → answer and showdown (closest estimate wins; side
  pots, splits). If everybody else folds, the last player wins without showing their estimate.
- No estimate = folded for this hand. Players with 0 chips are out. The game ends when one player
  is left or after *Max. Hände*; then the chip count decides.
- Hints: question files may contain two extra columns (`… | Info | Hinweis 1 | Hinweis 2`);
  otherwise ranges are generated from the answer ("zwischen 100 und 800 kcal").

## Wer bin ich?

- A figure is described by its hints (hard → easy), one every *Zeit pro Hinweis* seconds. Each
  player has **one guess per hint**; a correct guess is hidden from the others (the TV only
  shows "hat's erraten") and the round goes on. When everybody still guessing has used their try,
  the next hint comes right away.
- After the last hint the name is shown as initials (`F______ M______`) and the remaining letters
  pop in one at a time – one last try per player. If the name is complete and nobody got it,
  nobody scores.
- Points: `hints − hint number + 2` (6 for the first of 5 hints, 1 in the letter round) plus a
  speed bonus of +3 / +2 / +1 for the first three correct players. Small typos, surnames alone
  (5+ letters) and aliases count.
- Faces come from the figure's Wikipedia article (`wiki:` line, default `en:<Name>`), cropped to
  the head, or from a picture next to the file (`bild: name.jpg`). Format: see
  [`mounts/figures/beispiel.txt`](mounts/figures/beispiel.txt).

## Scoring (Schätzomat)

| | Points |
|-|--------|
| Closest answer (ties share) | +3 |
| Second closest (only with 3+ answers) | +1 |
| Exact answer ("Volltreffer") | +2 bonus |

## Development

```bash
npm install
npm run dev          # node --watch, uses ./data and ./mounts/* as volumes
npm test             # unit tests + end-to-end test (real server, simulated phones)

# simulated players for testing without phones:
node scripts/bots.js <ROOMCODE> 5
```

Without Node installed locally:
`docker run --rm -it -v "$PWD":/app -w /app -p 8080:8080 -p 8081:8081 node:22-slim sh -c "npm install && npm run dev"`

### Project layout

```
server/            Node.js server (no framework): HTTP, WebSockets (ws), JSON store
  room.js          room / game orchestration, achievements, results
  games/<id>/      server side of each game (+ i18n/<lang>.json)
public/            static frontend (vanilla ES modules, no build step)
  js/common/       pixel renderer (avatars, crown, emoji), chiptune engine, websocket, i18n
  js/host/         host screen: lobby, podium, stats
  js/player/       phone app: auth, profiles, selfie editor, emote bar
  games/<id>/      host.js + player.js (+ css) of each game
questions/         built-in question sets
songs/             built-in song lists
figures/           built-in „Wer bin ich?“ figures
i18n/              core translations
test/              node:test unit + e2e tests
```

### Adding a game

See [`server/games/README.md`](server/games/README.md). Ideas for future games are collected
in [`IDEAS.md`](IDEAS.md).

### Translations

- Core strings: `i18n/<lang>.json`
- Per game: `server/games/<id>/i18n/<lang>.json`
- Select with `GAME_LANG=<lang>` (falls back to German for missing files).

Question sets are content and stay in their own language.

## CI / Docker image

`.github/workflows/docker.yml` runs the tests on every push/PR and publishes a multi-arch image
(amd64 + arm64, so it runs on a Raspberry Pi/NAS) to GHCR:

- `ghcr.io/teasit/partypack:main` on each commit to `main`
- `:sha-<commit>` for every build, `:<version>` for `v*` tags
