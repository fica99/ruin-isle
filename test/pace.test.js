import assert from 'node:assert/strict';
import test from 'node:test';
import { createPace } from '../src/view/pace.js';

const rhythms = [[60, 1], [72, 1], [75, 1], [90, 1], [120, 2], [144, 2], [240, 3], [30, 1]];

function screen(pace, rate, cost = () => 0, randomJitter = false) {   // cost(scale, drawn, detail) in ms
  let now = 0, count = 0, skip = 0, stamp = -1, drawn = 0, seed = 25;
  return {
    get now() { return now; },
    get drawn() { return drawn; },
    rate, cost,
    miss(slots) { skip += slots; },
    next(drawing = true) {
      const period = 1000 / this.rate;
      now += period * (1 + skip);
      skip = 0;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const jitter = randomJitter ? 4 * (seed / 2 ** 32 - .5) : 2 * Math.sin(++count * 1.3);
      stamp = Math.max(stamp, Math.round(now + jitter));
      const frame = pace.tick(stamp, drawing);
      if (frame.draw) {
        drawn++;
        skip = Math.floor(this.cost(pace.scale, drawn, pace.detail) / period);
      }
      return frame;
    },
    run(seconds, drawing = true) {
      const end = now + seconds * 1000;
      while (now < end) this.next(drawing);
    }
  };
}

test('rounded and jittery stamps give the screen rate and draw cadence', () => {
  for (const [rate, every] of rhythms) {
    const pace = createPace(), display = screen(pace, rate, undefined, true);
    display.run(2);
    assert.ok(Math.abs(pace.rate - rate) < 2, `${rate} Hz: ${pace.rate}`);
    assert.equal(pace.every, every);
    const before = display.drawn, start = display.now, missed = pace.stats.missed;
    display.run(5);
    const fps = (display.drawn - before) * 1000 / (display.now - start);
    assert.ok(Math.abs(fps - rate / every) < 1, `${rate} Hz: ${fps} fps`);
    const noisy = createPace(), shaky = screen(noisy, rate, undefined, true);
    shaky.run(2);
    const from = shaky.drawn, at = shaky.now;
    shaky.run(5);
    assert.ok((shaky.drawn - from) * 1000 / (shaky.now - at) <= rate / every + 1, `${rate} Hz with 4 ms jitter`);
    assert.equal(pace.stats.missed, missed);
    if (rate === 240) {
      // Stamps 2 ms early for 17 refreshes, then 2 ms late for 5: still every third refresh, 800 pictures in 10 s.
      const steady240 = createPace();
      let pictures = 0;
      for (let i = 0; i < 240 * 12; i++) if (steady240.tick(Math.round(i * 1000 / 240 + (i % 22 < 17 ? -2 : 2))).draw && i >= 480) pictures++;
      assert.equal(pictures, 800);
      assert.equal(steady240.stats.missed, 0);
    }
    if (rate === 144) {
      // One stamp in four 2 ms early at 180 Hz, the rest 2 ms late: every second refresh, 900 pictures in 10 s.
      const steady180 = createPace();
      let pictures = 0;
      for (let i = 0; i < 180 * 12; i++) if (steady180.tick(Math.round(i * 1000 / 180 + (i % 4 === 0 ? -2 : 2))).draw && i >= 360) pictures++;
      assert.equal(steady180.rate, 180);
      assert.equal(steady180.every, 2);
      assert.equal(pictures, 900);
    }
    if (every > 1) {
      while (!display.next().draw) {}
      display.miss(every - 1);
      assert.equal(display.next().draw, true, `${rate} Hz: missed callbacks still pass slots`);
    }
  }
});

test('the snapped clock tracks a minute of jitter and missing callbacks', () => {
  for (const [rate] of rhythms) {
    const pace = createPace(), display = screen(pace, rate);
    display.run(2);
    const start = display.now, frame = display.next();
    let seconds = frame.real;
    for (let i = 1; display.now - start < 60000; i++) {
      if (i % 127 === 0) display.miss(2);
      assert.equal(display.next(), frame);
      seconds += frame.real;
      if (i < 120) assert.ok(Math.abs(frame.real * rate - 1) <= .06, `${rate} Hz: ${frame.real}`);
    }
    assert.ok(Math.abs(seconds * 1000 - (display.now - start)) < 20, `${rate} Hz: ${seconds} s`);
    pace.restart();
    display.miss(rate * 10);
    assert.equal(display.next().real, 0);
  }
});

