import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, hostIntro, timerBar } from '/js/common/ui.js';
import { emoteImg } from '/js/common/pixel.js';
import { BlastStage, type Look } from './scene.js';
import { itemCanvas } from './sprites.js';
import type {
  ArenaInfo,
  BlastHostEvent,
  BlastHostView,
  BlastTypes,
  ItemKind,
  TeamInfo,
} from '/shared/games/blast.js';
import type { HostApi } from '/js/common/api.js';
import type { Emote } from '/shared/protocol.js';

type Api = HostApi<BlastTypes>;
type View = BlastHostView;
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/blast/blast.css');

/** how long an emote stays over a head */
const EMOTE_MS = 2600;

/**
 * TV of Bombenstimmung: one arena (wide) with the players beside it, or two arenas (A and B)
 * side by side with their players below; between the rounds the results and who moves up or down.
 */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, BlastHostEvent>(
    root,
    api,
    { intro, play, break: breakScreen },
    { cls: 'blast', reactions: false },
  );
}

export function itemIcon(kind: ItemKind, k = 2): HTMLCanvasElement {
  const c = itemCanvas(kind, k);
  c.className = 'bl-icon';
  return c;
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t } = api;
  // the essentials; the items as a compact table under rule 4
  const items = d.items.length
    ? h(
        'div',
        t('blast.intro.rule4'),
        h(
          'div.bl-intro-items',
          d.items.map((k) =>
            h('span.bl-intro-item', itemIcon(k, 2), h('span', t(`blast.itemShort.${k}`))),
          ),
        ),
      )
    : null;
  const rules = [
    t('blast.intro.rule1'),
    t('blast.intro.rule2'),
    t('blast.intro.rule3'),
    ...(items ? [items] : []),
    ...(d.ghosts ? [t('blast.intro.rule5')] : []),
  ];
  const mode = [t('blast.intro.mode', { rounds: d.rounds })];
  if (d.arenas > 1)
    mode.push(t(d.mix === 'ladder' && !d.teams ? 'blast.intro.two' : 'blast.intro.twoFixed'));
  if (d.final) mode.push(t('blast.intro.final'));
  return hostIntro(root, api, {
    game: 'blast',
    endsAt: d.endsAt,
    music: 'tension',
    rules,
    info: mode.join(' · '),
  });
}

const fmtClock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

// ------------------------------------------------------------------ the round

