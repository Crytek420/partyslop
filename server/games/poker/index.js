import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSets, pickQuestions } from '../quiz/questions.js';
import { PokerTable } from './engine.js';
import { hintsFor } from './hints.js';

const BUILTIN_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../questions');
const nf = new Intl.NumberFormat('de-DE');

const INTRO_MS = 15_000;
const OFFLINE_ACTION_MS = 6_000;
const STREET_PAUSE_MS = 2_200;
const RUNOUT_PAUSE_MS = 3_200;
const SHOWDOWN_MS = 10_000;
const NO_SHOWDOWN_MS = 6_500;

const roundBlind = (x) => Math.max(2, Math.round(x / 10) * 10 || Math.round(x));

class QuizPoker {
  constructor(ctx, s) {
    this.ctx = ctx;
    this.s = s;
    const sets = loadSets(BUILTIN_DIR, ctx.config.questionsDir).filter((x) => s.sets.includes(x.id));
    const data = ctx.data();
    // enough questions for every hand plus some spare
    this.questions = pickQuestions(sets, s.maxHands + 5, data.recent || []);
    if (this.questions.length < 1) {
      const err = new Error('no questions');
      err.i18nKey = 'poker.errors.noQuestions';
      throw err;
    }
    this.qIdx = 0;
    this.phase = 'init';
    this.log = null;
    this.result = null;
    this.minChips = new Map();
    this.firstOut = null;
    this.cancel = null;
    this.pending = null;
  }

  // ------------------------------------------------------------------ helpers

  after(ms, fn) {
    this.cancel?.();
    this.pending = fn;
    this.cancel = this.ctx.timer(ms, () => {
      this.pending = null;
      this.cancel = null;
      fn();
    });
  }

  skip() {
    if (!this.pending || this.phase === 'bet') return; // never skip a player's decision
    const fn = this.pending;
    this.cancel?.();
    this.pending = null;
    fn();
  }

  start() {
    const pids = this.ctx.participants();
    const bb = this.s.bigBlind;
    this.table = new PokerTable(pids, { startChips: this.s.startChips, smallBlind: Math.max(1, Math.floor(bb / 2)), bigBlind: bb });
    for (const pid of pids) this.minChips.set(pid, this.s.startChips);
    this.phase = 'intro';
    this.introEndsAt = Date.now() + INTRO_MS;
    this.pushViews();
    this.after(INTRO_MS, () => this.nextHand());
  }

  // --------------------------------------------------------------------- hand

  nextHand() {
    const { table, s } = this;
    if (table.handNo >= s.maxHands || table.alive().length < 2 || this.qIdx >= this.questions.length) return this.finish();
    if (s.blindEvery > 0 && table.handNo > 0 && table.handNo % s.blindEvery === 0) {
      const bb = roundBlind(table.bb * 1.5);
      table.setBlinds(Math.max(1, Math.floor(bb / 2)), bb);
      this.ctx.hostEvent({ e: 'blinds', bb });
    }
    table.startHand();
    for (const seat of table.alive()) {
      this.minChips.set(seat.pid, Math.min(this.minChips.get(seat.pid) ?? Infinity, seat.handStartChips));
      this.ctx.stat(seat.pid, 'handsPlayed');
    }
    this.q = this.questions[this.qIdx++];
    this.hints = hintsFor(this.q, this.ctx.t);
    this.revealed = 0;
    this.result = null;
    this.log = null;
    this.phase = 'guess';
    this.guessEndsAt = Date.now() + s.guessTime * 1000;
    this.pushViews();
    this.after(s.guessTime * 1000 + 250, () => this.endGuess());
  }

  endGuess() {
    if (this.phase !== 'guess') return;
    this.table.foldMissingGuesses();
    if (this.table.contenders().length <= 1) return this.noShowdown();
    this.startStreet(0);
  }

  startStreet(street) {
    this.phase = 'bet';
    this.revealed = street;
    const skip = this.table.beginStreet(street);
    if (skip) {
      // nobody can act any more → run out the remaining hints
      this.phase = 'runout';
      this.pushViews();
      this.after(street === 0 ? 1200 : RUNOUT_PAUSE_MS, () => this.afterStreet());
      return;
    }
    this.promptTurn();
  }

  promptTurn() {
    const seat = this.table.seats[this.table.toAct];
    const ms = this.ctx.isOnline(seat.pid) ? this.s.actionTime * 1000 : OFFLINE_ACTION_MS;
    this.turnEndsAt = Date.now() + ms;
    this.phase = 'bet';
    this.pushViews();
    this.after(ms + 200, () => this.autoAct(seat.pid));
  }

