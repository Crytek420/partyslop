let dict = {};
let nf = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 3 });

export async function loadI18n() {
  dict = await (await fetch('/i18n.json')).json();
  nf = new Intl.NumberFormat(dict._locale || 'de-DE', { maximumFractionDigits: 3 });
  document.documentElement.lang = (dict._locale || 'de').slice(0, 2);
}

/** Translate key with {param} interpolation. Falls back to the key itself. */
export function t(key, params = {}) {
  const s = key.split('.').reduce((o, k) => (o == null ? o : o[k]), dict);
  if (typeof s !== 'string') return key;
  return s.replace(/\{(\w+)\}/g, (_, k) => (params[k] ?? `{${k}}`));
}

export const fmt = (n) => (n == null || Number.isNaN(n) ? '–' : nf.format(n));
export const locale = () => dict._locale || 'de-DE';
export const points = (n) => (Math.abs(n) === 1 ? t('common.point') : t('common.points', { n: fmt(n) }));
