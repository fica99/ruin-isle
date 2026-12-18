import { body, clearRay, distance, facingToward, position, rayDisc, touches } from '../enemies.js';
import { STRIDE } from '../geometry.js';
import { groundOf } from '../levels/ground.js';
import { directions, REACTION } from './dodge.js';

const BUSY = 6 * 60;
// Settle aims within 1e-6 of contact. Leave room for its four passes at a seam.
const EPS = 1e-5;
const PLACE_GRACE = 2;
// Two separation passes can each push a movable enemy by .06 per tick.
const SEPARATION = .12;
// A walker presses into a body that stands still, for its tell, by about one stride; both may then hold still
// for a whole tell. A few centimetres of overlap cannot be seen; more than this can.
const CROWD = .1;
const shape = ['kind', 'x', 'z', 'fx', 'fz', 'r', 'half', 'length', 'width', 'travel', 'low', 'forced', 'index', 'total', 'due', 'cast', 'enemyId'];
const changing = ['tick', 'stepTick', 'nextId', 'downTick', 'freeze', 'pace', 'hero', 'enemies', 'marks', 'projectiles', 'solids', 'story', 'stats', 'lastImpact', 'gateTick'];

const light = {
  spawn: ['move', 'tell', 'flinch', 'dead'], move: ['tell', 'flinch', 'dead'], tell: ['strike', 'flinch', 'dead'],
  strike: ['recover', 'flinch', 'dead'], recover: ['move', 'tell', 'flinch', 'dead'],
  flinch: ['move', 'tell', 'dead'], dead: []
};
const states = {
  blob: { ...light, sleep: ['move', 'tell', 'flinch', 'dead'] },
  raider: light,
  shade: light,
  tusker: { spawn: ['move', 'tell', 'dead'], move: ['tell', 'dead'], tell: ['strike', 'recover', 'dizzy', 'dead'],
    strike: ['recover', 'dizzy', 'dead'], recover: ['move', 'tell', 'dead'], dizzy: ['move', 'tell', 'dead'], dead: [] },
  warden: { wake: ['move', 'tell', 'dead'], move: ['tell', 'dead'], tell: ['strike', 'dead'],
    strike: ['recover', 'tired', 'dead'], recover: ['move', 'tell', 'dead'], tired: ['move', 'tell', 'dead'], dead: [] },
  shadow: { wake: ['move', 'tell'], move: ['tell'], tell: ['tired', 'recover'],
    strike: ['recover', 'tired'], recover: ['move', 'tell'], tired: ['move', 'tell'] }
};

function forced(mark, cast) {
  return mark.forced && cast.type === 'shadow' && cast.move === 'last';
}

function jumpHeight(jump, age) {
  return age > 0 && age < jump.air ? 4 * jump.apex * age * (jump.air - age) / jump.air ** 2 : 0;
}

function escape(run, marks, cast) {
  const { hero, tuning, gates, solids, tick } = run;
  const ground = groundOf(run), radius = tuning.hero.radius;
  // Only older blows that beat this reaction window were judged at their own tell.
  if (marks.some(mark => mark.cast === cast && mark.due - tick < REACTION && touches(mark, hero, radius))) return false;
  marks = marks.filter(mark => mark.due - tick >= REACTION);
  if (!marks.length) return true;
  const last = Math.max(...marks.map(mark => mark.due - tick));
  const firstLow = Math.min(...marks.filter(mark => mark.low).map(mark => mark.due - tick));
  const approaches = [{ dash: 0, jump: 0 }];
  if (tuning.dash.distance > 0) {
    // A dash is a short immunity: try it at several moments, not only the first one it is ready.
    for (let at = Math.max(REACTION, hero.dashCooldown); at <= last; at += 4) approaches.push({ dash: at, jump: 0 });
  }
  if (firstLow < Infinity) approaches.push({ dash: 0, jump: Math.max(REACTION, firstLow - Math.floor(tuning.jump.air / 2)) });
  for (const { dash, jump } of approaches) for (const dir of jump ? [...directions, { x: 0, z: 0 }] : directions) {
    const point = position(hero);
    const stride = tuning.dash.distance / tuning.dash.time, substeps = Math.ceil(stride / STRIDE);
    let ramp = 0, blocked = false, legal = true;
    let y = hero.y, vy = 0, air = false;
    for (let t = REACTION; t <= last; t++) {
      if (t === jump) {
        y = ground.height(point.x, point.z);
        vy = jumpHeight(tuning.jump, 1);
        air = true;
      }
      const dashing = dash && t >= dash && t < dash + tuning.dash.time;
      if (dashing) {
        ramp = 0;
        if (!blocked) {
          const intended = { x: point.x + dir.x * stride, z: point.z + dir.z * stride };
          let hit = false;
          for (let i = 0; i < substeps; i++) {
            const next = ground.slide(position(point), dir.x * stride / substeps, dir.z * stride / substeps, radius, gates, solids);
            if (ground.hole(next.x, next.z, run)) {
              blocked = true;
              break;
            }
            hit ||= next.hit;
            Object.assign(point, next);
          }
          blocked ||= hit && distance(point, intended) > 1e-7;
        }
      } else {
        const speed = tuning.hero.speed / 60 * Math.min((ramp++ + .5) / tuning.hero.ramp, 1);
        ground.slide(point, dir.x * speed, dir.z * speed, radius, gates, solids);
      }
      const hole = ground.hole(point.x, point.z, run);
      const height = ground.height(point.x, point.z);
      if (air) {
        y += vy;
        vy -= 8 * tuning.jump.apex / tuning.jump.air ** 2;
        if (!hole && y <= height) {
          air = false;
          y = height;
        }
      } else y = height;
      const due = marks.filter(mark => mark.due === tick + t);
      if (hole && (!air || y < height - tuning.fall.depth || due.length) || due.some(mark =>
        (!dashing || mark.forced) && touches(mark, point, radius) && !(mark.low && y - height > tuning.jump.low))) {
        legal = false;
        break;
      }
    }
    if (legal) return true;
  }
  return false;
}