  autoAct(pid) {
    const o = this.table.options(pid);
    if (!o) return;
    this.apply(pid, o.canCheck ? 'check' : 'fold', 0, true);
  }

  apply(pid, action, amount, auto = false) {
    const res = this.table.act(pid, action, amount);
    if (!res.ok) {
      this.ctx.player(pid, this.playerView(pid, res.error));
      return;
    }
    const seat = this.table.seat(pid);
    this.log = { pid, action: seat.allIn && action !== 'fold' ? 'allin' : action, amount: seat.bet, auto };
    this.ctx.hostEvent({ e: 'action', pid, action: this.log.action, amount: seat.bet });
    if (res.result === 'win') return this.noShowdown();
    if (res.result === 'street') return this.afterStreet(true);
    this.promptTurn();
  }

  afterStreet(fromAction = false) {
    const { table } = this;
    if (table.contenders().length <= 1) return this.noShowdown();
    const runout = table.active().length <= 1;
    if (table.street >= 2) {
      this.phase = runout ? 'runout' : 'bet';
      this.pushViews();
      this.after(fromAction ? 1200 : 400, () => this.showdown());
      return;
    }
    // reveal the next hint
    this.phase = runout ? 'runout' : 'reveal';
    this.revealed = table.street + 1;
    for (const s of table.seats) s.bet = 0;
    this.pushViews();
    this.ctx.hostEvent({ e: 'hint', n: this.revealed });
    this.after(runout ? RUNOUT_PAUSE_MS : STREET_PAUSE_MS, () => this.startStreet(table.street + 1));
  }

  showdown() {
    const { table, ctx, q } = this;
    this.phase = 'showdown';
    this.revealed = 3;
    const contenders = table.contenders();
    const allIn = new Set(contenders.filter((s) => s.allIn).map((s) => s.pid));
    const totalChips = table.totalChips();
    const pots = table.settle(q.a);
    const won = new Map();
    for (const p of pots) {
      for (const w of p.winners) won.set(w, (won.get(w) || 0) + Math.floor(p.amount / p.winners.length));
    }
    for (const s of contenders) {
      if (s.guess === q.a) ctx.unlock(s.pid, 'bullseye');
    }
    for (const [pid, amount] of won) {
      ctx.stat(pid, 'handsWon');
      if (allIn.has(pid)) ctx.unlock(pid, 'all_in_win');
      if (amount >= totalChips / 2) ctx.unlock(pid, 'big_pot');
      if (amount > ctx.getStat(pid, 'biggestPot')) ctx.stat(pid, 'biggestPot', amount - ctx.getStat(pid, 'biggestPot'));
    }
    // folded although their guess would have been the best of all
    const guesses = table.seats.filter((s) => s.inHand && s.guess != null);
    const best = Math.min(...guesses.map((s) => Math.abs(s.guess - q.a)));
    const bestWinner = [...won.keys()].some((pid) => Math.abs(table.seat(pid).guess - q.a) === best);
    for (const s of guesses) if (s.folded && Math.abs(s.guess - q.a) === best && !bestWinner) ctx.unlock(s.pid, 'folded_winner');

    this.result = { showdown: true, pots, won: Object.fromEntries(won) };
    this.pushViews();
    this.after(SHOWDOWN_MS, () => this.endHand());
  }

  noShowdown() {
    const { table, ctx, q } = this;
    this.phase = 'win';
    const winner = table.contenders()[0];
    if (!winner) return this.endHand();
    const totalChips = table.totalChips();
    const pots = table.settle(null);
    const amount = pots[0].amount;
    ctx.stat(winner.pid, 'handsWon');
    if (amount > ctx.getStat(winner.pid, 'biggestPot')) ctx.stat(winner.pid, 'biggestPot', amount - ctx.getStat(winner.pid, 'biggestPot'));
    if (amount >= totalChips / 2) ctx.unlock(winner.pid, 'big_pot');
    // a bluff: the winner's guess was not the best of everyone who guessed
    const guesses = table.seats.filter((s) => s.inHand && s.guess != null);
    if (winner.guess != null && guesses.length > 1) {
      const best = Math.min(...guesses.map((s) => Math.abs(s.guess - q.a)));
      if (Math.abs(winner.guess - q.a) > best) {
        ctx.unlock(winner.pid, 'bluff');
        ctx.stat(winner.pid, 'bluffs');
      }
    }
    this.result = { showdown: false, pots, won: { [winner.pid]: amount } };
    this.pushViews();
    this.after(NO_SHOWDOWN_MS, () => this.endHand());
  }

