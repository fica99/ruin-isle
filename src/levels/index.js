import { meadow } from './meadow/script.js';
import { temple } from './temple/script.js';

export const LEVELS = { meadow, temple };

export const levelOf = run => LEVELS[run.level];
