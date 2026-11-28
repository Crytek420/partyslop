import { h, clear } from './dom.js';
import { t } from './i18n.js';
import { emojiImg } from './pixel.js';

/**
 * Settings form for a game's settings schema (number / select / bool / multi / info).
 * Used by the TV lobby and the VIP remote on the phone. `values` is mutated in place.
 */
export function settingsForm(el, gid, schema, values, { click = () => {}, onChange = () => {} } = {}) {
  clear(el);
  for (const f of schema) {
    const label = t(`${gid}.settings.${f.key}`);
    const changed = () => {
      click();
      onChange();
    };
    if (f.type === 'number') {
      const val = h('div.val');
      const show = () => { val.textContent = `${values[f.key]}${f.unit ? ` ${f.unit}` : ''}`; };
      const change = (d) => {
        values[f.key] = Math.min(f.max, Math.max(f.min, values[f.key] + d * (f.step || 1)));
        show();
        changed();
      };
      show();
      el.append(h('div.setting-row', h('label', label), h('div.stepper',
        h('button.btn.ghost.icon', { onclick: () => change(-1) }, '−'),
        val,
        h('button.btn.ghost.icon', { onclick: () => change(1) }, '+'))));
    } else if (f.type === 'select' || f.type === 'bool') {
      const options = f.type === 'bool'
        ? [{ value: true, label: t('common.yes') }, { value: false, label: t('common.no') }]
        : f.options;
      const row = h('div.stepper.wrap');
      const draw = () => {
        clear(row);
        for (const o of options) {
          row.append(h(`button.btn.small${values[f.key] === o.value ? '.selected' : '.ghost'}`, {
            title: o.desc || '',
            onclick: () => { values[f.key] = o.value; draw(); changed(); },
          }, o.icon ? emojiImg(o.icon, 20) : null, o.label));
        }
      };
      draw();
      el.append(h('div.setting-row', h('label', label), row));
    } else if (f.type === 'info') {
      el.append(h(`div.setting-info${f.warn ? '.warn' : ''}`, f.icon ? emojiImg(f.icon, 22) : null, h('span', f.text)));
    } else if (f.type === 'multi') {
      const grid = h('div.sets-grid');
      const draw = () => {
        clear(grid);
        for (const o of f.options) {
          const on = values[f.key].includes(o.value);
          grid.append(h(`div.check${on ? '.on' : ''}`, {
            title: o.desc || '',
            onclick: () => {
              values[f.key] = on ? values[f.key].filter((x) => x !== o.value) : [...values[f.key], o.value];
              draw();
              changed();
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
      el.append(h('div.sets-head',
        h('label', label),
        h('button.btn.ghost.small', { onclick: () => { values[f.key] = f.options.map((o) => o.value); draw(); changed(); } }, t('lobby.all')),
        h('button.btn.ghost.small', { onclick: () => { values[f.key] = []; draw(); changed(); } }, t('lobby.none'))), grid);
    }
  }
  return el;
}

/** Initial values for a schema (previous values first, then defaults; unknown set ids dropped). */
export function initialValues(schema, prev) {
  const v = {};
  for (const f of schema) if (f.type !== 'info') v[f.key] = prev?.[f.key] ?? f.default;
  for (const f of schema) if (f.type === 'multi') v[f.key] = v[f.key].filter((x) => f.options.some((o) => o.value === x));
  return v;
}

/** Whether the values can be used to start (every multi field needs at least one entry). */
export const settingsValid = (schema, values) => !!schema && schema.every((f) => f.type !== 'multi' || values[f.key]?.length);
