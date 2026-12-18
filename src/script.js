import { deal } from './cards.js';

export function gate(run, name, value, events) {
  if (run.gates[name] === value) return;
  run.gates[name] = value;
  run.gateTick[name] = 0;
  if (value !== 'opening') events.push({ type: 'gate', name, open: value === 'open' });
}

export function changeStep(run, name, events) {
  run.stepName = name;
  run.stepTick = 0;
  events.push({ type: 'step', name }, { type: 'checkpoint' });
}

export function heal(run, amount, events) {
  const { hero } = run;
  const restored = Math.min(amount, hero.maxHearts - hero.hearts);
  hero.hearts += restored;
  if (restored) events.push({ type: 'heal', amount: restored });
}

/** Presses that wait for their moment are forgotten when the game stops or the hero is moved. */
export function dropPresses(run) {
  run.buffer = { strike: false, dash: false, jump: 0 };
}

export function offer(run, events) {
  run.status = 'choosing';
  run.offer = deal(run.seed, run.cards);
  dropPresses(run);
  events.push({ type: 'offer' });
}