  endHand() {
    const busted = this.table.eliminate();
    if (busted.length && !this.firstOut && this.table.seats.length >= 3) {
      this.firstOut = busted[0].pid;
      this.ctx.unlock(busted[0].pid, 'busted');
    }
    for (const s of busted) this.ctx.hostEvent({ e: 'busted', pid: s.pid });
    this.nextHand();
  }

  finish() {
    const { table, ctx } = this;
    this.phase = 'done';
    const alive = table.alive().sort((a, b) => b.chips - a.chips);
    const out = table.seats.filter((s) => s.out).sort((a, b) => b.outHand - a.outHand);
    const ranking = [];
    let rank = 0;
    let last = null;
    alive.forEach((s, i) => {
      if (s.chips !== last) rank = i + 1;
      last = s.chips;
      ranking.push({ id: s.pid, score: s.chips, rank, label: ctx.t('poker.chipsLabel', { n: nf.format(s.chips) }) });
    });
    let lastHand = null;
    out.forEach((s, i) => {
      if (s.outHand !== lastHand) rank = alive.length + i + 1;
      lastHand = s.outHand;
      ranking.push({ id: s.pid, score: 0, rank, label: ctx.t('poker.outLabel', { n: s.outHand }) });
    });
    const winners = ranking.filter((r) => r.rank === 1);
    if (winners.length === 1 && table.seats.length >= 3) {
      ctx.unlock(winners[0].id, 'poker_champ');
      if ((this.minChips.get(winners[0].id) ?? Infinity) <= this.s.startChips * 0.2) ctx.unlock(winners[0].id, 'comeback');
    }
    const data = ctx.data();
    const used = this.questions.slice(0, this.qIdx).map((q) => q.key);
    data.recent = [...(data.recent || []).filter((k) => !used.includes(k)), ...used].slice(-600);
    ctx.save();
    ctx.finish(ranking);
  }

  // ------------------------------------------------------------ messages

  onPlayer(pid, msg) {
    const seat = this.table?.seat(pid);
    if (!seat) return;
    if (msg.a === 'guess' && this.phase === 'guess' && seat.inHand && seat.guess == null) {
      const v = Number(msg.value);
      if (!Number.isFinite(v) || Math.abs(v) > 1e15) return;
      seat.guess = v;
      this.ctx.hostEvent({ e: 'guessed', pid });
      this.pushViews();
      const waiting = this.table.seats.filter((s) => s.inHand && s.guess == null && this.ctx.isOnline(s.pid));
      if (!waiting.length) this.after(900, () => this.endGuess());
    } else if (msg.a === 'act' && this.phase === 'bet') {
      if (!['fold', 'check', 'call', 'raise', 'allin'].includes(msg.action)) return;
      this.apply(pid, msg.action, msg.amount);
    }
  }

  onHost(msg) {
    if (msg.a === 'next') this.skip();
  }

  onJoin(pid) {
    // late joiners watch until the next game – the table is fixed
    this.ctx.player(pid, { screen: 'watch', key: 'watch' });
    return false;
  }

  onReconnect(pid) {
    if (this.table?.seat(pid)) this.ctx.player(pid, this.playerView(pid));
  }

  onLeave(pid) {
    if (this.phase === 'guess') {
      const waiting = this.table.seats.filter((s) => s.inHand && s.guess == null && this.ctx.isOnline(s.pid));
      if (!waiting.length) this.after(900, () => this.endGuess());
    } else if (this.phase === 'bet' && this.table.seats[this.table.toAct]?.pid === pid) {
      this.after(OFFLINE_ACTION_MS, () => this.autoAct(pid));
    }
  }

  dispose() {
    this.cancel?.();
  }

  // --------------------------------------------------------------- views

  pushViews() {
    this.ctx.host(this.hostView());
    for (const pid of this.ctx.participants()) this.ctx.player(pid, this.playerView(pid));
  }

  seatView(s) {
    const { table } = this;
    const i = table.seats.indexOf(s);
    const showGuess = (this.phase === 'showdown' && !s.folded) || this.phase === 'done';
    return {
      pid: s.pid,
      chips: s.chips,
      bet: s.bet,
      total: s.total,
      folded: s.folded,
      allIn: s.allIn,
      out: s.out,
      inHand: s.inHand,
      guessed: s.guess != null,
      guess: showGuess ? s.guess : null,
      dealer: i === table.dealer,
      sb: i === table.sbIdx,
      bb: i === table.bbIdx,
      turn: this.phase === 'bet' && i === table.toAct,
    };
  }

