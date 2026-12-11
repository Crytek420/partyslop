import { h, clear } from '/js/common/dom.js';
import { t } from '/js/common/i18n.js';
import { personSprite, SPRITE_W, SPRITE_H, type Look } from '/shared/wimmel/people.js';
import type { FBox, Hint, SceneInfo, XY } from '/shared/games/wimmel.js';

/** The wanted person as a crisp pixel canvas, `scale` CSS pixels per art pixel. */
export function spriteEl(look: Look, scale: number): HTMLCanvasElement {
  const c = h('canvas.wm-sprite', { width: SPRITE_W, height: SPRITE_H });
  // scale 0: sized by CSS (height in vh on the TV, the width follows)
  if (scale) {
    c.style.width = `${SPRITE_W * scale}px`;
    c.style.height = `${SPRITE_H * scale}px`;
  }
  const s = personSprite(look, 'stand');
  // the shadow row stays out: on the poster the person floats
  for (let x = 0; x < SPRITE_W; x++) s.data[((SPRITE_H - 1) * SPRITE_W + x) * 4 + 3] = 0;
  c.getContext('2d')!.putImageData(
    new ImageData(new Uint8ClampedArray(s.data), SPRITE_W, SPRITE_H),
    0,
    0,
  );
  return c;
}

/** What to look for, one line each (no grammar: "Cap (red)" works in every language). */
export function describe(look: Look): string[] {
  const col = (c: string) => t(`wimmel.color.${c}`);
  const lines: string[] = [];
  if (look.hat !== 'none')
    lines.push(t('wimmel.look.hat', { hat: t(`wimmel.hat.${look.hat}`), color: col(look.hatC) }));
  lines.push(
    look.stripe
      ? t('wimmel.look.striped', { color: col(look.shirt), stripe: col(look.stripe) })
      : t('wimmel.look.shirt', { color: col(look.shirt) }),
  );
  lines.push(
    t('wimmel.look.bottom', { what: t(`wimmel.bottom.${look.bottom}`), color: col(look.bottomC) }),
  );
  if (look.glasses) lines.push(t('wimmel.look.glasses'));
  if (look.scarf) lines.push(t('wimmel.look.scarf', { color: col(look.scarf) }));
  if (look.hairStyle === 'bald' && look.hat !== 'none') return lines; // nothing to see under the hat
  lines.push(
    look.hairStyle === 'bald'
      ? t('wimmel.look.bald')
      : t('wimmel.look.hair', {
          color: col(look.hair),
          style: t(`wimmel.style.${look.hairStyle}`),
        }),
  );
  return lines;
}

/** The wanted poster: title, the person and (phones) what to look for. */
export function poster(
  look: Look,
  { scale = 8, cls = '', text = true }: { scale?: number; cls?: string; text?: boolean } = {},
): HTMLElement {
  return h(
    `div.wm-poster${cls ? `.${cls.trim().split(/\s+/).join('.')}` : ''}`,
    h('div.wm-poster-title', t('wimmel.wanted')),
    h('div.wm-poster-frame', spriteEl(look, scale)),
    text ? h('ul.wm-poster-list', ...describe(look).map((l) => h('li', l))) : null,
  );
}

export interface SceneView {
  el: HTMLElement;
  zoom(f: number): void;
  setPin(xy: XY | null): void;
  addMarker(xy: XY, node: Node, cls?: string): HTMLElement;
  clearMarkers(): void;
  setHint(hint: Hint | null): void;
  /** dims the picture except a circle around the box (the reveal) */
  spotlight(box: FBox | null): void;
  /** zooms in on a point (the reveal on the phones) */
  focus(xy: XY, scale: number): void;
  destroy(): void;
}

const MAX_ZOOM = 14;

/**
 * The picture of a round. TV: fitted into its parent. Phone (`interactive`): starts as high as the
 * screen, drag to pan, pinch / wheel / ± to zoom (up to 14×), a tap drops the pin.
 */
