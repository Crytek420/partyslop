import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { RoundGame } from '../base.ts';
import { wimmelBot } from './bot.ts';
import {
  generateScene,
  hitsWanted,
  DIFFICULTIES,
  SCENE_W,
  SCENE_H,
  type Scene,
} from '../../../shared/wimmel/scene.ts';
import { MAPS, MAP_IDS, isMapId } from '../../../shared/wimmel/maps.ts';
import {
  FIRST_BONUS,
  FREEZE_MS,
  HIT_MARGIN,
  MAX_MISSES,
  findPoints,
  type FBox,
  type Found,
  type Hint,
  type MapId,
  type SceneInfo,
  type WimmelResult,
  type WimmelSettings,
  type WimmelTypes,
  type XY,
} from '../../../shared/games/wimmel.ts';
import type { GameDef } from '../../types.ts';
import type { ContentReport } from '../../report.ts';

const INTRO_MS = 12_000;
const WANTED_MS = 6_000;
const REVEAL_MS = 9_000;
const SCORES_MS = 6_000;
/** a finder this fast earns "Adlerauge" */
const EAGLE_MS = 5_000;

/** Writes a scene as PNG to the media cache and returns its id (unguessable: the URL says nothing). */
export async function writeScene(dir: string, scene: Scene): Promise<string> {
  fs.mkdirSync(dir, { recursive: true });
  const id = `w${crypto.randomBytes(9).toString('hex')}`;
  const file = path.join(dir, `${id}.png`);
  await sharp(Buffer.from(scene.raster.data.buffer), {
    raw: { width: SCENE_W, height: SCENE_H, channels: 4 },
  })
    .png({ compressionLevel: 9 })
    .toFile(`${file}.tmp`);
  fs.renameSync(`${file}.tmp`, file);
  return id;
}

interface Searcher {
  misses: XY[];
  frozenUntil: number;
  found: { ms: number; points: number; place: number; at: XY } | null;
}

interface Prepared {
  map: MapId;
  seed: number;
  /** painted one round ahead (null: not yet started) */
  scene: Promise<{ scene: Scene; info: SceneInfo }> | null;
}

/**
 * "Wimmelbild": a wanted poster, then a crowded pixel picture with exactly one person who looks
 * like it. Everybody searches on their phone: zoom, pin, lock in. The faster, the more points;
 * a wrong guess freezes the phone (3 s, 6 s), the third one ends your round.
 */
class Wimmel extends RoundGame<WimmelTypes, WimmelSettings> {
  rounds: number;
  round = 0;
  plan: Prepared[] = [];
  dir: string;
  files: string[] = [];
  scene!: Scene;
  info!: SceneInfo;
  searchers = new Map<string, Searcher>();
  found: Found[] = [];
  hint: Hint | null = null;
  startedAt = 0;
  endsAt = 0;
  /** pid → rounds found / rounds found first / misses over the game */
  foundRounds = new Map<string, number>();
  firstRounds = new Map<string, number>();
  missesTotal = new Map<string, number>();

  constructor(ctx: Wimmel['ctx'], s: WimmelSettings) {
    super(ctx, s);
    this.rounds = s.rounds;
    this.dir = path.join(ctx.config.dataDir, 'cache', 'wimmel');
    const maps = (s.maps || []).filter(isMapId);
    const pool = maps.length ? maps : [...MAP_IDS];
    // every chosen map once before one comes again, in random order
    let bag: MapId[] = [];
    for (let i = 0; i < this.rounds; i++) {
      if (!bag.length) bag = [...pool].sort(() => Math.random() - 0.5);
      this.plan.push({ map: bag.pop()!, seed: crypto.randomInt(2 ** 31), scene: null });
    }
    this.prepare(0);
  }

  /** Paints round i's picture (in the background, one round ahead). */
  prepare(i: number) {
    const p = this.plan[i];
    if (!p || p.scene) return;
    const job = (async () => {
      const scene = generateScene(p.map, p.seed, this.s.difficulty);
      const id = await writeScene(this.dir, scene);
      this.files.push(path.join(this.dir, `${id}.png`));
      return {
        scene,
        info: { map: p.map, url: `/media/wimmel/${id}.png`, width: SCENE_W, height: SCENE_H },
      };
    })();
    job.catch(() => {});
    p.scene = job;
  }

  override start() {
    this.initScores();
    this.phase = 'intro';
    const info = { rounds: this.rounds, time: this.s.searchTime, difficulty: this.s.difficulty };
    this.ctx.host({ screen: 'intro', key: 'intro', endsAt: Date.now() + INTRO_MS, ...info });
    this.ctx.allPlayers(() => ({ screen: 'intro', key: 'intro', ...info }));
    this.after(INTRO_MS, () => this.wanted());
  }

