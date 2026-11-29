/**
 * Reporting bad content: a VIP presses "Inhalt melden" on the remote, the running game says what
 * is on screen right now (GameInstance.report), and the phone gets a link to a prefilled
 * "New issue" form on GitHub – the VIP only adds what is wrong and submits.
 */

/** What a game reports about the current content: the set it came from and label/value lines. */
export interface ContentReport {
  set?: string;
  /** from a custom (mounted) set – not reported to GitHub, the owner fixes their own file */
  custom?: boolean;
  lines: [label: string, value: string | number | null | undefined][];
}

const MAX_FIELD = 600;
const clip = (s: string) => (s.length > MAX_FIELD ? `${s.slice(0, MAX_FIELD)}…` : s);
/** Keeps user content from breaking the markdown of the issue. */
const md = (s: unknown) => clip(String(s ?? '').replace(/\s+/g, ' ').trim()).replace(/([*_`<>#|\\])/g, '\\$1');

/** URL of a prefilled GitHub issue (repo = https://github.com/<owner>/<repo>). */
export function issueUrl(repo: string, gameName: string, r: ContentReport): string {
  const first = r.lines.find(([, v]) => v != null && v !== '')?.[1];
  const title = `[Inhalt] ${gameName}: ${String(first ?? '').replace(/\s+/g, ' ').slice(0, 70)}`;
  const body = [
    `**Spiel:** ${md(gameName)}`,
    r.set ? `**Set:** ${md(r.set)}` : null,
    ...r.lines.filter(([, v]) => v != null && v !== '').map(([k, v]) => `**${k}:** ${md(v)}`),
    '',
    '### Was ist falsch?',
    '<!-- z. B. Antwort falsch, Frage verrät die Lösung, Tippfehler, veraltet … -->',
    '',
    '',
  ].filter((l) => l !== null).join('\n');
  const q = new URLSearchParams({ title, body, labels: 'inhalt' });
  return `${repo}/issues/new?${q}`;
}
