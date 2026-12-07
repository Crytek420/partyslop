# Avatar gallery (`/avatars`)

A picture gallery players can pick their profile picture from, instead of taking a selfie – e.g.
a NAS folder with photos of your friends. Env `AVATARS_DIR`; can be mounted read-only.

- **Formats:** jpg, png, webp, gif, avif, tiff.
- Pictures are downscaled to **128×128** on start; use square pictures with the face in the middle.
- In the profile editor players can pick a gallery picture instead of a selfie; it is used like a
  selfie.

Examples: [`mounts/avatars/`](../../mounts/avatars/).
