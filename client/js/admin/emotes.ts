import { h, clear, toast } from '../common/dom.js';
import { t } from '../common/i18n.js';
import { emojiImg, emoteImg } from '../common/pixel.js';
import { confirmBtn } from '../common/ui.js';
import { EMOTE_EMOTIONS, type Emotion } from '/shared/items.js';
import type { AdminEmote, AdminEmotes, EmoteCrop } from '/shared/protocol.js';

/**
 * Custom emotes on the admin page: pictures from the NAS folder (EMOTES_DIR) and uploaded ones.
 * Each can be renamed, given an emotion, hidden, sorted and cropped; animated GIFs stay animated
 * (pixelated to 32×32 like the still ones). The server stores the changes – the NAS folder itself
 * may be read-only.
 */

type Call = (
  method: string,
  url: string,
  body?: unknown,
) => Promise<{ ok: boolean; error?: string; [k: string]: unknown }>;

const EMOTION_ICON: Record<Emotion, string> = {
  happy: '😊',
  laughing: '😂',
  proud: '😎',
  thinking: '🤔',
  surprised: '😮',
  angry: '😡',
  sad: '😢',
  disappointed: '🙄',
};
/** the crop stage: the picture fits into this box (CSS pixels) */
const STAGE = 360;
/** the smallest crop (picture pixels) */
const MIN_CROP = 4;

const errorText = (code?: string) =>
  t(
    code === 'too_large'
      ? 'admin.emotes.tooLarge'
      : code === 'bad_image'
        ? 'admin.emotes.badImage'
        : 'admin.error',
  );

/** What the editor works on: a stored emote, or a picture that is about to be uploaded. */
interface Draft {
  emote: AdminEmote | null;
  file: File | null;
  src: string;
  name: string;
  emotion: Emotion | null | 'auto';
  hidden: boolean;
  still: boolean;
  crop: EmoteCrop | null;
  /** the picture may be animated (GIF / WebP): offer "keep the animation" */
  animated: boolean;
}

