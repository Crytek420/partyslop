import { h, clear, type Child } from '../common/dom.js';
import { t, locale } from '../common/i18n.js';
import { emojiImg } from '../common/pixel.js';
import type { AdminModerator, ModUsageCounters } from '/shared/protocol.js';

type Call = (
  method: string,
  url: string,
  body?: unknown,
) => Promise<{ ok: boolean; error?: string; [k: string]: unknown }>;

/** the result of "Verbindung testen" (kept across the polls) */
let check: {
  running: boolean;
  result?: { ok: boolean; text?: string; ms: number; audio?: boolean; error?: string };
} = { running: false };
let lastData: AdminModerator | null = null;

const num = (n: number) => n.toLocaleString(locale());
const usd = (n: number) =>
  n === 0
    ? '0 $'
    : n < 0.01
      ? `${n.toLocaleString(locale(), { maximumSignificantDigits: 2 })} $`
      : `${n.toLocaleString(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;
const time = (ts: number) =>
  new Date(ts).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
const dateTime = (ts: number) =>
  new Date(ts).toLocaleString(locale(), {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

function bar(value: number, max: number, cls = ''): HTMLElement {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return h(`div.admin-bar${cls}`, h('div', { style: { width: `${pct}%` } }));
}

/**
 * The AI moderator on the admin page: which APIs are set up, the limit, what was used (today, 30
 * days, in total, per day / game / VIP), the estimated cost and the last comments.
 */
export function renderModerator(el: HTMLElement, m: AdminModerator, call: Call) {
  lastData = m;
  clear(el);
  // ------------------------------------------------ status + APIs
  const speech =
    m.speech === 'openai'
      ? t('moderator.admin.speechOpenai', { model: m.ttsModel ?? '' })
      : m.speech === 'browser'
        ? t('moderator.admin.speechBrowser')
        : t('moderator.admin.speechOff');
  if (m.enabled) {
    el.append(
      h(
        'div.row.wrap.admin-mod-status',
        h(
          'span.grow',
          h('b', emojiImg('🟢', 14), ` ${t('moderator.admin.active')}: `),
          `${m.provider === 'anthropic' ? 'Claude' : m.provider === 'openai' ? 'OpenAI' : m.provider} · ${m.model}${m.effort ? ` (effort ${m.effort})` : ''} · ${speech}`,
        ),
        h(
          'button.btn.small.yellow',
          { disabled: check.running, onclick: () => runCheck(el, call) },
          emojiImg('🔌', 14),
          ` ${t(check.running ? 'moderator.admin.checking' : 'moderator.admin.check')}`,
        ),
      ),
    );
  } else {
    el.append(
      h(
        'div',
        h(
          'b',
          emojiImg('⚪', 14),
          ` ${t(m.switchedOff ? 'moderator.admin.switchedOff' : 'moderator.admin.off')}`,
        ),
      ),
    );
  }
  if (check.result) {
    const r = check.result;
    el.append(
      h(
        `div.admin-mod-check${r.ok ? '' : '.err'}`,
        r.ok
          ? `✓ ${t('moderator.admin.checkOk', { ms: num(r.ms) })}${r.audio ? ` · ${t('moderator.admin.checkVoice')}` : ''}: „${r.text}“`
          : `✕ ${r.error}`,
      ),
    );
  }
  el.append(
    h(
      'table.admin-table',
      h(
        'tr',
        h('th', t('moderator.admin.api')),
        h('th', t('moderator.admin.key')),
        h('th', t('moderator.admin.usedFor')),
      ),
      m.apis.map((a) =>
        h(
          'tr',
          h('td', a.name),
          h(
            'td',
            a.configured
              ? h('span', '✓ ', h('code', a.keyHint ?? ''))
              : h(
                  'span.muted',
                  `✕ ${t('moderator.admin.notSet', { env: a.id === 'anthropic' ? 'ANTHROPIC_API_KEY' : 'OPENAI_API_KEY' })}`,
                ),
          ),
          h(
            'td',
            a.usedFor.length
              ? a.usedFor.map((u) => t(`moderator.admin.use.${u}`)).join(' + ')
              : h('span.muted', '–'),
          ),
        ),
      ),
    ),
  );
  if (m.enabled && m.speech === 'off') el.append(h('div.muted', t('moderator.admin.voiceHint')));
  if (!m.enabled && !m.total) return void el.append(h('div.muted', t('moderator.admin.setupHint')));

  // ------------------------------------------------ limit
  const lim = m.limit;
  const limitRow = (label: string, used: number, max: number) =>
    h(
      'div.row.admin-mod-limit',
      h('span.admin-mod-label', label),
      max > 0 ? bar(used, max, used >= max ? '.full' : '') : '',
      h(
        'span',
        max > 0 ? `${num(used)} / ${num(max)}` : `${num(used)} (${t('moderator.admin.noLimit')})`,
      ),
    );
  el.append(
    h('h3', t('moderator.admin.limit')),
    limitRow(t('moderator.admin.thisHour'), lim.hour, lim.perHour),
    limitRow(t('moderator.admin.today'), lim.day, lim.perDay),
  );
  if (lim.reached) el.append(h('div.err', t('moderator.limited')));

  // ------------------------------------------------ usage: today / 30 days / total
  const cols: [string, ModUsageCounters | null][] = [
    [t('moderator.admin.today'), m.today],
    [t('moderator.admin.last30'), m.last30],
    [
      m.total
        ? t('moderator.admin.totalSince', {
            date: new Date(m.total.since).toLocaleDateString(locale()),
          })
        : t('moderator.admin.total'),
      m.total,
    ],
  ];
  const rows: [string, (c: ModUsageCounters) => Child][] = [
    [t('moderator.admin.comments'), (c) => `${num(c.said)} / ${num(c.comments)}`],
    [t('moderator.admin.calls'), (c) => num(c.calls)],
    [t('moderator.admin.tokens'), (c) => `${num(c.inTokens)} / ${num(c.outTokens)}`],
    [t('moderator.admin.images'), (c) => num(c.images)],
    [
      t('moderator.admin.voice'),
      (c) =>
        c.ttsCalls ? `${num(c.ttsCalls)} · ${num(c.ttsChars)} ${t('moderator.admin.chars')}` : '–',
    ],
    [t('moderator.admin.errors'), (c) => num(c.errors)],
    [t('moderator.admin.spoilers'), (c) => num(c.spoilers)],
    [t('moderator.admin.cost'), (c) => h('b', usd(c.costUsd))],
  ];
  el.append(
    h('h3', t('moderator.admin.usage')),
    h(
      'table.admin-table.admin-mod-usage',
      h(
        'tr',
        h('th', ''),
        cols.map(([label]) => h('th', label)),
      ),
      rows.map(([label, f]) =>
        h(
          'tr',
          h('td', label),
          cols.map(([, c]) => h('td', c ? f(c) : '–')),
        ),
      ),
    ),
  );
  el.append(
    h(
      'div.muted.admin-mod-prices',
      m.prices
        ? t('moderator.admin.prices', { in: m.prices.in, out: m.prices.out, tts: m.prices.tts })
        : t('moderator.admin.noPrices'),
    ),
  );

  // ------------------------------------------------ the last 14 days
  const maxDay = Math.max(1, ...m.days.map((d) => d.comments));
  el.append(
    h('h3', t('moderator.admin.days')),
    h(
      'div.admin-mod-days',
      m.days.map((d) =>
        h(
          'div.admin-mod-day',
          { title: `${d.day}: ${num(d.said)} / ${num(d.comments)} · ${usd(d.costUsd)}` },
          h(
            'div.admin-mod-col',
            h('div', { style: { height: `${(d.comments / maxDay) * 100}%` } }),
          ),
          h('div.admin-mod-dlabel', d.day.slice(8)),
          h('div.admin-mod-dcost', d.comments ? usd(d.costUsd) : ''),
        ),
      ),
    ),
  );

  // ------------------------------------------------ per game / per VIP
  const table = (
    title: string,
    list: { name: string; comments: number; said: number; costUsd: number }[],
  ) =>
    list.length
      ? [
          h('h3', title),
          h(
            'table.admin-table',
            h(
              'tr',
              h('th', ''),
              h('th', t('moderator.admin.comments')),
              h('th', t('moderator.admin.cost')),
            ),
            list
              .slice(0, 10)
              .map((g) =>
                h(
                  'tr',
                  h('td', g.name),
                  h('td', `${num(g.said)} / ${num(g.comments)}`),
                  h('td', usd(g.costUsd)),
                ),
              ),
          ),
        ]
      : [];
  el.append(
    h(
      'div.admin-mod-split',
      h('div', table(t('moderator.admin.byGame'), m.games)),
      h('div', table(t('moderator.admin.byVip'), m.vips)),
    ),
  );

  // ------------------------------------------------ last comments
  if (m.lastError)
    el.append(
      h(
        'div.err',
        `${t('moderator.admin.lastError')} (${dateTime(m.lastError.at)}): ${m.lastError.message}`,
      ),
    );
  if (m.recent.length) {
    el.append(
      h('h3', t('moderator.admin.recent')),
      h(
        'table.admin-table.admin-mod-recent',
        h(
          'tr',
          ['when', 'where', 'what', 'text', 'ms', 'tokens', 'cost'].map((k) =>
            h('th', t(`moderator.admin.col.${k}`)),
          ),
        ),
        m.recent.map((r) =>
          h(
            'tr',
            h('td', time(r.at)),
            h('td', `${r.lobby}${r.vip ? ` · ${r.vip}` : ''}`),
            h(
              'td',
              `${r.game ? t(`${r.game}.name`) : '–'} · ${r.kind}`,
              r.image ? [' ', emojiImg('🖼', 14)] : null,
            ),
            h(
              'td',
              h(`span.admin-mod-outcome.${r.outcome}`, t(`moderator.admin.outcome.${r.outcome}`)),
              r.audio ? [' ', emojiImg('🔊', 14)] : '',
              ' ',
              r.text ? h('span', r.text) : '',
              r.error ? h('div.err', r.error) : '',
            ),
            h('td', num(r.ms)),
            h('td', r.inTokens ? `${num(r.inTokens)} / ${num(r.outTokens)}` : '–'),
            h('td', usd(r.costUsd)),
          ),
        ),
      ),
    );
  }
}

async function runCheck(el: HTMLElement, call: Call) {
  check = { running: true };
  if (lastData) renderModerator(el, lastData, call);
  const r = await call('POST', '/api/admin/moderator/check');
  check = {
    running: false,
    result:
      r.ok || r.error !== 'moderator_off'
        ? (r as typeof check.result)
        : { ok: false, ms: 0, error: t('moderator.admin.off') },
  };
  if (!r.ok && !check.result?.error)
    check.result = { ok: false, ms: 0, error: r.error || t('admin.error') };
  if (lastData) renderModerator(el, lastData, call);
}
