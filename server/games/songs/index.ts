import { matches } from './match.ts';
import { RoundGame } from '../base.ts';
import { builtinDir, gameError, freshFirst } from '../../content.ts';
import type { MusicLibrary, Song } from '../../music.ts';
import type { GameDef } from '../../types.ts';
import type { ContentReport } from '../../report.ts';
import type { SchemaField, SettingOption } from '../../../shared/protocol.ts';
import type {
  Named,
  SongCard,
  SongHostView,
  SongPlayerView,
  SongResult,
  SongSettings,
  SongSource,
  SongTypes,
} from '../../../shared/games/songs.ts';

type DeckSong = Song & { listTitle: string; listIcon: string; listCustom: boolean };

/** A player's state during the game. */
interface SongPlayer {
  timeline: SongCard[];
  tokens: number;
  points: number;
  /** correct placements in a row */
  streak: number;
  answer: { slot?: number; year?: number; at: number; bought?: boolean } | null;
  named: Named | null;
  decade: number | null;
  bought: boolean;
  result?: SongResult | null;
}

const INTRO_MS = 14_000;
const REVEAL_MS = 9_000;
const MAX_TOKENS = 5;
const START_TOKENS = 2;
const BUY_COST = 3;
const DECADE_COST = 1;

/** Is `year` correct between the neighbours of `slot` in a sorted timeline? */
export function slotCorrect(timeline: { year: number }[], slot: number, year: number): boolean {
  const before = timeline[slot - 1];
  const after = timeline[slot];
  return (!before || before.year <= year) && (!after || year <= after.year);
}

export function yearPoints(diff: number): number {
  if (diff === 0) return 5;
  if (diff <= 1) return 3;
  if (diff <= 3) return 2;
  if (diff <= 5) return 1;
  return 0;
}

const card = (s: SongCard): SongCard => ({
  key: s.key,
  artist: s.artist,
  title: s.title,
  year: s.year,
});

class SongQuiz extends RoundGame<SongTypes, SongSettings> {
  music: MusicLibrary;
  deck: DeckSong[];
  round = 0;
  /** keys of the songs played */
  played: string[] = [];
  players = new Map<string, SongPlayer>();
  song!: DeckSong;
  source: SongSource | null = null;
  introEndsAt = 0;
  startedAt = 0;
  endsAt = 0;

  constructor(ctx: SongQuiz['ctx'], s: SongSettings, music: MusicLibrary) {
    super(ctx, s);
    this.music = music;
    const lists = music.loadLists().filter((l) => s.sets.includes(l.id));
    const seen = new Set<string>();
    const pool: DeckSong[] = [];
    for (const l of lists) {
      for (const song of l.songs) {
        if (seen.has(song.key) || !music.playable(song)) continue;
        seen.add(song.key);
        pool.push({ ...song, listTitle: l.title, listIcon: l.icon, listCustom: l.custom });
      }
    }
    const players = ctx.participants().length;
    const needed = s.mode === 'timeline' ? players + 3 : 3;
    if (pool.length < needed) {
      // kick off downloads for the selected lists so the next attempt works
      const missing = lists.flatMap((l) => l.songs);
      if (music.version) music.ensure(missing);
      throw gameError(
        music.version && music.info().queued
          ? 'songs.errors.downloading'
          : 'songs.errors.notEnough',
        'not enough songs',
      );
    }
    // songs this VIP has not heard yet first
    this.deck = freshFirst(pool, ctx.content());
  }

  draw(): DeckSong | null {
    // starting cards and round songs come from the same deck
    return this.deck.shift() || null;
  }

  addPlayer(pid: string) {
    const st: SongPlayer = {
      timeline: [],
      tokens: START_TOKENS,
      points: 0,
      streak: 0,
      answer: null,
      named: null,
      decade: null,
      bought: false,
    };
    if (this.s.mode === 'timeline') {
      const c = this.draw();
      if (c) st.timeline.push(card(c));
    }
    this.players.set(pid, st);
  }

  override start() {
    for (const pid of this.ctx.participants()) this.addPlayer(pid);
    this.phase = 'intro';
    this.introEndsAt = Date.now() + INTRO_MS;
    this.pushViews();
    this.after(INTRO_MS, () => this.nextRound());
  }

  rounds(): number {
    return Math.min(this.s.rounds, this.round + this.deck.length);
  }

  winners(): string[] {
    if (this.s.mode !== 'timeline') return [];
    return [...this.players]
      .filter(([, st]) => st.timeline.length >= this.s.target)
      .map(([pid]) => pid);
  }

