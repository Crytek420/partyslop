import { RoundGame } from '../base.ts';
import { World, type WorldEvent } from './world.ts';
import { aiInput, newMem, type AiMem, type AiState } from './ai.ts';
import { volleyBot } from './bot.ts';
import {
  COUNTDOWN_MS,
  OVER_MS,
  PACE,
  PACES,
  PHONE_EVERY,
  POINT_MS,
  SERVE_HOLD_MS,
  TICK_MS,
  type LastPoint,
  type Pace,
  type Phase,
  type PointReason,
  type SideInfo,
  type VolleyMsg,
  type VolleySettings,
  type VolleyTypes,
} from '../../../shared/games/volley.ts';
import type { GameDef } from '../../types.ts';

const INTRO_MS = 12_000;
/** how well the CPU plays a crab whose player is gone */
const CPU_SKILL = 0.6;
/** a rally this long (over the net) is worth a word from the moderator */
const LONG_RALLY = 8;

const TEAM_FALLBACK = ['#ff4057', '#4a8cff'];

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(-1, Math.min(1, n)) : 0;
};

/**
 * Krabbenvolley: two teams, one on each side of the net. The world (world.ts) moves the crabs and
 * the ball; this class runs the set around it: the countdown, the serves, the points, the end.
 * Whoever wins a point serves the next one; when the serve changes sides, the next crab of that
 * team serves (rotation). A set goes to `points`, with two points ahead (at most four over).
 */
class Volley extends RoundGame<VolleyTypes, VolleySettings> {
  world: World;
  sides: SideInfo[];
  gamePhase: Phase = 'countdown';
  phaseEndsAt = 0;
  score: [number, number] = [0, 0];
  /** the biggest deficit of each side in this set (the comeback) */
  behind: [number, number] = [0, 0];
  serveSide = 0;
  /** whose turn to serve it is next within each side (rotation) */
  rot: [number, number] = [0, 0];
  last: LastPoint | null = null;
  winner: number | null = null;
  /** the last touch of each side was a spike (crab index, -1) */
  spikeBy: [number, number] = [-1, -1];
  /** players who left: their crab is played by the CPU for good */
  gone = new Set<string>();
  mems = new Map<string, AiMem>();
  stopTick: (() => void) | null = null;
  lastStep = 0;
  tickN = 0;
  pace: number;

  constructor(ctx: Volley['ctx'], s: VolleySettings) {
    super(ctx, s);
    this.pace = PACE[s.pace] ?? 1;
    const pids = ctx.participants();
    const teams = ctx.teams().filter((tm) => tm.members.some((p) => pids.includes(p)));
    const sideOf = new Map<string, number>();
    if (teams.length >= 2) {
      teams.slice(0, 2).forEach((tm, side) => {
        for (const p of tm.members) if (pids.includes(p)) sideOf.set(p, side);
      });
    }
    // anybody without a (valid) team: to the smaller side
    for (const p of pids) {
      if (sideOf.has(p)) continue;
      const n0 = [...sideOf.values()].filter((v) => v === 0).length;
      sideOf.set(p, n0 <= sideOf.size - n0 ? 0 : 1);
    }
    this.sides = [0, 1].map((side) => {
      const tm = teams[side];
      return {
        side,
        team: tm?.id ?? side,
        name: tm?.name ?? ctx.t(`teams.names.${side}`),
        color: tm?.color ?? TEAM_FALLBACK[side],
        members: pids.filter((p) => sideOf.get(p) === side),
        score: 0,
      };
    });
    this.world = new World({
      pids,
      sides: pids.map((p) => sideOf.get(p)!),
      touchRule: s.touches,
    });
    this.serveSide = Math.random() < 0.5 ? 0 : 1;
    this.initScores();
  }

  // ------------------------------------------------------------------ flow

