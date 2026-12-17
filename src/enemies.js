import { PLACES, clamp, raycast, settle, slide } from './world.js';

export const radians = degrees => degrees * Math.PI / 180;
export const distance = (a, b) => Math.hypot(b.x - a.x, b.z - a.z);
export const position = ({ x, z }) => ({ x, z });
export const facing = ({ fx, fz }) => ({ fx, fz });
export const facingToward = (a, b) => {
  const gap = distance(a, b);
  return gap > 1e-8 ? { fx: (b.x - a.x) / gap, fz: (b.z - a.z) / gap } : facing(a);
};

export function rayDisc(x, z, dx, dz, length, target, radius) {
  const ox = target.x - x, oz = target.z - z;
  const along = ox * dx + oz * dz, across = ox * dz - oz * dx;
  const square = radius ** 2 - across ** 2;
  if (square < 0) return Infinity;
  const extent = Math.sqrt(square);
  return along + extent >= 0 && along - extent <= length ? Math.max(0, along - extent) : Infinity;
}

export function clearRay(run, a, b, skip, padding = 0) {
  const length = distance(a, b) - padding;
  if (length <= 1e-8) return true;
  const { fx, fz } = facingToward(a, b);
  return raycast(a.x, a.z, fx, fz, length, run.gates, skip) === length &&
    run.solids.every(c => rayDisc(a.x, a.z, fx, fz, length, c, c.r) >= length);
}

export function touches(mark, target, radius) {
  const dx = target.x - mark.x, dz = target.z - mark.z;
  const gap = Math.hypot(dx, dz);
  if (mark.kind === 'circle') return gap <= mark.r + radius + 1e-9;
  const along = dx * mark.fx + dz * mark.fz;
  const across = Math.abs(dx * mark.fz - dz * mark.fx);
  if (mark.kind === 'line') {
    return Math.hypot(along - clamp(along, 0, mark.length), Math.max(0, across - mark.width)) <= radius + 1e-9;
  }
  if (along >= gap * Math.cos(mark.half)) return gap <= mark.r + radius + 1e-9;
  const edge = clamp(along * Math.cos(mark.half) + across * Math.sin(mark.half), 0, mark.r);
  return Math.hypot(along - edge * Math.cos(mark.half), across - edge * Math.sin(mark.half)) <= radius + 1e-9;
}

export const body = enemy => enemy.state !== 'dead' && enemy.state !== 'wake';
export const hittable = enemy => body(enemy) && enemy.state !== 'spawn';
const eventEnemy = e => ({ id: e.id, enemyType: e.type });

function state(e, name, ticks = 0) {
  Object.assign(e, { state: name, stateTick: 0, stateTicks: ticks });
}

export function addEnemy(run, type, point, initial, events) {
  const { hp, radius } = run.tuning[type];
  const e = {
    id: run.nextId++, type, ...position(point), px: point.x, pz: point.z, fx: 0, fz: 1,
    radius, hp, maxHp: hp, home: position(point), burn: 0, burnAt: 0, stormAt: 0,
    flash: 1000, circleUntil: 0, openUntil: -1, flinchAt: 0, protectedTell: false, request: null, impact: null, avoidUntil: 0
  };
  state(e, initial, initial === 'wake' ? run.tuning.warden.wake : initial === 'spawn' ? run.tuning.enemy.spawn : 0);
  if (type === 'warden') Object.assign(e, { move: 'slam', moveIndex: 0 });
  run.enemies.push(e);
  if (initial === 'spawn') events.push({ type: 'spawn', ...eventEnemy(e), ...position(e) });
  return e;
}

function release(run, e) {
  e.impact = null;
  run.marks = run.marks.filter(mark => mark.enemyId !== e.id);
}

/** Blobs are always soft. Everyone else can be hurt properly only after an attack, while open, and a moment longer: a strike begun in time still counts. */
export const guarded = (run, e) => e.type !== 'blob' && run.tick > e.openUntil;

export function damage(run, e, amount, events) {
  const damage = amount * (e.state === 'tired' ? run.tuning.warden.vulnerable : guarded(run, e) ? run.tuning.sword.guarded : 1);
  e.hp = Math.max(0, e.hp - damage);
  e.flash = 0;
  if (!e.hp) {
    release(run, e);
    e.burn = 0;
    state(e, 'dead', run.tuning.enemy.corpse);
    events.push({ type: 'kill', ...eventEnemy(e), ...position(e) });
  }
  return damage;
}