function play(root: HTMLElement, d: V<'play'>, api: Api) {
  const { t, audio, faceEl } = api;
  audio.playMusic('tension');
  audio.setIntensity(0.3);
  const two = d.arenas.length > 1;
  const clockText = h('span');
  const clock = h('div.bl-clock', api.emojiImg('⏱', 16, 'inline'), ' ', clockText);
  const roundChip = h('div.bl-round');
  const sudden = h('div.bl-sudden.hidden', t('blast.board.sudden'));
  const count = h('div.bl-count.hidden');
  const watching = h('div.bl-watching');
  const arenasBox = h(`div.bl-arenas${two ? '.two' : '.one'}`);
  root.append(
    h(
      `div.bl-play${two ? '.two' : '.one'}`,
      h('div.bl-top', roundChip, clock, sudden),
      arenasBox,
      watching,
      count,
    ),
  );

  const lookOf = (pid: string): Look => {
    const p = api.player(pid);
    return { pid, color: p.color || '#ff4f9a', face: faceEl(p, 14, '', 'idle', { react: false }) };
  };

  interface Ui {
    info: ArenaInfo;
    stage: BlastStage;
    box: HTMLElement;
    roster: HTMLElement;
    banner: HTMLElement;
    labels: HTMLElement;
    head: HTMLElement;
  }
  const ui: Ui[] = d.arenas.map((a) => {
    const stageBox = h('div.bl-stage', { style: { aspectRatio: `${a.w} / ${a.h}` } });
    const banner = h('div.bl-banner.hidden');
    const labels = h('div.bl-labels');
    stageBox.append(labels, banner);
    const roster = h('div.bl-roster');
    const head = h('div.bl-ahead');
    const box = h(`div.bl-arena.theme${a.id}`, two ? head : null, stageBox, roster);
    arenasBox.append(box);
    const stage = new BlastStage(stageBox, {
      w: a.w,
      h: a.h,
      tiles: a.tiles,
      theme: two ? a.id : 0,
      looks: a.order.map(lookOf),
    });
    return { info: a, stage, box, roster, banner, labels, head };
  });

  let cur = d;
  const teamOf = (x: V<'play'>, pid: string): TeamInfo | undefined =>
    x.teams.find((tm) => tm.members.includes(pid));

  const drawArena = (u: Ui, a: ArenaInfo, x: V<'play'>) => {
    u.info = a;
    u.head.textContent = t('blast.board.arena', { name: a.name });
    // the players: still in it first, then by place
    const rows = [...a.order].sort((p, q) => (a.places[p] ?? 0) - (a.places[q] ?? 0));
    clear(u.roster).append(
      ...rows.map((pid) => {
        const p = api.player(pid);
        const place = a.places[pid];
        const tm = teamOf(x, pid);
        const won = a.over && a.winners.includes(pid);
        return h(
          `div.bl-pl${place && !won ? '.out' : ''}${won ? '.won' : ''}`,
          { style: { '--c': p.color, '--tc': tm?.color || 'transparent' } },
          faceEl(p, 26),
          h('div.bl-pname', p.name),
          h('div.bl-pscore', String(x.scores[pid] || 0)),
          place && !won
            ? h('div.bl-pplace', `${place}.`)
            : won
              ? h('div.bl-pplace', api.emojiImg('🏆', 16, 'inline'))
              : null,
        );
      }),
    );
    if (a.over) {
      const other = x.arenas.find((o) => o.id !== a.id && !o.over);
      const names = a.winners.map((p) => api.player(p).name);
      const tm = a.winners.length > 1 ? teamOf(x, a.winners[0]) : undefined;
      const title = !a.winners.length
        ? t('blast.board.nobody')
        : tm && a.winners.every((p) => teamOf(x, p)?.id === tm.id)
          ? t('blast.board.teamWins', { name: tm.name })
          : a.winners.length > 1
            ? t('blast.board.draw')
            : t('blast.board.wins', { name: names[0] });
      clear(u.banner).append(
        h(
          'div.bl-banner-faces',
          a.winners.map((p) => faceEl(api.player(p), 56)),
        ),
        h('div.bl-banner-title', title),
        ...(other ? [h('div.bl-banner-wait', t('blast.board.waiting', { name: other.name }))] : []),
      );
      u.banner.classList.remove('hidden');
    } else u.banner.classList.add('hidden');
  };

  const draw = (x: V<'play'>) => {
    cur = x;
    clear(roundChip).append(
      ...api.iconText(
        x.final
          ? `🏆 ${t('blast.board.final')}`
          : t('blast.board.round', { n: x.round, total: x.rounds }),
      ),
    );
    x.arenas.forEach((a, i) => {
      const u = ui[i];
      if (!u) return;
      drawArena(u, a, x);
      u.stage.ready.then(() => u.stage.setTiles(a.tiles));
    });
    clear(watching).append(
      ...(x.watching.length
        ? [
            h('span.muted', `${t('blast.board.watching')}: `),
            ...x.watching.map((pid) => faceEl(api.player(pid), 20)),
          ]
        : []),
    );
  };
  draw(d);

  let lastSec = -1;
  let suddenShown = false;
  const loop = setInterval(() => {
    const now = api.serverNow();
    const toGo = cur.goAt - now;
    if (toGo > 0) {
      count.classList.remove('hidden', 'go');
      const n = Math.ceil(toGo / 1000);
      if (count.textContent !== String(n)) {
        count.textContent = String(n);
        audio.tick(true);
      }
    } else if (toGo > -700) {
      if (!count.classList.contains('go')) {
        count.textContent = t('blast.board.go');
        count.classList.remove('hidden');
        count.classList.add('go');
        audio.ding();
      }
    } else count.classList.add('hidden');
    const left = cur.endsAt - now;
    clockText.textContent = fmtClock(Math.min(left, cur.endsAt - cur.goAt));
    const s = Math.ceil(left / 1000);
    if (s !== lastSec && s <= 10 && s > 0 && toGo <= 0) audio.tick(s <= 3);
    lastSec = s;
    const inSudden = now >= cur.suddenAt && toGo <= 0 && !cur.arenas.every((a) => a.over);
    sudden.classList.toggle('hidden', !inSudden);
    clock.classList.toggle('hot', inSudden);
    if (inSudden && !suddenShown) {
      suddenShown = true;
      audio.alarm();
      audio.setIntensity(1);
    }
  }, 100);

  /** a text that rises over the stage of arena `a` at tile (x, y) */
  const label = (a: number, x: number, y: number, text: string, cls = '') => {
    const u = ui[a];
    if (!u) return;
    const [rx, ry] = u.stage.rel(x, y);
    const el = h(
      `div.bl-label${cls ? `.${cls}` : ''}`,
      { style: { left: `${rx * 100}%`, top: `${ry * 100}%` } },
      ...api.iconText(text),
    );
    u.labels.append(el);
    setTimeout(() => el.remove(), 1600);
  };

  let boomAt = 0;
  return {
    // emotes pop up over the head of the player (or their ghost) instead of flying through the TV
    onEmote(pid: string, emote: Emote) {
      for (const u of ui) {
        const el = h('div.bl-emote', emoteImg(emote, 48));
        u.labels.append(el);
        if (u.stage.attach(pid, el, EMOTE_MS)) return true;
        el.remove();
      }
      return false;
    },
    update: draw,
    onEvent(e: BlastHostEvent) {
      if (e.e === 'tick') {
        for (const at of e.t) ui[at.a]?.stage.push(at);
        return;
      }
      const u = ui[e.a];
      if (!u) return;
      if (e.e === 'boom') {
        u.stage.boom(e.x, e.y);
        // a chain is one big bang, not ten
        const now = performance.now();
        if (now - boomAt > 70) {
          boomAt = now;
          audio.noise({ t: 0, dur: 0.45, vol: 0.22, hp: 60, lp: 1100 });
          audio.knock();
        }
      } else if (e.e === 'out') {
        u.stage.poof(e.pid);
        const b = u.stage.bombers.find((x) => x.look.pid === e.pid);
        if (b) label(e.a, b.cur[0], b.cur[1], '💀', 'out');
        audio.sad();
      } else if (e.e === 'pickup') {
        u.stage.sparkle(e.x, e.y);
        label(
          e.a,
          e.x,
          e.y,
          e.curse ? api.t(`blast.curse.${e.curse}`) : t(`blast.item.${e.kind}`),
          e.curse ? 'curse' : '',
        );
        audio.coin();
      } else if (e.e === 'pop') {
        const b = u.stage.bombers.find((x) => x.look.pid === e.pid);
        if (b) u.stage.sparkle(b.cur[0], b.cur[1], 0xbfffff);
        audio.pop();
      } else if (e.e === 'gift') {
        u.stage.sparkle(e.x, e.y, 0xd0a0ff);
        label(e.a, e.x, e.y, '🎁');
        audio.blip();
      } else if (e.e === 'chain') {
        label(e.a, u.info.w / 2, u.info.h / 2, t('blast.board.chain', { n: e.n }), 'chain');
        u.stage.shake = 8;
      } else if (e.e === 'sudden') {
        u.box.classList.add('sudden');
      } else if (e.e === 'over') {
        audio.fanfare();
      }
    },
    destroy() {
      clearInterval(loop);
      for (const u of ui) u.stage.destroy();
    },
  };
}

