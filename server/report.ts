/**
 * Problem reports from VIP phones: the 🚩 button asks for a category and the phone gets a link to
 * a prefilled "New issue" form on GitHub – the VIP only describes what is wrong and submits.
 *
 *   ui       "Darstellung"       something looks wrong (layout, text cut off …)
 *   bug      "Fehler im Ablauf"  something doesn't work as it should
 *   content  "Inhalt"            a question/figure/prompt is wrong – only for content shipped with
 *                                partyslop; own (mounted) sets are fixed by their owner
 *
 * The context (screen, game, device …) is filled in automatically.
 */

import type { ReportKind } from '../shared/protocol.ts';

export type { ReportKind };
export const REPORT_KINDS: readonly ReportKind[] = ['ui', 'bug', 'content'];
export const isReportKind = (x: unknown): x is ReportKind => REPORT_KINDS.includes(x as ReportKind);

/** What a game reports about the current content: the set it came from and label/value lines. */
export interface ContentReport {
  set?: string;
  /** from a custom (mounted) set – not reported to GitHub, the owner fixes their own file */
  custom?: boolean;
  lines: [label: string, value: string | number | null | undefined][];
}

/** The issue template of each category. */
const TEMPLATES: Record<ReportKind, { tag: string; label: string; ask: string[] }> = {
  ui: {
    tag: 'Darstellung',
    label: 'darstellung',
    ask: [
      '### Was sieht falsch aus?',
      '<!-- z. B. Text abgeschnitten, Knopf verdeckt, falsche Farbe … Ein Screenshot hilft sehr. -->',
    ],
  },
  bug: {
    tag: 'Fehler',
    label: 'fehler',
    ask: [
      '### Was ist passiert?',
      '<!-- Was hast du gemacht, was ist dann passiert? -->',
      '',
      '### Was hätte passieren sollen?',
      '',
    ],
  },
  content: {
    tag: 'Inhalt',
    label: 'inhalt',
    ask: [
      '### Was ist falsch?',
      '<!-- z. B. Antwort falsch, Frage verrät die Lösung, Tippfehler, veraltet … -->',
    ],
  },
};

const MAX_FIELD = 600;
const clip = (s: string) => (s.length > MAX_FIELD ? `${s.slice(0, MAX_FIELD)}…` : s);
/** Keeps game content and device info from breaking the markdown of the issue. */
const md = (s: unknown) =>
  clip(
    String(s ?? '')
      .replace(/\s+/g, ' ')
      .trim(),
  ).replace(/([*_`<>#|\\])/g, '\\$1');

/**
 * URL of a prefilled GitHub issue (repo = https://github.com/<owner>/<repo>). `where` is the
 * game or screen the report is about; the title gets the first content line for content reports.
 */
export function issueUrl(repo: string, kind: ReportKind, where: string, r: ContentReport): string {
  const tpl = TEMPLATES[kind];
  const first = kind === 'content' ? r.lines.find(([, v]) => v != null && v !== '')?.[1] : null;
  const title = `[${tpl.tag}] ${where}${first != null ? `: ${String(first).replace(/\s+/g, ' ').slice(0, 70)}` : ''}`;
  const body = [
    `**Bereich:** ${md(where)}`,
    r.set ? `**Set:** ${md(r.set)}` : null,
    ...r.lines.filter(([, v]) => v != null && v !== '').map(([k, v]) => `**${k}:** ${md(v)}`),
    '',
    ...tpl.ask,
    '',
    '',
  ]
    .filter((l) => l !== null)
    .join('\n');
  return `${repo}/issues/new?${new URLSearchParams({ title, body, labels: tpl.label })}`;
}
