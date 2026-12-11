# Features

<img src="partyslop.svg" alt="PARTY SLOP feature overview" width="100%">

## Phones as controllers

Everyone joins by scanning the QR code on the TV (`/join/ABCDE`) – no app. The phone shows what
the current game needs: a keypad, a drawing pad, cards, a joystick, a microphone …

## Profiles and pixel avatars

- **Profiles** with name, color and face: a selfie designed in the **sticker editor** (oval or lasso cut-out, eraser, text, stickers, outline – shared with the emotes). Profiles
  survive lost cookies: players simply pick their (offline) profile again.
- **Pixel avatars** in poses (idle, happy, laughing, proud, thinking, surprised, angry,
  disappointed, sad) with arm/body motion and a matching pixel face, a crown animation for the
  winner. Optionally an **own selfie per emotion**; without it the normal selfie is used, and
  without any selfie the pixel face.
- **Body builds** (slim, normal, fat) – torso, arms, legs and all gear (boots too) adapt.
- **Guests and new profiles:** by default a lobby doesn't let phones create new profiles – players
  pick an existing one or play as a **guest**. The VIP switches new profiles on per lobby with 🆕 on
  the TV (`NEW_PROFILES=1` makes that the default).

## Accessory shop

In the profile editor: hats (incl. halo, devil horns, unicorn horn), hairstyles (afro, golden
spikes, mohawk, mullet …), glasses, outfits (six-pack, knight armour, fast-food uniform, pastor,
straitjacket …), pants, arms (incl. huge inflatable muscle arms), capes and boots, plus **titles** (any
unlocked achievement shown under the name). The height of the glasses can be adjusted per profile (a
slider in the glasses tab). Own pixel art: see [Own shop items](shares/shop-items.md). 18+ items are
hidden in [SFW lobbies](#18-and-sfw-lobbies).

## Gold

Every finished game with 2+ players pays out a prize pool of 25 gold per player, split by final
place (4 players: 36 / 29 / 21 / 14 – the last place always gets something, ties share). Items cost
30 gold each (`ITEM_PRICE` in `shared/items.ts`): one win ≈ one item. `START_GOLD` gives new
profiles a head start.

The shop shows 🪙 prices, ✔ bought items and 🏆 achievement rewards; rewards stay a secret „?“
until unlocked (the propeller hat: play your first game). Achievements that follow from the stats
(e.g. 10 games) are also granted when a phone connects – so new ones reach old profiles, with their
items.

## Stats and achievements

Per profile, defined by each game. Shown on the phone (profile icon top right) and after every
game.

## Arcade 🕹️

Next to the profile icon on the phone: single-player minigames for waiting times – between games
or while the others take their time.

- _Korbwurf_: flick the ball into a basket that swings faster the more you score; one miss resets
  the score. Bars at the screen edges show how strong each throw was.
- _Hüpfer_: jump from platform to platform, hold left/right to steer.
- _Hühnerschreck_: a 60-second shooting gallery – tap the chickens flying across a night sky (the
  smaller and farther, the more points; one shot downs every chicken under the crosshair, and
  every 8–15 seconds a golden one races across the screen for 5 points) with six shells; tap the
  red reload button at the bottom to reload.

They run on the phone only; the best score per game is kept in the profile, each has a hidden
achievement. When the party needs the player again (a new game screen), the arcade shows a
„Zum Spiel“ button.

## Emote spam

Players tap emotes that pop up on the host screen: emojis and custom pictures – animated GIFs
included, pixelated like the rest – in three sizes (bigger ones with a cooldown), 18+ ones only
outside SFW lobbies. All managed on the admin page, with a sticker editor for pictures (see
[Emotes](shares/emotes.md)). Emotes with an emotion make the sender's avatar act it out wherever it
is visible on the TV (lobby, podium, game screens) – one reaction at a time.

## 8-bit everything

Pixel fonts, pixel UI, and chiptune music/SFX synthesized live with WebAudio (no audio files).

## Teams and audience

- **Teams** for team games: players pick a team color on their phone; the host changes the number
  of teams, shuffles, or clicks an avatar to move a player.
- **Audience mode**: players can choose _Nur zuschauen_ in the lobby, and everyone above a game's
  player limit (or joining a running card game) watches. Games can let the audience vote or guess
  along without points.

## TV view

`/tv/<code>` shows the TV picture read-only on any device that entered the lobby code – a second
screen in another room, or a phone that would rather watch the TV picture (_Nur zuschauen (TV-Bild)_
on the profile picker; the lobby shows the link too). No controls, only its own sound toggles; a
viewer doesn't count as the lobby's TV.

## Typed answers are never lost

When the time runs out, text that was typed but not sent is sent automatically (Pointen Duell,
Lügenbaron, Wortsalat, Reimschlacht, and a typed number in Schätzomat and Preisfieber). Kritzeln
guesses stay manual.

## 18+ and SFW lobbies

Lobbies are **18+ by default**: every category, every shop item, uncensored player texts and an
[AI moderator](ai-moderator.md) that may swear. The 🔞 button in the TV lobby (or _Ab 18_ on the VIP
remote) switches a lobby to **SFW** (crossed-out 🔞):

- categories marked `@nsfw: ja` (built-in _Ab 18_ sets of Schätzomat/Quiz Poker, Pointen Duell,
  Deine Mutter Battle, Wortverbot, Kritzeln, Wortsalat – and your own files with that header, see
  [Content files](shares/content.md#common-format)) are hidden in the game settings; in 18+ lobbies
  they carry a red **18+** chip,
- 18+ shop items are hidden completely; whoever wears one when they join (or when the lobby switches
  to SFW) has it taken off,
- offensive words in player answers are masked with ★ (18+ lobbies don't censor anything),
- achievements with a crude name (_Mutterficker_ of Deine Mutter Battle) show a censored one
  (_Mutter★★★★★_) – in toasts, on the podium, in the profile and as a title under the name,
- the AI moderator keeps it clean (no swear words, nothing suggestive).

On the admin page, **Ab 18 erlaubt / Nur jugendfrei** next to a VIP limits that VIP's lobbies to
SFW – they don't get the 🔞 switch. Own shop items become 18+ in a sub folder `ab18/`, see
[Own shop items](shares/shop-items.md).

## VIPs: hosting and remote control

VIP profiles (made on the admin page, protected by a PIN stored as a salted scrypt hash) are the
only ones that can open a lobby (**HOSTEN** on the start page). VIP profiles show up in the profile
picker with a ⭐ but can only be taken with their PIN.

1. Admin page (`:8081`) → enter a 4–8 digit PIN next to a profile → **VIP** (or create a new VIP
   with name + PIN).
2. On the phone, that profile now has a 🎮 button: game selection, settings, start, skip, abort,
   pause, _Nochmal_, sound on the TV, the lobby switches (_Ab 18_, Discord …) – so the TV browser
   needs no mouse.
3. To use the VIP profile on another phone: _Profil wechseln_ → tap the profile with the ⭐ →
   enter the PIN. The PIN screens are login forms with the VIP's name as user name, so the browser
   offers to save the PIN (the lobby code is kept out of the password manager).
4. **Change the PIN:** in the profile (tap your face) → _PIN ändern_ – needs the current PIN; wrong
   ones count like wrong logins. A forgotten PIN is reset on the admin page as before.
5. **Report problems:** VIP phones have a 🚩 button in the header. Pick a category –
   _Darstellung_ (something looks wrong), _Fehler im Ablauf_ (something does not work) or _Inhalt_
   (question, figure, prompt …) – and a prefilled GitHub issue opens with the context (screen, game,
   device) or the content on screen; you only describe the problem. Content reports only work for
   content shipped with partyslop; for own sets the phone says to fix the own file. `REPORT_URL`
   sets the repository (empty = no button).
6. **Favorite games:** the ♥ in the top right of a game card marks it as a favorite; favorites come
   first in the game selection, sorted by name, the other games follow in their usual order. They
   are stored per VIP: the TV shows the lobby owner's favorites, each VIP remote its own.

## AI moderator and Discord bot

- [AI moderator](ai-moderator.md): a voice that comments on the games (Claude or OpenAI).
- [Discord bot](discord-bot.md): posts open lobbies as live cards with a join and a watch (TV view) button.

## Demo mode

On the join page anybody can watch a 60-second demo of any game, played by four bots in an isolated
room (no room code, nothing is stored; `DEMO=0` switches it off).

## Security

- **Brute force protection** (bots guessing lobby codes or PINs): only failed attempts count, so a
  whole party behind one IP joins without trouble. Too many wrong codes lock the IP (1 min / 1 h),
  5 wrong PINs lock that profile's PIN login for 15 minutes (from any IP), too many wrong PINs lock
  the IP for an hour; every failed attempt is answered with a short delay, and new profiles per IP
  are limited.
- **Forgotten lobbies close:** the TV sends a heartbeat every 5 seconds; without one for
  `HOST_TIMEOUT` seconds the lobby ends (phones alone don't keep it open).
- One Docker image, **two ports**: the app (start page, phones, host screens – internet OK) and the
  admin page (LAN only). See [Ports & security](../README.md#ports--security).
