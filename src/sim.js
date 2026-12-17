import { PLACES, clamp, raycast, slide } from './world.js';
import { TUNING } from './tuning.js';
import { deal } from './cards.js';
import { initialMirrors, trace } from './puzzle.js';
import {
  addEnemy, body, clearRay, damage, distance, enemyImpacts, facing, facingToward,
  flinch, guarded, hittable, moveEnemies, position, radians, rayDisc, separateBodies, touches
} from './enemies.js';

export const DT = 1 / 60;
const steps = ['grass', 'puzzle', 'court', 'warden', 'end'];
const reached = (name, target) => steps.indexOf(name) >= steps.indexOf(target);
const rosters = [['blob', 'blob', 'blob', 'raider'], ['blob', 'raider', 'tusker']];
const clock = keys => Object.fromEntries(keys.map(key => [key, 0]));

function heroAt(run) {
  const place = PLACES[run.stepName] ?? (run.stepName === 'grass' ? PLACES.start : PLACES.warden);
  const maxHearts = run.tuning.hero.hearts + (run.cards.includes('heart') ? run.tuning.cards.heart : 0);
  return {
    ...place, px: place.x, pz: place.z, vx: 0, vz: 0, hearts: maxHearts, maxHearts, immune: 0,
    state: 'move', stateTick: 0, strikeIndex: 0, strikePhase: 'windup', dashCooldown: 0, ramp: 0,
    touched: [], mirrorTurned: false, windSent: false
  };
}

function solids(run) {
  run.solids = [];
  if (!reached(run.stepName, 'warden') || run.enemies.some(e => e.state === 'wake')) {
    run.solids.push({ ...PLACES.statue, r: 1, name: 'statue' });
  }
  if (['rising', 'shut'].includes(run.chests.big)) run.solids.push({ ...PLACES.bigChest, r: .9 });
}

function spawnWave(run, index, events) {
  run.wave = index;
  run.stageAt = null;
  events.push({ type: 'wave', index });
  const farEnough = PLACES.spawns.filter(p => distance(p, run.hero) >= 4);
  rosters[index - 1].forEach((type, i) => addEnemy(run, type, farEnough[i], 'spawn', events));
}

function resetEncounter(run, events) {
  run.hero = heroAt(run);
  run.enemies = [];
  run.marks = [];
  run.projectiles = [];
  run.buttons = { strike: false, dash: false };
  run.buffer = { strike: false, dash: false };
  run.lastImpact = -run.tuning.enemy.gap;
  run.stageAt = null;
  run.wave = 0;
  run.freeze = 0;
  run.offer = null;
  if (run.stepName === 'grass') {
    for (const blob of PLACES.blobs) addEnemy(run, 'blob', blob, 'sleep', events);
  } else if (run.stepName === 'court') {
    if (run.chests.big !== 'open' && run.chests.big !== 'gone') run.chests.big = 'hidden';
    spawnWave(run, 1, events);
  } else if (run.stepName === 'warden') {
    addEnemy(run, 'warden', PLACES.statue, 'wake', events);
    events.push({ type: 'wake' });
  }
  solids(run);
}

export function createRun({ seed = 1, step = 'grass', firstVisit = false, tuning = TUNING } = {}) {
  const solved = reached(step, 'court');
  const cards = solved ? [deal(seed, [])[0]] : [];
  if (reached(step, 'warden')) cards.push(deal(seed, cards)[0]);
  const mirrors = solved ? { A: 7, B: 3 } : initialMirrors(seed, firstVisit);
  const gates = { front: solved ? 'open' : 'shut', court: 'shut', far: step === 'end' ? 'open' : 'shut' };
  const run = {
    seed, tuning, tick: 0, status: 'play', stepName: step, stepTick: 0, nextId: 1, reducedMotion: false,
    gates, gateTick: clock(['front', 'court', 'far']), mirrors, mirrorTick: clock(['A', 'B']),
    beam: trace(mirrors, gates), solved,
    chests: { small: solved ? 'open' : 'shut', big: reached(step, 'warden') ? 'gone' : 'hidden' },
    chestTick: clock(['small', 'big']), cards, lastHit: null,
    stats: { ticks: 0, hitsTaken: 0, deaths: 0, strikes: 0 }, downTick: 0
  };
  resetEncounter(run, []);
  return run;
}

