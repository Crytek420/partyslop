/**
 * Tiny procedural chiptune engine (WebAudio). No audio files – everything is synthesized
 * with pulse/triangle oscillators and noise, NES style.
 */
const midi = (m) => 440 * 2 ** ((m - 69) / 12);

// ----------------------------------------------------------------- songs
// Each song: bpm(intensity) and step(a, s, t, intensity, dur16) called per 16th note.

const LOBBY_CHORDS = [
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

function lobbyLike(bpm, melody, transpose = 0) {
  return {
    bpm: () => bpm,
    step(a, s, t, i, d) {
      const bar = Math.floor(s / 16);
      const st = s % 16;
      const ch = LOBBY_CHORDS[bar % 4];
      const tr = transpose;
      if (st % 4 === 0) a.tone({ freq: midi(ch.root - 12 + tr), t, dur: d * 2.5, wave: 'triangle', vol: 0.32, bus: a.musicBus });
      if (st % 4 === 2) a.tone({ freq: midi(ch.root + tr), t, dur: d * 1.5, wave: 'triangle', vol: 0.25, bus: a.musicBus });
      if (st % 2 === 0) a.tone({ freq: midi(ch.notes[(st / 2) % 3] + 12 + tr), t, dur: d * 0.9, wave: a.pulse12, vol: 0.045, bus: a.musicBus });
      const mel = melody[bar % melody.length][st];
      if (mel) a.tone({ freq: midi(mel + tr), t, dur: d * 1.8, wave: a.pulse25, vol: 0.08, bus: a.musicBus, vibrato: true });
      if (st % 8 === 0) a.kick(t, 0.5);
      if (st % 8 === 4) a.noise({ t, dur: 0.08, vol: 0.12, hp: 1800, bus: a.musicBus });
      if (st % 2 === 1) a.noise({ t, dur: 0.025, vol: 0.05, hp: 7000, bus: a.musicBus });
    },
  };
}

const TENSION_BARS = [
  { root: 45, notes: [57, 60, 64] }, // Am
  { root: 45, notes: [57, 60, 64] }, // Am
  { root: 41, notes: [53, 57, 60] }, // F
  { root: 40, notes: [52, 56, 59] }, // E
];

const tension = {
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
      a.tone({ freq: midi(ch.root + oct + tr), t, dur: d * 1.6, wave: 'triangle', vol: 0.34, bus: a.musicBus });
    }
    if (i >= 0.2 && st % 4 === 2) a.noise({ t, dur: 0.03, vol: 0.06, hp: 7000, bus: a.musicBus });
    if (i >= 0.4) {
      a.tone({ freq: midi(ch.notes[st % 3] + 12 + tr), t, dur: d * 0.8, wave: a.pulse12, vol: 0.035, bus: a.musicBus });
      if (st % 8 === 4) a.noise({ t, dur: 0.09, vol: 0.13, hp: 1500, bus: a.musicBus });
    }
    if (i >= 0.65) {
      if (st % 2 === 1) a.noise({ t, dur: 0.02, vol: 0.05, hp: 8000, bus: a.musicBus });
      if ([0, 3, 6, 10, 12].includes(st)) a.tone({ freq: midi(ch.notes[2] + 24 + tr), t, dur: d * 0.9, wave: a.pulse25, vol: 0.05, bus: a.musicBus });
    }
    if (i >= 0.85 && st % 4 === 0) {
      a.tone({ freq: midi((st % 8 === 0 ? 88 : 87) + tr), t, dur: d * 1.2, wave: 'square', vol: 0.035, bus: a.musicBus });
    }
  },
};

