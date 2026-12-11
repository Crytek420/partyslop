/**
 * The bot of Wimmelbild (server/botbrain.ts, scripts/bots.ts, demo mode). It only gets what a phone
 * gets – the picture, not where the wanted person is – so it guesses: anywhere at first, inside the
 * hint circle once there is one. It respects the freeze after a miss and stops after the third.
 */
import type { BotKit, GameBot } from '../../types.ts';
import { SCENE_W, SCENE_H } from '../../../shared/wimmel/kit.ts';
import type { WimmelPlayerView } from '../../../shared/games/wimmel.ts';

export function wimmelBot(kit: BotKit): GameBot {
  return {
    view(d: WimmelPlayerView) {
      if (d.screen !== 'search' || d.found || d.out) return;
      const hint = d.hint;
      const wait = Math.max(0, d.frozenUntil - Date.now());
      kit.once(
        `${d.key}|${d.misses.length}|${hint?.r ?? 0}`,
        () => {
          let x = 0.05 + Math.random() * 0.9;
          let y = 0.08 + Math.random() * 0.88;
          if (hint) {
            const a = Math.random() * Math.PI * 2;
            const r = Math.sqrt(Math.random()) * hint.r;
            x = hint.x + Math.cos(a) * r;
            y = hint.y + Math.sin(a) * r * (SCENE_W / SCENE_H);
          }
          kit.send({ a: 'lock', x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) });
        },
        wait + 5000,
        wait + 16000,
      );
    },
  };
}
