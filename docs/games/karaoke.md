# 🎙️ Karaoke

> Sing against each other – the phone is your microphone!

| Players | Teams | Audience    | Pause         |
| ------- | ----- | ----------- | ------------- |
| 2–12    | –     | rates along | ✘ (real time) |

Needs the phones' **microphone** – browsers only allow it on secure pages, see
[HTTPS](../../README.md#https-microphone--motion-sensors). Without HTTPS the game still works with
_Bewertung: Nur Publikum_.

## How to play

The TV shows scrolling notes (classic karaoke-game style) and the lyrics with a syllable wipe; the phone
listens to its singer.

| Mode           |                                                                                                                     |
| -------------- | ------------------------------------------------------------------------------------------------------------------- |
| **Bühne frei** | everybody sings solo in turn, the others rate with 1–5 stars                                                        |
| **Duett**      | pairs sing together, partners change every round; with an odd number one player is the jury chair and counts double |
| **Battle**     | everybody sings the same song at once – only the notes count                                                        |

Duets prefer real duet songs; solo songs are split (lines alternate, the last line is sung
together). Lines both partners sang well earn harmony points.

## Scoring

Scored by pitch and/or by the audience (_Bewertung_: _Töne + Publikum_ = 50/50, _Nur Töne_,
_Nur Publikum_).

Every phone detects the pitch of its singer ~40 times per second (McLeod pitch method on the
phone – nothing but the note goes over the network). The server compares it with the notes
**octave independently** – men and women can sing everything – with a tolerance of ±1.6 / 1 /
0.6 semitones (_Leicht / Mittel / Schwer_):

- 9 000 points for the notes, by how long they were hit (golden notes double, freestyle notes
  don't count, rap notes only need a voice)
- 1 000 points for well sung lines
- the delay of the TV speaker (Bluetooth!) and the phone mic is measured automatically while
  singing

Lyrics are not checked (as in most karaoke games).

**Originalgesang leiser:** the TV lowers the lead vocals live with Web Audio (the middle of the
stereo image in the voice band; bass and highs stay). Works best with studio mixes with centred
vocals.

## Settings

| Setting               | Default            | Range                                                          |
| --------------------- | ------------------ | -------------------------------------------------------------- |
| Modus                 | Bühne frei         | Bühne frei / Duett / Battle                                    |
| Bewertung             | Töne + Publikum    | Töne + Publikum / Nur Töne (Mikro) / Nur Publikum (ohne Mikro) |
| Schwierigkeit         | Mittel             | Leicht / Mittel / Schwer                                       |
| Länge                 | Ausschnitt (~75 s) | Ausschnitt / Ganzer Song                                       |
| Runden                | 1                  | 1–5                                                            |
| Originalgesang leiser | 80 %               | 0–100 %                                                        |
| Songs                 | all                | song lists                                                     |

## Songs (`/content/karaoke/`)

Songs are [UltraStar](https://usdx.eu/format) files – the open format of UltraStar Deluxe and other free karaoke games,
thousands of them exist for almost every song. One folder per song with the `.txt` and the audio
file (`#MP3:` / `#AUDIO:`, mp3/ogg/m4a/…). Every top level folder is a song list in the settings;
loose songs go to "Meine Songs":

```
/content/karaoke/
  80er/
    Nena - 99 Luftballons/  Nena - 99 Luftballons.txt, Nena - 99 Luftballons.mp3
  Schlager/ …
```

Supported: normal (`:`), golden (`*`, double points), freestyle (`F`), rap (`R`) and golden rap
(`G`) notes, line breaks, `#GAP`, `#START`/`#END`, `#RELATIVE`, duets (`P1`/`P2` with `#P1`/`#P2`
names), the chorus markers `#MEDLEYSTARTBEAT`/`#MEDLEYENDBEAT` (used for the ~75 s excerpts;
without them the excerpt starts about 25 % into the song), UTF-8 and old Windows-1252 files.

Without an audio file the TV plays a chiptune version of the melody – the three built-in demo
songs (folk songs, public domain) work that way. No songs are shipped otherwise (copyright).

---

Developers: [how Karaoke is built](../dev/games/karaoke.md).