  nextRound(): void {
    if (this.round >= this.s.rounds || this.winners().length || !this.deck.length)
      return this.finish();
    this.song = this.draw()!;
    this.round++;
    this.played.push(this.song.key);
    this.source = this.music.playable(this.song);
    this.phase = 'listen';
    this.startedAt = Date.now();
    this.endsAt = this.startedAt + this.s.clipTime * 1000;
    for (const st of this.players.values())
      Object.assign(st, { answer: null, named: null, decade: null, bought: false, result: null });
    this.pushViews();
    this.after(this.s.clipTime * 1000 + 300, () => this.reveal());
  }

  startOffset(): number | null {
    const s = this.song;
    if (s.start != null) return s.start;
    if (this.s.startAt === 'start') return 0;
    const dur = this.source?.duration;
    if (this.s.startAt === 'random' && dur)
      return Math.floor(15 + Math.random() * Math.max(0, dur - this.s.clipTime - 30));
    // auto: roughly a third into the song – usually the chorus is there
    return dur ? Math.round(Math.min(Math.max(dur * 0.3, 20), 75)) : null;
  }

  checkAllDone() {
    const open = this.ctx
      .onlineParticipants()
      .filter((pid) => this.players.get(pid)?.answer == null);
    if (!open.length) this.after(1500, () => this.reveal());
  }

  onPlayer(pid: string, msg: SongTypes['playerMsg']) {
    const st = this.players.get(pid);
    if (!st || this.phase !== 'listen') return;
    if (msg.a === 'place' && this.s.mode === 'timeline' && st.answer == null) {
      const slot = Math.floor(Number(msg.slot));
      if (!(slot >= 0 && slot <= st.timeline.length)) return;
      st.answer = { slot, at: Date.now() - this.startedAt };
    } else if (msg.a === 'year' && this.s.mode === 'year' && st.answer == null) {
      const y = Math.round(Number(msg.value));
      if (!(y >= 1000 && y <= 2100)) return;
      st.answer = { year: y, at: Date.now() - this.startedAt };
    } else if (msg.a === 'name' && st.named == null) {
      const title = matches(msg.title, this.song.title);
      const artist = matches(msg.artist, this.song.artist, true);
      st.named = {
        title,
        artist,
        typedTitle: String(msg.title || '').slice(0, 60),
        typedArtist: String(msg.artist || '').slice(0, 60),
      };
    } else if (
      msg.a === 'buy' &&
      this.s.mode === 'timeline' &&
      st.answer == null &&
      st.tokens >= BUY_COST
    ) {
      st.tokens -= BUY_COST;
      st.bought = true;
      const slot = st.timeline.findIndex((c) => c.year > this.song.year);
      st.answer = {
        slot: slot < 0 ? st.timeline.length : slot,
        at: Date.now() - this.startedAt,
        bought: true,
      };
      this.ctx.unlock(pid, 'buyer');
    } else if (
      msg.a === 'decade' &&
      st.decade == null &&
      st.tokens >= DECADE_COST &&
      st.answer == null
    ) {
      st.tokens -= DECADE_COST;
      st.decade = Math.floor(this.song.year / 10) * 10;
    } else return;
    this.ctx.player(pid, this.playerView(pid));
    this.ctx.host(this.hostView());
    this.ctx.hostEvent({ e: msg.a, pid });
    this.checkAllDone();
  }