// ------------------------------------------------------------------ between the rounds

function breakScreen(root: HTMLElement, d: V<'break'>, api: Api) {
  const { t, faceEl, audio } = api;
  audio.setIntensity(0.2);
  const bar = timerBar();
  bar.set(d.endsAt);
  const byArena = [0, 1]
    .slice(0, d.arenas)
    .map((a) => d.results.filter((r) => r.arena === a).sort((x, y) => x.place - y.place));
  const table = (rows: typeof d.results, title: string | null) =>
    h(
      'div.panel.bl-results',
      title ? h('div.bl-results-title', title) : null,
      rows.map((r) => {
        const p = api.player(r.pid);
        const move = d.up.includes(r.pid) ? '⬆' : d.down.includes(r.pid) ? '⬇' : '';
        return h(
          `div.bl-res${r.place === 1 ? '.first' : ''}`,
          { style: { '--c': p.color } },
          h('span.bl-res-place', t('blast.break.place', { n: r.place })),
          faceEl(p, 28),
          h('span.bl-res-name', p.name),
          r.kills
            ? h('span.bl-res-kills', ...api.iconText(t('blast.break.kills', { n: r.kills })))
            : h('span'),
          h('span.bl-res-pts', `+${r.pts}`),
          h(`span.bl-res-move${move === '⬆' ? '.up' : move ? '.down' : ''}`, move),
        );
      }),
    );
  const totals = Object.entries(d.totals).sort((a, b) => b[1] - a[1]);
  const board = h(
    'div.panel.bl-totals',
    d.teams.length
      ? d.teams.map((tm) =>
          h(
            'div.bl-tot.team',
            { style: { '--c': tm.color } },
            h('span.bl-tot-name', tm.name),
            h('span.bl-tot-pts', String(tm.score)),
          ),
        )
      : totals
          .slice(0, 16)
          .map(([pid, n], i) =>
            h(
              'div.bl-tot',
              faceEl(api.player(pid), 22),
              h('span.bl-tot-rank', `${i + 1}.`),
              h('span.bl-tot-name', api.player(pid).name),
              h('span.bl-tot-pts', String(n)),
            ),
          ),
  );
  const next =
    d.next === 'final'
      ? h(
          'div.bl-next',
          h('div', ...api.iconText(`🏆 ${t('blast.break.final')}`)),
          h(
            'div.bl-finalists',
            d.finalists.map((pid) => faceEl(api.player(pid), 34)),
          ),
        )
      : h('div.bl-next', d.next === 'end' ? t('blast.break.end') : t('blast.break.next'));
  root.append(
    h(
      'div.bl-break',
      h(
        'h2.bl-break-title',
        d.round >= d.rounds && d.next === 'end'
          ? t('blast.break.end')
          : t('blast.break.title', { n: d.round }),
      ),
      h(
        'div.bl-break-body',
        h(
          'div.bl-break-arenas',
          byArena.map((rows, i) =>
            table(rows, d.arenas > 1 ? t('blast.board.arena', { name: i ? 'B' : 'A' }) : null),
          ),
        ),
        board,
      ),
      next,
      bar.el,
    ),
  );
  audio.chips(3);
  return {
    destroy() {
      bar.stop();
    },
  };
}
