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
| 🤥 | **Lügenbaron**: an obscure question with a surprising true answer. Everyone types a believable lie, then everybody hunts for the truth among all answers. Points for finding the truth and for everyone who falls for your lie. The audience votes along, the host can censor answers. | 2–12 |
| 🏷️ | **Preisfieber**: guess prices and fees – the closest guess *without going over* wins. | 1–24 |
| 🖍️ | **Kritzeln**: one player draws a secret word on their phone, live on the TV and on everyone's phone; the others type guesses. Letter hints over time, the faster the more points, the drawer scores for every correct guess, "knapp daneben!" hints for almost-right guesses. Everyone draws once per round. VIPs can save the picture of a turn as PNG (`/drawings`, e.g. a NAS share). | 2–16 |
| 🤐 | **Wortverbot**: team game. The explainer sees a term and the words they must not say; their team guesses out loud, the other teams watch the same card on their phones and hit the buzzer. | 4–24 |
| 🗺️ | **Kartenraten**: where is that place (or: where was this photo taken)? Drop a pin on a pixel map of Germany, Europe or the world; up to 1000 points by distance. | 1–24 |
| 🤡 | **Dummkopf**: the card game Durak (36 cards, throw-in variant). Get rid of your cards – the last one holding cards is the Dummkopf. Optional **Schummeln** mode: illegal cards are accepted, call "Schummel!" before the bout ends to catch the cheater. | 2–6 |
| ⚪ | **Mühle**: the classic board game (Nine Men's Morris) for two – place, move, close mills, take stones; optional flying with three stones. With more players, random pairs play **in parallel** (up to 4 boards, all shown on the TV; with an odd number one player sits out). Ends when every board is decided. | 2–8 |
| 🎤 | **Pointen Duell**: complete funny sentences. Every prompt goes to two players, their answers face off on the TV and everybody else votes for the funnier one (all votes = POINTE! bonus). The final round: everybody answers the same prompt. | 3–12 |
| 🥗 | **Wortsalat**: everybody answers icebreakers (at least five words), the sentences are cut into word tiles and dealt to the other phones. With those tiles (and the words of the question) players answer real questions; two answers face off and everybody else votes. Words of three different players in one answer earn the MIX bonus, and whoever supplied the words of a winning answer gets a share. | 3–10 |
| 📻 | **Reimschlacht**: rap battles. Every round the players are paired up on a topic ("Battle im Baumarkt"; three in one battle with an odd number). First you give your opponent two words – they end up at the end of the setup lines of their verse, so they have to rhyme on them (pick mean ones). Then you write the punchlines of your own verse; the phone shows live whether a line rhymes. The TV performs the battles over a chiptune boom-bap beat, word by word, with the avatars on a stage – and **raps them out loud** if the server has an OpenAI key (see [AI moderator](#ai-moderator)). Everybody else throws 🔥 and 🍅 and votes: points per vote, for the win, for every punchline that rhymes, all votes = MIC DROP. | 3–10 |
| 🕵️ | **Wer bin ich?**: a mystery figure (pop culture, music, film, politics, fiction, sports legends) is described hint by hint while a question-mark avatar waits on the TV. Everybody has one guess per hint; the round always runs to the end, ending with the name popping in letter by letter. Earlier = more points, the quickest players get a bonus. At the end the figure's face is revealed on the avatar. | 1–24 |
| 🃏 | **Pärchenjagd**: pairs on the TV. Tap two cards on your phone; a pair scores and you go again, a miss turns them back. **Jeder gegen jeden** (the next player is at turn after a miss) or **two teams** (everybody in the team at turn may flip any card – agree out loud who taps). Number of pairs (4–30) and time per card are configurable. | 1–16 |
| 🎳 | **Bowling**: the phone is the ball (Wii Sports style, without an IR camera – gyroscope and accelerometer only). Hold the red circle, swing back, swing forward and let go when the arm points straight down; twist the wrist for a hook, ◀ ▶ on the phone set the start position. The TV (PixiJS, neon pixel alley) shows your avatar from behind with a live red aiming line while you swing, the run-up and throw, then follows the rolling (and spinning) ball into the pins (simple physics: hook, gutters, flying pins), with 10 pixel celebrations (strike, double, turkey, hambone, spare, split converted, split, gutter, miss, so close), reactions of the avatar and a scoreboard TV at the ceiling. 1–10 frames, standard 10-pin scoring. Phones without motion sensors (or without [HTTPS](#karaoke--microphone--https)) are marked in the lobby and play by swiping. **Trainingsmodus** (setting): every throw gets a target, the phones save their raw sensor data per throw and the players tell how it went – download on the admin page, to tune the throw detection. | 1–8 |
| 📸 | **Schnappschuss Spektakel**: everybody runs through a Black Forest at the same time and photographs the others. The phone is a game pad (held sideways): joystick left (a light push only turns the camera), shutter right, and tilting the phone points the camera up or down – the forest is hilly, so a player on the slope above you needs the camera tilted up (no sensors: a slider). The TV (PixiJS) shows the whole map from above – hill-shaded terrain, firs, a timber-framed manor on its plateau with rose garden, kitchen garden and hedge maze, shacks with gardens, creek and pond – with every player's camera cone. A photo flashes; whoever is in the frame and not hidden behind trees, hedges, buildings or the hill counts: 1 point, +1 from the front, +2 for the first photo of a player (the album). Then the flash charges (5 s by default). The phone shows a small viewfinder with the faces in front of the camera and marks on the tilt gauge where they are. | 2–8 |

| 🎙️ | **Karaoke**: the phone is the microphone, the TV shows scrolling notes (SingStar style) and lyrics with a syllable wipe. Scored by pitch (octave independent, golden notes, line bonus, automatic latency calibration) and/or by the audience with 1–5 stars. Modes: **Bühne frei** (solo, the others rate), **Duett** (pairs change every round; with an odd number one player is jury chair and counts double), **Battle** (everyone sings at once). UltraStar songs from `/content/karaoke`; the original vocals are turned down live. Needs [HTTPS](#karaoke--microphone--https) for the microphone. | 2–12 |

All games share the question/song pools, the pixel avatars, podium, stats and achievements.

## Features

- **Profiles** with name, color and face: a selfie cut out with a **circle or lasso editor**,
  or a picture from a **gallery folder** (e.g. mounted from a NAS). Profiles survive lost cookies:
  players simply pick their (offline) profile again.
- **Pixel avatars** in poses (idle, happy, laughing, proud, thinking, surprised, angry,
  disappointed, sad) with arm/body motion and a matching pixel face, a crown animation for the
  winner. Optionally an **own selfie per emotion**; without it the normal selfie is used, and
  without any selfie the pixel face.
- **Body builds** (slim, normal, fat) – torso, arms, legs and all gear adapt.
- **Accessory shop** in the profile editor: hats (incl. halo, devil horns, unicorn horn), hairstyles (afro, golden spikes, mohawk, mullet …), glasses, outfits (six-pack, knight armour,
  fast-food uniform, pastor, straitjacket …), capes and boots, plus **titles**
  (any unlocked achievement shown under the name). Own pixel art: see below.
- **Gold**: every finished game with 2+ players pays out a prize pool of 25 gold per player,
  split by final place (4 players: 36 / 29 / 21 / 14 – the last place always gets something,
  ties share). Items cost 30 gold each (`ITEM_PRICE` in `shared/items.ts`): one win ≈ one item.
  The shop shows 🪙 prices, ✔ bought items and 🏆 achievement rewards; rewards stay a secret „?“
  until unlocked (the propeller hat: play your first game). An item is made a reward with
  `unlock: { achievement: '<game>:<id>' }` or given an own price with `price: n` in
  `shared/items.ts`. Achievements that follow from the stats (e.g. 10 games) are also granted
  when a phone connects – so new ones reach old profiles, with their items.
- **Stats & achievements** per profile, defined by each game. Shown on the phone (profile
  icon top right) and after every game.
- **Arcade** 🕹️ (next to the profile icon on the phone): single-player minigames for waiting
  times – between games or while the others take their time. *Korbwurf* (flick the ball into
  a basket that swings faster the more you score; one miss resets the score), *Hüpfer*
  (jump from platform to platform, hold left/right to steer) and *Hühnerschreck* (a 60-second
  shooting gallery: tap the chickens flying across a night sky – the smaller and farther, the
  more points, a rare golden one is worth 50 – with six shells, tap the strip at the bottom
  to reload). They run on the phone only; the
  best score per game is kept in the profile, each has a hidden achievement. When the party
  needs the player again (a new game screen), the arcade shows a „Zum Spiel“ button.
- **Emote spam**: players tap emojis that float up on the host screen. Configurable emoji
  list plus custom images. Emotes with an emotion make the sender's avatar act it out wherever
  it is visible on the TV (lobby, podium, game screens) – one reaction at a time: while it plays,
  further emotes of that player don't queue up.
- **8-bit everything**: pixel fonts, pixel UI, and chiptune music/SFX synthesized live with
  WebAudio (no audio files).
- **Teams** for team games: players pick a team color on their phone; the host changes the
  number of teams, shuffles, or clicks an avatar to move a player.
- **Audience mode**: players can choose *Nur zuschauen* in the lobby, and everyone above a game's
  player limit (or joining a running card game) watches. Games can let the audience vote or
  guess along without points.
- **VIPs host and remote-control**: VIP profiles (made on the admin page, protected by a PIN
  stored as a salted scrypt hash) are the only ones that can open a lobby (**HOST** on the start
  page). On their phone they pick the game, change settings, start, skip, abort and toggle the TV's
  sound – so the TV browser needs no mouse. VIP profiles show up in the profile picker with a ⭐
  but can only be taken with their PIN.
- **Brute force protection** (bots guessing lobby codes or PINs): only failed attempts count, so
  a whole party behind one IP joins without trouble. Too many wrong codes lock the IP (1 min /
  1 h), 5 wrong PINs lock that profile's PIN login for 15 minutes (from any IP), too many wrong
  PINs lock the IP for an hour; every failed attempt is answered with a short delay, and new
  profiles per IP are limited.
- **Demo mode**: on the join page anybody can watch a 60-second demo of any game, played by
  four bots in an isolated room (no room code, nothing is stored; `DEMO=0` switches it off).
- One Docker image, **two ports**: the app (start page, phones, host screens – internet OK) and
  the admin page (LAN only).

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
  -v ./content:/content:ro \
  -v ./config:/config:ro \
  ghcr.io/teasit/partypack:main
```

First run: open the admin page `http://<server-lan-ip>:8081` and create a **VIP** (name + 4–8
digit PIN). Then open `http://<server>:8080` on the TV/laptop, choose **HOSTEN**, tap your VIP
and enter the PIN – the TV shows the new lobby at `/host/ABCDE`. Click **PRESS START** (browsers
only allow audio after a click) and let everyone scan the QR code (`/join/ABCDE`). On a TV browser without a
mouse, a [VIP phone](#vip-remote-control) can run everything; press any key on the TV remote
once to enable sound.

See [`docker-compose.yml`](docker-compose.yml) for a complete example.

### Ports & security

| Port | Purpose | Exposure |
|------|---------|----------|
| `8080` | The app: start page (HOST / JOIN), phones (`/join/<code>`), host screens of VIPs (`/host/<code>`), REST + WebSocket | may be published to the internet (ideally behind a TLS reverse proxy) |
| `8081` | Admin page: profiles (VIP on/off, delete, new VIP), open lobbies & games (end them), version | **LAN only** |
| `HTTPS_PORT` (e.g. `8443`) | Optional: the player app over HTTPS (needed for the Karaoke microphone) | like `8080` |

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
laptop that slept) opens the lobby again with the same code. In the *Spieler* dialog the host
can sign out single players or all devices of the lobby.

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
countdown goes on where it stopped. Real-time games (Karaoke, Bowling, Snapshot) can't be paused.

### Environment variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PUBLIC_URL` | – | Address phones use to reach the player port, e.g. `https://party.example.com`. Used for the QR code. If unset, it is derived from the address the host screen was opened with. |
| `PUBLIC_PLAYER_PORT` | `PLAYER_PORT` | Player port as seen from the LAN when Docker maps it to a different port (only without `PUBLIC_URL`). |
| `HTTPS_PORT` | `0` (off) | Serves the player app on this port over HTTPS as well; the QR code then points there. Phones only allow the microphone (Karaoke) on HTTPS. |
| `PUBLIC_HTTPS_PORT` | `HTTPS_PORT` | HTTPS port as seen from the LAN when Docker maps it differently. |
| `TLS_CERT` / `TLS_KEY` | – | Own certificate + key (PEM files). Without them a self-signed certificate is created once in `/data/tls`. |
| `PLAYER_PORT` / `HOST_PORT` | `8080` / `8081` | Ports inside the container (app / admin page). |
| `APP_VERSION` / `GIT_SHA` | set by CI | Shown on the admin page: the release (`v*` tags), otherwise the commit of the image. |
| `EMOTES` | `😂,❤️,🔥,…` | Comma-separated emoji list for the emote bar. An emoji can carry an emotion that the sender's avatar acts out on the TV: `😎=proud`, `🔥=none` (common emojis like 😂 🤔 😡 😢 have defaults). Emotions: `happy`, `laughing`, `proud`, `thinking`, `surprised`, `angry`, `sad`, `disappointed`. |
| `HOST_ALLOW` | `private` | Who may open the admin port: `private` (RFC1918, loopback, link-local, CGNAT/Tailscale), `any`, or IPs/CIDRs, comma-separated (may include `private`). |
| `TRUST_PROXY` | `0` | Set to `1` when a reverse proxy sits in front of the player port (uses `X-Forwarded-For/-Proto`, sets `Secure` cookies on HTTPS). |
| `GAME_LANG` | `de` | UI language (file in `i18n/`). |
| `MUSIC_MODE` | `auto` | Song Quiz audio source: `download` (yt-dlp downloads audio into `/music`), `stream` (play via the YouTube embed in the host browser, only video ids are resolved), `auto` (download, stream if a download fails). |
| `MUSIC_PRELOAD` | `1` | Download/resolve all songs of all lists in the background (on start and whenever the lobby is opened). With `0`, songs are fetched when a Song Quiz is started. |
| `YTDLP_COOKIES` | `/config/youtube-cookies.txt` | Optional YouTube cookies (see below). |
| `YTDLP_UPDATE` | `0` | `1` runs `yt-dlp -U` on every start – recommended, YouTube changes often. |
| `YTDLP_ARGS` | – | Extra yt-dlp arguments, e.g. `--extractor-args youtube:player_client=web`. |
| `PUID` / `PGID` | `1000` / `1000` | User/group the server runs as. On start the container makes `/data` and `/music` belong to them. **Unraid: `99` / `100`** (nobody:users). Don't combine with `--user`. |
| `FACE_LOOKUP` | `1` | Fetch pictures from Wikipedia (once, cached in `/data/cache`): faces for „Wer bin ich?“ and photos for the Kartenraten photo mode. `0` = no internet lookups; figures without a local picture get a plain head, places are shown by name. |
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
| `REPORT_URL` | `https://github.com/teasit/partypack` | GitHub repository for problem reports from VIP phones (🚩). Empty = no report button. |
| `CONTENT_DIR` | `/content` | Folder with your own content for the newer games (one sub folder per game, see [Content files](#content-files-of-the-newer-games)). |
| `DISCORD` | `0` | `1` starts the [Discord bot](#discord-bot) that posts open lobbies. |
| `DISCORD_TOKEN` | – | Bot token from the Discord Developer Portal (required with `DISCORD=1`). |
| `DISCORD_CLIENT_ID` | from the token | Application id for the invite link (only needed if it can't be read from the token). |
| `DISCORD_AVATARS` | `1` | `0` = the roster picture in Discord shows color tiles with initials instead of the players' selfies. |
| `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` | – | Switches on the [AI moderator](#ai-moderator) (Claude or OpenAI). **The voice needs an OpenAI key** – with a Claude key only there are subtitles. With both, Claude writes and OpenAI speaks. |
| `MODERATOR_API_KEY` + `MODERATOR_PROVIDER` | – | Alternative to the two keys above: one key, provider `anthropic` or `openai` (keys starting with `sk-ant-` are detected). |
| `MODERATOR_MODEL` | `claude-opus-5-5` / `gpt-4.1-mini` | Chat model of the moderator (must understand images for Kritzeln). |
| `MODERATOR_EFFORT` | `low` | Claude only: thinking effort (`low` / `medium` / `high`) – low keeps comments quick. |
| `MODERATOR_TTS` | `auto` | Voice: `openai` (needs an OpenAI key), `browser` (the TV browser's own speech synthesis – missing in many browsers, e.g. on Linux), `off` (subtitles only). `auto` = OpenAI if there is an OpenAI key, otherwise subtitles only. |
| `MODERATOR_PRICE_IN` / `MODERATOR_PRICE_OUT` | price table | Cost estimate on the admin page: USD per million input / output tokens (needed for models the table doesn't know). |
| `MODERATOR_TTS_PRICE` | `15` | … and USD per million characters of speech. |
| `MODERATOR_LOBBY_SECONDS` | `60` | In the lobby the moderator makes a remark this often (about the players or the wait); `0` = off. At most 20 in a row. |
| `MODERATOR_TTS_MODEL` | `gpt-realtime-2.1-mini` | OpenAI speech model. `gpt-realtime-*` speaks over the Realtime API; `gpt-4o-mini-tts` / `tts-1` use the old speech API (shut down by OpenAI on 2027-01-06). |
| `MODERATOR_MAX_PER_HOUR` | `120` | At most this many comments per hour – all lobbies together, `0` = no limit. |
| `MODERATOR_MAX_PER_DAY` | `600` | At most this many comments per day (stored in `db.json`, survives restarts), `0` = no limit. |
| `MODERATOR` | `1` | `0` switches the moderator off although a key is set. |

### Volumes

| Path | Content |
|------|---------|
| `/data` | Database (`db.json`: profiles, stats, achievements, devices), uploaded avatars, image cache. **Back this up.** The container fixes the owner of `/data` and `/music` on start and then runs as `PUID`:`PGID` (see below). |
| `/questions` | Your own question files (`*.txt`, subfolders allowed), used by Schätzomat and Quiz Poker. Rescanned every time the lobby is opened, no restart needed. |
| `/avatars` | Picture gallery for profile images (jpg/png/webp/gif/avif). Downscaled to 128×128 on start. |
| `/emotes` | Custom emote images, added after the emoji emotes. Downscaled to 32×32 on start (pixel look). Give one an emotion with a sub folder (`/emotes/laughing/lol.png`) or a suffix (`lol@laughing.png`). |
| `/music` | Downloaded songs (~4 MB each) + `library.json`. Your own audio files (mp3/m4a/ogg/…) can be placed here as well. |
| `/drawings` | Kritzeln pictures saved by VIPs (*Bild speichern* at the end of a turn): `2026-11-29_16-05_Giraffe_von-Anna.png`, 768×576 pixel art. Mount a NAS share here; must be writable (the container fixes the owner on start like `/data`). Env `DRAWINGS_DIR`. |
| `/songs` | Your own song lists (`*.txt`). |
| `/figures` | Your own figures for „Wer bin ich?“ (`*.txt`, pictures next to them). |
| `/content` | Your own content for the newer games: `luegenbaron/`, `preisfieber/`, `kritzeln/`, `wortverbot/`, `kartenraten/`, `pointenduell/`, `wortsalat/`, `eisbrecher/`, `reimschlacht/` (`*.txt` each), and own shop items in `shop/` (see below). |
| `/config` | `youtube-cookies.txt` (optional). |

### Unraid

Add the container with repository `ghcr.io/teasit/partypack:main`, paths `/data`, `/music` (and
optionally `/questions`, `/avatars`, `/emotes`, `/songs`, `/figures`, `/content`, `/config`) under
`/mnt/user/appdata/partypack/…`, and the variables `PUID=99`, `PGID=100`. With a custom `br0`
network and its own IP, open `http://<ip>:8081` for the admin page (create a VIP first),
`http://<ip>:8080` → *Hosten* for the host screen, and set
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
- Downloaded audio is only served to host screens (a VIP's host login), never to phones.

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

## Content files of the newer games

All are UTF-8 text files with `# comments`, `@titel:`/`@beschreibung:`/`@icon:` headers (plus
`@nsfw: ja` for 18+ sets, see [18+ and SFW lobbies](#18-and-sfw-lobbies)) and one
entry per line, fields separated by `|`. Put them into a sub folder of `/content`; they are
rescanned whenever the lobby shows the game. Examples: [`mounts/content/`](mounts/content).

| Folder | Line format |
|--------|-------------|
| `luegenbaron/` | `Frage \| Wahrheit \| weitere richtige Schreibweisen (Komma) \| Info` |
| `preisfieber/` | `Produkt \| Preis \| Einheit \| Info` (same as the Schätzomat questions) |
| `kritzeln/` | `Wort \| weitere richtige Antworten (Komma)` |
| `wortverbot/` | `Begriff \| verbotenes Wort, verbotenes Wort, …` (3–6) |
| `pointenduell/` | one sentence per line, `___` marks the gap |
| `wortsalat/` | one question per line (Wortsalat) |
| `eisbrecher/` | one icebreaker per line – players answer it with a whole sentence (Wortsalat) |
| `reimschlacht/` | `Thema \| Frage [Beispiel, Beispiel] :: Zeile, die mit ___ endet \| Frage [Beispiele] :: Zeile ___` – the opponent's word fills `___` (end of the line), the examples stand in when nobody answers |
| `kartenraten/` | `Ort \| Breite \| Länge \| Info \| Wikipedia-Artikel für den Foto-Modus` plus a `@karte: de \| europe \| world` header |

## Karaoke

**Songs** are [UltraStar](https://usdx.eu/format) files – the open format of the SingStar clones,
thousands of them exist for almost every song. One folder per song with the `.txt` and the audio
file (`#MP3:` / `#AUDIO:`, mp3/ogg/m4a/…), below `/content/karaoke/`. Every top level folder is a
song list in the settings, loose songs go to "Meine Songs":

```
/content/karaoke/
  80er/
    Nena - 99 Luftballons/  Nena - 99 Luftballons.txt, Nena - 99 Luftballons.mp3
  Schlager/ …
```

Supported: normal, golden (`*`, double points), freestyle (`F`), rap (`R`/`G`) notes, line
breaks, `#GAP`, `#START`/`#END`, `#RELATIVE`, duets (`P1`/`P2` with `#P1`/`#P2` names), the
chorus markers `#MEDLEYSTARTBEAT`/`#MEDLEYENDBEAT` (used for the ~75 s excerpts), UTF-8 and old
Windows-1252 files. Without an audio file the TV plays a chiptune version of the melody – the
three built-in demo songs (folk songs, public domain) work that way. No songs are shipped
otherwise (copyright).

**How it is scored:** every phone detects the pitch of its singer ~40 times per second (McLeod
pitch method on the phone, nothing but the note goes over the network). The server compares it
with the notes octave independently – men and women can sing everything – with ±1.6 / 1 / 0.6
semitones (easy / medium / hard): 9 000 points for the notes (by how long they were hit, golden
notes double), 1 000 for well sung lines. The delay of TV speaker (Bluetooth!) and phone mic is
measured automatically while singing. Lyrics are not checked (like SingStar).

**Vocals off:** the TV lowers the lead vocals live with Web Audio (the middle of the stereo
image in the voice band, bass and highs stay) – *Originalgesang leiser* in the settings. Works
best with studio mixes with centred vocals.

### Karaoke – microphone & HTTPS

Browsers only allow the microphone on secure pages. Either:
- set `HTTPS_PORT=8443` (and publish the port): the server creates a self-signed certificate,
  the QR code leads to `https://<server>:8443/ABCDE`, every phone confirms the browser warning
  once ("Erweitert → Weiter zu …"); or
- use a reverse proxy with a real certificate (`PUBLIC_URL=https://…`, see below), or pass your own
  certificate with `TLS_CERT`/`TLS_KEY`.

Without HTTPS the game still works with *Bewertung: Nur Publikum* (no microphone).

**Bowling** needs the motion sensors (gyroscope + accelerometer), which browsers also only deliver
on secure pages (iPhones additionally ask for permission – the phone shows a button). Every phone
probes its sensors when it joins; the TV lobby marks players without them (📵) while Bowling is
selected, and those players throw by swiping instead. **Schnappschuss Spektakel** uses the
accelerometer only (gravity → tilt of the phone) and falls back to a slider without it.

**How a throw is measured:** press the red circle and hold the phone still until it turns green –
that is the start point X0 (filtered rotation rate and acceleration below thresholds). Then swing
back and forward and let go at the bottom; letting go before the swing cancels, a swing without
letting go is a practice swing. The phone integrates the hand position (with a zero-velocity
correction whenever the hand stops: at rest and at the top of the backswing X1); the direction is
the angle between X1→X0 and X1→X2 (X2 = the hand at the release), the red line on the TV shows
it live from X1 on. Details in [`shared/bowling-swing.ts`](shared/bowling-swing.ts).

Browsers disagree which `rotationRate` value belongs to which phone axis (the spec: alpha = z;
Chrome on Android: alpha = x). The phone starts with a guess per browser and checks every throw
– only the right order gives a level swing axis – and keeps a better fit for the next throws.

Maps are drawn from [Natural Earth](https://www.naturalearthdata.com/) country borders
(public domain, via the `world-atlas` package) and cached in `/data/cache/maps`.

## Own shop items

Put PNG images (transparent background) into `/content/shop/hut/`, `frisur/`, `brille/`, `kleidung/`,
`umhang/` or `schuhe/`. They are scaled down to pixel size on start (hats max. 48×20, hair 56×44,
glasses 36×12, outfits 36×30 (drawn over the torso), capes 52×48, boots 18×12 art pixels – one image
pixel is one art pixel of the 16-bit avatar (head 40×40, torso 24×28), so draw them that small for
crisp results) and appear in every profile's shop. The file name is the item name. Boots are drawn for
the left foot (toe pointing left) and mirrored for the right one. Built-in items are pixel art in
[`shared/items.ts`](shared/items.ts).

**Back sides:** avatars can be seen from behind (the bowler in Bowling). Every built-in item has
its own back art (hair covers the back of the head, hats lose their front details, capes hang
over the body …). For your own items put a `<name>.back.png` next to `<name>.png` (seen from
behind, left/right as on screen); without one the front is mirrored, glasses disappear.

## Discord bot

Optional: a bot that posts every open lobby as a live card to your Discord channels – the host,
the selected or running game, a picture of everyone in the lobby (selfie or color tile + name)
and a **Lobby beitreten** button with the same link as the QR code. The card updates when players
come and go or a game starts, and is deleted when the lobby closes.

1. [Discord Developer Portal](https://discord.com/developers/applications) → *New Application* →
   *Bot* → *Reset Token* and copy it. No privileged intents are needed.
2. Start the container with `DISCORD=1`, `DISCORD_TOKEN=<token>` and – so the button works outside
   your Wi-Fi – `PUBLIC_URL=https://party.example.com`. Without `PUBLIC_URL` the button uses the
   address the TV was opened with (usually only reachable in the LAN).
3. Add the bot to your server: the log prints the invite link
   (`[discord] Eingeloggt als … – einladen: https://discord.com/oauth2/authorize?…`), and the admin
   page has a **Bot einladen** button in its *Discord* panel.
4. In a Discord channel type `/join` – the bot posts open lobbies there from now on. `/leave` stops
   it (and removes its cards). Both commands need *Manage Channels* by default (server settings →
   Integrations to change that). The bot needs *View Channel*, *Send Messages* and *Attach Files*
   in the channel.

The admin page lists the channels (✕ removes one). The VIP can hide a lobby from Discord with the
📣 button next to the lobby code on the TV (or *Auf Discord zeigen* on the VIP remote). Channels and
cards are stored in `db.json`; after a restart the cards of lobbies the TV reopens are kept, the
others are removed after two minutes. Without `DISCORD=1` discord.js isn't even loaded.

## AI moderator

Optional: a voice that watches the games and comments on them on the TV – cynical, friendly, like a
sports reporter … Set an API key (`ANTHROPIC_API_KEY` or `OPENAI_API_KEY`, see
[Environment variables](#environment-variables)) and the 🎙️ button appears next to the lobby code.
There the VIP picks the **mood**, how much it talks, the voice and free-text wishes ("calls
everybody Schatzi"); the settings are stored per VIP. *Probe-Spruch* tries it out.

- **Kritzeln** gets the most comments: the moderator looks at the picture twice per turn (without
  giving the word away – the word is filtered out of every comment before it is spoken) and judges
  the finished picture when the word is revealed. **Schätzomat**, **Preisfieber** and
  **Kartenraten** get comments on the reveal and the standings; every game gets a welcome and a
  comment at the podium.
- **Voice:** needs an OpenAI key (`OPENAI_API_KEY`, also next to a Claude key: Claude writes, OpenAI
  speaks). Without it the comments are subtitles only. `MODERATOR_TTS=browser` tries the TV
  browser's own speech synthesis instead – many browsers have none (Linux Firefox/Chromium without
  speech-dispatcher, smart TVs). The music ducks while it talks. The same voice raps the verses in
  **Reimschlacht** (one speech call per verse, counted on the usage panel as `rap`).
- **Cost:** every comment is one model call (+ one speech call); Kritzeln calls also send a small
  picture. A party evening is typically 30–80 comments. `MODERATOR_MAX_PER_HOUR` /
  `MODERATOR_MAX_PER_DAY` cap it (all lobbies together); when the limit is reached, it pauses.
- **Admin page** (🎙️ KI-Moderator): which API keys are set and what they are used for, *Verbindung
  testen* (one tiny real call), the limit, usage today / 30 days / in total (comments, API calls,
  tokens, speech characters, errors, dropped spoilers, estimated cost), the last 14 days, per game
  and per VIP, and the last comments with latency, tokens and cost. Costs are estimates from a
  price table (`MODERATOR_PRICE_*`); the real bill is at the provider.
- The key never leaves the server; phones get nothing from the moderator. Demo games stay silent.
- **Privacy:** what the moderator comments on goes to the AI provider – player names, guesses and
  answers, Kritzeln drawings. Switch it off per VIP (🎙️ → *Aus*) or leave the key unset.

## 18+ and SFW lobbies

Lobbies are **18+ by default**: every category, every shop item, uncensored player texts and an AI
moderator that may swear. The 🔞 button in the TV lobby (or *Ab 18* on the VIP remote) switches a
lobby to **SFW** (crossed-out 🔞):

- categories marked `@nsfw: ja` (built-in *Ab 18* sets of Schätzomat/Quiz Poker, Pointen Duell,
  Wortverbot, Kritzeln, Wortsalat – and your own files with that header) are hidden in the game
  settings; in 18+ lobbies they carry a red **18+** chip,
- 18+ shop items are hidden completely; whoever wears one when they join (or when the lobby
  switches to SFW) has it taken off,
- offensive words in player answers are masked with ★ (18+ lobbies don't censor anything),
- the AI moderator keeps it clean (no swear words, nothing suggestive).

On the admin page, **Ab 18 erlaubt / Nur jugendfrei** next to a VIP limits that VIP's lobbies to
SFW – they don't get the 🔞 switch. Own shop items become 18+ when they are in a sub folder `ab18/`
(e.g. `/content/shop/kleidung/ab18/`).

## VIP remote control

1. Admin page (`:8081`) → enter a 4–8 digit PIN next to a profile → **VIP** (or create a new VIP
   with name + PIN). VIPs can also host lobbies (start page → *Hosten*).
2. On the phone, that profile now has a 🎮 button: game selection, settings, start, skip, abort,
   *Nochmal*, sound on the TV.
3. To use the VIP profile on another phone: *Profil wechseln* → tap the profile with the ⭐ →
   enter the PIN.
4. **Report problems:** VIP phones always have a 🚩 button in the header. Pick a category – *Darstellung* (something looks wrong), *Fehler im Ablauf* (something does not work) or *Inhalt* (question, figure, prompt …) – and a prefilled GitHub issue opens: context (screen, game, device) or the content on screen are already filled in, you only describe the problem. Content reports only work for content shipped with partypack; for own sets the phone says to fix the own file.

## Scoring (Schätzomat)

| | Points |
|-|--------|
| Closest answer (ties share) | +3 |
| Second closest (only with 3+ answers) | +1 |
| Exact answer ("Volltreffer") | +2 bonus |

## Development

Everything is TypeScript (strict). Node ≥ 24 runs the server's `.ts` files directly (type
stripping – no compile step for the server); the browser code is compiled with plain `tsc` (no
bundler) to ES modules in `dist/web`. The only additions for TypeScript are three dev
dependencies: `typescript`, `@types/node`, `@types/ws`.

```bash
npm install
npm run dev          # server with --watch + browser code compiled on every change
npm run build        # type-check everything, compile the browser code
npm test             # build + unit tests + end-to-end tests (real server, simulated phones)

# simulated players for testing without phones (code = the TV's address /ABCDE):
node scripts/bots.ts <CODE> 5
```

**TV layouts without playing:** `/preview.html` renders a game's TV screens from sample data
(`client/games/<id>/fixtures.ts`) for any number of fake players – no lobby, bots or timers.
`scripts/shoot.sh poker --players 3,8 --size 16:9,4:3` takes screenshots of all of them into
`shots/` (Docker only: Playwright image, `node_modules` cached in a volume per lockfile, ~20 s
for 32 shots) and fails on page errors. Details in
[`server/games/README.md`](server/games/README.md#tv-preview--screenshots-fixturests).

**Which checks for which change:** the full `npm test` takes ~5 min (e2e, one after another).
While iterating, run what the change can break – `npm run typecheck`, the game's own tests
(`node --test test/poker.test.ts`), and for TV layouts `scripts/shoot.sh <id>` – and the full
suite once before pushing.

Server code uses only TypeScript syntax that can simply be erased (no `enum`, `namespace` or
constructor parameter properties – `erasableSyntaxOnly` enforces it). Server and test imports
end in `.ts`; browser imports use the URLs they are served at (`/js/common/dom.js`,
`/shared/items.js`), which `client/tsconfig.json` maps to the sources.

### VS Code & debugging

Without Node on the host: open the folder in VS Code and run **Dev Containers: Reopen in
Container** (`.devcontainer/`, Node 24). Then (or with a local Node 24):

- **F5 → "Server"**: the server with breakpoints in `server/` and `shared/` (restarts on changes,
  the browser code is compiled in the background).
- **"TV (Chrome)" / "Phone (Chrome)"**: Chrome with breakpoints in `client/` (source maps).
- **"Server + TV"**: both at once. **"Bots"**: simulated players. **"Tests: …"**: all tests or
  the open test file.

Editor features come from VS Code's own TypeScript (the TypeScript 7 package that builds the
project ships no language server for the editor).

Without VS Code and without Node:
`docker run --rm -it -v "$PWD":/app -w /app -p 8080:8080 -p 8081:8081 node:24-slim sh -c "npm install && npm run dev"`

### Project layout

```
server/            Node.js server (no framework): HTTP, WebSockets (ws), JSON store
  types.ts         stored data, services (deps) and the game module contract (GameDef, GameCtx)
  room.ts          room / game orchestration, teams, audience, VIP, achievements, results
  rooms.ts         all lobbies (owned by the VIP that opened them), idle detection, admin actions
  arcade.ts        arcade minigames: best scores and hidden achievements (games run in client/js/player/arcade/)
  admin.ts         the admin page's HTTP API (admin port, LAN only)
  content.ts       loader for the *.txt content files (shared by all games)
  text.ts          cleaning, profanity filter and forgiving matching of typed answers
  cards.ts         decks, hands and cheat tracking for card games
  geo.ts           pixel maps (Natural Earth) and distances for Kartenraten
  wikiimg.ts       cached Wikipedia pictures (faces, photos)
  discord/         optional Discord bot: index.ts (discord.js, /join /leave), bot.ts (keeps the lobby
                   cards in sync), card.ts (the message), roster.ts (the player picture, sharp)
  moderator/       optional AI moderator: index.ts (when to speak, limits), persona.ts (moods,
                   prompts), providers.ts (Claude / OpenAI / mock), spoiler.ts (solution filter);
                   games offer moments with ctx.moderate({ kind, what, facts, secrets, weight })
  games/base.ts    base class for round based games (timers, scores)
  games/<id>/      server side of each game (+ i18n/<lang>.json)
shared/            code and types for server and browser
  protocol.ts      every websocket message, view and profile (types only)
  games/<id>.ts    the views, events and messages of each game (+ small rule helpers the phone shares)
  items.ts         shop items and avatar constants
  draw-core.ts     drawing operations (Kritzeln)
client/            browser code (compiled to dist/web, served as /js/… and /games/…)
  js/common/       pixel renderer (avatars, crown, emoji), chiptune engine, websocket, i18n,
                   ui.ts (screens, timers, intros, standings), api.ts (what game screens get),
                   drawing pad, cards (hands, piles, touch drag & drop), text input, settings form
  js/host/         host screen: lobby, podium, stats
  js/player/       start page (HOST / JOIN, host login), phone app: auth, profiles, selfie editor, emote bar
  js/admin/        admin page: lobbies, Discord bot, profiles, version
  js/preview/      TV preview (/preview.html): game screens from fixtures, fake players
  games/<id>/      host.ts + player.ts of each game (+ fixtures.ts: sample TV screens)
public/            static files: HTML, CSS (incl. games/<id>/*.css), images
types/             declarations for the untyped bits of packages (qrcode)
questions/         built-in question sets
songs/             built-in song lists
figures/           built-in „Wer bin ich?“ figures
content/           built-in content of the newer games (one folder per game)
i18n/              core translations
test/              node:test unit + e2e tests
scripts/           bots.ts (simulated players), dev.ts (npm run dev), shoot.ts/.sh (TV screenshots)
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

`.github/workflows/docker.yml` runs the type check and the tests on every push/PR and publishes a multi-arch image
(amd64 + arm64, so it runs on a Raspberry Pi/NAS) to GHCR:

- `ghcr.io/teasit/partypack:main` on each commit to `main`
- `:sha-<commit>` for every build, `:<version>` for `v*` tags
