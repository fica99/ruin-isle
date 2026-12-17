import { ground as meadow } from './meadow/land.js';

const grounds = { meadow };

export const groundOf = run => grounds[run.level];
