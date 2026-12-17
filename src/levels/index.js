import { meadow } from './meadow/script.js';

export const LEVELS = { meadow };

export const levelOf = run => LEVELS[run.level];
