/**
 * The phone as a microphone (Karaoke): getUserMedia → AudioWorklet → pitch detection.
 * One instance for the whole session, so permission and the user gesture are only needed once.
 * Browsers only allow the microphone on secure pages (HTTPS or localhost).
 */
import { detectPitch, hzToMidi, MIN_CLARITY, type PitchFrame } from '/shared/pitch.js';

export type MicStatus = 'off' | 'starting' | 'on' | 'denied' | 'insecure' | 'unsupported';

/** One measurement: when (performance.now() of the window's middle) and what. */
export interface MicFrame extends PitchFrame {
  at: number;
  /** MIDI note (float) or null without a clear note */
  midi: number | null;
}

class Mic {
  status: MicStatus = 'off';
  ctx: AudioContext | null = null;
  stream: MediaStream | null = null;
  listeners = new Set<(f: MicFrame) => void>();

  /** Can this page use the microphone at all? */
  check(): MicStatus {
    if (!window.isSecureContext) return 'insecure';
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) return 'unsupported';
    return this.status;
  }

  /** Starts the microphone (call from a tap: audio needs a user gesture). */
  async start(): Promise<MicStatus> {
    const pre = this.check();
    if (pre === 'insecure' || pre === 'unsupported' || pre === 'on') return (this.status = pre);
    this.status = 'starting';
    try {
      const ctx = this.ctx || new AudioContext();
      this.ctx = ctx;
      await ctx.resume();
      // the browser's voice processing distorts singing
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      await ctx.audioWorklet.addModule('/js/common/mic-worklet.js');
      const src = ctx.createMediaStreamSource(this.stream);
      const node = new AudioWorkletNode(ctx, 'pp-mic');
      const windowMs = (2048 / ctx.sampleRate) * 1000;
      node.port.onmessage = (e: MessageEvent<Float32Array>) => {
        const f = detectPitch(e.data, ctx.sampleRate);
        const midi = f.hz && f.clarity >= MIN_CLARITY ? hzToMidi(f.hz) : null;
        const frame: MicFrame = {
          ...f,
          midi,
          at: performance.now() - windowMs / 2 - (ctx.baseLatency || 0) * 1000,
        };
        for (const l of this.listeners) l(frame);
      };
      // keep the graph running without making noise
      const mute = ctx.createGain();
      mute.gain.value = 0;
      src.connect(node).connect(mute).connect(ctx.destination);
      this.status = 'on';
    } catch (e) {
      console.warn('[mic]', e);
      this.status = (e as Error)?.name === 'NotAllowedError' ? 'denied' : 'unsupported';
    }
    return this.status;
  }

  /** Subscribe to frames; returns the unsubscribe function. */
  listen(fn: (f: MicFrame) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}

export const mic = new Mic();
