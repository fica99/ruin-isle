import { clamp, mix, smoothstep } from '../../geometry.js';
import { addEnemy, distance, facingToward, position } from '../../enemies.js';
import { changeStep, gate } from '../../script.js';
import { ground, SEA, SPOTS, STAIRS, start } from './land.js';

const steps = ['climb', 'fight', 'terrace', 'shadow', 'fall'];
const { fight, doorCourt } = SPOTS;

function spawnShades(run, wave, events) {
  run.story.wave = wave;
  run.story.waveAt = null;
  for (const spot of wave === 1 ? SPOTS.shades.slice(0, 1) : SPOTS.shades.slice(1)) {
    const point = distance(run.hero, spot) < run.tuning.temple.fight.spawnGap
      ? { x: 2 * fight.x - spot.x, z: 2 * fight.z - spot.z } : spot;
    addEnemy(run, 'shade', point, 'spawn', events, { leashed: true, home: fight });
  }
}

function wakeShadow(run, events) {
  const shadow = addEnemy(run, 'shadow', SPOTS.shadow, 'wake', events, { leashed: true, home: doorCourt });
  shadow.move = 'slam';
  gate(run, 'smoke', 'shut', events);
  events.push({ type: 'door', ...SPOTS.door }, { type: 'rise', ...position(shadow) });
}

function beginFall(run) {
  const { hero } = run;
  run.story.sword = 'broken';
  run.story.from = { ...position(hero), y: hero.y };
  run.pace = 1;
  run.freeze = 0;
  Object.assign(hero, facingToward(hero, SPOTS.sea), { state: 'held', stateTick: 0, vy: (hero.y - hero.py) * 60 });
}

function setup(run, step, events) {
  const climbed = step !== 'climb', darkFires = step === 'shadow' || step === 'fall';
  run.story = {
    crumble: climbed ? STAIRS.lip : STAIRS.south, slip: 0, crumbling: climbed,
    lost: climbed ? Array.from({ length: STAIRS.south - STAIRS.lip }, (_, i) => -6000 + i) : [],
    fires: SPOTS.fires.map(() => darkFires ? 0 : 1), fireTick: null, fireDue: 0,
    lights: [1, 1, 1, 1], sword: 'burning', wave: 0, waveAt: null, tries: 0, from: null
  };
  gate(run, 'court', steps.indexOf(step) >= steps.indexOf('terrace') ? 'open' : 'shut', events);
  gate(run, 'smoke', step === 'fall' ? 'shut' : 'open', events);
  if (step === 'fight') spawnShades(run, 1, events);
  if (step === 'shadow') wakeShadow(run, events);
  if (step === 'fall') beginFall(run);
}

function crumbleStairs(run, events) {
  const { story, hero, tuning } = run, spec = tuning.temple.crumble;
  if (hero.z < spec.trigger) story.crumbling = true;
  if (!story.crumbling || story.crumble <= STAIRS.lip || hero.z > story.crumble - spec.lead ||
    ground.hole(hero.x, hero.z, run)) return;                // it waits for a jump to end: both sides must still be there
  story.slip += spec.speed / 60;
  if (story.slip < 1) return;
  story.slip--;
  story.crumble--;
  story.lost.push(run.tick);
  events.push({ type: 'crumble', x: 0, z: story.crumble + .5 });
}

/** A fall always brings the hero back north of the edge, also one who jumped over it to the south. */
function keepNorth(run) {
  const { story, hero, tuning } = run;
  if (story.crumble === STAIRS.south || hero.safe.z <= story.crumble - 1) return;
  const z = story.crumble - tuning.temple.crumble.safe;
  hero.safe = { x: 0, z: z - tuning.fall.margin > STAIRS.lip ? z : STAIRS.north - 1 };
}

function shades(run, events) {
  const { story, tuning } = run, spec = tuning.temple.fight;
  if (story.waveAt === null && run.enemies.every(e => !e.hp)) {
    story.waveAt = run.tick + (story.wave === 1 ? spec.second : spec.gate);
  }
  if (story.waveAt === run.tick) {
    if (story.wave === 1) spawnShades(run, 2, events);
    else gate(run, 'court', 'opening', events);
  }
  // The gate blocks the way while it sinks, as in the meadow.
  if (run.gates.court === 'opening' && run.gateTick.court >= spec.sink) {
    gate(run, 'court', 'open', events);
    changeStep(run, 'terrace', events);
  }
}

