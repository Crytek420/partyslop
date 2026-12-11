import { h, clear, toast, type Child } from '../common/dom.js';
import { settingsForm, initialValues, settingsValid } from '../common/settings.js';
import { confirmBtn, betaBadge, favButton } from '../common/ui.js';
import type { HostApi } from '../common/api.js';
import type { HostScreen } from './main.js';
import type {
  HostRoomMsg,
  ModeratorPrefs,
  RoomPlayer,
  SchemaField,
  Settings,
} from '/shared/protocol.js';
import { wordmark } from '../common/brand.js';

/** keep in sync with MAX_BOTS in server/lobbybots.ts */
const MAX_BOTS = 8;

/**
 * Lobby: join info (QR + code) on the left, the connected players on the right and in between two
 * steps: 1. pick a game ("Next") → 2. its settings and – for team games – the teams ("Start").
 * Kick mode signs out single players (or all of them); profiles are managed on the admin page.
 */
export function mountLobby(el: HTMLElement, api: HostApi): HostScreen {
  const { t, audio, avatarEl, emojiImg, gameIcon } = api;
  el.classList.add('lobby');

  const values: Record<string, Settings> = {};
  const schemas: Record<string, SchemaField[]> = {};
  let room: HostRoomMsg | null = null;
  let lastQrUrl: string | null = null;
  let shownPlayers = new Set<string>();
  /** pick = the game list, setup = settings (+ teams) of the selected game */
  let step: 'pick' | 'setup' = 'pick';

  // -------------------------------------------------------------- left
  const qrImg = h('img.px', { alt: 'QR' });
  const urlEl = h('div.url');
  const codeEl = h('div.code');
  const warnEl = h('div.warn.hidden', t('lobby.localhostWarn'));
  const newCodeBtn = h(
    'button.btn.ghost.small.icon',
    {
      title: t('lobby.newCode'),
      'aria-label': t('lobby.newCode'),
      onclick: () => {
        audio.click();
        api.send({ t: 'newCode' });
      },
    },
    emojiImg('🔀', 20),
  );
  // copies the join link incl. the lobby code (clipboard API needs HTTPS, which the deployment has)
  const copyBtn = h(
    'button.btn.ghost.small.icon',
    {
      title: t('lobby.copyLink'),
      'aria-label': t('lobby.copyLink'),
      onclick: async () => {
        if (!room) return;
        audio.click();
        try {
          await navigator.clipboard.writeText(`${room.joinUrl}/join/${room.code}`);
          toast(t('lobby.copied'), { icon: emojiImg('📋', 20) });
        } catch {
          toast(t('lobby.copyFailed'));
        }
      },
    },
    emojiImg('📋', 20),
  );
  // Discord bot online: show/hide this lobby in the Discord channels (server/discord/)
  const discordBtn = h(
    'button.btn.small.icon.hidden',
    {
      onclick: () => {
        audio.click();
        if (room?.discord) api.send({ t: 'discord', hidden: !room.discord.hidden });
      },
    },
    emojiImg('📣', 20),
  );
  // AI moderator (only when the server has an API key): its settings
  const modBtn = h(
    'button.btn.small.icon.hidden',
    { title: t('moderator.title'), 'aria-label': t('moderator.title'), onclick: () => openMod() },
    emojiImg('🎙️', 20),
  );
  // 🔞 on (cyan): 18+ content allowed (default) – off (crossed out): SFW lobby. Hidden for VIPs the admin limited to SFW.
  const sfwBtn = h(
    'button.btn.small.icon.sfw-btn.hidden',
    {
      onclick: () => {
        audio.click();
        if (room && !room.sfwLocked) api.send({ t: 'sfw', on: !room.sfw });
      },
    },
    emojiImg('🔞', 20),
  );
  // 🆕 on (cyan): phones may create new profiles – off (ghost, default): existing profiles and guests only
  const newProfilesBtn = h(
    'button.btn.small.icon',
    {
      onclick: () => {
        audio.click();
        if (room) api.send({ t: 'newProfiles', on: !room.newProfiles });
      },
    },
    emojiImg('🆕', 20),
  );
  // closes this lobby: all phones are sent back to the code entry
  const closeBtn = confirmBtn('btn.red.small.icon', '✕', () => api.send({ t: 'closeLobby' }));
  closeBtn.title = t('lobby.close');
  closeBtn.setAttribute('aria-label', t('lobby.close'));

  const head = h('div.lobby-head', wordmark('logo'), h('div.tagline', t('app.tagline')));
  const left = h(
    'div.left',
    h(
      'div.panel.join-panel',
      h('h2', t('lobby.join')),
      h('div.qr', qrImg),
      urlEl,
      h('div.code-label', t('lobby.code')),
      codeEl,
      warnEl,
      h('div.row.wrap', newCodeBtn, copyBtn, discordBtn, modBtn, sfwBtn, newProfilesBtn, closeBtn),
    ),
  );

  // ------------------------------------------------------------ right: players (or teams)
  const playersGrid = h('div.players-grid');
  const playersCount = h('span.muted');
  const teamTools = h('div.team-tools.hidden');
  // bots (server/lobbybots.ts) fill up the lobby to try out games
  const addBotBtn = h(
    'button.btn.ghost.small.add-bot',
    {
      title: t('lobby.addBotHint'),
      onclick: () => {
        audio.click();
        api.send({ t: 'addBot' });
      },
    },
    emojiImg('🤖', 18),
    '+',
  );
  // kick mode: while it is on, a click on a player removes them (bots) or signs them out (people)
  let kickMode = false;
  const kickBtn = h(
    'button.btn.ghost.small.kick-mode',
    {
      title: t('lobby.kickModeHint'),
      'aria-label': t('lobby.kickModeHint'),
      'aria-pressed': 'false',
      onclick: () => {
        audio.click();
        setKickMode(!kickMode);
      },
    },
    emojiImg('🦶', 18),
  );
  function setKickMode(on: boolean) {
    kickMode = on;
    kickBtn.classList.toggle('red', on);
    kickBtn.classList.toggle('ghost', !on);
    kickBtn.setAttribute('aria-pressed', String(on));
    playersPanel.classList.toggle('kicking', on);
    revokeBtn.classList.toggle('hidden', !on);
  }
  // (kick mode) signs out every phone of this lobby – profiles stay
  const revokeBtn = confirmBtn('btn.red.small.revoke-all.hidden', t('lobby.revokeAll'), () => {
    api.send({ t: 'revokeAll' });
    setKickMode(false);
  });
  revokeBtn.title = t('lobby.revokeAllHint');
  function kickPlayer(p: RoomPlayer) {
    audio.click();
    api.send(p.bot ? { t: 'removeBot', id: p.id } : { t: 'kick', id: p.id });
  }
  const playersPanel = h(
    'div.panel.players-panel',
    h('h3', h('span', t('lobby.players')), h('span.row', playersCount, addBotBtn, kickBtn)),
    revokeBtn,
    teamTools,
    playersGrid,
  );

  // ----------------------------------------------------- middle, step 1: pick a game
  const picker = h('div.game-picker');
  const nextHint = h('div.muted');
  const nextBtn = h(
    'button.btn.big.yellow',
    { onclick: () => setStep('setup') },
    t('lobby.next'),
    emojiImg('▶️', 28),
  );
  const pickPanel = h(
    'div.panel.game-panel.pick-panel',
    picker,
    h('div.start-row', nextHint, nextBtn),
  );

  // ----------------------------------------------- middle, step 2: settings (+ teams)
  const setupTitle = h('div.setup-title');
  const settingsEl = h('div.settings');
  const startHint = h('div.muted');
  const startBtn = h(
    'button.btn.big.yellow',
    { onclick: start },
    emojiImg('▶️', 28),
    t('lobby.start'),
  );
  const backBtn = h(
    'button.btn.ghost',
    { onclick: () => setStep('pick') },
    '◀ ',
    t('common.back'),
  );
  const setupPanel = h(
    'div.panel.game-panel.setup-panel.hidden',
    h('div.setup-head', setupTitle),
    settingsEl,
    h('div.start-row', backBtn, h('div.grow'), startHint, startBtn),
  );

  el.append(head, left, h('div.main', pickPanel, setupPanel), h('div.right', playersPanel));

  function setStep(s: 'pick' | 'setup') {
    if (s === step) return;
    audio.click();
    step = s;
    pickPanel.classList.toggle('hidden', s !== 'pick');
    setupPanel.classList.toggle('hidden', s !== 'setup');
    renderPlayers();
    if (s === 'setup') renderSettings();
    else updateStart();
    (s === 'setup' ? startBtn : nextBtn).focus({ preventScroll: true });
  }

  // ------------------------------------------------------------ render
  function playerAvatar(p: RoomPlayer, scale: number) {
    const a = avatarEl(p, {
      pose: p.watching ? 'disappointed' : 'idle',
      scale,
      name: true,
      cls: p.watching ? 'watching' : '',
    });
    if (!shownPlayers.has(p.id)) a.classList.add('pop-in');
    a.querySelector<HTMLElement>('.avatar-body')!.style.animationDelay = `${-Math.random() * 1.4}s`;
    if (p.vip) a.append(h('div.vip-badge', { title: t('lobby.vip') }, emojiImg('⭐', 18)));
    if (p.watching)
      a.append(h('div.watch-badge', { title: t('lobby.watching') }, emojiImg('👀', 20)));
    // the selected game needs motion sensors this phone doesn't have (or hasn't allowed yet)
    if (lacksMotion(p))
      a.append(
        h(
          'div.motion-badge',
          { title: t('lobby.noMotion') },
          emojiImg(p.motion === 'ask' ? '📱' : '📵', 20),
        ),
      );
    if (p.bot) a.classList.add('bot');
    if (p.reconnecting) {
      a.classList.add('offline');
      a.append(h('div.reconnect-badge', { title: t('lobby.reconnecting') }, emojiImg('📶', 20)));
    }
    // kick mode: a click kicks (in capture, so it wins over the team click)
    a.addEventListener(
      'click',
      (e) => {
        if (!kickMode) return;
        e.stopImmediatePropagation();
        kickPlayer(p);
      },
      { capture: true },
    );
    return a;
  }

  function needsMotion(): boolean {
    const g = room?.games.find((x) => x.id === room?.selectedGame);
    return !!g?.needs?.includes('motion');
  }

  function lacksMotion(p: RoomPlayer): boolean {
    return needsMotion() && !p.watching && p.motion !== 'ok' && p.motion !== 'unknown';
  }

  function renderPlayers() {
    if (!room) return;
    // players whose phone is reconnecting keep their place (greyed out)
    const list = room.players.filter((p) => p.online || p.reconnecting);
    const playing = list.filter((p) => !p.watching);
    clear(playersCount).append(
      ...(playing.length === list.length
        ? [String(list.length)]
        : [`${playing.length} + ${list.length - playing.length} `, emojiImg('👀', 16, 'inline')]),
    );
    addBotBtn.disabled = list.filter((p) => p.bot).length >= MAX_BOTS;
    clear(playersGrid);
    clear(teamTools);
    teamTools.classList.add('hidden');
    if (!list.length) {
      playersGrid.append(h('div.empty.blink', t('lobby.noPlayers')));
    }
    const n = list.length;
    const teams = room.teams;
    // games with optional teams: free-for-all or teams
    if (step === 'setup' && teams?.optional) {
      teamTools.classList.remove('hidden');
      teamTools.append(
        h(
          'div.stepper.wrap',
          [false, true].map((on) =>
            h(
              `button.btn.small${teams.enabled === on ? '.selected' : '.ghost'}`,
              {
                onclick: () => {
                  audio.click();
                  api.send({ t: 'teamMode', on });
                },
              },
              t(on ? 'lobby.modeTeams' : 'lobby.modeFfa'),
            ),
          ),
        ),
      );
    }
    // teams are decided on the settings page (step 2)
    if (step === 'setup' && teams?.enabled && list.length) {
      playersGrid.classList.add('teams');
      teamTools.classList.remove('hidden');
      teamTools.append(
        teams.min === teams.max
          ? ''
          : h(
              'div.stepper',
              h(
                'button.btn.ghost.icon.small',
                {
                  onclick: () => api.send({ t: 'teamCount', n: teams.count - 1 }),
                  disabled: teams.count <= teams.min,
                },
                '−',
              ),
              h('span.val', t('lobby.teamCount', { n: teams.count })),
              h(
                'button.btn.ghost.icon.small',
                {
                  onclick: () => api.send({ t: 'teamCount', n: teams.count + 1 }),
                  disabled: teams.count >= teams.max,
                },
                '+',
              ),
            ),
        h(
          'button.btn.ghost.small',
          {
            onclick: () => {
              audio.click();
              api.send({ t: 'shuffleTeams' });
            },
          },
          emojiImg('🎲', 18),
          t('lobby.shuffleTeams'),
        ),
      );
      const cols = teams.list.map((tm) =>
        h('div.team-col', { style: { '--team': tm.color } }, h('div.team-name', tm.name)),
      );
      const free = h('div.team-col.free', h('div.team-name', t('lobby.noTeam')));
      const watchers = h('div.team-col.free', h('div.team-name', t('lobby.audience')));
      const scale = 2;
      for (const p of list) {
        const a = playerAvatar(p, scale);
        // click moves a player to the next team
        a.addEventListener('click', () => {
          audio.click();
          api.send({
            t: 'setTeam',
            pid: p.id,
            team: p.team === null ? 0 : (p.team + 1) % teams.count,
          });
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
      const scale = n <= 4 ? 3 : 2;
      for (const p of list) playersGrid.append(playerAvatar(p, scale));
    }
    shownPlayers = new Set(list.map((p) => p.id));
  }

  function renderPicker() {
    if (!room) return;
    const r = room;
    clear(picker);
    for (const g of r.games) {
      const selected = g.id === r.selectedGame;
      // no content in this language yet: greyed out, still selectable (shows why it can't start)
      picker.append(
        h(
          `div.card.game-card${selected ? '.selected' : ''}${g.untranslated ? '.untranslated' : ''}`,
          {
            title: g.untranslated ? untranslatedText() : null,
            onclick: () => {
              // a second click on the selected game goes on to its settings
              if (selected) return setStep('setup');
              audio.click();
              api.send({ t: 'select', gameId: g.id });
            },
          },
          gameIcon(g.id, 40, g.icon),
          h(
            'div.ginfo',
            h('div.gname', g.name, betaBadge(g.beta)),
            h('div.gtag', g.tagline),
            h('div.grange', t('lobby.playerRange', { min: g.minPlayers, max: g.maxPlayers })),
          ),
          favButton(g.favorite, () => api.send({ t: 'favorite', gameId: g.id, on: !g.favorite })),
        ),
      );
    }
    const sel = r.games.find((g) => g.id === r.selectedGame);
    clear(setupTitle).append(
      sel
        ? h(
            'div.row',
            gameIcon(sel.id, 40, sel.icon),
            h(
              'div',
              h('h3', sel.name, betaBadge(sel.beta)),
              h(
                'div.muted',
                `${sel.tagline} · ${t('lobby.playerRange', { min: sel.minPlayers, max: sel.maxPlayers })}`,
              ),
            ),
          )
        : '',
    );
  }

  function renderSettings() {
    if (!room) return;
    const gid = room.selectedGame;
    const schema = schemas[gid];
    const keepScroll = settingsEl.scrollTop;
    requestAnimationFrame(() => {
      settingsEl.scrollTop = keepScroll;
    });
    if (room.games.find((g) => g.id === gid)?.untranslated) {
      clear(settingsEl).append(untranslatedNote());
      updateStart();
      return;
    }
    if (!schema) {
      clear(settingsEl).append(h('div.muted.blink', t('common.loading')));
      return;
    }
    settingsForm(settingsEl, gid, schema, values[gid], {
      click: () => audio.click(),
      onChange: updateStart,
    });
    updateStart();
  }

  function updateStart() {
    if (!room) return;
    const r = room;
    const g = r.games.find((x) => x.id === r.selectedGame);
    const online = room.players.filter((p) => p.online && !p.watching).length;
    let ok = !!g && online >= g.minPlayers && !g.untranslated;
    const lacking = room.players.filter((p) => p.online && lacksMotion(p)).map((p) => p.name);
    startHint.textContent = g?.untranslated
      ? t('lobby.untranslatedShort', { language: t('_language') })
      : g && online < g.minPlayers
        ? t('lobby.needPlayers', { n: g.minPlayers })
        : lacking.length
          ? t('lobby.noMotionHint', { names: lacking.join(', ') })
          : '';
    nextHint.textContent = startHint.textContent;
    if (!g?.untranslated && !settingsValid(schemas[room.selectedGame], values[room.selectedGame]))
      ok = false;
    startBtn.disabled = !ok;
  }

  /** "This game has not been translated to <language> yet …" */
  function untranslatedText(): string {
    return t('errors.untranslated', { language: t('_language'), url: room?.repoUrl || '' });
  }

  /** The settings step of a game without content in this language: why, and where to help. */
  function untranslatedNote(): HTMLElement {
    const url = room?.repoUrl || '';
    return h(
      'div.untranslated-note',
      emojiImg('🌍', 48),
      h('h3', t('lobby.untranslatedTitle')),
      h('p', t('lobby.untranslatedText', { language: t('_language') })),
      url ? h('p.url', url.replace(/^https?:\/\//, '')) : '',
    );
  }

  function start() {
    if (!room) return;
    audio.unlock();
    audio.blip();
    api.send({ t: 'start', gameId: room.selectedGame, settings: values[room.selectedGame] });
  }

  // ------------------------------------------------------- AI moderator modal
  let modModal: HTMLElement | null = null;
  let modBody: HTMLElement | null = null;
  const styleInput = h('textarea.input.mod-style', {
    maxlength: '300',
    rows: '2',
    placeholder: t('moderator.stylePlaceholder'),
    spellcheck: 'true',
  });
  styleInput.addEventListener('change', () => setMod({ style: styleInput.value }));
  function setMod(p: Partial<ModeratorPrefs>) {
    audio.click();
    api.send({ t: 'moderator', prefs: p });
  }
  function openMod() {
    audio.click();
    modBody = h('div.modal-body.mod-settings');
    styleInput.value = room?.moderator?.prefs.style || '';
    const modal = h(
      'div.modal-bg',
      {
        onclick: (e) => {
          if (e.target === modal) closeMod();
        },
      },
      h(
        'div.panel.modal',
        h(
          'div.modal-head',
          h('h2', emojiImg('🎙️', 28), ' ', t('moderator.title')),
          h('button.btn.ghost.small', { onclick: closeMod }, t('common.close')),
        ),
        modBody,
      ),
    );
    modModal = modal;
    document.body.append(modal);
    renderMod();
  }
  function closeMod() {
    // a wish typed but not confirmed yet is kept
    if (modModal && room?.moderator && styleInput.value !== room.moderator.prefs.style)
      api.send({ t: 'moderator', prefs: { style: styleInput.value } });
    modModal?.remove();
    modModal = null;
    modBody = null;
  }
  function renderMod() {
    const info = room?.moderator;
    if (!modBody) return;
    if (!info) return closeMod();
    const p = info.prefs;
    const choice = (on: boolean, label: Child, onclick: () => void) =>
      h(`button.btn.small${on ? '.cyan' : '.ghost'}`, { onclick }, label);
    clear(modBody).append(
      h('div.muted', t('moderator.intro')),
      info.limited ? h('div.warn', t('moderator.limited')) : '',
      h(
        'div.mod-row',
        h('div.mod-label', t('moderator.title')),
        h(
          'div.row.wrap',
          choice(p.on, t('moderator.on'), () => setMod({ on: true })),
          choice(!p.on, t('moderator.off'), () => setMod({ on: false })),
        ),
      ),
      h(
        'div.mod-row',
        h('div.mod-label', t('moderator.mood')),
        h(
          'div.row.wrap',
          info.moods.map((m) => choice(p.mood === m.id, m.name, () => setMod({ mood: m.id }))),
        ),
      ),
      h(
        'div.mod-row',
        h('div.mod-label', t('moderator.talk')),
        h(
          'div.row.wrap',
          [1, 2, 3].map((n) =>
            choice(p.talk === n, t(`moderator.talkLevels.${n}`), () => setMod({ talk: n })),
          ),
        ),
      ),
      info.voices
        ? h(
            'div.mod-row',
            h('div.mod-label', t('moderator.voice')),
            h(
              'div.row.wrap',
              info.voices.map((v) => choice(p.voice === v, v, () => setMod({ voice: v }))),
            ),
          )
        : h(
            'div.muted',
            t(info.speech === 'browser' ? 'moderator.browserVoice' : 'moderator.noVoice'),
          ),
      // without any voice the bubble is all there is – no switch then
      info.speech !== 'off'
        ? h(
            'div.mod-row',
            h('div.mod-label', t('moderator.subtitles')),
            h(
              'div.row.wrap',
              choice(p.subtitles, t('moderator.on'), () => setMod({ subtitles: true })),
              choice(!p.subtitles, t('moderator.off'), () => setMod({ subtitles: false })),
            ),
          )
        : '',
      info.speech === 'browser' && !p.subtitles ? h('div.warn', t('moderator.subtitlesHint')) : '',
      h('div.mod-row', h('div.mod-label', t('moderator.style')), styleInput),
      h(
        'div.row',
        h(
          'button.btn.yellow',
          {
            disabled: !p.on || info.limited,
            onclick: () => {
              setMod({ style: styleInput.value });
              api.send({ t: 'moderatorTest' });
            },
          },
          emojiImg('🎙️', 20),
          t('moderator.test'),
        ),
      ),
    );
  }

  return {
    update(r: HostRoomMsg) {
      const first = !room;
      const prevGame = room?.selectedGame;
      room = r;
      if (r.joinUrl !== lastQrUrl) {
        lastQrUrl = `${r.joinUrl}`;
      }
      // the QR code leads straight into this lobby: <joinUrl>/join/<code>
      const joinWithCode = `${r.joinUrl}/join/${r.code}`;
      if (qrImg.dataset.url !== joinWithCode) {
        qrImg.dataset.url = joinWithCode;
        qrImg.src = `/api/host/qr.svg?url=${encodeURIComponent(joinWithCode)}`;
      }
      urlEl.textContent = r.joinUrl.replace(/^https?:\/\//, '');
      codeEl.textContent = r.code;
      warnEl.classList.toggle('hidden', !/\/\/(localhost|127\.)/.test(r.joinUrl));
      discordBtn.classList.toggle('hidden', !r.discord);
      discordBtn.classList.toggle('ghost', !!r.discord?.hidden);
      discordBtn.classList.toggle('cyan', !!r.discord && !r.discord.hidden);
      discordBtn.title = t(r.discord?.hidden ? 'lobby.discordOff' : 'lobby.discordOn');
      discordBtn.setAttribute('aria-label', discordBtn.title);
      sfwBtn.classList.toggle('hidden', r.sfwLocked);
      sfwBtn.classList.toggle('cyan', !r.sfw);
      sfwBtn.classList.toggle('ghost', r.sfw);
      sfwBtn.classList.toggle('off', r.sfw);
      sfwBtn.title = t(r.sfw ? 'lobby.sfwOn' : 'lobby.sfwOff');
      sfwBtn.setAttribute('aria-label', sfwBtn.title);
      sfwBtn.setAttribute('aria-pressed', String(!r.sfw));
      modBtn.classList.toggle('hidden', !r.moderator);
      modBtn.classList.toggle('cyan', !!r.moderator?.prefs.on);
      modBtn.classList.toggle('ghost', !r.moderator?.prefs.on);
      renderMod();
      renderPlayers();
      renderPicker();
      newProfilesBtn.classList.toggle('cyan', r.newProfiles);
      newProfilesBtn.classList.toggle('ghost', !r.newProfiles);
      newProfilesBtn.title = t(r.newProfiles ? 'lobby.newProfilesOn' : 'lobby.newProfilesOff');
      newProfilesBtn.setAttribute('aria-label', newProfilesBtn.title);
      newProfilesBtn.setAttribute('aria-pressed', String(r.newProfiles));
      if (first || prevGame !== r.selectedGame) {
        const sel = r.games.find((g) => g.id === r.selectedGame);
        // picked (here or on the VIP remote) a game that has no content in this language yet
        if (!first && sel?.untranslated)
          toast(untranslatedText(), { cls: 'err', icon: emojiImg('🌍', 28), ms: 7000 });
        if (!schemas[r.selectedGame] && !sel?.untranslated)
          api.send({ t: 'settings', gameId: r.selectedGame });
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
        for (const f of m.schema) {
          if (v[f.key] === undefined && f.type !== 'info') v[f.key] = f.default;
          // options can disappear (SFW lobby: no 18+ sets)
          if (f.type === 'multi' && Array.isArray(v[f.key])) {
            const kept = (v[f.key] as string[]).filter((x) => f.options.some((o) => o.value === x));
            v[f.key] = kept.length ? kept : f.default;
          }
        }
      } else values[m.gameId] = initialValues(m.schema, m.values);
      if (room?.selectedGame === m.gameId) renderSettings();
    },
    destroy() {
      closeMod();
    },
  };
}
