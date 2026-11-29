import { h, clear } from '../common/dom.js';
import { settingsForm, initialValues, settingsValid } from '../common/settings.js';
import { confirmBtn } from '../common/ui.js';
import type { HostApi } from '../common/api.js';
import type { HostScreen } from './main.js';
import type { AdminProfile, HostRoomMsg, RoomPlayer, SchemaField, Settings } from '/shared/protocol.js';

/**
 * Lobby: join info (QR + code), connected players (or teams), game selection & settings, admin modal.
 */
export function mountLobby(el: HTMLElement, api: HostApi): HostScreen {
  const { t, audio, avatarEl, faceEl, emojiImg } = api;
  el.classList.add('lobby');

  const values: Record<string, Settings> = {};
  const schemas: Record<string, SchemaField[]> = {};
  let room: HostRoomMsg | null = null;
  let lastQrUrl: string | null = null;
  let shownPlayers = new Set<string>();

  // -------------------------------------------------------------- left
  const qrImg = h('img.px', { alt: 'QR' });
  const urlEl = h('div.url');
  const codeEl = h('div.code');
  const warnEl = h('div.warn.hidden', t('lobby.localhostWarn'));
  const newCodeBtn = h('button.btn.ghost.small', { onclick: () => { audio.click(); api.send({ t: 'newCode' }); } }, t('lobby.newCode'));
  const adminBtn = h('button.btn.ghost.small', { onclick: () => openAdmin() }, emojiImg('👥', 20), t('lobby.admin'));
  // closes this lobby: all phones are sent back to the code entry
  const closeBtn = confirmBtn('btn.red.small', t('lobby.close'), () => api.send({ t: 'closeLobby' }));

  const left = h('div.left',
    h('div', h('div.logo', t('app.name')), h('div.tagline', t('app.tagline'))),
    h('div.panel.join-panel',
      h('h2', t('lobby.join')),
      h('div.qr', qrImg),
      h('div.muted', t('lobby.joinHint')),
      urlEl,
      h('div.code-label', t('lobby.code')),
      codeEl,
      warnEl,
      h('div.row.wrap', newCodeBtn, adminBtn, closeBtn)));

  // ------------------------------------------------------------- right
  const playersGrid = h('div.players-grid');
  const playersCount = h('span.muted');
  const teamTools = h('div.team-tools');
  const playersPanel = h('div.panel.players-panel', h('h3', h('span', t('lobby.players')), teamTools, playersCount), playersGrid);

  const picker = h('div.game-picker');
  const pickedTag = h('div.picked-tag');
  const settingsEl = h('div.settings');
  const startHint = h('div.muted');
  const startBtn = h('button.btn.big.yellow', { onclick: start }, emojiImg('▶️', 28), t('lobby.start'));
  const gamePanel = h('div.panel.game-panel',
    h('h3', t('lobby.chooseGame')),
    picker,
    pickedTag,
    settingsEl,
    h('div.start-row', startHint, startBtn));

  el.append(left, h('div.right', playersPanel, gamePanel));

  // ------------------------------------------------------------ render
  function playerAvatar(p: RoomPlayer, scale: number) {
    const a = avatarEl(p, { pose: p.watching ? 'disappointed' : 'idle', scale, name: true, cls: p.watching ? 'watching' : '' });
    if (!shownPlayers.has(p.id)) a.classList.add('pop-in');
    a.querySelector<HTMLElement>('.avatar-body')!.style.animationDelay = `${-Math.random() * 1.4}s`;
    if (p.vip) a.append(h('div.vip-badge', { title: t('lobby.vip') }, emojiImg('⭐', 18)));
    if (p.watching) a.append(h('div.watch-badge', { title: t('lobby.watching') }, emojiImg('👀', 20)));
    return a;
  }

  function renderPlayers() {
    if (!room) return;
    const list = room.players.filter((p) => p.online);
    const playing = list.filter((p) => !p.watching);
    playersCount.textContent = playing.length === list.length ? String(list.length) : `${playing.length} + ${list.length - playing.length} 👀`;
    clear(playersGrid);
    clear(teamTools);
    if (!list.length) {
      playersGrid.append(h('div.empty.blink', t('lobby.noPlayers')));
    }
    const n = list.length;
    const teams = room.teams;
    if (teams?.enabled && list.length) {
      playersGrid.classList.add('teams');
      teamTools.append(
        h('div.stepper',
          h('button.btn.ghost.icon.small', { onclick: () => api.send({ t: 'teamCount', n: teams.count - 1 }), disabled: teams.count <= teams.min }, '−'),
          h('span.val', t('lobby.teamCount', { n: teams.count })),
          h('button.btn.ghost.icon.small', { onclick: () => api.send({ t: 'teamCount', n: teams.count + 1 }), disabled: teams.count >= teams.max }, '+')),
        h('button.btn.ghost.small', { onclick: () => { audio.click(); api.send({ t: 'shuffleTeams' }); } }, emojiImg('🎲', 18), t('lobby.shuffleTeams')));
      const cols = teams.list.map((tm) => h('div.team-col', { style: { '--team': tm.color } }, h('div.team-name', tm.name)));
      const free = h('div.team-col.free', h('div.team-name', t('lobby.noTeam')));
      const watchers = h('div.team-col.free', h('div.team-name', t('lobby.audience')));
      const scale = n <= 3 ? 3 : 2;
      for (const p of list) {
        const a = playerAvatar(p, scale);
        // click moves a player to the next team
        a.addEventListener('click', () => {
          audio.click();
          api.send({ t: 'setTeam', pid: p.id, team: p.team === null ? 0 : (p.team + 1) % teams.count });
        });
        const col = p.watching ? watchers : (p.team !== null && cols[p.team]) || free;
        col.append(a);
      }
      playersGrid.append(...cols);
      // players without a team are balanced into the teams when the game starts
      if (free.childElementCount > 1) playersGrid.append(free);
      if (watchers.childElementCount > 1) playersGrid.append(watchers);
    } else {
      playersGrid.classList.remove('teams');
      const scale = n <= 4 ? 4 : n <= 8 ? 3 : 2;
      for (const p of list) playersGrid.append(playerAvatar(p, scale));
    }
    shownPlayers = new Set(list.map((p) => p.id));
  }

  function renderPicker() {
    if (!room) return;
    const r = room;
    clear(picker);
    for (const g of r.games) {
      picker.append(h(`div.card.game-card${g.id === r.selectedGame ? '.selected' : ''}`, {
        onclick: () => {
          audio.click();
          api.send({ t: 'select', gameId: g.id });
        },
      }, emojiImg(g.icon, 32), h('div.gname', g.name)));
    }
    // many games: the cards only show icon + name, the selected game's tagline goes below
    const sel = r.games.find((g) => g.id === r.selectedGame);
    clear(pickedTag).append(sel ? h('span', h('b', sel.name), ` – ${sel.tagline}`, h('span.muted', ` · ${t('lobby.playerRange', { min: sel.minPlayers, max: sel.maxPlayers })}`)) : '');
  }

  function renderSettings() {
    if (!room) return;
    const gid = room.selectedGame;
    const schema = schemas[gid];
    const keepScroll = settingsEl.scrollTop;
    requestAnimationFrame(() => { settingsEl.scrollTop = keepScroll; });
    if (!schema) {
      clear(settingsEl).append(h('div.muted.blink', t('common.loading')));
      return;
    }
    settingsForm(settingsEl, gid, schema, values[gid], { click: () => audio.click(), onChange: updateStart });
    updateStart();
  }

  function updateStart() {
    if (!room) return;
    const r = room;
    const g = r.games.find((x) => x.id === r.selectedGame);
    const online = room.players.filter((p) => p.online && !p.watching).length;
    let ok = !!g && online >= g.minPlayers;
    startHint.textContent = g && online < g.minPlayers ? t('lobby.needPlayers', { n: g.minPlayers }) : '';
    if (!settingsValid(schemas[room.selectedGame], values[room.selectedGame])) ok = false;
    startBtn.disabled = !ok;
  }

  function start() {
    if (!room) return;
    audio.unlock();
    audio.blip();
    api.send({ t: 'start', gameId: room.selectedGame, settings: values[room.selectedGame] });
  }

  // ------------------------------------------------------------- admin
  let adminModal: HTMLElement | null = null;
  let adminBody: HTMLElement | null = null;
  function openAdmin() {
    audio.click();
    const body = h('div.modal-body', h('div.muted.blink', t('common.loading')));
    const modal = h('div.modal-bg', { onclick: (e) => { if (e.target === modal) closeAdmin(); } },
      h('div.panel.modal',
        h('div.modal-head', h('h2', t('admin.title')), h('button.btn.ghost.small', { onclick: closeAdmin }, t('common.close'))),
        body,
        h('div.muted.admin-vip-hint', emojiImg('⭐', 18), t('admin.vipHint')),
        h('div.row', { style: { marginTop: '1.5vh' } },
          confirmBtn('btn.red.small', t('admin.revokeAll'), () => api.send({ t: 'revokeAll' })),
          h('div.muted', { style: { fontSize: '1rem' } }, t('admin.revokeAllHint')))));
    adminModal = modal;
    adminBody = body;
    document.body.append(modal);
    api.send({ t: 'profiles' });
  }
  function closeAdmin() {
    adminModal?.remove();
    adminModal = null;
  }

  /** VIP: a PIN protects the profile, the phone becomes a remote control. */
  function vipControls(p: AdminProfile) {
    if (p.vip) {
      return h('div.row.vip-ctl', h('span.chip.vip', emojiImg('⭐', 16), 'VIP'),
        confirmBtn('btn.ghost.small', t('admin.vipRemove'), () => api.send({ t: 'setVip', id: p.id, pin: null })));
    }
    const pin = h('input.input.pin-input', { inputmode: 'numeric', maxlength: '8', placeholder: t('admin.pin'), autocomplete: 'off' });
    pin.addEventListener('input', () => { pin.value = pin.value.replace(/\D/g, ''); });
    return h('div.row.vip-ctl', pin, h('button.btn.small.yellow', {
      onclick: () => {
        if (!/^\d{4,8}$/.test(pin.value)) {
          pin.classList.add('shake');
          setTimeout(() => pin.classList.remove('shake'), 400);
          return;
        }
        api.send({ t: 'setVip', id: p.id, pin: pin.value });
      },
    }, emojiImg('⭐', 16), t('admin.vipMake')));
  }

  return {
    update(r: HostRoomMsg) {
      const first = !room;
      const prevGame = room?.selectedGame;
      room = r;
      if (r.joinUrl !== lastQrUrl) {
        lastQrUrl = `${r.joinUrl}`;
      }
      // the QR code leads straight into this lobby: <joinUrl>/<code>
      const joinWithCode = `${r.joinUrl}/${r.code}`;
      if (qrImg.dataset.url !== joinWithCode) {
        qrImg.dataset.url = joinWithCode;
        qrImg.src = `/api/host/qr.svg?url=${encodeURIComponent(joinWithCode)}`;
      }
      urlEl.textContent = r.joinUrl.replace(/^https?:\/\//, '');
      codeEl.textContent = r.code;
      warnEl.classList.toggle('hidden', !/\/\/(localhost|127\.)/.test(r.joinUrl));
      renderPlayers();
      renderPicker();
      if (first || prevGame !== r.selectedGame) {
        if (!schemas[r.selectedGame]) api.send({ t: 'settings', gameId: r.selectedGame });
        renderSettings();
      } else updateStart();
    },
    onSettingsChanged(gameId: string) {
      if (room?.selectedGame === gameId) api.send({ t: 'settings', gameId });
      else delete schemas[gameId];
    },
    onSettings(m) {
      schemas[m.gameId] = m.schema;
      if (values[m.gameId]) {
        const v = values[m.gameId];
        for (const f of m.schema) if (v[f.key] === undefined && f.type !== 'info') v[f.key] = f.default;
      } else values[m.gameId] = initialValues(m.schema, m.values);
      if (room?.selectedGame === m.gameId) renderSettings();
    },
    onProfiles(list) {
      if (!adminBody) return;
      const body = clear(adminBody);
      if (!list.length) body.append(h('div.muted', t('admin.empty')));
      for (const p of list) {
        body.append(h('div.profile-row',
          faceEl(p, 44),
          h('div.pname', p.name),
          h('div', h('span', { class: `dot${p.online ? ' on' : ''}` }), p.online ? t('admin.online') : t('admin.offline')),
          h('div.muted', t('admin.games', { n: p.gamesPlayed })),
          vipControls(p),
          confirmBtn('btn.ghost.small', t('admin.kick'), () => api.send({ t: 'kick', id: p.id })),
          confirmBtn('btn.red.small', t('admin.delete'), () => api.send({ t: 'deleteProfile', id: p.id }))));
      }
    },
    destroy() {
      closeAdmin();
    },
  };
}
