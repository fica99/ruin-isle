import assert from 'node:assert/strict';
import test from 'node:test';
import { arc, bearing, createGame, step, trailPose } from '../src/sim.js';
import { TUNING } from '../src/tuning.js';

const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `expected ${actual} near ${expected}`);
};
const sameVector = (a, b) => a.forEach((x, i) => close(x, b[i]));
const ahead = (game, distance) => {
  const angle = distance / game.tuning.radius;
  return game.p.map((x, i) => x * Math.cos(angle) + game.h[i] * Math.sin(angle));
};
const keepAway = game => { game.friend = { p: game.p.map(x => -x) }; };
const fixedSpeed = (speed, tuning = {}) => ({ ...TUNING, speedBase: speed, speedMax: speed, ...tuning });

function collect(game) {
  const from = ahead(game, game.tuning.speedBase * game.tuning.dt);
  const index = game.count;
  game.friend = { p: from };
  assert.deepEqual(step(game, 0), [{ type: 'pickup', index, from }]);
  assert.equal(game.count, index + 1);
}

function makeRoomForPickup(game) {
  const { spacing, speedBase, dt } = game.tuning;
  const gapTicks = Math.ceil(spacing / (speedBase * dt));
  for (let i = 1; i < gapTicks; i++) {
    keepAway(game);
    assert.deepEqual(step(game, 0), []);
  }
}

function grow(game, count) {
  for (let i = 0; i < count; i++) {
    if (i > 0) makeRoomForPickup(game);
    collect(game);
  }
}

function checkSpawn(game) {
  assert.ok(game.friend);
  const { p } = game.friend;
  const { spawnFromHead, spawnFromTail, spacing } = game.tuning;
  close(Math.hypot(...p), 1);
  assert.ok(arc(game, game.p, p) >= spawnFromHead);
  for (let i = 1; i <= game.count; i++) {
    assert.ok(arc(game, trailPose(game, i * spacing).p, p) >= spawnFromTail);
  }
}

test('head stays on the sphere with an orthogonal heading after 10,000 mixed steps', () => {
  const game = createGame();
  for (let i = 0; i < 10_000; i++) {
    keepAway(game);
    const { p, h } = game;
    assert.deepEqual(step(game, Math.sin(i / 37)), []);
    assert.deepEqual(game.prev, { p, h });
    close(Math.hypot(...game.p), 1);
    close(Math.hypot(...game.h), 1);
    close(game.p.reduce((dot, x, j) => dot + x * game.h[j], 0), 0);
  }
  assert.equal(game.tick, 10_000);
});

test('without input the head moves and returns with the same heading after one great circle', () => {
  const ticks = 720;
  const speed = 2 * Math.PI * TUNING.radius / (ticks * TUNING.dt);
  const game = createGame({ tuning: fixedSpeed(speed) });
  const { p, h } = game;
  assert.deepEqual(game.prev, { p, h });
  assert.equal(game.stepLength, 0);
  for (let i = 1; i <= ticks; i++) {
    keepAway(game);
    step(game, 0);
    if (i === ticks / 4) sameVector(game.p, h);
  }
  sameVector(game.p, p);
  sameVector(game.h, h);
  assert.equal(game.count, 0);
});

test('left and right turns mirror each other', () => {
  const left = createGame(), right = createGame();
  const { p: start } = right;
  close(arc(right, start, right.friend.p), 4.6);
  close(bearing(right, right.friend.p), 22 * Math.PI / 180);
  assert.equal(bearing(right, start, 0.7), 0.7);
  assert.equal(bearing(right, start.map(x => -x), -0.7), -0.7);
  const mirror = ([x, y, z]) => [-x, y, z];
  close(bearing(left, mirror(right.friend.p)), -22 * Math.PI / 180);
  step(left, -1);
  step(right, 1);
  assert.ok(right.p[0] < 0);
  const angle = TUNING.turnRate * TUNING.dt;
  const mid = trailPose(right, right.stepLength / 2);
  close(arc(right, start, mid.p), right.stepLength / 2);
  close(arc(right, mid.p, right.p), right.stepLength / 2);
  close(mid.h[0] / mid.h[2], -Math.tan(angle));
  assert.ok(mid.p[2] > 0);
  for (let i = 0; i < 100; i++) {
    sameVector(left.p, mirror(right.p));
    sameVector(left.h, mirror(right.h));
    keepAway(left);
    keepAway(right);
    step(left, -1);
    step(right, 1);
  }
});

test('pickup adds exactly one follower and one score and spawns a new friend', () => {
  const game = createGame();
  collect(game);
  close(game.stepLength, TUNING.speedBase * TUNING.dt);
  checkSpawn(game);
  assert.ok(arc(game, game.p, game.friend.p) <= TUNING.spawnBandMax);
  const { p } = trailPose(game, TUNING.spacing);
  close(arc(game, game.p, p), TUNING.spacing);
  assert.deepEqual(step(game, 0), []);
  assert.equal(game.count, 1);
  close(game.stepLength, (TUNING.speedBase + TUNING.speedPerFriend) * TUNING.dt);
});

