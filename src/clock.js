let time = 0;

export const clock = {
  now: () => time,
  advance(ms) { time += ms; }
};