  override start() {
    this.phase = 'intro';
    this.ctx.host({
      screen: 'intro',
      key: 'intro',
      endsAt: Date.now() + INTRO_MS,
      points: this.s.points,
      touches: this.s.touches,
      pace: this.s.pace,
      sides: this.sideInfo(),
    });
    this.ctx.allPlayers((pid) => {
      const side = this.sideOfPid(pid);
      return {
        screen: 'intro',
        key: 'intro',
        side,
        color: this.sides[side].color,
        teamName: this.sides[side].name,
      };
    });
    this.after(INTRO_MS, () => this.begin());
  }

  begin() {
    this.phase = 'play';
    this.gamePhase = 'countdown';
    this.phaseEndsAt = Date.now() + COUNTDOWN_MS;
    this.world.serve(this.pickServer(this.serveSide));
    this.broadcast();
    this.lastStep = Date.now();
    this.loop();
    this.after(COUNTDOWN_MS, () => this.serve(false));
  }

  /** The next crab of a side to serve. */
  pickServer(side: number): number {
    const team = this.world.team(side);
    if (!team.length) return this.world.team(1 - side)[0] ?? 0;
    return team[this.rot[side] % team.length];
  }

  /** A serve: `reset` puts everybody back to their places (not needed after the countdown). */
  serve(reset = true) {
    if (this.phase !== 'play') return;
    if (reset) this.world.serve(this.pickServer(this.serveSide));
    else this.world.heldUntil = this.world.clock + SERVE_HOLD_MS;
    this.gamePhase = 'serve';
    this.spikeBy = [-1, -1];
    const pid = this.world.crabs[this.world.server]?.pid;
    if (pid) this.ctx.hostEvent({ e: 'serve', pid });
    this.broadcast();
  }

  loop() {
    this.stopTick = this.ctx.timer(TICK_MS, () => {
      const now = Date.now();
      const dt = Math.min(0.1, Math.max(0, (now - this.lastStep) / 1000));
      this.lastStep = now;
      this.step(dt);
      if (this.phase === 'play') this.loop();
    });
  }

  step(dt: number) {
    const w = this.world;
    for (const c of w.crabs) c.cpu = this.gone.has(c.pid) || !this.ctx.isOnline(c.pid);
    if (this.gamePhase !== 'countdown') {
      this.cpuInputs();
      this.handle(w.step(dt * this.pace));
      if (this.gamePhase === 'serve' && !w.held) {
        this.gamePhase = 'rally';
        this.broadcast();
      }
    }
    this.tickN++;
    const t = w.tick();
    this.ctx.hostEvent({ e: 'tick', ...t });
    if (this.tickN % PHONE_EVERY === 0)
      for (const c of w.crabs)
        if (!this.gone.has(c.pid)) this.ctx.playerEvent(c.pid, { e: 'tick', ...t });
  }

  cpuInputs() {
    const w = this.world;
    if (!w.crabs.some((c) => c.cpu)) return;
    const st: AiState = {
      crabs: w.crabs,
      ball: w.ball,
      held: w.held,
      dead: w.dead,
      touchSide: w.touchSide,
      touches: w.touches,
      touchRule: w.touchRule,
      server: w.held ? w.server : -1,
    };
    w.crabs.forEach((c, i) => {
      if (!c.cpu) return;
      let mem = this.mems.get(c.pid);
      if (!mem) this.mems.set(c.pid, (mem = newMem()));
      const inp = aiInput(st, i, CPU_SKILL, mem, w.clock);
      w.input(i, inp.x, !!inp.j);
    });
  }

