# Emotes (`/emotes`)

Players tap emotes on their phone, and they float up on the TV. The emote bar has the emojis from
`EMOTES` first, then your own images from `/emotes` (env `EMOTES_DIR`; can be mounted read-only).

## Image emotes

- png, jpg, webp, gif, avif or tiff images; downscaled to **32×32** on start (pixel look) – small, high-contrast
  pictures work best.
- The file name is the emote's name.

## Emotions

An emote can carry an **emotion**: the sender's avatar acts it out wherever it is visible on the
TV (lobby, podium, game screens) – one reaction at a time. Emotes without an emotion only float up.

Emotions: `happy`, `laughing`, `proud`, `thinking`, `surprised`, `angry`, `sad`, `disappointed`.

| Emote | How to set the emotion                                                                                              |
| ----- | ------------------------------------------------------------------------------------------------------------------- |
| Image | a sub folder named after the emotion (`/emotes/laughing/lol.png`) or a suffix in the file name (`lol@laughing.png`) |
| Emoji | in `EMOTES`: `😎=proud`, `🔥=none`; common emojis like 😂 🤔 😡 😢 have defaults                                    |

Example: `EMOTES="😂,❤️,🔥=none,😎=proud,👏,😮"`.

Example image: [`mounts/emotes/`](../../mounts/emotes/).
