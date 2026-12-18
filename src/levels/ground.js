import { ground as meadow } from './meadow/land.js';
import { ground as temple } from './temple/land.js';

const grounds = { meadow, temple };

export const groundOf = run => grounds[run.level];
