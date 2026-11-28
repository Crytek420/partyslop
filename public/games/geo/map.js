import { h, clear } from '/js/common/dom.js';

/**
 * Pixel map widget for "Kartenraten". Coordinates are fractions (0..1) of the map image, the
 * server converts them to latitude/longitude.
 *
 * mapView(map, { interactive, onPin }) → { el, setPin([x,y]), addMarker(xy, el), line(a, b, color), clearMarkers(), destroy() }
 * interactive: drag to pan, pinch or +/− to zoom, tap to drop the pin.
 */
export function mapView(map, { interactive = false, onPin = null } = {}) {
  const img = h('img.px.geo-img', { src: map.url, alt: '', draggable: 'false' });
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'geo-lines');
  svg.setAttribute('viewBox', '0 0 1000 1000');
  svg.setAttribute('preserveAspectRatio', 'none');
  const markers = h('div.geo-markers');
  const inner = h('div.geo-inner', { style: { aspectRatio: String(map.aspect) } }, img, svg, markers);
  const el = h('div.geo-map', inner);
  let pinEl = null;

  // ------------------------------------------------------------ pan & zoom
  let scale = 1;
  let tx = 0;
  let ty = 0;
  const apply = () => {
    const w = el.clientWidth;
    const hh = el.clientHeight;
    const iw = inner.clientWidth * scale;
    const ih = inner.clientHeight * scale;
    // keep the map inside the frame
    tx = Math.min(0, Math.max(w - iw, tx));
    ty = iw && ih < hh ? (hh - ih) / 2 : Math.min(0, Math.max(hh - ih, ty));
    if (iw < w) tx = (w - iw) / 2;
    inner.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
    el.style.setProperty('--zoom', String(scale));
  };
  const zoomAt = (f, cx, cy) => {
    const ns = Math.max(1, Math.min(8, scale * f));
    tx = cx - ((cx - tx) * ns) / scale;
    ty = cy - ((cy - ty) * ns) / scale;
    scale = ns;
    apply();
  };

  if (interactive) {
    el.classList.add('interactive');
    const pts = new Map();
    let moved = 0;
    let pinch = null;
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
      const now = [e.clientX, e.clientY];
      pts.set(e.pointerId, now);
      if (pts.size === 2 && pinch) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        const r = el.getBoundingClientRect();
        zoomAt((pinch.s * d) / pinch.d / scale, (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top);
        moved = 99;
        return;
      }
      tx += now[0] - prev[0];
      ty += now[1] - prev[1];
      moved += Math.abs(now[0] - prev[0]) + Math.abs(now[1] - prev[1]);
      apply();
    });
    const up = (e) => {
      const was = pts.has(e.pointerId);
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (!was || moved > 8 || pts.size) return;
      const r = inner.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      const y = (e.clientY - r.top) / r.height;
      if (x < 0 || x > 1 || y < 0 || y > 1) return;
      setPin([x, y]);
      onPin?.([x, y]);
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', (e) => { pts.delete(e.pointerId); pinch = null; });
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(e.deltaY < 0 ? 1.25 : 0.8, e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
  }
  // TV: the whole map is fitted into the parent box (like object-fit: contain)
  const fit = () => {
    const p = el.parentElement;
    if (interactive || !p) return;
    const w = p.clientWidth;
    const hh = p.clientHeight;
    if (!w || !hh) return;
    const width = Math.min(w, hh * map.aspect);
    el.style.width = `${width}px`;
    el.style.height = `${width / map.aspect}px`;
  };
  const ro = new ResizeObserver(() => { fit(); apply(); });
  ro.observe(el);
  requestAnimationFrame(() => {
    if (el.parentElement && !interactive) ro.observe(el.parentElement);
    fit();
  });

  function place(node, [x, y]) {
    node.style.left = `${x * 100}%`;
    node.style.top = `${y * 100}%`;
    return node;
  }

  function setPin(xy) {
    pinEl?.remove();
    pinEl = xy ? place(h('div.geo-pin.mine'), xy) : null;
    if (pinEl) markers.append(pinEl);
  }

  return {
    el,
    setPin,
    zoom: (f) => zoomAt(f, el.clientWidth / 2, el.clientHeight / 2),
    /** A marker element (face, flag) at xy. */
    addMarker(xy, node, cls = '') {
      const m = place(h(`div.geo-marker${cls ? `.${cls}` : ''}`, node), xy);
      markers.append(m);
      return m;
    },
    line([x1, y1], [x2, y2], color = '#fff') {
      const l = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      for (const [k, v] of Object.entries({ x1: x1 * 1000, y1: y1 * 1000, x2: x2 * 1000, y2: y2 * 1000, stroke: color })) l.setAttribute(k, v);
      l.setAttribute('class', 'geo-line');
      svg.append(l);
      return l;
    },
    clearMarkers() {
      clear(markers);
      while (svg.firstChild) svg.firstChild.remove();
      pinEl = null;
    },
    destroy: () => ro.disconnect(),
  };
}
