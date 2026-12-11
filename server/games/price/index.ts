import { Quiz, scorePrice, type QuizSettings, type QuizVariant } from '../quiz/index.ts';
import { loadSets } from '../quiz/questions.ts';
import { builtinDir, setsField } from '../../content.ts';
import type { GameDef } from '../../types.ts';
import type { QuizTypes } from '../../../shared/games/quiz.ts';

const BUILTIN_DIR = builtinDir('preisfieber');

/**
 * "Preisfieber": guess the price of a product – the closest guess that is not too high wins.
 * Runs on the Schätzomat engine (same question file format: Produkt | Preis | € | Info).
 */
const VARIANT: QuizVariant = {
  ns: 'price',
  icon: '🏷️',
  loadSets: (config) => loadSets(BUILTIN_DIR, config.pricesDir),
  score: scorePrice,
};

const price: GameDef<QuizSettings, QuizTypes> = {
  id: 'price',
  order: 60,
  demo: { rounds: 3, answerTime: 10 },
  moderator: {
    talk: 0.85,
    about:
      'Preisfieber: Alle schätzen den Preis von Produkten und Kuriositäten. Wer über dem echten Preis liegt, geht leer aus – am nächsten dran, ohne drüber, gewinnt.',
  },
  contentDirs: (config) => [BUILTIN_DIR, config.pricesDir],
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
export default price;