function gate(run, name, value, events) {
  if (run.gates[name] === value) return;
  run.gates[name] = value;
  run.gateTick[name] = 0;
  run.beam = trace(run.mirrors, run.gates);
  if (value !== 'opening') events.push({ type: 'gate', name, open: value === 'open' });
}

function changeStep(run, name, events) {
  run.stepName = name;
  run.stepTick = 0;
  events.push({ type: 'step', name });
}

function heal(run, amount, events) {
  const { hero } = run;
  const restored = Math.min(amount, hero.maxHearts - hero.hearts);
  hero.hearts += restored;
  if (restored) events.push({ type: 'heal', amount: restored });
}

function openChest(run, which, point, events) {
  run.chests[which] = 'open';
  run.chestTick[which] = 0;
  run.status = 'choosing';
  run.offer = deal(run.seed, run.cards);
  run.buffer = { strike: false, dash: false };
  solids(run);
  events.push({ type: 'chest', which, ...position(point) }, { type: 'offer' });
}

export function choose(run, index) {
  if (run.status !== 'choosing' || !Number.isInteger(index) || !run.offer[index]) return [];
  const id = run.offer[index], events = [{ type: 'card', id }];
  run.cards.push(id);
  run.offer = null;
  run.status = 'play';
  if (id === 'heart') {
    run.hero.maxHearts += run.tuning.cards.heart;
    heal(run, run.tuning.cards.heart, events);
  }
  if (run.cards.length === 1) gate(run, 'court', 'opening', events);
  else {
    run.chests.big = 'gone';
    run.chestTick.big = 0;
    run.stageAt = run.tick + run.tuning.stage.wakePause;
  }
  solids(run);
  return events;
}