export function emotesPanel(call: Call): HTMLElement {
  const root = h('div.admin-emotes');
  const listEl = h('div.admin-emote-grid');
  const emojiEl = h('div.admin-emote-emojis');
  const hintEl = h('div.muted.admin-hint');
  const editorEl = h('div.admin-emote-editor-slot');
  let data: AdminEmotes | null = null;

  const fileIn = h('input', {
    type: 'file',
    accept: 'image/png,image/jpeg,image/webp,image/gif,image/avif',
    multiple: true,
    hidden: true,
  });
  fileIn.addEventListener('change', () => {
    const files = [...(fileIn.files || [])];
    fileIn.value = '';
    if (files.length === 1) openEditor(null, files[0]);
    else if (files.length) uploadMany(files);
  });

  root.append(
    hintEl,
    h(
      'div.row.wrap.admin-emote-tools',
      h(
        'button.btn.small.yellow',
        { onclick: () => fileIn.click() },
        emojiImg('📤', 16),
        ` ${t('admin.emotes.upload')}`,
      ),
      h(
        'button.btn.small.ghost',
        { title: t('admin.emotes.rescanHint'), onclick: rescan },
        emojiImg('🔄', 16),
        ` ${t('admin.emotes.rescan')}`,
      ),
      fileIn,
    ),
    editorEl,
    emojiEl,
    listEl,
  );

  async function load() {
    try {
      const res = await fetch('/api/admin/emotes', { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      data = (await res.json()) as AdminEmotes;
      render();
    } catch {
      clear(listEl).append(h('div.err', t('admin.offlineServer')));
    }
  }

  async function rescan() {
    const r = await call('POST', '/api/admin/emotes/rescan');
    if (!r.ok) return void toast(t('admin.error'), { cls: 'err' });
    toast(t('admin.emotes.rescanned'));
    load();
  }

  function render() {
    if (!data) return;
    clear(hintEl).append(t('admin.emotes.hint', { dir: data.dir, size: data.size }));
    clear(emojiEl).append(
      h('span.muted', `${t('admin.emotes.emojis')} `),
      ...data.emojis.map((e) => emoteImg(e, 24)),
    );
    const el = clear(listEl);
    if (!data.emotes.length) return void el.append(h('div.muted', t('admin.emotes.none')));
    data.emotes.forEach((e, i) => el.append(card(e, i)));
  }

  function card(e: AdminEmote, i: number) {
    const list = data!.emotes;
    const badges = [
      h(
        `span.chip.admin-emote-src.${e.source}`,
        { title: e.file },
        t(e.source === 'nas' ? 'admin.emotes.nas' : 'admin.emotes.uploaded'),
      ),
      e.frames > 1 && !e.still ? h('span.chip.admin-emote-gif', 'GIF') : null,
      e.hidden ? h('span.chip.admin-emote-hidden', t('admin.emotes.hidden')) : null,
    ];
    return h(
      `div.admin-emote${e.hidden ? '.is-hidden' : ''}${e.error ? '.is-broken' : ''}`,
      h(
        'button.admin-emote-pic',
        { title: t('admin.emotes.edit'), onclick: () => openEditor(e, null) },
        e.url
          ? h('img.px', { src: e.url, alt: e.name, width: 64, height: 64, draggable: 'false' })
          : emojiImg('⚠️', 32),
      ),
      h('div.admin-emote-name', { title: e.name }, e.name),
      h(
        'div.admin-emote-meta',
        e.emotion
          ? emojiImg(EMOTION_ICON[e.emotion], 16)
          : h('span.muted', { title: t('admin.emotes.noEmotion') }, '–'),
        ...badges,
      ),
      e.error ? h('div.err.admin-emote-err', t('admin.emotes.broken')) : null,
      h(
        'div.row.admin-emote-actions',
        h(
          'button.btn.small.ghost',
          { title: t('admin.emotes.left'), disabled: i === 0, onclick: () => move(i, -1) },
          '◀',
        ),
        h(
          'button.btn.small.ghost',
          {
            title: t('admin.emotes.right'),
            disabled: i === list.length - 1,
            onclick: () => move(i, 1),
          },
          '▶',
        ),
        h(
          'button.btn.small.cyan',
          { title: t('admin.emotes.edit'), onclick: () => openEditor(e, null) },
          emojiImg('✏️', 14),
        ),
      ),
    );
  }

  async function move(i: number, d: number) {
    if (!data) return;
    const ids = data.emotes.map((e) => e.id);
    [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
    const r = await call('POST', '/api/admin/emotes/order', { ids });
    if (!r.ok) toast(t('admin.error'), { cls: 'err' });
    load();
  }

  async function uploadMany(files: File[]) {
    let ok = 0;
    for (const f of files) {
      if (data && f.size > data.maxBytes) {
        toast(`${f.name}: ${t('admin.emotes.tooLarge')}`, { cls: 'err' });
        continue;
      }
      const r = await call('POST', '/api/admin/emotes', {
        data: await readDataUrl(f),
        filename: f.name,
      });
      if (r.ok) ok++;
      else toast(`${f.name}: ${errorText(r.error)}`, { cls: 'err' });
    }
    if (ok) toast(t('admin.emotes.uploadedN', { n: ok }));
    load();
  }

  // ----------------------------------------------------------- editor

  let closeEditor: (() => void) | null = null;

  function openEditor(e: AdminEmote | null, file: File | null) {
    closeEditor?.();
    if (file && data && file.size > data.maxBytes)
      return void toast(t('admin.emotes.tooLarge'), { cls: 'err' });
    const d: Draft = {
      emote: e,
      file,
      src: file ? URL.createObjectURL(file) : `${e!.sourceUrl}?t=${Date.now()}`,
      name: e ? e.name : file!.name.replace(/\.[^.]+$/, '').slice(0, 40),
      emotion: e ? (e.emotionSet ? e.emotion : 'auto') : null,
      hidden: e?.hidden ?? false,
      still: e?.still ?? false,
      crop: e?.crop ?? null,
      animated: e ? e.frames > 1 : /gif|webp/i.test(file!.type),
    };
    const ed = editor(d, {
      save: async () => {
        const body: Record<string, unknown> = {
          name: d.name,
          emotion: d.emotion,
          hidden: d.hidden,
          still: d.still,
          crop: d.crop,
        };
        let r;
        if (d.file) {
          body.data = await readDataUrl(d.file);
          body.filename = d.file.name;
          r = await call('POST', '/api/admin/emotes', body);
        } else r = await call('POST', `/api/admin/emotes/${encodeURIComponent(d.emote!.id)}`, body);
        if (!r.ok) return void toast(errorText(r.error), { cls: 'err' });
        toast(t('admin.emotes.saved'));
        close();
        load();
      },
      remove: async () => {
        const r = await call('DELETE', `/api/admin/emotes/${encodeURIComponent(d.emote!.id)}`);
        if (!r.ok) return void toast(t('admin.error'), { cls: 'err' });
        close();
        load();
      },
      cancel: () => close(),
    });
    const close = () => {
      ed.stop();
      if (d.file) URL.revokeObjectURL(d.src);
      ed.el.remove();
      closeEditor = null;
    };
    closeEditor = close;
    clear(editorEl).append(ed.el);
    ed.el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  load();
  return root;
}

function readDataUrl(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(f);
  });
}

/**
 * The editor: the picture with a crop box (drag it, drag its corner, or drag a new box), a live
 * preview of the 32×32 pixel emote (animated GIFs play), name, emotion, hidden, still.
 */
function editor(
  d: Draft,
  act: { save: () => Promise<void>; remove: () => Promise<void>; cancel: () => void },
) {
  const img = h('img.admin-crop-img', { src: d.src, alt: '', draggable: 'false' });
  const box = h('div.admin-crop-box', h('div.admin-crop-handle'));
  const stage = h('div.admin-crop-stage', img, box);
  const preview = h('canvas.admin-emote-preview', { width: 32, height: 32 });
  const small = h('canvas.admin-emote-preview.small', { width: 32, height: 32 });
  const sizeEl = h('div.muted');
  // the first frame (for "still"): createImageBitmap of a GIF gives its first frame
  let first: ImageBitmap | null = null;
  let W = 0;
  let H = 0;
  let square = true;
  let raf = 0;

  const full = (): EmoteCrop => ({ x: 0, y: 0, w: W, h: H });
  const crop = () => d.crop ?? full();

  function layout() {
    if (!W) return;
    // fills the stage (small pictures up to 8×) – it may shrink on narrow screens
    const scale = Math.min(8, STAGE / Math.max(W, H));
    stage.style.width = `${Math.round(W * scale)}px`;
    stage.style.aspectRatio = `${W} / ${H}`;
    const c = crop();
    const pct = (v: number, of: number) => `${(v / of) * 100}%`;
    Object.assign(box.style, {
      left: pct(c.x, W),
      top: pct(c.y, H),
      width: pct(c.w, W),
      height: pct(c.h, H),
    });
  }

  function setCrop(c: EmoteCrop | null) {
    if (c) {
      const x = Math.round(Math.min(Math.max(0, c.x), W - MIN_CROP));
      const y = Math.round(Math.min(Math.max(0, c.y), H - MIN_CROP));
      const w = Math.round(Math.min(Math.max(MIN_CROP, c.w), W - x));
      const hh = Math.round(Math.min(Math.max(MIN_CROP, c.h), H - y));
      c = x === 0 && y === 0 && w === W && hh === H ? null : { x, y, w, h: hh };
    }
    d.crop = c;
    layout();
  }

  /** the largest square in the middle */
  function centerSquare() {
    const s = Math.min(W, H);
    setCrop({ x: (W - s) / 2, y: (H - s) / 2, w: s, h: s });
  }

  // dragging: move the box, its corner, or a new box from the press point
  stage.addEventListener('pointerdown', (ev) => {
    if (!W) return;
    ev.preventDefault();
    const r = stage.getBoundingClientRect();
    const px = (e: PointerEvent) => ({
      x: ((e.clientX - r.left) / r.width) * W,
      y: ((e.clientY - r.top) / r.height) * H,
    });
    const p0 = px(ev);
    const c0 = crop();
    const target = ev.target as HTMLElement;
    const mode = target.classList.contains('admin-crop-handle')
      ? 'resize'
      : // the whole picture (no crop yet): the box covers everything – dragging makes a new one
        target === box && d.crop
        ? 'move'
        : 'new';
    stage.setPointerCapture(ev.pointerId);
    const onMove = (e: PointerEvent) => {
      const p = px(e);
      if (mode === 'move') {
        const x = Math.min(Math.max(0, c0.x + p.x - p0.x), W - c0.w);
        const y = Math.min(Math.max(0, c0.y + p.y - p0.y), H - c0.h);
        setCrop({ ...c0, x, y });
        return;
      }
      const ox = mode === 'resize' ? c0.x : Math.min(p0.x, p.x);
      const oy = mode === 'resize' ? c0.y : Math.min(p0.y, p.y);
      let w = mode === 'resize' ? p.x - c0.x : Math.abs(p.x - p0.x);
      let hh = mode === 'resize' ? p.y - c0.y : Math.abs(p.y - p0.y);
      if (square) w = hh = Math.min(Math.max(w, hh), W - ox, H - oy);
      setCrop({ x: ox, y: oy, w: Math.max(MIN_CROP, w), h: Math.max(MIN_CROP, hh) });
    };
    const onUp = () => {
      stage.removeEventListener('pointermove', onMove);
      stage.removeEventListener('pointerup', onUp);
      stage.removeEventListener('pointercancel', onUp);
    };
    stage.addEventListener('pointermove', onMove);
    stage.addEventListener('pointerup', onUp);
    stage.addEventListener('pointercancel', onUp);
  });

  /** the emote as the server makes it: the crop fitted (contain) into 32×32 */
  function draw() {
    raf = requestAnimationFrame(draw);
    if (!W) return;
    const c = crop();
    const s = Math.min(32 / c.w, 32 / c.h);
    const dw = c.w * s;
    const dh = c.h * s;
    const src: CanvasImageSource = d.still && first ? first : img;
    for (const cv of [preview, small]) {
      const ctx = cv.getContext('2d')!;
      ctx.clearRect(0, 0, 32, 32);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(src, c.x, c.y, c.w, c.h, (32 - dw) / 2, (32 - dh) / 2, dw, dh);
    }
  }

  img.addEventListener('load', async () => {
    W = img.naturalWidth;
    H = img.naturalHeight;
    // a stored crop from a picture that changed on the NAS: fit it in
    if (d.crop) setCrop(d.crop);
    // a new upload: the middle square is a good start
    else if (!d.emote && W !== H) centerSquare();
    layout();
    sizeEl.textContent = t('admin.emotes.size', {
      w: W,
      h: H,
      frames: d.emote?.frames ?? '?',
    });
    try {
      const blob = await (await fetch(d.src)).blob();
      first = await createImageBitmap(blob);
    } catch {
      first = null;
    }
  });
  img.addEventListener('error', () => {
    sizeEl.textContent = t('admin.emotes.badImage');
  });
  raf = requestAnimationFrame(draw);

  // ------------------------------------------------------------- fields
  const nameIn = h('input.input', {
    maxlength: '40',
    value: d.name,
    placeholder: d.emote?.defaultName ?? '',
    autocomplete: 'off',
  });
  nameIn.addEventListener('input', () => {
    d.name = nameIn.value;
  });

  const emotionSel = h('select.input');
  const opt = (value: string, label: string) =>
    h('option', { value, selected: String(d.emotion) === value }, label);
  if (d.emote?.source === 'nas')
    emotionSel.append(
      opt(
        'auto',
        t('admin.emotes.emotionAuto', {
          emotion: d.emote.defaultEmotion
            ? t(`admin.emotes.emotions.${d.emote.defaultEmotion}`)
            : t('admin.emotes.noEmotion'),
        }),
      ),
    );
  emotionSel.append(opt('null', t('admin.emotes.noEmotion')));
  for (const e of EMOTE_EMOTIONS)
    emotionSel.append(opt(e, `${EMOTION_ICON[e]} ${t(`admin.emotes.emotions.${e}`)}`));
  if (d.emotion === 'auto' && d.emote?.source !== 'nas') d.emotion = null;
  emotionSel.value = String(d.emotion);
  emotionSel.addEventListener('change', () => {
    const v = emotionSel.value;
    d.emotion = v === 'null' ? null : (v as Emotion | 'auto');
  });

  const check = (label: string, get: () => boolean, set: (v: boolean) => void, title = '') => {
    const el = h(
      `div.check${get() ? '.on' : ''}`,
      {
        title,
        onclick: () => {
          set(!get());
          el.classList.toggle('on', get());
        },
      },
      h('div.box'),
      h('span', label),
    );
    return el;
  };

  const errEl = h('div.err');
  const saveBtn = h(
    'button.btn.small.yellow',
    {
      onclick: async () => {
        saveBtn.disabled = true;
        errEl.textContent = '';
        try {
          await act.save();
        } finally {
          saveBtn.disabled = false;
        }
      },
    },
    emojiImg('💾', 14),
    ` ${t(d.file ? 'admin.emotes.uploadSave' : 'admin.emotes.save')}`,
  );

  const el = h(
    'div.panel.dark.admin-emote-editor',
    h(
      'h3',
      d.file ? t('admin.emotes.newTitle') : t('admin.emotes.editTitle', { name: d.emote!.name }),
    ),
    h(
      'div.admin-emote-editor-body',
      h(
        'div.admin-crop',
        stage,
        sizeEl,
        h(
          'div.row.wrap',
          check(
            t('admin.emotes.square'),
            () => square,
            (v) => (square = v),
          ),
          h(
            'button.btn.small.ghost',
            { onclick: () => W && centerSquare() },
            t('admin.emotes.cropCenter'),
          ),
          h('button.btn.small.ghost', { onclick: () => setCrop(null) }, t('admin.emotes.cropAll')),
        ),
        h('div.muted', t('admin.emotes.cropHint')),
      ),
      h(
        'div.admin-emote-fields',
        h('div.admin-emote-previews', preview, small),
        h('div.muted', t('admin.emotes.previewHint')),
        h('label', h('b', t('admin.emotes.name')), nameIn),
        h('label', h('b', t('admin.emotes.emotion')), emotionSel),
        check(
          t('admin.emotes.hide'),
          () => d.hidden,
          (v) => (d.hidden = v),
        ),
        d.animated
          ? check(
              t('admin.emotes.keepAnim'),
              () => !d.still,
              (v) => (d.still = !v),
              t('admin.emotes.keepAnimHint'),
            )
          : null,
        d.emote?.source === 'nas'
          ? h(
              'div.muted',
              emojiImg('💾', 14),
              ` ${t('admin.emotes.nasFile', { file: d.emote.file })}`,
            )
          : null,
        errEl,
        h(
          'div.row.wrap',
          saveBtn,
          h('button.btn.small.ghost', { onclick: act.cancel }, t('admin.emotes.cancel')),
          d.emote
            ? confirmBtn(
                'btn.red.small',
                t(d.emote.source === 'nas' ? 'admin.emotes.reset' : 'admin.emotes.delete'),
                act.remove,
              )
            : null,
        ),
      ),
    ),
  );

  return {
    el,
    stop() {
      cancelAnimationFrame(raf);
      first?.close();
    },
  };
}
