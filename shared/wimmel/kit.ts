/**
 * Wimmelbild: the building kit of the base maps. A map paints its fixed part (terrain, buildings,
 * fences, water) into `r` once and records where people may go: a walk mask, seats (benches,
 * chairs, hay bales), lean spots (walls, fences), windows (people looking out), towels (people
 * lying), and props – trees, stalls, umbrellas, cars … – that are drawn per round together with
 * the people, sorted by their feet, so people can stand half hidden behind them.
 */
import { Raster, rnd, tint, type Color, type Rnd } from './raster.ts';
import type { Animal, Box, Season } from './people.ts';

export const SCENE_W = 960;
export const SCENE_H = 540;

/** mask bits */
export const WALK = 1;
export const WATER = 2;
/** water people may swim in (the sea, not the castle moat) */
export const SWIM = 4;

export interface Spot {
  x: number;
  y: number;
}
/** A window (or stall counter) someone can look out of: feet anchor + the opening. */
export interface WinSpot extends Spot {
  clip: Box;
}
export interface Prop {
  box: Box;
  base: number;
  draw(r: Raster): void;
}
export interface AnimalGroup {
  kind: Animal;
  n: number;
  area: Box;
  water?: boolean;
}

export const C = {
  white: 0xf4f0ff,
  glass: 0x9fd8ff,
  glassDark: 0x6fb0e0,
  wood: 0x8b5a2b,
  darkWood: 0x5a3a22,
  beam: 0x4a2c18,
  stone: 0x9a9aa8,
  roofRed: 0xb8402e,
  roofBrown: 0x7a4b2a,
  grass: 0x5aa846,
  leaf: 0x2e7d32,
  leafDark: 0x1f5f25,
  leafLight: 0x4caf50,
  trunk: 0x6b3e1f,
  sand: 0xe9c97a,
  snow: 0xeef4ff,
  water: 0x2f78c8,
  cobble: 0xa8a2a0,
} as const;

export class MapBuilder {
  r = new Raster(SCENE_W, SCENE_H);
  mask = new Uint8Array(SCENE_W * SCENE_H);
  rnd: Rnd;
  season: Season;
  props: Prop[] = [];
  seats: Spot[] = [];
  leans: Spot[] = [];
  windows: WinSpot[] = [];
  /** behind shop glass: whole people, clipped to the glass */
  insides: WinSpot[] = [];
  towels: Spot[] = [];
  animals: AnimalGroup[] = [];
  /** how many people the map holds at "medium" (open space differs a lot between maps) */
  crowd = 1;

  constructor(seed: number, season: Season) {
    this.rnd = rnd(seed);
    this.season = season;
  }

  // ---------------------------------------------------------------- mask

