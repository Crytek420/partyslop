import { h, clear, toast } from '../common/dom.js';
import { t } from '../common/i18n.js';
import { avatarEl, emojiImg, FACE_EMOTIONS } from '../common/pixel.js';
import { cutoutEditor } from './editor.js';
import type { ApiCall } from '../common/api.js';
import type { Look } from '../common/pixel.js';
import type { ItemLock, PublicProfile, ShopListing } from '/shared/protocol.js';
import type { Slot } from '/shared/items.js';

interface SectionOptions {
  call: ApiCall;
  /** the profile as it looks right now (color/build may be unsaved) */
  me: () => PublicProfile;
  onProfile: (p: PublicProfile) => void;
}

/**
 * Profile editor sections (only for existing profiles – the endpoints need one):
 *  - emotionFaces: an optional selfie per emotion (happy, laughing, …); without one the avatar
 *    uses the normal selfie, and without any selfie a pixel face for the emotion
 *  - wardrobe: the accessory shop (hats, glasses, capes, boots) and titles. Changes apply at once.
 * `call(method, url, body, raw)` is the player app's fetch helper; onProfile(profile) gets the
 * updated public profile after every change.
 */
export function emotionFaces({ call, me, onProfile }: SectionOptions): HTMLElement {
  const grid = h('div.emo-grid');
  const fileInput = h('input', { type: 'file', accept: 'image/*', capture: 'user', class: 'hidden' });
  let target: string | null = null;
  let profile = me();

  const upload = async (blob: Blob) => {
    const r = await call('POST', `/api/profile/image?face=${target}`, blob, true);
    if (!r.ok) {
      toast(t('player.uploadFailed'), { cls: 'err' });
      return;
    }
    profile = r.profile;
    onProfile(profile);
    draw();
  };
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    fileInput.value = '';
    if (!f || !target) return;
    const blob = await cutoutEditor(f);
    if (blob) upload(blob);
  });

  function draw() {
    clear(grid);
    for (const emo of FACE_EMOTIONS) {
      const own = !!profile.faces?.[emo];
      grid.append(h(`div.card.emo-cell${own ? '.own' : ''}`,
        avatarEl(profile, { pose: emo, scale: 2 }),
        h('div.emo-name', t(`emotions.${emo}`)),
        h('div.row.emo-btns',
          h('button.btn.small', { onclick: () => { target = emo; fileInput.click(); }, title: t('player.selfie') }, emojiImg('📷', 16)),
          own ? h('button.btn.small.ghost', {
            title: t('player.noPicture'),
            onclick: async () => {
              const r = await call('DELETE', `/api/profile/image?face=${emo}`);
              if (r.ok) {
                profile = r.profile;
                onProfile(profile);
                draw();
              }
            },
          }, '✕') : null)));
    }
  }
  draw();
  return h('div.col', h('div.muted.small-hint', t('player.emotionsHint')), grid, fileInput);
}

const SLOT_ICON: Record<Slot, string> = { hat: '🎩', glasses: '🕶️', outfit: '👕', cape: '🦸', boots: '👢' };

export function wardrobe({ call, me, onProfile }: SectionOptions): HTMLElement {
  const box = h('div.col.wardrobe', h('div.muted.blink', t('common.loading')));
  let shop: ShopListing | null = null;
  let slot: Slot = 'hat';

  async function load() {
    const r = await call('GET', '/api/shop');
    if (!r.ok) return;
    shop = r as unknown as ShopListing;
    draw();
  }

  async function equip(id: string | null) {
    const r = await call('POST', '/api/profile/equip', { slot, id });
    if (!r.ok) {
      toast(t('shop.locked'), { cls: 'err' });
      return;
    }
    if (shop) shop.equip = r.profile.equip;
    onProfile(r.profile);
    draw();
  }

  async function setTitle(key: string | null) {
    const r = await call('POST', '/api/profile/title', { key });
    if (!r.ok) return;
    if (shop) shop.title = key;
    onProfile(r.profile);
    draw();
  }

  /** The player wearing the item (preview tile). */
  const tryOn = (id: string | null) => {
    const look: Look = { ...me(), equip: { ...shop?.equip, [slot]: id || undefined } };
    return avatarEl(look, { pose: 'idle', scale: 2 });
  };

  function draw() {
    if (!shop) return;
    const s = shop;
    clear(box);
    const tabs = h('div.row.wrap.shop-tabs', shop.slots.map((s) => h(`button.btn.small${s === slot ? '.selected' : '.ghost'}`, {
      onclick: () => { slot = s; draw(); },
    }, emojiImg(SLOT_ICON[s], 18), t(`shop.slots.${s}`))));
    const grid = h('div.shop-grid');
    grid.append(h(`button.card.shop-item${!s.equip[slot] ? '.on' : ''}`, { onclick: () => equip(null) }, tryOn(null), h('div.shop-name', t('shop.none'))));
    for (const it of s.items.filter((x) => x.slot === slot)) {
      const locked = it.lock;
      grid.append(h(`button.card.shop-item${s.equip[slot] === it.id ? '.on' : ''}${locked ? '.locked' : ''}`, {
        disabled: !!locked,
        title: locked ? lockText(locked) : it.name,
        onclick: () => equip(it.id),
      }, tryOn(it.id), h('div.shop-name', it.name),
      it.custom ? h('span.chip.custom', t('lobby.custom')) : null,
      locked ? h('div.shop-lock', emojiImg('🔒', 14), lockText(locked)) : null));
    }
    const titles = h('div.title-list',
      h(`button.card.title-item${!s.title ? '.on' : ''}`, { onclick: () => setTitle(null) }, t('shop.noTitle')),
      s.titles.map((x) => h(`button.card.title-item${s.title === x.key ? '.on' : ''}`, { onclick: () => setTitle(x.key) }, emojiImg(x.icon, 18), h('span', x.text))));
    box.append(tabs, grid, h('label.lbl', t('shop.titles')),
      s.titles.length ? titles : h('div.muted', t('shop.noTitles')));
  }
  load();
  return box;
}

function lockText(lock: ItemLock): string {
  if (lock.reason === 'achievement') return t('shop.needsAchievement', { name: lock.name });
  if (lock.reason === 'price') return t('shop.price', { n: lock.price });
  return '';
}
