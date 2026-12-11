/**
 * Karaoke display parts shared by TV and phone: the note highway (notes scroll from right to left,
 * the singers' pitch is drawn where they sing) and the lyrics line with a syllable wipe.
 */
import { h, clear } from '/js/common/dom.js';
import { foldToOctave, pitchDistance } from '/shared/pitch.js';
import type { KLine, KNote } from '/shared/games/karaoke.js';

/** A singer's pitch line: flat [song ms, MIDI × 10] pairs. */
export interface Trail {
  part: number;
  color: string;
  frames: number[];
}

interface Lane {
  part: number;
  notes: KNote[];
  lo: number;
  hi: number;
}

const GOLD = '#ffd23f';

/** First note index ending after t. */
function noteIndex(notes: KNote[], t: number): number {
  let lo = 0;
  let hi = notes.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (notes[m].t + notes[m].d < t) lo = m + 1;
    else hi = m;
  }
  return lo;
}

export class Highway {
  canvas: HTMLCanvasElement;
  g: CanvasRenderingContext2D;
  lanes: Lane[];
  colors: string[];
  past: number;
  ahead: number;
  tol: number;

  /** parts: lines per part; lanes: which parts get a lane (top to bottom) */
  constructor(
    parts: KLine[][],
    {
      lanes = [0],
      colors = ['#3ee8d0', '#ff5fa2'],
      past = 1600,
      ahead = 4200,
      tol = 1,
      cls = 'kh-canvas',
    }: {
      lanes?: number[];
      colors?: string[];
      past?: number;
      ahead?: number;
      tol?: number;
      cls?: string;
    } = {},
  ) {
    this.canvas = h(`canvas.${cls}`);
    this.g = this.canvas.getContext('2d')!;
    this.colors = colors;
    this.past = past;
    this.ahead = ahead;
    this.tol = tol;
    this.lanes = lanes.map((part) => {
      const notes = (parts[part] || []).flatMap((l) => l.n).sort((a, b) => a.t - b.t);
      const ps = notes.map((n) => n.p);
      let lo = ps.length ? Math.min(...ps) - 2 : 55;
      let hi = ps.length ? Math.max(...ps) + 2 : 70;
      if (hi - lo < 12) {
        const mid = (hi + lo) / 2;
        lo = mid - 6;
        hi = mid + 6;
      }
      return { part, notes, lo, hi };
    });
  }

