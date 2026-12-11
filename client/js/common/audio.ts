/**
 * Tiny procedural chiptune engine (WebAudio). No audio files – everything is synthesized
 * with pulse/triangle oscillators and noise, NES style.
 */
const midi = (m: number) => 440 * 2 ** ((m - 69) / 12);

type Wave = OscillatorType | PeriodicWave;

/** A song: tempo for an intensity (0..1) and a function that plays one 16th note. */
export interface Song {
  bpm(intensity: number): number;
  /** a: the engine, s: step number, t: start time, i: intensity, d: length of a 16th */
  step(a: Chip, s: number, t: number, i: number, d: number): void;
}

interface Chord {
  root: number;
  notes: number[];
}

// ----------------------------------------------------------------- songs
// Each song: bpm(intensity) and step(a, s, t, intensity, dur16) called per 16th note.

const LOBBY_CHORDS: Chord[] = [
  { root: 48, notes: [60, 64, 67] }, // C
  { root: 45, notes: [57, 60, 64] }, // Am
  { root: 41, notes: [57, 60, 65] }, // F
  { root: 43, notes: [55, 59, 62] }, // G
];
const LOBBY_MELODY = [
  [72, 0, 76, 0, 79, 0, 76, 0, 77, 0, 76, 0, 72, 0, 0, 0],
  [72, 0, 74, 0, 76, 0, 72, 0, 69, 0, 0, 0, 0, 0, 0, 0],
  [69, 0, 72, 0, 77, 0, 76, 0, 74, 0, 72, 0, 74, 0, 0, 0],
  [74, 0, 79, 0, 77, 0, 76, 0, 74, 0, 0, 0, 71, 0, 74, 0],
  [76, 0, 76, 79, 0, 79, 76, 0, 77, 0, 77, 0, 76, 0, 72, 0],
  [72, 0, 72, 0, 76, 0, 74, 0, 72, 0, 69, 0, 0, 0, 0, 0],
  [69, 0, 72, 0, 77, 0, 81, 0, 79, 0, 77, 0, 76, 0, 77, 0],
  [79, 0, 0, 0, 74, 0, 0, 0, 71, 0, 74, 0, 79, 0, 0, 0],
];

function lobbyLike(bpm: number, melody: number[][], transpose = 0): Song {
  return {
    bpm: () => bpm,
    step(a, s, t, i, d) {
      const bar = Math.floor(s / 16);
      const st = s % 16;
      const ch = LOBBY_CHORDS[bar % 4];
      const tr = transpose;
      if (st % 4 === 0)
        a.tone({
          freq: midi(ch.root - 12 + tr),
          t,
          dur: d * 2.5,
          wave: 'triangle',
          vol: 0.32,
          bus: a.musicBus,
        });
      if (st % 4 === 2)
        a.tone({
          freq: midi(ch.root + tr),
          t,
          dur: d * 1.5,
          wave: 'triangle',
          vol: 0.25,
          bus: a.musicBus,
        });
      if (st % 2 === 0)
        a.tone({
          freq: midi(ch.notes[(st / 2) % 3] + 12 + tr),
          t,
          dur: d * 0.9,
          wave: a.pulse12,
          vol: 0.045,
          bus: a.musicBus,
        });
      const mel = melody[bar % melody.length][st];
      if (mel)
        a.tone({
          freq: midi(mel + tr),
          t,
          dur: d * 1.8,
          wave: a.pulse25,
          vol: 0.08,
          bus: a.musicBus,
          vibrato: true,
        });
      if (st % 8 === 0) a.kick(t, 0.5);
      if (st % 8 === 4) a.noise({ t, dur: 0.08, vol: 0.12, hp: 1800, bus: a.musicBus });
      if (st % 2 === 1) a.noise({ t, dur: 0.025, vol: 0.05, hp: 7000, bus: a.musicBus });
    },
  };
}

const TENSION_BARS: Chord[] = [
  { root: 45, notes: [57, 60, 64] }, // Am
  { root: 45, notes: [57, 60, 64] }, // Am
  { root: 41, notes: [53, 57, 60] }, // F
  { root: 40, notes: [52, 56, 59] }, // E
];

const tension: Song = {
  bpm: (i) => 92 + 96 * i,
  step(a, s, t, i, d) {
    const bar = Math.floor(s / 16);
    const st = s % 16;
    const ch = TENSION_BARS[bar % 4];
    const tr = i > 0.92 ? 1 : 0; // the last seconds: a semitone higher
    // heartbeat kick
    if (st % 4 === 0) a.kick(t, 0.55);
    if (i < 0.25 && st % 4 === 1) a.kick(t, 0.25);
    // bass on 8ths
    if (st % 2 === 0) {
      const oct = st % 4 === 2 ? 0 : -12;
      a.tone({
        freq: midi(ch.root + oct + tr),
        t,
        dur: d * 1.6,
        wave: 'triangle',
        vol: 0.34,
        bus: a.musicBus,
      });
    }
    if (i >= 0.2 && st % 4 === 2) a.noise({ t, dur: 0.03, vol: 0.06, hp: 7000, bus: a.musicBus });
    if (i >= 0.4) {
      a.tone({
        freq: midi(ch.notes[st % 3] + 12 + tr),
        t,
        dur: d * 0.8,
        wave: a.pulse12,
        vol: 0.035,
        bus: a.musicBus,
      });
      if (st % 8 === 4) a.noise({ t, dur: 0.09, vol: 0.13, hp: 1500, bus: a.musicBus });
    }
    if (i >= 0.65) {
      if (st % 2 === 1) a.noise({ t, dur: 0.02, vol: 0.05, hp: 8000, bus: a.musicBus });
      if ([0, 3, 6, 10, 12].includes(st))
        a.tone({
          freq: midi(ch.notes[2] + 24 + tr),
          t,
          dur: d * 0.9,
          wave: a.pulse25,
          vol: 0.05,
          bus: a.musicBus,
        });
    }
    if (i >= 0.85 && st % 4 === 0) {
      a.tone({
        freq: midi((st % 8 === 0 ? 88 : 87) + tr),
        t,
        dur: d * 1.2,
        wave: 'square',
        vol: 0.035,
        bus: a.musicBus,
      });
    }
  },
};

