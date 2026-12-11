/** A nested translation dictionary (from /i18n.json). */
interface Dict {
  [key: string]: string | Dict;
}
export type TParams = Record<string, string | number | null | undefined>;

let dict: Dict = {};
let nf = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 3 });

export async function loadI18n() {
  dict = await (await fetch('/i18n.json')).json();
  nf = new Intl.NumberFormat(locale(), { maximumFractionDigits: 3 });
  document.documentElement.lang = locale().slice(0, 2);
}

/** Translate key with {param} interpolation. Falls back to the key itself. */
export function t(key: string, params: TParams = {}): string {
  const s = key
    .split('.')
    .reduce<
      string | Dict | undefined
    >((o, k) => (o == null || typeof o === 'string' ? undefined : o[k]), dict);
  if (typeof s !== 'string') return key;
  return s.replace(/\{(\w+)\}/g, (_, k: string) => String(params[k] ?? `{${k}}`));
}

export const fmt = (n: number | null | undefined) =>
  n == null || Number.isNaN(n) ? '–' : nf.format(n);
/** Formats a quiz answer/guess; years are shown without thousands separator ("1989", not "1.989"). */
export const fmtAnswer = (n: number | null | undefined, year?: boolean) =>
  year && n != null && !Number.isNaN(n) ? String(n) : fmt(n);
export const locale = () => (typeof dict._locale === 'string' ? dict._locale : 'de-DE');
export const points = (n: number) =>
  Math.abs(n) === 1 ? t('common.point') : t('common.points', { n: fmt(n) });
