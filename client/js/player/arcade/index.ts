/**
 * Arcade (🕹️ in the header): single-player minigames for waiting times – between games or while
 * the others take their time. They run entirely on the phone; the server keeps the best score per
 * profile (shown in the profile) and hands out the hidden achievements.
 */
import { h, clear } from '../../common/dom.js';
import { t, fmt } from '../../common/i18n.js';
import { emojiImg } from '../../common/pixel.js';
import { runGame, type ArcadeHooks, type MiniGame, type Stage } from './engine.js';
import { hoops } from './hoops.js';
import { jump } from './jump.js';
import { chickens } from './chickens.js';
import type { ApiCall } from '../../common/api.js';
import type { AchievementInfo, ArcadeGameId, ArcadeScoreResult } from '/shared/protocol.js';

const GAMES: { id: ArcadeGameId; icon: string; make: (hooks: ArcadeHooks) => MiniGame }[] = [
  { id: 'hoops', icon: '🏀', make: hoops },
  { id: 'jump', icon: '🐸', make: jump },
  { id: 'chickens', icon: '🐔', make: chickens },
];

export interface Arcade {
  open(): void;
  close(): void;
  isOpen(): boolean;
  /** the party needs this player (a new screen in the game): show the way back */
  nudge(): void;
}

export function createArcade({
  call,
  onAchievement,
  vibrate,
}: {
  call: ApiCall;
  onAchievement: (ach: AchievementInfo) => void;
  vibrate: (p: number | number[]) => void;
}): Arcade {
  let root: HTMLElement | null = null;
  let stage: Stage | null = null;
  let best: Partial<Record<ArcadeGameId, number>> = {};

  function close() {
    stage?.destroy();
    stage = null;
    root?.remove();
    root = null;
  }

  function open() {
    if (root) return;
    root = h('div.arcade');
    document.body.append(root);
    showMenu();
    call('GET', '/api/arcade').then((r) => {
      if (!r.ok) return;
      best = r.best || {};
      if (root && !stage) showMenu();
    });
  }

  function topBar(...center: Node[]) {
    return h(
      'div.arcade-bar',
      ...center,
      h('button.btn.ghost.small', { onclick: close, 'aria-label': t('common.close') }, '✕'),
    );
  }

  function showMenu() {
    if (!root) return;
    stage?.destroy();
    stage = null;
    const list = h('div.arcade-list');
    for (const g of GAMES) {
      list.append(
        h(
          'button.card.arcade-game',
          { onclick: () => play(g) },
          emojiImg(g.icon, 40),
          h(
            'div.grow',
            h('div.arcade-gname', t(`arcade.${g.id}.name`)),
            h('div.muted', t(`arcade.${g.id}.tagline`)),
            best[g.id]
              ? h(
                  'div.arcade-best',
                  emojiImg('🏆', 14),
                  ` ${t('arcade.record', { n: fmt(best[g.id]) })}`,
                )
              : null,
          ),
        ),
      );
    }
    clear(root).append(
      topBar(h('h2.grow', emojiImg('🕹️', 22), ` ${t('arcade.name')}`)),
      h('div.arcade-menu', h('div.muted', t('arcade.hint')), list),
      nudgeBar(),
    );
  }

  function play(g: (typeof GAMES)[number]) {
    if (!root) return;
    const scoreEl = h('div.arcade-score', '0');
    const bestEl = h('div.arcade-rec');
    const showBest = () => {
      bestEl.textContent = t('arcade.record', { n: fmt(best[g.id] || 0) });
    };
    showBest();
    const hooks: ArcadeHooks = {
      best: () => best[g.id] || 0,
      vibrate,
      report(score) {
        if (score > (best[g.id] || 0)) {
          best[g.id] = score;
          showBest();
        }
        call('POST', '/api/arcade/score', { game: g.id, score }).then((r) => {
          if (!r.ok) return;
          const res = r as unknown as ArcadeScoreResult;
          if (res.ach) onAchievement(res.ach);
        });
      },
    };
    stage?.destroy();
    stage = runGame(g.make(hooks), (n) => {
      scoreEl.textContent = fmt(n);
    });
    clear(root).append(
      h(
        'div.arcade-bar',
        h('button.btn.ghost.small', { onclick: showMenu, 'aria-label': t('common.back') }, '◀'),
        h('div.grow.arcade-title', emojiImg(g.icon, 18), ` ${t(`arcade.${g.id}.name`)}`),
        h('div.arcade-scores', scoreEl, bestEl),
        h('button.btn.ghost.small', { onclick: close, 'aria-label': t('common.close') }, '✕'),
      ),
      stage.el,
      nudgeBar(),
    );
  }

  let nudged = false;
  function nudgeBar() {
    return h(
      `button.btn.block.yellow.arcade-nudge${nudged ? '' : '.hidden'}`,
      { onclick: close },
      emojiImg('🎉', 18),
      ` ${t('arcade.gameWaiting')} ${t('arcade.toGame')} ▶`,
    );
  }

  return {
    open() {
      nudged = false;
      open();
    },
    close,
    isOpen: () => !!root,
    nudge() {
      if (!root || nudged) return;
      nudged = true;
      root.querySelector('.arcade-nudge')?.classList.remove('hidden');
      vibrate([100, 60, 100]);
    },
  };
}
