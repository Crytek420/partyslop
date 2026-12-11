# Dummkopf – design

Game id `durak` · [Player docs](../../games/dummkopf.md) · general module contract:
[Writing a game](../../../server/games/README.md)

## Files

| File                                                                    |                                                                                                                          |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| [`shared/games/durak.ts`](../../../shared/games/durak.ts)               | contract + `beats(a, d, trump)` (used by the server _and_ the phone to highlight legal cards), `DurakEvent`, `CheatInfo` |
| [`server/games/durak/engine.ts`](../../../server/games/durak/engine.ts) | `DurakEngine`: the rules – pure state, no timers, no I/O                                                                 |
| [`server/games/durak/index.ts`](../../../server/games/durak/index.ts)   | `Durak`: timers, views, achievements                                                                                     |
| [`server/cards.ts`](../../../server/cards.ts)                           | decks, hands and cheat tracking shared by card games                                                                     |
| [`client/js/common/cards.ts`](../../../client/js/common/cards.ts)       | card rendering, hands, piles, touch drag & drop                                                                          |
| [`client/games/durak/`](../../../client/games/durak/)                   | `host.ts` (seats with reacting heads, table, log), `player.ts` (hand), `fixtures.ts` (TV preview)                        |

Cards are strings `"<rank><suit>"` (`"10H"`, `"14S"` = Ass).

## Engine

Every move method (`attack`, `defend`, `transfer`, `take`, `pass`, `accuse`, `endBout`) returns
`{ ok: true, ev: DurakEvent[] }` or `{ ok: false, error }`. The events drive everything else:
the TV log, sounds, phone toasts and the achievement tracking in `index.ts` (`track(ev)`).

- Seats play clockwise; the lowest trump starts. `legalCards(p)` and `roomForAttack()` implement
  the throw-in rules (only ranks already on the table, at most the table limit and never more open
  cards than the defender holds, unless they are taking).
- `endBout()` refills hands to `HAND_SIZE` (6): attacker first, the others clockwise, the
  defender last; then checks who is out. `ranking()` = order of going out; the last one is the
  `durak`.
- **Schieben** (`schieben: true`): `transferCards(p)` lists the defender's cards that push the
  attack on – only while nothing is beaten, all attack cards share one rank and the next player
  can hold all cards on the table. `transfer(p, card)` lays it as another attack card, makes `p`
  the attacker and the next player the defender (`limit` recomputed). Pushing can't be faked, even
  with cheating on.
- **Cheating** (`cheating: true`): illegal attacks/defences are accepted but recorded with a
  `CheatInfo`. `accuse(p)` checks the cheat log of the current bout: a caught cheat is undone (the
  card goes back, with a defence card that may lie on it) and the cheater draws a penalty card; a
  false accusation costs the accuser one. Uncaught cheats are revealed when the bout ends.

## Flow (`index.ts`)

`step()` arms one action timer for whoever has to act; `timeout()` moves for them – an empty table:
the attacker leads their lowest non-trump; open attack cards: the defender takes; otherwise the
bout is closed (everybody passes) – so the game never stalls – also when somebody leaves
(`onLeave` does nothing else). `closeBout()` waits a moment (`CLOSE_MS`) so everybody sees the
completed table. Late joiners watch.

## TV

Seats are built once and only updated, so the heads (`faceEl`) can act out emotions: a resting
pose per seat via `ppBase` (thinking while defending, sad while taking, proud when out) and
short reactions to game events via `reactAvatars` (happy after a defense, laughing/surprised on
Schieben, …) – emotes use the same mechanism. Picking up cards makes no sound. The Dummkopf wears
the clown hat (`wearClownHat`) on the end screen and, through `hat: 'clown'` in the ranking, on
the podium.

## AI moderator

`ctx.moderate` moments: `durak` – the end of the game and who is the Dummkopf; `caught`, `cheat`, `took`, `out` and `transfer` (pushing on 3+ cards). Besides these, the core offers a welcome and the podium.

## Tests

[`test/cards.test.ts`](../../../test/cards.test.ts) – engine rules, throw-ins, refill order,
Schieben, cheating and accusations.
