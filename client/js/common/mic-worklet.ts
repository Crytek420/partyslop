/**
 * AudioWorklet (runs on the audio thread): collects the microphone into windows of WINDOW samples
 * every HOP samples and posts them to the page, where shared/pitch.ts finds the note.
 */
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, ctor: new () => AudioWorkletProcessor): void;

const WINDOW = 2048;
const HOP = 1024;

class Grabber extends AudioWorkletProcessor {
  buf = new Float32Array(WINDOW);
  n = 0;

  process(inputs: Float32Array[][]): boolean {
    const ch = inputs[0]?.[0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      this.buf[this.n++] = ch[i];
      if (this.n === WINDOW) {
        const copy = this.buf.slice();
        this.port.postMessage(copy, [copy.buffer]);
        this.buf.copyWithin(0, HOP);
        this.n = WINDOW - HOP;
      }
    }
    return true;
  }
}

registerProcessor('pp-mic', Grabber);
export {};
