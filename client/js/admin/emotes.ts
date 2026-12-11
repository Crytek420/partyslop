import { h, clear, toast } from '../common/dom.js';
import { t } from '../common/i18n.js';
import { emojiImg, emoteImg } from '../common/pixel.js';
import { confirmBtn } from '../common/ui.js';
import {
  stickerEditor,
  type StickerProject,
  type StickerResult,
} from '../common/sticker-editor.js';
import { EMOTE_EMOTIONS, type Emotion } from '/shared/items.js';
import {
  EMOTE_SCALE,
  EMOTE_SIZES,
  type AdminEmote,
  type AdminEmotes,
  type Emote,
  type EmoteSize,
} from '/shared/protocol.js';

/**
 * The emote bar on the admin page: emojis and pictures of the emotes folder (EMOTES_DIR, e.g. a
 * NAS share) in one sortable list. Emojis are added here; pictures are put into the folder or
 * uploaded here, and designed in the sticker editor (cut out, text, stickers, outline – animated
 * GIFs stay animated). Everything is stored in the folder itself.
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
/** quick picks for the emoji list (any other emoji can be pasted) */
const EMOJI_PICKS = [
  '😂',
  '🤣',
  '😆',
  '😊',
  '😍',
  '🥰',
  '😎',
  '🤩',
  '🥳',
  '😏',
  '🤔',
  '🧐',
  '😮',
  '😲',
  '😱',
  '🤯',
  '😳',
  '🥺',
  '😢',
  '😭',
  '😡',
  '🤬',
  '😤',
  '🙄',
  '😴',
  '🤮',
  '🤡',
  '💀',
  '👻',
  '💩',
  '🐐',
  '🦄',
  '❤️',
  '💔',
  '🔥',
  '✨',
  '💯',
  '💥',
  '👍',
  '👎',
  '👏',
  '🙌',
  '💪',
  '🤝',
  '🙏',
  '👀',
  '🎉',
  '🍻',
];
/** the sticker editor's result for emotes (the server makes 32×32 out of it) */
const EDIT_SIZE = 128;

const errorText = (code?: string) =>
  t(
    {
      too_large: 'admin.emotes.tooLarge',
      bad_image: 'admin.emotes.badImage',
      bad_emoji: 'admin.emotes.badEmoji',
      duplicate: 'admin.emotes.duplicate',
      read_only: 'admin.emotes.readOnlyErr',
    }[code ?? ''] ?? 'admin.error',
  );

const emoteOf = (e: AdminEmote): Emote =>
  e.type === 'emoji'
    ? { id: e.id, type: 'emoji', value: e.value, emotion: e.emotion }
    : { id: e.id, type: 'img', url: e.url ?? undefined, name: e.name, emotion: e.emotion };

function readDataUrl(f: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(f);
  });
}

/** The sticker editor's result as the server takes it. */
async function editBody(r: StickerResult) {
  return {
    data: await readDataUrl(r.blob),
    frames: r.frames,
    delays: r.delays,
    project: r.project,
  };
}

