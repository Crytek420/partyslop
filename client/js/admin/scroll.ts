/**
 * The admin panels rebuild their content on every poll. The browser's own scroll anchoring can't
 * follow a node that is replaced, so the page would jump whenever something above the viewport
 * changes height (a song failing and getting an error line, rows re-sorting, a lobby opening …).
 * Instead, elements with a stable `data-anchor` key mark what the admin is looking at: the one at
 * the top of the viewport is found again after the rebuild and scrolled back to where it was.
 * (CSS turns the browser's anchoring off on this page, so the two don't correct twice.)
 */
export function keepScroll(render: () => void): void {
  const pick = anchorInView();
  render();
  if (!pick) return;
  const now = document.querySelector(`[data-anchor="${CSS.escape(pick.key)}"]`);
  if (!now) return;
  const diff = now.getBoundingClientRect().top - pick.top;
  if (Math.abs(diff) >= 1) window.scrollBy(0, diff);
}

/** The first anchor that starts inside the viewport – else the innermost one reaching over its top. */
function anchorInView(): { key: string; top: number } | null {
  if (window.scrollY === 0) return null; // at the very top the page simply stays at the top
  let best: { key: string; top: number } | null = null;
  for (const el of document.querySelectorAll<HTMLElement>('[data-anchor]')) {
    const r = el.getBoundingClientRect();
    if (r.bottom <= 0 || r.top >= window.innerHeight || r.height === 0) continue;
    const key = el.dataset.anchor!;
    if (r.top >= 0) {
      if (!best || best.top < 0 || r.top < best.top) best = { key, top: r.top };
    } else if (!best || (best.top < 0 && r.top > best.top)) best = { key, top: r.top };
  }
  return best;
}