test('trail growth keeps each new follower one spacing behind the previous one', () => {
  const game = createGame();
  const { spacing, speedMax, dt } = game.tuning;
  for (let count = 1; count <= 9; count++) {
    if (count > 1) makeRoomForPickup(game);
    collect(game);
    let previous = game.p;
    for (let i = 1; i <= count; i++) {
      const { p } = trailPose(game, i * spacing);
      close(arc(game, previous, p), spacing);
      close(arc(game, game.p, p), i * spacing);
      previous = p;
    }
  }
  close(game.stepLength, speedMax * dt);
  makeRoomForPickup(game);
  close(game.stepLength, speedMax * dt);
  const cutoff = game.trail.at(-1).distance - (game.count + 1) * spacing;
  assert.ok(game.trail[0].distance <= cutoff && game.trail[1].distance >= cutoff);
});

test('short tails survive several laps at full turn in both directions at base and capped speed', () => {
  for (const [speed, count] of [[TUNING.speedBase, 7], [TUNING.speedMax, 9]]) {
    for (const turn of [-1, 1]) {
      const game = createGame({ tuning: fixedSpeed(speed) });
      grow(game, count);
      const lapTicks = Math.ceil(2 * Math.PI / (TUNING.turnRate * TUNING.dt));
      for (let i = 0; i < 4 * lapTicks; i++) {
        keepAway(game);
        assert.deepEqual(step(game, turn), []);
      }
      assert.equal(game.dead, null);
      assert.equal(game.count, count);
    }
  }
});

test('long tails end the run at full turn and straight around the great circle', () => {
  const cases = [
    [TUNING.speedBase, 8, -1],
    [TUNING.speedBase, 8, 1],
    [TUNING.speedMax, 10, -1],
    [TUNING.speedMax, 10, 1],
    [TUNING.speedBase, 48, 0],
  ];
  for (const [speed, count, turn] of cases) {
    const game = createGame({ tuning: fixedSpeed(speed) });
    grow(game, count);
    const ticks = turn ? 120 : Math.ceil(2 * Math.PI * TUNING.radius / (speed * TUNING.dt));
    let events = [];
    for (let i = 0; i < ticks && !game.dead; i++) {
      keepAway(game);
      events = step(game, turn);
    }
    assert.deepEqual(game.dead, { follower: count - 1 });
    assert.deepEqual(events, [{ type: 'death', follower: count - 1 }]);
    assert.ok(arc(game, game.p, trailPose(game, count * TUNING.spacing).p) < TUNING.hit);
  }
});

test('death and pickup on the same tick: death wins and the score stays put', () => {
  const tuning = fixedSpeed(TUNING.speedBase, { hit: 2.2 });
  const game = createGame({ tuning });
  collect(game);
  tuning.hit = TUNING.hit;
  makeRoomForPickup(game);
  collect(game);
  tuning.hit = 2.2;
  const friend = game.friend = { p: ahead(game, TUNING.speedBase * TUNING.dt) };
  assert.deepEqual(step(game, 0), [{ type: 'death', follower: 0 }]);
  assert.deepEqual(game.dead, { follower: 0 });
  assert.equal(game.count, 2);
  assert.equal(game.friend, friend);
  assert.ok(arc(game, game.p, friend.p) < tuning.pickup);
  assert.ok(arc(game, game.p, trailPose(game, 2 * tuning.spacing).p) < tuning.hit);
  const deadGame = structuredClone(game);
  assert.deepEqual(step(game, 1), []);
  assert.deepEqual(game, deadGame);

  const turning = createGame({ tuning: fixedSpeed(TUNING.speedBase) });
  grow(turning, 7);
  for (let i = 0; i < 130; i++) {
    keepAway(turning);
    assert.deepEqual(step(turning, 1), []);
  }
  turning.tuning.hit = TUNING.spacing;
  assert.deepEqual(step(turning, 1), [{ type: 'death', follower: 6 }]);
  assert.ok(arc(turning, turning.p, trailPose(turning, TUNING.spacing).p) < turning.tuning.hit);
});

test('spawns stay legal across seeds and tails, and resume when the full planet frees up', () => {
  for (let seed = 0; seed < 200; seed++) {
    const game = createGame({ seed });
    for (let size = 0; size <= seed % 13; size++) {
      if (size > 0) makeRoomForPickup(game);
      collect(game);
      checkSpawn(game);
    }
  }
  const global = createGame({ tuning: { ...TUNING, spawnBandMax: 1 } });
  collect(global);
  checkSpawn(global);

  const game = createGame({ tuning: fixedSpeed(TUNING.speedBase, { hit: 0, spawnFromTail: 14 }) });
  // Along more than half the equator, the tail blocks both hemispheres.
  grow(game, 27);
  game.friend = null;
  const { tick } = game;
  assert.deepEqual(step(game, 0), []);
  assert.equal(game.tick, tick + 1);
  assert.equal(game.friend, null);
  for (let i = 0; i < 450 && !game.friend; i++) assert.deepEqual(step(game, 1), []);
  checkSpawn(game);
});

test('same seed and inputs give the same game', () => {
  const a = createGame({ seed: 91 }), b = createGame({ seed: 91 });
  const other = createGame({ seed: 92 });
  grow(a, 6);
  grow(b, 6);
  grow(other, 6);
  assert.notDeepEqual(a.friend, other.friend);
  for (let i = 0; i < 300; i++) {
    const turn = Math.cos(i / 27);
    assert.deepEqual(step(a, turn), step(b, turn));
  }
  assert.deepEqual(a, b);
});