function progress(run, events) {
  const { hero, tuning } = run, stage = tuning.stage;
  if (run.stepName === 'grass' && hero.z < PLACES.puzzleLine) changeStep(run, 'puzzle', events);
  if (run.gates.front === 'opening' && run.gateTick.front >= stage.gate) gate(run, 'front', 'open', events);
  if (run.gates.court === 'opening' && run.gateTick.court >= stage.gate) gate(run, 'court', 'open', events);
  if (run.stepName === 'puzzle') {
    if (run.gates.front === 'open' && run.chests.small === 'shut' && distance(hero, PLACES.chest) <= stage.chestReach) {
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
    if (run.wave > 0 && !run.enemies.some(body)) {
      events.push({ type: 'waveClear', index: run.wave });
      if (run.wave === 1) {
        run.wave = 0;
        heal(run, 1, events);
        run.stageAt = run.tick + stage.wavePause;
      } else {
        run.wave = 0;
        if (run.chests.big === 'gone') run.stageAt = run.tick + stage.wakePause;
        else {
          run.chests.big = 'rising';
          run.chestTick.big = 0;
          solids(run);
          slide(hero, 0, 0, tuning.hero.radius, run.gates, run.solids);
        }
      }
    }
    if (run.stageAt === run.tick) {
      if (run.chests.big === 'hidden') spawnWave(run, 2, events);
      else {
        changeStep(run, 'warden', events);
        run.stageAt = null;
        run.projectiles = [];
        heal(run, hero.maxHearts, events);
        addEnemy(run, 'warden', PLACES.statue, 'wake', events);
        events.push({ type: 'wake' });
      }
    }
    if (run.chests.big === 'rising' && run.chestTick.big >= stage.chestRise) run.chests.big = 'shut';
    if (run.chests.big === 'shut' && distance(hero, PLACES.bigChest) <= stage.chestReach) {
      openChest(run, 'big', PLACES.bigChest, events);
    }
  } else if (run.stepName === 'warden' && run.enemies.some(e => e.type === 'warden' && e.state === 'dead')) {
    gate(run, 'far', 'open', events);
    changeStep(run, 'end', events);
  } else if (run.stepName === 'end' && run.stepTick >= stage.win) {
    run.status = 'won';
    events.push({ type: 'won' });
  }
  solids(run);
}

function readButtons(run, input) {
  for (const name of ['strike', 'dash']) {
    const pressed = Boolean(input[name]);
    if (pressed && !run.buttons[name]) run.buffer[name] = true;
    run.buttons[name] = pressed;
  }
}

function swordShape(run) {
  const { hero, tuning } = run;
  const { sword, cards } = tuning;
  const edge = run.cards.includes('edge');
  return {
    kind: 'sector', ...position(hero), ...facing(hero), r: sword.reach + (edge ? cards.edgeReach : 0),
    half: radians((sword.arcs[hero.strikeIndex] + (edge ? cards.edgeArc : 0)) / 2)
  };
}

function nearestMirror(run, shape) {
  const reach = { ...shape, r: shape.r + .35 };
  return [['A', PLACES.mirrorA], ['B', PLACES.mirrorB]]
    .filter(([name, point]) => touches(reach, point, .62) && clearRay(run, shape, point, ['mirror' + name]))
    .sort((a, b) => distance(shape, a[1]) - distance(shape, b[1]))[0];
}

function startStrike(run, index, events) {
  const { hero, tuning } = run, spec = tuning.sword;
  Object.assign(hero, { state: 'strike', stateTick: 0, strikeIndex: index, strikePhase: 'windup',
    ramp: 0, touched: [], mirrorTurned: false, windSent: false });
  let best = spec.aimRange + 1e-9, target;
  const shape = swordShape(run);
  for (const e of run.enemies) {
    const gap = distance(hero, e), { fx, fz } = facingToward(hero, e);
    if (!hittable(e) || gap >= best || gap > shape.r + spec.advance + e.radius ||
      fx * hero.fx + fz * hero.fz < Math.cos(radians(spec.aimAngle)) || !clearRay(run, hero, e)) continue;
    best = gap;
    target = e;
  }
  if (target) {
    const aim = facingToward(hero, target);
    const projected = direction => {
      const point = slide(position(hero), direction.fx * spec.advance, direction.fz * spec.advance,
        tuning.hero.radius, run.gates, run.solids);
      return { ...shape, ...position(point), ...direction };
    };
    const intended = !run.solved && nearestMirror(run, projected(facing(hero)));
    if (!intended || nearestMirror(run, projected(aim))?.[0] === intended[0]) Object.assign(hero, aim);
  }
  slide(hero, hero.fx * spec.advance, hero.fz * spec.advance, tuning.hero.radius, run.gates, run.solids);
  run.buffer.strike = false;
  events.push({ type: 'windup', index });
}

function moveHero(run, input, events) {
  const { hero, tuning, buffer } = run;
  const size = Math.hypot(input.x ?? 0, input.z ?? 0), scale = Math.max(1, size);
  const x = (input.x ?? 0) / scale, z = (input.z ?? 0) / scale;
  let firstActive = false, next = 0;
  if (hero.state === 'dash' && hero.stateTick >= tuning.dash.time) {
    // Never ends inside a body: it carries on a little until you are through.
    const inside = run.enemies.some(e => body(e) && distance(hero, e) < tuning.hero.radius + e.radius - 1e-8);
    if (!inside || hero.dashBlocked || hero.stateTick >= tuning.dash.time + tuning.dash.carry) Object.assign(hero, { state: 'move', stateTick: 0 });
  }
  if (hero.state === 'bounce' && hero.stateTick >= tuning.sword.bounce) Object.assign(hero, { state: 'move', stateTick: 0 });
  if (hero.state === 'strike') {
    const times = run.cards.includes('quick') ? tuning.sword.quick : tuning.sword.times;
    const [windup, active, recovery] = times[hero.strikeIndex];
    firstActive = hero.stateTick === windup;
    hero.strikePhase = hero.stateTick < windup ? 'windup' : hero.stateTick < windup + active ? 'active' : 'recovery';
    if (hero.stateTick >= windup + active + recovery) {
      next = (hero.strikeIndex + 1) % 3;
      Object.assign(hero, { state: 'move', stateTick: 0 });
    }
  }
  if (hero.state === 'move' && size) Object.assign(hero, { fx: x / Math.min(1, size), fz: z / Math.min(1, size) });
  const recovering = hero.state === 'strike' && hero.strikePhase === 'recovery';
  if (buffer.dash && !hero.dashCooldown && (hero.state === 'move' || recovering)) {
    if (size) Object.assign(hero, { fx: x / Math.min(1, size), fz: z / Math.min(1, size) });
    Object.assign(hero, { state: 'dash', stateTick: 0, dashCooldown: tuning.dash.cooldown, ramp: 0, dashBlocked: false });
    buffer.dash = buffer.strike = false;
    events.push({ type: 'dash', ...position(hero), ...facing(hero) });
  } else if (hero.state === 'move' && buffer.strike) startStrike(run, next, events);
  if (hero.state === 'dash' && !hero.dashBlocked) {
    const stride = tuning.dash.distance / tuning.dash.time;
    const intended = { x: hero.x + hero.fx * stride, z: hero.z + hero.fz * stride };
    slide(hero, hero.fx * stride, hero.fz * stride, tuning.hero.radius, run.gates, run.solids);
    hero.dashBlocked = hero.hit && distance(hero, intended) > 1e-7;
  } else if (hero.state === 'move' || recovering && hero.state === 'strike') {
    const speed = tuning.hero.speed * DT * Math.min((hero.ramp + .5) / tuning.hero.ramp, 1);
    hero.ramp = size ? Math.min(hero.ramp + 1, tuning.hero.ramp) : 0;
    slide(hero, x * speed, z * speed, tuning.hero.radius, run.gates, run.solids);
  }
  return firstActive;
}

function turnMirror(run, shape, events) {
  if (run.solved || run.hero.mirrorTurned) return;
  const mirror = nearestMirror(run, shape);
  if (!mirror) return;
  const [name, point] = mirror, old = run.beam.fed;
  run.hero.mirrorTurned = true;
  run.mirrors[name] = (run.mirrors[name] + 1) % 8;
  run.mirrorTick[name] = 0;
  run.beam = trace(run.mirrors, run.gates);
  events.push({ type: 'mirror', name, ...position(point) });
  for (const key of ['A', 'B', 'eye']) if (run.beam.fed[key] && !old[key]) events.push({ type: 'fed', name: key });
  if (run.beam.fed.eye) {
    run.solved = true;
    gate(run, 'front', 'opening', events);
    events.push({ type: 'solved' });
  }
}

function swordContact(run, firstActive, events) {
  const { hero, tuning } = run;
  if (hero.state !== 'strike' || hero.strikePhase !== 'active') return;
  const index = hero.strikeIndex, shape = swordShape(run);
  if (firstActive) {
    events.push({ type: 'swing', index, ...position(hero), ...facing(hero), reach: shape.r, half: shape.half });
    run.stats.strikes++;
  }
  turnMirror(run, shape, events);
  let bounced = false;
  for (const e of run.enemies) {
    if (!hittable(e) || hero.touched.includes(e.id) || !touches(shape, e, e.radius) || !clearRay(run, shape, e)) continue;
    hero.touched.push(e.id);
    const stopped = guarded(run, e);
    bounced ||= stopped;
    const hit = { type: 'hit', guarded: stopped, id: e.id, enemyType: e.type, ...position(e), index, ...facing(hero) };
    events.push(hit);
    hit.damage = damage(run, e, tuning.sword.damage[index], events);
    hit.killed = !e.hp;
    run.freeze = Math.max(run.freeze, tuning.sword.freeze[index]);
    if (e.hp) {
      flinch(run, e, hero.fx, hero.fz, events);
      if (run.cards.includes('ember')) {
        if (!e.burn) {
          e.burnAt = run.tick + tuning.cards.emberGap;
          events.push({ type: 'burn', id: e.id });
        }
        e.burn = tuning.cards.emberTime;
        e.burnUntil = run.tick + e.burn;
      }
    }
    if (index === 2 && !hero.windSent && run.cards.includes('wind')) {
      hero.windSent = true;
      const origin = { ...position(hero), ...facing(hero) };
      run.projectiles.push({ id: run.nextId++, kind: 'wind', ...origin, left: tuning.cards.windRange });
      events.push({ type: 'wind', ...origin });
    }
  }
  if (bounced) {
    // The blade springs back from a guard: for a moment you can neither step, strike nor dash.
    Object.assign(hero, { state: 'bounce', stateTick: 0, ramp: 0 });
    run.buffer = { strike: false, dash: false };
    events.push({ type: 'bounce', ...position(hero), ...facing(hero) });
  }
}

function cardContacts(run, events) {
  const { hero, tuning } = run, spec = tuning.cards;
  if (hero.state === 'dash') {
    if (run.cards.includes('storm') && Math.hypot(hero.x - hero.px, hero.z - hero.pz) > 1e-8) {
      const start = { x: hero.px, z: hero.pz };
      for (const e of run.enemies) {
        if (!hittable(e) || run.tick < e.stormAt) continue;
        const relative = { x: hero.x - e.x + e.px, z: hero.z - e.z + e.pz };
        const length = distance(start, relative), { fx, fz } = facingToward({ ...start, ...facing(hero) }, relative);
        if (rayDisc(start.x, start.z, fx, fz, length, { x: e.px, z: e.pz }, e.radius + tuning.hero.radius) > length ||
          !clearRay(run, hero, e)) continue;
        e.stormAt = run.tick + spec.stormGap;
        events.push({ type: 'dashHit', id: e.id, ...position(e) });
        damage(run, e, spec.stormDamage, events);
      }
    }
  }
  for (const p of run.projectiles) {
    const travel = Math.min(spec.windSpeed * DT, p.left);
    let limit = raycast(p.x, p.z, p.fx, p.fz, travel, run.gates), target;
    for (const c of run.solids) limit = Math.min(limit, rayDisc(p.x, p.z, p.fx, p.fz, travel, c, c.r));
    const wall = limit;
    for (const e of run.enemies) {
      if (!hittable(e)) continue;
      const contact = rayDisc(p.x, p.z, p.fx, p.fz, limit, e, e.radius);
      if (contact < limit || contact === limit && !target && wall === travel) {
        target = e;
        limit = contact;
      }
    }
    if (target) {
      events.push({ type: 'windHit', id: target.id, ...position(target) });
      damage(run, target, spec.windDamage, events);
    }
    p.x += p.fx * limit;
    p.z += p.fz * limit;
    p.left = target || wall < travel ? 0 : p.left - travel;
  }
  run.projectiles = run.projectiles.filter(p => p.left > 1e-8);
  for (const e of run.enemies) {
    if (!hittable(e) || !e.burn) continue;
    e.burn = e.burnUntil - run.tick;
    if (run.tick === e.burnAt) {
      e.burnAt += spec.emberGap;
      damage(run, e, 1, events);
    }
  }
}

function hurt(run, e, mark, events) {
  const { hero, tuning } = run;
  if (hero.immune || hero.state === 'dash' && hero.stateTick < tuning.dash.time || run.status !== 'play') return false;
  const push = facingToward({ ...mark, ...facing(e) }, hero);
  hero.hearts--;
  hero.immune = tuning.hero.immune;
  run.stats.hitsTaken++;
  run.lastHit = { type: e.type, move: e.move ?? e.type };
  events.push({ type: 'hurt', ...position(hero), ...push, by: e.type });
  slide(hero, push.fx * .45, push.fz * .45, tuning.hero.radius, run.gates, run.solids);
  if (!hero.hearts) {
    Object.assign(hero, { state: 'down', stateTick: 0 });
    run.status = 'down';
    run.downTick = 0;
    run.freeze = 0;
    run.stats.deaths++;
    events.push({ type: 'down' });
  }
  return true;
}

export function step(run, input = {}) {
  const events = [];
  if (run.status === 'choosing' || run.status === 'won') return events;
  if (run.status === 'play') readButtons(run, input);
  if (run.freeze > 0) {
    run.freeze--;
    return events;
  }
  run.tick++;
  run.stats.ticks++;
  if (run.status === 'down') {
    for (const p of [run.hero, ...run.enemies]) Object.assign(p, { px: p.x, pz: p.z });
    Object.assign(run.hero, { vx: 0, vz: 0 });
    run.hero.stateTick++;
    if (++run.downTick >= run.tuning.stage.retry) {
      run.status = 'play';
      run.stepTick = 0;
      events.push({ type: 'retry', step: run.stepName });
      resetEncounter(run, events);
    }
    return events;
  }
  const { hero } = run;
  run.stepTick++;
  for (const timers of [run.gateTick, run.mirrorTick, run.chestTick]) for (const key of Object.keys(timers)) timers[key]++;
  if (hero.immune) hero.immune--;
  if (hero.dashCooldown) hero.dashCooldown--;
  Object.assign(hero, { px: hero.x, pz: hero.z });
  const firstActive = moveHero(run, input, events);
  moveEnemies(run, events);
  solids(run);
  separateBodies(run);
  swordContact(run, firstActive, events);
  cardContacts(run, events);
  enemyImpacts(run, (e, mark) => hurt(run, e, mark, events), events);
  separateBodies(run);
  hero.vx = (hero.x - hero.px) / DT;
  hero.vz = (hero.z - hero.pz) / DT;
  if (run.status === 'play') {
    hero.stateTick++;
    progress(run, events);
  }
  return events;
}
