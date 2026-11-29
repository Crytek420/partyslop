/**
 * Gold: every finished game with at least 2 players pays out a prize pool. The pool grows with
 * the number of players and is split by final place on a linear ladder – the winner gets the
 * most, every place below a bit less, and the last place still gets a share. Ties share a place.
 *
 *   pool          = GOLD_PER_PLAYER × players
 *   weight(place) = players − place + 2
 *   4 players (100 gold): 36 / 29 / 21 / 14
 *
 * Items cost ITEM_PRICE (shared/items.ts, 30): one win ≈ one item, losing every time takes a few games.
 */
export const GOLD_PER_PLAYER = 25;
export const MIN_PLAYERS_FOR_GOLD = 2;

/** Gold per player id for a final ranking (rank 1 = best). Empty with fewer than 2 players. */
export function payouts(ranking: { id: string; rank: number }[]): Map<string, number> {
  const out = new Map<string, number>();
  const n = ranking.length;
  if (n < MIN_PLAYERS_FOR_GOLD) return out;
  const pool = GOLD_PER_PLAYER * n;
  const weight = (rank: number) => Math.max(1, n - rank + 2);
  const sum = ranking.reduce((a, r) => a + weight(r.rank), 0);
  for (const r of ranking) out.set(r.id, Math.round((pool * weight(r.rank)) / sum));
  return out;
}
