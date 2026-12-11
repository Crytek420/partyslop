/**
 * Color teams for team games (a game module opts in with `teams: { min, max }`).
 * Assignments live in the room and survive between games; unassigned players are balanced in
 * when a game starts.
 */
export const TEAM_COLORS = ['#ff4057', '#4a8cff', '#6fdc4a', '#ffd23f'];
export const MAX_TEAMS = TEAM_COLORS.length;

/**
 * Makes sure every player has a team in [0, count) and no team is empty (as long as there are
 * enough players). Keeps existing choices where possible. Returns a new Map pid -> team.
 */
export function balanceTeams(
  pids: string[],
  current: Map<string, number>,
  count: number,
): Map<string, number> {
  const n = Math.max(1, Math.min(count, pids.length));
  const of = new Map<string, number>();
  const sizes: number[] = Array(n).fill(0);
  for (const pid of pids) {
    const t = current.get(pid);
    if (t !== undefined && Number.isInteger(t) && t >= 0 && t < n) {
      of.set(pid, t);
      sizes[t]++;
    }
  }
  const smallest = () => sizes.indexOf(Math.min(...sizes));
  for (const pid of pids) {
    if (of.has(pid)) continue;
    const t = smallest();
    of.set(pid, t);
    sizes[t]++;
  }
  // nobody may be alone in a crowd: move players from the biggest team until sizes differ by ≤ 1
  for (;;) {
    const max = Math.max(...sizes);
    const min = Math.min(...sizes);
    if (max - min <= 1) break;
    const from = sizes.indexOf(max);
    const to = sizes.indexOf(min);
    const pid = [...of].reverse().find(([, t]) => t === from)![0];
    of.set(pid, to);
    sizes[from]--;
    sizes[to]++;
  }
  return of;
}

/** Random teams of (almost) equal size. */
export function shuffleTeams(
  pids: string[],
  count: number,
  rnd = Math.random,
): Map<string, number> {
  const a = [...pids];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return new Map(a.map((pid, i) => [pid, i % Math.max(1, count)]));
}