  async wanted(): Promise<void> {
    if (this.round >= this.rounds) return this.finish();
    const p = this.plan[this.round++];
    this.phase = 'loading';
    this.prepare(this.round - 1);
    const { scene, info } = await p.scene!;
    if (this.ctx.disposed) return;
    this.scene = scene;
    this.info = info;
    this.prepare(this.round);
    this.phase = 'wanted';
    const view = {
      screen: 'wanted' as const,
      key: `w${this.round}`,
      round: this.round,
      rounds: this.rounds,
      look: scene.wanted.look,
      map: p.map,
      endsAt: Date.now() + WANTED_MS,
    };
    this.ctx.host(view);
    this.ctx.allPlayers(() => view);
    this.ctx.moderate({
      kind: 'wanted',
      what: 'Ein neues Wimmelbild: gleich wird eine Person gesucht. Kurz anheizen, nichts verraten.',
      facts: { runde: this.round, von: this.rounds, ort: p.map },
      weight: 0.3,
      stale: () => this.phase !== 'wanted',
    });
    this.after(WANTED_MS, () => this.search());
  }

  search() {
    this.phase = 'search';
    this.searchers = new Map(
      this.ctx.participants().map((pid) => [pid, { misses: [], frozenUntil: 0, found: null }]),
    );
    this.found = [];
    this.hint = null;
    this.startedAt = Date.now();
    const total = this.s.searchTime * 1000;
    this.endsAt = this.startedAt + total;
    if (this.s.hints) {
      const round = this.round;
      this.ctx.timer(total * 0.5, () => this.giveHint(round, 0.2));
      this.ctx.timer(total * 0.75, () => this.giveHint(round, 0.1));
    }
    this.broadcast();
    this.after(total + 300, () => this.reveal());
  }

  /** A circle around the wanted person (not centred on them), `r` of the picture's width. */
  giveHint(round: number, r: number) {
    if (this.phase !== 'search' || this.round !== round) return;
    const b = this.scene.wanted.box;
    const cx = (b.x + b.w / 2) / SCENE_W;
    const cy = (b.y + b.h / 2) / SCENE_H;
    const a = Math.random() * Math.PI * 2;
    const d = Math.random() * r * 0.55;
    const aspect = SCENE_W / SCENE_H;
    this.hint = {
      x: Math.min(1 - r * 0.5, Math.max(r * 0.5, cx + Math.cos(a) * d)),
      y: Math.min(1 - r * aspect * 0.5, Math.max(r * aspect * 0.5, cy + Math.sin(a) * d * aspect)),
      r,
    };
    // the clamping must not push the person out of the circle
    if (Math.hypot(this.hint.x - cx, (this.hint.y - cy) / aspect) > r * 0.9)
      this.hint = { x: cx, y: cy, r };
    this.ctx.hostEvent({ e: 'hint' });
    this.broadcast();
  }

  base() {
    return {
      key: `q${this.round}`,
      round: this.round,
      rounds: this.rounds,
      scene: this.info,
      look: this.scene.wanted.look,
      endsAt: this.endsAt,
      hint: this.hint,
    };
  }

  broadcast() {
    const misses: Record<string, number> = {};
    const out: string[] = [];
    for (const [pid, s] of this.searchers) {
      if (s.misses.length) misses[pid] = s.misses.length;
      if (!s.found && s.misses.length >= MAX_MISSES) out.push(pid);
    }
    this.ctx.host({
      screen: 'search',
      ...this.base(),
      players: [...this.searchers.keys()],
      found: this.found,
      misses,
      out,
    });
    this.ctx.allPlayers((pid) => {
      const s = this.searchers.get(pid);
      return {
        screen: 'search',
        ...this.base(),
        misses: s?.misses || [],
        frozenUntil: s?.frozenUntil || 0,
        found: s?.found || null,
        out: !!s && !s.found && s.misses.length >= MAX_MISSES,
      };
    });
  }

  done(s: Searcher) {
    return !!s.found || s.misses.length >= MAX_MISSES;
  }

