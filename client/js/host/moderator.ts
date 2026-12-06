import { h } from '../common/dom.js';
import { audio } from '../common/audio.js';
import { emojiImg } from '../common/pixel.js';
import type { ModeratorSay } from '/shared/protocol.js';

/** keep in sync with MOODS in server/moderator/persona.ts (browser voice only) */
const BROWSER_VOICE: Record<string, { rate: number; pitch: number }> = {
  zynisch: { rate: 1.05, pitch: 0.9 },
  freundlich: { rate: 1.05, pitch: 1.1 },
  sport: { rate: 1.2, pitch: 1.05 },
  kritiker: { rate: 0.95, pitch: 1 },
  gelangweilt: { rate: 0.9, pitch: 0.85 },
  chaos: { rate: 1.15, pitch: 1.2 },
};
/** a comment older than this is dropped (the moment has passed) */
const MAX_AGE_MS = 12_000;
const MAX_QUEUE = 2;

/**
 * The AI moderator on the TV (server/moderator/): a speech bubble with the subtitle while it
 * talks – with the MP3 from the server (OpenAI), the browser's own voice (MODERATOR_TTS=browser)
 * or as subtitle only. The VIP can turn the bubble off as long as there is something to hear.
 */
export function createModerator(opts: { enabled: () => boolean; subtitles: () => boolean }) {
  const text = h('div.mod-text');
  const el = h('div.mod-bubble.panel.hidden', h('div.mod-mic', emojiImg('🎙️', 40)), text);
  document.body.append(el);
  const queue: { msg: ModeratorSay; at: number }[] = [];
  let playing = false;

  async function speakBrowser(msg: ModeratorSay) {
    const synth = window.speechSynthesis;
    if (!synth) return new Promise<void>((r) => setTimeout(r, 1500 + msg.text.length * 60));
    const u = new SpeechSynthesisUtterance(msg.text);
    u.lang = document.documentElement.lang === 'de' ? 'de-DE' : document.documentElement.lang || 'de-DE';
    const voice = synth.getVoices().find((v) => v.lang.toLowerCase().startsWith(u.lang.slice(0, 2).toLowerCase()));
    if (voice) u.voice = voice;
    const v = BROWSER_VOICE[msg.mood] || BROWSER_VOICE.zynisch;
    u.rate = v.rate;
    u.pitch = v.pitch;
    audio.duck(true);
    await new Promise<void>((res) => {
      // some browsers never fire onend: give up after a generous estimate
      const t = setTimeout(res, 4000 + msg.text.length * 120);
      u.onend = u.onerror = () => { clearTimeout(t); res(); };
      synth.speak(u);
    });
    audio.duck(false);
  }

  async function playNext() {
    if (playing) return;
    const next = queue.shift();
    if (!next) return;
    if (Date.now() - next.at > MAX_AGE_MS || !opts.enabled()) return playNext();
    const { msg } = next;
    const heard = !!msg.audio || (!!msg.browser && !!window.speechSynthesis);
    // the bubble can be switched off – unless it is the only way to get the comment
    const show = opts.subtitles() || !heard;
    playing = true;
    text.textContent = msg.text;
    if (show) el.classList.remove('hidden', 'out');
    try {
      if (msg.audio) {
        const bin = Uint8Array.from(atob(msg.audio), (c) => c.charCodeAt(0));
        await audio.playVoice(bin.buffer);
      } else if (msg.browser) await speakBrowser(msg);
      // subtitle only: long enough to read it
      else await new Promise((r) => setTimeout(r, 2500 + msg.text.length * 55));
    } catch (e) {
      console.warn('[moderator]', e);
      await new Promise((r) => setTimeout(r, 1500 + msg.text.length * 50));
    }
    if (show) {
      // the subtitle stays a moment after the voice
      await new Promise((r) => setTimeout(r, 900));
      el.classList.add('out');
      await new Promise((r) => setTimeout(r, 350));
    }
    if (!queue.length) el.classList.add('hidden');
    playing = false;
    playNext();
  }

  return {
    say(msg: ModeratorSay) {
      queue.push({ msg, at: Date.now() });
      while (queue.length > MAX_QUEUE) queue.shift();
      playNext();
    },
  };
}