export function flinch(run, e, fx, fz, events) {
  if ((e.type !== 'blob' && e.type !== 'raider') || guarded(run, e) || run.tick < e.flinchAt ||
    e.state === 'tell' && e.protectedTell) return;
  const { flinch, flinchGap, push } = run.tuning.enemy;
  if (e.state === 'tell') e.protectedTell = true;
  e.flinchAt = run.tick + flinchGap;
  e.request = null;
  release(run, e);
  if (e.state !== 'recover') state(e, 'flinch', flinch);         // an opening is never cut short
  moveEnemy(run, e, fx * push, fz * push);
  events.push({ type: 'flinch', id: e.id });
}

function moveEnemy(run, e, dx, dz) {
  const leash = run.tuning.enemy.leash;
  if (e.type === 'blob' && e.home.z > PLACES.puzzleLine) {
    const x = e.x + dx - e.home.x, z = e.z + dz - e.home.z, gap = Math.hypot(x, z);
    if (gap > leash) {
      dx += x * (leash / gap - 1);
      dz += z * (leash / gap - 1);
    }
  }
  slide(e, dx, dz, e.radius, run.gates, run.solids);
}

/** The last part of a blob's warning is its jump to the marked spot; it stops against you, not inside you. */
function leap(run, e) {
  const mark = run.marks.find(m => m.enemyId === e.id), left = e.stateTicks - e.stateTick + 1;
  if (!mark) return;
  const gap = distance(e, mark), { fx, fz } = facingToward(e, mark);
  const room = Math.min(gap, Math.max(0, distance(e, run.hero) - e.radius - run.tuning.hero.radius - .05));
  moveEnemy(run, e, fx * Math.min(gap / left, room), fz * Math.min(gap / left, room));
}

function chargeLength(run, e) {
  const { reach } = run.tuning.tusker;
  const point = position(e);
  for (let length = .1; length <= reach + 1e-8; length += .1) {
    slide(point, e.fx * .1, e.fz * .1, e.radius, run.gates, run.solids);
    if (point.hit && distance(point, { x: e.x + length * e.fx, z: e.z + length * e.fz }) > 1e-6) {
      return clamp((point.x - e.x) * e.fx + (point.z - e.z) * e.fz, 0, length);
    }
  }
  return reach;
}

function warning(run, e) {
  const { hero, tuning } = run, spec = tuning[e.type];
  const start = { ...position(e), ...facing(e) };
  if (e.type === 'blob') {
    return [{ kind: 'circle', ...position(hero), r: spec.reach, total: spec.tell }];
  }
  if (e.type === 'tusker') {
    const travel = chargeLength(run, e);
    return [{ kind: 'line', ...start, width: spec.width, length: Math.min(spec.reach, travel + e.radius), travel, total: spec.tell }];
  }
  if (e.type === 'warden') {
    if (e.move === 'stones') {
      return spec.stones.distances.map((length, i) => ({
        kind: 'circle', x: e.x + e.fx * length, z: e.z + e.fz * length,
        r: spec.stones.reach, total: spec.stones.times[i], index: i
      }));
    }
    const move = spec[e.move];
    if (e.move === 'slam') return [{ kind: 'circle', ...start, r: move.reach, total: move.tell }];
    return [{ kind: 'sector', ...start, r: move.reach, half: radians(move.arc / 2), total: move.tell }];
  }
  return [{ kind: 'sector', ...start, r: spec.reach, half: radians(spec.arc / 2), total: spec.tell }];
}

function hasEscape(run, marks) {
  const { hero, tuning } = run, radius = tuning.hero.radius;
  if (!marks.some(mark => touches(mark, hero, radius))) return true;
  const ticks = marks[0].total - 34;
  for (let i = 0; i < 16; i++) {
    const point = position(hero), angle = i * Math.PI / 8;
    for (let tick = 0; tick < ticks; tick++) {
      const speed = tuning.hero.speed / 60 * Math.min((tick + .5) / tuning.hero.ramp, 1);
      slide(point, Math.sin(angle) * speed, Math.cos(angle) * speed, radius, run.gates, run.solids);
    }
    if (marks.every(mark => !touches(mark, point, radius))) return true;
  }
  return false;
}

function reserve(run, requests, events) {
  const gap = run.tuning.enemy.gap;
  const reserved = run.enemies.filter(e => e.impact !== null);
  requests.sort((a, b) => a.request - b.request || a.id - b.id);
  for (const e of requests) {
    if (reserved.length >= 2 || reserved.some(other => other.type === 'tusker')) break;
    if (e.type === 'tusker' && reserved.length) break;
    const marks = warning(run, e), impact = run.tick + marks[0].total;
    if (impact - run.lastImpact < gap || reserved.some(other => Math.abs(other.impact - impact) < gap)) continue;
    if (!hasEscape(run, marks)) {
      e.avoidUntil = run.tick + 18;
      continue;
    }
    state(e, 'tell', marks[0].total);
    Object.assign(e, { impact, request: null, castHit: false, chargeTravel: 0 });
    for (const mark of marks) run.marks.push({
      ...facing(e), r: 0, half: 0, length: 0, width: 0, ...mark,
      enemyId: e.id, id: run.nextId++, t: 0, due: run.tick + mark.total
    });
    reserved.push(e);
    events.push({ type: 'tell', ...eventEnemy(e), move: e.move ?? e.type });
  }
}

