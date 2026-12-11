import { h, clear, toast } from '../common/dom.js';
import { t, locale } from '../common/i18n.js';
import { emojiImg } from '../common/pixel.js';
import { confirmBtn } from '../common/ui.js';
import type { AdminMusic, AdminMusicSong } from '/shared/protocol.js';

type Call = (
  method: string,
  url: string,
  body?: unknown,
) => Promise<{ ok: boolean; error?: string; [k: string]: unknown }>;

type Filter = 'all' | 'errors' | 'missing' | 'ready';

/** kept across the polls (the panel is rebuilt every few seconds) */
const state = {
  filter: 'all' as Filter,
  search: '',
  cookieText: '',
  cookieErr: '',
  testing: false,
  updating: false,
  /** the song whose "other video" field is open, and what was typed there */
  video: null as { key: string; value: string } | null,
  showAll: false,
};

/** rows shown before "show all" (the built-in lists alone have hundreds of songs) */
const MAX_ROWS = 50;

const STATUS_ICON: Record<AdminMusicSong['status'], string> = {
  ready: '✅',
  resolved: '▶️',
  error: '❌',
  downloading: '⬇️',
  resolving: '🔎',
  pending: '⏳',
};

function bytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

function duration(s: number | null): string {
  if (!s) return '';
  return `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
}

function inDays(ts: number): string {
  const d = Math.round((ts - Date.now()) / 86_400_000);
  return d < 0
    ? t('admin.music.cookies.expired')
    : d === 0
      ? t('admin.music.cookies.expiresToday')
      : t('admin.music.cookies.expiresIn', { n: d });
}

function ago(ts: number): string {
  return new Date(ts).toLocaleString(locale(), {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function bar(value: number, max: number): HTMLElement {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return h('div.admin-bar', h('div', { style: { width: `${pct}%` } }));
}

/** a translated error code of the server, or the generic error */
function errorText(group: string, code: string | undefined): string {
  const key = `admin.music.${group}.${code}`;
  const s = t(key);
  return s === key ? t('admin.error') : s;
}

const isError = (s: AdminMusicSong) => s.status === 'error';
const isWaiting = (s: AdminMusicSong) =>
  s.status === 'pending' || s.status === 'downloading' || s.status === 'resolving';

/**
 * Song Quiz on the admin page: the yt-dlp downloads (status, queue, update), the YouTube cookies of
 * a (Premium) account (upload, test, remove) and every song – with retry / search again / pick
 * another video for songs that failed or matched the wrong video.
 */
export function renderMusic(
  el: HTMLElement,
  m: AdminMusic | null,
  call: Call,
  refresh: () => void,
) {
  // don't rebuild while the admin is typing in the panel
  const active = document.activeElement;
  if (active && el.contains(active) && active.matches('input, textarea')) return;
  clear(el);
  if (!m) return void el.append(h('div.muted', t('admin.music.off')));

  const act = async (url: string, body?: unknown) => {
    const r = await call('POST', url, body ?? {});
    if (!r.ok) toast(errorText('errors', r.error), { cls: 'err' });
    refresh();
    return r;
  };

  // ------------------------------------------------ yt-dlp + queue
  const ready = m.songs.filter((s) => s.play).length;
  const failed = m.songs.filter((s) => s.status === 'error').length;
  el.append(
    h(
      'div.row.wrap.admin-music-status',
      m.version
        ? h('span', h('span.dot.on'), `yt-dlp `, h('b', m.version))
        : h('span.err', emojiImg('⚠️', 14), ` ${t('admin.music.noYtdlp')}`),
      h(
        'span.chip',
        { title: t(`admin.music.modeHint.${m.mode}`) },
        `${t('admin.music.mode')}: ${t(`admin.music.modes.${m.mode}`)}`,
      ),
      h('span', t('admin.music.playable', { n: ready, total: m.songs.length })),
      failed ? h('span.err', t('admin.music.failed', { n: failed })) : '',
      m.bytes ? h('span.muted', bytes(m.bytes)) : '',
      m.running || m.queued
        ? h(
            'span.admin-music-busy',
            emojiImg('⏳', 14),
            ` ${t('admin.music.queue', { running: m.running, queued: m.queued })}`,
          )
        : '',
    ),
  );
  if (m.version)
    el.append(
      h(
        'div.row.wrap.admin-music-actions',
        m.mode !== 'stream' || m.songs.some((s) => !s.videoId)
          ? h(
              'button.btn.small.cyan',
              {
                title: t('admin.music.preloadHint'),
                onclick: () => act('/api/admin/music/preload'),
              },
              emojiImg('⬇️', 14),
              ` ${t('admin.music.preload')}`,
            )
          : '',
        failed
          ? h(
              'button.btn.small.yellow',
              { onclick: () => act('/api/admin/music/retry-failed') },
              emojiImg('🔁', 14),
              ` ${t('admin.music.retryFailed', { n: failed })}`,
            )
          : '',
        h(
          'button.btn.small.ghost',
          {
            disabled: state.updating,
            title: t('admin.music.updateHint'),
            onclick: async () => {
              state.updating = true;
              refresh();
              const r = await call('POST', '/api/admin/music/update', {});
              state.updating = false;
              toast(`yt-dlp: ${r.message || r.version || t('admin.error')}`, {
                cls: r.ok ? '' : 'err',
              });
              refresh();
            },
          },
          emojiImg('🔄', 14),
          ` ${t(state.updating ? 'admin.music.updating' : 'admin.music.update')}`,
        ),
      ),
    );

  // per list: how much of it is playable
  if (m.lists.length > 1)
    el.append(
      h(
        'div.admin-music-lists',
        m.lists.map((l) =>
          h(
            'div.admin-content-row',
            h('div.admin-content-game', emojiImg(l.icon, 16), ` ${l.title}`),
            bar(l.ready, l.total),
            h('div.admin-content-num', `${l.ready} / ${l.total}`),
            l.failed ? h('div.err', t('admin.music.failed', { n: l.failed })) : h('div'),
          ),
        ),
      ),
    );

  el.append(cookiesBox(m, call, refresh), songsBox(m, act, refresh));
}

// ------------------------------------------------------------------ cookies

function cookiesBox(m: AdminMusic, call: Call, refresh: () => void): HTMLElement {
  const c = m.cookies;
  const box = h(
    'div.admin-music-cookies',
    h('h3', emojiImg('🍪', 16), ` ${t('admin.music.cookies.title')}`),
  );
  // what is there
  const facts: string[] = [];
  if (c.source) {
    facts.push(t('admin.music.cookies.count', { n: c.youtube }));
    facts.push(
      c.source === 'admin'
        ? t('admin.music.cookies.fromAdmin', { at: c.updatedAt ? ago(c.updatedAt) : '?' })
        : t('admin.music.cookies.fromFile', { path: c.configPath }),
    );
    if (c.expiresAt) facts.push(inDays(c.expiresAt));
  }
  const expiresSoon = c.expiresAt != null && c.expiresAt - Date.now() < 14 * 86_400_000;
  box.append(
    h(
      'div.row.wrap',
      h(
        'span.grow',
        h('span', { class: `dot${c.loggedIn && !expiresSoon ? ' on' : ''}` }),
        h(
          'b',
          t(
            !c.source
              ? 'admin.music.cookies.none'
              : c.loggedIn
                ? 'admin.music.cookies.loggedIn'
                : 'admin.music.cookies.anonymous',
          ),
        ),
        facts.length ? h('span.muted', ` · ${facts.join(' · ')}`) : '',
      ),
      m.version
        ? h(
            'button.btn.small.yellow',
            {
              disabled: state.testing,
              title: t('admin.music.cookies.testHint'),
              onclick: async () => {
                state.testing = true;
                refresh();
                await call('POST', '/api/admin/music/test', {});
                state.testing = false;
                refresh();
              },
            },
            emojiImg('🔌', 14),
            ` ${t(state.testing ? 'admin.music.cookies.testing' : 'admin.music.cookies.test')}`,
          )
        : '',
      c.source === 'admin'
        ? confirmBtn('btn.red.small', t('admin.music.cookies.remove'), async () => {
            const r = await call('DELETE', '/api/admin/music/cookies');
            if (!r.ok) toast(t('admin.error'), { cls: 'err' });
            refresh();
          })
        : '',
    ),
  );
  if (c.source && !c.loggedIn) box.append(h('div.err', t('admin.music.cookies.noLogin')));
  if (m.mode === 'stream') box.append(h('div.muted', t('admin.music.cookies.streamHint')));

  // the last test
  const r = m.test;
  if (r)
    box.append(
      h(
        `div.admin-music-test${r.ok ? '' : '.err'}`,
        emojiImg(r.ok ? (r.premium ? '⭐' : '✅') : '❌', 14),
        ' ',
        r.ok
          ? t(
              r.premium
                ? 'admin.music.cookies.okPremium'
                : r.cookies
                  ? 'admin.music.cookies.okNoPremium'
                  : 'admin.music.cookies.okAnonymous',
            )
          : t('admin.music.cookies.failed', { error: r.error ?? '?' }),
        h(
          'span.muted',
          ` · ${r.videoTitle ? `„${r.videoTitle}“ · ` : ''}${(r.ms / 1000).toFixed(1)} s · ${ago(r.at)}`,
        ),
      ),
    );

  // upload: a file or pasted text
  const err = h('div.err', state.cookieErr);
  const text = h('textarea.input.admin-music-paste', {
    rows: '4',
    spellcheck: 'false',
    placeholder: t('admin.music.cookies.paste'),
    oninput: () => {
      state.cookieText = text.value;
    },
  });
  text.value = state.cookieText;
  const save = async (body: string) => {
    const res = await call('POST', '/api/admin/music/cookies', { text: body });
    if (!res.ok) {
      state.cookieErr = errorText('cookies.errors', res.error);
    } else {
      state.cookieErr = '';
      state.cookieText = '';
      toast(t('admin.music.cookies.saved'));
    }
    text.blur();
    refresh();
  };
  const file = h('input', {
    type: 'file',
    accept: '.txt,text/plain',
    hidden: true,
    onchange: async () => {
      const f = file.files?.[0];
      if (f) await save(await f.text());
    },
  });
  const upload = h(
    'details.admin-music-upload',
    h(
      'summary',
      emojiImg('📤', 14),
      ` ${t(c.source ? 'admin.music.cookies.replace' : 'admin.music.cookies.upload')}`,
    ),
    h('div.muted', t('admin.music.cookies.how')),
    h(
      'pre.admin-music-cmd',
      'yt-dlp --cookies-from-browser firefox --cookies youtube-cookies.txt --skip-download "https://www.youtube.com/watch?v=dQw4w9WgXcQ"',
    ),
    h('div.muted', t('admin.music.cookies.private')),
    text,
    h(
      'div.row.wrap',
      h(
        'button.btn.small.yellow',
        { onclick: () => save(text.value) },
        emojiImg('💾', 14),
        ` ${t('admin.music.cookies.save')}`,
      ),
      h(
        'button.btn.small.ghost',
        { onclick: () => file.click() },
        emojiImg('📄', 14),
        ` ${t('admin.music.cookies.file')}`,
      ),
      file,
    ),
    err,
  );
  // stays open while something is typed or an error is shown
  if (state.cookieText || state.cookieErr || !c.source) upload.open = true;
  box.append(upload);
  return box;
}

// ------------------------------------------------------------------ songs

function songsBox(
  m: AdminMusic,
  act: (url: string, body?: unknown) => Promise<unknown>,
  refresh: () => void,
): HTMLElement {
  const count: Record<Filter, number> = {
    all: m.songs.length,
    errors: m.songs.filter(isError).length,
    missing: m.songs.filter((s) => !s.play).length,
    ready: m.songs.filter((s) => s.play).length,
  };
  const box = h('div.admin-music-songs', h('h3', emojiImg('🎵', 16), ` ${t('admin.music.songs')}`));
  const search = h('input.input.admin-music-search', {
    placeholder: t('admin.music.search'),
    value: state.search,
    oninput: () => {
      state.search = search.value;
      drawRows();
    },
  });
  box.append(
    h(
      'div.row.wrap.admin-music-filter',
      (['all', 'errors', 'missing', 'ready'] as Filter[]).map((f) =>
        h(
          `button.btn.small${state.filter === f ? '.cyan' : '.ghost'}`,
          {
            onclick: () => {
              state.filter = f;
              state.showAll = false;
              refresh();
            },
          },
          `${t(`admin.music.filter.${f}`)} (${count[f]})`,
        ),
      ),
      search,
    ),
  );
  const table = h('table.admin-table.admin-music-table');
  const more = h('div');
  box.append(table, more);

  function drawRows() {
    const q = state.search.trim().toLowerCase();
    const rows = m.songs
      .filter((s) =>
        state.filter === 'errors'
          ? isError(s)
          : state.filter === 'missing'
            ? !s.play
            : state.filter === 'ready'
              ? !!s.play
              : true,
      )
      .filter(
        (s) =>
          !q ||
          `${s.artist} ${s.title} ${s.list} ${s.ytTitle ?? ''} ${s.year}`.toLowerCase().includes(q),
      )
      // errors first, then by list order
      .sort((a, b) => Number(isError(b)) - Number(isError(a)));
    clear(table).append(
      h(
        'tr',
        ['', 'song', 'youtube', 'size', ''].map((k) => h('th', k ? t(`admin.music.col.${k}`) : '')),
      ),
      ...(state.showAll ? rows : rows.slice(0, MAX_ROWS)).map((s) => songRow(s, m, act, refresh)),
    );
    clear(more);
    if (!rows.length) more.append(h('div.muted', t('admin.music.noSongs')));
    else if (!state.showAll && rows.length > MAX_ROWS)
      more.append(
        h(
          'button.btn.small.ghost',
          {
            onclick: () => {
              state.showAll = true;
              drawRows();
            },
          },
          t('admin.music.showAll', { n: rows.length }),
        ),
      );
  }
  drawRows();
  return box;
}

function songRow(
  s: AdminMusicSong,
  m: AdminMusic,
  act: (url: string, body?: unknown) => Promise<unknown>,
  refresh: () => void,
): HTMLElement {
  const song = (action: string, video?: string) =>
    act('/api/admin/music/song', { key: s.key, action, video });
  const busy = isWaiting(s) && s.status !== 'pending';
  const yt = s.videoId
    ? h(
        'a',
        {
          href: `https://www.youtube.com/watch?v=${s.videoId}`,
          target: '_blank',
          rel: 'noopener noreferrer',
        },
        s.ytTitle || s.videoId,
      )
    : h('span.muted', s.play === 'local' ? t('admin.music.local') : '–');
  const actions = h('td.admin-music-act');
  if (s.play !== 'local' && m.version && !busy) {
    if (s.status === 'error')
      actions.append(
        h('button.btn.small.yellow', { onclick: () => song('retry') }, t('admin.music.retry')),
      );
    if (s.videoId && !s.manual)
      actions.append(
        confirmBtn('btn.small.ghost', t('admin.music.searchAgain'), () => song('redownload')),
      );
    if (state.video?.key === s.key) {
      const input = h('input.input.admin-music-video', {
        placeholder: t('admin.music.videoPlaceholder'),
        value: state.video.value,
        oninput: () => {
          if (state.video) state.video.value = input.value;
        },
        onkeydown: (e: KeyboardEvent) => {
          if (e.key === 'Enter') ok.click();
          if (e.key === 'Escape') cancel.click();
        },
      });
      const ok = h(
        'button.btn.small.cyan',
        {
          onclick: async () => {
            const v = input.value;
            input.blur();
            state.video = null;
            await song('video', v);
          },
        },
        'OK',
      );
      const cancel = h(
        'button.btn.small.ghost',
        {
          onclick: () => {
            state.video = null;
            input.blur();
            refresh();
          },
        },
        '✕',
      );
      actions.append(h('div.row', input, ok, cancel));
      setTimeout(() => input.focus());
    } else
      actions.append(
        h(
          'button.btn.small.ghost',
          {
            title: t('admin.music.otherVideoHint'),
            onclick: () => {
              state.video = { key: s.key, value: '' };
              refresh();
            },
          },
          t('admin.music.otherVideo'),
        ),
      );
  }
  return h(
    `tr${s.status === 'error' ? '.admin-music-bad' : ''}`,
    h('td', { title: t(`admin.music.status.${s.status}`) }, emojiImg(STATUS_ICON[s.status], 16)),
    h(
      'td',
      h('b', s.artist),
      ` – ${s.title} `,
      h('span.muted', `(${s.year}) · ${s.list}`),
      s.error ? h('div.err.admin-music-error', s.error) : '',
    ),
    h(
      'td',
      yt,
      s.manual ? h('span.muted', ` · ${t('admin.music.manual')}`) : '',
      s.duration ? h('span.muted', ` · ${duration(s.duration)}`) : '',
      !s.play && s.status !== 'error' && !isWaiting(s)
        ? h('div.muted', t('admin.music.notPlayable'))
        : '',
    ),
    h('td.muted', s.bytes ? bytes(s.bytes) : ''),
    actions,
  );
}
