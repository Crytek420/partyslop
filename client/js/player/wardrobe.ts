import { h, clear, toast } from '../common/dom.js';
import { t } from '../common/i18n.js';
import { avatarEl, emojiImg, iconText, FACE_EMOTIONS } from '../common/pixel.js';
import { cutoutEditor } from './editor.js';
import type { ApiCall } from '../common/api.js';
import type { Look } from '../common/pixel.js';
import type { PublicProfile, ShopListing } from '/shared/protocol.js';
import { GLASSES_Y_MAX, type Slot } from '/shared/items.js';

interface SectionOptions {
  call: ApiCall;
  /** the profile as it looks right now (color/build may be unsaved) */
  me: () => PublicProfile;
  onProfile: (p: PublicProfile) => void;
}

/**
 * Profile editor sections (only for existing profiles – the endpoints need one):
 *  - emotionFaces: an optional selfie or uploaded picture per emotion (happy, laughing, …); without one the avatar
 *    uses the normal selfie, and without any selfie a pixel face for the emotion
 *  - wardrobe: the accessory shop (hats, glasses, capes, boots) and titles. Changes apply at once.
 * `call(method, url, body, raw)` is the player app's fetch helper; onProfile(profile) gets the
 * updated public profile after every change.
 */
export function emotionFaces({ call, me, onProfile }: SectionOptions): HTMLElement {
  const grid = h('div.emo-grid');
  // two inputs: `capture` opens the front camera straight away, without it the phone offers its photos
  const cameraInput = h('input', {
    type: 'file',
    accept: 'image/*',
    capture: 'user',
    class: 'hidden',
  });
  const fileInput = h('input', { type: 'file', accept: 'image/*', class: 'hidden' });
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
  for (const input of [cameraInput, fileInput]) {
    input.addEventListener('change', async () => {
      const f = input.files?.[0];
      input.value = '';
      if (!f || !target) return;
      const blob = await cutoutEditor(f);
      if (blob) upload(blob);
    });
  }

  function draw() {
    clear(grid);
    for (const emo of FACE_EMOTIONS) {
      const own = !!profile.faces?.[emo];
      grid.append(
        h(
          `div.card.emo-cell${own ? '.own' : ''}`,
          avatarEl(profile, { pose: emo, scale: 2 }),
          h('div.emo-name', t(`emotions.${emo}`)),
          h(
            'div.row.emo-btns',
            h(
              'button.btn.small',
              {
                onclick: () => {
                  target = emo;
                  cameraInput.click();
                },
                title: t('player.selfie'),
                'aria-label': t('player.selfie'),
              },
              emojiImg('📷', 16),
            ),
            h(
              'button.btn.small',
              {
                onclick: () => {
                  target = emo;
                  fileInput.click();
                },
                title: t('player.uploadPicture'),
                'aria-label': t('player.uploadPicture'),
              },
              emojiImg('📁', 16),
            ),
            own
              ? h(
                  'button.btn.small.ghost',
                  {
                    title: t('player.noPicture'),
                    onclick: async () => {
                      const r = await call('DELETE', `/api/profile/image?face=${emo}`);
                      if (r.ok) {
                        profile = r.profile;
                        onProfile(profile);
                        draw();
                      }
                    },
                  },
                  '✕',
                )
              : null,
          ),
        ),
      );
    }
  }
  draw();
  return h(
    'div.col',
    h('div.muted.small-hint', t('player.emotionsHint')),
    grid,
    cameraInput,
    fileInput,
  );
}

const SLOT_ICON: Record<Slot, string> = {
  hat: '🎩',
  hair: '💇',
  glasses: '🕶️',
  outfit: '👕',
  pants: '👖',
  arms: '💪',
  cape: '🦸',
  boots: '👢',
};

