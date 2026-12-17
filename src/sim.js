import { STRIDE } from './geometry.js';
import { groundOf } from './levels/ground.js';
import { LEVELS, levelOf } from './levels/index.js';
import { CARDS } from './cards.js';
import { dropPresses } from './script.js';
import { TUNING } from './tuning.js';
import {
  body, clearRay, damage, distance, enemyImpacts, facing, facingToward,
  flinch, hittable, moveEnemies, position, radians, rayDisc, separateBodies, touches
} from './enemies.js';

export { dropPresses };
export const DT = 1 / 60;

function heroAt(run, from) {
  const level = levelOf(run), place = level.start(run.stepName, from);
  const y = level.height(place.x, place.z);
  const maxHearts = run.tuning.hero.hearts + (run.cards.includes('heart') ? run.tuning.cards.heart : 0);
  return {
    ...place, px: place.x, pz: place.z, vx: 0, vz: 0, hearts: maxHearts, maxHearts, immune: 0,
    y, py: y, vy: 0, air: 0, leap: false, airDash: false, safe: position(place),
    state: 'move', stateTick: 0, strikeIndex: 0, strikePhase: 'windup', dashCooldown: 0, ramp: 0,
    touched: [], windSent: false, dashSafe: position(place)
  };
}

function resetEncounter(run, events, from) {
  run.hero = heroAt(run, from);
  run.enemies = [];
  run.marks = [];
  run.projectiles = [];
  run.buttons = { strike: false, dash: false, jump: false };
  dropPresses(run);
  run.lastImpact = -run.tuning.enemy.gap;
  run.freeze = 0;
  run.offer = null;
  levelOf(run).setup(run, run.stepName, events);
  run.solids = levelOf(run).solids?.(run) ?? [];
}

export function checkpoint(run) {
  const { level, seed, stepName, cards } = run;
  return { v: 1, level, seed, step: stepName, cards: [...cards], ...levelOf(run).keep?.(run) };
}

export function readCheckpoint(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { v, level, seed, step, cards } = value;
  if (v !== 1 || typeof level !== 'string' || !Object.hasOwn(LEVELS, level) ||
    !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff || !Array.isArray(cards)) return null;
  const { steps, kept } = LEVELS[level];
  if (!steps.includes(step) || new Set(cards).size !== cards.length ||
    cards.some(id => !CARDS.some(card => card.id === id))) return null;
  const own = kept(value);
  return own && { v, level, seed, step, cards: [...cards], ...own };
}

export function createRun({ seed = 1, level = 'meadow', step, from, firstVisit = false, tuning = TUNING, checkpoint } = {}) {
  const saved = readCheckpoint(checkpoint);
  if (saved) {
    ({ seed, level, step } = saved);
    from = undefined;
    firstVisit = false;
  }
  const levelSpec = LEVELS[level];
  const run = {
    level, seed, tuning, tick: 0, status: 'play', stepName: step ?? levelSpec.steps[0], stepTick: 0,
    nextId: 1, reducedMotion: false, pace: 1, gates: {}, gateTick: {}, cards: saved?.cards ?? [], lastHit: null,
    stats: { ticks: 0, hitsTaken: 0, deaths: 0, strikes: 0 }, downTick: 0
  };
  run.story = levelSpec.story?.(run, { from, firstVisit, checkpoint: saved }) ?? {};
  resetEncounter(run, [], from);
  return run;
}

export function choose(run, index) {
  if (run.status !== 'choosing' || !Number.isInteger(index) || !run.offer[index]) return [];
  const id = run.offer[index], events = [{ type: 'card', id }];
  run.cards.push(id);
  run.offer = null;
  run.status = 'play';
  const level = levelOf(run);
  level.onChoose?.(run, id, events);
  run.solids = level.solids?.(run) ?? [];
  events.push({ type: 'checkpoint' });
  return events;
}

