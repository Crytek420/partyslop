let offset = 0;

/** Server time estimate (ms). Every server message carries `now`. */
export const serverNow = () => Date.now() + offset;

/** Updates the clock offset from a server message's `now` (for sockets not made with connect). */
export const syncClock = (now) => { if (now) offset = now - Date.now(); };

/**
 * Auto-reconnecting websocket. Close codes 4001/4002 are final (profile/auth problems).
 */
export function connect(onMsg, { onOpen, onClose, onFinal } = {}) {
  let ws;
  let retry = 0;
  let stopped = false;
  const queue = [];

  function open() {
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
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
      if (e.code === 4001 || e.code === 4002) {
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
