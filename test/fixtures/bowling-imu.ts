/**
 * The recorded bowling throws (Sensor Logger export of a Pixel 7, 2026-11-30): five swings with the
 * phone held upright – the last two with a twist of the wrist to the left and to the right.
 * Gyroscope (rad/s) and TotalAcceleration (m/s², incl. gravity) are merged into ImuSamples.
 */
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ImuSample, RawSample } from '../../shared/bowling-swing.ts';

const FILE = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'bowling-imu-2026-11-30.json.gz',
);

interface Row {
  sensor: string;
  seconds_elapsed?: string;
  x?: string;
  y?: string;
  z?: string;
}

export function loadSamples(): ImuSample[] {
  const rows: Row[] = JSON.parse(zlib.gunzipSync(fs.readFileSync(FILE)).toString('utf8'));
  const series = (name: string) =>
    rows
      .filter((r) => r.sensor === name)
      .map((r) => ({
        t: Number(r.seconds_elapsed) * 1000,
        x: Number(r.x),
        y: Number(r.y),
        z: Number(r.z),
      }));
  const gyro = series('Gyroscope');
  const acc = series('TotalAcceleration');
  let j = 0;
  return gyro.map((g) => {
    while (j + 1 < acc.length && Math.abs(acc[j + 1].t - g.t) <= Math.abs(acc[j].t - g.t)) j++;
    const a = acc[j];
    return { t: g.t, gx: g.x, gy: g.y, gz: g.z, ax: a.x, ay: a.y, az: a.z };
  });
}

/**
 * Throws from the training mode (admin page → "Alle herunterladen"; .json or .json.gz): one JSON
 * array, every entry with the samples (ms from the touch) and the events (press/steady/swing/x1/
 * release …). `raw` has the rotation as the browser reported it (alpha, beta, gamma) – replay it
 * with an axis order (sampleOf / replayThrow) and compare with `label`/`target`.
 */
export function loadTraining(file: string) {
  const buf = fs.readFileSync(file);
  const all = JSON.parse((file.endsWith('.gz') ? zlib.gunzipSync(buf) : buf).toString('utf8')) as {
    at: string;
    target: string | null;
    label: { dir?: string; timing?: string } | null;
    swing: { angle: number; method?: string };
    device?: { ua?: string };
    recording: {
      v?: number;
      order?: string;
      samples: number[][];
      events: { t: number; e: string }[];
    };
  }[];
  return all
    .sort((a, b) => (a.at < b.at ? -1 : 1))
    .map((r) => ({
      target: r.target,
      label: r.label,
      swing: r.swing,
      ua: r.device?.ua || '',
      events: r.recording.events,
      release: r.recording.events.find((e) => e.e === 'release')?.t ?? null,
      // v1 stored the rotation in the spec order (gx = beta, gy = gamma, gz = alpha), v2 as reported
      raw: r.recording.samples.map(
        ([t, a, b, c, ax, ay, az]): RawSample =>
          r.recording.v === 2
            ? { t, alpha: a, beta: b, gamma: c, ax, ay, az }
            : { t, alpha: c, beta: a, gamma: b, ax, ay, az },
      ),
    }));
}

/** The training throws of 2026-12-01 (Chrome on Android 10, one player, recorded with the spec axis order). */
export const TRAINING_2026_12_01 = path.join(
  path.dirname(FILE),
  'bowling-training-2026-12-01.json.gz',
);

/**
 * The swings in the recording: press = the phone is still and upright (touch), then backswing,
 * forward swing, the ball should leave the hand at the bottom.
 */
export const THROWS = [
  { name: 'straight 1', press: 4800, end: 7300, twist: 0 },
  { name: 'straight 2', press: 10050, end: 12000, twist: 0 },
  { name: 'twist left', press: 13450, end: 15400, twist: -1 },
  { name: 'twist right', press: 16220, end: 18200, twist: 1 },
] as const;
