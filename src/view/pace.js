const rates = [30, 48, 50, 60, 72, 75, 85, 90, 100, 120, 144, 165, 180, 200, 240, 360];
// A screen's rate is one of these. A rate guessed from a lag or a probe is believed only when it is one of them.
const known = step => step > 0 && rates.some(hz => Math.abs(hz - 1000 / step) < hz * .045);
const floor = 55;

function refreshPeriod(step, tolerance = .045) {
  const rate = 1000 / step;
  let near = rate, distance = rate * tolerance;
  for (const hz of rates) {
    const difference = Math.abs(hz - rate);
    if (difference < distance) {
      near = hz;
      distance = difference;
    }
  }
  return 1000 / near;
}

export function createPace({ sharp = false } = {}) {
  const frame = { real: 0, draw: false };
  const steps = new Float64Array(32), distances = new Float32Array(240);
  const failures = new Uint8Array(101), blockedUntil = new Float64Array(101);
  let scale = 100, period = 1000 / 60, every = 1, slow = false;
  let previous = null, lastDraw = null, debt = 0, slots = 0, beat = 0, spare = 0, early = 0;
  let clock = 0, calmSince = 0, raisedAt = -Infinity;
  let stepCount = 0, nextStep = 0, probe = 0, nextProbe = 0, probeWait = 10000;
  let windowDrawn = 0, windowLag = 0, calmLag = 0, smallWindows = 0, floorWindows = 0;
  let lag = 0, waited = 0, drawn = 0, sampleCount = 0, missed = 0, longest = 0;

  function clearWindows() {
    windowDrawn = windowLag = calmLag = smallWindows = floorWindows = 0;
  }

  // Slow mode halves a 60 Hz screen. At 48 or 50 Hz there is no even rhythm left above 30, so every refresh stays.
  function drawEvery() {
    const rate = Math.round(1000 / period);
    return Math.max(1, slow ? Math.floor(rate / 30) : Math.round(rate / 72 - .05));     // 180 Hz sits on the edge: keep it on one side
  }

  function cadence() {
    every = drawEvery();
    lastDraw = null;
    slots = 0;
    calmSince = clock;
    clearWindows();
  }

  function restart() {
    previous = null;
    debt = beat = spare = lag = waited = stepCount = nextStep = probe = 0;
    cadence();
  }

  function place() {
    scale = 100;
    slow = false;
    drawn = sampleCount = missed = longest = 0;
    raisedAt = -Infinity;
    failures.fill(0);
    blockedUntil.fill(0);
    restart();
  }

  function steady(n, minimum = 0, maximum = Infinity) {
    if (stepCount < n) return 0;
    let sum = 0, weights = 0, lo = Infinity, hi = 0;
    for (let i = 1; i <= n; i++) {
      const step = steps[(nextStep + steps.length - i) % steps.length];
      const weight = n === steps.length ? Math.min(i, n + 1 - i, 8) : 1;
      sum += weight * step;
      weights += weight;
      lo = Math.min(lo, step);
      hi = Math.max(hi, step);
    }
    const mean = sum / weights;
    return lo >= minimum && hi <= maximum && hi - lo <= Math.max(9, mean * .22) ? mean : 0;
  }

  /** Missing callbacks only make steps longer, so a short mean is always a faster screen. */
  function sampled(n) {
    if (stepCount < n) return 0;
    let sum = 0;
    for (let i = 1; i <= n; i++) sum += steps[(nextStep + steps.length - i) % steps.length];
    return sum / n;
  }

  function setPeriod(step) {
    period = refreshPeriod(step);
    debt = beat = spare = stepCount = 0;                         // what the wrong rhythm owed is forgiven
    slow = false;                                          // a new screen rate is a new start, also for the slow mode
    cadence();
  }

  function observe(step, drawing) {
    steps[nextStep] = step;
    nextStep = (nextStep + 1) % steps.length;
    stepCount = Math.min(stepCount + 1, steps.length);
    if (probe) {
      if (--probe) return true;
      const clear = steady(3);
      if (clear > period * 1.07 && known(clear)) setPeriod(clear);
      lastDraw = null;
      slots = early = stepCount = 0;
      return false;
    }
    const estimate = steady(10);
    const drift = Math.max(period * .08, 5 / 10);
    const longer = estimate > period + drift && steady(10, period);
    // A browser that catches up after a lag gives a few short steps too: believe a run of clearly short ones, or a long sample.
    const quick = steady(10, 0, period * .8), long = sampled(32);
    const shorter = (known(quick) && quick) || (long < period * .97 && known(long) && Math.abs(refreshPeriod(long) - period) > period * .03 && long);
    if (shorter || (!drawing && longer && known(longer))) {
      setPeriod(shorter || longer);
    } else if (drawing && clock >= nextProbe &&
        (longer || steady(4, period * 1.08) > period * 1.12)) {
      // Leave three complete callback intervals free of draw work.
      probe = 3;
      nextProbe = clock + probeWait;
      probeWait *= 2;
      return true;
    } else if (nextStep % 8 === 0) {
      // A longer sample rejects the endpoint jitter of short estimates at high rates.
      const measured = steady(32);
      if (measured && Math.abs(measured - period) <= drift) {
        period += .2 * (refreshPeriod(measured, .02) - period);
        if (every !== drawEvery()) cadence();
      }
    }
    return false;
  }

  function lower() {
    if (clock - raisedAt <= 4000) {
      failures[scale]++;
      blockedUntil[scale] = clock + 30000;
    }
    scale = Math.max(floor, scale - 8);
    raisedAt = -Infinity;
    clearWindows();
  }

  // Browsers deliver callbacks some milliseconds late and catch up later without losing a picture. So slots are
  // counted over a window: time that passed against pictures drawn. One gap counts as one late frame, however long.
  function adjust(extra) {
    const behind = Math.min(extra, 1) * period;          // refreshes this picture came late, one at most per picture
    windowDrawn++;
    windowLag += behind;
    calmLag = Math.max(0, calmLag + behind);
    const late = Math.round(windowLag / period);
    if (calmLag > period * 1.5) {
      calmLag = 0;
      calmSince = clock;
    }
    if (late >= 4 && scale > floor && !sharp) {
      lower();
      return;
    }
    if (windowDrawn === 20) {
      smallWindows = late >= 2 ? smallWindows + 1 : 0;
      floorWindows = scale === floor && late >= 4 ? floorWindows + 1 : 0;
      windowDrawn = windowLag = 0;
      if (smallWindows === 3 && scale > floor && !sharp) lower();
      if (floorWindows === 2 && !slow) {
        slow = true;
        cadence();
      }
    }
    if (sharp || scale === 100 || clock - calmSince < 4000) return;
    const next = Math.min(100, scale + 4);
    if (failures[next] >= 2 || clock < blockedUntil[next]) return;
    scale = next;
    calmSince = raisedAt = clock;
    clearWindows();
  }

  // Refreshes since the last callback, for the cadence of pictures. The phase of the screen is followed smoothly, so the
  // jitter of one stamp does not add a refresh (at 240 Hz with 4 ms of jitter step counting drew 89 pictures a second, not 80),
  // while a callback that really went missing leaves the phase a whole refresh behind.
  const carry = n => Math.min(Math.max(0, n - every), Math.max(0, every - 2));

  function refreshes(step) {
    const late = (beat += step) - period;
    if (late > period * 8) { beat = 0; return Math.round(step / period); }
    // An early callback stands for no refresh of its own only to pay back one that a late callback counted too many.
    const n = late > period / 2 + 1 ? 1 + Math.round(late / period) : late < -period / 2 - 1 && spare ? 0 : 1;
    spare = Math.min(2, n ? spare + n - 1 : spare - 1);
    beat -= n * period;
    beat *= .7;                                            // quick enough that a shift of the stamps settles in a few refreshes
    return n;
  }

  function timeStep(step) {
    // One long step is a lost slot. A small lag is paid back below; only a whole slot of it is passed on, or held back, at once.
    const elapsed = debt + step, gap = step > period + Math.max(period * .6, Math.min(5, period * .8));
    const passed = gap ? Math.max(1, Math.round(elapsed / period)) : elapsed > period * 2.5 ? 2 : elapsed < period * -.5 ? 0 : 1;
    const n = refreshes(step);
    slots += n;
    if (!n) early++;
    const snapped = passed * period;
    if (step >= 100) {
      debt = 0;
      return .1;
    }
    debt += step - snapped;
    const pay = Math.max(-snapped * .05, Math.min(snapped * .05, debt));
    const real = Math.min(100, snapped + pay);
    debt -= pay;
    return real / 1000;
  }

  // Loading passes false so refresh changes can be measured without probing.
  function tick(now, drawing = true) {
    const first = previous === null;
    const step = first ? 0 : Math.max(0, now - previous);
    previous = first ? now : previous + step;
    clock += step;
    const skip = !first && observe(step, drawing);
    frame.real = first ? 0 : timeStep(step);
    frame.draw = drawing && !skip && (lastDraw === null || slots >= every || every === 1);     // at every refresh, every callback draws
    if (!drawing) {
      lastDraw = null;
      slots = early = 0;
      calmSince = clock;
      clearWindows();
    }
    if (!frame.draw) return frame;

    drawn++;
    const fresh = lastDraw === null;
    if (!fresh) {
      const gap = now - lastDraw;
      distances[sampleCount++ % distances.length] = gap;
      // Refreshes this picture came late, by the screen's phase. An early callback since pays one back: browsers
      // that hand out callbacks late and then catch up lose no picture. One late refresh stays pending, more are lost.
      // Late time stays open while the stamps can still pay it back (a browser that catches up loses nothing); what
      // is still owed 30 pictures later was lost. A gap of two late refreshes or more is lost whole at once.
      const late = Math.max(0, slots - every), owed = late - early;
      lag = Math.max(-period, (Math.abs(lag) < period * .8 ? lag * .99 : lag) + gap - every * period);     // a rate a hair off must not add up
      if (late >= 2) { missed += late; lag -= late * period; }
      if (lag <= period / 2) waited = 0;
      else if (++waited > 30) { const lost = Math.round(lag / period); missed += lost; lag -= lost * period; waited = 0; }
      longest = Math.max(longest, late);
      adjust(owed);
    }
    lastDraw = now;
    // A refresh too many, owed to jitter, is kept for the next picture.
    // What a picture's carry leaves out, an early callback must not pay back later.
    if (every > 1) spare = Math.max(0, spare - Math.max(0, slots - every - carry(slots)));
    slots = fresh ? 0 : carry(slots);
    early = 0;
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
      return { drawn, missed, longest, p50: pick(.5), p95: pick(.95), p99: pick(.99) };
    }
  };
}