  reveal() {
    if (this.phase !== 'listen') return;
    this.phase = 'reveal';
    const { ctx, song } = this;
    for (const [pid, st] of this.players) {
      const r: SongResult = {
        correct: false,
        points: 0,
        token: false,
        named: st.named,
        bought: st.bought,
      };
      if (this.s.mode === 'timeline') {
        if (st.answer?.slot !== undefined) {
          const slot = st.answer.slot;
          r.slot = slot;
          r.correct = slotCorrect(st.timeline, slot, song.year);
          r.between = [st.timeline[slot - 1]?.year ?? null, st.timeline[slot]?.year ?? null];
          if (r.correct) {
            st.timeline.splice(slot, 0, card(song));
            if (!st.bought) {
              st.streak++;
              ctx.stat(pid, 'placed');
              if (st.streak === 5) ctx.unlock(pid, 'streak5');
              if (song.year < 1970) ctx.unlock(pid, 'oldie');
            }
          } else st.streak = 0;
        } else st.streak = 0;
        if (st.named?.title && st.named?.artist && st.tokens < MAX_TOKENS) {
          st.tokens++;
          r.token = true;
        }
      } else {
        if (st.answer?.year !== undefined) {
          r.guess = st.answer.year;
          r.diff = Math.abs(st.answer.year - song.year);
          r.points = yearPoints(r.diff);
          r.correct = r.diff === 0;
          if (r.correct) ctx.unlock(pid, 'perfect_year');
        }
        if (st.named?.title) r.points += 1;
        if (st.named?.artist) r.points += 1;
        st.points += r.points;
      }
      if (st.named?.title && st.named?.artist) {
        ctx.unlock(pid, 'name_that_tune');
        ctx.stat(pid, 'named');
      }
      st.result = r;
    }
    this.pushViews();
    this.after(REVEAL_MS + (this.winners().length ? 2000 : 0), () => this.nextRound());
    // only at the reveal – while the clip plays everybody listens
    const round = this.round;
    const timeline = this.s.mode === 'timeline';
    ctx.moderate({
      kind: 'reveal',
      what: 'Der Song wird aufgelöst. Greif das Highlight heraus – wer ihn erkannt hat, wer beim Jahr weit daneben lag, oder ein kurzer Spruch zum Song.',
      facts: {
        song: `${song.artist} – ${song.title}`,
        jahr: song.year,
        tipps: [...this.players]
          .filter(([, st]) => st.result)
          .map(([pid, st]) => {
            const r = st.result!;
            return timeline
              ? {
                  name: this.pname(pid),
                  richtigEinsortiert: r.correct,
                  titelUndInterpret: !!(r.named?.title && r.named?.artist) || undefined,
                }
              : {
                  name: this.pname(pid),
                  jahr: r.guess,
                  abweichung: r.diff,
                  titel: !!r.named?.title || undefined,
                  interpret: !!r.named?.artist || undefined,
                };
          }),
      },
      weight: 0.8,
      stale: () => this.round !== round,
    });
  }

  finish() {
    const { ctx } = this;
    this.phase = 'done';
    const timeline = this.s.mode === 'timeline';
    const ranking = [...this.players].map(([pid, st]) => ({
      id: pid,
      score: timeline ? st.timeline.length * 10 + st.tokens : st.points,
      label: timeline
        ? ctx.t('songs.cardsLabel', { n: st.timeline.length })
        : ctx.t('common.points', { n: st.points }),
    }));
    ranking.sort((a, b) => b.score - a.score);
    const best = ranking[0];
    if (best && ranking.filter((r) => r.score === best.score).length === 1) {
      if (ranking.length >= 3) ctx.unlock(best.id, 'song_champ');
      if (timeline && this.players.get(best.id)!.timeline.length >= this.s.target)
        ctx.unlock(best.id, 'historian');
    }
    ctx.content().markUsed(this.played);
    ctx.save();
    ctx.finish(ranking);
  }

  report() {
    const s = this.song;
    if (!s) return null;
    return {
      set: s.listTitle,
      custom: s.listCustom,
      lines: [
        ['Song', `${s.artist} – ${s.title}`],
        ['Jahr', s.year],
        ['Quelle', s.source],
      ] as ContentReport['lines'],
    };
  }

  onJoin(pid: string) {
    this.addPlayer(pid);
    this.ctx.player(pid, this.playerView(pid));
    return true;
  }

  onLeave() {
    if (this.phase === 'listen') this.checkAllDone();
  }

  // ------------------------------------------------------------------ views

  pushViews() {
    this.ctx.host(this.hostView());
    for (const pid of this.ctx.participants()) this.ctx.player(pid, this.playerView(pid));
  }

  hostView(): SongHostView {
    const base = {
      mode: this.s.mode,
      round: this.round,
      rounds: this.rounds(),
      target: this.s.target,
    };
    if (this.phase === 'intro')
      return { ...base, screen: 'intro', key: 'intro', endsAt: this.introEndsAt };
    const players = [...this.players].map(([pid, st]) => ({
      pid,
      cards: st.timeline.length,
      timeline: st.timeline.map((c) => c.year),
      tokens: st.tokens,
      points: st.points,
      answered: st.answer != null,
      named: st.named != null,
      result: this.phase === 'reveal' ? (st.result ?? null) : null,
    }));
    const shared = {
      ...base,
      key: `${this.phase}${this.round}`,
      players,
      list: { title: this.song.listTitle, icon: this.song.listIcon },
    };
    if (this.phase === 'listen') {
      return {
        ...shared,
        screen: 'listen',
        source: this.source,
        startAt: this.startOffset(),
        clip: this.s.clipTime,
        endsAt: this.endsAt,
      };
    }
    return { ...shared, screen: 'reveal', song: card(this.song), winners: this.winners() };
  }

