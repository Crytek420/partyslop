/**
 * The phone's microphone as a speech stream (Deine Mutter Battle freestyle): getUserMedia →
 * AudioWorklet → PCM16 mono at `rate` Hz, base64 chunks of about 170 ms for the server, which
 * forwards them to the transcription. Unlike mic.ts (karaoke pitch) the browser's voice
 * processing stays on – it helps speech recognition.
 * Browsers only allow the microphone on secure pages (HTTPS or localhost).
 */
export type StreamStatus = 'on' | 'denied' | 'insecure' | 'unsupported';

export interface MicStream {
  status: StreamStatus;
  stop(): void;
}

/** Float samples at `from` Hz → PCM16 at `to` Hz (linear interpolation), base64. */
export function toPcm16(samples: Float32Array, from: number, to: number): string {
  const n = Math.floor((samples.length * to) / from);
  const out = new Int16Array(n);
  const step = from / to;
  for (let i = 0; i < n; i++) {
    const x = i * step;
    const k = Math.floor(x);
    const f = x - k;
    const v = samples[k] * (1 - f) + (samples[k + 1] ?? samples[k]) * f;
    out[i] = Math.max(-1, Math.min(1, v)) * 0x7fff;
  }
  const bytes = new Uint8Array(out.buffer);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Starts streaming (call from a tap: audio needs a user gesture). */
export async function startMicStream(
  rate: number,
  onChunk: (b64: string) => void,
): Promise<MicStream> {
  if (!window.isSecureContext) return { status: 'insecure', stop() {} };
  if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode)
    return { status: 'unsupported', stop() {} };
  let ctx: AudioContext | null = null;
  let stream: MediaStream | null = null;
  const stop = () => {
    stream?.getTracks().forEach((t) => t.stop());
    ctx?.close().catch(() => {});
    stream = null;
    ctx = null;
  };
  try {
    ctx = new AudioContext();
    await ctx.resume();
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    await ctx.audioWorklet.addModule('/js/common/pcm-worklet.js');
    const src = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, 'pp-pcm');
    const from = ctx.sampleRate;
    node.port.onmessage = (e: MessageEvent<Float32Array>) => onChunk(toPcm16(e.data, from, rate));
    const mute = ctx.createGain();
    mute.gain.value = 0;
    src.connect(node).connect(mute).connect(ctx.destination);
    return { status: 'on', stop };
  } catch (e) {
    console.warn('[micstream]', e);
    stop();
    return {
      status: (e as Error)?.name === 'NotAllowedError' ? 'denied' : 'unsupported',
      stop() {},
    };
  }
}