  hostView() {
    const { table, q } = this;
    if (this.phase === 'intro') {
      return { screen: 'intro', key: 'intro', endsAt: this.introEndsAt, s: this.s, players: table.seats.length };
    }
    const toAct = table.seats[table.toAct];
    return {
      screen: 'table',
      key: 'table',
      hand: table.handNo,
      maxHands: this.s.maxHands,
      sb: table.sb,
      bb: table.bb,
      nextBlindsIn: this.s.blindEvery > 0 ? this.s.blindEvery - (table.handNo % this.s.blindEvery || this.s.blindEvery) + 1 : null,
      phase: this.phase,
      question: { text: q.q, unit: q.unit, set: { title: q.setTitle, icon: q.setIcon } },
      hints: this.hints.slice(0, Math.min(this.revealed, 2)),
      answer: this.phase === 'showdown' || this.phase === 'win' ? q.a : null,
      info: this.phase === 'showdown' || this.phase === 'win' ? q.info : null,
      seats: table.seats.map((s) => this.seatView(s)),
      pot: this.result ? this.result.pots.reduce((a, p) => a + p.amount, 0) : table.pot(),
      guessEndsAt: this.phase === 'guess' ? this.guessEndsAt : null,
      turn: this.phase === 'bet' && toAct ? { pid: toAct.pid, endsAt: this.turnEndsAt } : null,
      log: this.log,
      result: this.result,
    };
  }

  playerView(pid, error = null) {
    const { table, q } = this;
    const seat = table.seat(pid);
    if (this.phase === 'intro') return { screen: 'intro', key: 'intro', startChips: this.s.startChips };
    const base = {
      hand: table.handNo,
      chips: seat.chips,
      bet: seat.bet,
      pot: table.pot(),
      question: q.q,
      unit: q.unit,
      hints: this.hints.slice(0, Math.min(this.revealed, 2)),
      guess: seat.guess,
      folded: seat.folded,
      allIn: seat.allIn,
    };
    if (seat.out) return { screen: 'out', key: 'out', outHand: seat.outHand };
    if (!seat.inHand) return { screen: 'wait', key: `w${table.handNo}` };
    if (this.phase === 'guess') {
      return { ...base, screen: 'guess', key: `g${table.handNo}`, endsAt: this.guessEndsAt };
    }
    if (this.phase === 'showdown' || this.phase === 'win') {
      const won = this.result?.won?.[pid] || 0;
      return { ...base, screen: 'result', key: `r${table.handNo}`, answer: q.a, won, showdown: this.result?.showdown, chips: seat.chips };
    }
    const toAct = table.seats[table.toAct];
    const myTurn = this.phase === 'bet' && toAct?.pid === pid;
    return {
      ...base,
      screen: 'bet',
      key: `b${table.handNo}`,
      myTurn,
      turnPid: this.phase === 'bet' ? toAct?.pid : null,
      endsAt: this.phase === 'bet' ? this.turnEndsAt : null,
      options: myTurn ? table.options(pid) : null,
      bb: table.bb,
      error,
      seq: `${table.street}-${table.toAct}-${table.highest}-${this.log?.pid}-${this.log?.action}`,
    };
  }
}

export default {
  id: 'poker',
  icon: '🃏',
  minPlayers: 2,
  maxPlayers: 8,
  achievements: [
    { id: 'bluff', icon: '😎' },
    { id: 'all_in_win', icon: '💥' },
    { id: 'bullseye', icon: '🎯' },
    { id: 'big_pot', icon: '💰' },
    { id: 'poker_champ', icon: '🎩' },
    { id: 'comeback', icon: '🦅' },
    { id: 'folded_winner', icon: '🤦' },
    { id: 'busted', icon: '💸' },
  ],
  stats: ['handsPlayed', 'handsWon', 'bluffs', 'biggestPot'],

  async settingsSchema({ config }) {
    const sets = loadSets(BUILTIN_DIR, config.questionsDir);
    return [
      { key: 'startChips', type: 'number', min: 200, max: 10000, step: 100, default: 1000 },
      { key: 'bigBlind', type: 'number', min: 10, max: 1000, step: 10, default: 50 },
      { key: 'blindEvery', type: 'number', min: 0, max: 10, step: 1, default: 3 },
      { key: 'maxHands', type: 'number', min: 3, max: 60, step: 1, default: 15 },
      { key: 'guessTime', type: 'number', min: 15, max: 120, step: 5, default: 40, unit: 's' },
      { key: 'actionTime', type: 'number', min: 10, max: 120, step: 5, default: 30, unit: 's' },
      {
        key: 'sets',
        type: 'multi',
        options: sets.map((s) => ({ value: s.id, label: s.title, icon: s.icon, desc: s.description, count: s.questions.length, custom: s.custom, errors: s.errors.length })),
        default: sets.filter((s) => !s.custom).map((s) => s.id),
      },
    ];
  },

  create(ctx, settings) {
    return new QuizPoker(ctx, settings);
  },
};
