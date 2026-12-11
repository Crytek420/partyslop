/**
 * Plays a song clip on the host: either a downloaded file (<audio>) or a YouTube video via the
 * official IFrame API. The YouTube player is kept inside a covered box so the video title does
 * not spoil the answer. YouTube Premium works through the browser's own YouTube login.
 */
import type { SongSource } from '/shared/games/songs.js';

/** The few parts of the YouTube IFrame API we use. */
interface YTPlayer {
  playVideo(): void;
  pauseVideo(): void;
  setVolume(v: number): void;
  loadVideoById(o: { videoId: string; startSeconds: number }): void;
  getPlayerState(): number;
  destroy(): void;
}
interface YTApi {
  Player: new (
    el: HTMLElement,
    opts: {
      width: number;
      height: number;
      videoId: string;
      playerVars: Record<string, number>;
      events: { onReady: () => void; onStateChange: (e: { data: number }) => void };
    },
  ) => YTPlayer;
  PlayerState: { PLAYING: number };
}
type YTWindow = Window & { YT?: YTApi; onYouTubeIframeAPIReady?: () => void };

let ytReady: Promise<YTApi> | null = null;
function loadYouTubeApi(): Promise<YTApi> {
  if (ytReady) return ytReady;
  const w = window as YTWindow;
  ytReady = new Promise((resolve) => {
    if (w.YT?.Player) return resolve(w.YT);
    const prev = w.onYouTubeIframeAPIReady;
    w.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve(w.YT!);
    };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    document.head.append(s);
  });
  return ytReady;
}

export class SongPlayer {
  /** element that can host the (covered) YouTube iframe */
  box: HTMLElement;
  audio: HTMLAudioElement | null = null;
  yt: YTPlayer | null = null;
  ytVolume = 0;
  /** where the fade is (0..1) – the output is level × gain */
  level = 0;
  /** the music volume of the host (slider / mute switch) */
  gain = 1;
  fadeTimer: ReturnType<typeof setInterval> | undefined;
  /** autoplay was blocked: retry(…) plays after a click */
  onBlocked: ((retry: () => void) => void) | null = null;
  onStart: (() => void) | null = null;
  playing = false;
  /** counts play() calls (a newer one cancels an older one) */
  gen = 0;

  constructor(box: HTMLElement) {
    this.box = box;
  }

  async play(source: SongSource | null, startAt: number | null, duration: number | null = null) {
    this.stop(0);
    this.gen++;
    const gen = this.gen;
    this.onStart?.();
    this.box.classList.toggle('active', source?.type === 'youtube');
    if (!source) return;
    if (source.type === 'file') {
      const a = new Audio(source.url);
      this.audio = a;
      a.volume = 0;
      this.level = 0;
      a.preload = 'auto';
      // keep the element in the document: Chrome sometimes aborts play() of detached media
      a.hidden = true;
      document.body.append(a);
      await new Promise<unknown>((res) => {
        a.addEventListener('loadedmetadata', res, { once: true });
        a.addEventListener('error', res, { once: true });
      });
      if (this.audio !== a) return;
      const dur = a.duration || duration || 0;
      a.currentTime = startAt ?? (dur > 60 ? Math.min(Math.max(dur * 0.3, 20), 75) : 0);
      const playClip = () =>
        a.play().then(() => {
          this.playing = true;
          this.fade(1, 1200);
        });
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          await playClip();
          return;
        } catch (e) {
          if (gen !== this.gen || this.audio !== a) return;
          // only a real autoplay block needs a click; other errors (AbortError …) are retried
          if ((e as Error)?.name === 'NotAllowedError') break;
          await new Promise((r) => setTimeout(r, 300));
        }
      }
      if (gen === this.gen && this.audio === a) this.onBlocked?.(() => playClip().catch(() => {}));
      return;
    }
    const YT = await loadYouTubeApi();
    const start = startAt ?? 45;
    if (!this.yt) {
      const host = document.createElement('div');
      this.box.append(host);
      const yt = await new Promise<YTPlayer>((resolve) => {
        const p: YTPlayer = new YT.Player(host, {
          width: 320,
          height: 180,
          videoId: source.videoId,
          playerVars: {
            autoplay: 1,
            controls: 0,
            disablekb: 1,
            rel: 0,
            playsinline: 1,
            start: Math.floor(start),
            iv_load_policy: 3,
          },
          events: {
            onReady: () => resolve(p),
            onStateChange: (e) => {
              if (e.data === YT.PlayerState.PLAYING) this.playing = true;
            },
          },
        });
        this.yt = p;
      });
      yt.setVolume(0);
      yt.playVideo();
    } else {
      this.yt.setVolume(0);
      this.yt.loadVideoById({ videoId: source.videoId, startSeconds: Math.floor(start) });
    }
    this.ytVolume = 0;
    this.level = 0;
    this.fade(1, 1500);
    // autoplay can be blocked if the page never got a click
    setTimeout(() => {
      if (
        gen === this.gen &&
        this.yt &&
        this.yt.getPlayerState?.() !== YT.PlayerState.PLAYING &&
        !this.playing
      )
        this.onBlocked?.(() => this.yt?.playVideo());
    }, 3000);
  }

  /** Sets the fade level (0..1); what is heard is scaled by the music volume (gain). */
  setVolume(v: number) {
    this.level = Math.max(0, Math.min(1, v));
    this.output();
  }

  /** The host's music volume changed (0..1). */
  setGain(g: number) {
    this.gain = Math.max(0, Math.min(1, g));
    this.output();
  }

  private output() {
    const out = this.level * this.gain;
    if (this.audio) this.audio.volume = out;
    if (this.yt?.setVolume) {
      this.ytVolume = out;
      this.yt.setVolume(Math.round(out * 100));
    }
  }

  volume() {
    return this.level;
  }

  fade(to: number, ms: number): Promise<void> {
    clearInterval(this.fadeTimer);
    const from = this.volume();
    const t0 = performance.now();
    return new Promise((resolve) => {
      this.fadeTimer = setInterval(() => {
        const p = Math.min(1, (performance.now() - t0) / Math.max(1, ms));
        // loudness is perceived logarithmically: a linear fade-out seems to hold and then drop
        // off, a cubic one sinks evenly and glides gently into silence
        const k = to < from ? 1 - (1 - p) ** 3 : p;
        this.setVolume(from + (to - from) * k);
        if (p >= 1) {
          clearInterval(this.fadeTimer);
          resolve();
        }
      }, 30);
    });
  }

  stop(ms = 800) {
    const a = this.audio;
    const yt = this.yt;
    this.playing = false;
    if (!a && !yt) return;
    const gen = this.gen;
    const end = () => {
      if (gen !== this.gen) return; // a new song started meanwhile
      if (a) {
        a.pause();
        a.removeAttribute('src');
        a.load();
        a.remove();
        if (this.audio === a) this.audio = null;
      }
      if (yt && !this.audio) yt.pauseVideo?.();
    };
    if (ms > 0) this.fade(0, ms).then(end);
    else {
      clearInterval(this.fadeTimer);
      end();
    }
  }

  destroy() {
    this.stop(0);
    this.yt?.destroy?.();
    this.yt = null;
  }
}