test('scale drops quickly, recovers slowly and settles below the GPU limit', () => {
  const pace = createPace(), display = screen(pace, 60, scale => 3 + 19 * scale);
  const changes = [];
  let scale = pace.scale;
  while (display.now < 300000) {
    display.next();
    if (scale !== pace.scale) {
      scale = pace.scale;
      changes.push([display.now, scale]);
    }
  }
  assert.ok(changes[0][0] < 600, JSON.stringify(changes));
  const firstUp = changes.findIndex(([, value], i) => i && value > changes[i - 1][1]);
  assert.ok(firstUp > 0 && changes[firstUp][0] - changes[firstUp - 1][0] >= 3900);
  const failedHeight = changes[firstUp][1];
  const attempts = changes.filter(([, value], i) => value === failedHeight && value > changes[i - 1]?.[1]);
  // A height that failed is tried again later each time (30 s, 60, 120, 240), never given up for good: a fight ends.
  assert.ok(attempts.length >= 3 && attempts.length <= 5, JSON.stringify(attempts));
  const waits = attempts.slice(1).map(([time], i) => time - attempts[i][0]);
  assert.ok(waits[0] >= 30000 && waits.every((wait, i) => !i || wait >= waits[i - 1] * 1.5), JSON.stringify(waits));
  assert.ok(changes.length < 40, JSON.stringify(changes));
  assert.ok(scale >= .6 && scale <= (1000 / 60 - 3) / 19, String(scale));
  const fixed = createPace({ sharp: true });
  screen(fixed, 60, () => 22).run(10);
  assert.equal(fixed.scale, 1);
  assert.equal(fixed.rate, 60);
});

test('one long hitch keeps scale and cadence and drops excess time', () => {
  const pace = createPace(), display = screen(pace, 120);
  display.run(3);
  display.miss(120);
  assert.equal(display.next().real, .1);
  for (let i = 0; i < 10; i++) assert.ok(Math.abs(display.next().real - 1 / 120) < .0005);
  display.run(5);
  assert.equal(pace.scale, 1);
  assert.equal(pace.every, 2);
  assert.ok(pace.stats.missed > 100);
  assert.equal(pace.stats.longest, pace.stats.missed);
  assert.ok(pace.stats.p50 > 14 && pace.stats.p99 <= 21);

  // Every tenth callback missing at 60 Hz: each is a refresh without a new picture.
  const gappy = createPace();
  let when = 0;
  for (let i = 0; i < 60 * 3; i++) gappy.tick(when += 1000 / 60);
  const before = gappy.stats.missed;
  for (let i = 0; i < 300; i++) if ((i + 1) % 10) gappy.tick(when += 1000 / 60); else when += 1000 / 60;
  for (let i = 0; i < 70; i++) gappy.tick(when += 1000 / 60);     // a lost refresh is sure a second later
  assert.ok(Math.abs(gappy.stats.missed - before - 30) <= 1, String(gappy.stats.missed - before));

  // WebKit hands out callbacks late and catches up: no picture is lost, so nothing may change.
  const lagging = createPace();
  let now = 0;
  for (let i = 0; i < 1200; i++) lagging.tick(now += i % 10 < 5 ? [23, 22, 24, 21, 10][i % 5] : [8, 16, 17, 13, 12][i % 5]);
  assert.equal(lagging.scale, 1);
  assert.equal(lagging.rate, 60);
  assert.ok(lagging.stats.missed < 4, String(lagging.stats.missed));
  const fast = createPace(), smooth = screen(fast, 120);
  smooth.run(3);
  let stamp = Math.ceil(smooth.now) + 2, passed = 0, seconds = 0;
  for (let i = 0; i < 1200; i++) {
    const step = [14, 3, 14, 2, 14, 3][i % 6];
    passed += step;
    seconds += fast.tick(stamp += step).real;
  }
  assert.ok(Math.abs(seconds * 1000 - passed) < 40, `${seconds} s for ${passed} ms`);
  const uneven = createPace();
  stamp = 0;
  for (let i = 0; i < 1200; i++) uneven.tick(stamp += i < 200 ? 50 / 3 : [25, 25, 25, 25, 25, 8, 8, 9, 8, 9][i % 10]);
  assert.equal(uneven.rate, 60);
});

test('slow mode waits for sustained misses at the lowest scale', () => {
  const pace = createPace(), display = screen(pace, 60, () => 20);
  while (pace.scale > .55 && display.now < 2000) {
    display.next();
    assert.equal(pace.slow, false);
  }
  assert.equal(pace.scale, .55);
  const atFloor = display.drawn;
  while (!pace.slow && display.now < 5000) display.next();
  assert.ok(display.drawn - atFloor >= 40);
  assert.equal(pace.slow, true);
  assert.equal(pace.every, 2);
  assert.equal(pace.rate, 60);
  display.run(12);
  assert.ok(pace.scale > .55);
  assert.equal(pace.slow, true);
  pace.place();
  assert.equal(pace.scale, 1);
  assert.equal(pace.slow, false);
  assert.equal(pace.stats.drawn, 0);
  assert.equal(display.next().real, 0);
});

