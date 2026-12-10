/**
 * Bot players – used by the dev script (scripts/bots.ts, real websockets) and by the demo mode
 * (server/demo.ts, in-process). Bots play every game, badly but plausibly: random estimates,
 * random pins, made-up lies, scribbles, the lowest legal card …
 *
 * createBotBrain({ send, speed }) → { onMessage(msg), stop() }
 *   send(msg)  sends a game message ({ a: … }) for this bot
 *   speed      delay factor (0.3 = three times faster than a human-ish pace)
 * onMessage gets the messages the room sends to a phone ({ t: 'view', view }).
 *
 * The bots of newer games live with the game (GameDef.bot, server/games/<id>/bot.ts) and get the
 * helpers below as a BotKit; the older ones are still functions in here.
 */
import type { ServerToPlayer } from '../shared/protocol.ts';
import type { BotKit, BotMsg, GameBot } from './types.ts';
import { allGames } from './games/index.ts';
import type { QuizPlayerView } from '../shared/games/quiz.ts';
import type { PokerPlayerView } from '../shared/games/poker.ts';
import type { SongPlayerView } from '../shared/games/songs.ts';
import type { WhoAmIPlayerView } from '../shared/games/whoami.ts';
import type { BluffAudienceView, BluffPlayerView } from '../shared/games/bluff.ts';
import type { DrawPlayerView } from '../shared/games/draw.ts';
import type { TabooPlayerView } from '../shared/games/taboo.ts';
import type { GeoPlayerView } from '../shared/games/geo.ts';
import type { DurakPlayerView } from '../shared/games/durak.ts';
import type { QuipAudienceView, QuipPlayerView } from '../shared/games/quip.ts';
import type { SaladAudienceView, SaladPlayerView } from '../shared/games/salad.ts';
import type { RapAudienceView, RapPlayerView } from '../shared/games/rap.ts';
import type { MutterAudienceView, MutterPlayerView } from '../shared/games/mutter.ts';
import type { KaraokePlayerView } from '../shared/games/karaoke.ts';
import { MILLS_AT, type MuehlePlayerView } from '../shared/games/muehle.ts';
import type { MemoryPlayerView } from '../shared/games/memory.ts';
import type { BowlingPlayerView } from '../shared/games/bowling.ts';
import { randomThrow } from './games/bowling/sim.ts';
import { decodeTiles, type BlastPlayerEvent, type BlastPlayerView } from '../shared/games/blast.ts';
import { botPad, type BotState } from './games/blast/bot.ts';
import {
  buildMap,
  statusOf,
  viewRows,
  FOV_H,
  FOV_V,
  TINY_SCALE,
  type SnapMap,
  type SnapPlayerEvent,
  type SnapPlayerView,
} from '../shared/games/snapshot.ts';