  playerView(pid: string): SongPlayerView {
    const st = this.players.get(pid);
    if (!st) return { screen: 'wait', key: 'wait' };
    if (this.phase === 'intro')
      return {
        screen: 'intro',
        key: 'intro',
        mode: this.s.mode,
        target: this.s.target,
        timeline: st.timeline,
        tokens: st.tokens,
      };
    const base = {
      round: this.round,
      rounds: this.rounds(),
      tokens: st.tokens,
      timeline: st.timeline,
      points: st.points,
      target: this.s.target,
      mode: this.s.mode,
    };
    if (this.phase === 'listen') {
      return {
        ...base,
        screen: this.s.mode === 'timeline' ? 'place' : 'year',
        key: `l${this.round}`,
        endsAt: this.endsAt,
        placed: st.answer?.slot ?? null,
        guess: st.answer?.year ?? null,
        bought: st.bought,
        decade: st.decade,
        named: st.named != null,
        costs: { buy: BUY_COST, decade: DECADE_COST },
      };
    }
    return {
      ...base,
      screen: 'reveal',
      key: `r${this.round}`,
      song: card(this.song),
      result: st.result ?? null,
    };
  }
}

const songs: GameDef<SongSettings, SongTypes> = {
  id: 'songs',
  order: 30,
  moderator: {
    talk: 0.4,
    about:
      'Song Quiz: Ein Song läuft, alle schätzen das Erscheinungsjahr (oder sortieren ihn in ihren Zeitstrahl ein); Titel und Interpret bringen Extrapunkte.',
  },
  contentDirs: (config) => [builtinDir('songs'), config.songsDir],
  icon: '🎵',
  minPlayers: 1,
  maxPlayers: 16,
  achievements: [
    { id: 'name_that_tune', icon: '🎤' },
    { id: 'perfect_year', icon: '📅' },
    { id: 'streak5', icon: '🎶' },
    { id: 'oldie', icon: '📻' },
    { id: 'buyer', icon: '🪙' },
    { id: 'historian', icon: '📜' },
    { id: 'song_champ', icon: '💿' },
  ],
  stats: ['placed', 'named'],

  async settingsSchema({ music: lib, i18n }) {
    const t = i18n.t;
    const music = lib!;
    const lists = music.loadLists();
    // with preloading enabled, opening the lobby keeps the library complete
    if (music.config.musicPreload) music.ensure(lists.flatMap((l) => l.songs));
    const info = music.info();
    const all = music.summary(lists.flatMap((l) => l.songs));
    let text: string;
    if (!info.version) text = t('songs.lib.noYtdlp');
    else
      text =
        t('songs.lib.status', {
          version: info.version,
          ready: all.ready,
          total: all.total,
          mode: t(`songs.lib.modes.${info.mode}`),
        }) +
        (info.queued ? ` ${t('songs.lib.loading', { n: info.queued })}` : '') +
        (all.failed ? ` ${t('songs.lib.failed', { n: all.failed })}` : '') +
        (info.cookies ? ` ${t('songs.lib.cookies')}` : '');
    return [
      {
        key: 'mode',
        type: 'select',
        default: 'timeline',
        options: [
          {
            value: 'timeline',
            label: t('songs.modes.timeline'),
            icon: '📏',
            desc: t('songs.modes.timelineDesc'),
          },
          {
            value: 'year',
            label: t('songs.modes.year'),
            icon: '📅',
            desc: t('songs.modes.yearDesc'),
          },
        ],
      },
      { key: 'rounds', type: 'number', min: 3, max: 60, step: 1, default: 15 },
      { key: 'target', type: 'number', min: 3, max: 20, step: 1, default: 8 },
      { key: 'clipTime', type: 'number', min: 10, max: 90, step: 5, default: 30, unit: 's' },
      {
        key: 'startAt',
        type: 'select',
        default: 'auto',
        options: [
          { value: 'auto', label: t('songs.startAt.auto') },
          { value: 'start', label: t('songs.startAt.start') },
          { value: 'random', label: t('songs.startAt.random') },
        ],
      },
      {
        key: 'library',
        type: 'info',
        icon: info.version ? '💿' : '⚠️',
        text,
        warn: !info.version || all.ready < 5,
      },
      {
        key: 'sets',
        type: 'multi',
        options: lists.map((l): SettingOption => {
          const sum = music.summary(l.songs);
          return {
            value: l.id,
            label: l.title,
            icon: l.icon,
            desc: l.description,
            custom: l.custom,
            errors: l.errors.length,
            badge: `${sum.ready}/${sum.total}`,
            badgeTitle: t('songs.lib.badge'),
          };
        }),
        default: lists.filter((l) => !l.custom).map((l) => l.id),
      },
    ] satisfies SchemaField[];
  },

  create(ctx, settings) {
    return new SongQuiz(ctx, settings, ctx.music!);
  },
};
export default songs;