  onPlayer(pid: string, msg: WimmelTypes['playerMsg']) {
    if (msg?.a !== 'lock' || this.phase !== 'search') return;
    const s = this.searchers.get(pid);
    const now = Date.now();
    if (!s || this.done(s) || now < s.frozenUntil) return;
    const x = Number(msg.x);
    const y = Number(msg.y);
    if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return;
    const at: XY = [x, y];
    if (hitsWanted(this.scene.wanted, x * SCENE_W, y * SCENE_H, HIT_MARGIN)) {
      const ms = now - this.startedAt;
      const first = !this.found.length;
      const points = findPoints(ms, this.s.searchTime * 1000) + (first ? FIRST_BONUS : 0);
      s.found = { ms, points, place: this.found.length + 1, at };
      this.found.push({ pid, ms, points });
      this.ctx.hostEvent({ e: 'found', pid });
    } else {
      s.misses.push(at);
      if (s.misses.length < MAX_MISSES) s.frozenUntil = now + FREEZE_MS[s.misses.length - 1];
      this.ctx.hostEvent({ e: 'miss', pid });
    }
    this.broadcast();
    this.checkAllDone();
  }

  checkAllDone() {
    if (this.phase !== 'search') return;
    const online = this.ctx.onlineParticipants();
    if (
      online.length &&
      online.every((p) => {
        const s = this.searchers.get(p);
        return !s || this.done(s);
      })
    )
      this.after(1200, () => this.reveal());
  }

  reveal() {
    if (this.phase !== 'search') return;
    this.phase = 'reveal';
    const { ctx } = this;
    const b = this.scene.wanted.box;
    const target: FBox = { x: b.x / SCENE_W, y: b.y / SCENE_H, w: b.w / SCENE_W, h: b.h / SCENE_H };
    const results: WimmelResult[] = [...this.searchers]
      .map(([pid, s]) => ({
        pid,
        ms: s.found?.ms ?? null,
        points: s.found?.points ?? 0,
        misses: s.misses.length,
        pins: s.found ? [...s.misses, s.found.at] : s.misses,
      }))
      .sort((a, z) => (a.ms ?? Infinity) - (z.ms ?? Infinity) || a.misses - z.misses);
    for (const r of results) {
      this.addScore(r.pid, r.points);
      if (r.misses) this.missesTotal.set(r.pid, (this.missesTotal.get(r.pid) || 0) + r.misses);
      if (r.ms === null) {
        if (r.misses >= MAX_MISSES) ctx.unlock(r.pid, 'blind');
        continue;
      }
      ctx.stat(r.pid, 'found');
      this.foundRounds.set(r.pid, (this.foundRounds.get(r.pid) || 0) + 1);
      if (r.ms <= EAGLE_MS) ctx.unlock(r.pid, 'eagle');
    }
    if (this.found[0])
      this.firstRounds.set(this.found[0].pid, (this.firstRounds.get(this.found[0].pid) || 0) + 1);
    const base = {
      key: `r${this.round}`,
      round: this.round,
      rounds: this.rounds,
      scene: this.info,
      look: this.scene.wanted.look,
      target,
    };
    ctx.host({ screen: 'reveal', ...base, results });
    const by = new Map(results.map((r) => [r.pid, r]));
    ctx.allPlayers((pid) => ({ screen: 'reveal', ...base, mine: by.get(pid) || null }));
    const round = this.round;
    const finders = results.filter((r) => r.ms !== null);
    ctx.moderate({
      kind: 'reveal',
      what: finders.length
        ? 'Die gesuchte Person im Wimmelbild wird aufgedeckt. Lobe den schnellsten Finder oder zieh jemanden mit vielen Fehlversuchen auf.'
        : 'Die gesuchte Person im Wimmelbild wird aufgedeckt – niemand hat sie gefunden.',
      facts: {
        gefunden: finders.map((r) => ({
          name: this.pname(r.pid),
          sekunden: Math.round((r.ms ?? 0) / 100) / 10,
          punkte: r.points,
        })),
        fehlversuche: results
          .filter((r) => r.misses)
          .map((r) => ({ name: this.pname(r.pid), anzahl: r.misses })),
        nichtGefunden: results.filter((r) => r.ms === null).map((r) => this.pname(r.pid)),
      },
      weight: 0.9,
      stale: () => this.round !== round,
    });
    this.after(REVEAL_MS + Math.min(results.length, 8) * 300, () =>
      this.scoresView(Object.fromEntries(results.map((r) => [r.pid, r.points]))),
    );
  }

  scoresView(deltas: Record<string, number>) {
    this.phase = 'scores';
    const standings = this.standings().map((r) => ({ ...r, delta: deltas[r.pid] || 0 }));
    const last = this.round >= this.rounds;
    this.ctx.host({ screen: 'scores', key: `s${this.round}`, standings, last });
    const by = new Map(standings.map((r) => [r.pid, r]));
    this.ctx.allPlayers((pid) => ({
      screen: 'scores',
      key: `s${this.round}`,
      ...(by.get(pid) || {}),
      players: standings.length,
    }));
    if (!last) this.modStandings(this.round, this.rounds, deltas);
    this.after(SCORES_MS, () => this.wanted());
  }