function swept(run, mark, enemy, hit) {
  if (!enemy || !touches(mark, hit, run.tuning.hero.radius)) return false;
  const { hero, tuning } = run;
  const speed = tuning.tusker.charge / 60, elapsed = run.tick - mark.due;
  const length = Math.min(speed, mark.travel - elapsed * speed);
  if (length < -EPS) return false;
  const x = hero.px - enemy.px, z = hero.pz - enemy.pz;
  const start = { x: x * mark.fx + z * mark.fz, z: x * mark.fz - z * mark.fx };
  const stride = Math.max(0, length);
  const end = groundOf(run).slide({ x: enemy.px, z: enemy.pz }, mark.fx * stride, mark.fz * stride, enemy.radius, run.gates, run.solids);
  const dx = hit.x - hero.px - (end.x - enemy.px), dz = hit.z - hero.pz - (end.z - enemy.pz);
  const vx = dx * mark.fx + dz * mark.fz, vz = dx * mark.fz - dz * mark.fx;
  const travel = Math.hypot(vx, vz), radius = tuning.hero.radius;
  const fx = travel ? vx / travel : 1, fz = travel ? vz / travel : 0;
  const w = mark.width, nose = enemy.radius;
  for (const x of [0, nose]) for (const z of [-w, w]) {
    if (rayDisc(start.x, start.z, fx, fz, travel, { x, z }, radius) <= travel) return true;
  }
  // Rounded rectangle swept in the hero's relative frame, including its four corner discs.
  for (const [left, right, bottom, top] of [[-radius, nose + radius, -w, w], [0, nose, -w - radius, w + radius]]) {
    let begin = 0, end = 1;
    for (const [p, d, low, high] of [[start.x, vx, left, right], [start.z, vz, bottom, top]]) {
      if (!d) {
        if (p < low || p > high) begin = Infinity;
      } else {
        begin = Math.max(begin, Math.min((low - p) / d, (high - p) / d));
        end = Math.min(end, Math.max((low - p) / d, (high - p) / d));
      }
    }
    if (begin <= end) return true;
  }
  return false;
}

function finite(value) {
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) {
    for (const item of value) if (!finite(item)) return false;
  } else if (value && typeof value === 'object') {
    for (const item of Object.values(value)) if (!finite(item)) return false;
  }
  return true;
}

function wallDepth(ground, run, point, radius) {
  let depth = 0;
  for (const list of [ground.colliders, run.solids]) for (const c of list) {
    if (c.gate && run.gates[c.gate] === 'open') continue;
    const x = Math.abs(point.x - c.x), z = Math.abs(point.z - c.z);
    if (c.box) {
      const dx = x - c.hx, dz = z - c.hz;
      if (dx >= radius || dz >= radius) continue;
      depth = Math.max(depth, radius - Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) - Math.min(0, Math.max(dx, dz)));
    } else {
      const limit = radius + c.r;
      if (x < limit && z < limit) depth = Math.max(depth, limit - Math.hypot(x, z));
    }
  }
  return depth;
}

