import { deal } from '../../cards.js';
import { addEnemy, body, clearRay, distance, position, touches } from '../../enemies.js';
import { changeStep, gate as setGate, heal, offer } from '../../script.js';
import { ground, PLACES } from './land.js';
import { initialMirrors, trace } from './puzzle.js';

const steps = ['grass', 'puzzle', 'court', 'warden', 'end'];
const reached = (name, target) => steps.indexOf(name) >= steps.indexOf(target);
const rosters = [['blob', 'blob', 'blob', 'raider'], ['blob', 'raider', 'tusker']];
const clock = keys => Object.fromEntries(keys.map(key => [key, 0]));

function start(step, from) {
  if (step === 'grass' && from === 'shore') return PLACES.shore;
  return PLACES[step] ?? (step === 'grass' ? PLACES.start : PLACES.warden);
}

function solids(run) {
  const solids = [];
  if (!reached(run.stepName, 'warden') || run.enemies.some(e => e.state === 'wake')) {
    solids.push({ ...PLACES.statue, r: 1, name: 'statue' });
  }
  if (['rising', 'shut'].includes(run.story.chests.big)) solids.push({ ...PLACES.bigChest, r: .9 });
  return solids;
}

function spawnWave(run, index, events) {
  run.story.wave = index;
  run.story.stageAt = null;
  events.push({ type: 'wave', index });
  const farEnough = PLACES.spawns.filter(p => distance(p, run.hero) >= 4);
  rosters[index - 1].forEach((type, i) => addEnemy(run, type, farEnough[i], 'spawn', events));
}

function setup(run, step, events) {
  run.story.stageAt = null;
  run.story.wave = 0;
  if (step === 'grass') {
    for (const blob of PLACES.blobs) addEnemy(run, 'blob', blob, 'sleep', events, { leashed: true });
  } else if (step === 'court') {
    if (run.story.chests.big !== 'open' && run.story.chests.big !== 'gone') run.story.chests.big = 'hidden';
    spawnWave(run, 1, events);
  } else if (step === 'warden') {
    addEnemy(run, 'warden', PLACES.statue, 'wake', events);
    events.push({ type: 'wake' });
  }
}

function story(run, { firstVisit, checkpoint }) {
  const { seed, stepName: step } = run;
  const solved = checkpoint?.solved ?? reached(step, 'court');
  if (!checkpoint && solved) {
    run.cards.push(deal(seed, run.cards)[0]);
    if (reached(step, 'warden')) run.cards.push(deal(seed, run.cards)[0]);
  }
  // The gentle first puzzle stays gentle when a checkpoint brings it back.
  const gentle = !solved && (checkpoint ? checkpoint.gentle : firstVisit);
  const mirrors = solved ? { A: 7, B: 3 } : initialMirrors(seed, gentle);
  run.gates = {
    front: solved ? 'open' : 'shut',
    court: step === 'puzzle' && run.cards.length ? 'open' : 'shut',
    far: step === 'end' ? 'open' : 'shut'
  };
  run.gateTick = clock(['front', 'court', 'far']);
  return {
    mirrors, mirrorTick: clock(['A', 'B']), beam: trace(mirrors, run.gates), solved,
    chests: checkpoint?.chests ?? { small: solved ? 'open' : 'shut', big: reached(step, 'warden') ? 'gone' : 'hidden' },
    chestTick: clock(['small', 'big']), wave: 0, stageAt: null, mirrorSwing: 0, gentle
  };
}

// A chest counts as opened once its card is taken.
const chestsOf = ({ length }) => ({ small: length ? 'open' : 'shut', big: length === 2 ? 'gone' : 'hidden' });

function keep(run) {
  return { solved: run.story.solved, gentle: run.story.gentle && !run.story.solved, chests: chestsOf(run.cards) };
}

function kept({ step, cards, solved, gentle = false, chests }) {
  const { length } = cards;
  if (typeof solved !== 'boolean' || typeof gentle !== 'boolean' || gentle && solved || !chests || typeof chests !== 'object' || Array.isArray(chests)) return null;
  const min = reached(step, 'warden') ? 2 : reached(step, 'court') ? 1 : 0;
  const max = reached(step, 'court') ? 2 : step === 'puzzle' ? 1 : 0;
  if (length < min || length > max || !solved && length || step === 'grass' && solved) return null;
  const { small, big } = chestsOf(cards);
  return chests.small === small && chests.big === big ? { solved, gentle, chests: { small, big } } : null;
}

function gate(run, name, value, events) {
  if (run.gates[name] === value) return;
  setGate(run, name, value, events);
  run.story.beam = trace(run.story.mirrors, run.gates);
}

function openChest(run, which, point, events) {
  run.story.chests[which] = 'open';
  run.story.chestTick[which] = 0;
  events.push({ type: 'chest', which, ...position(point) });
  offer(run, events);
}

