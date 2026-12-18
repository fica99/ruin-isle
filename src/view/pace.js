// The rhythm of pictures: which callback draws, how much time the game gets, and how many pixels a picture may have.
// Pure: stamps in, decisions out. One idea carries it: the screen refreshes on a grid of its own period, and every
// callback is put on that grid by a smoothed phase. Its place on the grid says when to draw and what was lost.

const RATES = [30, 48, 50, 60, 72, 75, 85, 90, 100, 120, 144, 165, 180, 200, 240, 360];
const FLOOR = 55;

/** The known screen rate a step belongs to (as a period), or 0 when it is none. */
function known(step) {
  if (!(step > 0)) return 0;
  let best = 0, distance = Infinity;
  for (const hz of RATES) {
    const d = Math.abs(hz - 1000 / step);
    if (d < hz * .045 && d < distance) { best = 1000 / hz; distance = d; }
  }
  return best;
}

export function createPace({ sharp = false } = {}) {
  const frame = { real: 0, draw: false };
  const steps = new Float64Array(64), distances = new Float32Array(240);
  const failures = new Uint8Array(101), blockedUntil = new Float64Array(101);
  // The lowest count of lost refreshes over the last second: a callback that rounded one refresh late and the next
  // that rounds one early leave no trace in it, a callback that never came does (a monotone queue of [time, count]).
  const lowTimes = new Float64Array(1024), lowValues = new Float64Array(1024);
  let lowHead = 0, lowTail = 0;
  let scale = 100, period = 1000 / 60, every = 1, slow = false;
  let previous = null, clock = 0, debt = 0;
  let anchor = 0, behind = false, fresh = true, index = 0, callbacks = 0, target = -1, lastDraw = null;
  let stepCount = 0, nextStep = 0, probe = 0, candidate = 0, settleUntil = 0, provisional = 0, lateAtFull = 0, lastLate = 0, deafUntil = 0, nextProbe = 0, probeWait = 2000;
  let windowDrawn = 0, windowLate = 0, smallWindows = 0, floorWindows = 0, calmSince = 0, raisedAt = -Infinity;
  let drawn = 0, sampleCount = 0, counted = 0, base = 0, longest = 0;

  // Slow mode halves a 60 Hz screen. At 48 or 50 Hz there is no even rhythm left above 30, so every refresh stays.
  // 180 Hz sits on the tie of rate / 72 = 2.5 and keeps every second refresh.
  const drawEvery = () => {
    const rate = Math.round(1000 / period);
    return Math.max(1, slow ? Math.floor(rate / 30) : Math.round(rate / 72 - .05));
  };

  function clearWindows() {
    windowDrawn = windowLate = smallWindows = floorWindows = 0;
    calmSince = clock;
  }

  /** A new grid: what the old one counted as lost and is now sure of stays, the rest was a wrong rhythm. */
  function regrid() {
    counted += sure();
    base = index - callbacks;
    lowHead = lowTail = 0;
    fresh = true;
    target = -1;
    lastDraw = null;
    every = drawEvery();
    settleUntil = clock + 1000;
    clearWindows();
  }

  function setPeriod(step) {
    period = step;
    slow = false;                                          // a new screen rate is a new start, also for the slow mode
    scale = sharp ? 100 : scale === FLOOR ? 100 : scale;   // and what a wrong rhythm made it give up comes back
    debt = 0;                                              // what the wrong rhythm owed is forgiven
    regrid();
  }

  function restart() {
    previous = null;
    debt = stepCount = nextStep = probe = 0;
    regrid();
  }

  function place() {
    scale = 100;
    slow = false;
    drawn = sampleCount = counted = longest = deafUntil = 0;
    raisedAt = -Infinity;
    failures.fill(0);
    blockedUntil.fill(0);
    restart();
  }

  /** Lost refreshes this grid is sure of: the lowest count of the last second. */
  const sure = () => lowHead === lowTail ? 0 : Math.max(0, lowValues[lowHead] - base);

  function remember(time, lost) {
    while (lowTail > lowHead && lowValues[(lowTail - 1) & 1023] >= lost) lowTail--;
    lowTimes[lowTail & 1023] = time;
    lowValues[lowTail & 1023] = lost;
    lowTail++;
    while (lowTail - lowHead > 1 && lowTimes[lowHead & 1023] < time - 1000) lowHead++;
    if (lowTail - lowHead > 1000) lowHead = lowTail - 1000;
  }

  /** The last n steps are one rhythm: all but a fifth lie near their middle (a missing callback is allowed). */
  function alike(n) {
    const m = middle(n);
    let near = 0;
    for (let i = 1; i <= n; i++) {
      const s = steps[(nextStep + steps.length - i) % steps.length];
      if (s > m * .75 - 1 && s < m * 1.33 + 1) near++;
    }
    return m > 0 && near >= n * .8;
  }
  const mean = n => {
    let sum = 0;
    for (let i = 1; i <= n; i++) sum += steps[(nextStep + steps.length - i) % steps.length];
    return sum / n;
  };
  // The typical step: missing callbacks (long steps) and jittery stamps do not move it.
  const sorted = new Float64Array(64);
  function middle(n) {
    if (stepCount < n) return 0;
    for (let i = 0; i < n; i++) sorted[i] = steps[(nextStep + steps.length - 1 - i) % steps.length];
    const part = sorted.subarray(0, n).sort(), m = part[n >> 1];
    // The mean of the steps near the median: a lost callback's double step and a stamp jumping back are left out.
    let sum = 0, count = 0;
    for (let i = 0; i < n; i++) if (part[i] > m * .5 && part[i] < m * 1.5) { sum += part[i]; count++; }
    return sum / count;
  }


  /** The screen's rate from the steps between callbacks. Returns true when this callback must not draw (a probe). */
  function observe(step, drawing) {
    steps[nextStep] = step;
    nextStep = (nextStep + 1) % steps.length;
    stepCount = Math.min(stepCount + 1, steps.length);
    if (probe) {
      // A probe draws nothing for four callbacks: if the last three stay long without the load, it is the screen.
      if (--probe) return true;
      for (let i = 0; i < 3; i++) sorted[i] = steps[(nextStep + steps.length - 1 - i) % steps.length];
      const clear = sorted.subarray(0, 3).sort()[1];          // the median: one missing callback among them does not count
      if (clear > period * 1.07 && clear > candidate * .85) { setPeriod(candidate); provisional = clock + 2000; probeWait = 2000; }
      else probeWait = Math.min(probeWait * 2, 16000);
      stepCount = 0;
      return false;
    }
    // Faster: the plain mean of 32 steps (jitter cancels out, a missing callback only makes it longer), or ten
    // clearly short steps when the rate is far off.
    const plain = stepCount >= 32 ? known(mean(32)) : 0, quick = alike(10) && known(middle(10));
    // A first guess (ten steps, or a probe) may still be corrected either way by the long sample for two seconds.
    if (plain && plain < period * .95) { setPeriod(plain); provisional = 0; return false; }
    // (Only where the typical step and the plain mean tell the same story: lost callbacks may make the mean a little
    // longer, a rhythm of long and short steps makes the typical step meaningless.)
    const typical = clock < provisional && stepCount >= 48 ? middle(Math.min(64, stepCount)) : 0;
    const settled = typical && typical < mean(32) * 1.02 && typical > mean(32) * .85 && known(typical);
    if (settled && Math.abs(settled - period) > period * .02) { setPeriod(settled); provisional = 0; return false; }
    if (quick && quick < period * .8) { setPeriod(quick); provisional = clock + 2000; return false; }
    if (stepCount < 16) return false;                     // 48 and 50 Hz lie 4 % apart: sixteen steps tell them apart
    const usualStep = middle(Math.min(64, stepCount)), whole = mean(Math.min(32, stepCount));
    const usual = usualStep < whole * 1.02 && usualStep > whole * .85 && known(usualStep);
    if (usual > period * 1.07) {
      if (!drawing) { setPeriod(usual); provisional = clock + 2000; return false; }     // slower while nothing is drawn
      if (clock >= nextProbe) {                                                 // slower while drawing: load or screen?
        candidate = usual;
        probe = 4;
        nextProbe = clock + probeWait;
        return true;
      }
    }
    return false;
  }

  function lower() {
    if (clock - raisedAt <= 4000) {
      failures[scale]++;
      blockedUntil[scale] = clock + 30000;
    }
    if (scale === 100) lateAtFull = windowLate;
    scale = Math.max(FLOOR, scale - 8);
    raisedAt = -Infinity;
    clearWindows();
  }

  // Resolution: windows of 20 pictures. Late refreshes are those the grid says no callback came for; one per gap
  // at most, so a lone hitch changes nothing.
  function adjust(late) {
    if (clock < settleUntil) return;                       // a new rhythm settles before it may judge the pictures
    windowLate = late > 0 ? windowLate + 1 : late < 0 && windowLate ? windowLate - 1 : windowLate;
    windowDrawn++;
    if (clock < deafUntil) { if (windowDrawn === 20) windowDrawn = windowLate = 0; return; }
    if (windowLate >= 4 && scale > FLOOR && !sharp) return lower();
    if (windowDrawn === 20) {
      smallWindows = windowLate >= 3 ? smallWindows + 1 : 0;      // the design: 3 late of 20 in three windows
      floorWindows = scale === FLOOR && windowLate >= 4 ? floorWindows + 1 : 0;
      lastLate = windowLate;
      if (windowLate >= 2) calmSince = clock;
      windowDrawn = windowLate = 0;
      if (smallWindows === 3 && scale > FLOOR && !sharp) lower();
      if (floorWindows === 2 && !slow) {
        // Now and then late, as often at the floor as at full size: the pictures are not what costs. Give the pixels
        // back and leave the rhythm. Late all the time is load, and half the pictures help.
        if (lastLate >= lateAtFull - 1 && lastLate < 10) { scale = 100; deafUntil = clock + 30000; clearWindows(); return; }
        slow = true;
        every = drawEvery();
        clearWindows();
      }
    }
    if (sharp || scale === 100 || clock - calmSince < 4000) return;
    const next = Math.min(100, scale + 4);
    if (failures[next] >= 2 || clock < blockedUntil[next]) return;
    scale = next;
    calmSince = raisedAt = clock;
    windowDrawn = windowLate = smallWindows = 0;
  }

  /** Time for the game: whole refreshes, a small lag paid back slowly, a hitch capped at .1 s. */
  function timeStep(step) {
    if (step >= 100) {
      debt = 0;
      return .1;
    }
    // Whole refreshes by the step itself; a lag of the stamps is paid back slowly, a whole refresh of it at once.
    const elapsed = debt + step, gap = step > period + Math.max(period * .6, Math.min(5, period * .8));
    const n = gap ? Math.max(1, Math.round(elapsed / period)) : elapsed > period * 2.5 ? 2 : elapsed < period * -.5 ? 0 : 1;
    const snapped = n * period;
    debt += step - snapped;
    const pay = Math.max(-period * .05, Math.min(period * .05, debt));
    debt -= pay;
    return Math.max(0, snapped + pay) / 1000;
  }

  // Loading passes false so refresh changes can be measured without probing.
  function tick(now, drawing = true) {
    const first = previous === null;
    const step = first ? 0 : Math.max(0, now - previous);
    previous = first ? now : previous + step;
    clock += step;
    const skip = !first && observe(step, drawing);

    // The grid: which refresh this callback belongs to. A callback is one refresh after the last unless its stamp is
    // more than three quarters of a refresh off the grid: jitter of a stamp is common, a lost callback is not, and a
    // lost one whose stamp came early is still found by the next, which is then a whole refresh late.
    let n = first ? 0 : Math.max(1, Math.round(step / period));
    if (fresh) { anchor = now; fresh = false; }
    else {
      const off = (now - anchor - period) / period;
      n = off > .75 ? 1 + Math.round(off) : off < -.75 ? 0 : 1;
      // Half a refresh late twice in a row is no jitter: a callback was lost whose next came early.
      if (n === 1 && off > .5 && behind) { n = 2; behind = false; } else behind = n === 1 && off > .5;
      if (n > 9) anchor = now - n * period;                // after a hitch the phase starts anew
      anchor += n * period;
      anchor += Math.max(-period * .02, Math.min(period * .02, (now - anchor) * .1));     // follows a rate a hair off, not a lost callback
    }
    index += n;
    callbacks++;
    const lost = index - callbacks;
    remember(clock, lost);
    longest = Math.max(longest, n - 1);

    frame.real = first ? 0 : timeStep(step);
    frame.draw = drawing && !skip && (target < 0 || every === 1 || index >= target);
    if (!drawing) {
      target = -1;
      lastDraw = null;
      clearWindows();
    }
    if (!frame.draw) return frame;

    drawn++;
    if (lastDraw !== null) {
      // A picture later than its refresh on the grid, one at most per picture: a hitch is not a slow machine.
      // A picture that rounded early pays a late one back (every refresh drawing, jittery stamps).
      const late = index - target;
      distances[sampleCount++ % distances.length] = now - lastDraw;
      adjust(late);
    }
    // The next picture's refresh on the grid; far behind (a hitch) the grid starts again from here.
    target = target < 0 || index - target >= every ? index + every : target + every;
    lastDraw = now;
    return frame;
  }

  return {
    tick, restart, place,
    get scale() { return scale / 100; },
    get every() { return every; },
    get rate() { return Math.round(1000 / period); },
    get slow() { return slow; },
    get stats() {
      const sorted = distances.slice(0, Math.min(sampleCount, distances.length)).sort();
      const pick = p => sorted[Math.ceil(sorted.length * p) - 1] ?? 0;
      return { drawn, missed: counted + sure(), longest, p50: pick(.5), p95: pick(.95), p99: pick(.99) };
    }
  };
}
