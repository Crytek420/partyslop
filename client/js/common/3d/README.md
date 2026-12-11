# 3D kit (PixiJS 3D)

Shared pieces for 3D party games. The first user is Schnappschuss Spektakel
(`client/games/snapshot/world3d.ts`, `phone3d.ts`, `photo3d.ts`). Import everything from
`/js/common/3d/index.js`. It also re-exports the PixiJS 3D classes, so a game never imports the
vendor file itself.

## How it is wired

- `@pixi/3d` is pinned to an exact version in `package.json`. It needs pixi.js ≥ 8.23.
- The server serves its browser builds at `/vendor/pixi3d/pixijs-3d*.min.mjs` (`server/app.ts`).
- Those builds import the bare specifier `pixi.js`. Every page that can show a game (host, player,
  demo) therefore has the import map `{"imports":{"pixi.js":"/vendor/pixi.mjs"}}`. A new page
  needs it too.
- `client/tsconfig.json` maps the vendor URL to the package types.

## Pieces

|                            |                                                                                                                                                                                                                                                                                                                                                                                 |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Stage3D`                  | Pixi application with one `View3D`. **On screen** (`parent`) it fills the element; `scale: 'auto'` renders at 0.5–1× CSS pixels depending on the frame rate. **Offscreen** (no parent) it renders on demand, and `capture(canvas)` copies the picture into a 2D canvas (photos, replays, TV thumbnails). It sets up fog, hemisphere light, sun, camera range and `onFrame(dt)`. |
| `Tags` (`stage.tags`)      | 2D name labels over world points: `add(id, text, {color})`, `place(id, point \| null, dist)`. Pass `null` when the player is cloaked, too far or behind a wall.                                                                                                                                                                                                                 |
| `Geo`                      | Low-poly builder: `poly`, `box`, `cone`, `tube` with flat normals and vertex colours. `build()` returns one `Geometry3D`, so a whole static scene is one draw call.                                                                                                                                                                                                             |
| `heightGrid`               | Terrain mesh over a height function, with normals and UVs (paint paths etc. into a texture).                                                                                                                                                                                                                                                                                    |
| `Props`                    | Many copies of a few shapes (trees, rocks) in one `BatchedMesh3D`. `hideNear(a, b)` hides the copies near a segment (chase camera) or a point (first person).                                                                                                                                                                                                                   |
| `Billboard`                | A player from the platform's pixel avatar canvases (front/back, plus lying), always facing the camera. Front or back is picked from the eye position. Put 3D attachments in `gear`; it turns with the yaw. Call `refresh()` now and then, because avatars are painted late.                                                                                                     |
| `Bursts`                   | Growing, fading spheres: flashes, explosions.                                                                                                                                                                                                                                                                                                                                   |
| `ChaseCam` / `firstPerson` | Third-person boom behind the target (shortens at `blocked` walls, follows softly, keeps the target's feet in view) and the eye camera.                                                                                                                                                                                                                                          |

Axes: x right, **y up**, z away from the viewer at yaw 90°. In top-down games, map `(x, y)`
becomes world `(x, z)`.

## Gotchas found the hard way

- A `BatchedMesh3D` slot only draws after `setPassesAt(i, RenderPassBit.OPAQUE)`. `Props` does
  this for you.
- `Camera3D.fov` is the **vertical** angle in degrees, and cameras look along −z.
  `Container3D.lookAt` points local **+z** at the target.
- Pixel textures need `nearest()`, otherwise they blur.
- One-sided faces disappear from behind. Use `doubleSided: true` for small props.
- `worldToScreen` returns `null` for points behind the camera.
- The client must pass `erasableSyntaxOnly`: no constructor parameter properties.

## Checking a scene quickly

Each 3D game can provide `client/games/<game>/dev3d.ts` (see the snapshot one) with a
`setup(parent)` that builds a scene and named camera poses. Then:

```sh
docker run --rm -v "$PWD":/app -w /app -e NODE_OPTIONS=--experimental-strip-types mcr.microsoft.com/playwright:v1.49.1-noble \
  sh -c "npm i --no-save playwright-core@1.49.1 && npx tsc -p client && node scripts/scene3d.ts snapshot [pose …]"
```

This writes `shots/<game>-<pose>.png` in about 10 s and prints the frame interval and render
scale. That is much faster than playing a round for every visual tweak.
