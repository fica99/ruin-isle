// The rhythm of pictures: which callback draws, how much time the game gets, and how many pixels a picture may have.
// Pure: stamps in, decisions out. One idea carries it: the screen refreshes on a grid of its own period, and every
// callback is put on that grid. Its place on the grid says when to draw and what was lost. test/pace-matrix.test.js
// is the specification.

const RATES = [30, 48, 50, 60, 72, 75, 85, 90, 100, 120, 144, 165, 180, 200, 240, 360];
// The ladder of cost: share of the scene's pixels and of its detail (grass, rain). Steps take pixels and detail in
// turn, because a phone may be held back by either: a fill-bound card wants fewer pixels, a vertex-bound one or a busy
// main thread fewer blades. The last step is the floor; only below it does the rhythm halve (slow mode).
const LADDER = [[100, 1], [100, .8], [92, .8], [92, .65], [84, .65], [84, .5], [76, .5], [76, .4], [68, .4], [60, .4], [55, .4]];
const LAST = LADDER.length - 1;

/** A step as a screen period: the nearest common rate within 4.5 %, else 0 (screens run at these rates; a rate a hair
 * off, such as 143.9 or 59.94 Hz, is then measured by the grid itself over a long baseline). */
function screenPeriod(step) {
  let best = 0, distance = Infinity;
  for (const hz of RATES) {
    const d = Math.abs(1000 / step - hz);
    if (d < hz * .045 && d < distance) { best = 1000 / hz; distance = d; }
  }
  return best;
}

