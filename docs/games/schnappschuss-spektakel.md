# 📸 Schnappschuss Spektakel

> Off to the Black Forest – snap everybody else before they snap you!

| Players | Teams | Audience | Pause         |
| ------- | ----- | -------- | ------------- |
| 2–8     | –     | –        | ✘ (real time) |

Uses the accelerometer (tilt) – browsers only deliver it on secure pages, see
[HTTPS](../../README.md#https-microphone--motion-sensors). Without sensors the phone shows a slider.

## How to play

Everybody runs through a Black Forest at the same time and photographs the others.

- **The phone is a game pad** (held sideways): the joystick on the left walks (a light push only
  turns the camera), the shutter on the right takes the photo – holding it zooms in, letting go
  snaps. **Tilting the phone** points the camera up or down: the forest is hilly, so a player on
  the slope above you needs the camera tilted up. The small button uses your item.
- **The phone** shows the forest in 3D from behind your avatar – first person while you hold the
  shutter – and marks on the tilt gauge where the others are.
- **The TV** (PixiJS) shows the whole map from above – hill-shaded terrain, firs, a timber-framed
  manor on its plateau with rose garden, kitchen garden and hedge maze, shacks with gardens, creek
  and pond. It doesn't show where the players are (that would give everybody away); it shows what
  happens: photos, explosions, traps, pickups.
- A photo flashes; whoever is in the frame and not hidden behind trees, hedges, buildings or the
  hill is caught – and dazzled: 3 seconds without moving or taking photos. Then your flash charges
  (_Blitz lädt_).
- Points are secret until the **slideshow** at the end, where every kept photo is shown (rendered
  from the photographer's camera) with its points. Any player can stop the slideshow at a photo.

## Scoring

Only the **first photo of every player** counts (your album): later photos of the same player score
nothing, and a photo without anybody new on it is discarded.

| Per new player on the photo                                                                   | Points      |
| --------------------------------------------------------------------------------------------- | ----------- |
| Base                                                                                          | 10          |
| Distance level 1–5 (closer = higher; zoom brings them closer, tiny players look further away) | + 2 × level |
| Aim level 1–5 (the more central in the frame, the higher)                                     | + 2 × level |

So one player is worth 14–30 points.

## Extras

Extras lie on the map and come back after _Extras kommen wieder nach_ seconds. Boosts work at
once, items are held (one at a time) and used with the item button.

| Extra         |                                                                                                     |
| ------------- | --------------------------------------------------------------------------------------------------- |
| Turbo         | 10 seconds much faster – ideal to get away                                                          |
| Tarnumhang    | 10 seconds invisible to cameras – or until you take a photo yourself                                |
| Mini-Pilz     | 30 seconds tiny: hard to hit, but slower                                                            |
| Granate       | thrown like in Worms (hold the button = throw further): bounces, explodes – whoever is hit respawns |
| Bananenschale | dropped behind you: whoever steps on it lies on their back                                          |
| Falle         | placed on the ground: whoever runs into it is stuck for 5 seconds and can't take photos             |

## Settings

| Setting                   | Default | Range                |
| ------------------------- | ------- | -------------------- |
| Spieldauer                | 120 s   | 45–300 s             |
| Blitz lädt                | 5 s     | 2–10 s               |
| Extras auf der Karte      | on      |                      |
| Welche Extras             | all     | any of the six above |
| Extras kommen wieder nach | 30 s    | 10–90 s              |

---

Developers: [how Schnappschuss Spektakel is built](../dev/games/schnappschuss-spektakel.md).
