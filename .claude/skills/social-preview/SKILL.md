---
name: social-preview
description: Update docs/partyslop.svg (the README feature overview / GitHub social preview) and its PNG. Use when the branding, tagline, game count or feature tiles change, when asked to tweak or redesign the preview image, or when the "social preview … up to date" test fails.
---

# Social preview (docs/partyslop.svg + .png)

The SVG is **generated** by `scripts/social-preview.ts`. Never hand-edit `docs/partyslop.svg`:
the test `social preview: docs/partyslop.svg is up to date` in `test/platform.test.ts` compares it
byte for byte with the generator's output.

## What comes from where

| Part of the image | Source |
|---|---|
| PARTY📺SLOP wordmark, TV buddy pixels | `shared/tvbuddy.ts` (`tvFavicon`), styled like `.logo`/`.wordmark` in `public/css/pixel.css` |
| Tagline (first half) | `app.tagline` in `i18n/en.json` |
| Tagline (cyan second half) | `TAGLINE_HL` in the script |
| "N games" tile | `enabledGames(false).size` from `server/games/index.ts`: stable games only, so it changes when a game leaves beta, not when one is added |
| Feature tiles (icon, title, subtitle, accent) | `TILES` in the script, 4×3 grid, titles ≲16 chars, subtitles ≲20 |
| Colours | `C` in the script, mirrors `public/css/pixel.css` |
| Fonts | `@fontsource/press-start-2p`, `@fontsource/vt323` (embedded as base64 woff2) |

So a rebrand in the app (new TV pixels, tagline, palette) usually only needs a re-run. Layout
changes (sizes, positions, wordmark scale) are constants at the top of the script.

## Loop

1. `npm ci` if `node_modules` is missing (fonts and the game registry come from there).
2. Edit `scripts/social-preview.ts` (or the app sources above).
3. `node scripts/social-preview.ts` writes the SVG **and** renders `docs/partyslop.png` with headless
   Chromium (`CHROMIUM=/path/to/chrome` if it isn't `chromium`/`chromium-browser`/`google-chrome`
   on PATH; `--no-png` skips it).
4. **Look at it**: Read `docs/partyslop.png` and check that the wordmark is centred and inside the 59px
   margins of the tile grid, no text is clipped or overflows its tile, and the emoji render.
   Iterate from step 2.
5. `node --test --test-name-pattern="social preview" test/platform.test.ts` (or `npm test`).
6. Commit the script and both `docs/partyslop.svg` and `docs/partyslop.png`. Tell the user to upload
   the PNG under GitHub *Settings → General → Social preview* (it can't be set from the API).
   If the image content changed, update the `alt` text of the `<img>` in `README.md` too.

Docs for humans: `docs/development.md#social-preview`.
