/**
 * Pitch detection for the karaoke game (runs on the phone, tested on the server).
 *
 * McLeod Pitch Method (MPM, "A smarter way to find pitch", McLeod & Wyvill 2005): the normalized
 * square difference function (NSDF) of a short window, then the first peak that is nearly as high
 * as the highest one. Unlike picking the strongest FFT bin this does not jump to a harmonic, which
 * is the typical octave / fifth error with voices. The window is first decimated to ~16 kHz, which
 * keeps it cheap enough for 40 measurements per second on any phone.
 */

export interface PitchFrame {
  /** fundamental frequency in Hz (0 = no clear pitch) */
  hz: number;
  /** how periodic the signal is (0…1, the NSDF peak) */
  clarity: number;
  /** loudness (root mean square of the samples) */
  rms: number;
}

export const MIN_HZ = 65;
export const MAX_HZ = 1100;
/** below this clarity a frame counts as "no pitch" */
export const MIN_CLARITY = 0.8;
/** below this loudness a frame counts as silence */
export const MIN_RMS = 0.01;

const TARGET_RATE = 16_000;
const PEAK_K = 0.9;

/** Box-filters and decimates the window to about 16 kHz. */
function decimate(buf: Float32Array, rate: number): { x: Float32Array; rate: number } {
  const k = Math.max(1, Math.floor(rate / TARGET_RATE));
  if (k === 1) return { x: buf, rate };
  const n = Math.floor(buf.length / k);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = 0; j < k; j++) s += buf[i * k + j];
    x[i] = s / k;
  }
  return { x, rate: rate / k };
}

/** Detects the fundamental frequency of a mono window (e.g. 2048 samples at 48 kHz). */
export function detectPitch(buf: Float32Array, sampleRate: number): PitchFrame {
  let sq = 0;
  for (let i = 0; i < buf.length; i++) sq += buf[i] * buf[i];
  const rms = Math.sqrt(sq / Math.max(1, buf.length));
  if (rms < MIN_RMS) return { hz: 0, clarity: 0, rms };
  const { x, rate } = decimate(buf, sampleRate);
  const n = x.length;
  const minLag = Math.max(2, Math.floor(rate / MAX_HZ));
  const maxLag = Math.min(n - 2, Math.ceil(rate / MIN_HZ));
  // NSDF for lags 0…maxLag (lag 0 is 1 by definition)
  const nsdf = new Float32Array(maxLag + 2);
  nsdf[0] = 1;
  for (let tau = 1; tau <= maxLag + 1; tau++) {
    let acf = 0;
    let m = 0;
    for (let j = 0; j < n - tau; j++) {
      acf += x[j] * x[j + tau];
      m += x[j] * x[j] + x[j + tau] * x[j + tau];
    }
    nsdf[tau] = m > 0 ? (2 * acf) / m : 0;
  }
  // key maxima: the highest point of every positive region after the first negative dip
  const peaks: number[] = [];
  let tau = 1;
  while (tau <= maxLag && nsdf[tau] > 0) tau++;
  while (tau <= maxLag) {
    while (tau <= maxLag && nsdf[tau] <= 0) tau++;
    let best = -1;
    while (tau <= maxLag && nsdf[tau] > 0) {
      if (tau >= minLag && (best < 0 || nsdf[tau] > nsdf[best])) best = tau;
      tau++;
    }
    if (best > 0) peaks.push(best);
  }
  if (!peaks.length) return { hz: 0, clarity: 0, rms };
  const top = Math.max(...peaks.map((p) => nsdf[p]));
  const pick = peaks.find((p) => nsdf[p] >= PEAK_K * top)!;
  // parabolic interpolation around the peak for sub-sample precision
  const a = nsdf[pick - 1];
  const b = nsdf[pick];
  const c = nsdf[pick + 1];
  const den = a - 2 * b + c;
  const shift = den ? (0.5 * (a - c)) / den : 0;
  const lag = pick + Math.max(-0.5, Math.min(0.5, shift));
  const clarity = Math.min(1, b - 0.25 * (a - c) * shift);
  const hz = rate / lag;
  if (hz < MIN_HZ || hz > MAX_HZ) return { hz: 0, clarity, rms };
  return { hz, clarity, rms };
}

/** Frequency → MIDI note number (A4 = 440 Hz = 69), as a float. */
export const hzToMidi = (hz: number) => 69 + 12 * Math.log2(hz / 440);
export const midiToHz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** Distance in semitones ignoring the octave (0…6): men and women can sing every song. */
export function pitchDistance(sung: number, target: number): number {
  const d = (((sung - target) % 12) + 12) % 12;
  return Math.min(d, 12 - d);
}

/** Moves `sung` into the octave closest to `target` (for drawing the singer's line). */
export function foldToOctave(sung: number, target: number): number {
  return sung + 12 * Math.round((target - sung) / 12);
}

const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'H'];
/** "A4", "C♯5" (German H for B). */
export const noteName = (midi: number) => {
  const m = Math.round(midi);
  return `${NAMES[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`;
};
