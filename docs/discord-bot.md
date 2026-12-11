# 💬 Discord bot

Optional: a bot that posts every open lobby as a live card to your Discord channels – the host,
the selected or running game, a picture of everyone in the lobby (selfie or color tile + name)
and two buttons: **Lobby beitreten** (the same link as the QR code) and **TV-Bild ansehen**, which
opens the read-only TV view (`/tv/<CODE>`) so remote players can watch the game on their own
screen – the host doesn't have to share the TV screen on Discord. The card updates when players
come and go or a game starts, and is deleted when the lobby closes.

## Setup

1. [Discord Developer Portal](https://discord.com/developers/applications) → _New Application_ →
   _Bot_ → _Reset Token_ and copy it. No privileged intents are needed.
2. Start the container with `DISCORD=1`, `DISCORD_TOKEN=<token>` and – so the button works outside
   your Wi-Fi – `PUBLIC_URL=https://party.example.com`. Without `PUBLIC_URL` the button uses the
   address the TV was opened with (usually only reachable in the LAN).
3. Add the bot to your server: the log prints the invite link
   (`[discord] Eingeloggt als … – einladen: https://discord.com/oauth2/authorize?…`), and the admin
   page has a **Bot einladen** button in its _Discord_ panel.
4. In a Discord channel type `/join` – the bot posts open lobbies there from now on. `/leave` stops
   it (and removes its cards). Both commands need _Manage Channels_ by default (server settings →
   Integrations to change that). The bot needs _View Channel_, _Send Messages_ and _Attach Files_
   in the channel.

## Usage

- The admin page lists the channels (✕ removes one).
- The VIP can hide a lobby from Discord with the 📣 button next to the lobby code on the TV (or
  _Auf Discord zeigen_ on the VIP remote).
- Channels and cards are stored in `db.json`; after a restart the cards of lobbies the TV reopens
  are kept, the others are removed after two minutes.
- Without `DISCORD=1` discord.js isn't even loaded.

## Environment variables

| Variable            | Default        | Description                                                                               |
| ------------------- | -------------- | ----------------------------------------------------------------------------------------- |
| `DISCORD`           | `0`            | `1` starts the bot.                                                                       |
| `DISCORD_TOKEN`     | –              | Bot token from the Discord Developer Portal (required with `DISCORD=1`).                  |
| `DISCORD_CLIENT_ID` | from the token | Application id for the invite link (only needed if it can't be read from the token).      |
| `DISCORD_AVATARS`   | `1`            | `0` = the roster picture shows color tiles with initials instead of the players' selfies. |

Code: [`server/discord/`](../server/discord/) – `index.ts` (discord.js, `/join` `/leave`),
`bot.ts` (keeps the lobby cards in sync), `card.ts` (the message), `roster.ts` (the player
picture, sharp).