function canReach(run, enemy) {
  const ground = groundOf(run), { hero, tuning } = run, spec = tuning[enemy.type];
  const range = spec.range ?? Math.max(spec.slam.reach, spec.sweep.reach, ...spec.stones.distances);
  const gap = distance(enemy, hero);
  const leash = spec.leash ?? tuning.enemy.leash;
  if (enemy.leashed && distance(enemy.home, hero) > leash + range) return false;
  if (hero.state === 'held' || hero.state === 'fallen' || ground.hole(hero.x, hero.z, run)) return false;
  if (!clearRay(run, enemy, hero, [], tuning.hero.radius)) return false;
  const { fx, fz } = facingToward(enemy, hero);
  for (let d = .5; d < gap - range; d += .5) {
    const x = enemy.x + d * fx, z = enemy.z + d * fz;
    if (ground.walk(x, z) > 0 || ground.hole(x, z, run)) return false;
  }
  return true;
}

export function createInspector(run) {
  const faults = [], seen = {};
  const reported = new Set(), casts = new Map(), hurtCasts = new Map(), busy = new Map(), breaches = new Map();
  let tick = run.tick, status = run.status, lastFirst = -Infinity;
  let hitsTaken = run.stats.hitsTaken, hearts = run.hero.hearts;
  let statesBefore = new Map(run.enemies.map(e => [e.id, e.state]));
  const count = name => { seen[name] = (seen[name] ?? 0) + 1; };
  const fault = (rule, enemy, text, key = text) => {
    const id = `${rule}:${enemy ?? ''}:${key}`;
    if (reported.has(id)) return;
    reported.add(id);
    faults.push({ rule, tick: run.tick, enemy: enemy ?? null, text });
  };
  if (!Number.isFinite(run.seed) || !finite(run.tuning)) fault('place', null, 'Non-finite number in run setup');

  function capture(id, enemy, type, move, told, marks, already = false) {
    const cast = { enemy, type, move, marks: marks.map(mark => ({ ...mark })), struck: new Set(), stones: new Set() };
    if (already) for (const mark of marks) if (mark.due <= told || mark.due <= run.tick) {
      cast.struck.add(mark.id);
      if (mark.index !== undefined) cast.stones.add(mark.id);
    }
    casts.set(id, cast);
    return cast;
  }

  for (const mark of run.marks) if (!casts.has(mark.cast)) {
    const e = run.enemies.find(e => e.id === mark.enemyId);
    capture(mark.cast, mark.enemyId, e?.type, e?.move ?? e?.type, mark.due - mark.total, run.marks.filter(m => m.cast === mark.cast), true);
  }

  function warnings(events, cleared, cancelled) {
    const now = run.tick, owners = new Map();
    for (const event of events) if (event.type === 'tell') {
      const marks = run.marks.filter(mark => mark.cast === event.cast);
      if (!marks.length && (cleared || cancelled.has(event.id))) continue;
      const cast = capture(event.cast, event.id, event.enemyType, event.move, now, marks);
      const spec = run.tuning[event.enemyType], move = spec?.[event.move] ?? spec;
      const totals = move?.times ?? [move?.tell];
      if (!Number.isSafeInteger(event.cast) || marks.length !== totals.length || marks.some((mark, i) =>
        mark.due !== now + mark.total || mark.total < 1 || mark.total !== totals[i] || mark.enemyId !== event.id)) {
        fault('warning', event.id, 'Tell lacks a full warning for each mark');
      }
      const live = run.marks.filter(mark => !mark.done && !forced(mark, casts.get(mark.cast) ?? {}));
      if (marks.some(mark => !forced(mark, cast)) && live.some(mark => touches(mark, run.hero, run.tuning.hero.radius)) &&
        run.status === 'play' && run.hero.state === 'move' && !run.hero.air && !escape(run, live, event.cast)) {
        fault('escape', event.id, `No exit after ${REACTION} ticks for ${event.move}`);
      }
    }
    for (const mark of run.marks) {
      if (!mark.done) owners.set(mark.enemyId, run.enemies.find(e => e.id === mark.enemyId)?.type);
      const cast = casts.get(mark.cast), old = cast?.marks.find(m => m.id === mark.id);
      if (!old) fault('warning', mark.enemyId, 'Mark has no tell');
      else if (shape.some(key => old[key] !== mark[key] && !(forced(old, cast) && (key === 'x' || key === 'z')))) {
        fault('mark', mark.enemyId, `Shape changed during ${cast.move}`);
      }
    }
    for (const enemy of run.enemies) if (enemy.impact !== null) owners.set(enemy.id, enemy.type);
    if (owners.size > 2) fault('turns', null, `${owners.size} enemies reserved blows`);
    if (owners.size > 1 && [...owners.values()].includes('tusker')) fault('turns', null, 'Tusker reserved a blow with another enemy');

    for (const event of events) {
      if (!['strike', 'stone', 'hurt', 'crash'].includes(event.type)) continue;
      const cast = casts.get(event.cast);
      if (event.type === 'hurt' && hurtCasts.has(event.cast)) {
        fault('hit', hurtCasts.get(event.cast), 'Second hurt from one cast');
      }
      if (!cast || (event.id !== undefined && event.id !== cast.enemy) || (event.by && event.by !== cast.type) ||
        (event.enemyType && event.enemyType !== cast.type) || (event.move && event.move !== cast.move)) {
        fault('warning', event.id ?? event.by, `${event.type} has no matching tell`);
        continue;
      }
      const due = cast.marks.find(mark => mark.due === now && (event.type !== 'stone' || mark.index === event.index));
      if (event.type === 'crash') {
        const mark = cast.marks[0];
        const enemy = run.enemies.find(e => e.id === cast.enemy), spec = run.tuning.tusker;
        if (event.id !== cast.enemy || cast.type !== 'tusker' || mark?.kind !== 'line' || cast.crashed ||
          now !== mark.due + Math.max(1, Math.ceil((mark.travel - 1e-8) / (spec.charge / 60))) - 1 ||
          !(enemy?.chargeTravel >= mark.travel - 1e-8 && mark.travel < spec.reach - 1e-8)) {
          fault('warning', cast.enemy, 'Extra or mistimed crash for a tusker charge');
        } else cast.crashed = true;
        continue;
      }
      if (event.type === 'hurt') {
        const charge = cast.marks[0]?.kind === 'line', mark = charge ? cast.marks[0] : due;
        const end = charge ? mark.due + Math.max(1, Math.ceil(mark.travel / (run.tuning.tusker.charge / 60))) - 1 : now;
        if (!mark || now < mark.due || now > end || !cast.struck.has(mark.id)) {
          fault('warning', cast.enemy, 'Hurt outside the warned impact');
          continue;
        }
        hurtCasts.set(event.cast, cast.enemy);
        const height = groundOf(run).height(event.x, event.z);
        if (mark.low && run.hero.air && run.hero.y - height > run.tuning.jump.low + EPS) {
          fault('hit', cast.enemy, 'Low mark hit above jump clearance');
        }
        const enemy = run.enemies.find(e => e.id === cast.enemy);
        if (!forced(mark, cast) && !(charge ? swept(run, mark, enemy, event) : touches(mark, event, run.tuning.hero.radius))) {
          fault('hit', cast.enemy, `Hurt outside ${charge ? 'swept charge' : 'mark'}`);
        }
        continue;
      }
      const impacts = event.type === 'stone' ? cast.stones : cast.struck;
      if (!due || impacts.has(due.id)) {
        fault('warning', cast.enemy, `Extra or mistimed ${event.type} for ${cast.move}`);
        continue;
      }
      if (!forced(due, cast) && (event.x !== due.x || event.z !== due.z || event.type === 'strike' && event.r !== due.r)) {
        fault('mark', cast.enemy, `Impact moved away from the ${cast.move} mark`);
      }
      if (event.type === 'strike' && !cast.struck.size) {
        if (now - lastFirst < run.tuning.enemy.gap) fault('turns', cast.enemy, 'First impacts were too close together');
        lastFirst = now;
        count(`${cast.type}:${cast.move}`);
      }
      impacts.add(due.id);
    }

    for (const [id, cast] of casts) {
      const pending = cast.marks.filter(mark => !cast.struck.has(mark.id) || (mark.index !== undefined && !cast.stones.has(mark.id)));
      const ended = cleared || cancelled.has(cast.enemy);
      if (!ended && pending.some(mark => now >= mark.due || !run.marks.some(live => live.id === mark.id))) {
        fault('warning', cast.enemy, `Missing impact for ${cast.move}`);
      }
      // Down keeps even the spent marks until retry.
      if (!run.marks.some(mark => mark.cast === id && (ended || !mark.done)) && (ended || !pending.length)) casts.delete(id);
    }
  }

  function positions(ground) {
    const { hero, enemies, tuning } = run;
    const bodies = enemies.filter(body);
    const heroSolid = !['held', 'fallen'].includes(hero.state);
    const persistent = (key, depth, limit, id, message, grace) => {
      if (depth <= EPS) return breaches.delete(key);
      const age = (breaches.get(key) ?? 0) + 1;
      breaches.set(key, age);
      if (depth > limit || age > grace) fault('place', id, message);
    };
    function check(point, radius, id, grace) {
      persistent(`${id}:wall`, wallDepth(ground, run, point, radius), STRIDE, id, 'Body in a wall', grace);
      persistent(`${id}:edge`, ground.walk(point.x, point.z) + radius, STRIDE, id, 'Body outside walk', grace);
      if (point.leashed) {
        const leash = tuning[point.type].leash ?? tuning.enemy.leash;
        persistent(`${id}:leash`, distance(point, point.home) - leash, STRIDE, id, 'Enemy beyond leash', PLACE_GRACE);
      }
    }
    if (hero.state !== 'held') check(hero, tuning.hero.radius, 'hero', hero.state === 'dash' ? tuning.dash.time + PLACE_GRACE : PLACE_GRACE);
    for (let i = 0; i < bodies.length; i++) {
      const e = bodies[i];
      check(e, e.radius, e.id, PLACE_GRACE);
      if (ground.hole(e.x, e.z, run)) fault('place', e.id, 'Enemy in a hole');
      for (let j = i + 1; j < bodies.length; j++) {
        const other = bodies[j], overlap = e.radius + other.radius - distance(e, other);
        const grace = Math.ceil((e.radius + other.radius) / SEPARATION) + PLACE_GRACE;
        persistent(`${e.id}:${other.id}`, overlap - CROWD, Infinity, e.id, `Overlaps enemy ${other.id}`, grace);
      }
      const overlap = heroSolid && hero.state !== 'dash' ? e.radius + tuning.hero.radius - distance(e, hero) : 0;
      persistent(`hero:${e.id}`, overlap, Infinity, e.id, 'Overlaps hero', PLACE_GRACE);
    }
  }

  function look(events = []) {
    const damage = run.stats.hitsTaken - hitsTaken;
    if (damage > 0 && damage > events.filter(event => event.type === 'hurt').length) {
      fault('hit', null, 'damage without a hurt event');
    }
    hitsTaken = run.stats.hitsTaken;
    // A heart may go only by a hurt, or by a fall where the level says so (event `back`).
    const lost = hearts - run.hero.hearts, paid = events.filter(e => e.type === 'hurt' || e.type === 'back').length;
    if (lost > 0 && lost > paid && run.status !== 'down' && !events.some(e => e.type === 'retry')) {
      fault('hit', null, 'a heart lost without a hurt or a fall');
    }
    hearts = run.hero.hearts;
    if (run.tick === tick && !events.length) return;
    tick = run.tick;
    const cleared = status === 'down' || run.status === 'down' ||
      events.some(e => e.type === 'retry' || e.type === 'step' && !run.marks.length);
    status = run.status;
    if (run.marks.length || casts.size || events.length || run.enemies.length > 2) {
      const cancelled = new Set(events.filter(e => ['kill', 'flinch'].includes(e.type)).map(e => e.id));
      warnings(events, cleared, cancelled);
    }
    if (cleared) lastFirst = -Infinity;
    for (const key of changing) {
      if (!finite(run[key])) fault('place', null, `Non-finite number in ${key}`);
    }
    positions(groundOf(run));
    const after = new Map();
    for (const e of run.enemies) {
      const past = statesBefore.get(e.id), allowed = states[e.type];
      after.set(e.id, e.state);
      if (!allowed || !Object.hasOwn(allowed, e.state) || past && past !== e.state && !allowed[past]?.includes(e.state)) {
        fault('states', e.id, `${e.type} switched from ${past ?? 'entry'} to ${e.state}`);
      }
      if (past !== e.state) count(`${e.type}:${past ?? 'entry'}>${e.state}`);
      if (['dead', 'sleep', 'wake', 'spawn', 'tell', 'strike'].includes(e.state) || status !== 'play') {
        busy.delete(e.id);
        continue;
      }
      let since = busy.get(e.id);
      if (!since) {
        since = { tick, progress: 0 };
        busy.set(e.id, since);
      }
      if (e.x !== e.px || e.z !== e.pz) since.progress += distance({ x: e.px, z: e.pz }, run.hero) - distance(e, run.hero);
      if (since.progress > SEPARATION) Object.assign(since, { tick, progress: 0 });
      else if (tick - since.tick >= BUSY) {
        if (canReach(run, e)) fault('busy', e.id, `${e.type} made no progress for 6 seconds`);
        Object.assign(since, { tick, progress: 0 });
      }
    }
    for (const id of statesBefore.keys()) if (!after.has(id)) busy.delete(id);
    statesBefore = after;
    for (const event of events) if (event.type === 'crash' || event.type === 'tired') count(event.type === 'crash' ? 'tusker:crash' : `${run.enemies.find(e => e.id === event.id)?.type}:tired`);
  }

  return { look, faults, seen };
}
