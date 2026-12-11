/** Wimmelbild: the base maps. Each one is painted once (seeded by its id) and reused every round. */
import type { MapBuilder } from './kit.ts';
import { castle, village, city, mall } from './maps/town.ts';
import { farm, winter, beach, fair } from './maps/outdoor.ts';

export const MAP_IDS = [
  'castle',
  'village',
  'city',
  'mall',
  'farm',
  'winter',
  'beach',
  'fair',
] as const;
export type MapId = (typeof MAP_IDS)[number];

/** build() paints the map; icon is the emoji in the settings (names: i18n `wimmel.maps.<id>`). */
export const MAPS: Record<MapId, { build(): MapBuilder; icon: string }> = {
  castle: { build: castle, icon: '🏰' },
  village: { build: village, icon: '🏘️' },
  city: { build: city, icon: '🏙️' },
  mall: { build: mall, icon: '🛍️' },
  farm: { build: farm, icon: '🚜' },
  winter: { build: winter, icon: '⛄' },
  beach: { build: beach, icon: '🏖️' },
  fair: { build: fair, icon: '🎡' },
};

export const isMapId = (id: unknown): id is MapId =>
  typeof id === 'string' && (MAP_IDS as readonly string[]).includes(id);