function readButtons(run, input) {
  const accepting = run.hero.state !== 'held' && run.hero.state !== 'fallen';
  for (const name of ['strike', 'dash']) {
    const pressed = Boolean(input[name]);
    if (accepting && pressed && !run.buttons[name]) run.buffer[name] = true;
    run.buttons[name] = pressed;
  }
  const jump = Boolean(input.jump);
  if (accepting && jump && !run.buttons.jump && levelOf(run).rules.jump) run.buffer.jump = run.tuning.jump.keep;
  run.buttons.jump = jump;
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

function startStrike(run, index, events) {
  const { hero, tuning } = run, spec = tuning.sword;
  Object.assign(hero, { state: 'strike', stateTick: 0, strikeIndex: index, strikePhase: 'windup',
    ramp: 0, touched: [], windSent: false });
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
      const point = groundOf(run).slide(position(hero), direction.fx * spec.advance, direction.fz * spec.advance,
        tuning.hero.radius, run.gates, run.solids);
      return { ...shape, ...position(point), ...direction };
    };
    const { aim: levelAim } = levelOf(run);
    const intended = levelAim?.(run, projected(facing(hero)));
    if (!intended || levelAim(run, projected(aim)) === intended) Object.assign(hero, aim);
  }
  const start = position(hero);
  groundOf(run).slide(hero, hero.fx * spec.advance, hero.fz * spec.advance, tuning.hero.radius, run.gates, run.solids);
  if (levelOf(run).hole(hero.x, hero.z, run)) Object.assign(hero, start);
  run.buffer.strike = false;
  events.push({ type: 'windup', index });
}

function gravity(jump) {
  return 8 * jump.apex / jump.air ** 2;
}

function startJump(run, events) {
  const { hero, tuning, buffer } = run;
  // Undo the drop during grace so the jump starts at the lip.
  hero.y -= hero.vy * DT * (hero.air - 1) / 2;
  Object.assign(hero, { vy: gravity(tuning.jump) * (tuning.jump.air - 1) / (2 * DT), air: 0, leap: true });
  buffer.jump = 0;
  events.push({ type: 'jump', ...position(hero) });
}

function dashStride(run) {
  const { hero, tuning, gates, solids } = run, { slide } = groundOf(run);
  const stride = tuning.dash.distance / tuning.dash.time;
  const dx = hero.fx * stride, dz = hero.fz * stride, hole = levelOf(run).hole;
  const intended = { x: hero.x + dx, z: hero.z + dz };
  if (hero.airDash) {
    slide(hero, dx, dz, tuning.hero.radius, gates, solids);
    hero.dashBlocked = hero.hit && distance(hero, intended) > 1e-7;
    return;
  }
  // Check the same small steps as slide, including any turn along a wall.
  const count = Math.ceil(stride / STRIDE);
  let hit = false;
  for (let i = 0; i < count; i++) {
    const point = slide(position(hero), dx / count, dz / count, tuning.hero.radius, gates, solids);
    if (hole(point.x, point.z, run)) {
      hero.dashBlocked = true;
      break;
    }
    Object.assign(hero, position(point));
    hit ||= point.hit;
  }
  hero.hit = hit;
  hero.dashBlocked ||= hit && distance(hero, intended) > 1e-7;
}

