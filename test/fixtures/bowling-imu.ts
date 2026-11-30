/**
 * The recorded bowling throws (Sensor Logger export of a Pixel 7, 2026-11-30): five swings with the
 * phone held upright – the last two with a twist of the wrist to the left and to the right.
 * Gyroscope (rad/s) and TotalAcceleration (m/s², incl. gravity) are merged into ImuSamples.
 */
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ImuSample } from '../../shared/bowling-swing.ts';

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'bowling-imu-2026-11-30.json.gz');

interface Row { sensor: string; seconds_elapsed?: string; x?: string; y?: string; z?: string }

export function loadSamples(): ImuSample[] {
  const rows: Row[] = JSON.parse(zlib.gunzipSync(fs.readFileSync(FILE)).toString('utf8'));
  const series = (name: string) => rows.filter((r) => r.sensor === name).map((r) => ({
    t: Number(r.seconds_elapsed) * 1000, x: Number(r.x), y: Number(r.y), z: Number(r.z),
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
 * The swings in the recording: press = the phone is still and upright (touch), then backswing,
 * forward swing, the ball should leave the hand at the bottom.
 */
export const THROWS = [
  { name: 'straight 1', press: 4800, end: 7300, twist: 0 },
  { name: 'straight 2', press: 10050, end: 12000, twist: 0 },
  { name: 'twist left', press: 13450, end: 15400, twist: -1 },
  { name: 'twist right', press: 16220, end: 18200, twist: 1 },
] as const;
