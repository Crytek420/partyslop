/**
 * A ping meter for real-time games: measures the round trip to the server once a second
 * (`api.ping()`: { t: 'ping' } → { t: 'pong' }) and shows the moving average of the last 5
 * seconds, refreshed every 3 seconds – steady enough to read, fresh enough to notice a bad Wi-Fi.
 *
 *   const meter = pingMeter(api);  hud.append(meter.el);  …  meter.stop();
 */
import { h } from './dom.js';

export interface Pinger {
  /** resolves with the round trip in ms (rejects or never resolves when the answer is lost) */
  ping(): Promise<number>;
}

export interface PingMeterOptions {
  /** ms between two pings */
  every?: number;
  /** the moving average covers this many ms */
  window?: number;
  /** ms between two updates of the number */
  show?: number;
  /** a ping without an answer after this long counts as lost */
  timeout?: number;
}

export interface PingMeter {
  el: HTMLElement;
  /** the current average (null: nothing measured yet) */
  value(): number | null;
  stop(): void;
}

/** ms → good (green) / ok (yellow) / bad (red) */
export const pingClass = (ms: number) => (ms < 80 ? 'good' : ms < 160 ? 'ok' : 'bad');

export function pingMeter(
  api: Pinger,
  { every = 1000, window = 5000, show = 3000, timeout = 3000 }: PingMeterOptions = {},
): PingMeter {
  const num = h('span.ping-ms', '–');
  const el = h('span.chip.ping', h('span.ping-bars', h('i'), h('i'), h('i')), num);
  let samples: { at: number; ms: number }[] = [];
  let avg: number | null = null;
  let stopped = false;

  const measure = () => {
    const at = performance.now();
    let done = false;
    const lost = setTimeout(() => {
      done = true;
      samples.push({ at, ms: timeout });
    }, timeout);
    api
      .ping()
      .then((ms) => {
        if (done || stopped) return;
        clearTimeout(lost);
        samples.push({ at, ms });
      })
      .catch(() => {});
  };
  const render = () => {
    const now = performance.now();
    samples = samples.filter((s) => now - s.at <= window);
    if (!samples.length) return;
    avg = Math.round(samples.reduce((a, s) => a + s.ms, 0) / samples.length);
    num.textContent = `${avg} ms`;
    el.dataset.q = pingClass(avg);
  };
  measure();
  const a = setInterval(measure, every);
  // the first number as soon as there is one, then every `show` ms
  const first = setTimeout(render, Math.min(show, every + 300));
  const b = setInterval(render, show);
  return {
    el,
    value: () => avg,
    stop() {
      stopped = true;
      clearInterval(a);
      clearInterval(b);
      clearTimeout(first);
    },
  };
}
