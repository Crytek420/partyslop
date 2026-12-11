# Reimschlacht – design

Game id `rap` · [Player docs](../../games/reimschlacht.md) · general module contract:
[Writing a game](../../../server/games/README.md)

## Files

| File                                                              |                                                                                                                                                                                                                                    |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`shared/games/rap.ts`](../../../shared/games/rap.ts)             | contract: `Bar` (setup line + punchline), `Verse`, `VerseTiming`, views `intro`, `words`, `write`, `prep`, `battle`, `vote`, `result`, `scores`; `BPM` (90), `BAR_MS`; grammar: `Gender`, `inflect`, `splitArticle`, `guessGender` |
| [`shared/rhyme.ts`](../../../shared/rhyme.ts)                     | the German rhyme check (`rhymes`, `rhymeKey`, `sound`) – the phone uses it live, the server for scoring                                                                                                                            |
| [`server/games/rap/index.ts`](../../../server/games/rap/index.ts) | `Rap`, `parseTopicFile`, `pairUp`, `scoreBattle`                                                                                                                                                                                   |
| [`server/games/rap/mp3.ts`](../../../server/games/rap/mp3.ts)     | MP3 duration from the frame headers (to time the verse to the rapped voice)                                                                                                                                                        |
| [`client/games/rap/`](../../../client/games/rap/)                 | `host.ts` (stage, beat, word-by-word text), `player.ts`, `fixtures.ts` (TV preview)                                                                                                                                                |

## Flow

```
intro → [round: words (wordTime) → write (writeTime) → prep (voices) → battle 1: verses → vote → result → battle 2 … → scores] × rounds → finish
```

1. **Pairing** – `pairUp()` pairs the players, the last battle has three with an odd number. Each
   battle gets a topic from the battle files.
2. **words** – every rapper answers the slots of their own verse (setting `words: 'self'`, the
   default) or of their _opponent's_ (`words: 'opponent'`) – `{ a: 'word', g? }`, `MAX_WORD`. In a
   gendered slot `g` is the gender of the word (see [Grammar](#grammar)). Missing words are replaced
   by one of the slot's examples.
3. **write** – every rapper writes the punchline under each setup line, which now ends in the
   word (`{ a: 'bar' }`, `MAX_BAR`). The phone checks the rhyme live with `rhyme.ts`.
4. **prep** – with a voice, the server lets the [AI moderator's](../../ai-moderator.md) speech
   provider rap all verses at once (`ctx.speak(text, { voice, instructions: RAP_STYLE, kind: 'rap' })`,
   one voice per rapper), at most `PREP_MAX_MS` (25 s). `mp3DurationMs` gives the length of each
   verse. The realtime voice is a conversational model: `RAP_STYLE` never says "Reim" (it took
   that as a cue to shout "Reimt!" after the punchlines) and forbids ad-libs, and `RAP_BANNED`
   (passed as `banned` to `speak` → `readVerbatim`) rejects a take with such a word that isn't in
   the lines; a rejected take is tried once more, then the verse has no voice.
5. **battle** – `VerseTiming`: verse _i_ starts at `verses[i].at`, two intro bars, then one line per
   bar of the 90 BPM beat – or as long as the rapped voice takes. After "Weiter" or a late timer the
   remaining verses are moved to now. Missing punchlines become `STUTTER`. Phones throw 🔥/🍅
   (`MAX_REACTS` per phone and verse).
6. **vote** – everybody but the rappers votes, the audience too (not scored). A verse against
   silence needs no vote. The host can censor a verse (votes for it are dropped).

## Rules in code

`scoreBattle(rappers, verses, votes, rhymed, mult)`: `rhyme` 50 per rhyming punchline, `vote` 100
per vote, `win` 100, `sweep` 200 (MIC DROP – all votes); a rapper without a verse forfeits.
`mult` = the round number.

## Grammar

German articles and adjectives follow the gender of the noun, so a fixed "ich hab den größten \_\_\_"
breaks with "Zange". The setup lines of the battle files carry the forms as
`{männlich|weiblich|sächlich|Mehrzahl}` groups (the file is split at `|`, `parseTopicFile` splits
again outside `{ }`); a slot with a group is _gendered_ and its examples carry an article
(`der Hammer`, `die Socken (Mz.)` → `Example { word, g }`).

- `inflect(line, g)` fills the groups (an empty form leaves no double space).
- The phone (`WordTask.gendered`, raw `pre`) shows der/die/das/Mehrzahl buttons and the finished
  line; until the player taps one, the gender comes from an article typed in front
  (`splitArticle`: "die Zange") or from the ending (`guessGender`: -e/-ung/-heit → f,
  -chen/-um/-o → n, else m).
- The server strips a typed article and takes `g` from the message, else from the article, else
  `guessGender` (bots). `BarTask.pre` and `Bar.pre` are inflected already – the TV and the rhyme
  check never see a group.

## Rhymes

`rhyme.ts` compares the sound of the last stressed vowel onward (`rhymeKey`), with German
spelling normalised (`sound`: ä/e, ie, ck/k, final devoicing …), so "Hammer/Jammer",
"Zange/lange", "Bär/schwer" and "König/wenig" rhyme; a word never rhymes with itself.

## Tests

[`test/rap.test.ts`](../../../test/rap.test.ts) – parser, pairing, rhymes, scoring, timing;
TV layouts: `scripts/shoot.sh rap`.
