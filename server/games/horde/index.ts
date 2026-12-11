import { RoundGame } from '../base.ts';
import { World, type WorldEvent } from './world.ts';
import { hordeBot } from './bot.ts';
import {
  encodeTiles,
  wavePlan,
  BOSS_EVERY,
  BREAK_MS,
  COUNTDOWN_MS,
  MAPS,
  PHONE_EVERY,
  TICK_MS,
  WIPE_MS,
  type Difficulty,
  type Hero,
  type HordeMsg,
  type HordeSettings,
  type HordeTypes,
  type MapId,
  type Phase,
} from '../../../shared/games/horde.ts';
import type { GameDef } from '../../types.ts';

const INTRO_MS = 12_000;
/** won or lost: this long on the TV before the podium */
const OVER_MS = 4500;
/** the hero list on the TV is sent again at most this often (kills, levels) */
const HEROES_MS = 500;
/** survived a wave (standing at its end) */
const WAVE_PTS = 50;

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(-1, Math.min(1, n)) : 0;
};

/**
 * Hordenalarm: everybody on one arena against waves of zombies. The world (movement, shooting,
 * zombies) is world.ts; this class runs the waves around it: the countdown, a wave until every
 * zombie is beaten, a short break, the next wave – until the last wave is beaten or everybody
 * is down.
 */
class Horde extends RoundGame<HordeTypes, HordeSettings> {
  map: MapId;
  world: World;
  wave = 0;
  gamePhase: Phase = 'countdown';
  phaseEndsAt = 0;
  result: 'won' | 'lost' | null = null;
  stopTick: (() => void) | null = null;
  lastStep = 0;
  tickN = 0;
  heroesDirty = false;
  heroesAt = 0;

  constructor(ctx: Horde['ctx'], s: HordeSettings) {
    super(ctx, s);
    this.map =
      s.map === 'random' || !MAPS.includes(s.map)
        ? MAPS[Math.floor(Math.random() * MAPS.length)]
        : s.map;
    this.world = new World({ map: this.map, pids: ctx.participants(), difficulty: s.difficulty });
    this.initScores();
  }

  // ------------------------------------------------------------------ flow

  override start() {
    this.phase = 'intro';
    this.ctx.host({
      screen: 'intro',
      key: 'intro',
      endsAt: Date.now() + INTRO_MS,
      waves: this.s.waves,
      map: this.map,
      difficulty: this.s.difficulty,
    });
    this.ctx.allPlayers(() => ({ screen: 'intro', key: 'intro' }));
    this.after(INTRO_MS, () => this.begin());
  }

  begin() {
    this.phase = 'play';
    this.gamePhase = 'countdown';
    this.phaseEndsAt = Date.now() + COUNTDOWN_MS;
    this.broadcast();
    this.lastStep = Date.now();
    this.loop();
    this.after(COUNTDOWN_MS, () => this.nextWave());
  }

  nextWave() {
    this.wave++;
    this.gamePhase = 'fight';
    const plan = wavePlan(this.wave, this.world.survivors.length, this.s.difficulty);
    this.world.startWave(plan, Date.now(), Math.floor(this.wave / BOSS_EVERY));
    this.ctx.hostEvent({ e: 'wave', n: this.wave, boss: plan.boss });
    this.broadcast();
    if (plan.boss) {
      this.ctx.moderate({
        kind: 'boss',
        weight: 0.6,
        stale: () => this.gamePhase !== 'fight',
        what: `Welle ${this.wave}: ein Boss-Zombie kommt! Die Gruppe muss zusammenhalten.`,
        facts: { spieler: this.world.order.map((p) => this.pname(p)) },
      });
    }
  }

  loop() {
    this.stopTick = this.ctx.timer(TICK_MS, () => {
      const now = Date.now();
      const dt = Math.min(0.1, Math.max(0, (now - this.lastStep) / 1000));
      this.lastStep = now;
      this.step(dt, now);
      if (this.phase === 'play') this.loop();
    });
  }

  step(dt: number, now: number) {
    if (this.gamePhase === 'fight' || this.gamePhase === 'break') {
      for (const s of this.world.survivors)
        if (!this.ctx.isOnline(s.pid)) this.world.release(s.pid);
      const ev = this.world.step(dt, now);
      this.handle(ev);
    }
    this.tickN++;
    const t = this.world.tick(now);
    this.ctx.hostEvent({ e: 'tick', ...t });
    if (this.tickN % PHONE_EVERY === 0)
      for (const pid of this.world.order)
        this.ctx.playerEvent(pid, { e: 'tick', ...t, me: this.world.me(pid) });
    if (this.gamePhase === 'fight') {
      if (!this.world.anyAlive()) this.wipe();
      else if (this.world.left() === 0) this.clear();
    }
    if (this.heroesDirty && now - this.heroesAt >= HEROES_MS) this.broadcast();
  }