const thinking: Song = {
  bpm: () => 100,
  step(a, s, t, i, d) {
    const st = s % 32;
    const notes = [69, 72, 76, 72, 71, 74, 77, 74];
    if (st % 4 === 0)
      a.tone({
        freq: midi(notes[(st / 4) % 8] - 12),
        t,
        dur: d * 3,
        wave: a.pulse12,
        vol: 0.05,
        bus: a.musicBus,
      });
    if (st % 8 === 0)
      a.tone({ freq: midi(45), t, dur: d * 6, wave: 'triangle', vol: 0.25, bus: a.musicBus });
    if (st % 8 === 6) a.noise({ t, dur: 0.02, vol: 0.04, hp: 8000, bus: a.musicBus });
  },
};

// smoky casino swing: walking bass, off-beat chord stabs, brushed hats
const CASINO_CHORDS = [
  { walk: [45, 48, 50, 52], notes: [57, 60, 64, 67] }, // Am7
  { walk: [50, 53, 55, 57], notes: [57, 60, 62, 65] }, // Dm7
  { walk: [43, 47, 50, 53], notes: [55, 59, 62, 65] }, // G7
  { walk: [48, 52, 55, 52], notes: [55, 60, 64, 67] }, // Cmaj
];
const casino: Song = {
  bpm: () => 92,
  step(a, s, t, i, d) {
    const bar = Math.floor(s / 16) % 4;
    const st = s % 16;
    const ch = CASINO_CHORDS[bar];
    if (st % 4 === 0)
      a.tone({
        freq: midi(ch.walk[st / 4] - 12),
        t,
        dur: d * 3.2,
        wave: 'triangle',
        vol: 0.3,
        bus: a.musicBus,
      });
    // swung stabs on the "and" of 2 and 4
    if (st === 6 || st === 14)
      for (const n of ch.notes)
        a.tone({
          freq: midi(n),
          t: t + d * 0.33,
          dur: d * 1.2,
          wave: a.pulse12,
          vol: 0.025,
          bus: a.musicBus,
        });
    if (st % 4 === 0) a.noise({ t, dur: 0.05, vol: 0.035, hp: 6000, bus: a.musicBus });
    if (st % 4 === 3)
      a.noise({ t: t + d * 0.33, dur: 0.03, vol: 0.025, hp: 8000, bus: a.musicBus });
    if (st === 4 || st === 12) a.noise({ t, dur: 0.12, vol: 0.05, hp: 2500, bus: a.musicBus });
    // lazy melody every other loop
    const mel = [
      [76, 0, 0, 74, 0, 0, 72, 0, 0, 0, 69, 0, 0, 0, 0, 0],
      [0, 0, 77, 0, 76, 0, 74, 0, 0, 0, 0, 0, 72, 0, 0, 0],
      [71, 0, 0, 72, 0, 0, 74, 0, 77, 0, 0, 0, 76, 0, 74, 0],
      [72, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    ][bar][st];
    if (mel && Math.floor(s / 64) % 2 === 1)
      a.tone({
        freq: midi(mel),
        t: t + (st % 2 ? d * 0.33 : 0),
        dur: d * 2.5,
        wave: a.pulse25,
        vol: 0.05,
        bus: a.musicBus,
        vibrato: true,
      });
  },
};

// ------------------------------------------------- more tracks for the rotations
// A generic band: chords (one per bar), a 16-step melody per bar (0 = rest), a bass style,
// a drum style and an optional arpeggio. Enough knobs to make tracks sound clearly different.
const C = (root: number, ...notes: number[]): Chord => ({ root, notes });

interface BandOptions {
  bpm: number;
  chords: Chord[];
  /** 16 steps per bar, 0 = rest */
  melody: number[][];
  bass?: 'pump' | 'walk' | 'funk' | 'long';
  drums?: 'rock' | 'four' | 'shuffle' | 'soft';
  arp?: 'up' | 'fast' | 'stab' | 'none';
  lead?: 'pulse25' | 'square';
  swing?: number;
  /** the melody starts in this bar (the track builds up) */
  melodyFrom?: number;
}

function band({
  bpm,
  chords,
  melody,
  bass = 'pump',
  drums = 'rock',
  arp = 'up',
  lead = 'pulse25',
  swing = 0,
  melodyFrom = 0,
}: BandOptions): Song {
  return {
    bpm: () => bpm,
    step(a, s, t, i, d) {
      const bar = Math.floor(s / 16);
      const st = s % 16;
      const ch = chords[bar % chords.length];
      const sw = st % 2 ? d * swing : 0;
      const tt = t + sw;
      const bus = a.musicBus;
      // bass
      if (bass === 'pump' && st % 2 === 0)
        a.tone({
          freq: midi(ch.root - 12 + (st % 4 === 2 ? 12 : 0)),
          t: tt,
          dur: d * 1.4,
          wave: 'triangle',
          vol: 0.3,
          bus,
        });
      if (bass === 'walk' && st % 4 === 0)
        a.tone({
          freq: midi(ch.root - 12 + [0, 4, 7, 9][st / 4]),
          t: tt,
          dur: d * 3.4,
          wave: 'triangle',
          vol: 0.3,
          bus,
        });
      if (bass === 'funk' && [0, 3, 6, 10, 11, 14].includes(st))
        a.tone({
          freq: midi(ch.root - 12 + (st === 10 ? 12 : st === 14 ? 7 : 0)),
          t: tt,
          dur: d * 1.1,
          wave: 'triangle',
          vol: 0.32,
          bus,
        });
      if (bass === 'long' && st % 8 === 0)
        a.tone({ freq: midi(ch.root - 12), t: tt, dur: d * 7, wave: 'triangle', vol: 0.26, bus });
      // arpeggio
      if (arp === 'up' && st % 2 === 0)
        a.tone({
          freq: midi(ch.notes[(st / 2) % ch.notes.length] + 12),
          t: tt,
          dur: d * 0.9,
          wave: a.pulse12,
          vol: 0.04,
          bus,
        });
      if (arp === 'fast')
        a.tone({
          freq: midi(ch.notes[st % ch.notes.length] + 12),
          t: tt,
          dur: d * 0.8,
          wave: a.pulse12,
          vol: 0.03,
          bus,
        });
      if (arp === 'stab' && (st === 4 || st === 12))
        for (const n of ch.notes)
          a.tone({ freq: midi(n), t: tt, dur: d * 1.5, wave: a.pulse12, vol: 0.022, bus });
      // melody (optionally only from a later loop on, so the track builds up)
      const mel = s >= melodyFrom * 16 ? melody[bar % melody.length][st] : 0;
      if (mel)
        a.tone({
          freq: midi(mel),
          t: tt,
          dur: d * 1.7,
          wave: lead === 'square' ? 'square' : a.pulse25,
          vol: lead === 'square' ? 0.045 : 0.075,
          bus,
          vibrato: true,
        });
      // drums
      if (drums === 'rock') {
        if (st % 8 === 0) a.kick(t, 0.5);
        if (st % 8 === 4) a.noise({ t, dur: 0.08, vol: 0.12, hp: 1800, bus });
        if (st % 2 === 1) a.noise({ t: tt, dur: 0.025, vol: 0.045, hp: 7000, bus });
      } else if (drums === 'four') {
        if (st % 4 === 0) a.kick(t, 0.5);
        if (st % 4 === 2) a.noise({ t, dur: 0.03, vol: 0.06, hp: 8000, bus });
        if (st % 8 === 4) a.noise({ t, dur: 0.07, vol: 0.09, hp: 2000, bus });
      } else if (drums === 'shuffle') {
        if (st % 8 === 0) a.kick(t, 0.45);
        if (st % 8 === 4) a.noise({ t, dur: 0.07, vol: 0.1, hp: 2200, bus });
        if (st % 2 === 0) a.noise({ t, dur: 0.02, vol: 0.04, hp: 7000, bus });
        if (st % 4 === 3) a.noise({ t: tt, dur: 0.02, vol: 0.035, hp: 7000, bus });
      } else if (drums === 'soft') {
        if (st === 0) a.kick(t, 0.3);
        if (st % 4 === 2) a.noise({ t, dur: 0.02, vol: 0.025, hp: 9000, bus });
      }
    },
  };
}

const sunny = band({
  bpm: 126,
  chords: [C(41, 57, 60, 65), C(48, 55, 60, 64), C(50, 57, 62, 65), C(46, 58, 62, 65)], // F C Dm Bb
  melody: [
    [77, 0, 77, 0, 81, 0, 79, 77, 0, 0, 74, 0, 72, 0, 0, 0],
    [76, 0, 76, 0, 79, 0, 77, 76, 0, 0, 72, 0, 0, 0, 0, 0],
    [74, 0, 77, 0, 81, 0, 84, 0, 81, 0, 77, 0, 74, 0, 77, 0],
    [74, 0, 72, 0, 70, 0, 72, 0, 74, 0, 0, 0, 0, 0, 0, 0],
  ],
  bass: 'pump',
  drums: 'four',
  arp: 'up',
  melodyFrom: 4,
});

const groove = band({
  bpm: 104,
  chords: [C(50, 60, 65, 69), C(43, 59, 62, 65), C(48, 59, 64, 67), C(45, 60, 64, 67)], // Dm7 G7 Cmaj7 Am7
  melody: [
    [0, 0, 74, 0, 0, 77, 0, 74, 0, 72, 0, 0, 69, 0, 0, 0],
    [0, 0, 71, 0, 74, 0, 0, 77, 0, 0, 79, 0, 77, 0, 0, 0],
    [76, 0, 0, 74, 0, 72, 0, 0, 71, 0, 72, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 72, 0, 74, 0, 76, 0, 79, 0, 76, 0, 74, 0],
  ],
  bass: 'funk',
  drums: 'shuffle',
  arp: 'stab',
  swing: 0.3,
  melodyFrom: 2,
});

const chase = band({
  bpm: 146,
  chords: [C(40, 55, 59, 64), C(36, 55, 60, 64), C(38, 57, 62, 66), C(35, 54, 59, 63)], // Em C D B
  melody: [
    [76, 0, 79, 0, 83, 0, 79, 0, 76, 0, 79, 0, 83, 0, 84, 0],
    [84, 0, 83, 0, 79, 0, 76, 0, 72, 0, 76, 0, 79, 0, 0, 0],
    [78, 0, 81, 0, 86, 0, 81, 0, 78, 0, 81, 0, 86, 0, 88, 0],
    [87, 0, 86, 0, 83, 0, 78, 0, 75, 0, 0, 0, 71, 0, 75, 0],
  ],
  bass: 'pump',
  drums: 'rock',
  arp: 'fast',
  lead: 'square',
  melodyFrom: 2,
});

const dreamy = band({
  bpm: 84,
  chords: [
    C(41, 57, 60, 64, 67),
    C(40, 55, 59, 62, 67),
    C(38, 57, 60, 65, 69),
    C(36, 55, 59, 64, 67),
  ], // Fmaj7 Em7 Dm9 Cmaj7
  melody: [
    [0, 0, 0, 0, 81, 0, 0, 0, 79, 0, 0, 0, 76, 0, 0, 0],
    [0, 0, 0, 0, 74, 0, 0, 0, 76, 0, 79, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 77, 0, 0, 0, 76, 0, 0, 0, 74, 0, 72, 0],
    [0, 0, 0, 0, 71, 0, 0, 0, 72, 0, 0, 0, 0, 0, 0, 0],
  ],
  bass: 'long',
  drums: 'soft',
  arp: 'fast',
  melodyFrom: 4,
});

const boogie = band({
  bpm: 132,
  chords: [
    C(43, 59, 62, 65),
    C(43, 59, 62, 65),
    C(48, 60, 64, 70),
    C(43, 59, 62, 65),
    C(50, 62, 66, 72),
    C(48, 60, 64, 70),
    C(43, 59, 62, 65),
    C(50, 62, 66, 72),
  ], // G7 G7 C7 G7 D7 C7 G7 D7
  melody: [
    [79, 0, 0, 82, 0, 83, 0, 0, 86, 0, 0, 0, 83, 0, 79, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    [84, 0, 0, 87, 0, 88, 0, 0, 91, 0, 0, 0, 88, 0, 84, 0],
    [83, 0, 79, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    [86, 0, 0, 0, 84, 0, 0, 0, 81, 0, 0, 0, 78, 0, 0, 0],
    [84, 0, 0, 0, 82, 0, 0, 0, 79, 0, 0, 0, 76, 0, 0, 0],
    [79, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    [74, 0, 78, 0, 81, 0, 84, 0, 86, 0, 0, 0, 0, 0, 0, 0],
  ],
  bass: 'walk',
  drums: 'shuffle',
  arp: 'stab',
  swing: 0.33,
  melodyFrom: 8,
});

// two more calm background variants (for answering/guessing)
const ponder = band({
  bpm: 96,
  chords: [C(45, 57, 60, 64), C(41, 57, 60, 65), C(43, 55, 59, 62), C(40, 56, 59, 64)], // Am F G E
  melody: [[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
  bass: 'long',
  drums: 'soft',
  arp: 'up',
});
const tiptoe = band({
  bpm: 108,
  chords: [C(48, 60, 64, 67), C(45, 57, 60, 64), C(50, 57, 62, 65), C(43, 55, 59, 62)], // C Am Dm G
  melody: [
    [0, 0, 72, 0, 0, 0, 74, 0, 0, 0, 76, 0, 0, 0, 0, 0],
    [0, 0, 72, 0, 0, 0, 69, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 74, 0, 0, 0, 77, 0, 0, 0, 74, 0, 0, 0, 0, 0],
    [0, 0, 71, 0, 0, 0, 0, 0, 74, 0, 0, 0, 0, 0, 0, 0],
  ],
  bass: 'walk',
  drums: 'soft',
  arp: 'stab',
  lead: 'square',
  melodyFrom: 4,
});

// ------------------------------------------------- boom bap (Reimschlacht)
// Hip-hop beats at a fixed tempo (the game times its lines to whole bars): a dusty kick/snare
// pattern with swung hats, a bass that follows the kick and a looped two-bar "sample".
interface BeatOptions {
  bpm: number;
  chords: Chord[];
  /** a looped figure per bar (16 steps, 0 = rest) */
  sample: number[][];
  /** kick steps in a bar */
  kicks?: number[];
  swing?: number;
}

function boomBap({ bpm, chords, sample, kicks = [0, 7, 10], swing = 0.22 }: BeatOptions): Song {
  return {
    bpm: () => bpm,
    step(a, s, t, i, d) {
      const bar = Math.floor(s / 16);
      const st = s % 16;
      const ch = chords[bar % chords.length];
      const bus = a.musicBus;
      const tt = t + (st % 2 ? d * swing : 0);
      if (kicks.includes(st)) {
        a.kick(t, 0.6);
        a.tone({
          freq: midi(ch.root - 12),
          t,
          dur: d * (st === 0 ? 3.5 : 1.8),
          wave: 'triangle',
          vol: 0.36,
          bus,
        });
      }
      // snare on 2 and 4: noise burst plus a short body
      if (st === 4 || st === 12) {
        a.noise({ t, dur: 0.14, vol: 0.17, hp: 1400, bus });
        a.tone({ freq: 190, slide: 140, t, dur: 0.06, vol: 0.12, wave: 'triangle', bus });
      }
      if (st % 2 === 0 || st === 15)
        a.noise({ t: tt, dur: 0.02, vol: st % 4 === 2 ? 0.06 : 0.035, hp: 8000, bus });
      if (st === 0)
        for (const n of ch.notes)
          a.tone({ freq: midi(n), t, dur: d * 6, wave: a.pulse12, vol: 0.02, bus });
      const n = sample[bar % sample.length][st];
      if (n) a.tone({ freq: midi(n), t: tt, dur: d * 1.6, wave: a.pulse25, vol: 0.05, bus });
    },
  };
}

const beatDusty = boomBap({
  bpm: 90,
  chords: [C(45, 57, 60, 64), C(41, 57, 60, 65), C(43, 55, 59, 62), C(40, 55, 59, 64)], // Am F G Em
  sample: [
    [76, 0, 0, 72, 0, 0, 69, 0, 0, 0, 72, 0, 0, 0, 0, 0],
    [77, 0, 0, 72, 0, 0, 69, 0, 0, 0, 0, 0, 65, 0, 0, 0],
    [74, 0, 0, 71, 0, 0, 67, 0, 0, 0, 71, 0, 0, 0, 0, 0],
    [71, 0, 0, 67, 0, 0, 64, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  ],
});

const beatStreet = boomBap({
  bpm: 90,
  chords: [C(38, 57, 62, 65), C(46, 58, 62, 65), C(36, 55, 60, 64), C(45, 57, 61, 64)], // Dm Bb C A
  sample: [
    [0, 0, 74, 0, 77, 0, 0, 0, 81, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 74, 0, 77, 0, 0, 0, 82, 0, 81, 0, 0, 0, 0, 0],
    [0, 0, 72, 0, 76, 0, 0, 0, 79, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 73, 0, 76, 0, 0, 0, 81, 0, 0, 0, 76, 0, 0, 0],
  ],
  kicks: [0, 3, 8, 10],
  swing: 0.28,
});

/**
 * Playlists: playMusic(name) shuffles through the tracks and switches every `bars` bars.
 * menu = lobby rotation, thinking = calm background while players answer.
 */
export interface Playlist {
  tracks: string[];
  /** bars per track */
  bars: number;
}

export const PLAYLISTS: Record<string, Playlist> = {
  menu: { tracks: ['lobby', 'sunny', 'groove', 'chase', 'dreamy', 'boogie'], bars: 40 },
  thinking: { tracks: ['think', 'ponder', 'tiptoe'], bars: 24 },
};

export const SONGS: Record<string, Song> = {
  casino,
  sunny,
  groove,
  chase,
  dreamy,
  boogie,
  ponder,
  tiptoe,
  lobby: lobbyLike(116, LOBBY_MELODY),
  victory: lobbyLike(138, LOBBY_MELODY.slice(4).concat(LOBBY_MELODY.slice(0, 4)), 2),
  tension,
  think: thinking,
  beatDusty,
  beatStreet,
};

// ---------------------------------------------------------------- engine

const MUSIC_VOL = 0.55;
/** speech of the AI moderator (straight to the speakers, not through the master bus) */
const VOICE_VOL = 1;
const SFX_VOL = 0.9;

export interface ToneOptions {
  freq: number;
  /** start (AudioContext time), default now */
  t?: number;
  dur: number;
  wave?: Wave;
  vol?: number;
  /** glide to this frequency */
  slide?: number | null;
  bus?: AudioNode | null;
  vibrato?: boolean;
}

export interface NoiseOptions {
  t?: number;
  dur?: number;
  vol?: number;
  hp?: number;
  lp?: number | null;
  bus?: AudioNode | null;
}

/** The music that is playing: a song, or a playlist moving through its tracks. */
interface Music {
  name: string;
  song: Song | null;
  list: Playlist | null;
  queue: string[];
  track?: string;
  step: number;
  next: number;
  timer?: ReturnType<typeof setInterval>;
}

export class Chip {
  ctx: AudioContext | null = null;
  // the nodes below exist once unlock() created the context (every method checks ctx first)
  master!: GainNode;
  musicBus!: GainNode;
  sfxBus!: GainNode;
  pulse25!: PeriodicWave;
  pulse12!: PeriodicWave;
  noiseBuf!: AudioBuffer;
  sfxMuted: boolean;
  musicMuted: boolean;
  /** music volume, 0..1 (scales MUSIC_VOL; the mute switch is separate so unmuting restores it) */
  musicLevel: number;
  music: Music | null = null;
  /** called whenever the playing track changes (or the music stops) */
  private trackListeners = new Set<() => void>();
  /** called whenever the music volume or its mute switch changes */
  private volumeListeners = new Set<() => void>();
  /**
   * Music a game plays itself (Song Quiz clips): shown as the track instead of the chiptune one –
   * a key for trackName(), never the real song title (that would spoil the answer).
   */
  externalTrack: string | null = null;
  /** the music to play as soon as audio is unlocked */
  wanted: string | null = null;
  intensity = 0;
  lastPop = 0;

  constructor() {
    // sound effects and music can be muted separately (old single setting = both)
    const legacy = localStorage.getItem('pp_muted');
    this.sfxMuted = (localStorage.getItem('pp_muted_sfx') ?? legacy) === '1';
    this.musicMuted = (localStorage.getItem('pp_muted_music') ?? legacy) === '1';
    const level = Number(localStorage.getItem('pp_music_vol') ?? 1);
    this.musicLevel = Number.isFinite(level) ? Math.max(0, Math.min(1, level)) : 1;
  }

  /** Target gain of the music bus, respecting the mute setting and the volume. */
  get musicVol() {
    return this.musicMuted ? 0 : MUSIC_VOL * this.musicLevel;
  }

  /** Name (SONGS key) of the track that is playing right now, or null. */
  get currentTrack(): string | null {
    if (this.externalTrack) return this.externalTrack;
    const m = this.music;
    if (!m) return null;
    return m.track ?? m.name;
  }

  /** Subscribes to track changes; returns the unsubscribe function. */
  onTrackChange(fn: () => void) {
    this.trackListeners.add(fn);
    return () => {
      this.trackListeners.delete(fn);
    };
  }

  private emitTrack() {
    for (const fn of this.trackListeners) fn();
  }

  /** A game plays its own music (null: it stopped) – see externalTrack. */
  setExternalTrack(key: string | null) {
    if (this.externalTrack === key) return;
    this.externalTrack = key;
    this.emitTrack();
  }

  /** Volume of music a game plays itself (0..1): follows the music slider and mute switch. */
  get externalVol() {
    return this.musicMuted ? 0 : this.musicLevel;
  }

  /** Subscribes to music volume / mute changes; returns the unsubscribe function. */
  onVolumeChange(fn: () => void) {
    this.volumeListeners.add(fn);
    return () => {
      this.volumeListeners.delete(fn);
    };
  }

  get ready() {
    return !!this.ctx && this.ctx.state === 'running';
  }

  /** Must be called from a user gesture. */
  unlock() {
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      const c = this.ctx;
      this.master = c.createGain();
      this.master.gain.value = 0.6;
      const comp = c.createDynamicsCompressor();
      // a gentle lowpass keeps the square waves from being harsh
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 9000;
      this.master.connect(lp).connect(comp).connect(c.destination);
      this.musicBus = c.createGain();
      this.musicBus.gain.value = this.musicVol;
      this.musicBus.connect(this.master);
      this.sfxBus = c.createGain();
      this.sfxBus.gain.value = this.sfxMuted ? 0 : SFX_VOL;
      this.sfxBus.connect(this.master);
      this.pulse25 = this.makePulse(0.25);
      this.pulse12 = this.makePulse(0.125);
      const len = c.sampleRate;
      this.noiseBuf = c.createBuffer(1, len, c.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    if (this.wanted && !this.music) this.playMusic(this.wanted);
  }

  /** Mutes the sound effects (blips, dings, fanfares …). */
  setSfxMuted(m: boolean) {
    this.sfxMuted = m;
    localStorage.setItem('pp_muted_sfx', m ? '1' : '0');
    if (this.ctx) this.sfxBus.gain.setTargetAtTime(m ? 0 : SFX_VOL, this.ctx.currentTime, 0.05);
  }

  /** Mutes the music (the chiptune tracks and the clips of Song Quiz – see externalVol). */
  setMusicMuted(m: boolean) {
    this.musicMuted = m;
    localStorage.setItem('pp_muted_music', m ? '1' : '0');
    this.applyMusicVol();
  }

  /** Sets the music volume (0..1) and remembers it. */
  setMusicLevel(v: number) {
    this.musicLevel = Math.max(0, Math.min(1, v));
    localStorage.setItem('pp_music_vol', String(this.musicLevel));
    this.applyMusicVol();
  }

  private applyMusicVol() {
    for (const fn of this.volumeListeners) fn();
    if (!this.ctx) return;
    this.musicBus.gain.cancelScheduledValues(this.ctx.currentTime);
    this.musicBus.gain.setTargetAtTime(this.musicVol, this.ctx.currentTime, 0.05);
  }

  makePulse(duty: number): PeriodicWave {
    const n = 48;
    const real = new Float32Array(n);
    const imag = new Float32Array(n);
    for (let k = 1; k < n; k++) real[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty);
    return this.ctx!.createPeriodicWave(real, imag);
  }

  tone({
    freq,
    t,
    dur,
    wave = 'square',
    vol = 0.2,
    slide = null,
    bus = null,
    vibrato = false,
  }: ToneOptions) {
    const c = this.ctx;
    if (!c) return;
    t = t ?? c.currentTime;
    const o = c.createOscillator();
    const g = c.createGain();
    if (wave instanceof PeriodicWave) o.setPeriodicWave(wave);
    else o.type = wave;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    if (vibrato && dur > 0.15) {
      const lfo = c.createOscillator();
      const lg = c.createGain();
      lfo.frequency.value = 6;
      lg.gain.value = freq * 0.012;
      lfo.connect(lg).connect(o.frequency);
      lfo.start(t + 0.08);
      lfo.stop(t + dur + 0.05);
    }
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.004);
    g.gain.setValueAtTime(vol, t + dur * 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(bus || this.sfxBus);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  noise({ t, dur = 0.05, vol = 0.1, hp = 5000, lp = null, bus = null }: NoiseOptions) {
    const c = this.ctx;
    if (!c) return;
    t = t ?? c.currentTime;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = c.createBiquadFilter();
    f.type = lp ? 'lowpass' : 'highpass';
    f.frequency.value = lp || hp;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src
      .connect(f)
      .connect(g)
      .connect(bus || this.sfxBus);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  kick(t: number, vol = 0.5) {
    this.tone({ freq: 150, slide: 40, t, dur: 0.12, wave: 'triangle', vol, bus: this.musicBus });
  }

  // ------------------------------------------------------------- music

  /** Plays a song or a playlist (PLAYLISTS: shuffled tracks that change every few bars). */
  playMusic(name: string) {
    this.wanted = name;
    if (!this.ctx) return;
    if (this.music?.name === name) return;
    this.stopMusic(true);
    const list = PLAYLISTS[name];
    const song = list ? null : SONGS[name];
    if (!list && !song) return;
    this.musicBus.gain.cancelScheduledValues(this.ctx.currentTime);
    this.musicBus.gain.setValueAtTime(this.musicVol, this.ctx.currentTime);
    const m: Music = { name, song, list, queue: [], step: 0, next: this.ctx.currentTime + 0.06 };
    if (list) this.nextTrack(m);
    m.timer = setInterval(() => this.schedule(m), 25);
    this.music = m;
    this.emitTrack();
  }

  /** Next track of a playlist: a shuffled round through all tracks, never the same one twice in a row. */
  nextTrack(m: Music) {
    if (!m.list) return;
    if (!m.queue.length) {
      m.queue = [...m.list.tracks].sort(() => Math.random() - 0.5);
      if (m.queue[0] === m.track && m.queue.length > 1) m.queue.push(m.queue.shift()!);
    }
    m.track = m.queue.shift()!;
    m.song = SONGS[m.track];
    m.step = 0;
  }

  schedule(m: Music) {
    const c = this.ctx;
    if (this.music !== m || !c) return;
    while (m.next < c.currentTime + 0.12) {
      if (m.list && m.step >= m.list.bars * 16) {
        // a short breath between two tracks
        m.next += 0.35;
        this.nextTrack(m);
        this.emitTrack();
      }
      const song = m.song!;
      const d = 60 / song.bpm(this.intensity) / 4;
      song.step(this, m.step, m.next, this.intensity, d);
      m.next += d;
      m.step++;
    }
  }

  stopMusic(keepWanted = false) {
    if (!keepWanted) this.wanted = null;
    if (!this.music) return;
    clearInterval(this.music.timer);
    this.music = null;
    this.emitTrack();
  }

  fadeOutMusic(sec = 0.6) {
    const c = this.ctx;
    if (!this.music || !c) return;
    const m = this.music;
    const t = c.currentTime;
    this.musicBus.gain.setTargetAtTime(0.0001, t, sec / 4);
    setTimeout(() => {
      if (this.music === m) this.stopMusic();
      this.musicBus.gain.cancelScheduledValues(c.currentTime);
      this.musicBus.gain.setValueAtTime(this.musicVol, c.currentTime);
    }, sec * 1000);
    this.wanted = null;
  }

  /** Turns the music down while somebody talks (the AI moderator) – and back up. */
  duck(on: boolean, level = 0.25) {
    const c = this.ctx;
    if (!c || !this.music) return;
    this.musicBus.gain.cancelScheduledValues(c.currentTime);
    this.musicBus.gain.setTargetAtTime(
      on ? this.musicVol * level : this.musicVol,
      c.currentTime,
      0.15,
    );
  }

  /** Plays speech (MP3 or WAV of the AI moderator) past the chiptune filter; the music ducks. Resolves when done. */
  async playVoice(mp3: ArrayBuffer, duck = 0.25): Promise<void> {
    const c = this.ctx;
    if (!c || c.state !== 'running') {
      // audio not unlocked yet: try a plain <audio> (may be blocked by autoplay rules)
      const el = new Audio(
        URL.createObjectURL(
          new Blob([mp3], {
            type: new TextDecoder().decode(mp3.slice(0, 4)) === 'RIFF' ? 'audio/wav' : 'audio/mpeg',
          }),
        ),
      );
      await new Promise<void>((res) => {
        el.onended = () => res();
        el.onerror = () => res();
        el.play().catch(() => res());
      });
      URL.revokeObjectURL(el.src);
      return;
    }
    const buf = await c.decodeAudioData(mp3);
    const src = c.createBufferSource();
    src.buffer = buf;
    const g = c.createGain();
    g.gain.value = VOICE_VOL;
    src.connect(g).connect(c.destination);
    this.duck(true, duck);
    try {
      await new Promise<void>((res) => {
        src.onended = () => res();
        src.start();
      });
    } finally {
      this.duck(false);
    }
  }

  setIntensity(x: number) {
    this.intensity = Math.max(0, Math.min(1, x));
  }

  // ---------------------------------------------------------------- sfx

  seq(
    notes: number[],
    {
      step = 0.07,
      wave = 'square',
      vol = 0.15,
      dur = null,
    }: { step?: number; wave?: OscillatorType | 'pulse'; vol?: number; dur?: number | null } = {},
  ) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + 0.01;
    notes.forEach(
      (n, i) =>
        n &&
        this.tone({
          freq: midi(n),
          t: t0 + i * step,
          dur: dur || step * 1.2,
          wave: wave === 'pulse' ? this.pulse25 : wave,
          vol,
        }),
    );
  }

  blip() {
    this.seq([84], { step: 0.05, vol: 0.08 });
  }
  click() {
    this.seq([79], { step: 0.03, vol: 0.06 });
  }
  join() {
    this.seq([72, 76, 79, 84], { step: 0.06, wave: 'pulse', vol: 0.14 });
  }
  submit() {
    if (this.ctx) this.tone({ freq: 660, slide: 1320, dur: 0.1, vol: 0.1, wave: this.pulse25 });
  }
  tick(urgent = false) {
    if (this.ctx)
      this.tone({
        freq: urgent ? 1760 : 1320,
        dur: 0.035,
        vol: urgent ? 0.09 : 0.05,
        wave: 'square',
      });
  }
  ding() {
    this.seq([88, 93], { step: 0.09, wave: 'pulse', vol: 0.14, dur: 0.4 });
  }
  coin() {
    this.seq([83, 88], { step: 0.07, vol: 0.12, dur: 0.25 });
  }
  achievement() {
    this.seq([72, 76, 79, 84, 88, 91, 96], { step: 0.045, wave: 'pulse', vol: 0.11 });
  }

  pop() {
    const now = performance.now();
    if (!this.ctx || now - this.lastPop < 70) return;
    this.lastPop = now;
    this.tone({
      freq: 900 + Math.random() * 600,
      slide: 1800 + Math.random() * 400,
      dur: 0.06,
      vol: 0.035,
      wave: this.pulse12,
    });
  }

  buzzer() {
    if (!this.ctx) return;
    this.tone({ freq: 98, dur: 0.6, vol: 0.18, wave: 'sawtooth' });
    this.tone({ freq: 104, dur: 0.6, vol: 0.12, wave: 'square' });
  }

  drumroll(sec = 1.6) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    for (let x = 0; x < sec; x += 0.045)
      this.noise({ t: t0 + x, dur: 0.04, vol: 0.04 + 0.14 * (x / sec), hp: 900 });
    this.noise({ t: t0 + sec, dur: 0.7, vol: 0.22, hp: 4000 });
    this.kick(t0 + sec, 0.7);
  }

  fanfare() {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + 0.02;
    const notes = [
      [67, 0],
      [67, 0.12],
      [67, 0.24],
      [72, 0.36],
      [0, 0],
      [76, 0.72],
      [79, 0.96],
    ];
    for (const [n, at] of notes)
      if (n) this.tone({ freq: midi(n), t: t0 + at, dur: 0.22, wave: this.pulse25, vol: 0.15 });
    for (const n of [72, 76, 79, 84])
      this.tone({
        freq: midi(n),
        t: t0 + 1.2,
        dur: 1.4,
        wave: n === 84 ? this.pulse25 : 'square',
        vol: 0.07,
        vibrato: true,
      });
    this.tone({ freq: midi(48), t: t0 + 1.2, dur: 1.4, wave: 'triangle', vol: 0.35 });
    this.noise({ t: t0 + 1.2, dur: 1, vol: 0.15, hp: 5000 });
  }

  sad() {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + 0.02;
    [67, 66, 65].forEach((n, i) =>
      this.tone({ freq: midi(n), t: t0 + i * 0.42, dur: 0.38, wave: this.pulse25, vol: 0.12 }),
    );
    this.tone({
      freq: midi(64),
      slide: midi(62),
      t: t0 + 1.26,
      dur: 1.1,
      wave: this.pulse25,
      vol: 0.12,
      vibrato: true,
    });
  }

  chips(n = 3) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    for (let i = 0; i < n; i++) {
      const t = t0 + i * 0.045 + Math.random() * 0.02;
      this.tone({ freq: 2400 + Math.random() * 900, t, dur: 0.03, vol: 0.05, wave: 'square' });
      this.noise({ t, dur: 0.03, vol: 0.06, hp: 5000 });
    }
  }

  /**
   * "Cashing in": coins pouring onto a pile of coins. The bigger the win (in big blinds), the
   * longer it pours (0.7 … 4.5 s); it starts thin, gets dense, trickles out and ends with a ka-ching.
   */
  cashIn(amount: number, unit = 1): number {
    if (!this.ctx) return 0;
    const sec = Math.max(
      0.7,
      Math.min(4.5, 0.6 + Math.log2(Math.max(1, amount / Math.max(1, unit))) * 0.45),
    );
    const t0 = this.ctx.currentTime + 0.02;
    let t = 0;
    while (t < sec) {
      const p = t / sec;
      // density: ramps up quickly, stays, then trickles out
      const gap =
        0.018 +
        0.09 * (p < 0.15 ? 1 - p / 0.15 : p > 0.8 ? (p - 0.8) / 0.2 : 0) +
        Math.random() * 0.025;
      const at = t0 + t;
      const pitch = 2000 + Math.random() * 1600 - p * 400;
      // a coin: short bright ping + metallic click, sometimes a second bounce
      this.tone({
        freq: pitch,
        t: at,
        dur: 0.045,
        vol: 0.035 + Math.random() * 0.02,
        wave: 'square',
      });
      this.tone({ freq: pitch * 1.5, t: at + 0.004, dur: 0.03, vol: 0.015, wave: 'triangle' });
      this.noise({ t: at, dur: 0.02, vol: 0.04, hp: 6000 });
      if (Math.random() < 0.35)
        this.tone({ freq: pitch * 0.94, t: at + 0.05, dur: 0.025, vol: 0.018, wave: 'square' });
      // the pile rustles underneath
      if (Math.random() < 0.3) this.noise({ t: at, dur: 0.06, vol: 0.025, hp: 3000, lp: 9000 });
      t += gap;
    }
    // ka-ching
    this.tone({ freq: midi(91), t: t0 + sec + 0.05, dur: 0.12, vol: 0.09, wave: this.pulse25 });
    this.tone({ freq: midi(96), t: t0 + sec + 0.14, dur: 0.45, vol: 0.09, wave: this.pulse25 });
    return sec;
  }

  knock() {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    [0, 0.12].forEach((d) =>
      this.tone({ freq: 180, slide: 90, t: t0 + d, dur: 0.07, vol: 0.3, wave: 'triangle' }),
    );
  }

  flip() {
    if (!this.ctx) return;
    this.noise({ dur: 0.12, vol: 0.1, hp: 3000 });
    this.seq([0, 0, 81, 86], { step: 0.05, wave: 'pulse', vol: 0.1 });
  }

  alarm() {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    for (let i = 0; i < 4; i++)
      this.tone({
        freq: i % 2 ? 660 : 880,
        t: t0 + i * 0.12,
        dur: 0.11,
        vol: 0.09,
        wave: 'square',
      });
  }

  whoosh() {
    if (!this.ctx) return;
    this.noise({ dur: 0.35, vol: 0.12, hp: 2500 });
  }
}

export const audio = new Chip();
