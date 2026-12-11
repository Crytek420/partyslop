# 📻 Reimschlacht

> Rap battles: fill the gap, rhyme the punchline, win the crowd.

| Players | Teams | Audience    | Pause |
| ------- | ----- | ----------- | ----- |
| 3–10    | –     | votes along | ✔    |

## How to play

Every round the players are paired up on a topic ("Battle im Baumarkt"); with an odd number one
battle has three rappers.

1. **Words:** you fill the gaps at the end of the two setup lines of your verse, answering small
   questions ("Ein Getränk") – pick words you can rhyme on. With the setting **Reimwörter: Vom
   Gegner** you fill your _opponent's_ lines instead – pick mean ones. Where the line depends on the
   gender of the word ("den größten Hammer" / "die größte Zange"), the phone asks for
   der/die/das/Mehrzahl – guessed from the word (or an article typed in front), changeable with one
   tap – and shows the finished line. The examples from the battle file stand in when nobody
   answers.
2. **Punchlines:** you write the punchline under each of your setup lines. The phone shows live
   whether a line rhymes. Typed but unsent words and lines are sent automatically when the time
   runs out.
3. **Battle:** the TV performs the battles over a chiptune boom-bap beat, word by word, with the
   avatars on a stage – and **raps them out loud** if the server has an OpenAI key (see
   [AI moderator](../ai-moderator.md)). The voice raps exactly the lines – a take with ad-libs
   (like a shouted "Reim!") is thrown away and tried once more. Without a punchline the rapper
   stutters.
4. Everybody else throws 🔥 and 🍅 during the verse and then votes for the better verse.

## Scoring

|                           | Points |
| ------------------------- | ------ |
| Per punchline that rhymes | 50     |
| Per vote                  | 100    |
| Winning the battle        | +100   |
| All votes (**MIC DROP**)  | +200   |

Everything is multiplied by the round number. The rhyme check is forgiving: "Hammer/Jammer",
"Zange/lange", "Bär/schwer" and "König/wenig" rhyme, a word never rhymes with itself.

## Settings

| Setting                         | Default          | Range                                 |
| ------------------------------- | ---------------- | ------------------------------------- |
| Runden                          | 2                | 1–3                                   |
| Reimwörter                      | Selbst aussuchen | Selbst aussuchen / Vom Gegner         |
| Zeit für die Reimwörter         | 40 s             | 20–90 s                               |
| Zeit für die Punchlines         | 90 s             | 45–180 s                              |
| Zeit zum Abstimmen              | 20 s             | 10–60 s                               |
| Der Fernseher rappt (KI-Stimme) | on               | only with an OpenAI key on the server |
| Battle-Sammlungen               | all              | built-in and own sets                 |

## Own battles (`/content/reimschlacht/`)

One battle per line: the topic, then two slots. A slot is the question for the word giver with
example answers in brackets, `::`, and the setup line; `___` is the word to rhyme on and must end
the line (punctuation may follow).

Words before the gap that depend on the gender of the word come as
`{männlich|weiblich|sächlich|Mehrzahl}` – exactly four forms, a form may be empty ("du bist nur
`{ein|eine|ein|}` \_\_\_"). In such a line every example carries its article: `der Hammer`,
`die Zange`, `das Brot`, plural `die Socken (Mz.)`. Lines without `{…}` take plain examples.

```
# Thema | Frage [Beispiel, Beispiel] :: Zeile, die mit ___ endet | Frage [Beispiele] :: Zeile ___
@titel: Meine Battles
@icon: 🎤
Battle in der Stammkneipe | Ein Getränk [das Bier, der Korn, die Apfelschorle] :: Ich bin hier Stammgast, du verträgst {keinen|keine|kein|keine} ___ | Ein Kneipenspiel [Dart, Kicker, Skat] :: Und du verlierst sogar beim ___
```

General rules (headers, comments, folders): [Content files](../shares/content.md). Examples:
[`mounts/content/reimschlacht/`](../../mounts/content/reimschlacht/).

---

Developers: [how Reimschlacht is built](../dev/games/reimschlacht.md).