const FAMOUS = [
  'Helene Fischer',
  'Albert Einstein',
  'Homer Simpson',
  'Angela Merkel',
  'Elvis',
  'Napoleon',
  'Pippi Langstrumpf',
  'Bud Spencer',
  'Heidi Klum',
  'Michael Jordan',
  'Kleopatra',
  'Mario',
];
const LIES = [
  'Ein rostiger Löffel',
  'Linkshänder',
  'Gummistiefel',
  'Im Jahr 1873',
  'Ein Hamster namens Kurt',
  'Sauerkraut',
  'Grönland',
  'Mit Zahnseide',
];
const PUNCHLINES = [
  'Ein nasser Socken',
  'Mein Steuerberater',
  'Zu viel Senf',
  'Ein Hamster mit Krawatte',
  'Omas Geheimrezept',
  'Ein singender Kühlschrank',
  'Dreißig Gartenzwerge',
  'Linkshändige Pinguine',
];
const MOM_JOKES = [
  'Deine Mutter ist so langsam, sogar das Navi sagt „Bitte wenden“ zu ihr.',
  'Deine Mutter ist so alt, ihr Ausweis ist auf Steintafeln.',
  'Deine Mutter sucht das WLAN mit dem Bügeleisen.',
  'Deine Mutter ist so geizig, sie fragt beim Zahnarzt nach Rabatt.',
  'Deine Mutter ist so laut, der Toaster flieht vor ihr.',
  'Deine Mutter hält Pinguine für Kellner.',
];
const SENTENCES = [
  'Ich esse gerne Pizza mit Ananas und Senf.',
  'Mein Hamster heißt Kurt und hasst Montage!',
  'Ich habe einmal im Zoo einen Pinguin umarmt.',
  'Am liebsten tanze ich nachts heimlich im Keller.',
  'Meine Oma fährt schneller Auto als ich, ehrlich!',
  'Ich sammle Gartenzwerge, weil sie nie widersprechen.',
  'Im Urlaub habe ich mich dreimal im Hotel verlaufen.',
  'Mein Kühlschrank singt manchmal leise Schlager.',
];
const RAP_WORDS = [
  'Orange',
  'Pinguin',
  'Kartoffel',
  'Mensch',
  'Socke',
  'Fenster',
  'Hamster',
  'Milch',
];
const RAP_BARS = [
  'Ich bin der Boss, das weiß hier jeder',
  'Du rappst so schlecht, ich hör dich nicht mal',
  'Mein Flow ist heiß, dein Flow ist kalt',
  'Ich komm aus dem Block hinter der Bäckerei',
  'Nimm das Mikro, aber gib es mir zurück',
  'Bei mir sitzt jede Zeile – fast immer',
  'Mama sagt, ich bin der Beste',
  'Das war ein Diss, du hast es nur nicht gemerkt',
];
const WORDS = [
  'Haus',
  'Katze',
  'Auto',
  'Baum',
  'Pizza',
  'Sonne',
  'Hund',
  'Rakete',
  'Giraffe',
  'Banane',
];

const pick = <T>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
const beats = (a: string, c: string, trump: string) =>
  c.slice(-1) === a.slice(-1) ? parseInt(c, 10) > parseInt(a, 10) : c.slice(-1) === trump;

export type { BotMsg };

export interface BotBrain {
  onMessage(m: ServerToPlayer): void;
  stop(): void;
}

/**
 * `texts(key)`: canned texts in the server's language (i18n lists `bots.<NAME>`, e.g. bots.LIES);
 * without them (or for German) the bots use the German ones above.
 */
