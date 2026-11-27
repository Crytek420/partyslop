/**
 * Plays a song clip on the host: either a downloaded file (<audio>) or a YouTube video via the
 * official IFrame API. The YouTube player is kept inside a covered box so the video title does
 * not spoil the answer. YouTube Premium works through the browser's own YouTube login.
 */
let ytReady = null;
function loadYouTubeApi() {
  if (ytReady) return ytReady;
  ytReady = new Promise((resolve) => {
    if (window.YT?.Player) return resolve(window.YT);
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve(window.YT);
    };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    document.head.append(s);
  });
  return ytReady;
}

export class SongPlayer {
  constructor(box) {
    this.box = box; // element that can host the (covered) YouTube iframe
    this.audio = null;
    this.yt = null;
    this.fadeTimer = null;
    this.onBlocked = null;
    this.playing = false;
  }

  /** @param source {type:'file', url} | {type:'youtube', videoId} */
  async play(source, startAt, duration = null) {
    this.stop(0);
    this.gen = (this.gen || 0) + 1;
    const gen = this.gen;
    this.onStart?.();
    this.box.classList.toggle('active', source?.type === 'youtube');
    if (!source) return;
    if (source.type === 'file') {
      const a = new Audio(source.url);
      this.audio = a;
      a.volume = 0;
      a.preload = 'auto';
      // keep the element in the document: Chrome sometimes aborts play() of detached media
      a.hidden = true;
      document.body.append(a);
      await new Promise((res) => {
        a.addEventListener('loadedmetadata', res, { once: true });
        a.addEventListener('error', res, { once: true });
      });
      if (this.audio !== a) return;
      const dur = a.duration || duration || 0;
      a.currentTime = startAt ?? (dur > 60 ? Math.min(Math.max(dur * 0.3, 20), 75) : 0);
      const playClip = () => a.play().then(() => {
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
          if (e?.name === 'NotAllowedError') break;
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
      await new Promise((resolve) => {
        this.yt = new YT.Player(host, {
          width: 320,
          height: 180,
          videoId: source.videoId,
          playerVars: { autoplay: 1, controls: 0, disablekb: 1, rel: 0, playsinline: 1, start: Math.floor(start), iv_load_policy: 3 },
          events: {
            onReady: () => resolve(),
            onStateChange: (e) => { if (e.data === YT.PlayerState.PLAYING) this.playing = true; },
          },
        });
      });
      this.yt.setVolume(0);
      this.yt.playVideo();
    } else {
      this.yt.setVolume(0);
      this.yt.loadVideoById({ videoId: source.videoId, startSeconds: Math.floor(start) });
    }
    this.ytVolume = 0;
    this.fade(1, 1500);
    // autoplay can be blocked if the page never got a click
    setTimeout(() => {
      if (gen === this.gen && this.yt && this.yt.getPlayerState?.() !== YT.PlayerState.PLAYING && !this.playing) this.onBlocked?.(() => this.yt.playVideo());
    }, 3000);
  }

  setVolume(v) {
    if (this.audio) this.audio.volume = Math.max(0, Math.min(1, v));
    if (this.yt?.setVolume) {
      this.ytVolume = v;
      this.yt.setVolume(Math.round(Math.max(0, Math.min(1, v)) * 100));
    }
  }

  volume() {
    if (this.audio) return this.audio.volume;
    return this.ytVolume ?? 0;
  }

  fade(to, ms) {
    clearInterval(this.fadeTimer);
    const from = this.volume();
    const t0 = performance.now();
    return new Promise((resolve) => {
      this.fadeTimer = setInterval(() => {
        const p = Math.min(1, (performance.now() - t0) / Math.max(1, ms));
        this.setVolume(from + (to - from) * p);
        if (p >= 1) {
          clearInterval(this.fadeTimer);
          resolve();
        }
      }, 50);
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
