import { h, clear } from './dom.js';

/**
 * Pixel playing cards (see server/cards.js for the card ids "<rank><suit>").
 * cardEl('14H') → DOM card; handEl() → a fanned, tappable hand.
 */
const RANK_LABEL = { 11: 'B', 12: 'D', 13: 'K', 14: 'A', 0: '★' };
const SUIT_PIX = {
  S: ['...#...', '..###..', '.#####.', '#######', '#######', '...#...', '..###..'],
  H: ['.##.##.', '#######', '#######', '#######', '.#####.', '..###..', '...#...'],
  D: ['...#...', '..###..', '.#####.', '#######', '.#####.', '..###..', '...#...'],
  C: ['..###..', '..###..', '##.#.##', '#######', '##.#.##', '...#...', '..###..'],
  J: ['#..#..#', '.#.#.#.', '..###..', '#######', '..###..', '.#.#.#.', '#..#..#'],
};
export const SUIT_NAME = { S: 'Pik', H: 'Herz', D: 'Karo', C: 'Kreuz' };
const RED = '#e8323c';
const BLACK = '#1a1033';

export const rankOf = (c) => parseInt(c, 10);
export const suitOf = (c) => c.slice(-1);
export const isRed = (c) => suitOf(c) === 'H' || suitOf(c) === 'D';
export const rankLabel = (c) => RANK_LABEL[rankOf(c)] ?? String(rankOf(c));

const suitCache = new Map();
/** Data URL of a 7×7 pixel suit symbol. */
export function suitUrl(suit, color = suit === 'H' || suit === 'D' ? RED : BLACK) {
  const key = `${suit}${color}`;
  if (suitCache.has(key)) return suitCache.get(key);
  const c = document.createElement('canvas');
  c.width = 7;
  c.height = 7;
  const ctx = c.getContext('2d');
  ctx.fillStyle = color;
  (SUIT_PIX[suit] || SUIT_PIX.J).forEach((row, y) => [...row].forEach((ch, x) => { if (ch === '#') ctx.fillRect(x, y, 1, 1); }));
  const url = c.toDataURL();
  suitCache.set(key, url);
  return url;
}

export const suitImg = (suit, size = 16, cls = '') => h(`img.px.suit${cls ? `.${cls}` : ''}`, { src: suitUrl(suit), width: size, height: size, alt: SUIT_NAME[suit] || suit, draggable: 'false' });

/**
 * One card. Options: faceDown, cls (extra classes, e.g. 'selected'), w (CSS width), onclick.
 * The size is controlled with the CSS variable --cw (card width).
 */
export function cardEl(card, { faceDown = false, cls = '', w = null, onclick = null, title = '' } = {}) {
  const style = w ? { '--cw': w } : {};
  if (faceDown || !card) return h(`div.pcard.back${cls ? `.${cls}` : ''}`, { style, onclick });
  const s = suitOf(card);
  const label = rankLabel(card);
  return h(`div.pcard${isRed(card) ? '.red' : ''}${cls ? `.${cls}` : ''}`, { style, onclick, title, 'data-card': card },
    h('div.pc-corner', h('span', label), suitImg(s, 10)),
    h('img.px.pc-suit', { src: suitUrl(s), alt: '', draggable: 'false' }),
    h('div.pc-corner.bottom', h('span', label), suitImg(s, 10)));
}

/**
 * A hand of cards, overlapping like a fan.
 * opts: selected (Set), dim (Set of cards that cannot be played), onTap(card), w (card width)
 */
export function handEl(cards, { selected = new Set(), dim = new Set(), onTap = null, w = null, cls = '' } = {}) {
  const el = h(`div.phand${cls ? `.${cls}` : ''}`, { style: { '--n': String(cards.length), ...(w ? { '--cw': w } : {}) } });
  for (const c of cards) {
    const k = [selected.has(c) ? 'selected' : '', dim.has(c) ? 'dim' : ''].filter(Boolean).join('.');
    el.append(cardEl(c, { cls: k, onclick: onTap ? () => onTap(c) : null }));
  }
  return el;
}

/** A face-down pile with a count. */
export function pileEl(count, { label = null, w = null } = {}) {
  const el = h('div.ppile', { style: w ? { '--cw': w } : {} });
  for (let i = 0; i < Math.min(4, Math.ceil(count / 6)); i++) el.append(cardEl(null, { faceDown: true, cls: 'stacked' }));
  if (!count) el.append(h('div.pcard.empty'));
  el.append(h('div.ppile-n', label ?? String(count)));
  return el;
}

export function redrawHand(container, cards, opts) {
  clear(container).append(handEl(cards, opts));
}
