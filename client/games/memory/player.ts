import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, playerIntro, playerMessage } from '/js/common/ui.js';
import { landscapeOnly } from '/js/common/landscape.js';
import { memoryBoard } from './board.js';
import type { GamePart } from '/shared/protocol.js';
import type { PlayerApi } from '/js/common/api.js';
import type { MemoryPlayerView, MemoryTypes } from '/shared/games/memory.js';

type Api = PlayerApi<MemoryTypes>;
/** Fire-and-forget events of the game. */
type Ev = GamePart<MemoryTypes, 'playerEvent'>;
type View = MemoryPlayerView;
/** The view data of one screen. */
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/memory/memory.css');

/** Phone of "Pärchenjagd": the same card grid as the TV (sideways only) – tap a card to flip it when it's your turn. */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, Ev>(
    root,
    api,
    { intro, board },
    { fallback: (r) => playerMessage(r, api.t('common.getReady')) },
  );
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t } = api;
  const rules =
    d.mode === 'teams'
      ? [t('memory.intro.rule1'), t('memory.intro.rule3teams'), t('memory.intro.rule4teams')]
      : [t('memory.intro.rule1'), t('memory.intro.rule2'), t('memory.intro.rule3ffa')];
  const r = playerIntro(root, api, { game: 'memory', rules, landscape: true });
  const tm = d.teams.find((x) => x.id === d.myTeam);
  if (tm)
    root
      .querySelector('.p-center')
      ?.prepend(h('span.team-chip', { style: { '--team': tm.color } }, tm.name));
  return r;
}

function board(root: HTMLElement, d: V<'board'>, api: Api) {
  const { t, vibrate } = api;
  const status = h('div.mmp-status');
  const teamChip = h('span.mmp-team');
  const pairs = h('span.mmp-pairs');
  // the same grid as on the TV – played sideways, there is no portrait layout
  const grid = memoryBoard(api, d.cards.length, {
    size: 32,
    onFlip: (i) => {
      vibrate(15);
      api.send({ a: 'flip', i });
    },
  });
  root.append(
    h(
      'div.g-col.mmp',
      h('div.g-top.mmp-top', teamChip, status, pairs),
      h('div.mm-board-wrap', grid.el),
    ),
  );
  const release = landscapeOnly(root);
  function draw(x: V<'board'>) {
    grid.update(x.cards, x.teams);
    grid.setActive(x.myTurn);
    // 📳 the turn passes on at endsAt (a new one after every flip): buzz shortly before
    api.attention(
      x.myTurn && x.endsAt && !x.done ? { key: `${x.key}:${x.endsAt}`, endsAt: x.endsAt } : null,
    );
    const me = api.me();
    const mine = x.players.find((p) => p.pid === me?.id)?.score || 0;
    const myTeam = x.teams.find((tm) => tm.id === x.myTeam);
    clear(teamChip).append(
      myTeam
        ? h(
            'span.team-chip',
            { style: { '--team': myTeam.color } },
            `${myTeam.name}: ${myTeam.score}`,
          )
        : '',
    );
    pairs.textContent = t('memory.player.pairs', { n: mine });
    const turnTeam = x.teams.find((tm) => tm.id === x.turnTeam);
    let text: string;
    if (x.done) text = t('memory.allFound');
    else if (x.myTurn)
      text = x.mode === 'teams' ? t('memory.player.teamTurn') : t('memory.player.yourTurn');
    else if (x.mode === 'teams') text = t('memory.player.waitTeam', { team: turnTeam?.name || '' });
    else text = x.turnPid ? t('memory.player.wait', { name: api.player(x.turnPid).name }) : '';
    status.textContent = text;
    status.classList.toggle('on', x.myTurn);
    status.style.color = x.mode === 'teams' ? turnTeam?.color || '' : '';
  }
  draw(d);
  return {
    update: draw,
    onEvent(e: Ev) {
      if (e.e === 'yourTurn') vibrate([60, 40, 60]);
    },
    destroy: release,
  };
}
