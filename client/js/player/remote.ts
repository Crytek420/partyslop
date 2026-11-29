import { h, clear, append } from '../common/dom.js';
import { t } from '../common/i18n.js';
import { emojiImg } from '../common/pixel.js';
import { settingsForm, initialValues, settingsValid } from '../common/settings.js';
import { confirmBtn } from '../common/ui.js';
import type { HostToServer, PlayerRoomMsg, PlayerToServer, SchemaField, Settings, SettingsMsg } from '/shared/protocol.js';

/** What the remote can send to the TV: host commands plus the sound toggles. */
type RemoteCmd = Extract<PlayerToServer, { t: 'vip' }>['cmd'];

export interface Remote {
  open(): void;
  close(): void;
  /** a room message arrived */
  onRoom(): void;
  onSettings(m: SettingsMsg): void;
  /** the link to a prefilled GitHub issue arrived */
  onReport(url: string): void;
}

/**
 * VIP remote control: a VIP profile can run the evening from their phone (pick a game, change
 * settings, start, skip, abort, toggle the TV's sound) – handy when the TV browser has no mouse.
 */
export function createRemote({ send, room }: { send: (m: PlayerToServer) => void; room: () => PlayerRoomMsg | null }): Remote {
  const vip = (cmd: RemoteCmd | HostToServer) => send({ t: 'vip', cmd });
  const schemas: Record<string, SchemaField[]> = {};
  const values: Record<string, Settings> = {};
  let sheet: HTMLElement | null = null;
  let body: HTMLElement = h('div');
  let lastPhase: string | null = null;
  let lastGame: string | null = null;
  /** the report link (shown until the next screen change) */
  const reportBox = h('div.remote-report');

  function close() {
    sheet?.remove();
    sheet = null;
  }

  function open() {
    body = h('div.sheet-body.remote');
    const bg = h('div.sheet-bg', { onclick: (e) => { if (e.target === bg) close(); } },
      h('div.panel.sheet', h('button.btn.ghost.small.sheet-close', { onclick: close }, '✕'), body));
    sheet = bg;
    document.body.append(bg);
    lastPhase = null;
    render();
  }

  function render() {
    const r = room();
    if (!sheet || !r?.vip) return;
    const remote = r.vip;
    const keepScroll = body.scrollTop;
    lastPhase = r.phase;
    lastGame = r.selectedGame;
    clear(body).append(h('h2', emojiImg('⭐', 22), ` ${t('remote.title')}`));
    const sound = h('div.row.wrap',
      h('button.btn.small.ghost', { onclick: () => vip({ t: 'music' }) }, emojiImg('🎵', 18), t('remote.music')),
      h('button.btn.small.ghost', { onclick: () => vip({ t: 'sfx' }) }, emojiImg('🔊', 18), t('remote.sfx')));

    if (r.phase === 'lobby') {
      const games = h('div.remote-games');
      for (const g of remote.games) {
        games.append(h(`button.card.remote-game${g.id === r.selectedGame ? '.selected' : ''}`, {
          onclick: () => vip({ t: 'select', gameId: g.id }),
        }, emojiImg(g.icon, 28), h('span', g.name)));
      }
      const gid = r.selectedGame;
      const form = h('div.settings');
      const startBtn = h('button.btn.block.yellow', {
        onclick: () => vip({ t: 'start', gameId: gid, settings: values[gid] }),
      }, emojiImg('▶️', 20), t('lobby.start'));
      const refresh = () => { startBtn.disabled = !settingsValid(schemas[gid], values[gid]); };
      if (schemas[gid]) settingsForm(form, gid, schemas[gid], values[gid], { onChange: refresh });
      else {
        form.append(h('div.muted.blink', t('common.loading')));
        vip({ t: 'settings', gameId: gid });
      }
      refresh();
      const teams = r.teams;
      const teamTools = teams?.enabled ? h('div.row.wrap',
        h('button.btn.small.ghost', { onclick: () => vip({ t: 'teamCount', n: teams.count - 1 }), disabled: teams.count <= teams.min }, '−'),
        h('span', t('lobby.teamCount', { n: teams.count })),
        h('button.btn.small.ghost', { onclick: () => vip({ t: 'teamCount', n: teams.count + 1 }), disabled: teams.count >= teams.max }, '+'),
        h('button.btn.small.ghost', { onclick: () => vip({ t: 'shuffleTeams' }) }, emojiImg('🎲', 18), t('lobby.shuffleTeams'))) : null;
      // append() skips the missing parts (the DOM's own append would print "null")
      append(body, [
        h('div.remote-code', h('span.muted', t('lobby.code')), h('b', remote.code),
          h('button.btn.small.ghost', { onclick: () => vip({ t: 'newCode' }) }, t('lobby.newCode'))),
        h('h3', t('lobby.chooseGame')), games, teamTools,
        h('h3', t('lobby.settings')), form, startBtn,
        confirmBtn('btn.block.red', t('lobby.close'), () => vip({ t: 'closeLobby' }))]);
    } else if (r.phase === 'game') {
      body.append(
        h('button.btn.block.cyan', { onclick: () => vip({ t: 'next' }) }, t('game.skip')),
        confirmBtn('btn.block.red', t('game.abort'), () => vip({ t: 'abort' })));
      // bad question? report what is on screen right now as a GitHub issue
      if (remote.canReport) {
        clear(reportBox);
        body.append(h('h3', t('remote.report')), h('div.muted', t('remote.reportHint')),
          h('button.btn.block.ghost', { onclick: () => { clear(reportBox).append(h('div.muted.blink', t('common.loading'))); vip({ t: 'report' }); } }, emojiImg('🚩', 18), t('remote.reportBtn')),
          reportBox);
      }
    } else {
      append(body, [
        h('button.btn.block.cyan', { onclick: () => vip({ t: 'next' }) }, t('common.next')),
        remote.canAgain ? h('button.btn.block.yellow', { onclick: () => vip({ t: 'again' }) }, t('statsScreen.again')) : null,
        h('button.btn.block.ghost', { onclick: () => vip({ t: 'lobby' }) }, t('statsScreen.lobby'))]);
    }
    body.append(h('h3', t('remote.sound')), sound);
    requestAnimationFrame(() => { body.scrollTop = keepScroll; });
  }

  return {
    open,
    close,
    /** room message arrived */
    onRoom() {
      const r = room();
      if (!sheet) return;
      if (!r?.vip) return close();
      if (r.phase !== lastPhase || r.selectedGame !== lastGame || r.phase === 'lobby') render();
    },
    onReport(url: string) {
      if (!sheet) return;
      clear(reportBox).append(
        h('div.muted', t('remote.reportReady')),
        h('a.btn.block.yellow', { href: url, target: '_blank', rel: 'noopener' }, emojiImg('🐙', 18), t('remote.reportOpen')));
    },
    onSettings(m: SettingsMsg) {
      schemas[m.gameId] = m.schema;
      values[m.gameId] = values[m.gameId] || initialValues(m.schema, m.values);
      if (room()?.selectedGame === m.gameId) render();
    },
  };
}