  handle(events: WorldEvent[]) {
    for (const ev of events) {
      switch (ev.e) {
        case 'shot':
          this.ctx.hostEvent(ev);
          break;
        case 'boom':
          this.ctx.hostEvent(ev);
          break;
        case 'summon':
          this.ctx.hostEvent(ev);
          break;
        case 'kill':
          this.ctx.hostEvent(ev);
          if (ev.pid) {
            this.addScore(ev.pid, ev.pts);
            this.ctx.stat(ev.pid, 'kills');
          }
          if (ev.kind === 'boss') {
            for (const s of this.world.survivors) {
              if (!s.alive) continue;
              this.ctx.unlock(s.pid, 'boss');
              this.ctx.stat(s.pid, 'bosses');
            }
            this.ctx.moderate({
              kind: 'bossDown',
              weight: 0.7,
              what: 'Der Boss-Zombie ist besiegt!',
              facts: { name: this.pname(ev.pid) },
              stale: () => this.phase !== 'play',
            });
          }
          this.heroesDirty = true;
          break;
        case 'hit':
          this.ctx.hostEvent({ e: 'hit', pid: ev.pid });
          this.ctx.playerEvent(ev.pid, { e: 'hit' });
          break;
        case 'level':
          this.ctx.hostEvent(ev);
          this.ctx.playerEvent(ev.pid, { e: 'level', level: ev.level, unlock: ev.unlock });
          this.heroesDirty = true;
          this.broadcastPlayer(ev.pid);
          break;
        case 'down':
          this.ctx.hostEvent(ev);
          this.ctx.playerEvent(ev.pid, { e: 'down' });
          this.broadcastPlayer(ev.pid);
          break;
        case 'revive':
          this.ctx.hostEvent(ev);
          this.ctx.playerEvent(ev.pid, { e: 'revive' });
          if (ev.by && (this.world.byPid.get(ev.by)?.revives ?? 0) >= 3)
            this.ctx.unlock(ev.by, 'medic');
          this.broadcastPlayer(ev.pid);
          break;
        case 'pickup':
          this.ctx.hostEvent(ev);
          this.ctx.playerEvent(ev.pid, { e: 'pickup', kind: ev.kind });
          break;
        case 'hud':
          this.broadcastPlayer(ev.pid);
          break;
      }
    }
  }

  /** Every zombie of the wave is beaten. */
  clear() {
    this.ctx.hostEvent({ e: 'clear', n: this.wave });
    for (const s of this.world.survivors) {
      if (!s.alive) continue;
      this.addScore(s.pid, WAVE_PTS);
      if (this.wave >= 10) this.ctx.unlock(s.pid, 'wave10');
      if (this.wave >= 5 && s.hurtThisWave === 0) this.ctx.unlock(s.pid, 'untouched');
    }
    for (const pid of this.world.order) {
      const best = this.ctx.getStat(pid, 'bestWave');
      if (this.wave > best) this.ctx.stat(pid, 'bestWave', this.wave - best);
    }
    if (this.s.waves > 0 && this.wave >= this.s.waves) {
      this.over('won');
      return;
    }
    this.gamePhase = 'break';
    this.phaseEndsAt = Date.now() + BREAK_MS;
    this.world.rest();
    this.broadcast();
    this.after(BREAK_MS, () => this.nextWave());
  }

  /** Nobody is standing any more. */
  wipe() {
    this.gamePhase = 'over';
    this.result = 'lost';
    this.phaseEndsAt = Date.now() + WIPE_MS + OVER_MS;
    this.broadcast();
    this.ctx.moderate({
      kind: 'lost',
      weight: 0.6,
      what: `Alle sind gefallen – in Welle ${this.wave}.`,
      facts: { welle: this.wave },
      stale: () => this.phase !== 'play',
    });
    this.after(WIPE_MS + OVER_MS, () => this.finishGame());
  }

  over(result: 'won' | 'lost') {
    this.gamePhase = 'over';
    this.result = result;
    this.phaseEndsAt = Date.now() + OVER_MS;
    this.broadcast();
    this.ctx.moderate({
      kind: 'won',
      weight: 0.6,
      what: `Geschafft: alle ${this.wave} Wellen überlebt!`,
      facts: { spieler: this.world.order.map((p) => this.pname(p)) },
      stale: () => this.phase !== 'play',
    });
    this.after(OVER_MS, () => this.finishGame());
  }

  finishGame() {
    this.phase = 'done';
    this.stopTick?.();
    this.stopTick = null;
    this.ctx.finish(
      [...this.scores].map(([pid, score]) => ({
        id: pid,
        score,
        label: this.ctx.t('horde.label', { n: score }),
      })),
    );
  }

  // ------------------------------------------------------------------ views

  heroes(): Hero[] {
    return this.world.survivors.map((s) => ({
      pid: s.pid,
      level: s.level,
      xp: s.xp,
      kills: s.kills,
      score: this.scores.get(s.pid) || 0,
      weapons: [...s.weapons],
    }));
  }

