import { addEnemy, touches } from '../enemies.js';
import { PLACES } from '../levels/meadow/land.js';
import { SPOTS } from '../levels/temple/land.js';
import { LEVELS } from '../levels/index.js';
import { choose, createRun, step } from '../sim.js';
import { BOTS, newMemory, travel } from './bots.js';
import { createInspector } from './inspect.js';

const FIGHT_LIMIT = 42 * 60;
const LEVEL_LIMIT = 6 * 60 * 60;

function placeHero(run, x, z) {
  const y = LEVELS[run.level].height(x, z);
  Object.assign(run.hero, { x, z, y, px: x, pz: z, py: y, fx: -1, fz: 0, safe: { x, z }, dashSafe: { x, z } });
}

function solo(type, options, { x = 0, z = 55, gap = 1.8, move, wall = false } = {}) {
  const level = type === 'shade' ? 'temple' : 'meadow';
  const run = createRun({ ...options, level, step: wall ? 'court' : level === 'temple' ? 'fight' : 'grass' });
  run.enemies = [];
  if (level === 'temple') z = SPOTS.fight.z;
  placeHero(run, x, z);
  const enemy = addEnemy(run, type, { x: x - gap, z }, 'move', []);
  if (move) enemy.moveIndex = ['slam', 'sweep', 'stones'].indexOf(move);
  return run;
}

const cleared = run => run.enemies.every(e => !e.hp);
const waveClear = (run, events) => events.some(e => e.type === 'waveClear');
const win = run => run.status === 'won';
const single = (type, details) => ({ setup: options => solo(type, options, details), win: cleared });
const story = (level, step, win) => ({ setup: options => createRun({ ...options, level, step }), win });
const exercise = (type, move, details, seen = [`${type}:${move}`]) => ({ ...single(type, details), seen });

function shadow(move, standalone = false) {
  return { setup(options) {
    const run = createRun({ ...options, level: 'temple', step: 'shadow' });
    if (move || standalone) placeHero(run, 51, -140);
    if (move) run.enemies[0].move = move;
    return run;
  }, win, ...(move ? { seen: [`shadow:${move}`] } : {}), shadow: true };
}

export const FIGHTS = {
  blob: single('blob'), raider: single('raider'), tusker: single('tusker'), warden: single('warden'),
  shade: { ...single('shade'), limit: 15 * 60 }, shadow: shadow(null, true),
  'meadow-blobs': { win: cleared, travel: true, setup(options) {
    const run = createRun({ ...options, level: 'meadow', step: 'grass' });
    placeHero(run, 5, 55);
    return run;
  } },
  'court-wave-1': story('meadow', 'court', waveClear),
  'court-wave-2': { setup(options) {
    const run = createRun({ ...options, level: 'meadow', step: 'court' });
    run.enemies = [];
    run.story.wave = 2;
    ['blob', 'raider', 'tusker'].forEach((type, i) => addEnemy(run, type, PLACES.spawns[i], 'spawn', []));
    return run;
  }, win: waveClear },
  'story-warden': story('meadow', 'warden', win),
  'temple-waves': { ...story('temple', 'fight', run => run.stepName === 'terrace'), temple: true, limit: 25 * 60 },
  'story-shadow': shadow(),
  'blob-hop': exercise('blob', 'blob', { gap: 1.3 }),
  'raider-cut': exercise('raider', 'raider', { gap: 1.45 }),
  'tusker-charge': exercise('tusker', 'tusker', { gap: 2.5 }),
  'tusker-crash': exercise('tusker', 'tusker', { x: 5.82, z: -16.6, gap: 1.1, wall: true }, ['tusker:crash']),
  'warden-slam': exercise('warden', 'slam', { move: 'slam' }),
  'warden-sweep': exercise('warden', 'sweep', { move: 'sweep' }),
  'warden-stones': exercise('warden', 'stones', { move: 'stones' }, ['warden:stones', 'warden:tired']),
  'shade-cut': { ...exercise('shade', 'shade', { gap: 1.45 }), limit: 15 * 60 },
  'shadow-slam': shadow('slam'),
  'shadow-sweep': shadow('sweep'),
  'shadow-last': shadow('last')
};