  finish() {
    this.phase = 'done';
    const { ctx } = this;
    const standings = this.standings();
    const winners = standings.filter((r) => r.rank === 1 && r.score > 0);
    if (standings.length >= 3 && winners.length === 1) ctx.unlock(winners[0].pid, 'detective');
    if (this.rounds >= 3) {
      for (const [pid, n] of this.firstRounds) if (n >= 3) ctx.unlock(pid, 'nose');
      for (const [pid, n] of this.foundRounds)
        if (n === this.rounds && !this.missesTotal.get(pid)) ctx.unlock(pid, 'flawless');
    }
    ctx.finish(standings.map((r) => ({ id: r.pid, score: r.score })));
    this.cleanup();
  }

  report() {
    const p = this.plan[this.round - 1];
    if (!p || !this.scene) return null;
    return {
      set: 'Wimmelbild',
      custom: false,
      lines: [
        ['Karte', p.map],
        ['Seed', String(p.seed)],
        ['Gesucht', JSON.stringify(this.scene.wanted.look)],
      ] as ContentReport['lines'],
    };
  }

  onJoin(pid: string) {
    if (!this.scores.has(pid)) this.scores.set(pid, 0);
    if (this.phase === 'search') {
      this.searchers.set(pid, { misses: [], frozenUntil: 0, found: null });
      this.broadcast();
    } else this.ctx.player(pid, { screen: 'wait', key: `j${this.round}` });
    return true;
  }

  onLeave() {
    this.checkAllDone();
  }

  override onReconnect(pid: string) {
    if (this.phase === 'search') this.broadcast();
    else if (!this.searchers.has(pid))
      this.ctx.player(pid, { screen: 'wait', key: `j${this.round}` });
  }

  cleanup() {
    for (const f of this.files) fs.rm(f, { force: true }, () => {});
    this.files = [];
  }

  override dispose() {
    super.dispose();
    // late pictures (a round prepared ahead) are removed once written
    for (const p of this.plan)
      p.scene?.then(
        () => this.cleanup(),
        () => {},
      );
    this.cleanup();
  }
}

/** Removes pictures of games that never got to clean up (server restart). */
function sweep(dir: string) {
  fs.readdir(dir, (err, names) => {
    if (err) return;
    const old = Date.now() - 6 * 3600_000;
    for (const n of names) {
      const f = path.join(dir, n);
      fs.stat(f, (e, st) => {
        if (!e && st.mtimeMs < old) fs.rm(f, { force: true }, () => {});
      });
    }
  });
}

const wimmel: GameDef<WimmelSettings, WimmelTypes> = {
  id: 'wimmel',
  order: 200,
  beta: true,
  icon: '🔍',
  minPlayers: 1,
  maxPlayers: 24,
  demo: { rounds: 2, searchTime: 20, difficulty: 'easy', maps: [...MAP_IDS], hints: true },
  moderator: {
    talk: 0.7,
    about:
      'Wimmelbild: Auf einem riesigen Pixel-Wimmelbild wird eine Person gesucht. Alle suchen auf dem Handy, zoomen und tippen sie an. Je schneller, desto mehr Punkte, Fehlversuche frieren das Handy kurz ein.',
  },
  achievements: [
    { id: 'eagle', icon: '🦅' },
    { id: 'nose', icon: '👃' },
    { id: 'flawless', icon: '💎' },
    { id: 'blind', icon: '🙈' },
    { id: 'detective', icon: '🕵️' },
  ],
  stats: ['found'],
  bot: wimmelBot,

  settingsSchema({ config, i18n }) {
    const t = i18n.t;
    sweep(path.join(config.dataDir, 'cache', 'wimmel'));
    return [
      { key: 'rounds', type: 'number', min: 1, max: 15, step: 1, default: 5 },
      { key: 'searchTime', type: 'number', min: 20, max: 180, step: 10, default: 60, unit: 's' },
      {
        key: 'difficulty',
        type: 'select',
        default: 'medium',
        options: DIFFICULTIES.map((d) => ({
          value: d,
          label: t(`wimmel.difficulty.${d}`),
          icon: { easy: '🙂', medium: '😐', hard: '😵' }[d],
        })),
      },
      {
        key: 'maps',
        type: 'multi',
        default: [...MAP_IDS],
        options: MAP_IDS.map((id) => ({
          value: id,
          label: t(`wimmel.maps.${id}`),
          icon: MAPS[id].icon,
        })),
      },
      { key: 'hints', type: 'bool', default: true },
    ];
  },

  create(ctx, settings) {
    return new Wimmel(ctx, settings);
  },
};
export default wimmel;
