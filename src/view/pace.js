const rates = [30, 48, 50, 60, 75, 90, 120, 144, 165, 240];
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

export function createPace({ sharp = null } = {}) {
  const fixed = sharp === null ? null : typeof sharp === 'number'
    ? Math.max(floor, Math.min(100, sharp * 100)) : 100;
  const frame = { real: 0, draw: false, since: 0 };
  const steps = new Float64Array(32), distances = new Float32Array(240);
  const failures = new Uint8Array(101), blockedUntil = new Float64Array(101);
  let scale = fixed ?? 100, period = 1000 / 60, every = 1, slow = false;
  let previous = null, lastDraw = null, phase = 0, debt = 0, since = 0, slots = 0;
  let clock = 0, calmSince = 0, raisedAt = -Infinity;
  let stepCount = 0, nextStep = 0, probe = 0, nextProbe = 0, probeWait = 10000;
  let windowDrawn = 0, late = 0, smallWindows = 0, floorWindows = 0;
  let drawn = 0, sampleCount = 0, missed = 0, missRun = 0, longest = 0;

  function clearWindows() {
    windowDrawn = late = smallWindows = floorWindows = 0;
  }

  function drawEvery() {
    const rate = Math.round(1000 / period);
    return Math.max(1, slow ? Math.floor(rate / 30) : Math.round(rate / 72));
  }

  function cadence() {
    every = drawEvery();
    lastDraw = null;
    slots = missRun = 0;
    calmSince = clock;
    clearWindows();
  }

  function restart() {
    previous = null;
    phase = debt = since = stepCount = nextStep = probe = 0;
    cadence();
  }

  function place() {
    scale = fixed ?? 100;
    slow = false;
    drawn = sampleCount = missed = longest = 0;
    raisedAt = -Infinity;
    failures.fill(0);
    blockedUntil.fill(0);
    restart();
  }

  function steady(n, minimum = 0) {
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
    return lo >= minimum && hi - lo <= Math.max(9, mean * .22) ? mean : 0;
  }

  function setPeriod(step) {
    period = refreshPeriod(step);
    phase = 0;
    stepCount = 0;
    cadence();
  }

  function observe(step, drawing) {
    steps[nextStep] = step;
    nextStep = (nextStep + 1) % steps.length;
    stepCount = Math.min(stepCount + 1, steps.length);
    if (probe) {
      if (--probe) return true;
      const clear = steady(3);
      if (clear > period + Math.max(period * .1, 5 / 3)) setPeriod(clear);
      lastDraw = null;
      slots = missRun = stepCount = 0;
      return false;
    }
    const estimate = steady(10);
    const drift = Math.max(period * .08, 5 / 10);
    const longer = estimate > period + drift && steady(10, period);
    if ((estimate && estimate < period - drift) || (!drawing && longer)) {
      setPeriod(estimate);
    } else if (drawing && clock >= nextProbe &&
        (longer || steady(4, period * 1.12) > period + Math.max(period * .25, 5 / 4))) {
      // Leave three complete callback intervals free of draw work.
      probe = 3;
      nextProbe = clock + probeWait;
      probeWait *= 2;
      return true;
    } else if (nextStep % 8 === 0) {
      // A longer sample rejects the endpoint jitter of short estimates at high rates.
      const measured = steady(32);
      if (measured && Math.abs(measured - period) <= drift) {
        period += .2 * (refreshPeriod(measured, .008) - period);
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

  function adjust(isLate) {
    windowDrawn++;
    if (isLate) {
      late++;
      calmSince = clock;
    }
    if (late >= 4 && scale > floor && fixed === null) {
      lower();
      return;
    }
    if (windowDrawn === 20) {
      smallWindows = late === 3 ? smallWindows + 1 : 0;
      floorWindows = scale === floor && late >= 4 ? floorWindows + 1 : 0;
      windowDrawn = late = 0;
      if (smallWindows === 3 && scale > floor && fixed === null) lower();
      if (floorWindows === 2 && !slow) {
        slow = true;
        cadence();
      }
    }
    if (fixed !== null || scale === 100 || clock - calmSince < 4000) return;
    const next = Math.min(100, scale + 4);
    if (failures[next] >= 2 || clock < blockedUntil[next]) return;
    scale = next;
    calmSince = raisedAt = clock;
    clearWindows();
  }

  function timeStep(step) {
    // At high rates, let stamp jitter cross half a refresh before counting an extra slot.
    const threshold = Math.max(period / 2, Math.min(5, period * .8));
    const elapsed = phase + step;
    const passed = elapsed <= period + threshold ? 1 : Math.max(2, Math.round(elapsed / period));
    slots += passed;
    const snapped = passed * period;
    if (step >= 100) {
      phase = debt = 0;
      return .1;
    }
    phase = (phase + step - snapped) * .98;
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
    frame.since = since += frame.real;
    frame.draw = drawing && !skip && (lastDraw === null || slots >= every);
    if (!drawing) {
      lastDraw = null;
      slots = missRun = since = 0;
      calmSince = clock;
      clearWindows();
    }
    if (!frame.draw) return frame;

    drawn++;
    if (lastDraw !== null) {
      distances[sampleCount++ % distances.length] = now - lastDraw;
      const lost = slots - every;
      missed += lost;
      missRun = lost ? missRun + lost : 0;
      longest = Math.max(longest, missRun);
      adjust(lost > 0);
    }
    lastDraw = now;
    slots = since = 0;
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
