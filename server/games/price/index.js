import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Quiz, scorePrice } from '../quiz/index.js';
import { loadSets } from '../quiz/questions.js';
import { setsField } from '../../content.js';

const BUILTIN_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../content/preisfieber');

/**
 * "Preisfieber": guess the price of a product – the closest guess that is not too high wins.
 * Runs on the Schätzomat engine (same question file format: Produkt | Preis | € | Info).
 */
const VARIANT = {
  ns: 'price',
  icon: '🏷️',
  loadSets: (config) => loadSets(BUILTIN_DIR, config.pricesDir),
  score: scorePrice,
};

export default {
  id: 'price',
  icon: '🏷️',
  minPlayers: 1,
  maxPlayers: 24,
  achievements: [
    { id: 'perfect_answer', icon: '🎯' },
    { id: 'close_call', icon: '🤏' },
    { id: 'quick_draw', icon: '⚡' },
    { id: 'streak', icon: '🔥' },
    { id: 'quiz_master', icon: '🛒' },
    { id: 'flawless', icon: '💎' },
    { id: 'way_off', icon: '💸' },
  ],
  stats: ['roundsWon', 'perfect', 'answers'],

  async settingsSchema({ config }) {
    return [
      { key: 'rounds', type: 'number', min: 1, max: 40, step: 1, default: 10 },
      { key: 'answerTime', type: 'number', min: 10, max: 120, step: 5, default: 25, unit: 's' },
      setsField(VARIANT.loadSets(config), { field: 'questions' }),
    ];
  },

  create(ctx, settings) {
    return new Quiz(ctx, settings, VARIANT);
  },
};