export function moveEnemies(run, events) {
  run.marks = run.marks.filter(mark => !mark.done);
  const requests = [];
  for (const e of run.enemies) {
    Object.assign(e, { px: e.x, pz: e.z });
    e.stateTick++;
    e.flash++;
    if (['recover', 'dizzy', 'tired', 'flinch'].includes(e.state)) e.openUntil = run.tick + run.tuning.enemy.grace;
    const spec = run.tuning[e.type];
    if (e.state === 'sleep' && distance(e, run.hero) < run.tuning.enemy.notice) state(e, 'move');
    if (['spawn', 'wake', 'recover', 'flinch', 'dizzy', 'tired'].includes(e.state) && e.stateTick >= e.stateTicks) {
      if (e.type === 'raider' && e.state !== 'flinch') e.circleUntil = run.tick + spec.circleTime + e.id % 3 * 12;
      if (e.state === 'wake') run.solids = run.solids.filter(solid => solid.name !== 'statue');
      state(e, 'move');
    }
    if (e.state === 'strike' && e.impact === null) {
      const elapsed = e.stateTick;
      state(e, 'recover', spec.recover);
      e.stateTick = elapsed;
    }
    if (e.type === 'blob' && e.state === 'tell' && e.stateTick > e.stateTicks - spec.leap) leap(run, e);
    if (e.state !== 'move') continue;
    if (e.type === 'warden') e.move = ['slam', 'sweep', 'stones'][e.moveIndex];
    const gap = distance(e, run.hero);
    Object.assign(e, facingToward(e, run.hero));
    if (run.tick < e.circleUntil && gap < spec.circle + 1) {
      // Between two attacks a raider walks round you, out of reach of the sword.
      const side = e.id % 2 ? 1 : -1, pull = clamp((gap - spec.circle) * 1.5, -1, 1), size = spec.speed * .7 / 60 / Math.hypot(1, pull);
      moveEnemy(run, e, (e.fz * side + e.fx * pull) * size, (-e.fx * side + e.fz * pull) * size);
      if (e.hit) e.circleUntil = run.tick;
      Object.assign(e, facingToward(e, run.hero));
      continue;
    }
    const range = e.type === 'warden' ? (e.move === 'stones' ? 5.8 : spec[e.move].reach) : spec.range;
    if (gap <= range && run.tick >= e.avoidUntil && clearRay(run, e, run.hero)) {
      e.request ??= run.tick;
      requests.push(e);
      if (gap <= e.radius + run.tuning.hero.radius + .2) continue;
    } else e.request = null;
    const speed = spec.speed / 60;
    const sidestep = gap <= range && (e.request !== null || run.tick < e.avoidUntil);
    const dx = sidestep ? e.fz : e.fx, dz = sidestep ? -e.fx : e.fz;
    moveEnemy(run, e, dx * speed, dz * speed);
    if (e.hit) moveEnemy(run, e, -dz * speed, dx * speed);
    Object.assign(e, facingToward(e, run.hero));
  }
  run.enemies = run.enemies.filter(e => e.state !== 'dead' || e.stateTick < e.stateTicks);
  reserve(run, requests, events);
}

export function separateBodies(run) {
  const { hero, tuning } = run;
  const bodies = run.enemies.filter(body);
  const fixed = e => ['tell', 'strike', 'sleep', 'spawn'].includes(e.state);
  for (let i = 0; i < bodies.length; i++) {
    const a = bodies[i];
    for (const b of bodies.slice(i + 1)) {
      const overlap = a.radius + b.radius - distance(a, b), { fx, fz } = facingToward(a, b);
      if (overlap <= 0) continue;
      const push = Math.min(.06, overlap / 2);
      if (!fixed(a)) moveEnemy(run, a, -fx * push, -fz * push);
      if (!fixed(b)) moveEnemy(run, b, fx * push, fz * push);
    }
  }
  if (hero.state !== 'dash') {
    const discs = bodies.map(e => ({ ...position(e), r: e.radius }));
    const radius = tuning.hero.radius;
    const extra = [...run.solids, ...discs];
    const start = position(hero);
    settle(hero, radius, run.gates, extra);
    const staticPoint = settle(position(hero), radius, run.gates, run.solids);
    const overlap = discs.find(disc => distance(staticPoint, disc) < disc.r + radius - 1e-6);
    if (!overlap) Object.assign(hero, position(staticPoint));
    else {
      // A charge can wedge the hero between its body and a pillar. Find the nearest clear shoulder.
      let best = Infinity;
      Object.assign(hero, position(staticPoint));
      for (let i = 0; i < 16; i++) {
        const angle = i * Math.PI / 8, gap = overlap.r + radius;
        const point = { x: overlap.x + Math.cos(angle) * gap, z: overlap.z + Math.sin(angle) * gap };
        const legal = settle(position(point), radius, run.gates, run.solids);
        const travel = distance(start, point);
        if (travel >= best || distance(point, legal) > 1e-6 ||
          discs.some(disc => distance(point, disc) < disc.r + radius - 1e-6)) continue;
        best = travel;
        Object.assign(hero, point);
      }
    }
  }
}

