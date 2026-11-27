# PARTYPACK 🎮

Self-hosted pixel-art party minigames for game nights, in the spirit of Jackbox:
the **host screen** runs in a browser (TV, beamer or screen share), and every player
uses their **smartphone as the controller**. Everyone joins by scanning a QR code.

The UI is German, translations can be added (see [Translations](#translations)).

## Features

- **Schätzomat**, a numeric estimation quiz: the closest answer wins, the exact answer gets a bonus.
  The music gets faster the closer the timer gets to zero. The host picks the number of rounds,
  the answer time and any combination of question categories (6 built-in + your own files).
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

### Volumes

| Path | Content |
|------|---------|
| `/data` | Database (`db.json`: profiles, stats, achievements, devices), uploaded avatars, image cache. **Back this up.** The container runs as user `node` (uid 1000), so a bind-mounted folder must be writable for uid 1000 (`chown 1000 ./data`). |
| `/questions` | Your own question files (`*.txt`, subfolders allowed). Rescanned every time the lobby is opened, no restart needed. |
| `/avatars` | Picture gallery for profile images (jpg/png/webp/gif/avif). Downscaled to 128×128 on start. |
| `/emotes` | Custom emote images, added after the emoji emotes. Downscaled to 32×32 on start (pixel look). |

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

Frage | Antwort | Einheit (optional) | Info / Fun-Fact (optional)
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
