import { BUILTIN_ITEMS, SLOTS } from '../public/js/common/items.js';

/**
 * The accessory shop: hats, glasses, capes, boots (built-in pixel art + custom images from
 * <content>/shop/) and titles (unlocked achievements).
 *
 * Everything is free for now. Prepared for later:
 *   - gold:          item.price > 0 → the item must be bought first (profile.owned), paid with profile.gold
 *   - achievements:  item.unlock = { achievement: '<game>:<id>' } → only after that achievement
 * Both rules live in canUse() – the shop listing and equip() use it, so extending it is enough.
 */
export class Shop {
  constructor({ media, achievements, i18n }) {
    this.media = media;
    this.achievements = achievements;
    this.i18n = i18n;
  }

  /** All items: built-in ones first, then custom ones. */
  items() {
    return [...BUILTIN_ITEMS.map(({ art, ...rest }) => ({ ...rest, builtin: true })), ...(this.media.items || [])];
  }

  item(id) {
    return this.items().find((it) => it.id === id) || null;
  }

  /** Why an item can't be used (null = usable): { reason: 'achievement', key } | { reason: 'price', price } */
  lockOf(profile, item) {
    const ach = item.unlock?.achievement;
    if (ach && !profile.achievements?.[ach]) return { reason: 'achievement', key: ach, name: this.achievements.get(ach)?.name || ach };
    if (item.price > 0 && !(profile.owned || []).includes(item.id)) return { reason: 'price', price: item.price };
    return null;
  }

  canUse(profile, item) {
    return !!item && !this.lockOf(profile, item);
  }

  /** Titles a profile can show under its name: every unlocked achievement. */
  titles(profile) {
    const out = [];
    for (const a of this.achievements.values()) {
      if (profile.achievements?.[a.key]) out.push({ key: a.key, text: a.name, icon: a.icon });
    }
    return out;
  }

  titleOf(profile) {
    const key = profile.title;
    if (!key || !profile.achievements?.[key]) return null;
    const a = this.achievements.get(key);
    return a ? { key, text: a.name, icon: a.icon } : null;
  }

  /** Equipped items that still exist and may be used. */
  equipOf(profile) {
    const out = {};
    for (const slot of SLOTS) {
      const id = profile.equip?.[slot];
      const it = id && this.item(id);
      if (it && it.slot === slot && this.canUse(profile, it)) out[slot] = id;
    }
    return out;
  }

  /** The shop as seen by a profile. */
  listing(profile) {
    return {
      slots: SLOTS,
      gold: profile.gold || 0,
      items: this.items().map((it) => ({ ...it, lock: this.lockOf(profile, it) })),
      equip: this.equipOf(profile),
      titles: this.titles(profile),
      title: this.titleOf(profile)?.key || null,
    };
  }

  /** Equip (id) or take off (null) an item. Returns an error code or null. */
  equip(profile, slot, id) {
    if (!SLOTS.includes(slot)) return 'bad_slot';
    profile.equip ??= {};
    if (id === null) {
      delete profile.equip[slot];
      return null;
    }
    const it = this.item(String(id));
    if (!it || it.slot !== slot) return 'not_found';
    if (!this.canUse(profile, it)) return 'locked';
    profile.equip[slot] = it.id;
    return null;
  }

  setTitle(profile, key) {
    if (key === null) {
      delete profile.title;
      return null;
    }
    if (!profile.achievements?.[key]) return 'locked';
    profile.title = key;
    return null;
  }
}
