import { h, sleep } from '../common/dom.js';
import { HEAD_Y, wearClownHat } from '../common/pixel.js';
import type { HostApi } from '../common/api.js';
import type { HostScreen } from './main.js';
import type { HostView } from '/shared/protocol.js';

const CONFETTI = ['#ff4f9a', '#ffd23f', '#3ee0d0', '#6fdc4a', '#4a8cff', '#b36bff'];

function confetti(n = 90) {
  for (let i = 0; i < n; i++) {
    const c = h('div.confetti', {
      style: {
        left: `${Math.random() * 100}vw`,
        background: CONFETTI[i % CONFETTI.length],
        '--d': `${2.2 + Math.random() * 2.5}s`,
        '--dx': `${(Math.random() - 0.5) * 30}vw`,
        animationDelay: `${Math.random() * 1.2}s`,
      },
    });
    c.addEventListener('animationend', () => c.remove());
    document.body.append(c);
  }
}

/**
 * Podium with poses (happy / proud / disappointed / sad), a crown dropping onto the winner and
 * hats a game hands out (the Dummkopf's clown hat).
 */
export function mountPodium(
  el: HTMLElement,
  api: HostApi,
  view: Extract<HostView, { screen: 'podium' }>,
): HostScreen {
  const { t, audio, avatarEl, crownEl } = api;
  el.classList.add('podium-screen');
  const winnerText = h('div.winner-text');
  const podium = h('div.podium');
  el.append(h('h1', t('podium.title')), winnerText, podium);

  const ranking = view.ranking;
  const huge = ranking.length > 7;
  const onPodium = huge ? ranking.slice(0, 5) : ranking;
  const below = huge ? ranking.slice(5) : [];
  const many = onPodium.length > 5;
  // order on the podium: 4th.. | 2nd | 1st | 3rd | 5th..
  const top = onPodium.slice(0, 3);
  const rest = onPodium.slice(3);
  const order = [];
  if (top[1]) order.push(top[1]);
  if (top[0]) order.push(top[0]);
  if (top[2]) order.push(top[2]);
  rest.forEach((r, i) => (i % 2 ? order.push(r) : order.unshift(r)));

  const slots = new Map();
  for (const r of order) {
    const p = api.player(r.id);
    const scale = r.rank === 1 ? 6 : many ? 3 : 4;
    const av = avatarEl(p, { pose: r.pose, scale, name: true });
    const blockCls = r.rank <= 3 ? `r${r.rank}` : 'rx';
    // everything beyond the first three slots is narrow (ties can put several players on rank 3)
    const slot = h(
      `div.podium-slot${rest.includes(r) ? '.small' : ''}`,
      av,
      h('div.score', r.label || api.points(r.score)),
      h(`div.podium-block.${blockCls}`, String(r.rank)),
    );
    slots.set(r, { slot, av, scale });
    podium.append(slot);
  }
  if (below.length) {
    const strip = h('div.podium-rest');
    for (const r of below) {
      const av = avatarEl(api.player(r.id), { pose: r.pose, scale: 2, name: true });
      const slot = h(
        'div.podium-slot.rest-slot',
        av,
        h('div.score', `${r.rank}. · ${r.label || api.points(r.score)}`),
      );
      slots.set(r, { slot, av, scale: 2 });
      strip.append(slot);
    }
    el.append(strip);
  }

  /** shows a slot – and drops the hat its player gets (once) */
  const reveal1 = (r: (typeof ranking)[number]) => {
    const s = slots.get(r);
    s.slot.classList.add('show');
    if (r.hat === 'clown' && !s.hat) s.hat = wearClownHat(s.av, s.scale);
  };

  let alive = true;
  (async () => {
    audio.fadeOutMusic(0.4);
    // reveal from last to first
    const reveal = [...ranking].reverse();
    for (const r of reveal) {
      if (!alive) return;
      if (r.rank === 1) break;
      reveal1(r);
      audio.blip();
      await sleep(ranking.length > 6 ? 280 : 700);
    }
    if (!alive) return;
    if (view.noWinner) {
      // nobody won (e.g. nobody scored): no crown, no fanfare
      for (const r of ranking) reveal1(r);
      winnerText.textContent = t('podium.noWinner');
      winnerText.classList.add('pop-in');
      audio.sad?.();
      return;
    }
    audio.drumroll(1.8);
    await sleep(1900);
    if (!alive) return;
    const winners = ranking.filter((r) => r.rank === 1);
    for (const w of winners) reveal1(w);
    const bestTeam = view.teams?.length ? [...view.teams].sort((a, b) => b.score - a.score) : null;
    if (bestTeam && bestTeam[0].score !== bestTeam[1]?.score) {
      winnerText.textContent = t('podium.teamWins', { name: bestTeam[0].name });
      winnerText.style.color = bestTeam[0].color;
    } else {
      winnerText.textContent =
        winners.length > 1
          ? t('podium.tie')
          : t('podium.winner', { name: api.player(winners[0].id).name });
    }
    winnerText.classList.add('pop-in');
    await sleep(500);
    if (!alive) return;
    audio.fanfare();
    for (const w of winners) {
      const { av, scale } = slots.get(w);
      const body = av.querySelector('.avatar-body');
      const crown = crownEl(scale);
      // the crown is 10px tall (incl. outline); let it overlap the head by 3px
      crown.style.top = `${(HEAD_Y - 8) * scale}px`;
      body.append(crown);
      for (let i = 0; i < 6; i++) {
        body.append(
          h('div.sparkle', {
            style: {
              left: `${Math.random() * 100}%`,
              top: `${-10 + Math.random() * 60}%`,
              '--sz': `${scale * 2}px`,
              animationDelay: `${Math.random()}s`,
            },
          }),
        );
      }
    }
    confetti();
    await sleep(2600);
    if (alive) audio.playMusic('victory');
  })();

  return {
    destroy() {
      alive = false;
      document.querySelectorAll('.confetti').forEach((c) => c.remove());
    },
  };
}

