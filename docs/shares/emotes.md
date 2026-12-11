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
shows the emote with its real pixels (32, 64 or 128 px wide, by its size). "Restore original" drops the edit.

## On the TV

Emotes pop up at a random spot, stay about 2 seconds and fade out; animated GIFs stay until they
have looped twice (configurable). They only use empty space – never the game's texts, pictures,
cards, boards or canvas – and keep away from each other as long as there is room. In a tight gap a
big emote shows smaller; with no room at all it is left out.

| Size | On the TV           | Resolution (emojis) | Cooldown per player (default) |
| ---- | ------------------- | ------------------- | ----------------------------- |
| S    | ≈ 7 % of the height | 32×32 px (18×18)    | none – spam away              |
| M    | ≈ 14 %              | 64×64 px (36×36)    | 5 s                           |
| L    | ≈ 28 %              | 128×128 px (72×72)  | 10 s                          |

Emojis and still pictures are S by default, animated GIFs M. Bigger emotes get more pixels, not
bigger ones: the pixels of every emote are equally big on the TV. Changing the size renders the
picture anew.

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