  private setMask(x: number, y: number, w: number, h: number, fn: (v: number) => number) {
    for (let yy = Math.max(0, Math.floor(y)); yy < Math.min(SCENE_H, y + h); yy++) {
      for (let xx = Math.max(0, Math.floor(x)); xx < Math.min(SCENE_W, x + w); xx++)
        this.mask[yy * SCENE_W + xx] = fn(this.mask[yy * SCENE_W + xx]);
    }
  }
  walk(x: number, y: number, w: number, h: number) {
    this.setMask(x, y, w, h, () => WALK);
  }
  block(x: number, y: number, w: number, h: number) {
    this.setMask(x, y, w, h, () => 0);
  }
  water(x: number, y: number, w: number, h: number, swim = false) {
    this.setMask(x, y, w, h, () => WATER | (swim ? SWIM : 0));
  }
  /** Sets the mask inside an ellipse. */
  maskEllipse(cx: number, cy: number, rx: number, ry: number, v: number) {
    for (let y = Math.floor(cy - ry); y <= cy + ry; y++)
      for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
        if (
          ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1 &&
          x >= 0 &&
          y >= 0 &&
          x < SCENE_W &&
          y < SCENE_H
        )
          this.mask[y * SCENE_W + x] = v;
      }
  }
  at(x: number, y: number): number {
    x = Math.floor(x);
    y = Math.floor(y);
    return x < 0 || y < 0 || x >= SCENE_W || y >= SCENE_H ? 0 : this.mask[y * SCENE_W + x];
  }

  prop(box: Box, base: number, draw: (r: Raster) => void, foot?: Box) {
    // props are drawn again for every round: a draw that uses this.rnd gets its own fixed sequence,
    // so the same map + seed always paints the same picture
    const seed = this.rnd.int(0, 2 ** 31 - 1);
    this.props.push({
      box,
      base,
      draw: (r) => {
        const keep = this.rnd;
        this.rnd = rnd(seed);
        try {
          draw(r);
        } finally {
          this.rnd = keep;
        }
      },
    });
    if (foot) this.block(foot.x, foot.y, foot.w, foot.h);
  }

  // ---------------------------------------------------------------- ground

  /** A textured area: base colour with random specks. */
  ground(
    x: number,
    y: number,
    w: number,
    h: number,
    c: Color,
    specks: Color[] = [],
    density = 0.05,
  ) {
    this.r.rect(x, y, w, h, c);
    const n = Math.round(w * h * density);
    for (let i = 0; i < n && specks.length; i++)
      this.r.px(x + this.rnd() * w, y + this.rnd() * h, this.rnd.pick(specks));
  }

  groundEllipse(
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    c: Color,
    specks: Color[] = [],
    density = 0.05,
  ) {
    this.r.ellipse(cx, cy, rx, ry, c);
    const n = Math.round(Math.PI * rx * ry * density);
    for (let i = 0; i < n && specks.length; i++) {
      const a = this.rnd() * Math.PI * 2;
      const d = Math.sqrt(this.rnd());
      this.r.px(cx + Math.cos(a) * rx * d, cy + Math.sin(a) * ry * d, this.rnd.pick(specks));
    }
  }

  /** A path through points, `w` pixels wide. */
  path(pts: [number, number][], w: number, c: Color, specks: Color[] = []) {
    for (let i = 0; i + 1 < pts.length; i++) {
      const [x0, y0] = pts[i];
      const [x1, y1] = pts[i + 1];
      const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0));
      for (let k = 0; k <= n; k++)
        this.r.disk(x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n, w / 2, c);
    }
    for (let i = 0; i + 1 < pts.length && specks.length; i++) {
      const [x0, y0] = pts[i];
      const [x1, y1] = pts[i + 1];
      const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * w * 0.05);
      for (let k = 0; k < n; k++) {
        const t = this.rnd();
        this.r.px(
          x0 + (x1 - x0) * t + (this.rnd() - 0.5) * w * 0.8,
          y0 + (y1 - y0) * t + (this.rnd() - 0.5) * w * 0.8,
          this.rnd.pick(specks),
        );
      }
    }
  }

  /** Cobblestones. */
  cobbles(x: number, y: number, w: number, h: number, c: Color = C.cobble) {
    this.r.rect(x, y, w, h, c);
    for (let yy = y; yy < y + h; yy += 3) {
      const off = ((yy - y) / 3) % 2 ? 2 : 0;
      for (let xx = x + off; xx < x + w; xx += 4) this.r.px(xx, yy, tint(c, -0.18));
    }
    for (let i = 0; i < (w * h) / 30; i++)
      this.r.px(x + this.rnd() * w, y + this.rnd() * h, tint(c, this.rnd.pick([-0.12, 0.12])));
  }

  /** A pond or lake (ducks only, unless `swim`). */
  pond(
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    { swim = false, ice = false }: { swim?: boolean; ice?: boolean } = {},
  ) {
    const { r } = this;
    r.ellipse(cx, cy, rx + 3, ry + 2, ice ? 0xdfeefa : 0x7a6a4a);
    r.ellipse(cx, cy, rx, ry, ice ? 0xbfe2f7 : C.water);
    if (ice) {
      for (let i = 0; i < rx; i++)
        r.line(
          cx - rx * 0.6 + this.rnd() * rx * 1.2,
          cy - ry * 0.5 + this.rnd() * ry,
          cx - rx * 0.6 + this.rnd() * rx * 1.2,
          cy - ry * 0.5 + this.rnd() * ry,
          0xe8f6ff,
        );
      this.maskEllipse(cx, cy, rx - 2, ry - 2, WALK);
      return;
    }
    for (let i = 0; i < (rx * ry) / 30; i++)
      r.rect(
        cx - rx * 0.8 + this.rnd() * rx * 1.6,
        cy - ry * 0.7 + this.rnd() * ry * 1.4,
        this.rnd.int(2, 5),
        1,
        0x5fa8ff,
      );
    this.maskEllipse(cx, cy, rx + 4, ry + 4, 0);
    this.maskEllipse(cx, cy, rx - 2, ry - 2, WATER | (swim ? SWIM : 0));
  }

  flowers(
    x: number,
    y: number,
    w: number,
    h: number,
    n = 20,
    colors: Color[] = [0xff4f9a, 0xffd23f, 0xf4f0ff, 0xe8323c, 0xa259ff],
  ) {
    for (let i = 0; i < n; i++) {
      const fx = x + this.rnd() * w;
      const fy = y + this.rnd() * h;
      this.r.px(fx, fy + 1, C.leaf);
      this.r.px(fx, fy, this.rnd.pick(colors));
    }
  }

  // ---------------------------------------------------------------- buildings

  /** A window someone can look out of (registered as a window spot). */
  window(
    x: number,
    y: number,
    {
      w = 9,
      h = 10,
      frame = C.white,
      shutters,
      spot = true,
    }: { w?: number; h?: number; frame?: Color; shutters?: Color; spot?: boolean } = {},
  ) {
    const { r } = this;
    if (shutters) {
      r.rect(x - 3, y, 3, h, shutters);
      r.rect(x + w, y, 3, h, shutters);
    }
    r.rect(x - 1, y - 1, w + 2, h + 2, frame);
    r.rect(x, y, w, h, C.glassDark);
    r.rect(x, y, w, Math.ceil(h / 2), C.glass);
    r.px(x + 1, y + 1, C.white);
    r.rect(x - 2, y + h + 1, w + 4, 1, tint(frame, -0.25));
    // the person's head top lands two pixels under the window's top
    if (spot) this.windows.push({ x: x + Math.floor(w / 2), y: y + 17, clip: { x, y, w, h } });
  }

  /**
   * A house front. `roof`: 'gable' (triangle), 'saddle' (seen from the long side), 'flat'
   * (city blocks). Windows on every floor, a door, half-timbering, snow, shop awning – all optional.
   */
  house(o: {
    x: number;
    base: number;
    w: number;
    h: number;
    wall: Color;
    roofC?: Color;
    roof?: 'gable' | 'saddle' | 'flat';
    roofH?: number;
    timber?: boolean;
    logs?: boolean;
    door?: number | null;
    doorC?: Color;
    shutters?: Color;
    snow?: boolean;
    chimney?: boolean;
    awning?: [Color, Color];
    floorH?: number;
    winW?: number;
    winGap?: number;
    frame?: Color;
    lean?: boolean;
  }) {
    const { r } = this;
    const { x, base, w, h, wall } = o;
    const top = base - h;
    const roofStyle = o.roof ?? 'saddle';
    const roofH = roofStyle === 'flat' ? 4 : (o.roofH ?? Math.round(h * 0.55));
    const roofC = o.roofC ?? C.roofRed;
    // roof
    if (roofStyle === 'gable') r.tri(x - 3, top, x + w + 3, top, x + w / 2, top - roofH, roofC);
    else if (roofStyle === 'saddle')
      r.poly(
        [
          [x - 4, top],
          [x + w + 4, top],
          [x + w - 5, top - roofH],
          [x + 5, top - roofH],
        ],
        roofC,
      );
    else r.rect(x - 2, top - roofH, w + 4, roofH, tint(wall, -0.3));
    if (roofStyle !== 'flat') {
      const tile = tint(roofC, -0.2);
      for (let yy = top - roofH + 3; yy < top; yy += 3)
        for (let xx = x - 4; xx < x + w + 4; xx++) if (r.get(xx, yy) === roofC) r.px(xx, yy, tile);
      if (o.chimney) r.rect(x + w * 0.72, top - roofH * 0.85, 5, roofH * 0.6, 0x8a4a3a);
      // a dark edge around the roof keeps it apart from the ground behind it
      const isRoof = (xx: number, yy: number) => {
        const c = r.get(xx, yy);
        return c === roofC || c === tile;
      };
      const edge: [number, number][] = [];
      for (let yy = top - roofH - 1; yy <= top; yy++)
        for (let xx = x - 6; xx < x + w + 6; xx++) {
          if (isRoof(xx, yy) && (!isRoof(xx - 1, yy) || !isRoof(xx + 1, yy) || !isRoof(xx, yy - 1)))
            edge.push([xx, yy]);
        }
      for (const [xx, yy] of edge) r.px(xx, yy, tint(roofC, -0.45));
      if (o.snow)
        for (let yy = top - roofH + 1; yy < top - roofH + 5; yy++)
          for (let xx = x - 4; xx < x + w + 4; xx++)
            if (isRoof(xx, yy) && (yy < top - roofH + 3 || this.rnd.chance(0.5)))
              r.px(xx, yy, C.snow);
    }
    // wall
    r.rect(x, top, w, h, wall);
    r.rect(x, top, 1, h, tint(wall, -0.12));
    r.rect(x, base - 2, w, 2, tint(wall, -0.3));
    if (o.logs)
      for (let yy = top + 2; yy < base - 2; yy += 3) r.rect(x, yy, w, 1, tint(wall, -0.22));
    const floorH = o.floorH ?? 24;
    const floors = Math.max(1, Math.floor((h - 4) / floorH));
    const door = o.door === undefined ? Math.round(x + w / 2 - 5) : o.door;
    if (o.timber) {
      const beam = C.beam;
      r.rect(x, top, w, 2, beam);
      for (let f = 1; f < floors; f++) r.rect(x, base - f * floorH - 2, w, 2, beam);
      for (let xx = x; xx <= x + w - 2; xx += 14) r.rect(xx, top, 2, h, beam);
      r.rect(x + w - 2, top, 2, h, beam);
      for (let xx = x; xx + 14 <= x + w; xx += 28)
        r.line(xx + 2, base - floorH - 2, xx + 14, top + 2, beam);
    }
    // windows: on every floor, evenly spread
    const winW = o.winW ?? 9;
    const winGap = o.winGap ?? 18;
    const per = Math.max(1, Math.floor((w - 6) / winGap));
    for (let f = 0; f < floors; f++) {
      const wy = base - (f + 1) * floorH + 6;
      for (let i = 0; i < per; i++) {
        const wx = Math.round(x + (w - per * winGap) / 2 + i * winGap + (winGap - winW) / 2);
        if (f === 0 && door !== null && wx + winW > door - 2 && wx < door + 12) continue;
        if (f === 0 && o.awning) continue;
        this.window(wx, wy, { w: winW, shutters: o.shutters, frame: o.frame });
      }
    }
    if (o.awning) {
      // a shop on the ground floor: big display window and a striped awning
      r.rect(x + 3, base - 16, w - 6, 12, C.glassDark);
      r.rect(x + 3, base - 16, w - 6, 5, C.glass);
      for (let i = 0; i < (w - 10) / 5; i++)
        r.rect(
          x + 6 + i * 5,
          base - 9,
          3,
          4,
          this.rnd.pick([0xff4f9a, 0xffd23f, 0x3ddc84, 0x29adff, 0xf4f0ff]),
        );
      for (let xx = x - 1; xx < x + w + 1; xx++)
        r.rect(xx, base - 22, 1, 5, Math.floor((xx - x) / 4) % 2 ? o.awning[0] : o.awning[1]);
      for (let xx = x; xx < x + w; xx += 4) r.px(xx + 1, base - 17, o.awning[0]);
    }
    if (door !== null) {
      const dc = o.doorC ?? C.wood;
      r.rect(door - 1, base - 18, 12, 17, tint(wall, -0.25));
      r.rect(door, base - 17, 10, 15, dc);
      r.rect(door + 4, base - 17, 1, 15, tint(dc, -0.25));
      r.px(door + 7, base - 9, 0xffd23f);
      r.rect(door - 2, base - 2, 14, 2, 0x8a8a96);
    }
    this.block(x - 4, top - roofH, w + 8, h + roofH + 1);
    if (o.lean !== false) {
      for (let xx = x + 6; xx < x + w - 6; xx += 11) {
        if (door !== null && xx > door - 6 && xx < door + 16) continue;
        this.leans.push({ x: xx, y: base + 2 });
      }
    }
  }

  // ---------------------------------------------------------------- props

  tree(
    x: number,
    base: number,
    kind: 'round' | 'apple' | 'pine' | 'snowpine' | 'palm' | 'birch' = 'round',
    s = 1,
  ) {
    if (kind === 'pine' || kind === 'snowpine') {
      const hgt = Math.round(30 * s);
      const hw = Math.round(9 * s);
      this.prop(
        { x: x - hw - 1, y: base - hgt - 1, w: hw * 2 + 3, h: hgt + 1 },
        base,
        (r) => {
          r.rect(x - 1, base - 5, 3, 5, C.trunk);
          for (let t = 0; t < 3; t++) {
            const ty = base - 5 - t * (hgt / 4);
            const tw = hw - t * 2;
            r.tri(x - tw, ty, x + tw + 1, ty, x + 0.5, ty - hgt / 2.2, 0x1b5e3a);
            r.tri(x - tw + 2, ty - 1, x + 0.5, ty - 1, x + 0.5, ty - hgt / 2.4, 0x2a7a4a);
            if (kind === 'snowpine')
              for (let k = -tw + 1; k < tw; k += 2)
                r.px(x + k, ty - 1 - (this.rnd() < 0.5 ? 1 : 0), C.snow);
          }
          if (kind === 'snowpine') r.rect(x - 1, base - hgt, 2, 2, C.snow);
        },
        { x: x - 2, y: base - 2, w: 5, h: 3 },
      );
      return;
    }
    if (kind === 'palm') {
      const hgt = Math.round(34 * s);
      const lean = this.rnd.pick([-1, 1]) * 4;
      this.prop(
        { x: x - 14, y: base - hgt - 6, w: 30, h: hgt + 6 },
        base,
        (r) => {
          for (let i = 0; i < hgt; i++)
            r.rect(
              x + Math.round((lean * i * i) / (hgt * hgt)),
              base - i,
              3,
              1,
              i % 4 ? 0x9a6a3a : 0x7a4a2a,
            );
          const tx = x + lean + 1;
          const ty = base - hgt;
          for (const [dx, dy] of [
            [-12, 4],
            [12, 4],
            [-8, -5],
            [8, -5],
            [0, -7],
            [-13, 9],
            [13, 9],
          ])
            r.line(tx, ty, tx + dx, ty + dy, dy > 0 ? 0x2e8b3a : 0x3fae4a, 2);
          r.disk(tx, ty + 1, 2, 0x6b3e1f);
        },
        { x: x - 1, y: base - 2, w: 5, h: 3 },
      );
      return;
    }
    const rx = Math.round(11 * s);
    const ry = Math.round(9 * s);
    const crownY = base - Math.round(8 * s) - ry + 1;
    this.prop(
      { x: x - rx - 1, y: crownY - ry - 1, w: rx * 2 + 3, h: base - crownY + ry + 1 },
      base,
      (r) => {
        r.rect(
          x - 1,
          base - Math.round(9 * s),
          3,
          Math.round(9 * s),
          kind === 'birch' ? 0xe8e8e0 : C.trunk,
        );
        if (kind === 'birch') for (let i = 2; i < 9 * s; i += 3) r.px(x, base - i, 0x2b2b38);
        r.ellipse(x, crownY, rx, ry, kind === 'birch' ? 0x4f9a3a : C.leafDark);
        r.ellipse(x - 1, crownY - 1, rx - 1, ry - 1, kind === 'birch' ? 0x7cc04a : C.leaf);
        r.ellipse(
          x - rx / 3,
          crownY - ry / 2.5,
          rx / 3,
          ry / 3,
          kind === 'birch' ? 0xa6dc6a : C.leafLight,
        );
        if (kind === 'apple')
          for (let i = 0; i < 7; i++)
            r.px(
              x - rx + 2 + ((i * 7) % (rx * 2 - 3)),
              crownY - ry + 3 + ((i * 5) % (ry * 2 - 4)),
              0xe8323c,
            );
      },
      { x: x - 2, y: base - 2, w: 5, h: 3 },
    );
  }

  bench(x: number, base: number, c: Color = 0xa0693a) {
    this.prop(
      { x, y: base - 9, w: 16, h: 9 },
      base,
      (r) => {
        r.rect(x, base - 9, 16, 2, c);
        r.rect(x, base - 5, 16, 2, tint(c, -0.2));
        r.rect(x + 1, base - 3, 1, 3, 0x3b2a20);
        r.rect(x + 14, base - 3, 1, 3, 0x3b2a20);
        r.rect(x + 1, base - 7, 1, 2, 0x3b2a20);
        r.rect(x + 14, base - 7, 1, 2, 0x3b2a20);
      },
      { x, y: base - 3, w: 16, h: 4 },
    );
    this.seats.push({ x: x + 4, y: base }, { x: x + 12, y: base });
  }

  fence(x0: number, x1: number, y: number, c: Color = 0xc8a06a, lean = true) {
    const { r } = this;
    for (let x = x0; x <= x1; x += 6) r.rect(x, y - 8, 2, 9, tint(c, -0.15));
    r.rect(x0, y - 7, x1 - x0 + 2, 2, c);
    r.rect(x0, y - 3, x1 - x0 + 2, 2, c);
    this.block(x0 - 1, y - 2, x1 - x0 + 4, 4);
    if (lean) for (let x = x0 + 5; x < x1 - 4; x += 13) this.leans.push({ x, y: y + 3 });
  }

  /** A vertical fence (side of a paddock). */
  fenceV(x: number, y0: number, y1: number, c: Color = 0xc8a06a) {
    this.r.rect(x, y0 - 8, 2, y1 - y0 + 9, c);
    for (let y = y0; y <= y1; y += 6) this.r.rect(x - 1, y - 2, 4, 2, tint(c, -0.15));
    this.block(x - 2, y0 - 2, 6, y1 - y0 + 4);
  }

  lamp(x: number, base: number) {
    this.prop(
      { x: x - 3, y: base - 26, w: 7, h: 26 },
      base,
      (r) => {
        r.rect(x, base - 24, 1, 24, 0x2b2b38);
        r.rect(x - 2, base - 26, 5, 3, 0x2b2b38);
        r.rect(x - 1, base - 25, 3, 2, 0xffe680);
        r.rect(x - 1, base - 1, 3, 1, 0x2b2b38);
      },
      { x: x - 1, y: base - 1, w: 3, h: 2 },
    );
  }

  /** A market stall: awning and counter; the seller looks over the counter. */
  stall(
    x: number,
    base: number,
    w: number,
    awning: Color,
    goods: Color[] = [0xffd23f, 0xff4f9a, 0x29adff, 0xe8323c, 0x3ddc84],
  ) {
    const { r } = this;
    r.rect(x + 2, base - 26, w - 4, 16, 0xf4e8d0);
    r.rect(x + 1, base - 26, 1, 26, C.darkWood);
    r.rect(x + w - 2, base - 26, 1, 26, C.darkWood);
    for (let xx = x - 1; xx < x + w + 1; xx++)
      r.rect(xx, base - 32, 1, 6, Math.floor((xx - x) / 4) % 2 ? awning : C.white);
    for (let xx = x; xx < x + w; xx += 4) r.px(xx + 1, base - 26, awning);
    this.block(x - 1, base - 32, w + 2, 33);
    this.windows.push({
      x: x + Math.floor(w / 2) + this.rnd.int(-4, 4),
      y: base - 26 + 16,
      clip: { x: x + 2, y: base - 25, w: w - 4, h: 15 },
    });
    const items = Array.from({ length: Math.floor((w - 6) / 4) }, () => this.rnd.pick(goods));
    this.prop({ x, y: base - 13, w, h: 13 }, base, (rr) => {
      rr.rect(x, base - 10, w, 10, C.wood);
      rr.rect(x, base - 10, w, 2, tint(C.wood, 0.25));
      for (let xx = x + 2; xx < x + w - 2; xx += 6)
        rr.rect(xx, base - 7, 3, 5, tint(C.wood, -0.15));
      items.forEach((c, i) => rr.rect(x + 3 + i * 4, base - 13, 3, 3, c));
    });
  }

  umbrella(x: number, base: number, a: Color, b: Color = C.white) {
    this.prop(
      { x: x - 11, y: base - 30, w: 23, h: 30 },
      base,
      (r) => {
        r.rect(x, base - 19, 1, 19, C.white);
        for (let yy = -11; yy <= 0; yy++)
          for (let xx = -11; xx <= 11; xx++) {
            if (xx * xx + yy * yy * 2.2 > 121) continue;
            r.px(
              x + xx,
              base - 19 + yy,
              Math.floor((Math.atan2(yy, xx) + Math.PI) / (Math.PI / 6)) % 2 ? a : b,
            );
          }
      },
      { x: x - 1, y: base - 1, w: 3, h: 2 },
    );
  }

  /** A beach towel (someone may lie on it). */
  towel(x: number, y: number, a: Color, b: Color = C.white) {
    for (let i = 0; i < 22; i++) this.r.rect(x + i, y, 1, 9, Math.floor(i / 3) % 2 ? a : b);
    this.block(x, y, 22, 9);
    this.towels.push({ x: x + 11, y: y + 7 });
  }

  /** A café table with two chairs (seats). */
  table(x: number, base: number, cloth: Color = C.white) {
    this.prop(
      { x: x - 12, y: base - 10, w: 25, h: 11 },
      base,
      (r) => {
        r.rect(x, base - 6, 1, 6, 0x2b2b38);
        r.ellipse(x + 0.5, base - 7, 6, 2, cloth);
        r.rect(x - 3, base, 7, 1, 0x2b2b38);
        for (const cx of [x - 10, x + 8]) {
          r.rect(cx, base - 8, 3, 1, 0x5a3a22);
          r.rect(cx + (cx < x ? 0 : 2), base - 8, 1, 8, 0x5a3a22);
        }
      },
      { x: x - 5, y: base - 2, w: 11, h: 3 },
    );
    this.seats.push({ x: x - 8, y: base + 1 }, { x: x + 9, y: base + 1 });
  }

  car(x: number, base: number, c: Color, flip = false) {
    this.prop(
      { x, y: base - 13, w: 28, h: 13 },
      base,
      (r) => {
        const X = (dx: number, w: number) => (flip ? x + 28 - dx - w : x + dx);
        r.rect(X(1, 26), base - 8, 26, 6, c);
        r.rect(X(6, 15), base - 13, 15, 5, c);
        r.rect(X(8, 5), base - 12, 5, 4, C.glass);
        r.rect(X(14, 5), base - 12, 5, 4, C.glass);
        r.rect(X(1, 26), base - 4, 26, 1, tint(c, -0.3));
        r.rect(X(25, 2), base - 7, 2, 2, 0xffe680);
        for (const wx of [4, 19]) {
          r.rect(X(wx, 5), base - 3, 5, 3, 0x1a1a22);
          r.px(X(wx + 2, 1), base - 2, 0x9a9aa8);
        }
      },
      { x: x + 1, y: base - 5, w: 26, h: 6 },
    );
  }

  hay(x: number, base: number) {
    this.prop(
      { x, y: base - 9, w: 14, h: 9 },
      base,
      (r) => {
        r.rect(x, base - 9, 14, 9, 0xe0c050);
        r.rect(x, base - 9, 14, 2, 0xf0d870);
        for (let yy = base - 6; yy < base; yy += 3) r.rect(x, yy, 14, 1, 0xc0a038);
        r.rect(x + 3, base - 9, 1, 9, 0x9a7a2a);
        r.rect(x + 10, base - 9, 1, 9, 0x9a7a2a);
      },
      { x, y: base - 3, w: 14, h: 4 },
    );
  }

  snowman(x: number, base: number) {
    this.prop(
      { x: x - 8, y: base - 30, w: 17, h: 30 },
      base,
      (r) => {
        const ol = 0x8aa0c0;
        r.disk(x, base - 6, 7, ol);
        r.disk(x, base - 15, 5.5, ol);
        r.disk(x, base - 21, 4.5, ol);
        r.disk(x, base - 6, 6, C.snow);
        r.disk(x, base - 15, 4.5, C.snow);
        r.disk(x, base - 21, 3.5, C.snow);
        r.disk(x + 2, base - 5, 3, 0xd4e0f0);
        r.rect(x - 6, base - 4, 12, 1, 0xc8d8ee);
        r.rect(x - 3, base - 29, 6, 5, 0x2b2b38);
        r.rect(x - 4, base - 25, 8, 1, 0x2b2b38);
        r.px(x - 1, base - 22, 0x1a1033);
        r.px(x + 1, base - 22, 0x1a1033);
        r.rect(x + 1, base - 21, 3, 1, 0xff8a1a);
        r.rect(x - 4, base - 17, 8, 1, 0xe8323c);
        r.line(x - 4, base - 15, x - 9, base - 19, 0x6b3e1f);
        r.line(x + 4, base - 15, x + 9, base - 19, 0x6b3e1f);
      },
      { x: x - 5, y: base - 3, w: 11, h: 4 },
    );
  }

  /** A tent (knights, festival). */
  tent(x: number, base: number, w: number, a: Color, b: Color = C.white) {
    const { r } = this;
    const h = Math.round(w * 0.9);
    for (let xx = 0; xx < w; xx++) {
      const top = base - h * 0.55 - (1 - Math.abs(xx - w / 2) / (w / 2)) * h * 0.45;
      r.rect(x + xx, top, 1, base - top, Math.floor(xx / 4) % 2 ? a : b);
    }
    r.tri(x + w / 2 - 5, base, x + w / 2 + 5, base, x + w / 2, base - h * 0.45, 0x2b2030);
    r.rect(x + w / 2, base - h - 7, 1, 8, 0x5a3a22);
    r.tri(x + w / 2 + 1, base - h - 7, x + w / 2 + 1, base - h - 3, x + w / 2 + 7, base - h - 5, a);
    this.block(x - 1, base - h - 7, w + 2, h + 8);
  }

  /** Animals that wander around an area (or swim in its water). */
  animal(kind: Animal, n: number, area: Box, water = false) {
    this.animals.push({ kind, n, area, water });
  }

  /** Clouds in a sky band. */
  clouds(y0: number, y1: number, n: number) {
    for (let i = 0; i < n; i++) {
      const x = this.rnd() * SCENE_W;
      const y = y0 + this.rnd() * (y1 - y0);
      for (let k = 0; k < 4; k++) this.r.ellipse(x + k * 7 - 10, y - (k % 2) * 3, 7, 4, C.white);
    }
  }

  /** Rolling hills (a band of ground colour with a wavy top). */
  hills(y: number, amp: number, c: Color, period = 120) {
    const ph = this.rnd() * 6;
    for (let x = 0; x < SCENE_W; x++) {
      const top = Math.round(
        y -
          amp * (0.5 + 0.5 * Math.sin(x / period + ph)) -
          amp * 0.3 * Math.sin(x / (period * 0.37) + ph * 2),
      );
      this.r.rect(x, top, 1, y + amp - top + 20, c);
    }
  }
}
