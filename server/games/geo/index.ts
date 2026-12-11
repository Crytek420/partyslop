import path from 'node:path';
import sharp from 'sharp';
import { RoundGame } from '../base.ts';
import {
  builtinDir,
  loadTextSets,
  parseLineFile,
  pickFresh,
  setsField,
  gameError,
  contentKey,
  type LineFile,
  type Picked,
} from '../../content.ts';
import { REGIONS, projection, distanceKm, geoPoints, mapInfo, type Projection } from '../../geo.ts';
import { WikiImageCache } from '../../wikiimg.ts';
import type { Config } from '../../config.ts';
import type { GameDef } from '../../types.ts';
import type { ContentReport } from '../../report.ts';
import type { GeoSettings, GeoTypes, MapInfo, RegionId, XY } from '../../../shared/games/geo.ts';

export interface Place {
  name: string;
  lat: number;
  lon: number;
  info: string;
  /** Wikipedia article for the photo */
  wiki: string;
  region: RegionId;
  key: string;
  /** folder of the content file (local photos) */
  dir?: string;
}
type PlaceFile = LineFile<Place> & { region: RegionId; places: Place[] };

const isRegion = (r: string | undefined): r is RegionId => !!r && r in REGIONS;

const BUILTIN_DIR = builtinDir('kartenraten');
const INTRO_MS = 14_000;
const REVEAL_MS = 10_000;
const SCORES_MS = 6_000;

/**
 * Place file: Ort | Breite | Länge | Info (optional) | Wikipedia-Artikel für Fotos (optional, z.B. de:Kölner Dom)
 * Header: @karte: world | europe | de
 */
export function parsePlaceFile(text: string, fallbackTitle = 'Orte'): PlaceFile {
  const r = parseLineFile(text, fallbackTitle, (parts, meta): Place | string => {
    const [name, la, lo, info = '', wiki = ''] = parts;
    const lat = Number(String(la).replace(',', '.'));
    const lon = Number(String(lo).replace(',', '.'));
    if (!name) return 'Ort fehlt';
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180)
      return `Koordinaten "${la} | ${lo}" ungültig`;
    const region = isRegion(meta.karte) ? meta.karte : 'world';
    const reg = REGIONS[region];
    if (lat < reg.lat[0] || lat > reg.lat[1] || lon < reg.lon[0] || lon > reg.lon[1])
      return `${name} liegt nicht auf der Karte "${region}"`;
    return { name, lat, lon, info, wiki, region, key: contentKey(`${name}|${lat}|${lon}`) };
  });
  return { ...r, region: isRegion(r.meta.karte) ? r.meta.karte : 'world', places: r.items };
}

export const loadPlaceSets = (customDir: string | null) =>
  loadTextSets(BUILTIN_DIR, customDir, parsePlaceFile, {
    field: 'places',
    tag: 'kartenraten',
    onItem: (it: Place, file: string) => {
      it.dir = path.dirname(file);
    },
  });

let photoCache: WikiImageCache<Place> | null = null;
function photos(config: Config): WikiImageCache<Place> {
  const dir = path.join(config.dataDir, 'cache', 'photos');
  if (!photoCache || photoCache.dir !== dir) {
    photoCache = new WikiImageCache({
      dir,
      urlBase: '/media/photos',
      lookup: config.faceLookup,
      tag: 'kartenraten',
      key: (p) => ['photo', p.wiki || p.name],
      // a small pixel photo: fits the look and hides most text on signs
      render: (buf, p, out) =>
        sharp(buf, { limitInputPixels: 80e6 })
          .rotate()
          .resize(200, 150, { fit: 'cover' })
          .png({ palette: true, colors: 64, dither: 0.8 })
          .toFile(out),
    });
  }
  return photoCache;
}

/**
 * "Kartenraten": where is that place (or: where was this photo taken)? Everybody drops a pin
 * on the map on their phone. The closer, the more points (up to 1000 per round).
 */
class Geo extends RoundGame<GeoTypes, GeoSettings> {
  places: Picked<Place>[];
  rounds: number;
  round = 0;
  /** pid → rounds with at least 500 points */
  good = new Map<string, number>();
  maps: Partial<Record<RegionId, MapInfo>> = {};
  mapsReady: Promise<unknown>;
  photos: WikiImageCache<Place> | null = null;
  place!: Picked<Place>;
  map!: MapInfo;
  proj!: Projection;
  photo: string | null = null;
  guesses = new Map<string, { xy: XY; lat: number; lon: number; at: number }>();
  startedAt = 0;
  endsAt = 0;