function timeOf(run) {
  return 1 / (60 * run.pace);
}

function threatOf(run) {
  return run.marks.some(mark => !mark.done && touches(mark, run.hero, run.tuning.hero.radius));
}

export function playFight(name, bot, seed, { tuning } = {}) {
  const fight = Object.hasOwn(FIGHTS, name) && FIGHTS[name];
  if (!fight) throw new Error(`Unknown fight ${name}`);
  if (!Object.hasOwn(BOTS, bot)) throw new Error(`Unknown bot ${bot}`);
  const run = fight.setup({ seed, tuning }), memory = newMemory(seed), inspector = createInspector(run);
  const player = fight.travel ? travel(bot) : BOTS[bot];
  let seconds = 0, given = 0, threat = 0, won = false;
  let shadowBlows = 0, shadowMisses = 0;
  for (let i = 0; i < (fight.limit ?? FIGHT_LIMIT) && run.status !== 'down'; i++) {
    const input = player(run, memory);
    let events;
    if (run.status === 'choosing') events = choose(run, input.choose);
    else {
      const elapsed = timeOf(run);
      seconds += elapsed;
      if (threatOf(run)) threat += elapsed;
      events = step(run, input);
    }
    inspector.look(events);
    for (const event of events) {
      if (event.type === 'hit' || event.type === 'dashHit' || event.type === 'windHit') given++;
      if (event.type === 'strike' && event.enemyType === 'shadow') {
        shadowBlows++;
        if (!events.some(e => e.type === 'hurt' && e.cast === event.cast)) shadowMisses++;
      }
    }
    if (fight.win(run, events)) {
      won = true;
      break;
    }
  }
  return { won, seconds, taken: run.stats.hitsTaken, given, threat: seconds ? threat / seconds : 0,
    faults: inspector.faults, seen: inspector.seen, shadowBlows, shadowMisses, tick: run.tick };
}

export function playLevel(level, bot, seed) {
  const run = createRun({ level, seed }), inspector = createInspector(run);
  const player = travel(bot), memory = newMemory(seed);
  const beats = Object.fromEntries(LEVELS[level].steps.map(name => [name, 0]));
  let seconds = 0;
  for (let i = 0; i < LEVEL_LIMIT && !win(run); i++) {
    const input = player(run, memory);
    if (run.status === 'choosing') {
      inspector.look(choose(run, input.choose));
      continue;
    }
    const elapsed = timeOf(run);
    beats[run.stepName] += elapsed;
    seconds += elapsed;
    inspector.look(step(run, input));
  }
  return { won: win(run), seconds, beats, taken: run.stats.hitsTaken, deaths: run.stats.deaths, faults: inspector.faults, tick: run.tick };
}

export function limitsOf(scenario, bot, seed, result) {
  const fight = FIGHTS[scenario], limits = [];
  const add = (text, name = bot) => limits.push({ scenario, bot: name, seed, tick: result.tick, text });
  if (fight) {
    if (bot === 'careful' && !result.won) add('Careful did not win');
    if (bot === 'careful' && (fight.temple || fight.shadow || scenario.startsWith('shade')) && result.taken > 2) {
      add(`Careful took ${result.taken} hits`);
    }
    if (fight.shadow && bot === 'idle' && (!result.shadowBlows || result.shadowMisses)) {
      add(`${result.shadowMisses} of ${result.shadowBlows} Shadow blows missed a stationary hero`);
    }
  } else if (bot === 'walker' || bot === 'careful') {
    if (!result.won) add('Walker did not finish', 'walker');
    if (scenario === 'temple' && result.taken > 2) add(`Careful took ${result.taken} hits in total`);
  }
  return limits;
}
