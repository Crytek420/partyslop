# Preisfieber – design

Game id `price` · [Player docs](../../games/preisfieber.md) · general module contract:
[Writing a game](../../../server/games/README.md)

Preisfieber is the smallest game module: a **variant of the [Schätzomat](schaetzomat.md)
engine**. It has no contract and no screens of its own.

## Files

| File                                                                          |                                                    |
| ----------------------------------------------------------------------------- | -------------------------------------------------- |
| [`server/games/price/index.ts`](../../../server/games/price/index.ts)         | `VARIANT` + the `GameDef` (~50 lines)              |
| [`server/games/price/i18n/de.json`](../../../server/games/price/i18n/de.json) | name, texts, achievements                          |
| [`client/games/price/`](../../../client/games/price/)                         | `host.ts` / `player.ts` re-export the quiz screens |

## How it reuses the quiz

```ts
const VARIANT: QuizVariant = { ns: 'price', icon: '🏷️', loadSets, score: scorePrice };
create(ctx, settings) { return new Quiz(ctx, settings, VARIANT); }
```

- `ns` switches the i18n namespace, so all texts on TV and phone are Preisfieber's.
- `loadSets` reads [`content/de/preisfieber/`](../../../content/de/preisfieber/) and
  `/content/preisfieber/` with the quiz's question parser (same line format).
- `scorePrice` (in `server/games/quiz/index.ts`) drops every guess above the price
  (`over: true`, 0 points) and scores the rest with `scoreRound`, so ties, the second place and the
  exact bonus behave exactly like the Schätzomat.

Everything else – flow, screens, CSS, content tracking, moderator moments – is the Schätzomat's;
see its [design](schaetzomat.md).

## Tests

[`test/games.test.ts`](../../../test/games.test.ts) (`scorePrice`),
[`test/tracking.test.ts`](../../../test/tracking.test.ts) (content tracking).
