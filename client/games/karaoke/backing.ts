/**
 * The music of a karaoke turn on the TV:
 *  - an audio file, with the lead vocals turned down live (Web Audio, no preprocessing):
 *    vocals usually sit in the middle of the stereo image, so the middle signal (L+R) is lowered
 *    in the voice band while the bass (< 180 Hz), the highs and everything on the sides stay.
 *  - no file (demo songs): a chiptune version – the melody quietly as a guide plus a bass line.
 */
import { audio } from '/js/common/audio.js';
import { serverNow } from '/js/common/ws.js';
import { midiToHz } from '/shared/pitch.js';
import type { KLine, KSong } from '/shared/games/karaoke.js';

export class Backing {
  song: KSong;
  vocals: number;
  parts: KLine[][];
  el: HTMLAudioElement | null = null;
  out: GainNode | null = null;
  timer: ReturnType<typeof setTimeout> | undefined;
  started = false;
  /** autoplay was blocked: call retry() after a click */
  onBlocked: ((retry: () => void) => void) | null = null;

  constructor(song: KSong, parts: KLine[][], vocals: number) {
    this.song = song;
    this.parts = parts;
    this.vocals = Math.max(0, Math.min(1, vocals));
    if (song.audio) {
      const a = new Audio(song.audio);
      a.preload = 'auto';
      a.hidden = true;
      document.body.append(a);
      this.el = a;
    }
  }

  /** Builds the vocal reduction graph (needs the unlocked audio context). */
  connect() {
    const c = audio.ctx;
    if (!c || this.out || !this.el) return;
    const src = c.createMediaElementSource(this.el);
    const out = c.createGain();
    out.gain.value = 0.9;
    this.out = out;
    const v = this.vocals;
    if (v <= 0.01) {
      src.connect(out).connect(c.destination);
      return;
    }
    const split = c.createChannelSplitter(2);
    src.connect(split);
    // mid = (L + R) / 2, side = (L − R) / 2
    const mid = c.createGain();
    const side = c.createGain();
    const half = (from: number, to: GainNode, k: number) => {
      const g = c.createGain();
      g.gain.value = k;
      split.connect(g, from).connect(to);
    };
    half(0, mid, 0.5);
    half(1, mid, 0.5);
    half(0, side, 0.5);
    half(1, side, -0.5);
    // mid' = (1 − v) · mid + v · (bass + highs of mid)
    const midOut = c.createGain();
    const dry = c.createGain();
    dry.gain.value = 1 - v;
    mid.connect(dry).connect(midOut);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 180;
    const hp = c.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 6500;
    const keep = c.createGain();
    keep.gain.value = v;
    mid.connect(lp).connect(keep);
    mid.connect(hp).connect(keep);
    keep.connect(midOut);
    // L = mid' + side, R = mid' − side
    const merge = c.createChannelMerger(2);
    const negSide = c.createGain();
    negSide.gain.value = -1;
    midOut.connect(merge, 0, 0);
    midOut.connect(merge, 0, 1);
    side.connect(merge, 0, 0);
    side.connect(negSide).connect(merge, 0, 1);
    merge.connect(out).connect(c.destination);
  }

  /** Loads the file and seeks to the start (call during the "ready" screen). */
  async prepare() {
    const a = this.el;
    if (!a) return;
    if (a.readyState < 1)
      await new Promise((r) => {
        a.addEventListener('loadedmetadata', r, { once: true });
        a.addEventListener('error', r, { once: true });
      });
    try {
      a.currentTime = this.song.from / 1000;
    } catch {
      /* not seekable yet */
    }
  }

  /** Starts the music so that `song.from` plays at server time `startAt`. */
  async start(startAt: number) {
    audio.unlock();
    audio.stopMusic();
    const wait = startAt - serverNow();
    if (this.el) {
      await this.prepare();
      this.connect();
      const a = this.el;
      const go = () => {
        // late (slow loading): jump to where the song should be
        const late = serverNow() - startAt;
        if (late > 150) a.currentTime = (this.song.from + late) / 1000;
        a.play()
          .then(() => {
            this.started = true;
          })
          .catch((e) => {
            if ((e as Error)?.name === 'NotAllowedError')
              this.onBlocked?.(() => {
                audio.unlock();
                a.play().catch(() => {});
              });
          });
      };
      this.timer = setTimeout(go, Math.max(0, wait));
      return;
    }
    this.synth(startAt);
  }

  /** The chiptune version: guide melody (quieter with more "vocals off") and a bass. */
  synth(startAt: number) {
    const c = audio.ctx;
    if (!c) return;
    const out = c.createGain();
    out.gain.value = 1;
    out.connect(c.destination);
    this.out = out;
    const t0 = c.currentTime + Math.max(0, (startAt - serverNow()) / 1000);
    const at = (ms: number) => t0 + (ms - this.song.from) / 1000;
    const guide = 0.09 * (1 - this.vocals * 0.6);
    const notes = this.parts
      .flat()
      .flatMap((l) => l.n)
      .filter((n) => n.t >= this.song.from);
    const seen = new Set<number>();
    for (const n of notes) {
      const t = at(n.t);
      if (t < c.currentTime) continue;
      const dur = Math.max(0.08, n.d / 1000);
      audio.tone({
        freq: midiToHz(n.p + 12),
        t,
        dur,
        wave: 'triangle',
        vol: guide,
        bus: out,
        vibrato: dur > 0.4,
      });
      // one bass note per onset (duets: not twice)
      if (seen.has(n.t)) continue;
      seen.add(n.t);
      audio.tone({
        freq: midiToHz(36 + (((n.p % 12) + 12) % 12)),
        t,
        dur: Math.min(dur, 0.35),
        wave: audio.pulse25,
        vol: 0.07,
        bus: out,
      });
    }
    // a soft count-in on the lead-in
    const first = notes[0]?.t ?? this.song.from;
    for (let k = 1; k <= 4; k++) {
      const t = at(first - k * 500);
      if (t > c.currentTime) audio.noise({ t, dur: 0.04, vol: 0.06, hp: 6000, bus: out });
    }
    this.started = true;
  }

  /** Song ms right now: the audio position while the file plays, otherwise the server clock. */
  now(startAt: number): number {
    const a = this.el;
    if (a && this.started && !a.paused) return a.currentTime * 1000;
    return this.song.from + (serverNow() - startAt);
  }

  stop() {
    clearTimeout(this.timer);
    const c = audio.ctx;
    if (this.out && c) {
      this.out.gain.setTargetAtTime(0, c.currentTime, 0.15);
      const out = this.out;
      setTimeout(() => out.disconnect(), 800);
    }
    if (this.el) {
      const a = this.el;
      setTimeout(() => {
        a.pause();
        a.remove();
      }, 800);
    }
  }
}
