# Reimschlacht – design

Game id `rap` · [Player docs](../../games/reimschlacht.md) · general module contract:
[Writing a game](../../../server/games/README.md)

## Files

| File | |
|------|-|
| [`shared/games/rap.ts`](../../../shared/games/rap.ts) | contract: `Bar` (setup line + punchline), `Verse`, `VerseTiming`, views `intro`, `words`, `write`, `prep`, `battle`, `vote`, `result`, `scores`; `BPM` (90), `BAR_MS` |
| [`shared/rhyme.ts`](../../../shared/rhyme.ts) | the German rhyme check (`rhymes`, `rhymeKey`, `sound`) – the phone uses it live, the server for scoring |
| [`server/games/rap/index.ts`](../../../server/games/rap/index.ts) | `Rap`, `parseTopicFile`, `pairUp`, `scoreBattle` |
| [`server/games/rap/mp3.ts`](../../../server/games/rap/mp3.ts) | MP3 duration from the frame headers (to time the verse to the rapped voice) |
| [`client/games/rap/`](../../../client/games/rap/) | `host.ts` (stage, beat, word-by-word text), `player.ts`, `fixtures.ts` (TV preview) |

## Flow

```
intro → [round: words (wordTime) → write (writeTime) → prep (voices) → battle 1: verses → vote → result → battle 2 … → scores] × rounds → finish
```

1. **Pairing** – `pairUp()` pairs the players, the last battle has three with an odd number. Each
   battle gets a topic from the battle files.
2. **words** – every rapper answers the slots of their *opponent's* verse (`{ a: 'word' }`,
   `MAX_WORD`). Missing words are replaced by one of the slot's examples.
3. **write** – every rapper writes the punchline under each setup line, which now ends in the
   opponent's word (`{ a: 'bar' }`, `MAX_BAR`). The phone checks the rhyme live with `rhyme.ts`.
4. **prep** – with a voice, the server lets the [AI moderator's](../../ai-moderator.md) speech
   provider rap all verses at once (`ctx.speak(text, { voice, instructions: RAP_STYLE, kind: 'rap' })`,
   one voice per rapper), at most `PREP_MAX_MS` (25 s). `mp3DurationMs` gives the length of each
   verse.
5. **battle** – `VerseTiming`: verse *i* starts at `verses[i].at`, two intro bars, then one line per
   bar of the 90 BPM beat – or as long as the rapped voice takes. After "Weiter" or a late timer the
   remaining verses are moved to now. Missing punchlines become `STUTTER`. Phones throw 🔥/🍅
   (`MAX_REACTS` per phone and verse).
6. **vote** – everybody but the rappers votes, the audience too (not scored). A verse against
   silence needs no vote. The host can censor a verse (votes for it are dropped).

## Rules in code

`scoreBattle(rappers, verses, votes, rhymed, mult)`: `rhyme` 50 per rhyming punchline, `vote` 100
per vote, `win` 100, `sweep` 200 (MIC DROP – all votes); a rapper without a verse forfeits.
`mult` = the round number.

## Rhymes

`rhyme.ts` compares the sound of the last stressed vowel onward (`rhymeKey`), with German
spelling normalised (`sound`: ä/e, ie, ck/k, final devoicing …), so "Hammer/Jammer",
"Zange/lange", "Bär/schwer" and "König/wenig" rhyme; a word never rhymes with itself.

## Tests

[`test/rap.test.ts`](../../../test/rap.test.ts) – parser, pairing, rhymes, scoring, timing;
TV layouts: `scripts/shoot.sh rap`.