  constructor(ctx: Geo['ctx'], s: GeoSettings) {
    super(ctx, s);
    const sets = loadPlaceSets(ctx.config.placesDir).filter((x) => s.sets.includes(x.id));
    this.places = pickFresh<Place>(sets, s.rounds, ctx.content(), { field: 'places' });
    if (!this.places.length) throw gameError('geo.errors.noPlaces');
    this.rounds = this.places.length;
    const regions = [...new Set(this.places.map((p) => p.region))];
    this.mapsReady = Promise.all(
      regions.map(async (r) => {
        this.maps[r] = await mapInfo(ctx.config.dataDir, r);
      }),
    );
    if (s.mode === 'photo') {
      const cache = photos(ctx.config);
      this.photos = cache;
      for (const p of this.places) cache.ensure({ ...p, wiki: p.wiki || `de:${p.name}` });
    }
  }

  photoOf(p: Place): string | null {
    return this.photos ? this.photos.url({ ...p, wiki: p.wiki || `de:${p.name}` }) : null;
  }

  override start() {
    this.initScores();
    this.phase = 'intro';
    const info = { rounds: this.rounds, time: this.s.guessTime, mode: this.s.mode };
    this.ctx.host({ screen: 'intro', key: 'intro', endsAt: Date.now() + INTRO_MS, ...info });
    this.ctx.allPlayers(() => ({ screen: 'intro', key: 'intro', ...info }));
    this.after(INTRO_MS, () => this.question());
  }

  async question(): Promise<void> {
    if (this.round >= this.rounds) return this.finish();
    await this.mapsReady;
    if (this.ctx.disposed) return;
    this.place = this.places[this.round++];
    this.map = this.maps[this.place.region]!;
    this.proj = projection(this.place.region);
    this.photo = this.photoOf(this.place);
    this.phase = 'guess';
    this.guesses = new Map();
    this.startedAt = Date.now();
    this.endsAt = this.startedAt + this.s.guessTime * 1000;
    this.broadcast();
    this.after(this.s.guessTime * 1000 + 300, () => this.reveal());
  }

  base() {
    // in photo mode the name stays secret until the reveal (when there is a photo)
    const hidden = !!this.photo;
    return {
      key: `q${this.round}`,
      round: this.round,
      rounds: this.rounds,
      map: this.map,
      name: hidden ? null : this.place.name,
      photo: this.photo,
      endsAt: this.endsAt,
    };
  }

  broadcast() {
    this.ctx.host({
      screen: 'guess',
      ...this.base(),
      done: [...this.guesses.keys()],
      players: this.ctx.participants(),
    });
    this.ctx.allPlayers((pid) => ({
      screen: 'guess',
      ...this.base(),
      pin: this.guesses.get(pid)?.xy || null,
    }));
  }

  onPlayer(pid: string, msg: GeoTypes['playerMsg']) {
    if (msg.a !== 'pin' || this.phase !== 'guess' || this.guesses.has(pid)) return;
    const x = Number(msg.x);
    const y = Number(msg.y);
    if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return;
    const [lon, lat] = this.proj.toLonLat(x, y);
    this.guesses.set(pid, { xy: [x, y], lat, lon, at: Date.now() - this.startedAt });
    this.ctx.hostEvent({ e: 'done', pid });
    this.broadcast();
    if (this.ctx.onlineParticipants().every((p) => this.guesses.has(p)))
      this.after(800, () => this.reveal());
  }

  reveal() {
    if (this.phase !== 'guess') return;
    this.phase = 'reveal';
    const { ctx, place } = this;
    const scoreKm = REGIONS[place.region].scoreKm;
    const results = [...this.guesses]
      .map(([pid, g]) => {
        const km = distanceKm(place.lat, place.lon, g.lat, g.lon);
        return { pid, xy: g.xy, km: Math.round(km * 10) / 10, points: geoPoints(km, scoreKm) };
      })
      .sort((a, b) => a.km - b.km);
    for (const r of results) {
      this.addScore(r.pid, r.points);
      ctx.stat(r.pid, 'guesses');
      if (r.points === 1000) ctx.unlock(r.pid, 'bullseye');
      if (place.region === 'de' && r.km < 10) ctx.unlock(r.pid, 'navi');
      if (r.km > Math.max(scoreKm * 5, 2000)) ctx.unlock(r.pid, 'lost');
      if (r.points >= 500) this.good.set(r.pid, (this.good.get(r.pid) || 0) + 1);
    }
    const target = this.proj.toXY(place.lon, place.lat);
    const view: GeoTypes['host'] = {
      screen: 'reveal',
      key: `r${this.round}`,
      round: this.round,
      rounds: this.rounds,
      map: this.map,
      name: place.name,
      info: place.info,
      photo: this.photo,
      target,
      results,
      missing: ctx.participants().filter((p) => !this.guesses.has(p)),
    };
    ctx.host(view);
    const by = new Map(results.map((r) => [r.pid, r]));
    ctx.allPlayers((pid) => ({
      screen: 'reveal',
      key: `r${this.round}`,
      name: place.name,
      info: place.info,
      map: this.map,
      target,
      mine: by.get(pid) || null,
    }));
    const round = this.round;
    const name = (pid: string) => ctx.profile(pid)?.name || '?';
    ctx.moderate({
      kind: 'reveal',
      what: results.length
        ? 'Der gesuchte Ort wird auf der Karte aufgedeckt. Greif das Auffälligste heraus – den besten Treffer oder den schlimmsten Ausreißer (Entfernungen in km).'
        : 'Der gesuchte Ort wird aufgedeckt – aber niemand hat einen Pin gesetzt.',
      facts: {
        ort: place.name,
        info: place.info || undefined,
        tipps: results.map((r) => ({ name: name(r.pid), km: Math.round(r.km), punkte: r.points })),
        keinTipp: view.missing.map(name),
      },
      weight: 0.9,
      stale: () => this.round !== round,
    });
    this.after(REVEAL_MS + results.length * 400, () =>
      this.scoresView(Object.fromEntries(results.map((r) => [r.pid, r.points]))),
    );
  }