function fires(run, events) {
  const { story, hero, tuning } = run;
  story.fireDue = Math.max(story.fireDue, SPOTS.fires.filter(spot => hero.x > spot.x).length);
  const index = story.fires.indexOf(1);
  if (index !== -1 && index < story.fireDue &&
    (story.fireTick === null || run.tick - story.fireTick >= tuning.temple.fires)) {
    story.fires[index] = 0;
    story.fireTick = run.tick;
    events.push({ type: 'out', index });
  }
  if (story.fires.includes(1) || distance(hero, doorCourt) > tuning.temple.door) return;
  changeStep(run, 'shadow', events);
  wakeShadow(run, events);
}

function shadowFight(run, events) {
  const { story, tuning } = run, spec = tuning.shadow;
  const enemy = run.enemies.find(e => e.type === 'shadow');
  if (events.some(e => e.type === 'tell' && e.move === 'last')) run.pace = spec.last.pace;
  const strike = events.find(e => e.type === 'strike' && e.id === enemy.id);
  if (!strike) return;
  if (strike.move === 'last') {
    beginFall(run);
    Object.assign(enemy, { state: 'recover', stateTick: 0, stateTicks: tuning.temple.fall.ticks + 1 });
    events.push({ type: 'broken', x: strike.x, z: strike.z });
    changeStep(run, 'fall', events);
  } else if (events.some(e => e.type === 'hurt' && e.cast === strike.cast) && ++story.tries < spec.tries) {
    Object.assign(enemy, { state: 'recover', stateTick: 0, stateTicks: spec.recover });
  } else {
    story.tries = 0;
    enemy.move = strike.move === 'slam' ? 'sweep' : 'last';
    Object.assign(enemy, { state: 'tired', stateTick: 0, stateTicks: spec.tired });
    events.push({ type: 'tired', id: enemy.id });
  }
}

function fall(run, events) {
  const { hero, story, tuning, stepTick: tick } = run, spec = tuning.temple.fall;
  const { from } = story, { sea } = SPOTS;
  // The throw clears the ledge while the hero is still rising.
  const lift = smoothstep(0, spec.push, tick);
  const drift = clamp(tick / spec.sea, 0, 1);
  const along = lift * mix(.85, 1, drift);
  const top = from.y + spec.lift;
  hero.x = mix(from.x, sea.x, along);
  hero.z = mix(from.z, sea.z, along);
  if (tick <= spec.push) hero.y = from.y + spec.lift * lift;
  else if (tick <= spec.sea) hero.y = mix(top, SEA, ((tick - spec.push) / (spec.sea - spec.push)) ** 2);
  else hero.y = SEA - spec.sink * smoothstep(spec.sea, spec.ticks, tick);
  hero.air++;
  hero.vx = (hero.x - hero.px) * 60;
  hero.vz = (hero.z - hero.pz) * 60;
  hero.vy = (hero.y - hero.py) * 60;
  const index = spec.dark.indexOf(tick);
  if (index !== -1) {
    story.lights[index] = 0;
    events.push({ type: 'dark', index });
  }
  if (tick === spec.sea) events.push({ type: 'sea', ...position(hero) });
  if (tick === spec.ticks) {
    run.status = 'won';
    events.push({ type: 'won' });
  }
}

function update(run, events) {
  if (run.stepName === 'climb' || run.stepName === 'fight') crumbleStairs(run, events);
  keepNorth(run);
  if (run.stepName === 'climb' && distance(run.hero, fight) <= run.tuning.temple.fight.enter) {
    changeStep(run, 'fight', events);
    spawnShades(run, 1, events);
  } else if (run.stepName === 'fight') shades(run, events);
  else if (run.stepName === 'terrace') fires(run, events);
  else if (run.stepName === 'shadow') shadowFight(run, events);
  else if (run.stepName === 'fall') fall(run, events);
}

export const temple = {
  name: 'temple', steps, rules: { jump: true, hearts: false, fire: true, push: 1.1 }, ...ground, start, setup, update,
  // No card can be won here.
  kept: ({ cards }) => cards.length ? null : {}
};