export function createPace({ sharp = false } = {}) {
  const frame = { real: 0, draw: false };
  const steps = new Float64Array(64), sorted = new Float64Array(64), distances = new Float32Array(240);
  const failures = new Uint8Array(LADDER.length), blockedUntil = new Float64Array(LADDER.length);
  // The lowest count of lost refreshes over the last second: a callback counted one refresh late and the next counted
  // one early leave no trace in it, a callback that never came does (a monotone queue of [time, count]).
  const lowTimes = new Float64Array(1024), lowValues = new Float64Array(1024);
  // Where the grid stood up to two seconds ago, to measure its period over a long baseline (a ring of [time, refresh]).
  const pastTimes = new Float64Array(64), pastIndex = new Float64Array(64);
  let lowHead = 0, lowTail = 0, pastCount = 0;
  let rung = 0, period = 1000 / 60, every = 1, slow = false;
  let previous = null, clock = 0, debt = 0;
  let anchor = 0, fresh = true, index = 0, callbacks = 0, target = -1, lastDraw = null, behind = false;
  let hitch = 0, hitchWait = 0, confirmed = 0;
  let stepCount = 0, nextStep = 0, probe = 0, nextProbe = 0, probeWait = 2000;
  let settleUntil = 0, provisional = 0;
  let windowDrawn = 0, windowLost = 0, lost1 = 0, lost2 = 0, floorWindows = 0, calmSince = 0, raisedAt = -Infinity;
  let slowSince = 0, fastTriedAt = -Infinity, fastFailures = 0, fastBlockedUntil = 0;
  let drawn = 0, sampleCount = 0, counted = 0, base = 0, longest = 0;

  // Slow mode halves a 60 Hz screen. At 48 or 50 Hz there is no even rhythm left above 30, so every refresh stays.
  // 180 Hz sits on the tie of rate / 72 = 2.5 and keeps every second refresh.
  const drawEvery = () => {
    const rate = 1000 / period;
    return Math.max(1, slow ? Math.floor(rate / 30 + .02) : Math.round(rate / 72 - .05));
  };

  function clearWindows() {
    windowDrawn = windowLost = lost1 = lost2 = floorWindows = 0;
    calmSince = clock;
  }

  /** Lost refreshes this grid is sure of: the lowest count of the last second, and every hitch the steps after it proved. */
  const sure = () => Math.max(confirmed, lowHead === lowTail ? 0 : lowValues[lowHead & 1023] - base);

  /** A new grid: what the old one is sure of stays, the rest was a wrong rhythm. */
  function regrid() {
    counted += sure();
    base = index - callbacks;
    confirmed = hitch = hitchWait = 0;
    lowHead = lowTail = pastCount = 0;
    fresh = true;
    behind = false;
    target = -1;
    lastDraw = null;
    every = drawEvery();
    clearWindows();
  }

  function setPeriod(length) {
    period = length;
    slow = false;                                          // a new screen rate is a new start, also for the slow mode
    if (!sharp) rung = 0;                                  // and what a wrong rhythm made it give up comes back
    debt = 0;                                              // what the wrong rhythm owed is forgiven
    provisional = clock + 2000;                            // the long sample may still correct it for two seconds
    settleUntil = clock + 400;                             // a new rhythm settles before it may judge the pictures
    lost1 = lost2 = 0;                                     // windows of the old rhythm judge nothing
    forget();
    regrid();
  }

  function restart() {
    previous = null;
    debt = stepCount = nextStep = probe = provisional = nextProbe = 0;
    probeWait = 2000;
    regrid();
  }

  function place() {
    rung = 0;
    slow = false;
    forget();
    restart();
    drawn = sampleCount = counted = longest = 0;
  }

  function remember(time, lost) {
    while (lowTail > lowHead && lowValues[(lowTail - 1) & 1023] >= lost) lowTail--;
    lowTimes[lowTail & 1023] = time;
    lowValues[lowTail & 1023] = lost;
    lowTail++;
    while (lowTail - lowHead > 1 && lowTimes[lowHead & 1023] < time - 1000) lowHead++;
    if (lowTail - lowHead > 1000) lowHead = lowTail - 1000;
  }

  const recent = i => steps[(nextStep + steps.length - 1 - i) % steps.length];
  function mean(n) {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += recent(i);
    return sum / n;
  }
  /** The typical one of the last n steps. A lost callback leaves a long step with no short one after it: as many of the
   * longest as there are such steps are left out. A late stamp leaves a long step and a short one, and they stay, as
   * their mean is right. Then a sixteenth at both ends is cut evenly. */
  function typical(n) {
    for (let i = 0; i < n; i++) {
      const s = recent(i);
      let j = i;
      while (j > 0 && sorted[j - 1] > s) { sorted[j] = sorted[j - 1]; j--; }
      sorted[j] = s;
    }
    const m = sorted[n >> 1];
    let long = 0, short = 0;
    for (let i = 0; i < n; i++) { if (sorted[i] > m * 1.6) long++; else if (sorted[i] < m * .4) short++; }
    const top = n - Math.max(0, long - short), cut = top >> 4;
    let sum = 0;
    for (let i = cut; i < top - cut; i++) sum += sorted[i];
    return sum / (top - 2 * cut);
  }

  /** The screen period the last n steps tell, or 0. The typical step tells the rate only where the plain mean tells the
   * same story: lost callbacks may make the mean a little longer, a rhythm of long and short steps makes the typical
   * step meaningless. */
  function rateOf(n) {
    const usual = typical(n), whole = mean(Math.min(n, 32));
    return usual < whole * 1.02 && usual > whole * .92 ? screenPeriod(usual) : 0;
  }

  /** The screen's rate from the steps between callbacks. Returns true when this callback must not draw (a probe). */
  function observe(step, drawing) {
    steps[nextStep] = step;
    nextStep = (nextStep + 1) % steps.length;
    stepCount = Math.min(stepCount + 1, steps.length);
    if (probe) {
      // A probe draws nothing for four callbacks: if the steps stay long without the load, it is the screen.
      if (--probe) return true;
      // The four steps since: their mean, unless one is far longer than another (a lost callback), then the middle of
      // the other three. A mean, not a median, so a rhythm of long and short stamps cancels.
      let low = Infinity, high = 0, sum = 0;
      for (let i = 0; i < 4; i++) { const s = recent(i); low = Math.min(low, s); high = Math.max(high, s); sum += s; }
      const clear = high < low * 1.6 ? sum / 4 : (sum - high - low) / 2;
      const slower = clear > period * 1.02 && screenPeriod(clear);   // the screen itself, not the guess made in the change
      if (slower && slower > period) { setPeriod(slower); probeWait = 2000; }
      else probeWait = Math.min(probeWait * 2, 16000);
      stepCount = 0;
      return false;
    }
    const n = Math.min(stepCount, 64);
    if (n < 12 || stepCount % 4) return false;
    // A screen that turns faster shows it in the last twelve steps, nearly all short: no rhythm of stamps does that.
    if (n > 12) {
      let short = 0;
      for (let i = 0; i < 12; i++) if (recent(i) < period * .8) short++;
      const fast = short >= 10 && rateOf(12);
      if (fast && fast < period * .93) { setPeriod(fast); return false; }
    }
    const rate = rateOf(n);
    if (!rate) return false;
    // A first guess still settling may move to a near rate the long sample tells (48 or 50, 72 or 75 Hz).
    const off = Math.abs(rate - period);
    if (clock < provisional && n >= 48 && off > period * .02 && off < period * .06) { setPeriod(rate); return false; }
    if (rate < period * .97) { setPeriod(rate); return false; }                 // faster: believed at once
    if (rate > period * 1.03) {
      if (!drawing) { setPeriod(rate); return false; }                          // slower while nothing is drawn
      if (clock >= nextProbe) {                                                 // slower while drawing: load or screen?
        probe = 4;
        nextProbe = clock + probeWait;
        return true;
      }
      return false;
    }
    return false;
  }

  /** The grid's own period over a long baseline: a rate a hair off (143.9 Hz, 59.94 Hz) needs no phase correction. */
  function refine() {
    if (callbacks % 16) return;
    const slot = pastCount % 64;
    pastTimes[slot] = clock;
    pastIndex[slot] = index;
    pastCount++;
    if (pastCount < 8) return;
    const old = (pastCount - Math.min(pastCount, 64)) % 64;
    const span = index - pastIndex[old];
    if (clock - pastTimes[old] < 1500 || span < 100) return;
    const measured = (clock - pastTimes[old]) / span;
    if (Math.abs(measured - period) < period * .01) period += (measured - period) * .2;
  }

  /** What failed before belongs to the old screen or place. */
  function forget() {
    raisedAt = fastTriedAt = -Infinity;
    fastFailures = fastBlockedUntil = 0;
    failures.fill(0);
    blockedUntil.fill(0);
  }

  // A rung or the full rhythm that was tried and did not hold waits 30 s, then 60, 120, at most 4 minutes: the load may
  // have been a fight that is over.
  const backoff = count => clock + 30000 * 2 ** Math.min(3, count - 1);

  function lower() {
    if (clock - raisedAt <= 4000) {                         // the rung just tried did not hold
      failures[rung] = Math.min(255, failures[rung] + 1);
      blockedUntil[rung] = backoff(failures[rung]);
    }
    rung = Math.min(LAST, rung + 1);
    raisedAt = -Infinity;
    clearWindows();
  }

  // Cost: windows of 20 pictures. A picture counts one late refresh at most, so a lone hitch changes nothing. Four late
  // in one window, or five in the last three (about one picture in twelve, as on a phone that cannot keep up), take a
  // rung down the ladder. At its last rung, late pictures in two windows in a row halve the rhythm.
  function adjust() {
    if (clock < settleUntil) { windowLost = 0; return; }
    windowDrawn++;
    if (windowLost >= 4 && rung < LAST && !sharp) return lower();
    if (windowDrawn === 20) {
      const recent = windowLost + lost1 + lost2;
      // A late window at the floor is late itself: one burst must not count in two windows.
      floorWindows = rung === LAST && (windowLost >= 3 || windowLost >= 2 && recent >= 5) ? floorWindows + 1 : 0;
      if (windowLost >= 2) calmSince = clock;
      lost2 = lost1;
      lost1 = windowLost;
      windowDrawn = windowLost = 0;
      if (recent >= 5 && rung < LAST && !sharp) return lower();
      if (floorWindows === 2 && !slow && !sharp) {
        if (clock - fastTriedAt <= 6000) fastBlockedUntil = backoff(fastFailures = Math.min(255, fastFailures + 1));
        slow = true;
        slowSince = clock;
        every = drawEvery();
        clearWindows();
        return;
      }
    }
    if (sharp || clock - calmSince < 4000) return;
    if (rung === 0) {
      // All the pixels and detail are back in the half rhythm: try the full one again after 8 calm seconds, from the
      // cheapest rung, so a load that is still there shows in a second and the half rhythm comes back at once.
      if (!slow || clock - Math.max(calmSince, slowSince) < 8000 || clock < fastBlockedUntil) return;
      slow = false;
      rung = LAST;
      every = drawEvery();
      fastTriedAt = clock;
      clearWindows();
      return;
    }
    const next = rung - 1;
    if (clock < blockedUntil[next]) return;
    rung = next;
    calmSince = raisedAt = clock;
    windowDrawn = windowLost = lost1 = lost2 = 0;
  }

  /** Time for the game: whole refreshes, a small lag paid back slowly, never more than .1 s at once. */
  function timeStep(step) {
    if (step >= 100) {
      debt = 0;
      return .1;
    }
    const owed = debt + step, gap = step > period + Math.max(period * .6, Math.min(5, period * .8));
    const n = gap ? Math.max(1, Math.round(owed / period)) : owed > period * 2.5 ? 2 : owed < period * -.5 ? 0 : 1;
    const given = Math.min(100, Math.max(0, n * period + Math.max(-period * .05, Math.min(period * .05, owed - n * period))));
    debt = owed - given;
    return given / 1000;
  }

  // Loading passes false so refresh changes can be measured without probing.
  function tick(now, drawing = true) {
    const first = previous === null;
    const step = first ? 0 : Math.max(0, now - previous);
    previous = first ? now : previous + step;
    clock += step;
    const skip = !first && observe(step, drawing);

    // The grid: which refresh this callback belongs to. A callback is one refresh after the last unless its stamp is
    // more than three quarters of a refresh off the grid, or half of one twice in a row: jitter of a stamp is common,
    // a lost callback is not.
    let n = 0;
    if (fresh) { anchor = now; fresh = false; }
    else {
      const off = (now - anchor - period) / period;
      n = off > .75 ? 1 + Math.round(off) : off < -.75 ? 0 : 1;
      if (n === 1 && off > .5 && behind) { n = 2; behind = false; } else behind = n === 1 && off > .5;
      if (n > 9) anchor = now - n * period;                // after a hitch the phase starts anew
      anchor += n * period;
      anchor += Math.max(-period * .01, Math.min(period * .01, (now - anchor) * .1));     // centres the phase on the stamps
    }
    index += n;
    callbacks++;
    remember(clock, index - callbacks);
    refine();
    longest = Math.max(longest, n - 1);
    // A gap of three refreshes or more that the next three callbacks do not take back was a hitch: sure at once.
    if (n >= 3) { hitch += n - 1; hitchWait = 3; }
    else if (hitchWait && n === 1) { if (!--hitchWait) { confirmed += hitch; hitch = 0; } }
    else if (n !== 1) hitch = hitchWait = 0;

    frame.real = first ? 0 : timeStep(step);
    frame.draw = drawing && !skip && (target < 0 || every === 1 || index >= target);
    if (!drawing) {
      target = -1;
      lastDraw = null;
      clearWindows();
    }
    if (!frame.draw) {
      if (n === 0 && drawing) windowLost--;                 // counted early: a refresh counted lost before was not
      return frame;
    }

    drawn++;
    if (lastDraw !== null) {
      distances[sampleCount++ % distances.length] = now - lastDraw;
      // Late by the refreshes past the one meant for it, one at most; a callback counted early pays one back (jittery
      // stamps). A refresh the rhythm skips anyway is no loss, also when its callback never came.
      windowLost += Math.max(-1, Math.min(1, index - target));
      adjust();
    }
    // The next picture's refresh on the grid; far behind (a hitch) the grid starts again from here.
    target = target < 0 || index - target >= every ? index + every : target + every;
    lastDraw = now;
    return frame;
  }

  regrid();
  return {
    tick, restart, place,
    get scale() { return LADDER[rung][0] / 100; },
    /** Share of the scene's detail (grass, rain) the pictures can afford. */
    get detail() { return LADDER[rung][1]; },
    get every() { return every; },
    get rate() { return Math.round(1000 / period); },
    get slow() { return slow; },
    get stats() {
      const sample = distances.slice(0, Math.min(sampleCount, distances.length)).sort();
      const pick = p => sample[Math.ceil(sample.length * p) - 1] ?? 0;
      return { drawn, missed: counted + sure(), longest, p50: pick(.5), p95: pick(.95), p99: pick(.99) };
    }
  };
}