const thinking = {
  bpm: () => 100,
  step(a, s, t, i, d) {
    const st = s % 32;
    const notes = [69, 72, 76, 72, 71, 74, 77, 74];
    if (st % 4 === 0) a.tone({ freq: midi(notes[(st / 4) % 8] - 12), t, dur: d * 3, wave: a.pulse12, vol: 0.05, bus: a.musicBus });
    if (st % 8 === 0) a.tone({ freq: midi(45), t, dur: d * 6, wave: 'triangle', vol: 0.25, bus: a.musicBus });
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
const casino = {
  bpm: () => 92,
  step(a, s, t, i, d) {
    const bar = Math.floor(s / 16) % 4;
    const st = s % 16;
    const ch = CASINO_CHORDS[bar];
    if (st % 4 === 0) a.tone({ freq: midi(ch.walk[st / 4] - 12), t, dur: d * 3.2, wave: 'triangle', vol: 0.3, bus: a.musicBus });
    // swung stabs on the "and" of 2 and 4
    if (st === 6 || st === 14) for (const n of ch.notes) a.tone({ freq: midi(n), t: t + d * 0.33, dur: d * 1.2, wave: a.pulse12, vol: 0.025, bus: a.musicBus });
    if (st % 4 === 0) a.noise({ t, dur: 0.05, vol: 0.035, hp: 6000, bus: a.musicBus });
    if (st % 4 === 3) a.noise({ t: t + d * 0.33, dur: 0.03, vol: 0.025, hp: 8000, bus: a.musicBus });
    if (st === 4 || st === 12) a.noise({ t, dur: 0.12, vol: 0.05, hp: 2500, bus: a.musicBus });
    // lazy melody every other loop
    const mel = [[76, 0, 0, 74, 0, 0, 72, 0, 0, 0, 69, 0, 0, 0, 0, 0], [0, 0, 77, 0, 76, 0, 74, 0, 0, 0, 0, 0, 72, 0, 0, 0],
      [71, 0, 0, 72, 0, 0, 74, 0, 77, 0, 0, 0, 76, 0, 74, 0], [72, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]][bar][st];
    if (mel && Math.floor(s / 64) % 2 === 1) a.tone({ freq: midi(mel), t: t + (st % 2 ? d * 0.33 : 0), dur: d * 2.5, wave: a.pulse25, vol: 0.05, bus: a.musicBus, vibrato: true });
  },
};

export const SONGS = {
  casino,
  lobby: lobbyLike(116, LOBBY_MELODY),
  victory: lobbyLike(138, LOBBY_MELODY.slice(4).concat(LOBBY_MELODY.slice(0, 4)), 2),
  tension,
  thinking,
};

// ---------------------------------------------------------------- engine

const MUSIC_VOL = 0.55;
const SFX_VOL = 0.9;

class Chip {
  constructor() {
    this.ctx = null;
    // sound effects and music can be muted separately (old single setting = both)
    const legacy = localStorage.getItem('pp_muted');
    this.sfxMuted = (localStorage.getItem('pp_muted_sfx') ?? legacy) === '1';
    this.musicMuted = (localStorage.getItem('pp_muted_music') ?? legacy) === '1';
    this.music = null;
    this.wanted = null;
    this.intensity = 0;
    this.lastPop = 0;
  }

  /** Target gain of the music bus, respecting the mute setting. */
  get musicVol() {
    return this.musicMuted ? 0 : MUSIC_VOL;
  }

  get ready() {
    return !!this.ctx && this.ctx.state === 'running';
  }

  /** Must be called from a user gesture. */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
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
  setSfxMuted(m) {
    this.sfxMuted = m;
    localStorage.setItem('pp_muted_sfx', m ? '1' : '0');
    if (this.sfxBus) this.sfxBus.gain.setTargetAtTime(m ? 0 : SFX_VOL, this.ctx.currentTime, 0.05);
  }

  /** Mutes the background music (the chiptune tracks; Song Quiz clips are game content and keep playing). */
  setMusicMuted(m) {
    this.musicMuted = m;
    localStorage.setItem('pp_muted_music', m ? '1' : '0');
    if (this.musicBus) {
      this.musicBus.gain.cancelScheduledValues(this.ctx.currentTime);
      this.musicBus.gain.setTargetAtTime(this.musicVol, this.ctx.currentTime, 0.05);
    }
  }

  makePulse(duty) {
    const n = 48;
    const real = new Float32Array(n);
    const imag = new Float32Array(n);
    for (let k = 1; k < n; k++) real[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty);
    return this.ctx.createPeriodicWave(real, imag);
  }

  tone({ freq, t, dur, wave = 'square', vol = 0.2, slide = null, bus = null, vibrato = false }) {
    const c = this.ctx;
    if (!c) return;
    t = t ?? c.currentTime;
    const o = c.createOscillator();
    const g = c.createGain();
    if (typeof wave === 'string') o.type = wave;
    else o.setPeriodicWave(wave);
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

  noise({ t, dur = 0.05, vol = 0.1, hp = 5000, lp = null, bus = null }) {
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
    src.connect(f).connect(g).connect(bus || this.sfxBus);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  kick(t, vol = 0.5) {
    this.tone({ freq: 150, slide: 40, t, dur: 0.12, wave: 'triangle', vol, bus: this.musicBus });
  }

  // ------------------------------------------------------------- music

  playMusic(name) {
    this.wanted = name;
    if (!this.ctx) return;
    if (this.music?.name === name) return;
    this.stopMusic(true);
    const song = SONGS[name];
    if (!song) return;
    this.musicBus.gain.cancelScheduledValues(this.ctx.currentTime);
    this.musicBus.gain.setValueAtTime(this.musicVol, this.ctx.currentTime);
    const m = { name, song, step: 0, next: this.ctx.currentTime + 0.06 };
    m.timer = setInterval(() => this.schedule(m), 25);
    this.music = m;
  }

  schedule(m) {
    const c = this.ctx;
    if (this.music !== m) return;
    while (m.next < c.currentTime + 0.12) {
      const d = 60 / m.song.bpm(this.intensity) / 4;
      m.song.step(this, m.step, m.next, this.intensity, d);
      m.next += d;
      m.step++;
    }
  }

  stopMusic(keepWanted = false) {
    if (!keepWanted) this.wanted = null;
    if (this.music) clearInterval(this.music.timer);
    this.music = null;
  }

  fadeOutMusic(sec = 0.6) {
    if (!this.music || !this.ctx) return;
    const m = this.music;
    const t = this.ctx.currentTime;
    this.musicBus.gain.setTargetAtTime(0.0001, t, sec / 4);
    setTimeout(() => {
      if (this.music === m) this.stopMusic();
      this.musicBus.gain.cancelScheduledValues(this.ctx.currentTime);
      this.musicBus.gain.setValueAtTime(this.musicVol, this.ctx.currentTime);
    }, sec * 1000);
    this.wanted = null;
  }

  setIntensity(x) {
    this.intensity = Math.max(0, Math.min(1, x));
  }

  // ---------------------------------------------------------------- sfx

  seq(notes, { step = 0.07, wave = 'square', vol = 0.15, dur = null } = {}) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + 0.01;
    notes.forEach((n, i) => n && this.tone({ freq: midi(n), t: t0 + i * step, dur: dur || step * 1.2, wave: wave === 'pulse' ? this.pulse25 : wave, vol }));
  }

  blip() { this.seq([84], { step: 0.05, vol: 0.08 }); }
  click() { this.seq([79], { step: 0.03, vol: 0.06 }); }
  join() { this.seq([72, 76, 79, 84], { step: 0.06, wave: 'pulse', vol: 0.14 }); }
  submit() { if (this.ctx) this.tone({ freq: 660, slide: 1320, dur: 0.1, vol: 0.1, wave: this.pulse25 }); }
  tick(urgent = false) { if (this.ctx) this.tone({ freq: urgent ? 1760 : 1320, dur: 0.035, vol: urgent ? 0.09 : 0.05, wave: 'square' }); }
  ding() { this.seq([88, 93], { step: 0.09, wave: 'pulse', vol: 0.14, dur: 0.4 }); }
  coin() { this.seq([83, 88], { step: 0.07, vol: 0.12, dur: 0.25 }); }
  achievement() { this.seq([72, 76, 79, 84, 88, 91, 96], { step: 0.045, wave: 'pulse', vol: 0.11 }); }

  pop() {
    const now = performance.now();
    if (!this.ctx || now - this.lastPop < 70) return;
    this.lastPop = now;
    this.tone({ freq: 900 + Math.random() * 600, slide: 1800 + Math.random() * 400, dur: 0.06, vol: 0.035, wave: this.pulse12 });
  }

  buzzer() {
    if (!this.ctx) return;
    this.tone({ freq: 98, dur: 0.6, vol: 0.18, wave: 'sawtooth' });
    this.tone({ freq: 104, dur: 0.6, vol: 0.12, wave: 'square' });
  }

  drumroll(sec = 1.6) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    for (let x = 0; x < sec; x += 0.045) this.noise({ t: t0 + x, dur: 0.04, vol: 0.04 + 0.14 * (x / sec), hp: 900 });
    this.noise({ t: t0 + sec, dur: 0.7, vol: 0.22, hp: 4000 });
    this.kick(t0 + sec, 0.7);
  }

  fanfare() {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + 0.02;
    const notes = [[67, 0], [67, 0.12], [67, 0.24], [72, 0.36], [0, 0], [76, 0.72], [79, 0.96]];
    for (const [n, at] of notes) if (n) this.tone({ freq: midi(n), t: t0 + at, dur: 0.22, wave: this.pulse25, vol: 0.15 });
    for (const n of [72, 76, 79, 84]) this.tone({ freq: midi(n), t: t0 + 1.2, dur: 1.4, wave: n === 84 ? this.pulse25 : 'square', vol: 0.07, vibrato: true });
    this.tone({ freq: midi(48), t: t0 + 1.2, dur: 1.4, wave: 'triangle', vol: 0.35 });
    this.noise({ t: t0 + 1.2, dur: 1, vol: 0.15, hp: 5000 });
  }

  sad() {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + 0.02;
    [67, 66, 65].forEach((n, i) => this.tone({ freq: midi(n), t: t0 + i * 0.42, dur: 0.38, wave: this.pulse25, vol: 0.12 }));
    this.tone({ freq: midi(64), slide: midi(62), t: t0 + 1.26, dur: 1.1, wave: this.pulse25, vol: 0.12, vibrato: true });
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

  knock() {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    [0, 0.12].forEach((d) => this.tone({ freq: 180, slide: 90, t: t0 + d, dur: 0.07, vol: 0.3, wave: 'triangle' }));
  }

  flip() {
    if (!this.ctx) return;
    this.noise({ dur: 0.12, vol: 0.1, hp: 3000 });
    this.seq([0, 0, 81, 86], { step: 0.05, wave: 'pulse', vol: 0.1 });
  }

  alarm() {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    for (let i = 0; i < 4; i++) this.tone({ freq: i % 2 ? 660 : 880, t: t0 + i * 0.12, dur: 0.11, vol: 0.09, wave: 'square' });
  }

  whoosh() {
    if (!this.ctx) return;
    this.noise({ dur: 0.35, vol: 0.12, hp: 2500 });
  }
}

export const audio = new Chip();