  scoresView(deltas: Record<string, number>) {
    this.phase = 'scores';
    const standings = this.standings().map((r) => ({ ...r, delta: deltas[r.pid] || 0 }));
    this.ctx.host({
      screen: 'scores',
      key: `s${this.round}`,
      standings,
      last: this.round >= this.rounds,
    });
    const by = new Map(standings.map((r) => [r.pid, r]));
    this.ctx.allPlayers((pid) => ({
      screen: 'scores',
      key: `s${this.round}`,
      ...(by.get(pid) || {}),
      players: standings.length,
    }));
    this.after(SCORES_MS, () => this.question());
  }

  finish() {
    this.phase = 'done';
    const { ctx } = this;
    const standings = this.standings();
    const winners = standings.filter((r) => r.rank === 1 && r.score > 0);
    if (standings.length >= 3 && winners.length === 1) ctx.unlock(winners[0].pid, 'globetrotter');
    if (this.rounds >= 5)
      for (const [pid, n] of this.good) if (n === this.rounds) ctx.unlock(pid, 'cartographer');
    ctx.content().markUsed(this.places.map((p) => p.key));
    ctx.save();
    ctx.finish(standings.map((r) => ({ id: r.pid, score: r.score })));
  }

  report() {
    const p = this.place;
    if (!p) return null;
    return {
      set: p.setTitle,
      custom: p.setCustom,
      lines: [
        ['Ort', p.name],
        ['Koordinaten', `${p.lat}, ${p.lon}`],
        ['Karte', p.region],
        ['Info', p.info],
      ] as ContentReport['lines'],
    };
  }

  onJoin(pid: string) {
    if (!this.scores.has(pid)) this.scores.set(pid, 0);
    if (this.phase === 'guess') this.broadcast();
    else this.ctx.player(pid, { screen: 'wait', key: `w${this.round}` });
    return true;
  }

  onLeave() {
    if (this.phase === 'guess') {
      const online = this.ctx.onlineParticipants();
      if (online.length && online.every((p) => this.guesses.has(p)))
        this.after(800, () => this.reveal());
    }
  }
}

const geo: GameDef<GeoSettings, GeoTypes> = {
  id: 'geo',
  order: 90,
  demo: { rounds: 3, guessTime: 10, mode: 'name' },
  moderator: {
    talk: 0.85,
    about:
      'Kartenraten: Ein Ort wird genannt (oder als Foto gezeigt), alle setzen einen Pin auf der Karte. Je näher, desto mehr Punkte.',
  },
  contentDirs: (config) => [BUILTIN_DIR, config.placesDir],
  icon: '🗺️',
  minPlayers: 1,
  maxPlayers: 24,
  achievements: [
    { id: 'bullseye', icon: '🎯' },
    { id: 'navi', icon: '🧭' },
    { id: 'lost', icon: '🙃' },
    { id: 'cartographer', icon: '📜' },
    { id: 'globetrotter', icon: '🌍' },
  ],
  stats: ['guesses'],

  async settingsSchema({ config, i18n }) {
    const sets = loadPlaceSets(config.placesDir);
    const t = i18n.t;
    return [
      { key: 'rounds', type: 'number', min: 1, max: 30, step: 1, default: 8 },
      { key: 'guessTime', type: 'number', min: 10, max: 120, step: 5, default: 30, unit: 's' },
      {
        key: 'mode',
        type: 'select',
        options: [
          { value: 'name', label: t('geo.mode.name'), icon: '🔤' },
          { value: 'photo', label: t('geo.mode.photo'), icon: '📷', desc: t('geo.mode.photoDesc') },
        ],
        default: 'name',
      },
      setsField(sets, { field: 'places' }),
    ];
  },

  create(ctx, settings) {
    return new Geo(ctx, settings);
  },
};
export default geo;