function moveHero(run, input, events) {
  const { hero, tuning, buffer } = run;
  if (hero.state === 'held' || hero.state === 'fallen') return false;
  const size = Math.hypot(input.x ?? 0, input.z ?? 0), scale = Math.max(1, size);
  const x = (input.x ?? 0) / scale, z = (input.z ?? 0) / scale;
  let firstActive = false, next = 0;
  if (hero.state === 'dash' && hero.stateTick >= tuning.dash.time) {
    if (run.enemies.some(e => body(e) && distance(hero, e) < tuning.hero.radius + e.radius - 1e-8)) {
      Object.assign(hero, hero.dashSafe);
    }
    Object.assign(hero, { state: 'move', stateTick: 0 });
  }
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
  const ready = hero.state === 'move' || recovering;
  const grace = !hero.leap && hero.air <= tuning.jump.grace;
  if (ready && buffer.jump && (!hero.air || grace)) {
    if (recovering) Object.assign(hero, { state: 'move', stateTick: 0 });
    startJump(run, events);
  } else if (ready && buffer.dash && !hero.dashCooldown && (!hero.air || hero.leap && !hero.airDash)) {
    if (size) Object.assign(hero, { fx: x / Math.min(1, size), fz: z / Math.min(1, size) });
    Object.assign(hero, { state: 'dash', stateTick: 0, dashCooldown: tuning.dash.cooldown, ramp: 0,
      dashSafe: position(hero), dashBlocked: false });
    if (hero.air) Object.assign(hero, { airDash: true, vy: 0 });
    else buffer.strike = false;
    buffer.dash = false;
    events.push({ type: 'dash', ...position(hero), ...facing(hero) });
  } else if (hero.state === 'move' && !hero.air && buffer.strike) startStrike(run, next, events);
  if (hero.state === 'dash' && !hero.dashBlocked) {
    dashStride(run);
  } else if (hero.state === 'move' || recovering && hero.state === 'strike') {
    const speed = tuning.hero.speed * DT * Math.min((hero.ramp + .5) / tuning.hero.ramp, 1);
    hero.ramp = size ? Math.min(hero.ramp + 1, tuning.hero.ramp) : 0;
    groundOf(run).slide(hero, x * speed, z * speed, tuning.hero.radius, run.gates, run.solids);
  }
  return firstActive;
}

function moveVertical(run, events) {
  const { hero, tuning } = run;
  if (hero.state === 'held') return false;
  const level = levelOf(run), ground = level.height(hero.x, hero.z);
  const hole = level.hole(hero.x, hero.z, run);
  // This deep the side of the stairs is in the way, also where the ground is firm.
  const lost = run.status === 'play' && hero.y < ground - tuning.fall.depth;
  // A dash in the air keeps its height, until stairs rise to meet it or the edge is lost.
  if (hero.state === 'dash' && hero.airDash && !lost && (hole || hero.y > ground)) return false;
  if (!hero.air && !hole && !hero.vy) {
    hero.y = ground;
    return false;
  }
  const speed = hero.vy;
  hero.y += speed * DT;
  hero.vy -= gravity(tuning.jump) / DT;
  hero.air++;
  if (hero.state === 'fallen') return false;
  if (!hole && !lost && hero.y <= ground + 1e-9) {
    Object.assign(hero, { y: ground, vy: 0, air: 0, leap: false, airDash: false });
    events.push({ type: 'land', ...position(hero), hard: speed < -tuning.jump.hard });
    return true;
  }
  if (lost) {
    if (!hole) Object.assign(hero, { x: hero.px, z: hero.pz });
    Object.assign(hero, { state: 'fallen', stateTick: 0 });
    events.push({ type: 'fell', ...position(hero) });
  }
  return false;
}

function keepSafe(run) {
  const { hero } = run, { hole } = levelOf(run), { margin } = run.tuning.fall;
  if (hero.air || hero.state !== 'move' && hero.state !== 'strike') return;
  const { x, z } = hero;
  if (![[0, 0], [margin, 0], [-margin, 0], [0, margin], [0, -margin]].some(([dx, dz]) => hole(x + dx, z + dz, run))) {
    hero.safe = position(hero);
  }
}

function backFromFall(run, events) {
  const { hero } = run, { x, z } = hero.safe, level = levelOf(run);
  const y = level.height(x, z);
  Object.assign(hero, { x, z, y, px: x, pz: z, py: y, vx: 0, vz: 0, vy: 0, air: 0, leap: false, airDash: false,
    immune: Math.max(hero.immune, run.tuning.fall.immune), state: 'move', stateTick: 0, ramp: 0 });
  dropPresses(run);
  events.push({ type: 'back', x, z });
  if (level.rules.hearts && !--hero.hearts) down(run, events);
}