  /** Draws the moment `now` (song ms). */
  render(now: number, trails: Trail[]) {
    const c = this.canvas;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.round(c.clientWidth * dpr);
    const H = Math.round(c.clientHeight * dpr);
    if (!W || !H) return;
    if (c.width !== W || c.height !== H) {
      c.width = W;
      c.height = H;
    }
    const g = this.g;
    g.clearRect(0, 0, W, H);
    const nowX = Math.round(W * 0.22);
    const pxPerMs = (W - nowX) / this.ahead;
    const x = (t: number) => nowX + (t - now) * pxPerMs;
    const laneH = H / this.lanes.length;
    this.lanes.forEach((lane, li) => {
      const top = li * laneH + laneH * 0.08;
      const lh = laneH * 0.84;
      const y = (p: number) => top + ((lane.hi - p) / (lane.hi - lane.lo)) * lh;
      const noteH = Math.max(6 * dpr, Math.min(22 * dpr, (lh / (lane.hi - lane.lo)) * 0.9));
      const color = this.colors[lane.part] || this.colors[0];
      // lane background lines (every 2 semitones)
      g.fillStyle = 'rgba(255,255,255,0.05)';
      for (let p = Math.ceil(lane.lo); p <= lane.hi; p += 2)
        g.fillRect(0, Math.round(y(p)), W, Math.max(1, dpr));
      // notes
      const from = noteIndex(lane.notes, now - this.past);
      for (let i = from; i < lane.notes.length; i++) {
        const n = lane.notes[i];
        if (n.t > now + this.ahead) break;
        const x0 = x(n.t);
        const w = Math.max(3 * dpr, n.d * pxPerMs - 2 * dpr);
        const y0 = y(n.p) - noteH / 2;
        const done = n.t + n.d < now;
        if (n.k === 'f') {
          g.strokeStyle = 'rgba(255,255,255,0.35)';
          g.setLineDash([4 * dpr, 4 * dpr]);
          g.lineWidth = dpr;
          g.strokeRect(x0, y0, w, noteH);
          g.setLineDash([]);
          continue;
        }
        g.fillStyle = n.k === 'g' || n.k === 'R' ? GOLD : color;
        g.globalAlpha = done ? 0.25 : 0.55;
        g.fillRect(x0, y0, w, noteH);
        g.globalAlpha = 1;
        g.fillStyle = 'rgba(0,0,0,0.35)';
        g.fillRect(x0, y0 + noteH - 2 * dpr, w, 2 * dpr);
        if (n.k === 'r' || n.k === 'R') {
          g.fillStyle = 'rgba(0,0,0,0.3)';
          for (let sx = x0; sx < x0 + w; sx += 6 * dpr) g.fillRect(sx, y0, 2 * dpr, noteH);
        }
      }
      // what the singers sing: blocks folded into the octave of the notes, bright where they hit
      for (const tr of trails) {
        if (tr.part !== lane.part) continue;
        const f = tr.frames;
        let lo = 0;
        let hi = f.length / 2;
        while (lo < hi) {
          const m = (lo + hi) >> 1;
          if (f[m * 2] < now - this.past) lo = m + 1;
          else hi = m;
        }
        for (let i = lo; i * 2 < f.length; i++) {
          const t = f[i * 2];
          if (t > now) break;
          const m = f[i * 2 + 1] / 10;
          if (!m) continue;
          const ni = noteIndex(lane.notes, t);
          const note = lane.notes[ni] && lane.notes[ni].t <= t ? lane.notes[ni] : null;
          const ref = note
            ? note.p
            : (lane.notes[Math.min(ni, lane.notes.length - 1)]?.p ?? (lane.lo + lane.hi) / 2);
          const p = foldToOctave(m, ref);
          const hit =
            note &&
            note.k !== 'f' &&
            (note.k === 'r' || note.k === 'R' || pitchDistance(m, note.p) <= this.tol);
          g.fillStyle = tr.color;
          g.globalAlpha = hit ? 1 : 0.45;
          const s = hit ? noteH * 0.7 : noteH * 0.4;
          g.fillRect(x(t) - 2 * dpr, y(p) - s / 2, 5 * dpr, s);
          g.globalAlpha = 1;
          if (hit) {
            g.fillStyle = 'rgba(255,255,255,0.8)';
            g.fillRect(x(t) - dpr, y(p) - dpr, 2 * dpr, 2 * dpr);
          }
        }
      }
      if (li > 0) {
        g.fillStyle = 'rgba(255,255,255,0.12)';
        g.fillRect(0, li * laneH, W, dpr);
      }
    });
    // "now" line
    g.fillStyle = 'rgba(255,255,255,0.7)';
    g.fillRect(nowX - dpr, 0, 2 * dpr, H);
  }
}

/** The text of a syllable ("~" = held from the syllable before). */
export const syllable = (s: string) => s.replace(/~/g, '');

/** Lyrics: the current line with a wipe over the sung syllables, and the next line. */
export class Lyrics {
  el: HTMLElement;
  lines: KLine[];
  cur = -2;
  curEl: HTMLElement;
  nextEl: HTMLElement;
  spans: { el: HTMLElement; t: number; d: number }[] = [];

  constructor(lines: KLine[], cls = 'kl') {
    this.lines = lines;
    this.curEl = h('div.kl-cur');
    this.nextEl = h('div.kl-next');
    this.el = h(`div.${cls}`, this.curEl, this.nextEl);
  }

  /** index of the line to show: the one being sung, or the next one shortly before it */
  lineAt(now: number): number {
    for (let i = 0; i < this.lines.length; i++) if (now < this.lines[i].e + 300) return i;
    return this.lines.length;
  }

  render(now: number) {
    const i = this.lineAt(now);
    if (i !== this.cur) {
      this.cur = i;
      const line = this.lines[i];
      clear(this.curEl);
      this.spans = [];
      if (line) {
        for (const n of line.n) {
          const el = h('span.kl-syl', syllable(n.s));
          if (n.k === 'g' || n.k === 'R') el.classList.add('gold');
          this.spans.push({ el, t: n.t, d: n.d });
          this.curEl.append(el);
        }
      }
      const next = this.lines[i + 1];
      this.nextEl.textContent = next ? next.n.map((n) => syllable(n.s)).join('') : '';
      this.curEl.classList.toggle('soon', !!line && now < line.t);
    }
    if (this.lines[i] && now >= this.lines[i].t) this.curEl.classList.remove('soon');
    for (const s of this.spans) {
      const p = Math.max(0, Math.min(1, (now - s.t) / s.d));
      s.el.style.setProperty('--p', `${Math.round(p * 100)}%`);
    }
  }
}
