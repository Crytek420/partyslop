# Emotes (`/emotes`)

Players tap emotes on their phone, and they pop up on the TV. The emote bar has emojis and your
own pictures. Everything about it lives in the emotes folder (`/emotes`, env `EMOTES_DIR`):

- the pictures (yours, put there on a NAS for example, and the ones uploaded on the admin page),
- `emotes.json`: the emoji list, the order of the bar and all settings,
- `.edits/`: pictures designed in the sticker editor.

So the folder must be **writable** and, in Docker, **mounted** (a volume or a NAS share) – otherwise
the emotes are reset whenever the container is recreated. The admin page warns about both.

## Admin page

The **Emotes** panel of the admin page (`:8081`) manages the emote bar without a restart; changes
reach open lobbies (TVs and phones) at once.

- **Add emoji**: pick one or paste any emoji.
- **Upload picture**: png, jpg, webp, avif or gif (up to 8 MB). A single picture opens the sticker
  editor first; several are uploaded as they are. Uploads are saved into the emotes folder.
- **Rescan folder** picks up pictures added to (or removed from) the folder on the NAS.
- Click an emote to change its **name**, **feeling**, **size** (S/M/L), **18+** flag, to **hide** it,
  to **edit the picture** in the sticker editor, or to delete it (pictures: the file is deleted).
  ◀ ▶ sort the bar.
- **Settings**: how often a GIF loops on the TV, and the cooldown of each size.

## Sticker editor

Shared with the selfie editor of the profiles: move, zoom (mouse wheel / two fingers) and turn the
picture in the square frame; cut it out with an **oval** or the **scissors** (lasso); **erase** and
**restore** with a brush; **draw**; add **text** and emoji **stickers**; a white sticker
**outline**. Animated GIFs keep playing in the editor – every frame gets the same edit. The preview
shows the emote at its real 32×32 pixels. "Restore original" drops the edit.

## On the TV

Emotes rise quickly from the bottom to 25–50 % of the screen height, stay about 2 seconds and fade
out. Animated GIFs stay until they have looped twice (configurable).

| Size | On the TV        | Cooldown per player (default) |
| ---- | ---------------- | ----------------------------- |
| S    | small (≈ 7 % ↕) | none – spam away              |
| M    | medium (≈ 16 %)  | 5 s                           |
| L    | large (≈ 28 %)   | 10 s                          |

Emojis and still pictures are S by default, animated GIFs M. Pictures are always 32×32 pixels –
bigger sizes show them chunkier (pixel look).

**18+** emotes are not shown (and can't be sent) in SFW lobbies.

## Emotions

An emote can carry an **emotion**: the sender's avatar acts it out wherever it is visible on the
TV (lobby, podium, game screens) – one reaction at a time. Emotes without an emotion only pop up.

Emotions: `happy`, `laughing`, `proud`, `thinking`, `surprised`, `angry`, `sad`, `disappointed`.
Set them on the admin page. Defaults: common emojis like 😂 🤔 😡 😢 have one; pictures get theirs
from a sub folder named after the emotion (`/emotes/laughing/lol.png`) or a suffix in the file
name (`lol@laughing.png`).

## Upgrading from `EMOTES`

The `EMOTES` environment variable is gone. If it is still set when the server starts and there is
no `emotes.json` yet, its emojis are taken over once; after that, edit them on the admin page.

Example image: [`mounts/emotes/`](../../mounts/emotes/).