test('small repeated misses lower scale and a screen rate change alone leaves it intact', () => {
  const pace = createPace();
  const display = screen(pace, 60, (_, draw) => draw % 20 < 3 ? 20 : 0);
  display.run(.6);
  assert.equal(pace.scale, 1);
  assert.equal(pace.detail, 1);
  display.run(.75);
  assert.equal(pace.scale * pace.detail < 1, true);        // five late in three windows: one step down the ladder

  const phone = createPace(), mobile = screen(phone, 60);
  mobile.run(2, false);
  assert.equal(mobile.drawn, 0);
  mobile.rate = 30;
  mobile.run(3);
  assert.equal(phone.rate, 30);
  assert.equal(phone.scale, 1);
  mobile.rate = 60;
  mobile.run(.3);
  assert.equal(phone.rate, 60);
  assert.equal(phone.scale, 1);
});

// A phone that cannot keep up: one picture in eight takes two refreshes. What costs decides what helps. Late is a
// picture shown later than its rhythm asks (in slow mode a refresh skipped between pictures is the rhythm, not a loss).
function lateOneInEight(work) {
  const pace = createPace();
  let drawn = 0, skip = 0, now = 0, previous = null, late = 0;
  for (let i = 0; now < 25000; i++) {
    now += 1000 / 60 * (1 + skip);
    skip = 0;
    const frame = pace.tick(Math.round(now));
    if (!frame.draw) continue;
    drawn++;
    if (now > 20000 && previous !== null && now - previous > (pace.every + .5) * 1000 / 60) late++;
    previous = now;
    skip = Math.floor((drawn % 8 === 0 ? work(pace.scale, pace.detail) : 10) / (1000 / 60));
  }
  return { pace, late };
}

test('a phone late one picture in eight ends steady: fewer pixels, less detail, or half the rhythm', () => {
  // Fill-bound: fewer pixels help.
  const fill = lateOneInEight(scale => 6 + 16 * scale);
  assert.ok(fill.late <= 2 && !fill.pace.slow && fill.pace.scale < 1, JSON.stringify({ late: fill.late, scale: fill.pace.scale }));
  // Grass-bound (vertices or the main thread): less detail helps, pixels do not.
  const grass = lateOneInEight((scale, detail) => 9 + 13 * detail);
  assert.ok(grass.late <= 2 && !grass.pace.slow && grass.pace.detail < 1, JSON.stringify({ late: grass.late, detail: grass.pace.detail }));
  // Nothing helps: the rhythm halves and stays steady at 30.
  const busy = lateOneInEight(() => 22);
  assert.ok(busy.late <= 2 && busy.pace.slow && busy.pace.every === 2, JSON.stringify({ late: busy.late, slow: busy.pace.slow }));
});

test('a fight that ends gives back the full rhythm, the pixels and the detail', () => {
  const pace = createPace();
  let now = 0, skip = 0, drawn = 0;
  const run = (seconds, cost) => {
    const end = now + seconds * 1000;
    while (now < end) {
      now += 1000 / 60 * (1 + skip);
      skip = 0;
      if (pace.tick(Math.round(now)).draw) skip = Math.floor(cost(++drawn, pace.detail) / (1000 / 60));
    }
  };
  run(20, n => n % 8 === 0 ? 22 : 10);                     // a fight nothing helps: half rhythm
  assert.equal(pace.slow, true);
  run(120, () => 8);                                        // then a quiet walk
  assert.equal(pace.slow, false);
  assert.equal(pace.scale, 1);
  assert.equal(pace.detail, 1);
  // While the load lasts, the full rhythm is tried from the cheapest rung, fails within a second, and waits longer each time.
  const held = createPace();
  now = skip = drawn = 0;
  let tries = 0, unsteady = 0, wasSlow = false;
  const end = 300000;
  while (now < end) {
    now += 1000 / 60 * (1 + skip);
    skip = 0;
    if (held.tick(Math.round(now)).draw) skip = Math.floor((++drawn % 8 === 0 ? 22 : 10) / (1000 / 60));
    if (wasSlow && !held.slow) tries++;
    if (now > 20000 && !held.slow) unsteady += 1000 / 60;
    wasSlow = held.slow;
  }
  assert.ok(tries >= 2 && tries <= 5, String(tries));
  assert.ok(unsteady < 6000, `${Math.round(unsteady)} ms at full rhythm under the load`);
});
