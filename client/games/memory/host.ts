import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, hostIntro, timerBar, teamsBar } from '/js/common/ui.js';
import { memoryBoard } from './board.js';
import type { GamePart } from '/shared/protocol.js';
import type { HostApi } from '/js/common/api.js';
import type { MemoryHostView, MemoryTypes, PlayerScore } from '/shared/games/memory.js';

type Api = HostApi<MemoryTypes>;
/** Fire-and-forget events of the game. */
type Ev = GamePart<MemoryTypes, 'hostEvent'>;
type View = MemoryHostView;
/** The view data of one screen. */
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/memory/memory.css');

/** TV of "Pärchenjagd": the card grid, whose turn it is and the scores. */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, Ev>(
    root,
    api,
    { intro, board },
    {
      cls: 'memory',
      keepOut: '.mm-board',
    },
  );
}

function rules(api: Api, mode: V<'intro'>['mode']) {
  const { t } = api;
  return mode === 'teams'
    ? [
        t('memory.intro.rule1'),
        t('memory.intro.rule2'),
        t('memory.intro.rule3teams'),
        t('memory.intro.rule4teams'),
      ]
    : [t('memory.intro.rule1'), t('memory.intro.rule2'), t('memory.intro.rule3ffa')];
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const r = hostIntro(root, api, {
    game: 'memory',
    endsAt: d.endsAt,
    rules: rules(api, d.mode),
    info: api.t('memory.intro.info', { pairs: d.pairs, time: d.turnTime }),
  });
  if (d.mode === 'teams') root.querySelector('.g-intro')?.append(teamsBar(api, d.teams));
  return r;
}

/** Free-for-all scoreboard: every player's face with their pairs. */
function playersBar(api: Api, players: PlayerScore[], active: string | null) {
  return h(
    'div.g-teams.mm-players',
    players.map((p) => {
      const pl = api.player(p.pid);
      return h(
        `div.g-team${p.pid === active ? '.active' : ''}`,
        { style: { '--team': pl.color } },
        api.faceEl(pl, 26),
        h('div.tname', pl.name),
        h('div.tscore', String(p.score)),
      );
    }),
  );
}

function board(root: HTMLElement, d: V<'board'>, api: Api) {
  const { t, audio } = api;
  audio.stopMusic();
  const bar = timerBar({
    onSecond: (s) => {
      if (s <= 5 && s > 0) audio.tick(s <= 2);
    },
  });
  const top = h('div.mm-top');
  const banner = h('div.mm-banner');
  const grid = memoryBoard(api, d.cards.length, { size: 64 });
  root.append(top, banner, bar.el, h('div.mm-board-wrap', grid.el));
  let lastTurn = '';
  let missing = false;
  function draw(x: V<'board'>) {
    clear(top).append(
      x.mode === 'teams'
        ? teamsBar(api, x.teams, { active: x.turnTeam })
        : playersBar(api, x.players, x.turnPid),
    );
    grid.update(x.cards, x.teams);
    bar.set(x.endsAt || null);
    const team = x.teams.find((tm) => tm.id === x.turnTeam);
    const who =
      x.mode === 'teams'
        ? t('memory.turnTeam', { team: team?.name || '' })
        : x.turnPid
          ? t('memory.turn', { name: api.player(x.turnPid).name })
          : '';
    const turn = `${x.turnPid}|${x.turnTeam}`;
    clear(banner);
    banner.style.color =
      (x.mode === 'teams' ? team?.color : x.turnPid ? api.player(x.turnPid).color : '') || '';
    if (x.done) banner.append(h('span.mm-done', t('memory.allFound')));
    else if (missing) banner.append(h('span.mm-miss', t('memory.miss')));
    else {
      if (x.mode === 'ffa' && x.turnPid) banner.append(api.faceEl(api.player(x.turnPid), 36));
      banner.append(h(`span${turn !== lastTurn ? '.pop-in' : ''}`, who));
      if (x.streak >= 2) banner.append(h('span.mm-streak', t('memory.streak', { n: x.streak })));
    }
    lastTurn = turn;
  }
  draw(d);
  return {
    update(x: V<'board'>) {
      // the miss banner stays until the cards are turned back (= the next turn starts)
      if (missing && `${x.turnPid}|${x.turnTeam}` !== lastTurn) missing = false;
      if (missing && x.cards.every((c) => c.state !== 'up')) missing = false;
      draw(x);
    },
    onEvent(e: Ev) {
      if (e.e === 'flip') audio.flip();
      else if (e.e === 'match') audio.coin();
      // a wrong pair is part of the game: no sound – only letting the time run out is sad
      else if (e.e === 'miss') missing = true;
      else if (e.e === 'timeout') audio.sad();
      else if (e.e === 'turn') audio.blip();
      else if (e.e === 'done') audio.fanfare();
    },
    destroy: () => bar.stop(),
  };
}
