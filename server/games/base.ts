import type { GameCtx, GameInstance, HostMsg, Settings } from '../types.ts';
import type { Standing } from '../../shared/games/common.ts';

export type { Standing };

/**
 * Small base class for round based games: one pending step at a time (`after`), which the host
 * can skip with "Weiter" (`skip`), plus score keeping with tie-aware standings.
 */
export class RoundGame<G = {}, S = Settings> implements GameInstance<G> {
  ctx: GameCtx<G>;
  /** the normalized settings */
  s: S;
  /** pid → points */
  scores = new Map<string, number>();
  cancel: (() => void) | null = null;
  pending: (() => void) | null = null;
  phase: string = 'init';

  constructor(ctx: GameCtx<G>, settings: S) {
    this.ctx = ctx;
    this.s = settings;
  }

  start() {}

  /** Runs `fn` after `ms` (replaces the pending step). */
  after(ms: number, fn: () => void) {
    this.cancel?.();
    this.pending = fn;
    this.cancel = this.ctx.timer(ms, () => {
      this.pending = null;
      this.cancel = null;
      fn();
    });
  }

  /** Runs the pending step now (host pressed "Weiter"). */
  skip() {
    if (!this.pending) return;
    const fn = this.pending;
    this.cancel?.();
    this.pending = null;
    this.cancel = null;
    fn();
  }

  stopTimer() {
    this.cancel?.();
    this.cancel = null;
    this.pending = null;
  }

  addScore(pid: string, n: number) {
    this.scores.set(pid, (this.scores.get(pid) || 0) + n);
  }

  initScores() {
    for (const pid of this.ctx.participants()) if (!this.scores.has(pid)) this.scores.set(pid, 0);
  }

  standings(): Standing[] {
    return rankScores([...this.scores].map(([pid, score]) => ({ pid, score })));
  }

  /** A player's name for the AI moderator. */
  pname(pid: string | null | undefined): string {
    return (pid && this.ctx.profile(pid)?.name) || '?';
  }

  /** The AI moderator may say something about the standings between rounds (rarely – they are on the TV). */
  modStandings(round: number, rounds: number, deltas?: Record<string, number>) {
    const st = this.standings();
    if (st.length < 2 || round >= rounds) return;
    const phase = this.phase;
    this.ctx.moderate({
      kind: 'standings',
      what: `Zwischenstand nach Runde ${round} von ${rounds}. Nur kurz: eine Auffälligkeit (Führung, Aufholjagd, Schlusslicht).`,
      facts: {
        stand: st.map((r) => ({
          platz: r.rank,
          name: this.pname(r.pid),
          punkte: r.score,
          dieseRunde: deltas?.[r.pid],
        })),
      },
      weight: 0.3,
      stale: () => this.phase !== phase,
    });
  }

  onHost(msg: HostMsg<G>) {
    if ((msg as { a?: unknown }).a === 'next') this.skip();
  }

  onReconnect(_pid: string) {}

  dispose() {
    this.cancel?.();
  }
}

/** [{ pid, score }] → sorted best first with shared ranks for ties. */
export function rankScores<T extends { score: number }>(arr: T[]): (T & { rank: number })[] {
  const out = [...arr].sort((a, b) => b.score - a.score) as (T & { rank: number })[];
  let last: number | null = null;
  let rank = 0;
  out.forEach((r, i) => {
    if (r.score !== last) rank = i + 1;
    r.rank = rank;
    last = r.score;
  });
  return out;
}
