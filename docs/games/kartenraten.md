# 🗺️ Kartenraten

> Where is that place – or: where was this photo taken?

| Players | Teams | Audience | Pause |
| ------- | ----- | -------- | ----- |
| 1–24    | –     | –        | ✔    |

## How to play

A place is named on the TV (or, in photo mode, shown as a photo from Wikipedia). Everybody drops
a pin on a pixel map of Germany, Europe or the world on their phone. The reveal shows all pins,
the distances and the place.

## Scoring

Up to **1000 points** per round, halving with every _n_ km of distance:

| Map         | Points halve every | 1000 points within |
| ----------- | ------------------ | ------------------ |
| Deutschland | 60 km              | 0.6 km             |
| Europa      | 350 km             | 3.5 km             |
| Welt        | 1500 km            | 15 km              |

## Settings

| Setting      | Default | Range                                                                                     |
| ------------ | ------- | ----------------------------------------------------------------------------------------- |
| Runden       | 8       | 1–30                                                                                      |
| Zeit pro Ort | 30 s    | 10–120 s                                                                                  |
| Modus        | Name    | Name / Foto (a Wikipedia photo instead of the name; places without a photo show the name) |
| Karten       | all     | built-in and own place sets                                                               |

Photos are fetched from Wikipedia once and cached in `/data/cache` (as small pixel photos).
`FACE_LOOKUP=0` switches all Wikipedia lookups off; places are then shown by name.

Maps are drawn from [Natural Earth](https://www.naturalearthdata.com/) country borders (public
domain, via the `world-atlas` package) and cached in `/data/cache/maps`.

## Own places (`/content/kartenraten/`)

```
# Eigene Orte: Ort | Breite | Länge | Info (optional) | Wikipedia-Artikel für den Foto-Modus (optional, z.B. de:Kölner Dom)
# Karte: de (Deutschland), europe oder world. Koordinaten in Dezimalgrad (z.B. aus einer Karten-App).
@titel: Unsere Urlaubsorte
@icon: 🏖️
@karte: europe
Unsere Ferienwohnung auf Rügen | 54.39 | 13.62 | Sommer 2023
```

`@karte:` picks the map of the whole file (`de`, `europe` or `world`). General rules (headers,
comments, folders): [Content files](../shares/content.md). Examples:
[`mounts/content/kartenraten/`](../../mounts/content/kartenraten/).

---

Developers: [how Kartenraten is built](../dev/games/kartenraten.md).