  handle(events: WorldEvent[]) {
    const w = this.world;
    for (const ev of events) {
      switch (ev.e) {
        case 'touch': {
          const c = w.crabs[ev.i];
          this.ctx.hostEvent({
            e: 'touch',
            i: ev.i,
            x: ev.x,
            y: ev.y,
            power: Math.round(ev.power),
            spike: ev.spike && ev.counted,
          });
          if (!c || !ev.counted) break;
          this.spikeBy[c.side] = ev.spike ? ev.i : -1;
          if (!this.gone.has(c.pid)) {
            this.ctx.playerEvent(c.pid, { e: 'touch' });
            this.ctx.stat(c.pid, 'touches');
          }
          break;
        }
        case 'jump':
          this.ctx.hostEvent(ev);
          break;
        case 'net':
        case 'wall':
          this.ctx.hostEvent({ e: ev.e, x: ev.x, y: ev.y });
          break;
        case 'sand':
          this.ctx.hostEvent({ e: 'sand', x: ev.x, y: ev.y });
          if (this.gamePhase === 'serve' || this.gamePhase === 'rally')
            this.point(1 - ev.side, 'sand', ev.side);
          break;
        case 'fault':
          if (this.gamePhase === 'serve' || this.gamePhase === 'rally') {
            w.kill();
            this.point(1 - ev.side, 'touches', ev.side);
          }
          break;
      }
    }
  }

  /** `side` wins a point; the ball came down on (or was touched too often by) `on`. */
  point(side: number, reason: PointReason, on: number) {
    const w = this.world;
    const other = 1 - side;
    const servedBy = w.crabs[w.server];
    // who earned it: the last touch of the winning team, if the ball came down on the other side
    const byIdx = reason === 'sand' && on === other ? w.lastBy[side] : -1;
    const by = byIdx >= 0 ? (w.crabs[byIdx]?.pid ?? null) : null;
    const ace =
      reason === 'sand' &&
      on === other &&
      !!servedBy &&
      servedBy.side === side &&
      w.rallyTouches[side] === 1 &&
      w.rallyTouches[other] === 0 &&
      w.lastBy[side] === w.server;
    this.score[side]++;
    this.sides[side].score = this.score[side];
    this.behind[other] = Math.max(this.behind[other], this.score[side] - this.score[other]);
    this.last = { side, reason, by, ace };
    const rally = w.crossings;
    this.gamePhase = 'point';
    this.phaseEndsAt = Date.now() + POINT_MS;
    this.ctx.hostEvent({ e: 'point', side, reason, by, ace, rally });
    for (const c of w.crabs)
      if (!this.gone.has(c.pid)) this.ctx.playerEvent(c.pid, { e: 'point', won: c.side === side });
    for (const pid of this.sides[side].members) this.addScore(pid, 1);
    if (by && !this.gone.has(by)) {
      this.ctx.stat(by, 'points');
      if (ace) {
        this.ctx.stat(by, 'aces');
        this.ctx.unlock(by, 'ace');
      }
      if (this.spikeBy[side] === byIdx) this.ctx.unlock(by, 'spike');
    }
    // the serve: stays with the winner, or goes over (and the next crab of that team serves)
    if (this.serveSide !== side) {
      this.serveSide = side;
      this.rot[side]++;
    }
    const won = this.decided();
    if (won !== null) {
      this.over(won);
      return;
    }
    this.broadcast();
    if (rally >= LONG_RALLY)
      this.ctx.moderate({
        kind: 'rally',
        weight: 0.5,
        what: `Was für ein Ballwechsel: ${rally} Mal übers Netz, dann holt ${this.sides[side].name} den Punkt.`,
        facts: { stand: `${this.score[0]}:${this.score[1]}`, punkt: this.sides[side].name },
        stale: () => this.gamePhase !== 'point',
      });
    else if (this.setPoint() >= 0)
      this.ctx.moderate({
        kind: 'setpoint',
        weight: 0.4,
        what: `Satzball für ${this.sides[this.setPoint()].name}!`,
        facts: { stand: `${this.score[0]}:${this.score[1]}` },
        stale: () => this.gamePhase !== 'point',
      });
    this.after(POINT_MS, () => this.serve());
  }

