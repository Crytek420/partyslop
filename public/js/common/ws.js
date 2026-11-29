let offset = 0;

/** Server time estimate (ms). Every server message carries `now`. */
export const serverNow = () => Date.now() + offset;

/** Updates the clock offset from a server message's `now` (for sockets not made with connect). */
export const syncClock = (now) => { if (now) offset = now - Date.now(); };

/** Close codes that end the connection for good: 4001 profile, 4002 auth, 4003 idle, 4004 lobby closed. */
export const FINAL_CODES = [4001, 4002, 4003, 4004];

/**
 * Auto-reconnecting websocket. `query()` returns the query string (e.g. "room=ABCDE") – asked
 * on every (re)connect.
 */
export function connect(onMsg, { onOpen, onClose, onFinal, query = null } = {}) {
  let ws;
  let retry = 0;
  let stopped = false;
  const queue = [];

  function open() {
    const q = query?.();
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws${q ? `?${q}` : ''}`);
    ws.onopen = () => {
      retry = 0;
      while (queue.length) ws.send(queue.shift());
      onOpen?.();
    };
    ws.onmessage = (e) => {
      let m;
      try {
        m = JSON.parse(e.data);
      } catch {
        return;
      }
      if (m.now) offset = m.now - Date.now();
      onMsg(m);
    };
    ws.onclose = (e) => {
      if (stopped) return;
      if (FINAL_CODES.includes(e.code)) {
        stopped = true;
        onFinal?.(e.code, e.reason);
        return;
      }
      onClose?.();
      setTimeout(open, Math.min(4000, 300 * 2 ** retry++));
    };
  }
  open();

  return {
    send(obj) {
      const s = JSON.stringify(obj);
      if (ws.readyState === 1) ws.send(s);
      else if (queue.length < 20) queue.push(s);
    },
    close() {
      stopped = true;
      ws.close();
    },
  };
}