function onChoose(run, id, events) {
  if (id === 'heart') {
    run.hero.maxHearts += run.tuning.cards.heart;
    heal(run, run.tuning.cards.heart, events);
  }
  if (run.cards.length === 1) gate(run, 'court', 'open', events);
  else {
    run.story.chests.big = 'gone';
    run.story.chestTick.big = 0;
    run.story.stageAt = run.tick + run.tuning.stage.wakePause;
  }
}

function update(run, events) {
  const { mirrorTick, chestTick } = run.story;
  const turned = events.find(e => e.type === 'mirror')?.name;
  for (const key of Object.keys(mirrorTick)) if (key !== turned) mirrorTick[key]++;
  for (const key of Object.keys(chestTick)) chestTick[key]++;
  if (run.status !== 'play') return;
  const { hero, tuning } = run, stage = tuning.stage;
  if (run.stepName === 'grass' && hero.z < PLACES.puzzleLine) changeStep(run, 'puzzle', events);
  if (run.gates.front === 'opening' && run.gateTick.front >= stage.gate) gate(run, 'front', 'open', events);
  if (run.stepName === 'puzzle') {
    if (run.gates.front === 'open' && run.story.chests.small === 'shut' && distance(hero, PLACES.chest) <= stage.chestReach) {
      openChest(run, 'small', PLACES.chest, events);
    } else if (run.cards.length && hero.z < PLACES.courtLine) {
      changeStep(run, 'court', events);
      gate(run, 'court', 'shut', events);
      run.enemies = [];
      run.marks = [];
      run.projectiles = [];
      run.lastImpact = -tuning.enemy.gap;
      heal(run, hero.maxHearts, events);
      spawnWave(run, 1, events);
    }
  } else if (run.stepName === 'court') {
    if (run.story.wave > 0 && !run.enemies.some(body)) {
      events.push({ type: 'waveClear', index: run.story.wave });
      if (run.story.wave === 1) {
        run.story.wave = 0;
        heal(run, 1, events);
        run.story.stageAt = run.tick + stage.wavePause;
      } else {
        run.story.wave = 0;
        if (run.story.chests.big === 'gone') run.story.stageAt = run.tick + stage.wakePause;
        else {
          run.story.chests.big = 'rising';
          run.story.chestTick.big = 0;
          run.solids = solids(run);
          ground.slide(hero, 0, 0, tuning.hero.radius, run.gates, run.solids);
        }
      }
    }
    if (run.story.stageAt === run.tick) {
      if (run.story.chests.big === 'hidden') spawnWave(run, 2, events);
      else {
        changeStep(run, 'warden', events);
        run.story.stageAt = null;
        run.projectiles = [];
        heal(run, hero.maxHearts, events);
        addEnemy(run, 'warden', PLACES.statue, 'wake', events);
        events.push({ type: 'wake' });
      }
    }
    if (run.story.chests.big === 'rising' && run.story.chestTick.big >= stage.chestRise) run.story.chests.big = 'shut';
    if (run.story.chests.big === 'shut' && distance(hero, PLACES.bigChest) <= stage.chestReach) {
      openChest(run, 'big', PLACES.bigChest, events);
    }
  } else if (run.stepName === 'warden' && run.enemies.some(e => e.type === 'warden' && e.state === 'dead')) {
    gate(run, 'far', 'open', events);
    changeStep(run, 'end', events);
  } else if (run.stepName === 'end' && run.stepTick >= stage.win) {
    run.status = 'won';
    events.push({ type: 'won' });
  }
}

function nearestMirror(run, shape) {
  const reach = { ...shape, r: shape.r + .35 };
  return [['A', PLACES.mirrorA], ['B', PLACES.mirrorB]]
    .filter(([name, point]) => touches(reach, point, .62) && clearRay(run, shape, point, ['mirror' + name]))
    .sort((a, b) => distance(shape, a[1]) - distance(shape, b[1]))[0];
}

function aim(run, shape) {
  if (!run.story.solved) return nearestMirror(run, shape)?.[0];
}

function contact(run, shape, events) {
  if (run.story.solved || run.story.mirrorSwing === run.stats.strikes) return;
  const mirror = nearestMirror(run, shape);
  if (!mirror) return;
  const [name, point] = mirror, old = run.story.beam.fed;
  run.story.mirrorSwing = run.stats.strikes;
  run.story.mirrors[name] = (run.story.mirrors[name] + 1) % 8;
  run.story.mirrorTick[name] = 0;
  run.story.beam = trace(run.story.mirrors, run.gates);
  events.push({ type: 'mirror', name, ...position(point) });
  for (const key of ['A', 'B', 'eye']) if (run.story.beam.fed[key] && !old[key]) events.push({ type: 'fed', name: key });
  if (run.story.beam.fed.eye) {
    run.story.solved = true;
    gate(run, 'front', 'opening', events);
    events.push({ type: 'solved' });
  }
}

export const meadow = {
  name: 'meadow', steps, rules: { jump: true, hearts: true, fire: false, push: .45 }, ...ground,
  start, setup, update, onChoose, aim, contact, story, solids, keep, kept
};