  /** The side that has won the set, or null. */
  decided(): number | null {
    const [a, b] = this.score;
    const target = this.s.points;
    for (const side of [0, 1]) {
      const me = side === 0 ? a : b;
      const them = side === 0 ? b : a;
      if (me >= target && (me - them >= 2 || me >= target + 4)) return side;
    }
    return null;
  }

  /** A side one point from winning (-1: none). */
  setPoint(): number {
    for (const side of [0, 1]) {
      const save = this.score[side];
      this.score[side]++;
      const won = this.decided();
      this.score[side] = save;
      if (won === side) return side;
    }
    return -1;
  }

  over(side: number) {
    this.gamePhase = 'over';
    this.winner = side;
    this.phaseEndsAt = Date.now() + OVER_MS;
    const other = 1 - side;
    for (const pid of this.sides[side].members) {
      if (this.gone.has(pid)) continue;
      if (this.score[other] === 0 && this.s.points >= 5) this.ctx.unlock(pid, 'shutout');
      if (this.behind[side] >= 5) this.ctx.unlock(pid, 'comeback');
    }
    this.broadcast();
    this.ctx.moderate({
      kind: 'won',
      weight: 0.8,
      what: `${this.sides[side].name} gewinnt den Satz ${this.score[side]}:${this.score[other]}!`,
      facts: { team: this.sides[side].members.map((p) => this.pname(p)) },
      stale: () => this.phase !== 'play',
    });
    this.after(OVER_MS, () => this.finishGame());
  }

  finishGame() {
    this.phase = 'done';
    this.stopTick?.();
    this.stopTick = null;
    const ranking = [];
    for (const sd of this.sides) {
      const own = this.score[sd.side];
      const them = this.score[1 - sd.side];
      for (const pid of sd.members)
        ranking.push({
          id: pid,
          score: own,
          rank: this.winner === null ? undefined : sd.side === this.winner ? 1 : 2,
          label: this.ctx.t('volley.label', { team: sd.name, a: own, b: them }),
        });
    }
    this.ctx.finish(ranking, {
      teams: this.sides.map((sd) => ({ id: sd.team, score: this.score[sd.side] })),
    });
  }

  // ------------------------------------------------------------------ views

  sideOfPid(pid: string): number {
    const c = this.world.crabs.find((k) => k.pid === pid);
    return c?.side ?? 0;
  }

  sideInfo(): SideInfo[] {
    return this.sides.map((sd) => ({ ...sd, members: [...sd.members] }));
  }

  broadcast() {
    if (this.phase !== 'play') return;
    const w = this.world;
    const server = w.crabs[w.server]?.pid ?? null;
    const setPoint = this.gamePhase === 'over' ? -1 : this.setPoint();
    this.ctx.host({
      screen: 'play',
      key: 'play',
      order: w.crabs.map((c) => c.pid),
      sideOf: w.crabs.map((c) => c.side),
      sides: this.sideInfo(),
      points: this.s.points,
      touches: this.s.touches,
      phase: this.gamePhase,
      phaseEndsAt: this.phaseEndsAt,
      server,
      serveSide: this.serveSide,
      last: this.last,
      setPoint,
      winner: this.winner,
    });
    this.ctx.allPlayers((pid) => this.playerView(pid));
  }

  playerView(pid: string): VolleyTypes['player'] {
    const w = this.world;
    const side = this.sideOfPid(pid);
    const me = this.sides[side];
    return {
      screen: 'play',
      key: 'play',
      me: pid,
      order: w.crabs.map((c) => c.pid),
      sideOf: w.crabs.map((c) => c.side),
      side,
      color: me.color,
      teamName: me.name,
      score: [this.score[side], this.score[1 - side]],
      otherColor: this.sides[1 - side].color,
      points: this.s.points,
      phase: this.gamePhase,
      phaseEndsAt: this.phaseEndsAt,
      serving:
        (this.gamePhase === 'serve' || this.gamePhase === 'countdown') &&
        w.crabs[w.server]?.pid === pid,
      last: this.last,
      winner: this.winner,
    };
  }