export function emotesPanel(call: Call): HTMLElement {
  const root = h('div.admin-emotes');
  const warnEl = h('div.admin-emote-warn');
  const hintEl = h('div.muted.admin-hint');
  const toolsEl = h('div.row.wrap.admin-emote-tools');
  const emojiBox = h('div.admin-emoji-add.hidden');
  const settingsEl = h('details.admin-emote-settings');
  const detailEl = h('div.admin-emote-detail-slot');
  const listEl = h('div.admin-emote-grid');
  let data: AdminEmotes | null = null;
  let open: string | null = null;

  const fileIn = h('input', {
    type: 'file',
    accept: 'image/png,image/jpeg,image/webp,image/gif,image/avif',
    multiple: true,
    hidden: true,
  });
  fileIn.addEventListener('change', () => {
    const files = [...(fileIn.files || [])];
    fileIn.value = '';
    if (files.length === 1) uploadOne(files[0]);
    else if (files.length) uploadMany(files);
  });

  root.append(warnEl, hintEl, toolsEl, settingsEl, emojiBox, detailEl, listEl, fileIn);

  const writable = () => !!data?.storage.writable;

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

  function render() {
    if (!data) return;
    const { storage, dir } = data;
    clear(warnEl);
    if (!storage.writable)
      warnEl.append(
        h('div.admin-warn', emojiImg('🔒', 16), ` ${t('admin.emotes.readOnly', { dir })}`),
      );
    if (storage.mounted === false)
      warnEl.append(
        h('div.admin-warn', emojiImg('⚠️', 16), ` ${t('admin.emotes.notMounted', { dir })}`),
      );
    clear(hintEl).append(t('admin.emotes.hint', { dir, size: data.size }));
    clear(toolsEl);
    if (writable())
      toolsEl.append(
        h(
          'button.btn.small.yellow',
          { onclick: () => fileIn.click() },
          emojiImg('📤', 16),
          ` ${t('admin.emotes.upload')}`,
        ),
        h(
          'button.btn.small.cyan',
          {
            onclick: () => {
              emojiBox.classList.toggle('hidden');
              if (!emojiBox.classList.contains('hidden')) renderEmojiBox();
            },
          },
          emojiImg('😀', 16),
          ` ${t('admin.emotes.addEmoji')}`,
        ),
      );
    toolsEl.append(
      h(
        'button.btn.small.ghost',
        { title: t('admin.emotes.rescanHint'), onclick: rescan },
        emojiImg('🔄', 16),
        ` ${t('admin.emotes.rescan')}`,
      ),
    );
    if (!writable()) emojiBox.classList.add('hidden');
    renderSettings();
    const el = clear(listEl);
    if (!data.emotes.length) el.append(h('div.muted', t('admin.emotes.none')));
    data.emotes.forEach((e, i) => el.append(card(e, i)));
    const cur = data.emotes.find((e) => e.id === open);
    if (cur) renderDetail(cur);
    else clear(detailEl);
  }

  /** GIF loops on the TV, cooldowns of the sizes (seconds). */
  function renderSettings() {
    if (!data) return;
    const st = data.settings;
    const num = (value: number, min: number, max: number) =>
      h('input.input.admin-num', {
        type: 'number',
        min: String(min),
        max: String(max),
        value: String(value),
        disabled: !writable(),
      });
    const loops = num(st.loops, 1, 10);
    const cds = Object.fromEntries(
      EMOTE_SIZES.map((sz) => [sz, num(Math.round(st.cooldowns[sz] / 100) / 10, 0, 600)]),
    );
    const wasOpen = settingsEl.open;
    clear(settingsEl).append(
      h('summary', emojiImg('⚙️', 14), ` ${t('admin.emotes.settings')}`),
      h(
        'div.admin-emote-settings-body',
        h(
          'label',
          h('b', t('admin.emotes.loops')),
          loops,
          h('span.muted', t('admin.emotes.loopsHint')),
        ),
        ...EMOTE_SIZES.map((sz) =>
          h(
            'label',
            h('b', t('admin.emotes.cooldown', { size: t(`admin.emotes.sizes.${sz}`) })),
            cds[sz],
            h('span.muted', t('admin.emotes.seconds')),
          ),
        ),
        writable()
          ? h(
              'button.btn.small.yellow',
              {
                onclick: async () => {
                  const r = await call('POST', '/api/admin/emotes/settings', {
                    loops: Number(loops.value),
                    cooldowns: Object.fromEntries(
                      EMOTE_SIZES.map((sz) => [sz, Math.round(Number(cds[sz].value) * 1000)]),
                    ),
                  });
                  if (!r.ok) return void toast(errorText(r.error), { cls: 'err' });
                  toast(t('admin.emotes.settingsSaved'));
                  load();
                },
              },
              emojiImg('💾', 14),
              ` ${t('admin.emotes.save')}`,
            )
          : null,
      ),
    );
    settingsEl.open = wasOpen;
  }

  async function rescan() {
    const r = await call('POST', '/api/admin/emotes/rescan');
    if (!r.ok) return void toast(t('admin.error'), { cls: 'err' });
    toast(t('admin.emotes.rescanned'));
    load();
  }

  // --------------------------------------------------------------- the list

  function card(e: AdminEmote, i: number) {
    const n = data!.emotes.length;
    return h(
      `div.admin-emote${e.hidden ? '.is-hidden' : ''}${e.error ? '.is-broken' : ''}${open === e.id ? '.is-open' : ''}`,
      h(
        'button.admin-emote-pic',
        { title: t('admin.emotes.edit'), onclick: () => toggle(e.id) },
        e.type === 'img' && !e.url ? emojiImg('⚠️', 32) : emoteImg(emoteOf(e), 48),
      ),
      h('div.admin-emote-name', { title: e.file ?? e.name }, e.name),
      h(
        'div.admin-emote-meta',
        e.emotion
          ? h(
              'span',
              { title: t(`admin.emotes.emotions.${e.emotion}`) },
              emojiImg(EMOTION_ICON[e.emotion], 14),
            )
          : h('span.muted', { title: t('admin.emotes.noEmotion') }, '–'),
        h(
          `span.chip.admin-emote-src.${e.type}`,
          t(e.type === 'emoji' ? 'admin.emotes.emoji' : 'admin.emotes.picture'),
        ),
        e.type === 'img' && (e.frames ?? 1) > 1 ? h('span.chip.admin-emote-gif', 'GIF') : null,
        e.edited ? h('span.chip.admin-emote-edited', t('admin.emotes.edited')) : null,
        e.hidden ? h('span.chip.admin-emote-hidden', t('admin.emotes.hidden')) : null,
        h(
          `span.chip.admin-emote-size.size-${e.size}`,
          { title: t(`admin.emotes.sizes.${e.size}`) },
          e.size,
        ),
        e.nsfw ? h('span.chip.admin-emote-nsfw', '18+') : null,
      ),
      writable()
        ? h(
            'div.row.admin-emote-actions',
            h(
              'button.btn.small.ghost',
              { title: t('admin.emotes.left'), disabled: i === 0, onclick: () => move(i, -1) },
              '◀',
            ),
            h(
              'button.btn.small.ghost',
              { title: t('admin.emotes.right'), disabled: i === n - 1, onclick: () => move(i, 1) },
              '▶',
            ),
          )
        : null,
    );
  }

  function toggle(id: string) {
    open = open === id ? null : id;
    render();
    if (open) detailEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  async function move(i: number, d: number) {
    if (!data) return;
    const ids = data.emotes.map((e) => e.id);
    [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
    const r = await call('POST', '/api/admin/emotes/order', { ids });
    if (!r.ok) toast(errorText(r.error), { cls: 'err' });
    load();
  }

  // --------------------------------------------------------------- emojis

  function renderEmojiBox() {
    const input = h('input.input.admin-emoji-input', {
      maxlength: '16',
      placeholder: t('admin.emotes.emojiInput'),
      autocomplete: 'off',
    });
    const err = h('div.err');
    const add = async (value: string) => {
      err.textContent = '';
      const r = await call('POST', '/api/admin/emotes', { type: 'emoji', value: value.trim() });
      if (!r.ok) return void (err.textContent = errorText(r.error));
      toast(t('admin.emotes.emojiAdded'));
      input.value = '';
      load();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && input.value.trim()) add(input.value);
    });
    const have = new Set(data?.emotes.filter((e) => e.type === 'emoji').map((e) => e.value));
    clear(emojiBox).append(
      h(
        'div.row.wrap',
        input,
        h(
          'button.btn.small.yellow',
          { onclick: () => input.value.trim() && add(input.value) },
          t('admin.emotes.add'),
        ),
        err,
      ),
      h(
        'div.admin-emoji-picks',
        EMOJI_PICKS.filter((e) => !have.has(e)).map((e) =>
          h('button.admin-emoji-pick', { title: e, onclick: () => add(e) }, emojiImg(e, 24)),
        ),
      ),
    );
    input.focus();
  }

  // --------------------------------------------------------------- details

  function emotionSelect(e: AdminEmote) {
    const sel = h('select.input', { disabled: !writable() });
    const dflt = e.defaultEmotion
      ? `${EMOTION_ICON[e.defaultEmotion]} ${t(`admin.emotes.emotions.${e.defaultEmotion}`)}`
      : t('admin.emotes.noEmotion');
    sel.append(
      h('option', { value: 'auto' }, t('admin.emotes.emotionAuto', { emotion: dflt })),
      h('option', { value: 'none' }, t('admin.emotes.noEmotion')),
      ...EMOTE_EMOTIONS.map((x) =>
        h('option', { value: x }, `${EMOTION_ICON[x]} ${t(`admin.emotes.emotions.${x}`)}`),
      ),
    );
    sel.value = !e.emotionSet ? 'auto' : (e.emotion ?? 'none');
    return sel;
  }

  function check(label: string, on: boolean) {
    const el = h(`div.check${on ? '.on' : ''}`, h('div.box'), h('span', label));
    if (writable()) el.addEventListener('click', () => el.classList.toggle('on'));
    return el;
  }

  function renderDetail(e: AdminEmote) {
    const nameIn =
      e.type === 'img'
        ? h('input.input', {
            maxlength: '40',
            value: e.name,
            placeholder: e.defaultName ?? '',
            autocomplete: 'off',
            disabled: !writable(),
          })
        : null;
    const emoSel = emotionSelect(e);
    const sizeSel = h('select.input', { disabled: !writable() });
    // the server's default: M for animated emotes (served as GIF), else S
    const autoSize = /\.gif\?/.test(e.url ?? '') ? 'M' : 'S';
    sizeSel.append(
      h(
        'option',
        { value: 'auto' },
        t('admin.emotes.sizeAuto', { size: t(`admin.emotes.sizes.${autoSize}`) }),
      ),
      ...EMOTE_SIZES.map((sz) => h('option', { value: sz }, t(`admin.emotes.sizes.${sz}`))),
    );
    sizeSel.value = e.sizeSet ? e.size : 'auto';
    const hide = check(t('admin.emotes.hide'), e.hidden);
    const nsfw = check(t('admin.emotes.nsfw'), e.nsfw);
    const save = async () => {
      const body: Record<string, unknown> = {
        emotion: emoSel.value,
        hidden: hide.classList.contains('on'),
        nsfw: nsfw.classList.contains('on'),
        size: sizeSel.value,
      };
      if (nameIn) body.name = nameIn.value;
      const r = await call('POST', `/api/admin/emotes/${encodeURIComponent(e.id)}`, body);
      if (!r.ok) return void toast(errorText(r.error), { cls: 'err' });
      toast(t('admin.emotes.saved'));
      load();
    };
    const remove = async () => {
      const r = await call('DELETE', `/api/admin/emotes/${encodeURIComponent(e.id)}`);
      if (!r.ok) return void toast(errorText(r.error), { cls: 'err' });
      open = null;
      load();
    };
    clear(detailEl).append(
      h(
        'div.panel.dark.admin-emote-detail',
        h(
          'div.admin-emote-detail-head',
          h(
            'div.admin-emote-big',
            e.type === 'img' && !e.url ? emojiImg('⚠️', 48) : emoteImg(emoteOf(e), 96),
          ),
          h(
            'div.grow',
            h('h3', t('admin.emotes.editTitle', { name: e.name })),
            e.type === 'img'
              ? h(
                  'div.muted',
                  t('admin.emotes.file', { file: e.file ?? '' }),
                  h('br'),
                  t('admin.emotes.dims', {
                    w: e.width ?? 0,
                    h: e.height ?? 0,
                    frames: e.frames ?? 1,
                  }),
                )
              : null,
            e.error ? h('div.err', t('admin.emotes.broken')) : null,
          ),
        ),
        h(
          'div.admin-emote-fields',
          nameIn ? h('label', h('b', t('admin.emotes.name')), nameIn) : null,
          h('label', h('b', t('admin.emotes.emotion')), emoSel),
          h('label', h('b', t('admin.emotes.size')), sizeSel),
          hide,
          nsfw,
        ),
        h(
          'div.row.wrap',
          writable() && e.type === 'img' && !e.error
            ? h(
                'button.btn.small.cyan',
                { onclick: () => designPicture(e) },
                emojiImg('🎨', 14),
                ` ${t('admin.emotes.openEditor')}`,
              )
            : null,
          writable() && e.edited
            ? h(
                'button.btn.small.ghost',
                { onclick: () => restoreOriginal(e) },
                t('admin.emotes.original'),
              )
            : null,
          writable()
            ? h(
                'button.btn.small.yellow',
                { onclick: save },
                emojiImg('💾', 14),
                ` ${t('admin.emotes.save')}`,
              )
            : null,
          h('button.btn.small.ghost', { onclick: () => toggle(e.id) }, t('admin.emotes.cancel')),
          h('div.grow'),
          writable()
            ? confirmBtn(
                'btn.red.small',
                t(e.type === 'img' ? 'admin.emotes.deleteFile' : 'admin.emotes.delete'),
                remove,
              )
            : null,
        ),
      ),
    );
  }

  // --------------------------------------------------------------- pictures

  /** Opens the sticker editor for a picture (with its earlier edit) and stores the result. */
  async function designPicture(e: AdminEmote) {
    try {
      const source = await (
        await fetch(`${e.sourceUrl}?t=${Date.now()}`, { cache: 'no-store' })
      ).blob();
      let project: StickerProject | null = null;
      if (e.edited) {
        const res = await fetch(`/api/admin/emotes/${encodeURIComponent(e.id)}/project`, {
          cache: 'no-store',
        });
        if (res.ok) project = (await res.json()) as StickerProject;
      }
      const r = await sticker(source, project, e.size);
      if (!r) return;
      const res = await call('POST', `/api/admin/emotes/${encodeURIComponent(e.id)}`, {
        edit: await editBody(r),
      });
      if (!res.ok) return void toast(errorText(res.error), { cls: 'err' });
      toast(t('admin.emotes.saved'));
      load();
    } catch {
      toast(t('admin.error'), { cls: 'err' });
    }
  }

  /** `size`: the preview shows the emote with the pixels of that size (L: 4× as many as S). */
  function sticker(source: Blob, project: StickerProject | null = null, size: EmoteSize = 'S') {
    return stickerEditor({
      source,
      title: t('admin.emotes.stickerTitle'),
      outSize: EDIT_SIZE,
      previewSize: (data?.size ?? 32) * EMOTE_SCALE[size],
      animated: true,
      project,
    });
  }

  async function restoreOriginal(e: AdminEmote) {
    const r = await call('POST', `/api/admin/emotes/${encodeURIComponent(e.id)}`, { edit: null });
    if (!r.ok) return void toast(errorText(r.error), { cls: 'err' });
    toast(t('admin.emotes.originalDone'));
    load();
  }

  /** One picture: designed in the sticker editor first (cancel: no upload). */
  async function uploadOne(f: File) {
    if (data && f.size > data.maxBytes)
      return void toast(t('admin.emotes.tooLarge'), { cls: 'err' });
    let r: StickerResult | null;
    try {
      // new GIFs are M unless set otherwise
      r = await sticker(f, null, f.type === 'image/gif' ? 'M' : 'S');
    } catch {
      return void toast(t('admin.emotes.badImage'), { cls: 'err' });
    }
    if (!r) return;
    const res = await call('POST', '/api/admin/emotes', {
      data: await readDataUrl(f),
      filename: f.name,
      // untouched: the server makes the emote from the picture itself
      ...(r.changed ? { edit: await editBody(r) } : {}),
    });
    if (!res.ok) return void toast(errorText(res.error), { cls: 'err' });
    toast(t('admin.emotes.uploadedN', { n: 1 }));
    open = (res.emote as AdminEmote | undefined)?.id ?? null;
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

  load();
  return root;
}