function swordContact(run, firstActive, events) {
  const { hero, tuning } = run;
  if (hero.state !== 'strike' || hero.strikePhase !== 'active') return;
  const index = hero.strikeIndex, shape = swordShape(run);
  const fire = levelOf(run).rules.fire ? { fire: true } : undefined;
  if (firstActive) {
    events.push({ type: 'swing', index, ...position(hero), ...facing(hero), reach: shape.r, half: shape.half, ...fire });
    run.stats.strikes++;
  }
  levelOf(run).contact?.(run, shape, events);
  for (const e of run.enemies) {
    if (!hittable(e) || hero.touched.includes(e.id) || !touches(shape, e, e.radius) || !clearRay(run, shape, e)) continue;
    hero.touched.push(e.id);
    const hit = { type: 'hit', id: e.id, enemyType: e.type, ...position(e), index, ...facing(hero), ...fire };
    events.push(hit);
    hit.damage = damage(run, e, tuning.sword.damage[index] * (fire ? tuning.fire.damage : 1), events, fire);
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
}

function cardContacts(run, events) {
  const { hero, tuning } = run, spec = tuning.cards;
  if (hero.state === 'dash') {
    if (run.enemies.every(e => !body(e) || distance(hero, e) >= e.radius + tuning.hero.radius)) {
      hero.dashSafe = position(hero);
    }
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
    let limit = groundOf(run).raycast(p.x, p.z, p.fx, p.fz, travel, run.gates), target;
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
  if (!mark.forced && (hero.immune || ['dash', 'held', 'fallen'].includes(hero.state) || run.status !== 'play')) return false;
  const push = facingToward({ ...mark, ...facing(e) }, hero);
  const { rules } = levelOf(run);
  if (rules.hearts) hero.hearts--;
  hero.immune = tuning.hero.immune;
  run.stats.hitsTaken++;
  run.lastHit = { type: e.type, move: e.move ?? e.type };
  events.push({ type: 'hurt', ...position(hero), ...push, by: e.type, cast: mark.cast });
  // The scripted throw moves the hero from the point of impact.
  if (!mark.forced) groundOf(run).slide(hero, push.fx * rules.push, push.fz * rules.push, tuning.hero.radius, run.gates, run.solids);
  if (!hero.hearts) down(run, events);
  return true;
}

function down(run, events) {
  Object.assign(run.hero, { state: 'down', stateTick: 0 });
  run.status = 'down';
  run.downTick = 0;
  run.freeze = 0;
  run.stats.deaths++;
  events.push({ type: 'down' });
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
  const { hero } = run, level = levelOf(run);
  if (run.status === 'down') {
    hero.stateTick++;
    hero.py = hero.y;
    if (hero.air) moveVertical(run, events);
    if (++run.downTick >= run.tuning.stage.retry) {
      run.status = 'play';
      run.stepTick = 0;
      events.push({ type: 'retry', step: run.stepName });
      resetEncounter(run, events);
    }
    return events;
  }
  run.stepTick++;
  for (const name of Object.keys(run.gateTick)) run.gateTick[name]++;
  if (hero.immune) hero.immune--;
  if (hero.dashCooldown) hero.dashCooldown--;
  Object.assign(hero, { px: hero.x, pz: hero.z, py: hero.y });
  if (hero.state === 'held') dropPresses(run);
  const firstActive = moveHero(run, input, events);
  moveEnemies(run, events);
  run.solids = level.solids?.(run) ?? [];
  separateBodies(run);
  const { x, z } = hero;
  const landed = moveVertical(run, events);
  // On landing a kept jump goes first, as on the ground; its press stays ready for the next tick.
  if (landed && hero.state === 'move' && run.buffer.strike && !run.buffer.jump) startStrike(run, 0, events);
  if (run.buffer.jump && !landed) run.buffer.jump--;
  swordContact(run, firstActive, events);
  cardContacts(run, events);
  enemyImpacts(run, (e, mark) => hurt(run, e, mark, events), events);
  separateBodies(run);
  if (!hero.air && (x !== hero.x || z !== hero.z)) moveVertical(run, events);
  hero.vx = (hero.x - hero.px) / DT;
  hero.vz = (hero.z - hero.pz) / DT;
  if (run.status === 'play') hero.stateTick++;
  keepSafe(run);
  if (hero.state === 'fallen' && hero.stateTick > run.tuning.fall.ticks) backFromFall(run, events);
  level.update(run, events);
  run.solids = level.solids?.(run) ?? [];
  return events;
}
