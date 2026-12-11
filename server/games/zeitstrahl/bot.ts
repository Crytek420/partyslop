/**
 * The bot of Zeitstrahl (server/botbrain.ts, scripts/bots.ts, demo mode). It gets only what a phone
 * gets – the event text, not its year – so it picks a slot at random and now and then throws in a
 * year guess between the neighbours of that slot.
 */
import type { BotKit, GameBot } from '../../types.ts';
import type { ZeitPlayerView } from '../../../shared/games/zeitstrahl.ts';

export function zeitBot(kit: BotKit): GameBot {
  return {
    view(d: ZeitPlayerView) {
      if (d.screen !== 'place' || d.placed != null) return;
      kit.once(
        d.key,
        () => {
          const slot = Math.floor(Math.random() * (d.timeline.length + 1));
          if (Math.random() < 0.4) {
            const lo = d.timeline[slot - 1]?.year ?? (d.timeline[0]?.year ?? 1900) - 80;
            const hi = d.timeline[slot]?.year ?? (d.timeline.at(-1)?.year ?? 1950) + 40;
            const year = Math.round(lo + Math.random() * (Math.min(hi, 2025) - lo)) || 1;
            kit.send({ a: 'guess', year });
          }
          kit.send({ a: 'place', slot });
        },
        2500,
        Math.max(3000, Math.min(10_000, d.endsAt - Date.now() - 1500)),
      );
    },
  };
}
