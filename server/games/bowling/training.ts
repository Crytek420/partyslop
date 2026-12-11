/**
 * Bowling training data: in training mode every throw is saved as one JSON file in
 * <DATA_DIR>/bowling-training/ – the raw sensor data from the phone, what the player should try,
 * what the swing model made of it, what happened on the lane and (later) how the player felt it
 * went. The admin page lists them and downloads them all at once (to tune the model, see
 * shared/bowling-swing.ts; test fixtures can be made from them).
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  RECORDING_MAX_SAMPLES,
  type TrainingLabel,
  type TrainingRecording,
  type TrainingTarget,
} from '../../../shared/games/bowling.ts';
import type { SwingThrow } from '../../../shared/bowling-swing.ts';
import type { Launch } from '../../../shared/games/bowling.ts';

export interface TrainingFile {
  v: 1;
  /** ISO time */
  at: string;
  player: { id: string; name: string };
  device: { ua: string };
  target: TrainingTarget | null;
  frame: number;
  roll: number;
  /** the start position (◀ ▶) */
  pos: number;
  /** what the phone measured */
  swing: SwingThrow;
  /** what the lane made of it, and what happened */
  launch: Launch;
  knocked: number;
  gutter: boolean;
  /** where the ball crossed the head pin line (m, + = right; null: it didn't get there) */
  atPins: number | null;
  label: TrainingLabel | null;
  recording: TrainingRecording;
}

export const trainingDir = (dataDir: string) => path.join(dataDir, 'bowling-training');

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Checks a recording from a phone (shape, sizes, numbers only). */
export function cleanRecording(raw: unknown): TrainingRecording | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.samples) || r.samples.length < 2 || r.samples.length > RECORDING_MAX_SAMPLES)
    return null;
  const samples: number[][] = [];
  for (const row of r.samples) {
    if (!Array.isArray(row) || row.length !== 7) return null;
    const vals = row.map(num);
    if (vals.some((v) => v === null)) return null;
    samples.push(vals as number[]);
  }
  const events = (Array.isArray(r.events) ? r.events : []).slice(0, 200).flatMap((e) => {
    const ev = e as { t?: unknown; e?: unknown };
    return num(ev?.t) !== null && typeof ev?.e === 'string' && /^[a-z0-9]{1,16}$/i.test(ev.e)
      ? [{ t: ev.t as number, e: ev.e }]
      : [];
  });
  const point = (p: unknown) =>
    Array.isArray(p) && p.length === 3 && p.every((v) => num(v) !== null) ? (p as number[]) : null;
  const x1s = (Array.isArray(r.x1s) ? r.x1s : []).slice(0, 50).flatMap((x) => {
    const q = x as { t?: unknown; p?: unknown };
    const p = point(q?.p);
    return num(q?.t) !== null && p ? [{ t: q.t as number, p }] : [];
  });
  const ua = typeof r.ua === 'string' ? r.ua.slice(0, 300) : '';
  const rec: TrainingRecording = {
    v: r.v === 2 ? 2 : 1,
    interval: num(r.interval) ?? 0,
    samples,
    events,
    x1s,
    x2: point(r.x2),
    ua,
  };
  if (r.v === 2) {
    if (r.order === 'spec' || r.order === 'xyz') rec.order = r.order;
    const tilt = r.tilt as Record<string, unknown> | undefined;
    if (tilt && typeof tilt === 'object') rec.tilt = { spec: num(tilt.spec), xyz: num(tilt.xyz) };
  }
  return rec;
}

/** Writes atomically (temp file + rename): the admin page never reads a half-written file. */
async function writeAtomic(file: string, data: string) {
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  await fs.promises.writeFile(tmp, data);
  await fs.promises.rename(tmp, file);
}

const stamp = (d: Date) => d.toISOString().replace(/[:T]/g, '-').replace(/\..*$/, '');

/** Saves a throw; resolves with the file name. */
export async function saveTraining(dataDir: string, rec: TrainingFile): Promise<string> {
  const dir = trainingDir(dataDir);
  await fs.promises.mkdir(dir, { recursive: true });
  const name = `${stamp(new Date(rec.at))}-${rec.player.id.replace(/[^\w-]/g, '').slice(0, 12)}-f${rec.frame + 1}r${rec.roll + 1}-${Math.random().toString(36).slice(2, 6)}.json`;
  await writeAtomic(path.join(dir, name), JSON.stringify(rec));
  return name;
}

/** Sets the player's label of a saved throw (the full label). */
export async function labelTraining(
  dataDir: string,
  file: string,
  label: TrainingLabel,
): Promise<void> {
  if (!/^[\w.-]+\.json$/.test(file)) return;
  const p = path.join(trainingDir(dataDir), file);
  const rec = JSON.parse(await fs.promises.readFile(p, 'utf8')) as TrainingFile;
  rec.label = { ...label };
  await writeAtomic(p, JSON.stringify(rec));
}

export interface TrainingSummary {
  file: string;
  at: string;
  player: string;
  target: TrainingTarget | null;
  label: TrainingLabel | null;
  angle: number;
  method: string;
  knocked: number;
  samples: number;
}

/** All saved throws, newest first. */
export function listTraining(dataDir: string): TrainingSummary[] {
  const dir = trainingDir(dataDir);
  let files: string[];
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  } catch {
    return [];
  }
  return files
    .sort()
    .reverse()
    .flatMap((file) => {
      try {
        const r = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')) as TrainingFile;
        return [
          {
            file,
            at: r.at,
            player: r.player.name,
            target: r.target,
            label: r.label,
            angle: r.swing.angle,
            method: r.swing.method || 'plane',
            knocked: r.knocked,
            samples: r.recording.samples.length,
          },
        ];
      } catch {
        return [];
      }
    });
}

/** Everything in one JSON array (download on the admin page). */
export function exportTraining(dataDir: string): string {
  const dir = trainingDir(dataDir);
  const parts = listTraining(dataDir).map((s) => fs.readFileSync(path.join(dir, s.file), 'utf8'));
  return `[${parts.join(',\n')}]`;
}
