import { h } from './dom.js';
import { t } from './i18n.js';
import { emojiImg } from './pixel.js';

type OrientationLock = { lock?: (o: string) => Promise<void>; unlock?: () => void };

/**
 * "Only playable with the phone sideways": for phone screens whose layout is made for landscape
 * (a game pad, or the same board as on the TV). While it is active:
 *
 * - a touch device held upright sees nothing of the game but a full-screen "turn your phone"
 *   gate – there is deliberately no portrait layout to play with;
 * - the gate's button (where the browser can) goes full screen and locks landscape;
 * - `body.pp-landscape` lets the player shell use the whole width (player.css).
 *
 * Desktop browsers (`pointer: fine`) never see the gate, whatever their window shape.
 * Returns the function that gives it all back (call it from the screen's destroy()).
 */
export function landscapeOnly(root: HTMLElement): () => void {
  const de = document.documentElement;
  const orient = screen.orientation as unknown as OrientationLock | undefined;
  let asked = false;
  const goLandscape = () => {
    if (asked || !de.requestFullscreen || document.fullscreenElement) {
      // already full screen (e.g. by padSession): only the lock is missing
      orient?.lock?.('landscape').catch(() => {});
      return;
    }
    asked = true;
    de.requestFullscreen({ navigationUI: 'hide' })
      .then(() => orient?.lock?.('landscape'))
      .catch(() => {});
  };
  const gate = h(
    'div.pp-landscape-gate',
    h('div.pp-landscape-phone', emojiImg('📱', 72)),
    h('div.pp-landscape-title', t('common.landscape.title')),
    h('div.pp-landscape-text', t('common.landscape.text')),
    'requestFullscreen' in de && orient?.lock
      ? h('button.btn.yellow', { onclick: goLandscape }, t('common.landscape.button'))
      : null,
  );
  root.append(gate);
  document.body.classList.add('pp-landscape');
  return () => {
    gate.remove();
    document.body.classList.remove('pp-landscape');
    if (asked) {
      orient?.unlock?.();
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    }
  };
}

/** For the intro of a game whose play screen is landscapeOnly: "played with the phone sideways". */
export function landscapeHint(): HTMLElement {
  return h('div.chip.pp-landscape-hint', emojiImg('📱', 18), t('common.landscape.soon'));
}
