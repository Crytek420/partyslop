# Deine Mutter Battle – design

Game id `mutter` · [Player docs](../../games/deine-mutter-battle.md) · general module contract:
[Writing a game](../../../server/games/README.md)

## Files

| File                                                                          |                                                                         |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| [`shared/games/mutter.ts`](../../../shared/games/mutter.ts)                   | contract: views, `Turn`, `Fighter`, messages, `MAX_FIRE`/`MAX_BOO`      |
| [`server/games/mutter/index.ts`](../../../server/games/mutter/index.ts)       | `MutterBattle` (writing, schedule, turns, votes, judge, freestyle)      |
| [`server/games/mutter/rules.ts`](../../../server/games/mutter/rules.ts)       | pure rules: round robin, bracket, roast level, hype, judge mapping      |
| [`server/moderator/transcribe.ts`](../../../server/moderator/transcribe.ts)   | speech to text (OpenAI Realtime, transcription intent) + mock           |
| [`client/games/mutter/`](../../../client/games/mutter/)                       | TV arena, phone, preview fixtures                                       |
| [`client/js/common/micstream.ts`](../../../client/js/common/micstream.ts)     | phone mic → PCM16 24 kHz base64 chunks (`pcm-worklet.ts`)               |
| [`content/de/deinemutter/`](../../../content/de/deinemutter/)                 | sentence starters (custom: `/content/deinemutter/`, `config.mutterDir`) |

## Flow

```
intro → write (pool) → plan
  quick:      matchday → [standings → top-up] … → standings(last) → summary → podium
  tournament: n = 2/4/8 → knockout(stage 0)
              else      → qualifier (round robin) → standings → top-up → knockout(top bracketSize(n))
  knockout:   bracket → matches → top-up → next stage … → final → bracket → summary → podium
battle:   matchup → round* (best of X, tournament: stageBestOf) → matchResult
round:    turn(opener) → turn(other) → round winner, hype   (a round = an exchange)
turn:     pick (20 s, timeout: random joke) | countdown (no jokes, 3 s) → freestyle
          → deliver (readMs) → vote (voteTime) → done (roast animation)
```

`play(matches, then)` runs a block of matches from `queue`; `afterBlock` continues the plan. Every
pending step goes through `RoundGame.after`, so the host's _Weiter_ skips it (during a freestyle it
stops the recording).

## Turns, votes, scoring

- `Turn.deliverAt`/`readMs`: the TV pops the words in over `readMs` – the length of the read-out
  (`wavDurationMs`/`mp3DurationMs`) or `readMsOf(text)` (~65 ms per character, the moderator's pace).
- Reactions: per voter and turn up to `MAX_FIRE` 🔥 and `MAX_BOO` 🍅 (`reacts` map). Voters are the
  online players outside the match + the audience. `targetVotes()`: fewer than 2 voters and no AI →
  the target may react (`FighterPhone.canVote`).
- AI judge (`startJudge`): fewer than 2 voters and `ctx.canAsk()` → `ctx.ask` with `JUDGE_SYSTEM`,
  the joke and the opponent's previous joke, from the delivery on; `endVote` waits at most
  `JUDGE_WAIT_MS` and adds `judgeVotes(rating)` (1–10 → up to 9 🔥 / 3 🍅, weighted as 3 voters).
- `roastLevel(fire, boo, voters)`: 🍅 > 🔥 → −1, else net / (3 × voters) → 1/2/3 (≥ ⅓, ≥ ⅔).
- Round: more net 🔥 (`roundWinner`), tie → nobody. Streak ≥ 2 → `hypeFor(streak)` added to the
  score. Battle: first to `roundsToWin(bestOf)`; after `bestOf` rounds without that: more rounds,
  then more net 🔥 in the battle (`Live.net`), else sudden death (the next round with a winner).
- Score (`scores`) = Σ net 🔥 + hype. Quick battle ranks by it; the tournament ranks by the stage
  reached (`reached`), runner-up before the other semi-finalists, then score.

## Freestyle (speech to text)

`ctx.canTranscribe()` / `ctx.transcribe(handlers)` (room.ts) → `ModeratorService.stt`
(`createTranscriber`: needs an OpenAI key; `MODERATOR_MOCK_STT` for tests). `RealtimeTranscriber`
opens `wss://api.openai.com/v1/realtime?intent=transcription` (`MODERATOR_STT_MODEL`, default
`gpt-4o-transcribe`, server VAD 1.2 s). The first `…transcription.completed` ends the freestyle (end
of sentence); `stop()` commits the buffer and waits up to 4 s. The phone streams `{ a: 'mic', pcm }`
(≤ 64 kB base64 each) only after the player tapped _Freestyle_ (the user gesture for
`getUserMedia`). Without a transcriber the TV shows "Freestyle – ihr habt es gehört" and the crowd
votes on what it heard.

## Read-out

`voice` (offered when `deps.moderator.tts`): each joke's read-out is made when it's written
(`ctx.speak`, voice `ash`, `READ_STYLE`), so it's ready when fired. hostEvent
`{ e: 'read', audio, n }`; the TV starts it at `deliverAt`.

## Moderator

`matchup` (hype the battle, no own mother jokes), `match` (winner), `summary` (best and worst joke –
also on the TV's summary screen, `highlights()`).

## Achievements

`mutterficker` (nsfw): the champion (tournament) / every rank-1 player with a positive score (quick).
The registry keeps `ach.mutterficker.sfwName` next to the real name and `achText(def, sfw)` picks
one – `Room.achInfo`, `Room.profileDetails`, `Room.publicProfile` → `Shop.titleOf`, `Shop.listing`
and the `/api/…` profile endpoints pass the lobby's `sfw`. `mama_bombe` (roast 3), `hype` (streak
3), `freestyler` (round won by a freestyle).

## Tests

[`test/mutter.test.ts`](../../../test/mutter.test.ts): rules (round robin, bracket, roast, hype,
judge), SFW achievement names, content, settings, and full games driven by an autoplayer: 2-player
final in 18+ and SFW lobbies, 3-player tournament (qualifier → final), quick battle, freestyle with
the mock transcriber + AI judge + read-out.
