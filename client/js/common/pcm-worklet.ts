/**
 * AudioWorklet (runs on the audio thread): passes the microphone on in blocks of CHUNK samples,
 * without overlap – for streaming speech to the server (see micstream.ts).
 */
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, ctor: new () => AudioWorkletProcessor): void;

const CHUNK = 4096;

class Streamer extends AudioWorkletProcessor {
  buf = new Float32Array(CHUNK);
  n = 0;

  process(inputs: Float32Array[][]): boolean {
    const ch = inputs[0]?.[0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      this.buf[this.n++] = ch[i];
      if (this.n === CHUNK) {
        const copy = this.buf.slice();
        this.port.postMessage(copy, [copy.buffer]);
        this.n = 0;
      }
    }
    return true;
  }
}

registerProcessor('pp-pcm', Streamer);
export {};
