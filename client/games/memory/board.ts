import { h, clear } from '/js/common/dom.js';
import type { BaseApi } from '/js/common/api.js';
import type { MemoryCard, TeamScore } from '/shared/games/memory.js';

export interface Board {
  el: HTMLElement;
  update(cards: MemoryCard[], teams: TeamScore[]): void;
  /** enables tapping face-down cards */
  setActive(on: boolean): void;
}

/**
 * Width/height of the space the board is laid out for. One value for TV and phone: the phone
 * shows the very same grid (same columns, same card positions) – it is played sideways
 * (landscapeOnly) so nobody has to translate between two layouts.
 */
const ASPECT = 2.1;

/** The card grid (TV and phone). Card elements are kept between updates so flips can animate. */
export function memoryBoard(
  api: BaseApi,
  n: number,
  { size, onFlip = null }: { size: number; onFlip?: ((i: number) => void) | null },
): Board {
  const cols = Math.max(2, Math.min(n, Math.ceil(Math.sqrt(n * ASPECT))));
  const rows = Math.ceil(n / cols);
  const el = h('div.mm-board', { style: { '--cols': String(cols), '--rows': String(rows) } });
  let active = false;
  const shown: string[] = [];
  const cardEls = Array.from({ length: n }, (_, i) => {
    const c = h('div.mm-card.down', h('div.mm-face'));
    c.addEventListener('click', () => {
      if (active && c.classList.contains('down')) onFlip?.(i);
    });
    el.append(c);
    return c;
  });
  return {
    el,
    update(cards, teams) {
      cards.forEach((card, i) => {
        const c = cardEls[i];
        if (!c) return;
        const sig = `${card.state}|${card.sym || ''}|${card.by || ''}`;
        if (shown[i] === sig) return;
        shown[i] = sig;
        c.className = `mm-card ${card.state}`;
        const face = clear(c.firstElementChild as HTMLElement);
        if (card.sym) face.append(api.rawEmojiImg(card.sym, size));
        // found pairs carry the color of the finder's team (or the finder)
        const team = card.by ? teams.find((tm) => tm.members.includes(card.by!)) : null;
        c.style.setProperty(
          '--by',
          team?.color || (card.by ? api.player(card.by).color || '' : ''),
        );
      });
    },
    setActive(on) {
      active = on;
      el.classList.toggle('active', on);
    },
  };
}