function finishAttack(run, e, mark, events, crashed = false) {
  e.impact = null;
  mark.done = true;
  e.protectedTell = false;
  if (e.type === 'warden') e.moveIndex = (e.moveIndex + 1) % 3;
  if (mark.index === 2) {
    state(e, 'tired', run.tuning.warden.tired);
    events.push({ type: 'tired', id: e.id });
  } else if (e.type === 'tusker') {
    const spec = run.tuning.tusker;
    state(e, crashed ? 'dizzy' : 'recover', crashed ? spec.crash : spec.recover);
    if (crashed) events.push({ type: 'crash', id: e.id, ...position(e) });
  }
}

function chargeTouches(mark, hero, length, nose, radius) {
  const x = hero.px - mark.x, z = hero.pz - mark.z;
  const a = x * mark.fx + z * mark.fz, b = x * mark.fz - z * mark.fx;
  const dx = hero.x - hero.px, dz = hero.z - hero.pz;
  const da = dx * mark.fx + dz * mark.fz - length, db = dx * mark.fz - dz * mark.fx;
  const travel = Math.hypot(da, db);
  const { width } = mark;
  for (const front of [0, nose]) for (const side of [-width, width]) {
    if (rayDisc(a, b, travel ? da / travel : 1, travel ? db / travel : 0, travel, { x: front, z: side }, radius) <= travel) return true;
  }
  const crosses = (left, right, bottom, top) => {
    let start = 0, end = 1;
    for (const [p, d, low, high] of [[a, da, left, right], [b, db, bottom, top]]) {
      if (!d) {
        if (p < low || p > high) return false;
      } else {
        start = Math.max(start, Math.min((low - p) / d, (high - p) / d));
        end = Math.min(end, Math.max((low - p) / d, (high - p) / d));
      }
    }
    return start <= end;
  };
  return crosses(-radius, nose + radius, -width, width) || crosses(0, nose, -width - radius, width + radius);
}

export function enemyImpacts(run, hurt, events) {
  const { hero, tuning } = run;
  for (const e of run.enemies) {
    if (e.impact === null) continue;
    const marks = run.marks.filter(mark => mark.enemyId === e.id);
    for (const mark of marks) {
      mark.t = run.tick - mark.due + mark.total;
      if (run.tick === mark.due) {
        if (e.state === 'tell') {
          const ticks = mark.kind === 'line' ? Math.ceil(mark.travel / (tuning.tusker.charge / 60)) : marks.at(-1).due - mark.due + 1;
          state(e, 'strike', ticks);
        }
        events.push({ type: 'strike', ...eventEnemy(e), move: e.move ?? e.type, ...position(mark), r: mark.r });
        if (mark.index !== undefined) events.push({ type: 'stone', ...position(mark), index: mark.index });
      }
      if (mark.kind === 'line' && e.state === 'strike') {
        const spec = tuning.tusker, length = Math.min(spec.charge / 60, mark.travel - e.chargeTravel);
        const path = { ...mark, ...position(e) };
        moveEnemy(run, e, e.fx * length, e.fz * length);
        e.chargeTravel += length;
        run.lastImpact = run.tick;
        if (!e.castHit && touches(mark, hero, tuning.hero.radius) &&
          chargeTouches(path, hero, length, e.radius, tuning.hero.radius) && clearRay(run, path, hero)) {
          e.castHit = hurt(e, path);
        }
        if (e.chargeTravel >= mark.travel - 1e-8) finishAttack(run, e, mark, events, mark.travel < spec.reach - 1e-8);
        continue;
      }
      if (run.tick !== mark.due) continue;
      run.lastImpact = run.tick;
      const origin = e.type === 'blob' ? e : mark;
      if (!e.castHit && touches(mark, hero, tuning.hero.radius) && clearRay(run, origin, hero)) e.castHit = hurt(e, mark);
      if (mark === marks.at(-1)) finishAttack(run, e, mark, events);
      else mark.done = true;
    }
  }
}
