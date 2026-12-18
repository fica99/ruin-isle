import { distance } from '../enemies.js';
import { PATH, PLACES } from '../levels/meadow/land.js';
import { SPOTS, STAIRS } from '../levels/temple/land.js';

const goal = (name, { x, z }, task = 'walk') => ({ name, x, z, do: task });
const at = (name, x, z, task) => goal(name, { x, z }, task);
const alive = e => e.state !== 'dead';
const shore = [[-18.6, 104.2], [-20.4, 101.6], [-18, 99.9], [-6.5, 99.9], [-3.6, 98.4], [-4.4, 94.6], [-12, 86]];

function shoreGoal(hero) {
  // Projection onto the ledge keeps the route ordered through the switchback.
  const route = [[PLACES.shore.x, PLACES.shore.z], ...shore];
  let best = Infinity, next = 1;
  for (let i = 1; i < route.length; i++) {
    const [x, z] = route[i - 1], [nx, nz] = route[i], dx = nx - x, dz = nz - z;
    const t = Math.max(0, Math.min(1, ((hero.x - x) * dx + (hero.z - z) * dz) / (dx * dx + dz * dz)));
    const gap = Math.hypot(hero.x - x - t * dx, hero.z - z - t * dz);
    if (gap <= best) {
      best = gap;
      next = t > .94 ? Math.min(i + 1, shore.length) : i;
    }
  }
  return at('the ledge up from the shore', ...route[next]);
}

function meadow(run) {
  const { hero, story, stepName } = run;
  if (run.enemies.some(e => alive(e) && e.state !== 'sleep')) return null;
  if (stepName === 'grass') {
    if (hero.z > 94) return shoreGoal(hero);
    const [x, z] = PATH.find(([, z]) => z < hero.z - 1.2 && z > 29) ?? [PLACES.puzzle.x, PLACES.puzzle.z];
    return at('the path to the ruin', x, z);
  }
  if (stepName === 'puzzle') {
    if (!story.solved) {
      const second = story.beam.fed.B;
      const name = second ? 'the second mirror' : 'the first mirror';
      const { x, z } = second ? PLACES.mirrorB : PLACES.mirrorA;
      return at(name, x, z + 1.95, 'strike');
    }
    if (run.gates.front !== 'open') return at('the front gate', 0, 4.2);
    if (story.chests.small === 'shut') return goal('the small chest', PLACES.chest);
    if (hero.z > -7.4) return at('the way around the small chest', 1.65, -7.8);
    return goal('the ruin court', PLACES.court);
  }
  if (stepName === 'court' && ['rising', 'shut'].includes(story.chests.big)) {
    return goal('the big chest', PLACES.bigChest);
  }
  return null;
}

function temple(run) {
  const { hero, stepName } = run;
  if (stepName === 'climb') {
    if (hero.z > STAIRS.lip + .7) return at('the stairs', 0, STAIRS.lip + .65);
    if (hero.z > STAIRS.north) return at('the gap in the stairs', 0, STAIRS.north - 1.4, 'jump');
    return goal('the fight court', SPOTS.fight);
  }
  if (run.enemies.some(alive)) return null;
  if (stepName === 'fight') return goal('the fight court', SPOTS.fight);
  if (stepName === 'terrace') {
    if (hero.x < 8 && Math.abs(hero.z - SPOTS.terraceStart.z) > .2) {
      return at('the start of the terrace', 7, SPOTS.terraceStart.z);
    }
    if (hero.x < SPOTS.terraceEnd.x - .3) return goal('the terrace', SPOTS.terraceEnd);
    return goal('the door court', SPOTS.doorCourt);
  }
  return null;
}

const places = { meadow, temple };

export function goalOf(run) {
  return run.status === 'play' ? places[run.level]?.(run) ?? null : null;
}
