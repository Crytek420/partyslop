# Configuration

All settings are environment variables of the container (see the
[`docker-compose.yml`](../docker-compose.yml) for an example). The most important ones are also
listed in the [README](../README.md#environment-variables).

## Environment variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PUBLIC_URL` | – | Address phones use to reach the player port, e.g. `https://party.example.com`. Used for the QR code. If unset, it is derived from the address the host screen was opened with. |
| `PUBLIC_PLAYER_PORT` | `PLAYER_PORT` | Player port as seen from the LAN when Docker maps it to a different port (only without `PUBLIC_URL`). |
| `HTTPS_PORT` | `0` (off) | Serves the player app on this port over HTTPS as well; the QR code then points there. |
| `PUBLIC_HTTPS_PORT` | `HTTPS_PORT` | HTTPS port as seen from the LAN when Docker maps it differently. |
| `TLS_CERT` / `TLS_KEY` | – | Own certificate + key (PEM files). Without them a self-signed certificate is created once in `/data/tls`. |
| `PLAYER_PORT` / `HOST_PORT` | `8080` / `8081` | Ports inside the container (app / admin page). |
| `APP_VERSION` / `IMAGE_TAG` / `GIT_SHA` | set by CI | Shown on the admin page and as the Discord bot's status: the release (e.g. `0.1.0`, bot: `v0.1.0`), the branch of a pull-request image (`IMAGE_TAG`, e.g. `feat-xyz`), otherwise channel and commit of the image (`beta-abc1234`). |
| `RELEASE_CHANNEL` | set by CI | `stable` in `:latest`/release images, `beta` in `:beta`. Decides whether beta games are offered. |
| `BETA_GAMES` | `0` | `1` also offers the games still in testing (marked **BETA** in the game selection) on a release image; `0` hides them on `:beta`. |
| `EMOTES` | `😂,❤️,🔥,…` | Comma-separated emoji list for the emote bar, optionally with an emotion (`😎=proud`), see [Emotes](shares/emotes.md). |
| `HOST_ALLOW` | `private` | Who may open the admin port: `private` (RFC1918, loopback, link-local, CGNAT/Tailscale), `any`, or IPs/CIDRs, comma-separated (may include `private`). |
| `TRUST_PROXY` | `0` | Set to `1` when a reverse proxy sits in front of the player port (uses `X-Forwarded-For/-Proto`, sets `Secure` cookies on HTTPS). |
| `GAME_LANG` | `de` | Language of UI and built-in content (`de`, `en`). Games without content in that language are greyed out. |
| `MUSIC_MODE` | `auto` | Song Quiz audio source: `download`, `stream` or `auto`, see [Song Quiz](games/song-quiz.md#music-music). |
| `MUSIC_PRELOAD` | `1` | Download/resolve all songs of all lists in the background. `0` = fetch when a Song Quiz starts. |
| `YTDLP_COOKIES` | `/config/youtube-cookies.txt` | Optional YouTube cookies, see [Song Quiz](games/song-quiz.md#youtube-cookies-config). |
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
| `DISCORD`, `DISCORD_*` | `0` | The optional [Discord bot](discord-bot.md#environment-variables). |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `MODERATOR_*` | – | The optional [AI moderator](ai-moderator.md#environment-variables). |

## Mount folders

The folders of the [mounts](../README.md#mounts) can be moved with `DATA_DIR`, `QUESTIONS_DIR`,
`EMOTES_DIR`, `MUSIC_DIR`, `DRAWINGS_DIR`, `SONGS_DIR`, `FIGURES_DIR` and
`CONTENT_DIR`.