/** Stats & achievements after a game. */
export function mountStats(
  el: HTMLElement,
  api: HostApi,
  view: Extract<HostView, { screen: 'stats' }>,
): HostScreen {
  const { t, emojiImg, gameIcon, faceEl, audio } = api;
  el.classList.add('stats-screen');
  const grid = h(`div.stats-grid${view.cards.length > 4 ? '.many' : ''}`);
  el.append(
    h('h1', t('statsScreen.title')),
    grid,
    h(
      'div.stats-actions',
      h(
        'button.btn.big.yellow',
        {
          onclick: () => {
            audio.blip();
            api.send({ t: 'again' });
          },
        },
        emojiImg('🔁', 28),
        t('statsScreen.again'),
      ),
      h(
        'button.btn.big.ghost',
        {
          onclick: () => {
            audio.blip();
            api.send({ t: 'lobby' });
          },
        },
        t('statsScreen.lobby'),
      ),
    ),
  );

  view.cards.forEach((c, i) => {
    const p = api.player(c.id);
    const lines = h('div.lines');
    let lastGame: string | null = null;
    for (const l of c.stats) {
      if (l.game && l.game !== lastGame) {
        lastGame = l.game;
        lines.append(
          h(
            'div',
            { style: { gridColumn: '1 / -1', color: 'var(--cyan)', marginTop: '.5vh' } },
            l.gameId ? gameIcon(l.gameId, 20, l.icon) : emojiImg(l.icon || '', 20),
            ` ${l.game}`,
          ),
        );
      }
      lines.append(h('div', l.label), h('div.v', api.fmt(l.value)));
    }
    const earned = h(
      'div.earned',
      h('h4', c.earned.length ? t('statsScreen.newAch') : t('statsScreen.noAch')),
    );
    for (const a of c.earned) {
      earned.append(
        h(
          'div.ach',
          emojiImg(a.icon, 30),
          h(
            'div.grow',
            h('div.ach-name', a.name, (a.count ?? 0) > 1 ? ` ×${a.count}` : ''),
            h('div.ach-desc', a.desc),
          ),
          a.first ? h('span.badge-new', t('statsScreen.new')) : null,
        ),
      );
    }
    grid.append(
      h(
        'div.panel.stat-card.slide-up',
        { style: { animationDelay: `${i * 0.12}s` } },
        h(
          'div.head',
          h('div.rank', `#${c.rank}`),
          faceEl(p, 48),
          h('div.name', p.name),
          h('div.pts', c.label || api.points(c.score)),
          c.gold ? h('div.gold', emojiImg('🪙', 22), `+${c.gold}`) : null,
        ),
        lines,
        earned,
      ),
    );
  });
  return {};
}
