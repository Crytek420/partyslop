# PARTY SLOP 🎮

![GitHub Release](https://img.shields.io/github/v/release/teasit/partyslop)
![Docker Build Status](https://img.shields.io/github/actions/workflow/status/teasit/partyslop/docker.yml?logo=docker&label=build)

Self-hosted pixel-art party minigames for game nights, inspired by classic couch party games:
the **host screen** runs in a browser (TV, beamer or screen share), and every player
uses their **smartphone as the controller**. Everyone joins by scanning a QR code.

The UI is German, translations can be added (see [Translations](docs/development.md#translations)).

<a href="docs/features.md"><img src="docs/partyslop.svg" alt="PARTY SLOP – phones as game pads, 18 games, pixel avatars, gold and shop, achievements, chiptune, AI moderator, arcade, VIP remote, teams and audience, Discord bot, self-hosted" width="100%"></a>

All features in detail: [docs/features.md](docs/features.md).

## Games

| | Game | Docs |
|-|------|------|
| 🔢 | Schätzomat | [schaetzomat.md](docs/games/schaetzomat.md) |
| 🃏 | Quiz Poker | [quiz-poker.md](docs/games/quiz-poker.md) |
| 🎵 | Song Quiz | [song-quiz.md](docs/games/song-quiz.md) |
| 🤥 | Lügenbaron | [luegenbaron.md](docs/games/luegenbaron.md) |
| 🏷️ | Preisfieber | [preisfieber.md](docs/games/preisfieber.md) |
| 🖍️ | Kritzeln | [kritzeln.md](docs/games/kritzeln.md) |
| 🤐 | Wortverbot | [wortverbot.md](docs/games/wortverbot.md) |
| 🗺️ | Kartenraten | [kartenraten.md](docs/games/kartenraten.md) |
| 🤡 | Dummkopf | [dummkopf.md](docs/games/dummkopf.md) |
| ⚪ | Mühle `BETA` | [muehle.md](docs/games/muehle.md) |
| 🎤 | Pointen Duell | [pointen-duell.md](docs/games/pointen-duell.md) |
| 🥗 | Wortsalat | [wortsalat.md](docs/games/wortsalat.md) |
| 📻 | Reimschlacht `BETA` | [reimschlacht.md](docs/games/reimschlacht.md) |
| 🕵️ | Wer bin ich? | [wer-bin-ich.md](docs/games/wer-bin-ich.md) |
| 🃏 | Pärchenjagd `BETA` | [paerchenjagd.md](docs/games/paerchenjagd.md) |
| 🎳 | Bowling `BETA` | [bowling.md](docs/games/bowling.md) |
| 📸 | Schnappschuss Spektakel `BETA` | [schnappschuss-spektakel.md](docs/games/schnappschuss-spektakel.md) |
| 🎙️ | Karaoke `BETA` | [karaoke.md](docs/games/karaoke.md) |

Games marked `BETA` are still being tested: they are only in the `:beta` image (or with `BETA_GAMES=1`).
All games share the pixel avatars, podium, stats and achievements. Every game page links to a
developer doc on how the game is built.

## Quick start

```bash
docker run -d --name partyslop \
  -p 8080:8080 \
  -p 192.168.1.10:8081:8081 \
  -v ./data:/data \
  -v ./questions:/questions:ro \
  -v /mnt/nas/avatars:/avatars:ro \
  -v ./emotes:/emotes:ro \
  -v ./music:/music \
  -v ./songs:/songs:ro \
  -v ./figures:/figures:ro \
  -v ./content:/content:ro \
  -v ./config:/config:ro \
  ghcr.io/teasit/partyslop:latest
```

**Image tags:** `:latest` is the current release (recommended), `:0.1.0` / `:0.1` pin a release.
`:beta` follows every commit to `main` and also contains the games still in testing (marked
**BETA** in the game selection) – expect bugs there.

First run: open the admin page `http://<server-lan-ip>:8081` and create a **VIP** (name + 4–8
digit PIN). Then open `http://<server>:8080` on the TV/laptop, choose **HOSTEN**, tap your VIP
and enter the PIN – the TV shows the new lobby at `/host/ABCDE`. Click **PRESS START** (browsers
only allow audio after a click) and let everyone scan the QR code (`/join/ABCDE`). On a TV browser
without a mouse, a [VIP phone](docs/features.md#vips-hosting-and-remote-control) can run
everything; press any key on the TV remote once to enable sound.

See [`docker-compose.yml`](docker-compose.yml) for a complete example. To run it without Docker,
see [Development](docs/development.md#running-without-docker).

### Ports & security

| Port | Purpose | Exposure |
|------|---------|----------|
| `8080` | The app: start page (HOST / JOIN), phones (`/join/<code>`), host screens of VIPs (`/host/<code>`), read-only TV view (`/tv/<code>`), REST + WebSocket | may be published to the internet (ideally behind a TLS reverse proxy) |
| `8081` | Admin page: profiles (VIP on/off, delete, new VIP), open lobbies & games (end them), Discord bot, AI moderator usage, version | **LAN only** |
| `HTTPS_PORT` (e.g. `8443`) | Optional: the player app over HTTPS, see [HTTPS](#https-microphone--motion-sensors) | like `8080` |

The admin port is protected twice:
1. Only publish it on your LAN interface (`-p 192.168.1.10:8081:8081`) and don't forward it in your router.
2. The app itself rejects admin requests from non-private IP addresses (`HOST_ALLOW`); changes
   must be JSON requests from the admin page itself (no cross-site forms).

**Hosting:** the start page offers **HOSTEN** and **MITSPIELEN**. *Hosten* lists the VIP profiles;
after the PIN (or straight away while the host login of that browser is still valid – 30 days, or
when the device is logged in as that VIP on the phone side) a new lobby opens. The host login is
separate from playing: a VIP can host on the TV and play along on their phone. Only the VIP that
opened a lobby can show its host screen (on any device logged in as that VIP); others get
*Diese Lobby gehört einem anderen VIP*. Removing the VIP status or deleting the profile closes its
host screens.

**Lobbies:** several game nights can run on one server at the same time. The 5-letter **lobby
code** is the lobby's address: the TV shows `http://<server>:8080/host/ABCDE` (a reload returns to
the same lobby, even after a server restart) and the QR code leads phones to
`http://<server>:8080/join/ABCDE` (old `/ABCDE` links redirect there). Players can also type the
code. After that, a long-lived HttpOnly cookie identifies the device (one lobby at a time). Code
attempts are rate-limited. "Neuer Code" gives the lobby a new code (paired phones stay),
**"Lobby schließen"** ends it: all phones go back to the code entry. Lobbies nobody is connected
to are closed after 30 minutes; the admin page can end any lobby. A lobby whose TV stopped
answering is closed sooner: the host screen sends a heartbeat every 5 seconds, and without one for
`HOST_TIMEOUT` seconds the lobby ends (phones go back to the code entry) – a forgotten lobby must not
keep the AI moderator running. Phones alone don't keep a lobby open. A TV that comes back (e.g. a
laptop that slept) opens the lobby again with the same code. In the *Spieler* dialog the host can
sign out single players or all devices of the lobby.

**TV view:** `http://<server>:8080/tv/ABCDE` shows the TV picture read-only on any device that
entered the lobby code – a second screen, or a phone that wants to watch (*Nur zuschauen (TV-Bild)*
on the profile picker). It has no controls, only its own sound toggles, and doesn't count as the
lobby's TV.

**Profiles in a lobby:** new lobbies don't let phones create new profiles – players pick an
existing profile or play as a guest. The VIP switches it on per lobby with 🆕 on the TV
(`NEW_PROFILES=1` makes that the default).

**18+ / SFW:** lobbies are 18+ by default; 🔞 on the TV switches a lobby to SFW, see
[Features → 18+ and SFW lobbies](docs/features.md#18-and-sfw-lobbies).

**Idle detection:** phones send a heartbeat every 10 seconds. Outside of a running game (lobby,
podium, audience) a visible phone that stops answering (`IDLE_TIMEOUT`, e.g. it fell asleep) or a
phone that stays in the background (`AWAY_TIMEOUT`) is disconnected – it rejoins by itself when
it's back. A phone in the background sends no heartbeats (Android freezes the tab), so only
`AWAY_TIMEOUT` counts for it. Players of a running game are never disconnected (locking the phone
while waiting is fine).

**Reconnecting:** a phone that loses its connection (network, browser in the background, idle)
keeps its place in the lobby for `RECONNECT_GRACE` seconds – the TV shows it greyed out with 📶.
A running game goes on without it; when the phone is back it plays along again. Signed-out
(kicked) players and phones that switch to another lobby or profile leave at once.

**Pause:** the host can pause a running game (*⏸ Pause* on the TV, or the VIP remote): its
timers stand still, phones can't play and see a pause screen, and on *▶ Weiterspielen* every
countdown goes on where it stopped. Real-time games (Karaoke, Bowling, Schnappschuss Spektakel)
can't be paused.

## HTTPS (microphone & motion sensors)

Browsers only give web pages the **microphone** ([Karaoke](docs/games/karaoke.md)) and the
**motion sensors** ([Bowling](docs/games/bowling.md),
[Schnappschuss Spektakel](docs/games/schnappschuss-spektakel.md)) on secure pages. Either:

- set `HTTPS_PORT=8443` (and publish the port): the server creates a self-signed certificate,
  the QR code leads to `https://<server>:8443/…`, every phone confirms the browser warning once
  ("Erweitert → Weiter zu …"); or
- use a reverse proxy with a real certificate (`PUBLIC_URL=https://…`, see
  [Reverse proxy](#reverse-proxy-optional)), or pass your own certificate with `TLS_CERT`/`TLS_KEY`.

Without HTTPS these games fall back: Karaoke with *Bewertung: Nur Publikum*, Bowling by swiping,
Schnappschuss Spektakel with a slider. Selfies use the phone's camera through the normal file
picker (`capture="user"`), so they work on plain HTTP in the LAN as well.

## Environment variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PUBLIC_URL` | – | Address phones use to reach the player port, e.g. `https://party.example.com`. Used for the QR code. If unset, it is derived from the address the host screen was opened with. |
| `PUBLIC_PLAYER_PORT` | `PLAYER_PORT` | Player port as seen from the LAN when Docker maps it to a different port (only without `PUBLIC_URL`). |
| `HTTPS_PORT` | `0` (off) | Serves the player app on this port over HTTPS as well; the QR code then points there. |
| `PUBLIC_HTTPS_PORT` | `HTTPS_PORT` | HTTPS port as seen from the LAN when Docker maps it differently. |
| `TLS_CERT` / `TLS_KEY` | – | Own certificate + key (PEM files). Without them a self-signed certificate is created once in `/data/tls`. |
| `PLAYER_PORT` / `HOST_PORT` | `8080` / `8081` | Ports inside the container (app / admin page). |
| `APP_VERSION` / `GIT_SHA` | set by CI | Shown on the admin page: the release (e.g. `0.1.0`), otherwise channel and commit of the image (`beta-abc1234`). |
| `RELEASE_CHANNEL` | set by CI | `stable` in `:latest`/release images, `beta` in `:beta`. Decides whether beta games are offered. |
| `BETA_GAMES` | `1` in `:beta`, `0` in `:latest` | `1` also offers the games still in testing (marked **BETA** in the game selection) on a release image; `0` hides them on `:beta`. |
| `EMOTES` | `😂,❤️,🔥,…` | Comma-separated emoji list for the emote bar, optionally with an emotion (`😎=proud`), see [Emotes](docs/shares/emotes.md). |
| `HOST_ALLOW` | `private` | Who may open the admin port: `private` (RFC1918, loopback, link-local, CGNAT/Tailscale), `any`, or IPs/CIDRs, comma-separated (may include `private`). |
| `TRUST_PROXY` | `0` | Set to `1` when a reverse proxy sits in front of the player port (uses `X-Forwarded-For/-Proto`, sets `Secure` cookies on HTTPS). |
| `GAME_LANG` | `de` | UI language (file in `i18n/`). |
| `MUSIC_MODE` | `auto` | Song Quiz audio source: `download`, `stream` or `auto`, see [Song Quiz](docs/games/song-quiz.md#music-music). |
| `MUSIC_PRELOAD` | `1` | Download/resolve all songs of all lists in the background. `0` = fetch when a Song Quiz starts. |
| `YTDLP_COOKIES` | `/config/youtube-cookies.txt` | Optional YouTube cookies, see [Song Quiz](docs/games/song-quiz.md#youtube-cookies-config). |
| `YTDLP_UPDATE` | `0` | `1` runs `yt-dlp -U` on every start – recommended, YouTube changes often. |
| `YTDLP_ARGS` | – | Extra yt-dlp arguments, e.g. `--extractor-args youtube:player_client=web`. |
| `PUID` / `PGID` | `1000` / `1000` | User/group the server runs as. On start the container makes the writable mounts (`/data`, `/music`, `/drawings`) belong to them. **Unraid: `99` / `100`** (nobody:users). Don't combine with `--user`. |
| `FACE_LOOKUP` | `1` | Fetch pictures from Wikipedia (once, cached in `/data/cache`): faces for „Wer bin ich?“ and photos for the Kartenraten photo mode. `0` = no internet lookups. |
| `IDLE_TIMEOUT` | `30` | Seconds without a heartbeat after which a phone leaves the lobby (`0` = never). |
| `HOST_TIMEOUT` | `30` | Seconds without a heartbeat from the host screen (TV) after which the lobby is closed (`0` = never; then only lobbies nobody is connected to close, after 30 minutes). Keep it at 10 or more – the TV beats every 5 seconds. |
| `AWAY_TIMEOUT` | `120` | Seconds in the background (app not visible) after which a phone leaves the lobby (`0` = never). |
| `RECONNECT_GRACE` | `90` | Seconds a phone that lost its connection keeps its place in the lobby (`0` = removed at once). |
| `DEMO` | `1` | Demo mode on the join page: watch bots play a 60 s demo of a game without a room code. `0` switches it off. |
| `DEMO_STARTS` | `8` | Demo starts per minute and IP (at most 4 demos run at the same time, one per IP). |
| `NEW_PROFILES` | `0` | `1`: new lobbies let phones create new profiles. Off by default: phones pick an existing profile or play as a guest; the VIP can switch it on per lobby (🆕). |
| `START_GOLD` | `0` | Gold every new profile starts with. |
| `AUTH_LIMIT` | `10` | Wrong lobby codes per minute and IP before the IP has to wait (also: 40 per hour). |
| `PROFILE_LIMIT` | `30` | New profiles per hour and IP. |
| `REPORT_URL` | `https://github.com/teasit/partyslop` | GitHub repository for problem reports from VIP phones (🚩). Empty = no report button. |
| `DISCORD`, `DISCORD_*` | `0` | The optional [Discord bot](docs/discord-bot.md#environment-variables). |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `MODERATOR_*` | – | The optional [AI moderator](docs/ai-moderator.md#environment-variables). |

The folders of the mounts can be moved with `DATA_DIR`, `QUESTIONS_DIR`, `AVATARS_DIR`,
`EMOTES_DIR`, `MUSIC_DIR`, `DRAWINGS_DIR`, `SONGS_DIR`, `FIGURES_DIR` and `CONTENT_DIR`.

## Mounts

Folders mounted into the container to share content with partyslop. Everything except `/data` is
optional. The format of each share is described in its own document:

| Path | Content | Format |
|------|---------|--------|
| `/data` | Database (`db.json`: profiles, stats, achievements, devices), uploaded avatars, image and map cache, TLS certificate, Bowling training data. **Back this up.** Writable; the container fixes its owner on start (`PUID`/`PGID`). | managed by partyslop |
| `/questions` | Your own estimation questions (Schätzomat, Quiz Poker). | [Question files](docs/shares/questions.md) |
| `/avatars` | Picture gallery for profile images (e.g. a NAS folder). | [Avatar gallery](docs/shares/avatars.md) |
| `/emotes` | Custom emote images, optionally with an emotion. | [Emotes](docs/shares/emotes.md) |
| `/music` | Downloaded songs + `library.json`, and your own audio files (Song Quiz). Writable. | [Song Quiz → Music](docs/games/song-quiz.md#music-music) |
| `/drawings` | Kritzeln pictures saved by VIPs. Writable (e.g. a NAS share). | [Kritzeln → Saved pictures](docs/games/kritzeln.md#saved-pictures-drawings) |
| `/songs` | Your own song lists (Song Quiz). | [Song Quiz → Song lists](docs/games/song-quiz.md#song-lists-songs) |
| `/figures` | Your own figures for „Wer bin ich?“ (`*.txt` + pictures). | [Wer bin ich? → Own figures](docs/games/wer-bin-ich.md#own-figures-figures) |
| `/content` | Your own content for the other games (one sub folder per game), Karaoke songs and shop items. | [Content files](docs/shares/content.md), [Karaoke songs](docs/games/karaoke.md#songs-contentkaraoke), [Shop items](docs/shares/shop-items.md) |
| `/config` | `youtube-cookies.txt` (optional). | [Song Quiz → YouTube cookies](docs/games/song-quiz.md#youtube-cookies-config) |

Text content is rescanned whenever the lobby is opened (or shows the game) – no restart needed.
Images (avatars, emotes, shop items) are read on start. Examples of every share:
[`mounts/`](mounts/).

### Unraid

Add the container with repository `ghcr.io/teasit/partyslop:latest`, paths `/data`, `/music` (and
optionally `/questions`, `/avatars`, `/emotes`, `/drawings`, `/songs`, `/figures`, `/content`,
`/config`) under `/mnt/user/appdata/partyslop/…`, and the variables `PUID=99`, `PGID=100`. With a
custom `br0` network and its own IP, open `http://<ip>:8081` for the admin page (create a VIP
first), `http://<ip>:8080` → *Hosten* for the host screen, and set `PUBLIC_URL` to the address
phones use (e.g. `http://<ip>:8080` or your reverse-proxy URL).

### Reverse proxy (optional)

When exposing the player port via nginx, Caddy, Traefik etc., make sure WebSockets on `/ws`
are forwarded and set `TRUST_PROXY=1` and `PUBLIC_URL`. Caddy example:

```
party.example.com {
  reverse_proxy partyslop:8080
}
```

## Documentation

| | |
|-|-|
| [Features](docs/features.md) | profiles, avatars, shop, gold, achievements, arcade, emotes, teams, audience, TV view, VIPs, 18+/SFW, demo mode, security |
| [AI moderator](docs/ai-moderator.md) | a voice that comments on the games (Claude / OpenAI): setup, cost, privacy |
| [Discord bot](docs/discord-bot.md) | posts open lobbies to Discord channels |
| [Content files](docs/shares/content.md) | the common format of all text content |
| [Development](docs/development.md) | running without Docker, debugging, tests, project layout, translations, CI |
| [Writing a game](server/games/README.md) | the game module contract |

## License & legal

PARTY SLOP is free software under the [GNU Affero General Public License v3.0 or later](LICENSE)
(© 2026 teasit). If you run a modified version for others over a network, the AGPL requires you
to offer them its source code. The license does not cover the name "PARTY SLOP": forks
please use their own name (see [LICENSE](LICENSE)).

**Independent project.** PARTY SLOP is not affiliated with, endorsed or sponsored by Jackbox
Games, Inc., Sony Interactive Entertainment, Nintendo, Hasbro, GeoGuessr AB, YouTube/Google,
Docker, Inc. or any other company. All product names and trademarks mentioned in the code, docs
and content belong to their owners and are used only to describe or compare.

**Original games and content.** The games are original implementations of common party-game
mechanics and traditional games (Durak, Nine Men's Morris, pairs). Code, pixel art, chiptune
music and the bundled questions, prompts and word lists were written for this project. If you
believe something here infringes your rights, please
[open an issue](https://github.com/teasit/partyslop/issues) and it will be removed.

**Your media, your responsibility.** PARTY SLOP ships no commercial music, videos or karaoke
songs. Song lists only name songs (artist, title, year). Audio comes from files you provide or,
optionally, from YouTube via [yt-dlp](https://github.com/yt-dlp/yt-dlp) or the YouTube embed:
downloading may breach YouTube's terms of service and, depending on your country, copyright law.
Use it only where you are allowed to, for private use at your own party; your own audio files
(`MUSIC_MODE=stream` or files in `/music`) avoid downloads altogether. The same goes for
UltraStar karaoke files and their audio, which you add yourself. Pictures for *Wer bin ich?* are
loaded from Wikipedia/Wikimedia Commons at runtime and stay under their authors' licenses
(`FACE_LOOKUP=0` turns this off).
