# Karaoke – design

Game id `karaoke` · [Player docs](../../games/karaoke.md) · general module contract:
[Writing a game](../../../server/games/README.md)

`pausable: false` (the song plays on the TV in sync with the phones), `audience: true`.

## Files

| File                                                                              |                                                                                                                                         |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| [`shared/games/karaoke.ts`](../../../shared/games/karaoke.ts)                     | contract: `KSong` (lines of `KNote`s in song ms + MIDI pitch), `Singer`, `TurnResult`, views `intro`, `ready`, `sing`, `rate`, `result` |
| [`shared/pitch.ts`](../../../shared/pitch.ts)                                     | pitch helpers shared by phone and server                                                                                                |
| [`server/games/karaoke/ultrastar.ts`](../../../server/games/karaoke/ultrastar.ts) | UltraStar parser, `pickWindow` (excerpt), `splitForDuet`                                                                                |
| [`server/games/karaoke/library.ts`](../../../server/games/karaoke/library.ts)     | song lists from `content/de/karaoke/` + `/content/karaoke/`, audio at `/media/karaoke/<key>` (host port only)                           |
| [`server/games/karaoke/scoring.ts`](../../../server/games/karaoke/scoring.ts)     | `scoreTrack`, `bestOffset` (latency calibration), `rateLine`, `duetRounds`, `cleanFrames`                                               |
| [`server/games/karaoke/index.ts`](../../../server/games/karaoke/index.ts)         | `Karaoke`: plan, turns, live judging, ratings, results                                                                                  |
| [`client/js/common/mic.ts`](../../../client/js/common/mic.ts) + `mic-worklet.ts`  | the phone as microphone: getUserMedia → AudioWorklet → McLeod pitch detection                                                           |
| [`client/games/karaoke/highway.ts`](../../../client/games/karaoke/highway.ts)     | note highway and lyrics wipe, shared by TV and phone                                                                                    |
| [`client/games/karaoke/backing.ts`](../../../client/games/karaoke/backing.ts)     | the music: audio file with live vocal reduction, or a chiptune rendition of the melody                                                  |

## Songs

`parseUltraStar` reads the header tags and the note lines (`:` normal, `*` golden, `F` freestyle,
`R` rap, `G` golden rap; a beat is 60 000 / (BPM × 4) ms, pitch 0 = C4), duets (`P1`/`P2`),
`#RELATIVE`, and decodes UTF-8 or Windows-1252. `pickWindow` cuts the ~75 s excerpt: the medley
(chorus) markers if present, otherwise whole lines from ~25 % into the song.

## Flow

```
intro → [turn: ready (35 s: mics on, TV preloads) → sing (countdown, lead-in, song) → rate (20 s) → result (9 s)] × plan → finish
```

- `makePlan()` builds the turns from the mode: _stage_ = every player solo, _duet_ =
  `duetRounds` (circle method, partners change, one jury chair per round with an odd number),
  _battle_ = everybody at once. Duets prefer real duet songs, otherwise `splitForDuet`.
- **sing**: the server sets the song clock; phones send pitch frames `[song ms, MIDI × 10]` (~40/s)
  in batches (`onPitch`, validated by `cleanFrames`). Every 400 ms `tick()` judges the lines that
  ended (with a 900 ms grace) and sends live line ratings (`perfect`/`great`/`good`/`meh`).
  "Weiter" ends the song.
- **rate**: everybody who didn't sing (players and audience) gives 1–5 stars; the jury chair
  counts double.

## Scoring

`scoreTrack(lines, frames, tolerance, offset)`: a frame hits a note when it lies inside it and its
pitch is within the tolerance (±1.6 / 1 / 0.6 semitones), **octave independent**. Each note scores
the share of its frames that hit, weighted by length (golden ×2, freestyle 0, rap only needs a
voice); missing frames are misses. 9 000 points for notes + 1 000 for well sung lines = 10 000.

`bestOffset` tries the realistic latencies (TV speaker incl. Bluetooth + phone mic) and keeps the
one where the frames fit the notes best; small offsets win ties, so silence gives 0. The range is
kept narrow on purpose: a wider one would let a wrong melody "fit" by shifting it onto other notes.

With _Töne + Publikum_ the pitch score and the stars count 50/50. Duets add harmony points
(1 000) for lines both partners sang well.

## AI moderator

`ctx.moderate` moments: `turn` (who sings what) and `result`. Besides these, the core offers a welcome and the podium.

## Tests

[`test/karaoke.test.ts`](../../../test/karaoke.test.ts) – pitch detection, UltraStar parsing,
octave-independent scoring, duet pairs, and a whole solo stage (mic check, singing, live line
ratings) end to end.