  // ------------------------------------------------------------------ input

  onPlayer(pid: string, msg: VolleyMsg) {
    if (!msg || typeof msg !== 'object' || this.phase !== 'play' || msg.a !== 'in') return;
    if (this.gamePhase === 'countdown') return;
    const i = this.world.index(pid);
    if (i < 0 || this.gone.has(pid)) return;
    this.world.input(i, num(msg.x), Number(msg.j) > 0);
  }

  override onHost(msg: { a?: unknown }) {
    // "Weiter" skips the intro, the pause after a point and the end – never a running rally
    if (
      msg?.a === 'next' &&
      (this.phase === 'intro' || this.gamePhase === 'point' || this.gamePhase === 'over')
    )
      this.skip();
  }

  onJoin(pid: string) {
    if (this.world.index(pid) >= 0) {
      this.gone.delete(pid);
      if (this.phase === 'play') this.broadcast();
      return true;
    }
    // a late player: to their lobby team's side if it is one of ours, else to the smaller side
    const team = this.ctx.teamOf(pid);
    let side = this.sides.findIndex((sd) => sd.team === team);
    if (side < 0) side = this.world.team(0).length <= this.world.team(1).length ? 0 : 1;
    this.world.add(pid, side);
    this.sides[side].members.push(pid);
    if (!this.scores.has(pid)) this.scores.set(pid, this.score[side]);
    if (this.phase === 'play') this.broadcast();
    else
      this.ctx.player(pid, {
        screen: 'intro',
        key: 'intro',
        side,
        color: this.sides[side].color,
        teamName: this.sides[side].name,
      });
    return true;
  }

  onLeave(pid: string) {
    // the crab stays on the court (the team would be short), played by the CPU
    this.gone.add(pid);
    if (this.phase === 'play') this.broadcast();
  }

  override onReconnect() {
    if (this.phase === 'play') this.broadcast();
  }

  override dispose() {
    super.dispose();
    this.stopTick?.();
  }
}

const volley: GameDef<VolleySettings, VolleyTypes> = {
  id: 'volley',
  order: 197,
  beta: true,
  icon: '🦀',
  pausable: false,
  // emotes appear over the crabs
  emoteCooldown: 5000,
  minPlayers: 2,
  maxPlayers: 8,
  teams: { min: 2, max: 2, minPerTeam: 1 },
  demo: { points: 5, touches: true, pace: 'normal' },
  moderator: {
    talk: 0.3,
    about:
      'Krabbenvolley: Beachvolleyball mit Krabben, von der Seite gesehen. Zwei Teams links und rechts vom Netz, jeder steuert mit dem Handy eine Krabbe, läuft und springt. Der Ball darf nicht auf der eigenen Seite in den Sand fallen; höchstens drei Berührungen pro Team.',
  },
  bot: volleyBot,
  achievements: [
    { id: 'ace', icon: '🎯' },
    { id: 'spike', icon: '💥' },
    { id: 'shutout', icon: '🧱' },
    { id: 'comeback', icon: '🔥', secret: true },
  ],
  stats: ['touches', 'points', 'aces'],

  settingsSchema({ i18n }) {
    const t = i18n.t;
    return [
      { key: 'points', type: 'number', min: 3, max: 25, step: 1, default: 11 },
      { key: 'touches', type: 'bool', default: true },
      {
        key: 'pace',
        type: 'select',
        default: 'normal',
        options: PACES.map((v) => ({ value: v, label: t(`volley.pace.${v}`) })),
      },
      { key: 'how', type: 'info', icon: '📱', text: t('volley.settings.how') },
    ];
  },

  create(ctx, settings) {
    const pace: Pace = PACES.includes(settings.pace) ? settings.pace : 'normal';
    const points = Math.max(3, Math.min(25, Math.floor(Number(settings.points) || 11)));
    return new Volley(ctx, { points, touches: settings.touches !== false, pace });
  },
};
export default volley;
