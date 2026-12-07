# 📻 Reimschlacht

> Rap battles with words your opponent picked for you.

| Players | Teams | Audience | Pause |
|---------|-------|----------|-------|
| 3–10 | – | votes along | ✔ |

## How to play

Every round the players are paired up on a topic ("Battle im Baumarkt"); with an odd number one
battle has three rappers.

1. **Words:** you give your opponent two words, answering small questions ("Ein Getränk"). They
   end up at the end of the setup lines of their verse, so they have to rhyme on them – pick mean
   ones. The examples from the battle file stand in when nobody answers.
2. **Punchlines:** you write the punchline under each of your own setup lines. The phone shows
   live whether a line rhymes. Typed but unsent words and lines are sent automatically when the time
   runs out.
3. **Battle:** the TV performs the battles over a chiptune boom-bap beat, word by word, with the
   avatars on a stage – and **raps them out loud** if the server has an OpenAI key (see
   [AI moderator](../ai-moderator.md)). Without a punchline the rapper stutters.
4. Everybody else throws 🔥 and 🍅 during the verse and then votes for the better verse.

## Scoring

| | Points |
|-|--------|
| Per punchline that rhymes | 50 |
| Per vote | 100 |
| Winning the battle | +100 |
| All votes (**MIC DROP**) | +200 |

Everything is multiplied by the round number. The rhyme check is forgiving: "Hammer/Jammer",
"Zange/lange", "Bär/schwer" and "König/wenig" rhyme, a word never rhymes with itself.

## Settings

| Setting | Default | Range |
|---------|---------|-------|
| Runden | 2 | 1–3 |
| Zeit für die Reimwörter | 40 s | 20–90 s |
| Zeit für die Punchlines | 90 s | 45–180 s |
| Zeit zum Abstimmen | 20 s | 10–60 s |
| Der Fernseher rappt (KI-Stimme) | on | only with an OpenAI key on the server |
| Battle-Sammlungen | all | built-in and own sets |

## Own battles (`/content/reimschlacht/`)

One battle per line: the topic, then two slots. A slot is the question for the word giver with
example answers in brackets, `::`, and the setup line; `___` is the opponent's word and must end
the line (punctuation may follow):

```
# Thema | Frage [Beispiel, Beispiel] :: Zeile, die mit ___ endet | Frage [Beispiele] :: Zeile ___
@titel: Meine Battles
@icon: 🎤
Battle in der Stammkneipe | Ein Getränk [Bier, Korn, Apfelschorle] :: Ich bin hier Stammgast, du verträgst kein ___ | Ein Kneipenspiel [Dart, Kicker, Skat] :: Und du verlierst sogar beim ___
```

General rules (headers, comments, folders): [Content files](../shares/content.md). Examples:
[`mounts/content/reimschlacht/`](../../mounts/content/reimschlacht/).

---

Developers: [how Reimschlacht is built](../dev/games/reimschlacht.md).
