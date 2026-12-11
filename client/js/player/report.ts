import { h, clear } from '../common/dom.js';
import { t } from '../common/i18n.js';
import { emojiImg } from '../common/pixel.js';
import type { ReportKind, ReportRequest, ReportResult } from '/shared/protocol.js';

/**
 * 🚩 "Problem melden" for VIP phones (always in the header): pick a category, the server answers
 * with a link to a prefilled GitHub issue. Content reports only work for content shipped with
 * partyslop – for an own set the sheet says to fix the file instead.
 */
export interface Reporter {
  open(): void;
  /** the server's answer arrived */
  onResult(m: ReportResult): void;
}

const KINDS: { kind: ReportKind; icon: string }[] = [
  { kind: 'ui', icon: '🖼️' },
  { kind: 'bug', icon: '🐞' },
  { kind: 'content', icon: '📝' },
];

export function createReporter({
  send,
  screen,
}: {
  send: (m: ReportRequest) => void;
  screen: () => string;
}): Reporter {
  let sheet: HTMLElement | null = null;
  const result = h('div.report-result');

  function close() {
    sheet?.remove();
    sheet = null;
  }

  function ask(kind: ReportKind) {
    clear(result).append(h('div.muted.blink', t('common.loading')));
    send({
      t: 'report',
      kind,
      client: {
        screen: screen(),
        ua: navigator.userAgent,
        size: `${window.innerWidth}×${window.innerHeight} @${window.devicePixelRatio}x`,
      },
    });
  }

  function open() {
    close();
    clear(result);
    const bg = h(
      'div.sheet-bg',
      {
        onclick: (e) => {
          if (e.target === bg) close();
        },
      },
      h(
        'div.panel.sheet',
        h('button.btn.ghost.small.sheet-close', { onclick: close }, '✕'),
        h(
          'div.sheet-body.report',
          h('h2', emojiImg('🚩', 22), ` ${t('report.title')}`),
          h('div.muted', t('report.hint')),
          h(
            'div.col',
            KINDS.map(({ kind, icon }) =>
              h(
                'button.card.report-kind',
                { onclick: () => ask(kind) },
                emojiImg(icon, 28),
                h(
                  'div.grow',
                  h('div.report-kind-name', t(`report.kinds.${kind}`)),
                  h('div.muted', t(`report.kinds.${kind}Desc`)),
                ),
              ),
            ),
          ),
          result,
        ),
      ),
    );
    sheet = bg;
    document.body.append(bg);
  }

  return {
    open,
    onResult(m) {
      if (!sheet) return;
      clear(result);
      if (m.url) {
        result.append(
          h('div.muted', t('report.ready')),
          h(
            'a.btn.block.yellow',
            {
              href: m.url,
              target: '_blank',
              rel: 'noopener',
              onclick: () => setTimeout(close, 300),
            },
            emojiImg('🐙', 18),
            t('report.open'),
          ),
        );
      } else {
        result.append(
          h(
            'div.panel.report-warn',
            emojiImg('⚠️', 22),
            h('span', t(`report.${m.problem || 'off'}`, { set: m.set || '' })),
          ),
        );
      }
    },
  };
}
