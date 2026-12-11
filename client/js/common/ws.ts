let offset = 0;

/** Server time estimate (ms). Every server message carries `now`. */
export const serverNow = () => Date.now() + offset;

/** Updates the clock offset from a server message's `now` (for sockets not made with connect). */
export const syncClock = (now: number | undefined) => {
  if (now) offset = now - Date.now();
};

/**
 * Close codes that end the connection for good: 4001 profile, 4002 auth, 4003 idle, 4004 lobby
 * closed, 4401 host login needed, 4403 the lobby belongs to another VIP.
 */
export const FINAL_CODES = [4001, 4002, 4003, 4004, 4401, 4403];

export interface ConnectOptions {
  onOpen?: () => void;
  onClose?: () => void;
  /** the server ended the connection for good (see FINAL_CODES) */
  onFinal?: (code: number, reason: string) => void;
  query?: (() => string | null) | null;
  /** websocket path (default /ws; host screens use /ws/host) */
  path?: string;
}

export interface Connection<Out> {
  send(obj: Out): void;
  close(): void;
}

/**
 * Auto-reconnecting websocket. `query()` returns the query string (e.g. "room=ABCDE") – asked
 * on every (re)connect. In: what the server sends, Out: what we send.
 */
export function connect<In extends { now?: number }, Out = unknown>(
  onMsg: (m: In) => void,
  { onOpen, onClose, onFinal, query = null, path = '/ws' }: ConnectOptions = {},
): Connection<Out> {
  let ws: WebSocket;
  let retry = 0;
  let stopped = false;
  const queue: string[] = [];

  function open() {
    const q = query?.();
    ws = new WebSocket(
      `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${path}${q ? `?${q}` : ''}`,
    );
    ws.onopen = () => {
      retry = 0;
      while (queue.length) ws.send(queue.shift()!);
      onOpen?.();
    };
    ws.onmessage = (e) => {
      let m: In;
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
    send(obj: Out) {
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
