/**
 * Keeps the phone's screen on while the app is open (Screen Wake Lock API, needs HTTPS).
 * The browser drops the lock whenever the page is hidden, so it is taken again when the page
 * comes back – and on the first touch, for browsers that only grant it after a user gesture.
 */
type Sentinel = {
  released: boolean;
  release(): Promise<void>;
  addEventListener(type: 'release', f: () => void): void;
};
type WakeNav = Navigator & { wakeLock?: { request(type: 'screen'): Promise<Sentinel> } };

export function keepScreenOn(): void {
  const nav = navigator as WakeNav;
  if (!nav.wakeLock || !window.isSecureContext) return;
  let lock: Sentinel | null = null;
  let pending = false;
  const take = () => {
    if (document.visibilityState !== 'visible' || pending || (lock && !lock.released)) return;
    pending = true;
    nav
      .wakeLock!.request('screen')
      .then((l) => {
        lock = l;
        l.addEventListener('release', () => {
          lock = null;
        });
      })
      .catch(() => {
        /* not allowed right now (battery saver, no gesture yet …) */
      })
      .finally(() => {
        pending = false;
      });
  };
  take();
  document.addEventListener('visibilitychange', take);
  for (const ev of ['pointerdown', 'keydown'] as const)
    document.addEventListener(ev, take, { passive: true });
}
