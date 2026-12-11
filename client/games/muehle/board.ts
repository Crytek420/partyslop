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
  /** remembers the moves already shown, so a redraw continues their animations instead of replaying them */
  clock?: MoveClock | null;
}

/** How long ago (ms) a board's last drop and last removal were first drawn. */
export type MoveClock = (b: MuehleBoard) => { drop: number; removed: number };

/**
 * The board is rebuilt on every update, also when only another board (or a timer) changed. A clock
 * remembers when each board's last move was first drawn; the redraw then starts the drop/fade
 * animations that far in (negative delay) instead of playing them again on stones that stand still.
 */
export function moveClock(): MoveClock {
  const seen = new Map<string, { key: string; at: number }>();
  const since = (id: string, key: string, now: number) => {
    const s = seen.get(id);
    if (s?.key === key) return now - s.at;
    seen.set(id, { key, at: now });
    return 0;
  };
  return (b) => {
    const now = performance.now();
    return {
      drop: since(`d${b.id}`, `${b.pids}|${b.last.from}>${b.last.to}`, now),
      removed: since(`r${b.id}`, `${b.pids}|${b.last.removed}`, now),
    };
  };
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
export function boardEl(
  b: MuehleBoard,
  { can = new Set(), selected = null, onTap = null, clock = null }: BoardOptions = {},
): HTMLElement {
  const el = h(`div.mh-board${b.result ? '.over' : ''}`, linesEl());
  const mill = new Set(b.mill);
  const ago = clock ? clock(b) : { drop: 0, removed: 0 };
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
    const style: Record<string, string> = { left: `${pos(XY[i][0])}%`, top: `${pos(XY[i][1])}%` };
    if (cls.includes('last') && ago.drop) style['--mh-drop-at'] = `${-ago.drop}ms`;
    if (cls.includes('removed') && ago.removed) style['--mh-fade-at'] = `${-ago.removed}ms`;
    el.append(h(`div.${cls.join('.')}`, { style, onclick: tap }, h('div.mh-dot')));
  }
  return el;
}

/** Small stack of the pieces still to place. */
export function handEl(n: number, side: 0 | 1): HTMLElement {
  const el = h('div.mh-hand');
  for (let i = 0; i < n; i++) el.append(h(`div.mh-mini.${side === 0 ? 'white' : 'black'}`));
  return el;
}
