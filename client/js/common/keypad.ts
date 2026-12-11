import { h, clear } from './dom.js';
import { fmt } from './i18n.js';

export interface NumberPadOptions {
  unit?: string;
  sendLabel?: string;
  onSubmit: (value: number) => void;
  maxLen?: number;
  allowNeg?: boolean;
  allowDec?: boolean;
  /** thousands separators in the display */
  grouping?: boolean;
  vibrate?: (ms: number) => void;
}

export interface NumberPad {
  el: HTMLElement;
  value(): number | null;
  set(n: number): void;
}

/** Big pixel number keypad for phones. */
export function numberPad({
  unit = '',
  sendLabel = 'OK',
  onSubmit,
  maxLen = 14,
  allowNeg = true,
  allowDec = true,
  grouping = true,
  vibrate = () => {},
}: NumberPadOptions): NumberPad {
  let input = '';
  let negative = false;
  const valEl = h('span.val');
  const display = h('div.qp-display', valEl, h('span.cursor'), unit ? h('span.unit', unit) : null);
  const keypad = h('div.keypad');
  const el = h('div.numpad', display, keypad);

  const value = () => {
    if (!input) return null;
    const n = Number((negative ? '-' : '') + input.replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  };
  const pretty = () => {
    if (!input) return '';
    const [int, dec] = input.split(',');
    const intFmt = grouping ? fmt(Number(int || '0')) : int || '0';
    return `${negative ? '−' : ''}${intFmt}${dec !== undefined ? `,${dec}` : ''}`;
  };
  const press = (k: string) => {
    vibrate(6);
    if (k === '⌫') input = input.slice(0, -1);
    else if (k === '±') negative = !negative;
    else if (k === ',') {
      if (!input.includes(',')) input = `${input || '0'},`;
    } else if (input.length < maxLen) {
      input = input === '0' ? k : input + k;
    }
    draw();
  };
  function draw() {
    valEl.textContent = pretty();
    clear(keypad);
    const keys = [
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
      allowNeg ? '±' : '',
      '0',
      allowDec ? ',' : '⌫',
    ];
    for (const k of keys) {
      if (!k) {
        keypad.append(h('div'));
        continue;
      }
      keypad.append(
        h(
          `button.btn${k === '±' || k === ',' || k === '⌫' ? '.fn' : ''}`,
          { onclick: () => press(k) },
          k,
        ),
      );
    }
    if (allowDec)
      keypad.append(
        h('button.btn.fn', { onclick: () => press('⌫'), style: { gridColumn: '1 / 2' } }, '⌫'),
      );
    keypad.append(
      h(
        'button.btn.send',
        {
          onclick: () => {
            const v = value();
            if (v !== null) onSubmit(v);
          },
          disabled: value() === null,
          style: { gridColumn: allowDec ? '2 / 4' : '1 / 4' },
        },
        sendLabel,
      ),
    );
  }
  draw();
  return {
    el,
    value,
    set(n: number) {
      negative = n < 0;
      input = String(Math.abs(n)).replace('.', ',');
      draw();
    },
  };
}