export function createBotBrain({
  send,
  speed = 1,
  texts,
}: {
  send: (msg: BotMsg) => void;
  speed?: number;
  texts?: (key: string) => string[];
}): BotBrain {
  const list = (name: string, fallback: string[]) => {
    const l = texts?.(`bots.${name}`) || [];
    return l.length ? l : fallback;
  };
  const timers = new Set<NodeJS.Timeout>();
  let stopped = false;
  let lastKey: string | null = null;

  const later = (fn: () => void, min = 800, max = 4000) => {
    const h = setTimeout(
      () => {
        timers.delete(h);
        if (!stopped) fn();
      },
      (min + Math.random() * (max - min)) * speed,
    );
    timers.add(h);
  };
  const every = (fn: () => boolean, ms: number) => {
    const h = setInterval(() => {
      if (stopped || fn() === false) {
        clearInterval(h);
        timers.delete(h);
      }
    }, ms * speed);
    timers.add(h);
  };
  const once = (key: string, fn: () => void, min?: number, max?: number) => {
    if (lastKey === key) return;
    lastKey = key;
    later(fn, min, max);
  };

  // ------------------------------------------------------------------ games

  function estimate(d: QuizPlayerView) {
    // Schätzomat and Preisfieber
    if (d.screen === 'question' && !d.submitted) {
      const guess = Math.round(10 ** (Math.random() * 4)) * (Math.random() < 0.1 ? 10 : 1);
      once(`${d.key}${d.endsAt}`, () => send({ a: 'answer', value: guess }), 1000, 7000);
    }
  }

  function poker(d: PokerPlayerView) {
    if (d.screen === 'guess' && d.guess == null)
      once(d.key, () => send({ a: 'guess', value: Math.round(10 ** (Math.random() * 4)) }));
    if (d.screen === 'bet' && d.myTurn && d.options && lastKey !== d.seq) {
      lastKey = d.seq;
      const o = d.options;
      const r = Math.random();
      later(() => {
        if (r < 0.12 && !o.canCheck) send({ a: 'act', action: 'fold' });
        else if (r < 0.25 && o.canRaise) send({ a: 'act', action: 'raise', amount: o.minTarget });
        else if (r < 0.28) send({ a: 'act', action: 'allin' });
        else send({ a: 'act', action: o.canCheck ? 'check' : 'call' });
      });
    }
  }

  function songs(d: SongPlayerView) {
    if (d.screen === 'place' && !d.placed)
      once(
        d.key,
        () =>
          send({ a: 'place', slot: Math.floor(Math.random() * ((d.timeline?.length || 0) + 1)) }),
        2000,
        9000,
      );
    if (d.screen === 'year' && d.guess == null)
      once(
        d.key,
        () => send({ a: 'year', value: 1960 + Math.floor(Math.random() * 64) }),
        2000,
        9000,
      );
  }

  // "Wer bin ich?": bots don't know the answer, they just throw in a famous name now and then
  function whoami(d: WhoAmIPlayerView) {
    if (d.screen === 'play' && !d.tried && lastKey !== `${d.key}-${d.step}`) {
      lastKey = `${d.key}-${d.step}`;
      if (Math.random() < 0.45)
        later(() => send({ a: 'guess', text: pick(list('FAMOUS', FAMOUS)) }), 1500, 9000);
    }
  }

  function bluff(d: BluffPlayerView | BluffAudienceView, audience: boolean) {
    if (!audience && d.screen === 'write' && 'lie' in d && !d.lie)
      once(
        `w${d.round}`,
        () =>
          send({ a: 'lie', text: `${pick(list('LIES', LIES))} ${Math.floor(Math.random() * 99)}` }),
        2000,
        12000,
      );
    if (d.screen === 'vote' && d.vote == null) {
      const opts = d.options.filter((o) => !('mine' in o && o.mine));
      if (opts.length)
        once(`v${d.round}`, () => send({ a: 'vote', id: pick(opts).id }), 2000, 10000);
    }
  }

  // Kritzeln: draw a few random scribbles, guess random words
  function draw(d: DrawPlayerView) {
    if (d.screen !== 'turn') return;
    if (d.role === 'drawer' && d.phase === 'choose' && d.choices) {
      const choices = d.choices;
      once(`c${d.key}`, () => send({ a: 'choose', key: pick(choices).key }), 1500, 4000);
    }
    if (d.role === 'drawer' && d.phase === 'draw' && lastKey !== `d${d.key}`) {
      lastKey = `d${d.key}`;
      let g = 0;
      every(() => {
        if (g++ > 12) return false;
        const p: number[] = [];
        let x = 20 + Math.floor(Math.random() * 150);
        let y = 20 + Math.floor(Math.random() * 100);
        for (let i = 0; i < 8; i++) {
          x = Math.max(0, Math.min(191, x + Math.floor(Math.random() * 21) - 10));
          y = Math.max(0, Math.min(143, y + Math.floor(Math.random() * 21) - 10));
          p.push(x, y);
        }
        send({
          a: 'draw',
          ops: [{ t: 'l', c: 1 + Math.floor(Math.random() * 15), s: pick([1, 2, 4]), g, p }],
        });
        return true;
      }, 900);
    }
    if (d.role !== 'drawer' && d.phase === 'draw' && !d.solved && Math.random() < 0.5) {
      once(
        `g${d.key}-${d.feed.length}`,
        () => send({ a: 'guess', text: pick(list('WORDS', WORDS)) }),
        3000,
        9000,
      );
    }
  }

  function taboo(d: TabooPlayerView) {
    if (d.screen !== 'turn') return;
    const card = d.card;
    if (d.role === 'explainer' && d.phase === 'ready')
      once(`r${d.key}`, () => send({ a: 'go' }), 1500, 3000);
    if (d.role === 'explainer' && d.phase === 'play' && card)
      once(
        `p${card.key}`,
        () => send({ a: Math.random() < 0.75 ? 'ok' : 'skip', key: card.key }),
        3000,
        8000,
      );
    if (d.role === 'watcher' && d.phase === 'play' && card && Math.random() < 0.1)
      once(`b${card.key}`, () => send({ a: 'buzz', key: card.key }), 1000, 4000);
  }

  // Pärchenjagd: bots remember most of the cards they have seen
  const seenCards = new Map<number, string>();
  function memory(d: MemoryPlayerView) {
    if (d.screen === 'intro') seenCards.clear();
    if (d.screen !== 'board') return;
    d.cards.forEach((c, i) => {
      if (c.state === 'gone') seenCards.delete(i);
      else if (c.sym && Math.random() < 0.7) seenCards.set(i, c.sym);
    });
    const up = d.cards.map((c, i) => (c.state === 'up' ? i : -1)).filter((i) => i >= 0);
    if (!d.myTurn || up.length >= 2) return;
    const down = d.cards.map((c, i) => (c.state === 'down' ? i : -1)).filter((i) => i >= 0);
    if (!down.length) return;
    const known = (sym: string, not: number) =>
      down.find((i) => i !== not && seenCards.get(i) === sym);
    let target: number | undefined;
    if (up.length === 1) target = known(d.cards[up[0]].sym!, up[0]);
    // a pair it remembers: flip its first card
    else target = down.find((i) => seenCards.has(i) && known(seenCards.get(i)!, i) !== undefined);
    if (target === undefined) {
      const unknown = down.filter((i) => !seenCards.has(i));
      target = pick(unknown.length ? unknown : down);
    }
    const i = target;
    once(`m${d.cards.map((c) => c.state[0]).join('')}`, () => send({ a: 'flip', i }), 900, 2200);
  }

  function geo(d: GeoPlayerView) {
    if (d.screen === 'guess' && !d.pin)
      once(
        `g${d.key}`,
        () => send({ a: 'pin', x: 0.2 + Math.random() * 0.6, y: 0.2 + Math.random() * 0.6 }),
        2000,
        12000,
      );
  }

  // Dummkopf: plays the lowest legal card; the defender pushes on (Schieben) or takes when it can't beat
  function durak(d: DurakPlayerView) {
    if (d.screen !== 'table') return;
    const sig = `${d.bout}|${d.table.map((t) => `${t.a}${t.d || ''}`).join()}|${d.taking}|${d.hand.length}`;
    if (sig === lastKey) return;
    const open = d.table.map((t, i) => (!t.d ? i : -1)).filter((i) => i >= 0);
    // canTake is only offered to the defender
    if (d.canTake && open.length) {
      lastKey = sig;
      later(
        () => {
          if (!d.legal.length) return send({ a: 'take' });
          const i = open[0];
          const card = d.legal.find((c) => beats(d.table[i].a, c, d.trump));
          // "Schieben": push the attack on rather than taking (and sometimes even when it could beat)
          const push = d.transfer?.find((c) => c.slice(-1) !== d.trump) || d.transfer?.[0];
          if (push && (!card || Math.random() < 0.4)) return send({ a: 'transfer', card: push });
          return card ? send({ a: 'defend', i, card }) : send({ a: 'take' });
        },
        1200,
        3500,
      );
    } else if (d.canAttack && d.legal.length && (!d.table.length || Math.random() < 0.5)) {
      lastKey = sig;
      later(() => send({ a: 'attack', cards: [d.legal[0]] }), 1200, 3500);
    } else if (d.canPass) {
      lastKey = sig;
      later(() => send({ a: 'pass' }), 1500, 4000);
    }
  }

  // Pointen Duell: random punchlines, random votes
  function quip(d: QuipPlayerView | QuipAudienceView, audience: boolean) {
    if (d.screen === 'write' && !audience && 'current' in d && d.current) {
      const i = d.current.i;
      once(
        `q${d.round}-${i}`,
        () => send({ a: 'answer', i, text: pick(list('PUNCHLINES', PUNCHLINES)) }),
        2000,
        8000,
      );
    }
    if (d.screen === 'vote' && d.canVote && d.vote == null) {
      const opts = d.options.filter((o, i) => o.text && !o.censored && i !== d.mine);
      if (opts.length) once(d.key, () => send({ a: 'vote', id: pick(opts).id }), 1500, 6000);
    }
  }

  // Wortsalat: canned sentences; answers of 3–8 random tiles, preferably from different authors
  function salad(d: SaladPlayerView | SaladAudienceView, audience: boolean) {
    if (d.screen === 'write' && !audience && 'current' in d && d.current) {
      const i = d.current.i;
      once(
        `sw${d.round}-${i}`,
        () => send({ a: 'write', i, text: pick(list('SENTENCES', SENTENCES)) }),
        2000,
        8000,
      );
    }
    if (d.screen === 'build' && !audience && 'current' in d && d.current) {
      const { i, qTiles } = d.current;
      const n = 3 + Math.floor(Math.random() * 6);
      const byAuthor = [...new Set(d.hand.map((t) => t.by))];
      const tiles = [
        ...byAuthor.map((b) => pick(d.hand.filter((t) => t.by === b))),
        ...[...d.hand].sort(() => Math.random() - 0.5),
      ];
      const ids = [...new Set(tiles.map((t) => t.id))].slice(0, n);
      if (Math.random() < 0.4 && qTiles.length) ids.unshift(pick(qTiles).id);
      once(`sb${d.round}-${i}`, () => send({ a: 'answer', i, tiles: ids }), 3000, 10000);
    }
    if (d.screen === 'vote' && d.canVote && d.vote == null) {
      const opts = d.options.filter((o, i) => o.text && !o.censored && i !== d.mine);
      if (opts.length) once(d.key, () => send({ a: 'vote', id: pick(opts).id }), 1500, 6000);
    }
  }

  // Reimschlacht: words from the examples (or something hard to rhyme), canned bars, a few 🔥/🍅
  const reacted = new Set<string>();
  function rap(d: RapPlayerView | RapAudienceView, audience: boolean) {
    if (d.screen === 'words' && !audience && 'current' in d && d.current) {
      const { i, examples } = d.current;
      once(
        `rw${d.round}-${i}`,
        () =>
          send({
            a: 'word',
            i,
            text: Math.random() < 0.6 ? pick(examples) : pick(list('RAP_WORDS', RAP_WORDS)),
          }),
        1500,
        6000,
      );
    }
    if (d.screen === 'write' && !audience && 'current' in d && d.current) {
      const i = d.current.i;
      once(
        `rb${d.round}-${i}`,
        () => send({ a: 'bar', i, text: pick(list('RAP_BARS', RAP_BARS)) }),
        3000,
        10000,
      );
    }
    if (d.screen === 'battle' && d.canReact && d.active && !reacted.has(`${d.key}-${d.active}`)) {
      reacted.add(`${d.key}-${d.active}`);
      const kind = Math.random() < 0.75 ? 'fire' : 'boo';
      for (let n = Math.floor(Math.random() * 5); n > 0; n--)
        later(() => send({ a: 'react', kind }), 800, 9000);
    }
    if (d.screen === 'vote' && d.canVote && d.vote == null) {
      const opts = d.options.filter(
        (o) => !o.censored && o.id !== d.mine && o.bars.some((b) => b.punch),
      );
      if (opts.length) once(d.key, () => send({ a: 'vote', id: pick(opts).id }), 1500, 6000);
    }
  }

  // Karaoke: sings with a "microphone" – mostly the right notes (sometimes an octave up), with
  // wobbles and missed bits depending on the bot's talent; rates with 3–5 stars
  const talent = 0.45 + Math.random() * 0.5;
  // Deine Mutter Battle: a few canned jokes, a random one per turn, some fire for the others
  function mutter(d: MutterPlayerView | MutterAudienceView, audience: boolean) {
    if (d.screen === 'write' && !audience && d.jokes.length < 4)
      once(
        `mw${d.key}-${d.jokes.length}`,
        () => send({ a: 'write', text: pick(list('MOM_JOKES', MOM_JOKES)) }),
        1500,
        6000,
      );
    if (d.screen !== 'battle') return;
    if (d.role === 'fighter' && d.myTurn && d.state === 'pick' && d.jokes.length)
      once(`mp${d.turnN}`, () => send({ a: 'pick', id: pick(d.jokes).id }), 1500, 5000);
    const vote = d.role === 'voter' ? d.voteOpen : d.canVote;
    if (vote && !reacted.has(`m${d.turnN}`)) {
      reacted.add(`m${d.turnN}`);
      const boo = Math.random() < 0.2;
      for (let n = boo ? 1 : 1 + Math.floor(Math.random() * 3); n > 0; n--)
        later(() => send({ a: 'react', kind: boo ? 'boo' : 'fire' }), 300, 2500);
    }
  }

  function karaoke(d: KaraokePlayerView) {
    if (d.screen === 'ready' && d.role === 'singer' && !d.ready)
      once(`r${d.key}`, () => send({ a: 'ready', mic: d.usesMic }), 1500, 5000);
    if (d.screen === 'rate' && d.role === 'rater' && d.stars == null)
      once(
        `s${d.key}`,
        () => send({ a: 'rate', stars: 3 + Math.floor(Math.random() * 3) }),
        2000,
        8000,
      );
    if (d.screen !== 'sing' || d.role !== 'singer' || !d.mic || lastKey === d.key) return;
    lastKey = d.key;
    const notes = d.lines.flatMap((l) => l.n);
    const octave = Math.random() < 0.5 ? 12 : 0;
    let t = d.song.from;
    let miss = 0;
    // real time, independent of the bot speed
    const h = setInterval(() => {
      const now = d.song.from + (Date.now() - d.startAt);
      if (stopped || now > d.song.to) {
        clearInterval(h);
        timers.delete(h);
        return;
      }
      const f: number[] = [];
      for (; t < now; t += 25) {
        const n = notes.find((x) => x.t <= t && t < x.t + x.d);
        if (miss > 0) miss -= 25;
        else if (Math.random() > talent + 0.04) miss = 150 + Math.random() * 400;
        const off = miss > 0 ? 2 + Math.random() * 4 : (Math.random() - 0.5) * 0.8;
        f.push(t, n ? Math.round((n.p + octave + off) * 10) : 0);
      }
      if (f.length) send({ a: 'pitch', f });
    }, 100);
    timers.add(h);
  }

  // Mühle: closes a mill when it can, blocks the opponent's when placing, otherwise random
  function muehle(d: MuehlePlayerView) {
    if (d.screen !== 'play' || !d.act) return;
    const b = d.board;
    const sig = `${b.id}|${b.cells.join()}|${b.removing}|${b.turn}`;
    if (sig === lastKey) return;
    lastKey = sig;
    const act = d.act;
    const opp = d.me === 0 ? 1 : 0;
    /** would `side` close a mill by putting a piece on p (coming from `from`)? */
    const closes = (p: number, side: number, from = -1) =>
      MILLS_AT[p].some((m) => m.every((q) => q === p || (q !== from && b.cells[q] === side)));
    later(
      () => {
        if (act.kind === 'remove') return send({ a: 'remove', p: pick(act.from) });
        if (act.kind === 'place') {
          const p =
            act.to.find((q) => closes(q, d.me)) ??
            act.to.find((q) => closes(q, opp)) ??
            pick(act.to);
          return send({ a: 'place', p });
        }
        const moves = Object.entries(act.moves).flatMap(([f, ts]) =>
          ts.map((to) => ({ from: Number(f), to })),
        );
        const m = moves.find((x) => closes(x.to, d.me, x.from)) ?? pick(moves);
        return send({ a: 'move', from: m.from, to: m.to });
      },
      900,
      3000,
    );
  }

  /** Bowling: hold the ball, swing (the TV shows the arm), let go. Every bot has its own skill. */
  const skill = 0.3 + Math.random() * 0.6;
  function bowling(d: BowlingPlayerView) {
    if (d.screen !== 'aim' || d.key === lastKey) return;
    lastKey = d.key;
    // now and then a step to the side (◀ ▶)
    if (Math.random() < 0.4)
      later(
        () =>
          send({
            a: 'pos',
            x: d.pos + (Math.random() < 0.5 ? -1 : 1) * 0.05 * (1 + Math.floor(Math.random() * 3)),
          }),
        300,
        900,
      );
    later(
      () => {
        send({ a: 'hold' });
        let ang = 0;
        let step = 0;
        const drift = (Math.random() - 0.5) * 16;
        // a pendulum: back to −80°, then forward through the bottom
        every(() => {
          step++;
          ang = step < 8 ? -step * 10 : -80 + (step - 8) * 16;
          send({ a: 'arm', ang, dir: drift * (step / 12), off: 0 });
          if (ang < 0) return true;
          send({ a: 'release' });
          later(() => send({ a: 'throw', swing: randomThrow(skill) }), 300, 300);
          return false;
        }, 60);
      },
      1200,
      3500,
    );
  }

  /**
   * Schnappschuss: wander through the forest (a new direction now and then), and when somebody
   * shows up in the viewfinder, turn and tilt towards them and press the shutter.
   */
  const snap = {
    running: false,
    dir: Math.random() * 360,
    pitch: 0,
    readyAt: 0,
    done: false,
    item: null as string | null,
    vf: [] as [string, number, number, number, number][],
    vfAt: 0,
    turnAt: 0,
    tickN: 0,
    me: '',
    order: [] as string[],
    map: null as SnapMap | null,
  };
  function snapshot(d: SnapPlayerView) {
    if (d.screen !== 'play') {
      snap.done = true;
      return;
    }
    if (!snap.map || snap.map.seed !== d.seed) snap.map = buildMap(d.seed);
    snap.me = d.me;
    snap.order = d.order;
    snap.readyAt = d.readyAt;
    snap.done = d.done;
    snap.item = d.item;
    if (snap.running || d.done) return;
    snap.running = true;
    const aim = 0.55 + Math.random() * 0.35;
    every(() => {
      if (snap.done) {
        send({ a: 'pad', x: 0, y: 0, p: 0, b: 0 });
        snap.running = false;
        return false;
      }
      const now = Date.now();
      // the closest player in the viewfinder (fresh data only)
      const seen = now - snap.vfAt < 600 ? [...snap.vf].sort((a, b) => a[3] - b[3])[0] : undefined;
      let push = 1;
      if (seen) {
        const [, hx, vy] = seen;
        snap.dir += hx * (FOV_H / 2) * 0.6;
        snap.pitch = Math.max(-40, Math.min(40, snap.pitch + vy * (FOV_V / 2) * 0.7));
        // close to the middle: stop walking and take the photo
        if (Math.abs(hx) < 0.35) push = 0.25;
        if (
          Math.abs(hx) < aim &&
          Math.abs(vy) < aim &&
          now >= snap.readyAt &&
          Math.random() < 0.6
        ) {
          snap.readyAt = now + 1500;
          send({ a: 'shoot' });
        }
      } else {
        if (now > snap.turnAt) {
          snap.turnAt = now + 1500 + Math.random() * 3000;
          snap.dir += (Math.random() - 0.5) * 160;
        }
        snap.pitch *= 0.9;
      }
      // now and then: use the item (a grenade towards whoever is in view, otherwise anywhere)
      if (snap.item && Math.random() < (seen ? 0.08 : 0.015)) {
        send({ a: 'use', power: Math.round(Math.random() * 100) / 100 });
        snap.item = null;
      }
      const r = (snap.dir * Math.PI) / 180;
      send({
        a: 'pad',
        x: Math.round(Math.cos(r) * push * 100) / 100,
        y: Math.round(Math.sin(r) * push * 100) / 100,
        p: Math.round(snap.pitch),
        b: 0,
      });
      return true;
    }, 250);
  }
  /** The bots have no screen: they work out their viewfinder from the positions (every 2nd tick). */
  function snapshotEvent(e: SnapPlayerEvent) {
    if (e.e !== 'tick' || !snap.map || snap.tickN++ % 2) return;
    const i = snap.order.indexOf(snap.me);
    const row = e.s[i];
    if (!row) return;
    const me = {
      x: row[0],
      y: row[1],
      yaw: row[2],
      pitch: row[3],
      moving: false,
      zoom: row[6] / 10,
    };
    const others = snap.order.flatMap((pid, j) => {
      const r = e.s[j];
      if (j === i || !r || statusOf(r[7]) === 'cloak') return [];
      return [
        {
          pid,
          x: r[0],
          y: r[1],
          yaw: r[2],
          pitch: r[3],
          moving: false,
          scale: statusOf(r[7]) === 'tiny' ? TINY_SCALE : 1,
        },
      ];
    });
    snap.vf = viewRows(snap.map, me, others);
    snap.vfAt = Date.now();
  }

  /**
   * Bombenstimmung: the bot keeps the arena from the view and the ticks (tiles, players, bombs,
   * flames) and asks botPad (games/blast/bot.ts) for its stick and buttons ten times a second.
   */
  const bl = { running: false, key: '', me: -1, state: null as BotState | null, b: 0 };
  function blast(d: BlastPlayerView) {
    if (d.screen !== 'play') {
      bl.state = null;
      return;
    }
    if (d.key !== bl.key || !bl.state) {
      bl.key = d.key;
      bl.state = {
        w: d.w,
        h: d.h,
        tiles: decodeTiles(d.tiles),
        order: d.order,
        rows: [],
        bombs: [],
        flames: [],
      };
    }
    bl.me = d.order.indexOf(d.me);
    if (bl.running) return;
    bl.running = true;
    // a fixed pace: the arena doesn't wait (not scaled by `speed`)
    const h = setInterval(() => {
      if (stopped || !bl.state) {
        clearInterval(h);
        timers.delete(h);
        bl.running = false;
        if (!stopped) send({ a: 'pad', x: 0, y: 0, p: 0, b: 0 });
        return;
      }
      const pad = botPad(bl.state, bl.me);
      // a button is a press: down now, up with the next message
      const b = bl.b ? 0 : pad.b;
      bl.b = b;
      send({ a: 'pad', x: pad.x, y: pad.y, p: 0, b });
    }, 100);
    timers.add(h);
  }
  function blastEvent(e: BlastPlayerEvent) {
    const s = bl.state;
    if (e.e !== 'tick' || !s) return;
    if (e.full) s.tiles = decodeTiles(e.full);
    else for (const [i, c] of e.d) (s.tiles as Uint8Array)[i] = c;
    s.rows = e.p;
    s.bombs = e.b;
    s.flames = e.f;
  }

  // the view data is typed by the game it belongs to
  const GAMES: Record<string, (d: any, audience: boolean) => void> = {
    poker,
    songs,
    whoami,
    draw,
    taboo,
    geo,
    durak,
    bluff,
    quip,
    salad,
    rap,
    mutter,
    karaoke,
    muehle,
    memory,
    bowling,
    snapshot,
    blast,
  };
  const EVENTS: Record<string, (e: any) => void> = { snapshot: snapshotEvent, blast: blastEvent };

  // the games that bring their own bot (GameDef.bot): made on first use, one per game and brain
  const kit: BotKit = { send, later, every, once, pick, list, stopped: () => stopped };
  const ownBots = new Map<string, GameBot | null>();
  const ownBot = (game: string) => {
    if (!ownBots.has(game)) ownBots.set(game, allGames.get(game)?.bot?.(kit) ?? null);
    return ownBots.get(game);
  };

  return {
    onMessage(m) {
      if (stopped) return;
      if (m.t === 'gameEvent') {
        if (EVENTS[m.game]) return EVENTS[m.game](m.data);
        return ownBot(m.game)?.event?.(m.data); // called as a method, so a bot's event keeps its `this`
      }
      if (m.t !== 'view' || m.view.screen !== 'game') return;
      const own = GAMES[m.view.game] ? null : ownBot(m.view.game);
      if (own) return own.view(m.view.data, !!m.view.audience);
      (GAMES[m.view.game] || estimate)(m.view.data, !!m.view.audience);
    },
    stop() {
      stopped = true;
      for (const h of timers) {
        clearTimeout(h);
        clearInterval(h);
      }
      timers.clear();
    },
  };
}