export function wardrobe({ call, me, onProfile }: SectionOptions): HTMLElement {
  const box = h('div.col.wardrobe', h('div.muted.blink', t('common.loading')));
  let shop: ShopListing | null = null;
  let slot: Slot = 'hat';
  /** a gold item tapped once – the second tap buys it */
  let confirm: string | null = null;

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

  async function buy(id: string) {
    confirm = null;
    const r = await call('POST', '/api/shop/buy', { id });
    if (!r.ok) {
      toast(t(r.error === 'not_enough' ? 'shop.notEnough' : 'shop.locked'), { cls: 'err' });
      draw();
      return;
    }
    shop = r.shop as ShopListing;
    onProfile(r.profile);
    toast(t('shop.bought'), { icon: emojiImg('🪙', 24) });
    // put the new item on right away
    await equip(id);
  }

  /** glasses tab: a slider moves the glasses up or down on the face (saved per profile) */
  let glassesTimer: ReturnType<typeof setTimeout> | undefined;
  function glassesSlider(): HTMLElement | null {
    if (slot !== 'glasses' || !shop?.equip.glasses) return null;
    let y = me().glassesY || 0;
    const preview = h('div.glasses-preview');
    const paint = () =>
      clear(preview).append(
        avatarEl({ ...me(), glassesY: y, equip: { ...shop?.equip } }, { pose: 'idle', scale: 3 }),
      );
    const input = h('input', {
      type: 'range',
      min: String(-GLASSES_Y_MAX),
      max: String(GLASSES_Y_MAX),
      step: '1',
      value: String(y),
      'aria-label': t('shop.glassesY'),
    }) as HTMLInputElement;
    input.addEventListener('input', () => {
      y = Number(input.value);
      paint();
      clearTimeout(glassesTimer);
      glassesTimer = setTimeout(async () => {
        const r = await call('PATCH', '/api/profile', { glassesY: y });
        if (r.ok) onProfile(r.profile);
      }, 350);
    });
    paint();
    return h(
      'div.glasses-y',
      preview,
      h(
        'label.col.glasses-y-ctl',
        h('span.lbl', t('shop.glassesY')),
        h('div.row', h('span.muted', '▲'), input, h('span.muted', '▼')),
      ),
    );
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
    const tabs = h(
      'div.row.wrap.shop-tabs',
      shop.slots.map((s) =>
        h(
          `button.btn.small${s === slot ? '.selected' : '.ghost'}`,
          {
            onclick: () => {
              slot = s;
              draw();
            },
          },
          emojiImg(SLOT_ICON[s], 18),
          t(`shop.slots.${s}`),
        ),
      ),
    );
    const grid = h('div.shop-grid');
    grid.append(
      h(
        `button.card.shop-item${!s.equip[slot] ? '.on' : ''}`,
        { onclick: () => equip(null) },
        tryOn(null),
        h('div.shop-name', t('shop.none')),
      ),
    );
    for (const it of s.items.filter((x) => x.slot === slot)) {
      // achievement rewards stay a secret until they are unlocked
      if (it.hidden) {
        grid.append(
          h(
            'div.card.shop-item.mystery',
            { title: t('shop.secretHint') },
            h('div.shop-q', '?'),
            h('div.shop-name', '???'),
            h('span.shop-tag.ach', emojiImg('🏆', 14), t('shop.secret')),
          ),
        );
        continue;
      }
      const forSale = it.kind === 'gold' && !it.owned;
      const asking = confirm === it.id;
      const tag =
        it.kind === 'achievement'
          ? h(
              'span.shop-tag.ach',
              { title: t('shop.rewardHint') },
              emojiImg('🏆', 14),
              t('shop.reward'),
            )
          : forSale
            ? h('span.shop-tag.price', emojiImg('🪙', 14), String(it.price))
            : it.kind === 'gold'
              ? h('span.shop-tag.owned', '✔ ', t('shop.owned'))
              : null;
      grid.append(
        h(
          `button.card.shop-item${s.equip[slot] === it.id ? '.on' : ''}${forSale ? '.for-sale' : ''}${asking ? '.asking' : ''}${it.tier ? `.tier-${it.tier}` : ''}`,
          {
            title: it.tier ? `${it.name} · ${t(`shop.tiers.${it.tier}`)}` : it.name,
            onclick: () => {
              if (!forSale) return equip(it.id);
              if (asking) return buy(it.id);
              confirm = it.id;
              draw();
              return undefined;
            },
          },
          tryOn(it.id),
          h(
            'div.shop-name',
            asking
              ? s.gold >= it.price
                ? t('shop.buyConfirm', { n: it.price })
                : t('shop.notEnough')
              : it.name,
          ),
          tag,
          it.custom ? h('span.chip.custom', t('lobby.custom')) : null,
        ),
      );
    }
    const titles = h(
      'div.title-list',
      h(
        `button.card.title-item${!s.title ? '.on' : ''}`,
        { onclick: () => setTitle(null) },
        t('shop.noTitle'),
      ),
      s.titles.map((x) =>
        h(
          `button.card.title-item${s.title === x.key ? '.on' : ''}`,
          { onclick: () => setTitle(x.key) },
          emojiImg(x.icon, 18),
          h('span', x.text),
        ),
      ),
    );
    box.append(
      h('div.shop-gold', emojiImg('🪙', 20), h('b', t('shop.gold', { n: s.gold }))),
      h('div.muted.small-hint', ...iconText(t('shop.legend'))),
      tabs,
    );
    const slider = glassesSlider();
    if (slider) box.append(slider);
    box.append(
      grid,
      h('label.lbl', t('shop.titles')),
      s.titles.length ? titles : h('div.muted', t('shop.noTitles')),
    );
  }
  load();
  return box;
}
