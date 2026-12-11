/**
 * 📳 Haptic nudges on the phone: "it's your turn" and "hurry, time is running out".
 *
 * Game screens call `api.attention(…)` while the player owes an action (an answer, a vote, a
 * move, a drawing …) and `api.attention(null)` once it is done. The phone app clears it when the
 * game's screen changes, so a screen only has to declare what it is waiting for.
 */

export interface Attention {
  /** what is pending (e.g. the round or the turn) – a new key starts a new nudge */
  key: string;
  /** the deadline (server time): the phone buzzes shortly before it if still pending */
  endsAt?: number | null;
  /** buzz right away: the player has to act now (their turn, they are the drawer …) */
  turn?: boolean;
}

export interface AttentionController {
  set(a: Attention | null): void;
}

/** "your turn": two firm pulses */
export const TURN_BUZZ = [120, 80, 120];
/** "time is running out": three quick pulses */
export const HURRY_BUZZ = [70, 50, 70, 50, 70];

/** How long before the deadline the hurry buzz comes (long timers warn earlier). */
export function hurryLead(total: number): number {
  return total >= 45_000 ? 10_000 : 5_000;
}

export function createAttention(
  vibrate: (p: number | number[]) => void,
  now: () => number,
): AttentionController {
  let key: string | null = null;
  /** something is pending (cleared: the key is kept, so setting it again doesn't buzz twice) */
  let active = false;
  /** when this key was first seen (to tell long timers from short ones) */
  let since = 0;
  let endsAt: number | null = null;
  let hurried = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const unschedule = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };

  const schedule = () => {
    unschedule();
    if (hurried || !active || !endsAt) return;
    const lead = hurryLead(endsAt - since);
    const left = endsAt - now();
    // too little time from the start: the turn buzz (or the screen itself) says enough
    if (endsAt - since <= lead + 1000 || left <= 0) return;
    timer = setTimeout(
      () => {
        timer = null;
        if (hurried || !active) return;
        hurried = true;
        vibrate(HURRY_BUZZ);
      },
      Math.max(0, left - lead),
    );
  };

  return {
    set(a) {
      if (!a) {
        active = false;
        endsAt = null;
        unschedule();
        return;
      }
      active = true;
      if (a.key !== key) {
        key = a.key;
        since = now();
        hurried = false;
        endsAt = null;
        if (a.turn) vibrate(TURN_BUZZ);
      }
      const at = a.endsAt || null;
      if (at !== endsAt) {
        endsAt = at;
        schedule();
      }
    },
  };
}
