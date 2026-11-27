import { h, clear } from '../common/dom.js';

/**
 * Lobby: join info (QR + code), connected players, game selection & settings, admin modal.
 */
export function mountLobby(el, api) {
  const { t, audio, avatarEl, faceEl, emojiImg } = api;
  el.classList.add('lobby');

  const values = {}; // gameId -> settings values
  const schemas = {}; // gameId -> schema
  let room = null;
  let lastQrUrl = null;
  let shownPlayers = new Set();

  // -------------------------------------------------------------- left
  const qrImg = h('img.px', { alt: 'QR' });
  const urlEl = h('div.url');
  const codeEl = h('div.code');
  const warnEl = h('div.warn.hidden', t('lobby.localhostWarn'));
  const newCodeBtn = h('button.btn.ghost.small', { onclick: () => { audio.click(); api.send({ t: 'newCode' }); } }, t('lobby.newCode'));
  const adminBtn = h('button.btn.ghost.small', { onclick: () => openAdmin() }, emojiImg('👥', 20), t('lobby.admin'));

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
      h('div.row', newCodeBtn, adminBtn)));

  // ------------------------------------------------------------- right
  const playersGrid = h('div.players-grid');
  const playersCount = h('span.muted');
  const playersPanel = h('div.panel.players-panel', h('h3', h('span', t('lobby.players')), playersCount), playersGrid);

  const picker = h('div.game-picker');
  const settingsEl = h('div.settings');
  const startHint = h('div.muted');
  const startBtn = h('button.btn.big.yellow', { onclick: start }, emojiImg('▶️', 28), t('lobby.start'));
  const gamePanel = h('div.panel.game-panel',
    h('h3', t('lobby.chooseGame')),
    picker,
    settingsEl,
    h('div.start-row', startHint, startBtn));

  el.append(left, h('div.right', playersPanel, gamePanel));

  // ------------------------------------------------------------ render
  function renderPlayers() {
    const list = room.players.filter((p) => p.online);
    playersCount.textContent = String(list.length);
    clear(playersGrid);
    if (!list.length) {
      playersGrid.append(h('div.empty.blink', t('lobby.noPlayers')));
    }
    const n = list.length;
    const scale = n <= 4 ? 4 : n <= 8 ? 3 : 2;
    for (const p of list) {
      const a = avatarEl(p, { pose: 'idle', scale, name: true });
      if (!shownPlayers.has(p.id)) a.classList.add('pop-in');
      a.querySelector('.avatar-body').style.animationDelay = `${-Math.random() * 1.4}s`;
      playersGrid.append(a);
    }
    shownPlayers = new Set(list.map((p) => p.id));
  }

  function renderPicker() {
    clear(picker);
    for (const g of room.games) {
      picker.append(h(`div.card.game-card${g.id === room.selectedGame ? '.selected' : ''}`, {
        onclick: () => {
          audio.click();
          api.send({ t: 'select', gameId: g.id });
        },
      }, emojiImg(g.icon, 36), h('div', h('div.gname', g.name), h('div.gtag', g.tagline))));
    }
  }

  function renderSettings() {
    const gid = room.selectedGame;
    const schema = schemas[gid];
    const keepScroll = settingsEl.scrollTop;
    clear(settingsEl);
    requestAnimationFrame(() => { settingsEl.scrollTop = keepScroll; });
    if (!schema) {
      settingsEl.append(h('div.muted.blink', t('common.loading')));
      return;
    }
    const vals = values[gid];
    for (const f of schema) {
      const label = t(`${gid}.settings.${f.key}`);
      if (f.type === 'number') {
        const val = h('div.val');
        const show = () => { val.textContent = `${vals[f.key]}${f.unit ? ` ${f.unit}` : ''}`; };
        const change = (d) => {
          audio.click();
          vals[f.key] = Math.min(f.max, Math.max(f.min, vals[f.key] + d * (f.step || 1)));
          show();
        };
        show();
        settingsEl.append(h('div.setting-row', h('label', label), h('div.stepper',
          h('button.btn.ghost.icon', { onclick: () => change(-1) }, '−'),
          val,
          h('button.btn.ghost.icon', { onclick: () => change(1) }, '+'))));
      } else if (f.type === 'select') {
        const row = h('div.stepper.wrap');
        const draw = () => {
          clear(row);
          for (const o of f.options) {
            row.append(h(`button.btn.small${vals[f.key] === o.value ? '.selected' : '.ghost'}`, {
              title: o.desc || '',
              onclick: () => { audio.click(); vals[f.key] = o.value; draw(); },
            }, o.icon ? emojiImg(o.icon, 20) : null, o.label));
          }
        };
        draw();
        settingsEl.append(h('div.setting-row', h('label', label), row));
      } else if (f.type === 'info') {
        settingsEl.append(h(`div.setting-info${f.warn ? '.warn' : ''}`, f.icon ? emojiImg(f.icon, 22) : null, h('span', f.text)));
      } else if (f.type === 'multi') {
        const grid = h('div.sets-grid');
        const draw = () => {
          clear(grid);
          for (const o of f.options) {
            const on = vals[f.key].includes(o.value);
            grid.append(h(`div.check${on ? '.on' : ''}`, {
              title: o.desc || '',
              onclick: () => {
                audio.click();
                vals[f.key] = on ? vals[f.key].filter((x) => x !== o.value) : [...vals[f.key], o.value];
                draw();
                updateStart();
              },
            },
            h('div.box'),
            o.icon ? emojiImg(o.icon, 28) : null,
            h('div.set-title', o.label, h('small', o.desc || '')),
            o.custom ? h('span.chip.custom', t('lobby.custom')) : null,
            o.errors ? h('span.chip.error', { title: t('lobby.fileErrors', { n: o.errors }) }, '!') : null,
            o.badge ? h('span.chip', { title: o.badgeTitle || '' }, o.badge) : o.count != null ? h('span.chip', String(o.count)) : null));
          }
        };
        draw();
        settingsEl.append(h('div.sets-head',
          h('label', label),
          h('button.btn.ghost.small', { onclick: () => { vals[f.key] = f.options.map((o) => o.value); draw(); updateStart(); } }, t('lobby.all')),
          h('button.btn.ghost.small', { onclick: () => { vals[f.key] = []; draw(); updateStart(); } }, t('lobby.none'))), grid);
      }
    }
    updateStart();
  }

  function updateStart() {
    if (!room) return;
    const g = room.games.find((x) => x.id === room.selectedGame);
    const online = room.players.filter((p) => p.online).length;
    let ok = !!g && online >= g.minPlayers;
    startHint.textContent = g && online < g.minPlayers ? t('lobby.needPlayers', { n: g.minPlayers }) : '';
    const schema = schemas[room.selectedGame];
    if (schema) {
      for (const f of schema) if (f.type === 'multi' && !values[room.selectedGame][f.key].length) ok = false;
    } else ok = false;
    startBtn.disabled = !ok;
  }

  function start() {
    audio.unlock();
    audio.blip();
    api.send({ t: 'start', gameId: room.selectedGame, settings: values[room.selectedGame] });
  }

  // ------------------------------------------------------------- admin
  let adminModal = null;
  function openAdmin() {
    audio.click();
    const body = h('div.modal-body', h('div.muted.blink', t('common.loading')));
    adminModal = h('div.modal-bg', { onclick: (e) => { if (e.target === adminModal) closeAdmin(); } },
      h('div.panel.modal',
        h('div.modal-head', h('h2', t('admin.title')), h('button.btn.ghost.small', { onclick: closeAdmin }, t('common.close'))),
        body,
        h('div.row', { style: { marginTop: '1.5vh' } },
          confirmBtn('btn.red.small', t('admin.revokeAll'), () => api.send({ t: 'revokeAll' })),
          h('div.muted', { style: { fontSize: '1rem' } }, t('admin.revokeAllHint')))));
    adminModal.body = body;
    document.body.append(adminModal);
    api.send({ t: 'profiles' });
  }
  function closeAdmin() {
    adminModal?.remove();
    adminModal = null;
  }
  function confirmBtn(cls, label, fn) {
    const b = h(`button.${cls}`, {
      onclick: () => {
        if (b.dataset.sure) {
          fn();
          b.textContent = label;
          delete b.dataset.sure;
          return;
        }
        b.dataset.sure = '1';
        b.textContent = t('common.sure');
        setTimeout(() => { if (b.dataset.sure) { delete b.dataset.sure; b.textContent = label; } }, 3000);
      },
    }, label);
    return b;
  }

  return {
    update(r) {
      const first = !room;
      const prevGame = room?.selectedGame;
      room = r;
      if (r.joinUrl !== lastQrUrl) {
        lastQrUrl = `${r.joinUrl}`;
      }
      const joinWithCode = `${r.joinUrl}/?k=${r.code}`;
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
    onSettingsChanged(gameId) {
      if (room?.selectedGame === gameId) api.send({ t: 'settings', gameId });
      else delete schemas[gameId];
    },
    onSettings(m) {
      schemas[m.gameId] = m.schema;
      if (values[m.gameId]) {
        const v = values[m.gameId];
        for (const f of m.schema) if (v[f.key] === undefined && f.default !== undefined) v[f.key] = f.default;
      } else {
        const v = {};
        for (const f of m.schema) if (f.type !== 'info') v[f.key] = m.values?.[f.key] ?? f.default;
        // drop sets that no longer exist
        for (const f of m.schema) if (f.type === 'multi') v[f.key] = v[f.key].filter((x) => f.options.some((o) => o.value === x));
        values[m.gameId] = v;
      }
      if (room?.selectedGame === m.gameId) renderSettings();
    },
    onProfiles(list) {
      if (!adminModal) return;
      const body = clear(adminModal.body);
      if (!list.length) body.append(h('div.muted', t('admin.empty')));
      for (const p of list) {
        body.append(h('div.profile-row',
          faceEl(p, 44),
          h('div.pname', p.name),
          h('div', h('span', { class: `dot${p.online ? ' on' : ''}` }), p.online ? t('admin.online') : t('admin.offline')),
          h('div.muted', t('admin.games', { n: p.gamesPlayed })),
          confirmBtn('btn.ghost.small', t('admin.kick'), () => api.send({ t: 'kick', id: p.id })),
          confirmBtn('btn.red.small', t('admin.delete'), () => api.send({ t: 'deleteProfile', id: p.id }))));
      }
    },
    destroy() {
      closeAdmin();
    },
  };
}