  broadcast() {
    if (this.phase !== 'play') return;
    this.heroesDirty = false;
    this.heroesAt = Date.now();
    this.ctx.host({
      screen: 'play',
      key: 'play',
      map: this.map,
      w: this.world.w,
      h: this.world.h,
      tiles: encodeTiles(this.world.tiles),
      order: this.world.order,
      heroes: this.heroes(),
      wave: this.wave,
      waves: this.s.waves,
      phase: this.gamePhase,
      phaseEndsAt: this.phaseEndsAt,
      left: this.world.left(),
      boss: this.wave > 0 && this.wave % BOSS_EVERY === 0,
      result: this.result,
    });
    this.ctx.allPlayers((pid) => this.playerView(pid));
  }

  broadcastPlayer(pid: string) {
    if (this.phase !== 'play') return;
    this.ctx.player(pid, this.playerView(pid));
  }

  playerView(pid: string): HordeTypes['player'] {
    const s = this.world.byPid.get(pid);
    return {
      screen: 'play',
      key: 'play',
      me: pid,
      map: this.map,
      w: this.world.w,
      h: this.world.h,
      tiles: encodeTiles(this.world.tiles),
      order: this.world.order,
      wave: this.wave,
      waves: this.s.waves,
      phase: this.gamePhase,
      phaseEndsAt: this.phaseEndsAt,
      alive: !!s?.alive,
      down: !!s?.down,
      level: s?.level ?? 1,
      weapons: s ? [...s.weapons] : ['pistol'],
      weapon: s?.weapon ?? 'pistol',
      result: this.result,
    };
  }

  // ------------------------------------------------------------------ input

  onPlayer(pid: string, msg: HordeMsg) {
    if (!msg || typeof msg !== 'object' || this.phase !== 'play') return;
    if (msg.a === 'in') this.world.input(pid, num(msg.mx), num(msg.my), num(msg.ax), num(msg.ay));
    else if (msg.a === 'weapon') {
      if (this.world.cycle(pid, Number(msg.d) < 0 ? -1 : 1)) this.broadcastPlayer(pid);
    }
  }

  override onHost(msg: { a?: unknown }) {
    // "Weiter" skips the intro and the break – never a running wave
    if (
      msg?.a === 'next' &&
      (this.phase === 'intro' || this.gamePhase === 'break' || this.gamePhase === 'over')
    )
      this.skip();
  }

  onJoin(pid: string) {
    if (!this.scores.has(pid)) this.scores.set(pid, 0);
    // drop in at the spawn, right away
    this.world.add(pid);
    if (this.phase === 'play') this.broadcast();
    else this.ctx.player(pid, { screen: 'intro', key: 'intro' });
    return true;
  }

  onLeave(pid: string) {
    this.world.release(pid);
  }

  override onReconnect() {
    if (this.phase === 'play') this.broadcast();
  }

  override dispose() {
    super.dispose();
    this.stopTick?.();
  }
}

const horde: GameDef<HordeSettings, HordeTypes> = {
  id: 'horde',
  order: 195,
  beta: true,
  icon: '🧟',
  pausable: false,
  // emotes appear over the heads in the arena
  emoteCooldown: 5000,
  minPlayers: 1,
  maxPlayers: 8,
  demo: { waves: 3, map: 'random', difficulty: 'easy' },
  moderator: {
    talk: 0.3,
    about:
      'Hordenalarm: Alle spielen zusammen auf einer Karte gegen Wellen von Zombies, schießen mit dem Handy als Doppel-Joystick, sammeln Erfahrung, steigen im Level auf und bekommen neue Waffen. Jede fünfte Welle kommt ein Boss.',
  },
  bot: hordeBot,
  achievements: [
    { id: 'boss', icon: '👹' },
    { id: 'wave10', icon: '🌊' },
    { id: 'medic', icon: '🩹' },
    { id: 'untouched', icon: '🛡️', secret: true },
  ],
  stats: ['kills', 'bosses', 'bestWave'],

  settingsSchema({ i18n }) {
    const t = i18n.t;
    return [
      { key: 'waves', type: 'number', min: 0, max: 30, step: 1, default: 10 },
      {
        key: 'map',
        type: 'select',
        default: 'random',
        options: (['random', ...MAPS] as const).map((v) => ({
          value: v,
          label: t(`horde.map.${v}`),
        })),
      },
      {
        key: 'difficulty',
        type: 'select',
        default: 'normal',
        options: (['easy', 'normal', 'hard'] as const).map((v) => ({
          value: v,
          label: t(`horde.difficulty.${v}`),
        })),
      },
      { key: 'how', type: 'info', icon: '📱', text: t('horde.settings.how') },
    ];
  },

  create(ctx, settings) {
    const difficulty: Difficulty = (['easy', 'normal', 'hard'] as const).includes(
      settings.difficulty,
    )
      ? settings.difficulty
      : 'normal';
    const waves = Math.max(0, Math.min(30, Math.floor(Number(settings.waves) || 0)));
    return new Horde(ctx, { ...settings, waves, difficulty });
  },
};
export default horde;
