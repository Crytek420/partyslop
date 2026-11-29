import { h } from '/js/common/dom.js';
import { LINES, XY, POINTS } from '/shared/games/muehle.js';
import type { MuehleBoard } from '/shared/games/muehle.js';

const SVG = 'http://www.w3.org/2000/svg';
/** padding of the board in percent */
const PAD = 7;
const pos = (v: number) => PAD + (v * (100 - 2 * PAD)) / 6;

export interface BoardOptions {
  /** points that can be tapped (glow) */
  can?: Set<number>;
  /** the selected piece (phone, moving) */
  selected?: number | null;
  onTap?: ((p: number) => void) | null;
}

/** The lines of the board (static SVG). */
function linesEl(): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'mh-lines');
  svg.setAttribute('viewBox', '0 0 100 100');
  for (const [a, b] of LINES) {
    const l = document.createElementNS(SVG, 'line');
    l.setAttribute('x1', String(pos(XY[a][0])));
    l.setAttribute('y1', String(pos(XY[a][1])));
    l.setAttribute('x2', String(pos(XY[b][0])));
    l.setAttribute('y2', String(pos(XY[b][1])));
    svg.append(l);
  }
  return svg;
}

/**
 * A Mühle board: lines, the 24 points with their pieces, the last move, the mill just closed and
 * (on the phone) the points that can be tapped. Square; sized by the parent (--mh-size).
 */
export function boardEl(b: MuehleBoard, { can = new Set(), selected = null, onTap = null }: BoardOptions = {}): HTMLElement {
  const el = h(`div.mh-board${b.result ? '.over' : ''}`, linesEl());
  const mill = new Set(b.mill);
  for (let i = 0; i < POINTS; i++) {
    const c = b.cells[i];
    const cls = ['mh-pt'];
    if (c !== null) cls.push('stone', c === 0 ? 'white' : 'black');
    if (mill.has(i) && c !== null) cls.push('mill');
    if (b.last.to === i && c !== null) cls.push('last');
    if (b.last.from === i) cls.push('from');
    if (b.last.removed === i) cls.push('removed');
    if (can.has(i)) cls.push('can');
    if (selected === i) cls.push('selected');
    const tap = onTap && can.has(i) ? () => onTap(i) : null;
    el.append(h(`div.${cls.join('.')}`, { style: { left: `${pos(XY[i][0])}%`, top: `${pos(XY[i][1])}%` }, onclick: tap }, h('div.mh-dot')));
  }
  return el;
}

/** Small stack of the pieces still to place. */
export function handEl(n: number, side: 0 | 1): HTMLElement {
  const el = h('div.mh-hand');
  for (let i = 0; i < n; i++) el.append(h(`div.mh-mini.${side === 0 ? 'white' : 'black'}`));
  return el;
}
