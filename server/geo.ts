import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import sharp from 'sharp';

const require = createRequire(import.meta.url);

export interface Region {
  lon: [number, number];
  lat: [number, number];
  /** pixel width of the map image */
  width: number;
  /** world-atlas resolution */
  topo: '110m' | '50m';
  /** distance that halves the points */
  scoreKm: number;
  /** regional maps: this country is drawn brighter */
  focus?: string;
}
import type { MapInfo, RegionId } from '../shared/games/geo.ts';

export type { MapInfo, RegionId };

export interface Projection {
  aspect: number;
  width: number;
  height: number;
  toXY(lon: number, lat: number): [number, number];
  toLonLat(x: number, y: number): [number, number];
}

/** The part of a TopoJSON topology (world-atlas) we read. */
interface Topology {
  transform: { scale: [number, number]; translate: [number, number] };
  arcs: [number, number][][];
  objects: {
    countries: {
      geometries: {
        type: string;
        arcs: number[][] | number[][][];
        properties?: { name?: string };
      }[];
    };
  };
}
type LonLat = [number, number];

/**
 * Pixel maps for "Kartenraten". Country borders come from Natural Earth via the world-atlas
 * package (TopoJSON). A region is a lon/lat box drawn in a simple equirectangular projection
 * (x scaled by cos(latitude) so the map is not squashed). Maps are rendered once to a small PNG
 * (pixel look) and cached in <dataDir>/cache/maps/<region>.png.
 */
export const REGIONS: Record<RegionId, Region> = {
  world: { lon: [-180, 180], lat: [-58, 78], width: 720, topo: '110m', scoreKm: 1500 },
  europe: { lon: [-25, 42], lat: [34, 72], width: 480, topo: '50m', scoreKm: 350 },
  de: {
    lon: [5.5, 15.5],
    lat: [47.1, 55.2],
    width: 300,
    topo: '50m',
    scoreKm: 60,
    focus: 'Germany',
  },
};

const COLORS: Record<string, string> = {
  sea: '#24306e',
  grid: '#2c3a80',
  land: '#3f9142',
  border: '#25602a',
  focus: '#5cb84a',
  dim: '#356f3a',
};

/** Projection of a region: lon/lat → 0..1 coordinates on the map image and back. */
export function projection(region: RegionId | Region): Projection {
  const r = typeof region === 'string' ? REGIONS[region] : region;
  const [lon0, lon1] = r.lon;
  const [lat0, lat1] = r.lat;
  const k = Math.cos((((lat0 + lat1) / 2) * Math.PI) / 180);
  const w = (lon1 - lon0) * k;
  const hgt = lat1 - lat0;
  return {
    aspect: w / hgt,
    width: r.width,
    height: Math.round(r.width / (w / hgt)),
    toXY: (lon, lat) => [((lon - lon0) * k) / w, (lat1 - lat) / hgt],
    toLonLat: (x, y) => [lon0 + (x * w) / k, lat1 - y * hgt],
  };
}

/** Great circle distance in km. */
export function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** 0–1000 points, halving every `scoreKm` (GeoGuessr-like falloff); within 1 % of it counts as a bullseye. */
export function geoPoints(km: number, scoreKm: number): number {
  if (km <= scoreKm * 0.01) return 1000;
  return Math.round(1000 * 0.5 ** (km / scoreKm));
}

// ------------------------------------------------------------------ topojson

const topoCache = new Map<string, Topology>();
function topo(res: string): Topology {
  if (!topoCache.has(res)) topoCache.set(res, require(`world-atlas/countries-${res}.json`));
  return topoCache.get(res)!;
}

/** Decodes all arcs of a topology into absolute lon/lat coordinates. */
function decodeArcs(t: Topology): LonLat[][] {
  const [sx, sy] = t.transform.scale;
  const [tx, ty] = t.transform.translate;
  return t.arcs.map((arc) => {
    let x = 0;
    let y = 0;
    return arc.map(([dx, dy]): LonLat => {
      x += dx;
      y += dy;
      return [x * sx + tx, y * sy + ty];
    });
  });
}

function ring(arcs: LonLat[][], idx: number[]): LonLat[] {
  const out: LonLat[] = [];
  for (const i of idx) {
    const a = i < 0 ? [...arcs[~i]].reverse() : arcs[i];
    out.push(...(out.length ? a.slice(1) : a));
  }
  return out;
}

