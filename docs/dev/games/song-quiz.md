# Song Quiz – design

Game id `songs` · [Player docs](../../games/song-quiz.md) · general module contract:
[Writing a game](../../../server/games/README.md)

## Files

| File                                                                  |                                                                                                                                  |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| [`shared/games/songs.ts`](../../../shared/games/songs.ts)             | contract: `SongHostView` (`intro`, `listen`, `reveal`), `SongPlayerView` (`place`, `year`, `reveal` …), `SongSource`, `SongCard` |
| [`server/games/songs/index.ts`](../../../server/games/songs/index.ts) | `SongQuiz`, `slotCorrect`, `yearPoints`                                                                                          |
| [`server/games/songs/match.ts`](../../../server/games/songs/match.ts) | forgiving title/artist matching                                                                                                  |
| [`server/music.ts`](../../../server/music.ts)                         | `MusicLibrary` (`ctx.music`): song lists, yt-dlp downloads, `library.json`                                                       |
| [`client/games/songs/`](../../../client/games/songs/)                 | `host.ts`, `player.ts` (timeline / year input), `song-player.ts` (audio file or YouTube embed)                                   |

## The music library

The song lists (`/songs` + built-in [`content/de/songs/`](../../../content/de/songs/)) are only metadata. `MusicLibrary`
turns every song into a playable source (`SongSource`): a downloaded file in `/music`, an own
audio file, or – in stream mode – a resolved YouTube video id that `song-player.ts` plays with the
YouTube embed in the host browser. Preloading (`MUSIC_PRELOAD`) runs in the background on start and
whenever the lobby opens; the settings' `library` info field shows `ready/total`. Audio is served
to host screens only.

Starting the game kicks off downloads for the selected lists, so the next attempt works even if
few songs were ready. Songs the VIP has not heard yet come first (content tracking).

## Flow

```
intro (14 s) → listen (clipTime) ─(all done)→ reveal (9 s) → listen … → finish
```

- Starting cards and round songs are drawn from the same deck (`draw()`), so a song never comes
  up twice in a game.
- `startOffset()`: the song file's start, or `auto` ≈ a third into the song (usually the chorus),
  `start` or `random`.
- Phone messages: `place` (slot in the timeline) or `year`, `name` (title + artist, once), `buy`
  (3 coins, timeline only), `decade` (1 coin hint).

## Rules in code

- `slotCorrect(timeline, slot, year)` – a slot is correct if the year fits between its neighbours
  (equal years count on either side).
- `yearPoints(diff)`: 5 / 3 / 2 / 1 / 0 for 0 / ≤1 / ≤3 / ≤5 / more years.
- Coins: start 2, max 5, +1 for title _and_ artist right.
- Timeline mode ends as soon as somebody has `target` cards (`winners()`); the final score is
  `cards × 10 + coins`, so coins break ties.
- `matches()` normalises case, accents and punctuation, accepts bracket parts and long enough
  partial titles, and uses the shared Levenshtein similarity for typos.

## AI moderator

`ctx.moderate` moments: `reveal` (the song and how the players did). Besides these, the core offers a welcome and the podium.

## Tests

[`test/songs.test.ts`](../../../test/songs.test.ts) (song file parsing, YouTube ids, fuzzy
matching, timeline slots and year points), plus the e2e and demo suites
([`test/helpers.ts`](../../../test/helpers.ts) starts servers with temporary mount folders).
