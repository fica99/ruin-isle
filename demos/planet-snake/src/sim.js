import { TUNING } from './tuning.js';

const dot = ([x, y, z], [a, b, c]) => x * a + y * b + z * c;
const cross = ([x, y, z], [a, b, c]) => [y * c - z * b, z * a - x * c, x * b - y * a];
const unit = v => {
  const length = Math.hypot(...v);
  return v.map(x => x / length);
};
const rotate = (v, tangent, angle) => {
  const c = Math.cos(angle), s = Math.sin(angle);
  return v.map((x, i) => x * c + tangent[i] * s);
};

export function arc(game, a, b) {
  return game.tuning.radius * Math.atan2(Math.hypot(...cross(a, b)), dot(a, b));
}

export function bearing(game, target, last = 0) {
  const forward = dot(target, game.h);
  const right = dot(target, cross(game.h, game.p));
  return Math.hypot(forward, right) < game.tuning.bearingDeadZone ? last : Math.atan2(right, forward);
}

export function createGame({ seed = 1, tuning = TUNING } = {}) {
  const p = [0, 1, 0], h = [0, 0, 1];
  const firstHeading = rotate(h, cross(h, p), tuning.firstFriendDegrees * Math.PI / 180);
  const back = tuning.seedTrailSpacings * tuning.spacing;
  return {
    tuning, p, h, prev: { p, h }, stepLength: 0, count: 0,
    friend: { p: rotate(p, firstHeading, tuning.firstFriendDistance / tuning.radius) },
    tick: 0, dead: null, randomState: seed >>> 0,
    trail: [{ p: rotate(p, h, -back / tuning.radius), distance: -back }, { p, distance: 0 }],
  };
}

export function trailPose(game, back) {
  const { trail, tuning } = game;
  let low = 0, high = trail.length - 1;
  const distance = trail[high].distance - back;
  while (high - low > 1) {
    const mid = (low + high) >>> 1;
    if (trail[mid].distance < distance) low = mid;
    else high = mid;
  }
  const start = trail[low].p;
  const axis = unit(cross(start, trail[high].p));
  const p = rotate(start, cross(axis, start), (distance - trail[low].distance) / tuning.radius);
  return { p, h: cross(axis, p) };
}

// Mulberry32.
function random(game) {
  let x = game.randomState = (game.randomState + 0x6D2B79F5) >>> 0;
  x = Math.imul(x ^ (x >>> 15), x | 1);
  x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
  return ((x ^ (x >>> 14)) >>> 0) / 0x100000000;
}

function spawn(game, followers) {
  const { spawnBandTries, spawnGlobalTries, spawnBandMax, spawnFromHead, spawnFromTail } = game.tuning;
  for (let i = 0; i < spawnBandTries + spawnGlobalTries; i++) {
    const y = 2 * random(game) - 1, angle = 2 * Math.PI * random(game);
    const r = Math.sqrt(1 - y * y);
    const p = [r * Math.cos(angle), y, r * Math.sin(angle)];
    const distance = arc(game, game.p, p);
    if (distance < spawnFromHead || (i < spawnBandTries && distance > spawnBandMax)) continue;
    if (followers.every(follower => arc(game, follower, p) >= spawnFromTail)) return { p };
  }
  return null;
}

export function step(game, turn) {
  if (game.dead) return [];
  const { p, h, tuning, trail } = game;
  const { radius, dt, turnRate, speedBase, speedPerFriend, speedMax, spacing, hit, pickup } = tuning;
  const heading = rotate(h, cross(h, p), turn * turnRate * dt);
  const axis = unit(cross(p, heading));
  game.prev = { p, h };
  game.stepLength = dt * Math.min(speedMax, speedBase + speedPerFriend * game.count);
  game.p = unit(rotate(p, cross(axis, p), game.stepLength / radius));
  game.h = unit(cross(axis, game.p));
  game.tick++;
  const distance = trail.at(-1).distance + game.stepLength;
  trail.push({ p: game.p, distance });

  const followers = [];
  let nearest = hit, follower = -1;
  for (let i = 0; i < game.count; i++) {
    const { p } = trailPose(game, (i + 1) * spacing);
    followers.push(p);
    const gap = arc(game, game.p, p);
    if (gap < nearest) {
      nearest = gap;
      follower = i;
    }
  }
  const events = [];
  if (follower >= 0) {
    game.dead = { follower };
    events.push({ type: 'death', follower });
  } else if (game.friend && arc(game, game.p, game.friend.p) < pickup) {
    const from = game.friend.p, index = game.count++;
    followers.push(trailPose(game, game.count * spacing).p);
    game.friend = spawn(game, followers);
    events.push({ type: 'pickup', index, from });
  } else if (!game.friend) {
    game.friend = spawn(game, followers);
  }

  const oldest = distance - (game.count + 1) * spacing;
  let keep = 0;
  while (keep + 1 < trail.length && trail[keep + 1].distance < oldest) keep++;
  if (keep) trail.splice(0, keep);
  return events;
}
