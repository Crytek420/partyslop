import { h } from '../common/dom.js';
import { t } from '../common/i18n.js';

const MAX_SRC = 1280;
const OUT = 256;

async function loadBitmap(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  // createImageBitmap applies EXIF orientation in modern browsers
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    const url = URL.createObjectURL(file);
    const img = new Image();
    await new Promise((res, rej) => {
      img.onload = res;
      img.onerror = rej;
      img.src = url;
    });
    return img;
  }
}

/** Height / width of the oval selection. */
const OVAL = 1.3;
/**
 * Full screen editor to cut a face out of a photo with a circle or a lasso.
 * Resolves with a PNG Blob (transparent outside the selection) or null if cancelled.
 */
type Point = { x: number; y: number };

export async function cutoutEditor(file: Blob): Promise<Blob | null> {
  const bmp = await loadBitmap(file);
  const sc = Math.min(1, MAX_SRC / Math.max(bmp.width, bmp.height));
  const src = document.createElement('canvas');
  src.width = Math.round(bmp.width * sc);
  src.height = Math.round(bmp.height * sc);
  src.getContext('2d')!.drawImage(bmp, 0, 0, src.width, src.height);
  const IW = src.width;
  const IH = src.height;

  return new Promise((resolve) => {
    let mode: 'circle' | 'lasso' = 'circle';
    const circle = { x: IW / 2, y: IH * 0.42, r: Math.min(IW, IH * 0.77) * 0.28 };
    let lasso: Point[] = [];
    let lassoClosed = false;

    const canvas = h('canvas.editor-canvas');
    const wrap = h('div.editor-stage', canvas);
    const hint = h('div.editor-hint');
    const slider = h('input.editor-slider', {
      type: 'range',
      min: '20',
      max: String(Math.round(Math.max(IW, IH) * 0.6)),
      value: String(Math.round(circle.r)),
    });
    const sliderRow = h('div.row.editor-size', h('span', t('editor.size')), slider);
    const btnCircle = h(
      'button.btn.small',
      { onclick: () => setMode('circle') },
      '⬯ ',
      t('editor.circle'),
    );
    const btnLasso = h(
      'button.btn.small',
      { onclick: () => setMode('lasso') },
      '✎ ',
      t('editor.lasso'),
    );
    const preview = h('canvas.px.editor-preview', { width: 64, height: 64 });
    const applyBtn = h('button.btn.green', { onclick: apply }, t('editor.apply'));
    const overlay = h(
      'div.editor',
      h('div.editor-top', h('h3', t('editor.title')), preview),
      h('div.row.editor-modes', btnCircle, btnLasso),
      wrap,
      hint,
      sliderRow,
      h(
        'div.row.editor-actions',
        h('button.btn.ghost', { onclick: () => done(null) }, t('common.cancel')),
        h('div.grow'),
        applyBtn,
      ),
    );
    document.body.append(overlay);

    let view = { s: 1, dpr: 1 };
    function layout() {
      const rect = wrap.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const s = Math.min(rect.width / IW, rect.height / IH);
      const w = IW * s;
      const hh = IH * s;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${hh}px`;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(hh * dpr);
      view = { s, dpr };
      draw();
    }

    function selectionPath(ctx: CanvasRenderingContext2D, k = 1, begin = true) {
      if (begin) ctx.beginPath();
      if (mode === 'circle') {
        // an upright oval – heads are taller than wide
        ctx.moveTo((circle.x + circle.r) * k, circle.y * k);
        ctx.ellipse(
          circle.x * k,
          circle.y * k,
          circle.r * k,
          circle.r * OVAL * k,
          0,
          0,
          Math.PI * 2,
        );
      } else if (lasso.length > 2) {
        ctx.moveTo(lasso[0].x * k, lasso[0].y * k);
        for (const p of lasso) ctx.lineTo(p.x * k, p.y * k);
        if (lassoClosed) ctx.closePath();
      }
    }

    function hasSelection() {
      return mode === 'circle' || (lasso.length > 8 && lassoClosed);
    }

    function draw() {
      const ctx = canvas.getContext('2d')!;
      const k = view.s * view.dpr;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
      if (hasSelection()) {
        ctx.save();
        ctx.fillStyle = 'rgba(13,8,32,.65)';
        ctx.beginPath();
        ctx.rect(0, 0, canvas.width, canvas.height);
        selectionPath(ctx, k, false);
        ctx.fill('evenodd');
        ctx.restore();
      }
      if (mode === 'circle' || lasso.length > 1) {
        selectionPath(ctx, k);
        ctx.lineWidth = 3 * view.dpr;
        ctx.setLineDash([8 * view.dpr, 6 * view.dpr]);
        ctx.strokeStyle = '#ffd23f';
        ctx.stroke();
        ctx.setLineDash([]);
      }
      applyBtn.disabled = !hasSelection();
      drawPreview();
    }

    function renderOut(size: number): HTMLCanvasElement {
      const out = document.createElement('canvas');
      out.width = size;
      out.height = size;
      if (!hasSelection()) return out;
      let minX: number;
      let minY: number;
      let maxX: number;
      let maxY: number;
      if (mode === 'circle') {
        minX = circle.x - circle.r;
        maxX = circle.x + circle.r;
        minY = circle.y - circle.r * OVAL;
        maxY = circle.y + circle.r * OVAL;
      } else {
        minX = Math.min(...lasso.map((p) => p.x));
        maxX = Math.max(...lasso.map((p) => p.x));
        minY = Math.min(...lasso.map((p) => p.y));
        maxY = Math.max(...lasso.map((p) => p.y));
      }
      const side = Math.max(maxX - minX, maxY - minY, 1);
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      const k = size / side;
      const ctx = out.getContext('2d')!;
      ctx.setTransform(k, 0, 0, k, -(cx - side / 2) * k, -(cy - side / 2) * k);
      selectionPath(ctx, 1);
      ctx.clip();
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(src, 0, 0);
      return out;
    }

    function drawPreview() {
      const ctx = preview.getContext('2d')!;
      ctx.clearRect(0, 0, 64, 64);
      ctx.fillStyle = '#3e2d72';
      ctx.fillRect(0, 0, 64, 64);
      // pixelated preview: draw at 40px (the head is 40 art pixels), then scale up
      const small = renderOut(40);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(small, 0, 0, 64, 64);
    }

    function setMode(m: 'circle' | 'lasso') {
      mode = m;
      btnCircle.classList.toggle('selected', m === 'circle');
      btnLasso.classList.toggle('selected', m === 'lasso');
      sliderRow.classList.toggle('hidden', m !== 'circle');
      hint.textContent = t(m === 'circle' ? 'editor.hintCircle' : 'editor.hintLasso');
      draw();
    }

    // ---------------------------------------------------------- pointer input
    const pointers = new Map<number, Point>();
    let drag: { dx: number; dy: number } | null = null;
    let pinch: { d: number; r: number } | null = null;
    const toImg = (e: PointerEvent): Point => {
      const r = canvas.getBoundingClientRect();
      return { x: (e.clientX - r.left) / view.s, y: (e.clientY - r.top) / view.s };
    };
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, toImg(e));
      if (mode === 'circle') {
        if (pointers.size === 2) {
          const [a, b] = [...pointers.values()];
          pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), r: circle.r };
          drag = null;
        } else {
          const p = toImg(e);
          drag = { dx: p.x - circle.x, dy: p.y - circle.y };
        }
      } else {
        lasso = [toImg(e)];
        lassoClosed = false;
        draw();
      }
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!pointers.has(e.pointerId)) return;
      const p = toImg(e);
      pointers.set(e.pointerId, p);
      if (mode === 'circle') {
        if (pinch && pointers.size >= 2) {
          const [a, b] = [...pointers.values()];
          circle.r = Math.max(
            20,
            pinch.r * (Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, pinch.d)),
          );
          slider.value = String(Math.round(circle.r));
        } else if (drag) {
          circle.x = Math.max(0, Math.min(IW, p.x - drag.dx));
          circle.y = Math.max(0, Math.min(IH, p.y - drag.dy));
        }
        draw();
      } else {
        const last = lasso[lasso.length - 1];
        if (Math.hypot(p.x - last.x, p.y - last.y) * view.s > 3) {
          lasso.push({ x: Math.max(0, Math.min(IW, p.x)), y: Math.max(0, Math.min(IH, p.y)) });
          draw();
        }
      }
    });
    const up = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      if (pointers.size === 0) drag = null;
      if (mode === 'lasso' && lasso.length) {
        lassoClosed = true;
        draw();
      }
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    slider.addEventListener('input', () => {
      circle.r = Number(slider.value);
      draw();
    });

    window.addEventListener('resize', layout);
    function done(v: Blob | null) {
      window.removeEventListener('resize', layout);
      overlay.remove();
      resolve(v);
    }
    function apply() {
      renderOut(OUT).toBlob((b) => done(b), 'image/png');
    }
    setMode('circle');
    requestAnimationFrame(layout);
  });
}
