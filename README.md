# PARTY SLOP 🎮

![GitHub Release](https://img.shields.io/github/v/release/teasit/partyslop)
![Docker Build Status](https://img.shields.io/github/actions/workflow/status/teasit/partyslop/docker.yml?logo=docker&label=beta%20build&branch=main)
![Tests](https://img.shields.io/github/actions/workflow/status/teasit/partyslop/tests.yml?logo=nodedotjs&label=tests&branch=main)

Self-hosted pixel-art party minigames for game nights, inspired by classic couch party games:
the **host screen** runs in a browser (TV, beamer or screen share), and every player
uses their **smartphone as the controller**. Everyone joins by scanning a QR code.

<a href="docs/features.md"><img src="docs/partyslop.svg" alt="PARTYSLOP – minigames for the TV: phones as game pads, 19 games, pixel avatars, gold and shop, achievements, chiptune, AI moderator, arcade, VIP remote, teams and audience, Discord bot, self-hosted" width="100%"></a>

All features in detail: [docs/features.md](docs/features.md).

## Games

|     | Game          | Docs                                            |
| --- | ------------- | ----------------------------------------------- |
| 🔢  | Schätzomat    | [schaetzomat.md](docs/games/schaetzomat.md)     |
| 🃏  | Quiz Poker    | [quiz-poker.md](docs/games/quiz-poker.md)       |
| 🎵  | Song Quiz     | [song-quiz.md](docs/games/song-quiz.md)         |
| 🤥  | Lügenbaron    | [luegenbaron.md](docs/games/luegenbaron.md)     |
| 🏷️  | Preisfieber   | [preisfieber.md](docs/games/preisfieber.md)     |
| 🖍️  | Kritzeln      | [kritzeln.md](docs/games/kritzeln.md)           |
| 🤐  | Wortverbot    | [wortverbot.md](docs/games/wortverbot.md)       |
| 🗺️  | Kartenraten   | [kartenraten.md](docs/games/kartenraten.md)     |
| 🤡  | Dummkopf      | [dummkopf.md](docs/games/dummkopf.md)           |
| 🎤  | Pointen Duell | [pointen-duell.md](docs/games/pointen-duell.md) |
| 🥗  | Wortsalat     | [wortsalat.md](docs/games/wortsalat.md)         |
| 📻  | Reimschlacht  | [reimschlacht.md](docs/games/reimschlacht.md)   |
| 🕵️  | Wer bin ich?  | [wer-bin-ich.md](docs/games/wer-bin-ich.md)     |
| 🃏  | Pärchenjagd   | [paerchenjagd.md](docs/games/paerchenjagd.md)   |

More games are still being tested (beta): they are only in the `:beta` image (or with
`BETA_GAMES=1`) and marked **BETA** in the game selection. Their pages are in
[docs/games/](docs/games/); a game gets its row here when it leaves beta.
All games share the pixel avatars, podium, stats and achievements. Every game page links to a
developer doc on how the game is built.

## Quick start

```bash
docker run -d --name partyslop \
  -p 8080:8080 \
  -p 192.168.1.10:8081:8081 \
  -v ./data:/data \
  -v ./questions:/questions:ro \
  -v ./emotes:/emotes \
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
Every pull request also gets an image named after its branch (`feat/chromecast-host` →
`:feat-chromecast-host`), updated with every push and deleted when the PR is closed – for
testing a change before it is merged.

First run: open the admin page `http://<server-lan-ip>:8081` and create a **VIP** (name + 4–8
digit PIN). Then open `http://<server>:8080` on the TV/laptop, choose **HOSTEN**, tap your VIP
and enter the PIN – the TV shows the new lobby at `/host/ABCDE`. Click **PRESS START** (browsers
only allow audio after a click) and let everyone scan the QR code (`/join/ABCDE`). On a TV browser
without a mouse, a [VIP phone](docs/features.md#vips-hosting-and-remote-control) can run
everything; press any key on the TV remote once to enable sound.

See [`docker-compose.yml`](docker-compose.yml) for a complete example. To run it without Docker,
see [Development](docs/development.md#running-without-docker).

## Ports & security

| Port                       | Purpose                                                                                                                                               | Exposure                                                              |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `8080`                     | The app: start page (HOST / JOIN), phones (`/join/<code>`), host screens of VIPs (`/host/<code>`), read-only TV view (`/tv/<code>`), REST + WebSocket | may be published to the internet (ideally behind a TLS reverse proxy) |
| `8081`                     | Admin page: profiles (VIP on/off, delete, new VIP), open lobbies & games (end them), Discord bot, AI moderator usage, version                         | **LAN only**                                                          |
| `HTTPS_PORT` (e.g. `8443`) | Optional: the player app over HTTPS, see [HTTPS](#https-microphone--motion-sensors)                                                                   | like `8080`                                                           |

## HTTPS (microphone & motion sensors)

Browsers only give web pages the **microphone** ([Karaoke](docs/games/karaoke.md)) and the
**motion sensors** ([Bowling](docs/games/bowling.md),
[Schnappschuss Spektakel](docs/games/schnappschuss-spektakel.md)) on secure pages. For all games to work correctly, either:

- set `HTTPS_PORT=8443` (and publish the port): the server creates a self-signed certificate,
  the QR code leads to `https://<server>:8443/…`, every phone confirms the browser warning once
  ("Erweitert → Weiter zu …"); or
- use a reverse proxy with a real certificate (`PUBLIC_URL=https://…`) and `TRUST_PROXY=1`, or pass your own certificate with `TLS_CERT`/`TLS_KEY`.

## Environment variables

| Variable               | Default         | Description                                                                                                                                                                                            |
| ---------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GAME_LANG`            | `de`            | Currently only English `en` and German `de` are available. See also [translations](docs/development.md#translations).                                                                                  |
| `PUBLIC_URL`           | –               | Address phones use to reach the player port, e.g. `https://party.example.com`. Used for the QR code. If unset, it is derived from the address the host screen was opened with.                         |
| `HTTPS_PORT`           | `0` (off)       | Serves the player app on this port over HTTPS as well; the QR code then points there.                                                                                                                  |
| `TLS_CERT` / `TLS_KEY` | –               | Own certificate + key (PEM files). Without them a self-signed certificate is created once in `/data/tls`.                                                                                              |
| `TRUST_PROXY`          | `0`             | Set to `1` when a reverse proxy sits in front of the player port (uses `X-Forwarded-For/-Proto`, sets `Secure` cookies on HTTPS).                                                                      |
| `DISCORD_TOKEN`        | -               | See also: [Discord bot](docs/discord-bot.md)                                                                                                                                                           |
| `DISCORD`              | `0`             | See also: [Discord bot](docs/discord-bot.md)                                                                                                                                                           |
| `ANTHROPIC_API_KEY`    | -               | Used for live text commentary generation. See also: [AI moderator](docs/ai-moderator.md)                                                                                                               |
| `OPENAI_API_KEY`       | -               | Used for live voiceover of text commentary. See also: [AI moderator](docs/ai-moderator.md)                                                                                                             |
| `PUID` / `PGID`        | `1000` / `1000` | User/group the server runs as. On start the container makes the writable mounts (`/data`, `/music`, `/drawings`) belong to them. **Unraid: `99` / `100`** (nobody:users). Don't combine with `--user`. |

All other settings (ports, timeouts, music, demo mode, limits, Discord, AI moderator, …) are
listed in [Configuration](docs/configuration.md).

## Mounts

Folders mounted into the container to share content with partyslop. Everything except `/data` is
optional. The format of each share is described in its own document:

| Path         | Content                                                                                                                                                                                                                          | Format                                                                                                                                        |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `/data`      | Database (`db.json`: profiles, stats, achievements, devices), uploaded avatars, image and map cache, TLS certificate, Bowling training data. **Back this up.** Writable; the container fixes its owner on start (`PUID`/`PGID`). | managed by partyslop                                                                                                                          |
| `/questions` | Your own estimation questions (Schätzomat, Quiz Poker).                                                                                                                                                                          | [Question files](docs/shares/questions.md)                                                                                                    |
| `/emotes`    | Emotes: your pictures plus the emoji list and settings from the admin page (writable).                                                                                                                                           | [Emotes](docs/shares/emotes.md)                                                                                                               |
| `/music`     | Downloaded songs + `library.json`, and your own audio files (Song Quiz). Writable.                                                                                                                                               | [Song Quiz → Music](docs/games/song-quiz.md#music-music)                                                                                      |
| `/drawings`  | Kritzeln pictures saved by VIPs. Writable (e.g. a NAS share).                                                                                                                                                                    | [Kritzeln → Saved pictures](docs/games/kritzeln.md#saved-pictures-drawings)                                                                   |
| `/songs`     | Your own song lists (Song Quiz).                                                                                                                                                                                                 | [Song Quiz → Song lists](docs/games/song-quiz.md#song-lists-songs)                                                                            |
| `/figures`   | Your own figures for „Wer bin ich?“ (`*.txt` + pictures).                                                                                                                                                                        | [Wer bin ich? → Own figures](docs/games/wer-bin-ich.md#own-figures-figures)                                                                   |
| `/content`   | Your own content for the other games (one sub folder per game), Karaoke songs and shop items.                                                                                                                                    | [Content files](docs/shares/content.md), [Karaoke songs](docs/games/karaoke.md#songs-contentkaraoke), [Shop items](docs/shares/shop-items.md) |
| `/config`    | `youtube-cookies.txt` (optional).                                                                                                                                                                                                | [Song Quiz → YouTube cookies](docs/games/song-quiz.md#youtube-cookies-config)                                                                 |

Text content is rescanned whenever the lobby is opened (or shows the game) – no restart needed.
Images (emotes, shop items) are read on start; emotes are also managed on the admin page (upload, sticker editor, rescan). Examples of every share:
[`mounts/`](mounts/).

## Documentation

|                                          |                                                                                                                           |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| [Configuration](docs/configuration.md)   | all environment variables                                                                                                 |
| [Features](docs/features.md)             | profiles, avatars, shop, gold, achievements, arcade, emotes, teams, audience, TV view, VIPs, 18+/SFW, demo mode, security |
| [AI moderator](docs/ai-moderator.md)     | a voice that comments on the games (Claude / OpenAI): setup, cost, privacy                                                |
| [Discord bot](docs/discord-bot.md)       | posts open lobbies to Discord channels                                                                                    |
| [Content files](docs/shares/content.md)  | the common format of all text content                                                                                     |
| [Development](docs/development.md)       | running without Docker, debugging, tests, project layout, translations, CI                                                |
| [Writing a game](server/games/README.md) | the game module contract                                                                                                  |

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
UltraStar karaoke files and their audio, which you add yourself. Pictures for _Wer bin ich?_ are
loaded from Wikipedia/Wikimedia Commons at runtime and stay under their authors' licenses
(`FACE_LOOKUP=0` turns this off).
