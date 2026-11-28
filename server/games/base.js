/**
 * Small base class for round based games: one pending step at a time (`after`), which the host
 * can skip with "Weiter" (`skip`), plus score keeping with tie-aware standings.
 */
export class RoundGame {
  constructor(ctx, settings) {
    this.ctx = ctx;
    this.s = settings;
    this.scores = new Map();
    this.cancel = null;
    this.pending = null;
    this.phase = 'init';
  }

  /** Runs `fn` after `ms` (replaces the pending step). */
  after(ms, fn) {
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

  addScore(pid, n) {
    this.scores.set(pid, (this.scores.get(pid) || 0) + n);
  }

  initScores() {
    for (const pid of this.ctx.participants()) if (!this.scores.has(pid)) this.scores.set(pid, 0);
  }

  standings() {
    return rankScores([...this.scores].map(([pid, score]) => ({ pid, score })));
  }

  onHost(msg) {
    if (msg.a === 'next') this.skip();
  }

  onReconnect(pid) {
    return pid;
  }

  dispose() {
    this.cancel?.();
  }
}

/** [{ pid, score }] → sorted best first with shared ranks for ties. */
export function rankScores(arr) {
  const out = [...arr].sort((a, b) => b.score - a.score);
  let last = null;
  let rank = 0;
  out.forEach((r, i) => {
    if (r.score !== last) rank = i + 1;
    r.rank = rank;
    last = r.score;
  });
  return out;
}
