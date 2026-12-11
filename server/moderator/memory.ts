/**
 * What the AI moderator remembers about a player: one small markdown file per profile
 * (<dataDir>/moderator-memory/<profile id>.md) with dated notes the model asked to keep
 * ("Merken: …" in its answer, see persona.ts → splitNotes). The newest notes go back into the
 * prompt when the player is part of a moment, so the moderator can bring up old disasters.
 *
 *   # Ada
 *
 *   - 2026-12-09 · Schätzomat: schätzte den Eiffelturm auf 30 Meter
 *   - 2026-12-09 · Kritzeln: ihre „Giraffe“ hielten alle für einen Staubsauger
 *
 * Only stored profiles get notes (no guests, no lobby bots). Without a data folder (tests) the
 * notes only live in memory.
 */
import fs from 'node:fs';
import path from 'node:path';

/** notes kept per player (the oldest are dropped) */
export const MAX_NOTES = 30;
/** characters per note */
export const MAX_NOTE = 180;
/** the newest this many notes go into a prompt */
export const PROMPT_NOTES = 6;

const SAFE_ID = /^[\w-]{1,64}$/;

/** The file of a profile's notes (null: no data folder or a strange id). */
export function memoryFile(dataDir: string | null, pid: string): string | null {
  return dataDir && SAFE_ID.test(pid) ? path.join(dataDir, 'moderator-memory', `${pid}.md`) : null;
}

/** One line of plain text: no line breaks, no markdown structure, no control characters. */
export function cleanNote(raw: string): string {
  let s = String(raw || '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  s = s
    .replace(/^[#>*\-–—\s]+/, '')
    .replace(/[*_`]+/g, '')
    .replace(/^["„“]+|["“”]+$/g, '')
    .trim();
  if (s.length > MAX_NOTE) s = `${s.slice(0, MAX_NOTE - 1).trimEnd()}…`;
  return s;
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export class PlayerMemory {
  dataDir: string | null;
  /** pid → the notes ("2026-12-09 · Spiel: Text"), oldest first */
  cache = new Map<string, string[]>();

  constructor(dataDir: string | null) {
    this.dataDir = dataDir;
  }

  /** The notes of a player, oldest first. */
  notes(pid: string): string[] {
    const hit = this.cache.get(pid);
    if (hit) return hit;
    const file = memoryFile(this.dataDir, pid);
    let notes: string[] = [];
    if (file && fs.existsSync(file)) {
      try {
        notes = fs
          .readFileSync(file, 'utf8')
          .split('\n')
          .filter((l) => l.startsWith('- '))
          .map((l) => l.slice(2).trim())
          .filter(Boolean);
      } catch (e) {
        console.warn(`[moderator] Notizen von ${pid} nicht lesbar:`, (e as Error).message);
      }
    }
    this.cache.set(pid, notes);
    return notes;
  }

  /** The markdown file as it is (or would be) stored. */
  markdown(pid: string, name: string): string {
    const notes = this.notes(pid);
    return `# ${cleanNote(name) || '?'}\n\n${notes.map((n) => `- ${n}`).join('\n')}${notes.length ? '\n' : ''}`;
  }

  /** Adds a note (`context`: where it happened, e.g. the game). Returns the stored line or null. */
  add(pid: string, name: string, note: string, context = ''): string | null {
    const text = cleanNote(note);
    if (!text || !SAFE_ID.test(pid)) return null;
    const notes = this.notes(pid);
    // the model sometimes repeats itself – the same note twice is noise
    if (notes.some((n) => n.endsWith(`: ${text}`) || n.endsWith(` · ${text}`))) return null;
    const ctx = cleanNote(context).replace(/:/g, '');
    const line = `${today()} · ${ctx ? `${ctx}: ` : ''}${text}`;
    const next = [...notes, line].slice(-MAX_NOTES);
    this.cache.set(pid, next);
    this.write(pid, name);
    return line;
  }

  /** Forgets everything about a player (profile deleted). */
  remove(pid: string) {
    this.cache.delete(pid);
    const file = memoryFile(this.dataDir, pid);
    if (file) fs.rmSync(file, { force: true });
  }

  write(pid: string, name: string) {
    const file = memoryFile(this.dataDir, pid);
    if (!file) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, this.markdown(pid, name));
      fs.renameSync(tmp, file);
    } catch (e) {
      console.warn(`[moderator] Notizen von ${pid} nicht gespeichert:`, (e as Error).message);
    }
  }
}
