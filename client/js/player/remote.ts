import { h, clear, append, type Child } from '../common/dom.js';
import { t } from '../common/i18n.js';
import { emojiImg, gameIcon, iconText } from '../common/pixel.js';
import { settingsForm, initialValues, settingsValid } from '../common/settings.js';
import { confirmBtn, betaBadge, favButton, trackName } from '../common/ui.js';
import type {
  HostToServer,
  ModeratorPrefs,
  PlayerRoomMsg,
  PlayerToServer,
  SchemaField,
  Settings,
  SettingsMsg,
} from '/shared/protocol.js';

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
 * The lobby owner also gets a submenu with the AI moderator settings (like the TV's 🎙️ modal),
 * in every phase, so it can be tuned while playing.
 */
export function createRemote({
  send,
  room,
}: {
  send: (m: PlayerToServer) => void;
  room: () => PlayerRoomMsg | null;
}): Remote {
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
  /** main panel or the AI moderator submenu */
  let view: 'main' | 'mod' = 'main';
  /** the moderator info the submenu shows (re-rendered only when it changes – keeps the typing) */
  let lastMod = '';
  const styleInput = h('textarea.input.mod-style', {
    maxlength: '300',
    rows: '2',
    placeholder: t('moderator.stylePlaceholder'),
    spellcheck: 'true',
  }) as HTMLTextAreaElement;
  styleInput.addEventListener('change', () => setMod({ style: styleInput.value }));
  const setMod = (prefs: Partial<ModeratorPrefs>) => vip({ t: 'moderator', prefs });

  // TV sound: built once and updated in place – the lobby panel re-renders often, a slider being
  // dragged must not be replaced (or moved) under the finger
  const musicTrack = h('span.remote-track-name');
  const musicToggle = h('button.btn.small.ghost', { onclick: () => vip({ t: 'music' }) });
  const musicPct = h('span.remote-music-pct');
  let dragging = false;
  let volTimer: ReturnType<typeof setTimeout> | null = null;
  let volSentAt = 0;
  const sendVol = () => {
    volTimer = null;
    volSentAt = Date.now();
    vip({ t: 'musicVol', vol: Number(musicSlider.value) });
  };
  const musicSlider = h('input.music-slider', {
    type: 'range',
    min: '0',
    max: '100',
    step: '10',
    'aria-label': t('music.volume'),
    oninput: () => {
      const v = Number(musicSlider.value);
      musicSlider.style.setProperty('--fill', `${v}%`);
      musicPct.textContent = `${v}%`;
      // at most ~8 commands a second while dragging, the last value always goes out
      if (!volTimer) volTimer = setTimeout(sendVol, Math.max(0, 120 - (Date.now() - volSentAt)));
    },
  }) as HTMLInputElement;
  musicSlider.addEventListener('pointerdown', () => {
    dragging = true;
  });
  for (const ev of ['pointerup', 'pointercancel', 'change'])
    musicSlider.addEventListener(ev, () => {
      dragging = false;
      updateSound();
    });
  const sfxToggle = h(
    'button.btn.small.ghost',
    { onclick: () => vip({ t: 'sfx' }) },
    emojiImg('🔊', 18),
    t('remote.sfx'),
  );
  const trackLine = h(
    'div.remote-track',
    emojiImg('🎶', 18),
    h('span.muted', t('music.nowPlaying')),
    musicTrack,
  );
  const sound = h(
    'div.remote-sound',
    trackLine,
    h('div.remote-music-row', musicToggle, musicSlider, musicPct),
    h('div.row.wrap', sfxToggle),
  );
  /** the room message without the music state: a volume echo alone doesn't re-render the panel */
  let lastRoomKey = '';
  const roomKey = (r: PlayerRoomMsg) =>
    JSON.stringify({ ...r, vip: r.vip && { ...r.vip, music: undefined } });

  /** Shows the TV's music as it reported it (until it did: just the on/off switch). */
  function updateSound() {
    const m = room()?.vip?.music;
    for (const el of [trackLine, musicSlider, musicPct]) el.classList.toggle('hidden', !m);
    if (!m) {
      clear(musicToggle).append(emojiImg('🎵', 18), t('remote.music'));
      return;
    }
    musicTrack.textContent = trackName(m.track);
    clear(musicToggle).append(emojiImg(m.muted ? '🔇' : '🎵', 18));
    musicToggle.title = t(m.muted ? 'music.unmute' : 'music.mute');
    musicToggle.setAttribute('aria-label', musicToggle.title);
    if (dragging || volTimer) return;
    musicSlider.value = String(m.vol);
    musicSlider.style.setProperty('--fill', `${m.vol}%`);
    musicPct.textContent = `${m.vol}%`;
  }

  /** a wish typed but not confirmed yet is kept (as on the TV) */
  function flushStyle() {
    const info = room()?.vip?.moderator;
    if (view === 'mod' && info && styleInput.value !== info.prefs.style)
      setMod({ style: styleInput.value });
  }

  function openMod() {
    styleInput.value = room()?.vip?.moderator?.prefs.style || '';
    view = 'mod';
    render();
  }

  function closeMod() {
    flushStyle();
    view = 'main';
    lastPhase = null;
    render();
  }

  function close() {
    flushStyle();
    view = 'main';
    sheet?.remove();
    sheet = null;
  }

  function open() {
    body = h('div.sheet-body.remote');
    const bg = h(
      'div.sheet-bg',
      {
        onclick: (e) => {
          if (e.target === bg) close();
        },
      },
      h('div.panel.sheet', h('button.btn.ghost.small.sheet-close', { onclick: close }, '✕'), body),
    );
    sheet = bg;
    document.body.append(bg);
    lastPhase = null;
    view = 'main';
    render();
  }

  function render(): void {
    const r = room();
    if (!sheet || !r?.vip) return;
    if (view === 'mod') return renderMod();
    const remote = r.vip;
    const keepScroll = body.scrollTop;
    lastPhase = r.phase;
    lastGame = r.selectedGame;
    lastPaused = r.paused;
    clear(body).append(h('h2', emojiImg('⭐', 22), ` ${t('remote.title')}`));
    updateSound();

    if (r.phase === 'lobby') {
      const games = h('div.remote-games');
      for (const g of remote.games) {
        // no content in this language yet: greyed out (the TV explains it when picked)
        games.append(
          h(
            `button.card.remote-game${g.id === r.selectedGame ? '.selected' : ''}${g.untranslated ? '.untranslated' : ''}`,
            {
              onclick: () => vip({ t: 'select', gameId: g.id }),
            },
            gameIcon(g.id, 28, g.icon),
            h('span', g.name, betaBadge(g.beta)),
            favButton(g.favorite, () => vip({ t: 'favorite', gameId: g.id, on: !g.favorite })),
          ),
        );
      }
      const gid = r.selectedGame;
      const untranslated = !!remote.games.find((g) => g.id === gid)?.untranslated;
      const form = h('div.settings');
      const startBtn = h(
        'button.btn.block.yellow',
        {
          onclick: () => vip({ t: 'start', gameId: gid, settings: values[gid] }),
        },
        emojiImg('▶️', 20),
        t('lobby.start'),
      );
      const refresh = () => {
        startBtn.disabled = untranslated || !settingsValid(schemas[gid], values[gid]);
      };
      if (untranslated)
        form.append(
          h('div.untranslated-hint', t('lobby.untranslatedText', { language: t('_language') })),
        );
      else if (schemas[gid])
        settingsForm(form, gid, schemas[gid], values[gid], { onChange: refresh });
      else {
        form.append(h('div.muted.blink', t('common.loading')));
        vip({ t: 'settings', gameId: gid });
      }
      refresh();
      const teams = r.teams;
      const teamMode = teams?.optional
        ? h(
            'div.row.wrap',
            [false, true].map((on) =>
              h(
                `button.btn.small${teams.enabled === on ? '.selected' : '.ghost'}`,
                {
                  onclick: () => vip({ t: 'teamMode', on }),
                },
                t(on ? 'lobby.modeTeams' : 'lobby.modeFfa'),
              ),
            ),
          )
        : null;
      const teamTools = teams?.enabled
        ? h(
            'div.row.wrap',
            h(
              'button.btn.small.ghost',
              {
                onclick: () => vip({ t: 'teamCount', n: teams.count - 1 }),
                disabled: teams.count <= teams.min,
              },
              '−',
            ),
            h('span', t('lobby.teamCount', { n: teams.count })),
            h(
              'button.btn.small.ghost',
              {
                onclick: () => vip({ t: 'teamCount', n: teams.count + 1 }),
                disabled: teams.count >= teams.max,
              },
              '+',
            ),
            h(
              'button.btn.small.ghost',
              { onclick: () => vip({ t: 'shuffleTeams' }) },
              emojiImg('🎲', 18),
              t('lobby.shuffleTeams'),
            ),
          )
        : null;
      // Discord bot online: show/hide this lobby in the Discord channels
      const discord = remote.discord
        ? h(
            `button.btn.small${remote.discord.hidden ? '.ghost' : '.selected'}`,
            {
              onclick: () => vip({ t: 'discord', hidden: !remote.discord!.hidden }),
            },
            emojiImg('📣', 18),
            t('lobby.discordShow'),
            remote.discord.hidden ? ' ✕' : ' ✓',
          )
        : null;
      // big parties: lock new profiles (existing profiles and guests only)
      const newProfiles = h(
        `button.btn.small${remote.newProfiles ? '.selected' : '.ghost'}`,
        {
          onclick: () => vip({ t: 'newProfiles', on: !remote.newProfiles }),
        },
        emojiImg('🆕', 18),
        t('lobby.newProfiles'),
        remote.newProfiles ? ' ✓' : ' ✕',
      );
      // 18+ content (default) or SFW – not for VIPs the admin limited to SFW
      const adult = remote.sfwLocked
        ? null
        : h(
            `button.btn.small${remote.sfw ? '.ghost' : '.selected'}`,
            {
              onclick: () => vip({ t: 'sfw', on: !remote.sfw }),
            },
            emojiImg('🔞', 18),
            t('lobby.adult'),
            remote.sfw ? ' ✕' : ' ✓',
          );
      // append() skips the missing parts (the DOM's own append would print "null")
      append(body, [
        h(
          'div.remote-code',
          h('span.muted', t('lobby.code')),
          h('b', remote.code),
          h('button.btn.small.ghost', { onclick: () => vip({ t: 'newCode' }) }, t('lobby.newCode')),
        ),
        // the switches get their own (wrapping) row – on a phone they don't fit next to the code
        append(h('div.remote-switches'), [discord, newProfiles, adult]),
        h('h3', t('lobby.chooseGame')),
        games,
        teamMode,
        teamTools,
        h('h3', t('lobby.settings')),
        form,
        startBtn,
        confirmBtn('btn.block.red', t('lobby.close'), () => vip({ t: 'closeLobby' })),
      ]);
    } else if (r.phase === 'game') {
      append(body, [
        remote.pausable
          ? r.paused
            ? h(
                'button.btn.block.yellow',
                { onclick: () => vip({ t: 'resume' }) },
                ...iconText(t('game.resume')),
              )
            : h(
                'button.btn.block.ghost',
                { onclick: () => vip({ t: 'pause' }) },
                ...iconText(t('game.pause')),
              )
          : null,
        r.paused
          ? null
          : h(
              'button.btn.block.cyan',
              { onclick: () => vip({ t: 'next' }) },
              ...iconText(t('game.skip')),
            ),
        confirmBtn('btn.block.red', t('game.abort'), () => vip({ t: 'abort' })),
      ]);
    } else {
      append(body, [
        h('button.btn.block.cyan', { onclick: () => vip({ t: 'next' }) }, t('common.next')),
        remote.canAgain
          ? h(
              'button.btn.block.yellow',
              { onclick: () => vip({ t: 'again' }) },
              t('statsScreen.again'),
            )
          : null,
        h('button.btn.block.ghost', { onclick: () => vip({ t: 'lobby' }) }, t('statsScreen.lobby')),
      ]);
    }
    // AI moderator (lobby owner only, server with an API key): its settings in a submenu
    const mod = remote.moderator;
    if (mod)
      body.append(
        h(
          `button.btn.block${mod.prefs.on ? '.cyan' : '.ghost'}`,
          { onclick: openMod },
          emojiImg('🎙️', 20),
          ` ${t('moderator.title')}`,
          mod.prefs.on ? ' ✓' : ' ✕',
        ),
      );
    body.append(h('h3', t('remote.sound')), sound);
    requestAnimationFrame(() => {
      body.scrollTop = keepScroll;
    });
  }

  /** The AI moderator submenu: everything the TV's 🎙️ modal offers. */
  function renderMod(): void {
    const info = room()?.vip?.moderator;
    if (!info) {
      view = 'main';
      return render();
    }
    lastMod = JSON.stringify(info);
    const p = info.prefs;
    // the TV (or another tab) changed the wish: show it – unless it is being typed right now
    if (document.activeElement !== styleInput && styleInput.value !== p.style)
      styleInput.value = p.style;
    const choice = (on: boolean, label: Child, onclick: () => void) =>
      h(`button.btn.small${on ? '.cyan' : '.ghost'}`, { onclick }, label);
    clear(body).append(
      h('button.btn.small.ghost', { onclick: closeMod }, `← ${t('common.back')}`),
      h('h2', emojiImg('🎙️', 22), ` ${t('moderator.title')}`),
      append(h('div.mod-settings'), [
        h('div.muted', t('moderator.intro')),
        info.limited ? h('div.warn', t('moderator.limited')) : null,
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
          : null,
        info.speech === 'browser' && !p.subtitles
          ? h('div.warn', t('moderator.subtitlesHint'))
          : null,
        h('div.mod-row', h('div.mod-label', t('moderator.style')), styleInput),
        h(
          'button.btn.block.yellow',
          {
            disabled: !p.on || info.limited,
            onclick: () => {
              setMod({ style: styleInput.value });
              vip({ t: 'moderatorTest' });
            },
          },
          emojiImg('🎙️', 20),
          t('moderator.test'),
        ),
      ]),
    );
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
      updateSound();
      const key = roomKey(r);
      if (key === lastRoomKey) return;
      lastRoomKey = key;
      if (view === 'mod') {
        if (JSON.stringify(r.vip.moderator ?? null) !== lastMod) render();
        return;
      }
      if (
        r.phase !== lastPhase ||
        r.selectedGame !== lastGame ||
        r.paused !== lastPaused ||
        r.phase === 'lobby'
      )
        render();
    },
    onSettings(m: SettingsMsg) {
      schemas[m.gameId] = m.schema;
      values[m.gameId] = values[m.gameId] || initialValues(m.schema, m.values);
      if (view === 'main' && room()?.selectedGame === m.gameId) render();
    },
  };
}
