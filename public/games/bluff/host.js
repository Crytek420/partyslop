import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, hostIntro, timerBar, doneFaces, standingsBoard } from '/js/common/ui.js';

useCss('/games/bluff/bluff.css');

const LETTERS = 'ABCDEFGHIJKLMNOP';

/** TV of "Lügenbaron". */
export function mount(root, api) {
  return screenRouter(root, api, { intro, write, vote, reveal, scores }, { cls: 'bluff', onDestroy: () => api.audio.setIntensity(0) });
}

function intro(root, d, api) {
  const { t } = api;
  return hostIntro(root, api, {
    game: 'bluff',
    icon: '🤥',
    endsAt: d.endsAt,
    rules: [t('bluff.intro.rule1'), t('bluff.intro.rule2'), t('bluff.intro.rule3', { truth: d.points.truth }), t('bluff.intro.rule4', { fooled: d.points.fooled })],
    info: t('bluff.intro.info', { rounds: d.rounds }),
  });
}

function header(api, d, label) {
  const { t, emojiImg } = api;
  return h('div.g-header',
    h('div.chip.round', t('common.round', { n: d.round, total: d.rounds })),
    d.mult > 1 ? h('div.chip.bl-double.blink', emojiImg('✨', 22), t('bluff.double')) : null,
    h('div.chip', label));
}

function qSize(text) {
  const n = text.length;
  return n < 60 ? '2.1rem' : n < 100 ? '1.8rem' : '1.5rem';
}

function timed(api, d) {
  const bar = timerBar({ label: true, onSecond: (s) => { if (s <= 5 && s > 0) api.audio.tick(s <= 3); } });
  bar.set(d.endsAt);
  return bar;
}

// -------------------------------------------------------------------- write

function write(root, d, api) {
  const { t, audio } = api;
  audio.playMusic('thinking');
  audio.setIntensity(0.2);
  const bar = timed(api, d);
  const count = h('div.muted.bl-count');
  const faces = h('div');
  root.append(
    header(api, d, t('bluff.writeNow')),
    h('div.g-center',
      h('div.panel.bl-q', h('div.g-big-text', { style: { fontSize: qSize(d.q) } }, d.q)),
      h('div.bl-hint.blink', '🤥 ', t('bluff.writeNow'))),
    bar.el,
    h('div.bl-foot', faces, count));
  const draw = (x) => {
    clear(faces).append(doneFaces(api, x.players, new Set(x.done)));
    count.textContent = t('bluff.lies', { n: x.done.length, total: x.players.length });
  };
  draw(d);
  return {
    update: draw,
    onEvent(e) { if (e.e === 'done') audio.submit(); },
    destroy: () => bar.stop(),
  };
}

// --------------------------------------------------------------------- vote

function vote(root, d, api) {
  const { t, audio, emojiImg } = api;
  audio.setIntensity(0.5);
  const bar = timed(api, d);
  const grid = h('div.bl-options');
  const count = h('div.muted.bl-count');
  const faces = h('div');
  root.append(
    header(api, d, t('bluff.voteNow')),
    h('div.bl-q-small', d.q),
    grid,
    bar.el,
    h('div.bl-foot', faces, count));
  const draw = (x) => {
    clear(grid);
    const visible = x.options.filter((o) => !o.censored);
    grid.classList.toggle('many', visible.length > 6);
    x.options.forEach((o, i) => {
      if (o.censored) return;
      grid.append(h('div.panel.bl-option.slide-up', { style: { animationDelay: `${i * 0.08}s` } },
        h('div.bl-letter', LETTERS[i]),
        h('div.bl-text', o.text),
        // the host (not the phones) may censor an inappropriate answer
        h('button.btn.ghost.small.bl-censor', { title: t('bluff.censor'), onclick: () => api.game({ a: 'censor', id: o.id }) }, emojiImg('🚫', 16))));
    });
    clear(faces).append(doneFaces(api, x.players, new Set(x.done)));
    count.textContent = `${t('bluff.votes', { n: x.done.length, total: x.players.length })}${x.audience ? ` · ${t('bluff.audienceVotes', { n: x.audience })}` : ''}`;
  };
  draw(d);
  return {
    update: draw,
    onEvent(e) { if (e.e === 'done') audio.submit(); },
    destroy: () => bar.stop(),
  };
}

// ------------------------------------------------------------------- reveal

function reveal(root, d, api) {
  const { t, audio, faceEl, emojiImg } = api;
  audio.setIntensity(0);
  audio.fadeOutMusic(0.5);
  const stage = h('div.bl-stage');
  const done = h('div.bl-done');
  root.append(h('div.bl-q-small', d.q), stage, done);
  const timers = [];
  const later = (ms, fn) => timers.push(setTimeout(fn, ms));
  const STEP = 3600;

  d.reveal.forEach((o, i) => {
    later(600 + i * STEP, () => {
      clear(stage);
      const voters = h('div.bl-voters');
      const stamp = h('div.bl-stamp');
      const card = h(`div.panel.bl-reveal-card.pop-in${o.truth ? '.truth' : ''}`,
        h('div.bl-text.big', o.text),
        h('div.bl-fell', o.voters.length || o.audience ? t('bluff.fellFor') : (o.truth ? '' : t('bluff.nobodyFell'))),
        voters,
        stamp);
      stage.append(card);
      audio.flip?.();
      o.voters.forEach((pid, k) => later(500 + k * 220, () => {
        voters.append(h('div.bl-voter.pop-in', faceEl(api.player(pid), 48), h('div.n', api.player(pid).name)));
        audio.blip();
      }));
      if (o.audience) later(500 + o.voters.length * 220, () => voters.append(h('div.bl-voter.aud.pop-in', emojiImg('👀', 40), h('div.n', `${o.audience}× ${t('common.audience')}`))));
      later(1700, () => {
        if (o.truth) {
          stamp.append(h('div.bl-stamp-truth.pop-in', t('bluff.truth')));
          audio.ding();
        } else {
          stamp.append(h('div.bl-stamp-lie.pop-in', t('bluff.lieOf'), ...o.authors.map((pid) => h('span.bl-author', faceEl(api.player(pid), 40), api.player(pid).name)),
            o.voters.length ? h('span.bl-pts', `+${o.points * o.voters.filter((v) => !o.authors.includes(v)).length}`) : null));
          if (o.voters.length) audio.coin(); else audio.knock?.();
        }
      });
    });
  });
  later(600 + d.reveal.length * STEP, () => {
    if (d.info) done.append(h('div.panel.bl-info.slide-up', emojiImg('💡', 28), h('span', d.info)));
  });
  return { destroy: () => timers.forEach(clearTimeout) };
}

// ------------------------------------------------------------------- scores

function scores(root, d, api) {
  const { t } = api;
  root.append(standingsBoard(api, d.standings, { title: t(d.last ? 'common.finalStandings' : 'common.standings') }));
  return {};
}