/** Country polygons: [{ name, rings: [[[lon, lat], …], …] }] */
export function countries(res = '110m'): { name: string; rings: LonLat[][] }[] {
  const t = topo(res);
  const arcs = decodeArcs(t);
  const out: { name: string; rings: LonLat[][] }[] = [];
  for (const g of t.objects.countries.geometries) {
    const polys = (
      g.type === 'Polygon' ? [g.arcs] : g.type === 'MultiPolygon' ? g.arcs : []
    ) as number[][][];
    const rings = polys.flatMap((p) => p.map((r) => ring(arcs, r)));
    out.push({ name: g.properties?.name || '', rings });
  }
  return out;
}

/** SVG of a region (used to render the PNG). */
export function regionSvg(regionId: RegionId): string {
  const r = REGIONS[regionId];
  const pr = projection(r);
  const W = pr.width;
  const H = pr.height;
  const paths: string[] = [];
  for (const c of countries(r.topo)) {
    let d = '';
    for (const rg of c.rings) {
      // skip rings far outside the box (keeps the SVG small)
      if (
        !rg.some(
          ([lon, lat]) =>
            lon >= r.lon[0] - 20 &&
            lon <= r.lon[1] + 20 &&
            lat >= r.lat[0] - 20 &&
            lat <= r.lat[1] + 20,
        )
      )
        continue;
      let prevLon: number | null = null;
      rg.forEach(([lon, lat], i) => {
        // don't draw lines across the date line
        const jump = prevLon !== null && Math.abs(lon - prevLon) > 180;
        const [x, y] = pr.toXY(lon, lat);
        d += `${i === 0 || jump ? 'M' : 'L'}${(x * W).toFixed(1)} ${(y * H).toFixed(1)}`;
        prevLon = lon;
      });
      d += 'Z';
    }
    // regional maps: the country itself is brighter than its neighbours
    const fill = r.focus ? (c.name === r.focus ? COLORS.focus : COLORS.dim) : COLORS.land;
    if (d) paths.push(`<path fill="${fill}" d="${d}"/>`);
  }
  // a faint graticule every 10° (world/europe) or 2° (Germany)
  const step = regionId === 'de' ? 2 : 10;
  const grid: string[] = [];
  for (let lon = Math.ceil(r.lon[0] / step) * step; lon <= r.lon[1]; lon += step) {
    const [x] = pr.toXY(lon, 0);
    grid.push(`<line x1="${(x * W).toFixed(1)}" y1="0" x2="${(x * W).toFixed(1)}" y2="${H}"/>`);
  }
  for (let lat = Math.ceil(r.lat[0] / step) * step; lat <= r.lat[1]; lat += step) {
    const [, y] = pr.toXY(0, lat);
    grid.push(`<line x1="0" y1="${(y * H).toFixed(1)}" x2="${W}" y2="${(y * H).toFixed(1)}"/>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" shape-rendering="crispEdges">
<rect width="${W}" height="${H}" fill="${COLORS.sea}"/>
<g stroke="${COLORS.grid}" stroke-width="1">${grid.join('')}</g>
<g fill="${COLORS.land}" stroke="${COLORS.border}" stroke-width="1" stroke-linejoin="round" fill-rule="evenodd">${paths.join('')}</g>
</svg>`;
}

const MAP_VERSION = 3;

/** Renders (once) and returns the URL of a region's map image. */
export async function ensureMap(dataDir: string, regionId: RegionId): Promise<string> {
  const dir = path.join(dataDir, 'cache', 'maps');
  const id = `${regionId}-v${MAP_VERSION}`;
  const file = path.join(dir, `${id}.png`);
  if (!fs.existsSync(file)) {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${file}.tmp`;
    await sharp(Buffer.from(regionSvg(regionId)))
      .png({ palette: true, colors: 16 })
      .toFile(tmp);
    fs.renameSync(tmp, file);
  }
  return `/media/maps/${id}.png`;
}

/** Map info sent to the clients. */
export async function mapInfo(dataDir: string, regionId: RegionId): Promise<MapInfo> {
  const pr = projection(regionId);
  return {
    region: regionId,
    url: await ensureMap(dataDir, regionId),
    aspect: pr.aspect,
    width: pr.width,
    height: pr.height,
  };
}
