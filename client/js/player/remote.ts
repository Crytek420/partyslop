import { h, clear, append } from '../common/dom.js';
import { t } from '../common/i18n.js';
import { emojiImg, gameIcon } from '../common/pixel.js';
import { settingsForm, initialValues, settingsValid } from '../common/settings.js';
import { confirmBtn, betaBadge } from '../common/ui.js';
import type { HostToServer, PlayerRoomMsg, PlayerToServer, SchemaField, Settings, SettingsMsg } from '/shared/protocol.js';

/** What the remote can send to the TV: host commands plus the sound toggles. */
type RemoteCmd = Extract<PlayerToServer, { t: 'vip' }>['cmd'];

export interface Remote {
  open(): void;
  close(): void;
  /** a room message arrived */
  onRoom(): void;
  onSettings(m: SettingsMsg): void;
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
  let lastPaused = false;
  /** the lobby's SFW mode the cached settings belong to (18+ sets come and go) */
  let lastSfw: boolean | null = null;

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
    lastPaused = r.paused;
    clear(body).append(h('h2', emojiImg('⭐', 22), ` ${t('remote.title')}`));
    const sound = h('div.row.wrap',
      h('button.btn.small.ghost', { onclick: () => vip({ t: 'music' }) }, emojiImg('🎵', 18), t('remote.music')),
      h('button.btn.small.ghost', { onclick: () => vip({ t: 'sfx' }) }, emojiImg('🔊', 18), t('remote.sfx')));

    if (r.phase === 'lobby') {
      const games = h('div.remote-games');
      for (const g of remote.games) {
        // no content in this language yet: greyed out (the TV explains it when picked)
        games.append(h(`button.card.remote-game${g.id === r.selectedGame ? '.selected' : ''}${g.untranslated ? '.untranslated' : ''}`, {
          onclick: () => vip({ t: 'select', gameId: g.id }),
        }, gameIcon(g.id, 28, g.icon), h('span', g.name, betaBadge(g.beta))));
      }
      const gid = r.selectedGame;
      const untranslated = !!remote.games.find((g) => g.id === gid)?.untranslated;
      const form = h('div.settings');
      const startBtn = h('button.btn.block.yellow', {
        onclick: () => vip({ t: 'start', gameId: gid, settings: values[gid] }),
      }, emojiImg('▶️', 20), t('lobby.start'));
      const refresh = () => { startBtn.disabled = untranslated || !settingsValid(schemas[gid], values[gid]); };
      if (untranslated) form.append(h('div.untranslated-hint', t('lobby.untranslatedText', { language: t('_language') })));
      else if (schemas[gid]) settingsForm(form, gid, schemas[gid], values[gid], { onChange: refresh });
      else {
        form.append(h('div.muted.blink', t('common.loading')));
        vip({ t: 'settings', gameId: gid });
      }
      refresh();
      const teams = r.teams;
      const teamMode = teams?.optional ? h('div.row.wrap', [false, true].map((on) => h(`button.btn.small${teams.enabled === on ? '.selected' : '.ghost'}`, {
        onclick: () => vip({ t: 'teamMode', on }),
      }, t(on ? 'lobby.modeTeams' : 'lobby.modeFfa')))) : null;
      const teamTools = teams?.enabled ? h('div.row.wrap',
        h('button.btn.small.ghost', { onclick: () => vip({ t: 'teamCount', n: teams.count - 1 }), disabled: teams.count <= teams.min }, '−'),
        h('span', t('lobby.teamCount', { n: teams.count })),
        h('button.btn.small.ghost', { onclick: () => vip({ t: 'teamCount', n: teams.count + 1 }), disabled: teams.count >= teams.max }, '+'),
        h('button.btn.small.ghost', { onclick: () => vip({ t: 'shuffleTeams' }) }, emojiImg('🎲', 18), t('lobby.shuffleTeams'))) : null;
      // Discord bot online: show/hide this lobby in the Discord channels
      const discord = remote.discord ? h(`button.btn.small${remote.discord.hidden ? '.ghost' : '.selected'}`, {
        onclick: () => vip({ t: 'discord', hidden: !remote.discord!.hidden }),
      }, emojiImg('📣', 18), t('lobby.discordShow'), remote.discord.hidden ? ' ✕' : ' ✓') : null;
      // big parties: lock new profiles (existing profiles and guests only)
      const newProfiles = h(`button.btn.small${remote.newProfiles ? '.selected' : '.ghost'}`, {
        onclick: () => vip({ t: 'newProfiles', on: !remote.newProfiles }),
      }, emojiImg('🆕', 18), t('lobby.newProfiles'), remote.newProfiles ? ' ✓' : ' ✕');
      // 18+ content (default) or SFW – not for VIPs the admin limited to SFW
      const adult = remote.sfwLocked ? null : h(`button.btn.small${remote.sfw ? '.ghost' : '.selected'}`, {
        onclick: () => vip({ t: 'sfw', on: !remote.sfw }),
      }, emojiImg('🔞', 18), t('lobby.adult'), remote.sfw ? ' ✕' : ' ✓');
      // append() skips the missing parts (the DOM's own append would print "null")
      append(body, [
        h('div.remote-code', h('span.muted', t('lobby.code')), h('b', remote.code),
          h('button.btn.small.ghost', { onclick: () => vip({ t: 'newCode' }) }, t('lobby.newCode'))),
        // the switches get their own (wrapping) row – on a phone they don't fit next to the code
        append(h('div.remote-switches'), [discord, newProfiles, adult]),
        h('h3', t('lobby.chooseGame')), games, teamMode, teamTools,
        h('h3', t('lobby.settings')), form, startBtn,
        confirmBtn('btn.block.red', t('lobby.close'), () => vip({ t: 'closeLobby' }))]);
    } else if (r.phase === 'game') {
      append(body, [
        remote.pausable ? (r.paused
          ? h('button.btn.block.yellow', { onclick: () => vip({ t: 'resume' }) }, t('game.resume'))
          : h('button.btn.block.ghost', { onclick: () => vip({ t: 'pause' }) }, t('game.pause'))) : null,
        r.paused ? null : h('button.btn.block.cyan', { onclick: () => vip({ t: 'next' }) }, t('game.skip')),
        confirmBtn('btn.block.red', t('game.abort'), () => vip({ t: 'abort' }))]);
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
      if (r?.vip && lastSfw !== null && r.vip.sfw !== lastSfw) {
        // the 18+ sets come or go: fetch the settings again
        for (const k of Object.keys(schemas)) delete schemas[k];
        for (const k of Object.keys(values)) delete values[k];
        lastGame = null;
      }
      if (r?.vip) lastSfw = r.vip.sfw;
      if (!sheet) return;
      if (!r?.vip) return close();
      if (r.phase !== lastPhase || r.selectedGame !== lastGame || r.paused !== lastPaused || r.phase === 'lobby') render();
    },
    onSettings(m: SettingsMsg) {
      schemas[m.gameId] = m.schema;
      values[m.gameId] = values[m.gameId] || initialValues(m.schema, m.values);
      if (room()?.selectedGame === m.gameId) render();
    },
  };
}
