# Emotes (`/emotes`)

Players tap emotes on their phone, and they float up on the TV. The emote bar has the emojis from
`EMOTES` first, then your own images: from the `/emotes` folder (env `EMOTES_DIR`, e.g. a NAS share
– can be mounted read-only) and from uploads on the admin page.

## Image emotes

- png, jpg, webp, gif, avif or tiff images; shown as **32×32** pixels in the game (pixel look) –
  small, high-contrast pictures work best.
- **Animated GIFs** (and animated WebP) stay animated: every frame is pixelated to 32×32 (a GIF
  with few colours, up to 150 frames). Unchecking _Keep animation_ on the admin page makes them a
  still emote (first frame).
- The file name is the emote's name.

## Admin page

The **Emotes** panel of the admin page (`:8081`) manages the image emotes without a restart:

- **Upload** pictures (up to 8 MB each; several at once are uploaded as they are, a single one opens
  the editor first). Uploads are stored in `<DATA_DIR>/emote-uploads/`.
- **Rescan NAS folder** picks up pictures added to (or removed from) the `/emotes` folder.
- **Edit** any emote – NAS or uploaded:
  - **crop**: drag a frame over the picture (also on GIFs); the preview shows the pixelated
    result, animated GIFs play in it,
  - name, emotion, hide (not in the emote bar), keep animation,
  - ◀ ▶ sort the emote bar.
- **Delete** removes an upload. NAS pictures can only be deleted in the folder itself;
  **Reset changes** gives them back their file name, emotion and the whole picture.

Changes reach the open lobbies at once (TVs and phones). They are stored in
`<DATA_DIR>/emotes.json` – the NAS folder is never written to.

## Emotions

An emote can carry an **emotion**: the sender's avatar acts it out wherever it is visible on the
TV (lobby, podium, game screens) – one reaction at a time. Emotes without an emotion only float up.

Emotions: `happy`, `laughing`, `proud`, `thinking`, `surprised`, `angry`, `sad`, `disappointed`.

| Emote | How to set the emotion                                                                                                                                 |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Image | on the admin page, or by the file: a sub folder named after the emotion (`/emotes/laughing/lol.png`) or a suffix in the file name (`lol@laughing.png`) |
| Emoji | in `EMOTES`: `😎=proud`, `🔥=none`; common emojis like 😂 🤔 😡 😢 have defaults                                                                       |

Example: `EMOTES="😂,❤️,🔥=none,😎=proud,👏,😮"`.

Example image: [`mounts/emotes/`](../../mounts/emotes/).
