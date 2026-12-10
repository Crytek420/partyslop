import { BUILTIN_ITEMS, SLOTS, isSlot, type Item, type Slot } from '../shared/items.ts';
import type { ItemLock, ShopListing, Title } from '../shared/protocol.ts';
import { achText } from './achievements.ts';
import type { Deps, Profile } from './types.ts';

/** An item as the shop lists it (built-in pixel art and drawing details stay on the client). */
export type ShopItem = Omit<Item, 'art' | 'arm' | 'pants'>;

/** How an item is obtained. */
export type ItemKind = 'achievement' | 'gold' | 'free';
export const kindOf = (it: Pick<Item, 'unlock' | 'price'>): ItemKind =>
  it.unlock?.achievement ? 'achievement' : it.price > 0 ? 'gold' : 'free';

/**
 * The accessory shop: hats, hair, glasses, outfits, pants, arm skins, capes, boots (built-in pixel art + custom images from
 * <content>/shop/) and titles (unlocked achievements).
 *
 *   - gold items (item.price > 0): bought once with profile.gold (server/gold.ts), then owned
 *     (profile.owned)
 *   - achievement items (item.unlock = { achievement: '<game>:<id>' }): never for sale – the reward
 *     for that achievement; hidden ("?") in the shop until it is unlocked
 * The rules live in lockOf(); the listing, buy() and equip() use it.
 */
export class Shop {
  media: Deps['media'];
  achievements: Deps['achievements'];
  /** names of the built-in items in the server's language (`items.<id>`, the German name otherwise) */
  itemName: (id: string, name: string) => string;

  constructor({
    media,
    achievements,
    i18n,
  }: Pick<Deps, 'media' | 'achievements'> & Partial<Pick<Deps, 'i18n'>>) {
    this.itemName = (id, name) => {
      const s = i18n?.t(`items.${id}`);
      return s && s !== `items.${id}` ? s : name;
    };
    this.media = media;
    this.achievements = achievements;
  }

  /** All items: built-in ones first, then custom ones. */
  items(): ShopItem[] {
    return [
      ...BUILTIN_ITEMS.map(({ art, arm, pants, ...rest }) => ({
        ...rest,
        name: this.itemName(rest.id, rest.name),
        builtin: true,
      })),
      ...(this.media.items || []),
    ];
  }

  item(id: string): ShopItem | null {
    return this.items().find((it) => it.id === id) || null;
  }

  /** Why an item can't be used (null = usable): { reason: 'achievement', key } | { reason: 'price', price } */
  lockOf(profile: Profile, item: ShopItem, { sfw = false } = {}): ItemLock | null {
    const ach = item.unlock?.achievement;
    const def = ach ? this.achievements.get(ach) : null;
    if (ach && !profile.achievements?.[ach])
      return { reason: 'achievement', key: ach, name: def ? achText(def, sfw).name : ach };
    if (item.price > 0 && !(profile.owned || []).includes(item.id))
      return { reason: 'price', price: item.price };
    return null;
  }

  canUse(profile: Profile, item: ShopItem | null): boolean {
    return !!item && !this.lockOf(profile, item);
  }

  owns(profile: Profile, item: ShopItem): boolean {
    return (profile.owned || []).includes(item.id);
  }

  /** Buy a gold item. Returns an error code or null. */
  buy(profile: Profile, id: unknown): string | null {
    const it = typeof id === 'string' ? this.item(id) : null;
    if (!it) return 'not_found';
    if (kindOf(it) !== 'gold') return 'not_for_sale';
    if (this.owns(profile, it)) return 'owned';
    if ((profile.gold || 0) < it.price) return 'not_enough';
    profile.gold = (profile.gold || 0) - it.price;
    (profile.owned ??= []).push(it.id);
    return null;
  }

  /** Names of the items an achievement unlocks (shown in the achievement toast). */
  itemsFor(achKey: string): string[] {
    return this.items()
      .filter((it) => it.unlock?.achievement === achKey)
      .map((it) => it.name);
  }

  /**
   * One-time migration when gold came in: items somebody already wears count as bought – nobody
   * loses their look.
   */
  grandfather(profiles: Profile[]): boolean {
    let changed = false;
    for (const p of profiles) {
      for (const id of Object.values(p.equip || {})) {
        const it = id ? this.item(id) : null;
        if (it && kindOf(it) === 'gold' && !this.owns(p, it)) {
          (p.owned ??= []).push(it.id);
          changed = true;
        }
      }
    }
    return changed;
  }

  /** Titles a profile can show under its name: every unlocked achievement (`sfw`: family-friendly names). */
  titles(profile: Profile, { sfw = false } = {}): Title[] {
    const out: Title[] = [];
    for (const a of this.achievements.values()) {
      if (profile.achievements?.[a.key])
        out.push({ key: a.key, text: achText(a, sfw).name, icon: a.icon });
    }
    return out;
  }

  titleOf(profile: Profile, { sfw = false } = {}): Title | null {
    const key = profile.title;
    if (!key || !profile.achievements?.[key]) return null;
    const a = this.achievements.get(key);
    return a ? { key, text: achText(a, sfw).name, icon: a.icon } : null;
  }

  /** Equipped items that still exist and may be used (`sfw`: without adult items). */
  equipOf(profile: Profile, { sfw = false } = {}): Partial<Record<Slot, string>> {
    const out: Partial<Record<Slot, string>> = {};
    for (const slot of SLOTS) {
      const id = profile.equip?.[slot];
      const it = id && this.item(id);
      if (it && it.slot === slot && this.canUse(profile, it) && !(sfw && it.nsfw)) out[slot] = id;
    }
    return out;
  }

  isNsfw(id: unknown): boolean {
    return typeof id === 'string' && !!this.item(id)?.nsfw;
  }

  /** Takes off every adult item (a SFW lobby). Returns whether something changed. */
  stripNsfw(profile: Profile): boolean {
    let changed = false;
    for (const slot of SLOTS) {
      if (this.isNsfw(profile.equip?.[slot])) {
        delete profile.equip![slot];
        changed = true;
      }
    }
    return changed;
  }

  /** The shop as seen by a profile (`sfw`: adult items are hidden completely). */
  listing(profile: Profile, { sfw = false } = {}): ShopListing {
    return {
      slots: SLOTS,
      gold: profile.gold || 0,
      items: this.items()
        .filter((it) => !(sfw && it.nsfw))
        .map((it) => {
          const lock = this.lockOf(profile, it, { sfw });
          const kind = kindOf(it);
          // achievement rewards stay a secret ("?") until they are unlocked
          const hidden = kind === 'achievement' && !!lock;
          return {
            ...it,
            name: hidden ? '' : it.name,
            lock,
            kind,
            owned: kind !== 'gold' || this.owns(profile, it),
            hidden,
          };
        }),
      equip: this.equipOf(profile, { sfw }),
      titles: this.titles(profile, { sfw }),
      title: this.titleOf(profile)?.key || null,
    };
  }

  /** Equip (id) or take off (null) an item (`sfw`: no adult items). Returns an error code or null. */
  equip(profile: Profile, slot: unknown, id: unknown, { sfw = false } = {}): string | null {
    if (!isSlot(slot)) return 'bad_slot';
    profile.equip ??= {};
    if (id === null) {
      delete profile.equip[slot];
      return null;
    }
    const it = this.item(String(id));
    if (!it || it.slot !== slot || (sfw && it.nsfw)) return 'not_found';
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
