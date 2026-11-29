import { BUILTIN_ITEMS, SLOTS, isSlot, type Item, type Slot } from '../shared/items.ts';
import type { ItemLock, ShopListing, Title } from '../shared/protocol.ts';
import type { Deps, Profile } from './types.ts';

/** An item as the shop lists it (built-in pixel art stays on the client). */
export type ShopItem = Omit<Item, 'art'>;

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
  media: Deps['media'];
  achievements: Deps['achievements'];

  constructor({ media, achievements }: Pick<Deps, 'media' | 'achievements'>) {
    this.media = media;
    this.achievements = achievements;
  }

  /** All items: built-in ones first, then custom ones. */
  items(): ShopItem[] {
    return [...BUILTIN_ITEMS.map(({ art, ...rest }) => ({ ...rest, builtin: true })), ...(this.media.items || [])];
  }

  item(id: string): ShopItem | null {
    return this.items().find((it) => it.id === id) || null;
  }

  /** Why an item can't be used (null = usable): { reason: 'achievement', key } | { reason: 'price', price } */
  lockOf(profile: Profile, item: ShopItem): ItemLock | null {
    const ach = item.unlock?.achievement;
    if (ach && !profile.achievements?.[ach]) return { reason: 'achievement', key: ach, name: this.achievements.get(ach)?.name || ach };
    if (item.price > 0 && !(profile.owned || []).includes(item.id)) return { reason: 'price', price: item.price };
    return null;
  }

  canUse(profile: Profile, item: ShopItem | null): boolean {
    return !!item && !this.lockOf(profile, item);
  }

  /** Titles a profile can show under its name: every unlocked achievement. */
  titles(profile: Profile): Title[] {
    const out: Title[] = [];
    for (const a of this.achievements.values()) {
      if (profile.achievements?.[a.key]) out.push({ key: a.key, text: a.name, icon: a.icon });
    }
    return out;
  }

  titleOf(profile: Profile): Title | null {
    const key = profile.title;
    if (!key || !profile.achievements?.[key]) return null;
    const a = this.achievements.get(key);
    return a ? { key, text: a.name, icon: a.icon } : null;
  }

  /** Equipped items that still exist and may be used. */
  equipOf(profile: Profile): Partial<Record<Slot, string>> {
    const out: Partial<Record<Slot, string>> = {};
    for (const slot of SLOTS) {
      const id = profile.equip?.[slot];
      const it = id && this.item(id);
      if (it && it.slot === slot && this.canUse(profile, it)) out[slot] = id;
    }
    return out;
  }

  /** The shop as seen by a profile. */
  listing(profile: Profile): ShopListing {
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
  equip(profile: Profile, slot: unknown, id: unknown): string | null {
    if (!isSlot(slot)) return 'bad_slot';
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

  setTitle(profile: Profile, key: string | null): string | null {
    if (key === null) {
      delete profile.title;
      return null;
    }
    if (!profile.achievements?.[key]) return 'locked';
    profile.title = key;
    return null;
  }
}