export function sceneView(
  scene: SceneInfo,
  {
    interactive = false,
    onPin = null,
  }: { interactive?: boolean; onPin?: ((xy: XY) => void) | null } = {},
): SceneView {
  const aspect = scene.width / scene.height;
  const img = h('img.wm-img', { src: scene.url, alt: '', draggable: 'false' });
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('class', 'wm-over');
  svg.setAttribute('viewBox', `0 0 ${scene.width} ${scene.height}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  const markers = h('div.wm-markers');
  const inner = h('div.wm-inner', { style: { aspectRatio: String(aspect) } }, img, svg, markers);
  const el = h('div.wm-scene', inner);
  let pinEl: HTMLElement | null = null;
  let hint: Hint | null = null;
  let spot: FBox | null = null;

  let scale = 1;
  let tx = 0;
  let ty = 0;
  let fitted = false;
  const apply = () => {
    const w = el.clientWidth;
    const hh = el.clientHeight;
    const iw = inner.clientWidth * scale;
    const ih = inner.clientHeight * scale;
    tx = iw < w ? (w - iw) / 2 : Math.min(0, Math.max(w - iw, tx));
    ty = ih < hh ? (hh - ih) / 2 : Math.min(0, Math.max(hh - ih, ty));
    inner.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
    el.style.setProperty('--zoom', String(scale));
  };
  const zoomAt = (f: number, cx: number, cy: number) => {
    const ns = Math.max(1, Math.min(MAX_ZOOM, scale * f));
    tx = cx - ((cx - tx) * ns) / scale;
    ty = cy - ((cy - ty) * ns) / scale;
    scale = ns;
    apply();
  };

  if (interactive) {
    el.classList.add('interactive');
    const pts = new Map<number, [number, number]>();
    let moved = 0;
    let pinch: { d: number; s: number } | null = null;
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      moved = 0;
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), s: scale };
      }
    });
    el.addEventListener('pointermove', (e) => {
      const prev = pts.get(e.pointerId);
      if (!prev) return;
      const now: [number, number] = [e.clientX, e.clientY];
      pts.set(e.pointerId, now);
      if (pts.size === 2 && pinch) {
        const [a, b] = [...pts.values()];
        const r = el.getBoundingClientRect();
        zoomAt(
          (pinch.s * Math.hypot(a[0] - b[0], a[1] - b[1])) / pinch.d / scale,
          (a[0] + b[0]) / 2 - r.left,
          (a[1] + b[1]) / 2 - r.top,
        );
        moved = 99;
        return;
      }
      tx += now[0] - prev[0];
      ty += now[1] - prev[1];
      moved += Math.abs(now[0] - prev[0]) + Math.abs(now[1] - prev[1]);
      apply();
    });
    const up = (e: PointerEvent) => {
      const was = pts.has(e.pointerId);
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (!was || moved > 8 || pts.size || !onPin) return;
      const r = inner.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      const y = (e.clientY - r.top) / r.height;
      if (x < 0 || x > 1 || y < 0 || y > 1) return;
      onPin([x, y]);
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', (e) => {
      pts.delete(e.pointerId);
      pinch = null;
    });
    el.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const r = el.getBoundingClientRect();
        zoomAt(e.deltaY < 0 ? 1.25 : 0.8, e.clientX - r.left, e.clientY - r.top);
      },
      { passive: false },
    );
  }

  const fit = () => {
    const p = el.parentElement;
    if (!p) return;
    if (!interactive) {
      const w = p.clientWidth;
      const hh = p.clientHeight;
      if (!w || !hh) return;
      const width = Math.min(w, hh * aspect);
      el.style.width = `${width}px`;
      el.style.height = `${width / aspect}px`;
    } else if (!fitted && el.clientWidth && el.clientHeight) {
      // phones: as high as the box (the picture is wider than a phone), centred
      fitted = true;
      const s = Math.max(1, el.clientHeight / (el.clientWidth / aspect));
      zoomAt(s, el.clientWidth / 2, el.clientHeight / 2);
    }
  };
  const ro = new ResizeObserver(() => {
    fit();
    apply();
  });
  ro.observe(el);
  requestAnimationFrame(() => {
    if (el.parentElement && !interactive) ro.observe(el.parentElement);
    fit();
  });

  const place = (node: HTMLElement, [x, y]: XY) => {
    node.style.left = `${x * 100}%`;
    node.style.top = `${y * 100}%`;
    return node;
  };

  /** the dimming overlay with a hole (hint circle or spotlight) */
  const drawOverlay = () => {
    while (svg.firstChild) svg.firstChild.remove();
    const circle = hint
      ? {
          x: hint.x * scene.width,
          y: hint.y * scene.height,
          r: hint.r * scene.width,
          cls: 'wm-hint',
        }
      : spot
        ? {
            x: (spot.x + spot.w / 2) * scene.width,
            y: (spot.y + spot.h / 2) * scene.height,
            r: Math.max(spot.w * scene.width, spot.h * scene.height) * 1.1,
            cls: 'wm-spot',
          }
        : null;
    if (!circle) return;
    const path = document.createElementNS(svgNS, 'path');
    const { x, y, r } = circle;
    path.setAttribute(
      'd',
      `M0 0H${scene.width}V${scene.height}H0Z M${x - r} ${y}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0Z`,
    );
    path.setAttribute('fill-rule', 'evenodd');
    path.setAttribute('class', `wm-dim ${circle.cls}`);
    const ring = document.createElementNS(svgNS, 'circle');
    for (const [k, v] of Object.entries({ cx: x, cy: y, r })) ring.setAttribute(k, String(v));
    ring.setAttribute('class', `wm-ring ${circle.cls}`);
    svg.append(path, ring);
  };

  return {
    el,
    zoom: (f) => zoomAt(f, el.clientWidth / 2, el.clientHeight / 2),
    setPin(xy) {
      pinEl?.remove();
      pinEl = xy ? place(h('div.wm-pin'), xy) : null;
      if (pinEl) markers.append(pinEl);
    },
    addMarker(xy, node, cls = '') {
      // pop-in animates `transform`, which positions the marker: it goes on an inner box
      const parts = cls.trim().split(/\s+/).filter(Boolean);
      const pop = parts.includes('pop-in');
      const outer = parts.filter((c) => c !== 'pop-in');
      const m = place(
        h(`div.wm-marker${outer.map((c) => `.${c}`).join('')}`, pop ? h('div.pop-in', node) : node),
        xy,
      );
      markers.append(m);
      return m;
    },
    clearMarkers() {
      clear(markers);
      pinEl = null;
    },
    setHint(hh) {
      if (JSON.stringify(hh) === JSON.stringify(hint)) return;
      hint = hh;
      drawOverlay();
    },
    spotlight(box) {
      spot = box;
      drawOverlay();
    },
    focus([x, y], s) {
      const w = el.clientWidth;
      const hh = el.clientHeight;
      scale = Math.max(1, Math.min(MAX_ZOOM, s));
      tx = w / 2 - x * inner.clientWidth * scale;
      ty = hh / 2 - y * inner.clientHeight * scale;
      fitted = true;
      apply();
    },
    destroy: () => ro.disconnect(),
  };
}
