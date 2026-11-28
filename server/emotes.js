import { EMOTE_EMOTIONS } from '../public/js/common/items.js';

/**
 * Emotes can carry an emotion: when a player sends one, their avatar on the TV acts it out
 * (laughing, angry, …) – if the current screen shows avatars. Emotes without an emotion only
 * float up.
 *
 * Emoji emotes: defaults below, overridable in EMOTES ("😂=laughing,😎=proud,🔥=none").
 * Image emotes: a sub folder named after the emotion (emotes/laughing/lol.png) or a suffix in the
 * file name (lol@laughing.png).
 */
export const DEFAULT_EMOJI_EMOTIONS = {
  '😂': 'laughing', '🤣': 'laughing', '😆': 'laughing', '🤡': 'laughing', '💀': 'laughing',
  '😮': 'surprised', '😱': 'surprised', '😲': 'surprised', '🤯': 'surprised',
  '🤔': 'thinking', '🧐': 'thinking',
  '❤️': 'happy', '😍': 'happy', '👏': 'happy', '🎉': 'happy', '🥳': 'happy', '😊': 'happy',
  '🔥': 'proud', '👍': 'proud', '🐐': 'proud', '😎': 'proud', '💪': 'proud',
  '👎': 'disappointed', '💩': 'disappointed', '🙄': 'disappointed',
  '😡': 'angry', '🤬': 'angry', '😤': 'angry', '😠': 'angry',
  '😢': 'sad', '😭': 'sad', '💔': 'sad',
};

const valid = (e) => (EMOTE_EMOTIONS.includes(e) ? e : null);

/** "😂=laughing" → { value: '😂', emotion: 'laughing' }; "=none" switches the default off. */
export function parseEmojiEmote(spec) {
  const [value, emo] = String(spec).split('=').map((s) => s.trim());
  if (emo !== undefined) return { value, emotion: emo === 'none' ? null : valid(emo) };
  return { value, emotion: DEFAULT_EMOJI_EMOTIONS[value] || DEFAULT_EMOJI_EMOTIONS[value.replace(/️/g, '')] || null };
}

/** Emotion of an image emote from its path relative to the emotes folder ("laughing/lol", "lol@laughing"). */
export function imageEmoteEmotion(rel) {
  const parts = rel.split(/[\\/]/);
  const suffix = parts[parts.length - 1].match(/@([a-z]+)$/i);
  if (suffix) return valid(suffix[1].toLowerCase());
  for (const p of parts.slice(0, -1)) if (valid(p.toLowerCase())) return p.toLowerCase();
  return null;
}

/** Display name of an image emote (without the @emotion suffix). */
export const imageEmoteName = (rel) => rel.split(/[\\/]/).pop().replace(/@[a-z]+$/i, '');
