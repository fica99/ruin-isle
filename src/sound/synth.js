export function randomFrom(seed) {
  const next = () => {
    seed = scramble(seed);
    return (seed >>> 0) / 4294967296;
  };
  next.fill = data => {
    let value = seed;
    for (let i = 0; i < data.length; i++) {
      value = scramble(value);
      data[i] = (value >>> 0) / 2147483648 - 1;
    }
    seed = value;
  };
  next.seed = () => seed;
  return next;
}

function scramble(seed) {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  return seed ^ seed << 5;
}

const noiseByRate = new Map();

async function noiseBuffer(ctx, nextIdle, measure) {
  if (!noiseByRate.has(ctx.sampleRate)) {
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const random = randomFrom(0x83a12de5), data = buffer.getChannelData(0);
    function* fill() {
      for (let i = 0; i < data.length; i += 8192) {
        random.fill(data.subarray(i, i + 8192));
        yield;
      }
    }
    await runSteps(fill(), nextIdle, measure);
    noiseByRate.set(ctx.sampleRate, { buffer, seed: random.seed() });
  }
  return noiseByRate.get(ctx.sampleRate);
}

// These buffers are only needed during preparation, outside the permanent sound bank.
export function releaseNoise() { noiseByRate.clear(); }

export const song = [392, 440, 523.3, 587.3, 698.5, 784, 880];
export const note = midi => 440 * 2 ** ((midi - 69) / 12);
export const db = value => 20 * Math.log10(value);

function synthesizer(ctx, noise, output = ctx.destination) {
  const random = randomFrom(noise.seed);

  function filter(type, hz, q, to) {
    const node = ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = hz;
    node.Q.value = q;
    if (to) node.connect(to);
    return node;
  }
  function shape(at, gain, length, attack, to) {
    const node = ctx.createGain();
    const end = at + length, peak = at + Math.min(attack, length * .9);
    node.gain.setValueAtTime(0, at);
    node.gain.linearRampToValueAtTime(gain, peak);
    node.gain.exponentialRampToValueAtTime(.00001, end);
    node.gain.setValueAtTime(0, end + .005);
    node.connect(to);
    return node;
  }
  function oscillator(type, hz, at, length, to) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = hz;
    o.connect(to);
    o.start(at);
    o.stop(at + length + .005);
    return o;
  }
  function tone(type, from, to, at, gain, length, attack = .006, dest = output) {
    const o = oscillator(type, from, at, length, shape(at, gain, length, attack, dest));
    o.frequency.setValueAtTime(from, at);
    o.frequency.exponentialRampToValueAtTime(to, at + length);
  }
  function noiseSource(at, length, to) {
    const source = ctx.createBufferSource();
    source.buffer = noise.buffer;
    source.loop = true;
    source.connect(to);
    source.start(at, random() * 2);
    source.stop(at + length + .005);
    return source;
  }
  function hush(from, to, q, at, gain, length, attack = .01, type = 'bandpass') {
    const f = filter(type, from, q, shape(at, gain, length, attack, output));
    f.frequency.setValueAtTime(from, at);
    f.frequency.exponentialRampToValueAtTime(to, at + length);
    noiseSource(at, length, f);
  }
  function* ring(base, at, gain, length, parts = [1, 2.76, 5.4, 8.93]) {
    for (const [i, p] of parts.entries()) {
      tone('sine', base * p, base * p * .998, at, gain / (i + 1) ** 1.2, length / (1 + i * .55), .002);
      yield;
    }
  }
  function thud(at, hz, gain, length) {
    tone('sine', hz, hz * .32, at, gain, length);
    hush(hz * 5, hz * 1.5, .7, at, gain * .7, length * .55, .003, 'lowpass');
  }
  function* grind(at, length, gain) {
    hush(150, 95, 1.4, at, gain, length, .15);
    yield;
    hush(520, 300, 2.5, at, gain * .5, length, .2);
    for (let t = 0; t < length - .2; t += .14) {
      yield;
      hush(260 + random() * 200, 120, 2, at + t, gain * .6, .16, .02);
    }
  }
  function* chime(notes, at, gap, gain, length = 1.1) {
    for (const [i, n] of notes.entries()) yield* ring(song[n], at + i * gap, gain, length, [1, 2.01, 3.9]);
  }
  function pluck(freq, at, gain, length) {
    const f = filter('lowpass', freq * 4, .65, output);
    f.frequency.setValueAtTime(freq * 4, at);
    f.frequency.exponentialRampToValueAtTime(freq * 1.2, at + .25);
    tone('sawtooth', freq, freq, at, gain * .55, length, .003, f);
    tone('triangle', freq, freq, at, gain * .65, length, .003, f);
  }
  function held(at, gain, length, attack, release, to) {
    const node = ctx.createGain();
    node.gain.setValueAtTime(0, at);
    node.gain.linearRampToValueAtTime(gain, at + attack);
    node.gain.setValueAtTime(gain, at + length - release);
    node.gain.linearRampToValueAtTime(0, at + length);
    node.connect(to);
    return node;
  }
  function* bow(freq, at, gain, length) {
    const f = filter('lowpass', 1200, .65, held(at, gain, length, .25, .16, output));
    const string = oscillator('sawtooth', freq, at, length, f);
    const depth = ctx.createGain();
    depth.gain.value = 3;
    depth.connect(string.detune);
    oscillator('sine', 5, at, length, depth);
    yield;
    hush(1400, 950, .8, at, gain * .13, length, .25);
  }
  function* pad(freqs, at, gain, length) {
    const f = filter('lowpass', 900, .7, held(at, gain, length, .6, .55, output));
    for (const freq of freqs) {
      oscillator('triangle', freq * .998, at, length, f);
      oscillator('triangle', freq * 1.002, at, length, f);
      yield;
    }
  }
  function drum(at, gain) {
    tone('sine', 58, 38, at, gain, .5);
    hush(300, 90, .7, at, gain * .75, .43, .007, 'lowpass');
  }
  function breath(at, gain, length) {
    hush(900, 250, .8, at, gain, length, Math.min(.32, length * .45));
  }
  function crack(at, gain) {
    hush(580, 230, .4, at, gain, .065, .001, 'highpass');
    hush(4400, 1800, .7, at, gain * .55, .025, .001, 'highpass');
  }
  return { random, filter, oscillator, held, noiseSource, tone, hush, ring, thud, grind, chime, pluck, bow, pad, drum, breath, crack };
}

export async function runSteps(steps, nextIdle, measure) {
  let slice = performance.now();
  for (;;) {
    if (nextIdle && (performance.now() - slice >= 1 || nextIdle.remaining() < 1.5)) {
      await nextIdle();
      slice = performance.now();
    }
    const start = performance.now();
    const step = steps.next();
    const end = performance.now();
    measure(end - start);
    if (step.done) return;
  }
}

export async function render({ seconds, rate, loop }, draw, nextIdle, measure) {
  const Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  const length = Math.ceil(seconds * rate), tail = loop ? rate / 2 : 0;
  const ctx = new Offline(1, length + tail, rate);
  const noise = await noiseBuffer(ctx, nextIdle, measure);
  await runSteps(draw(ctx, synthesizer(ctx, noise)), nextIdle, measure);
  const sound = await ctx.startRendering();
  if (!loop) return sound;
  const kept = ctx.createBuffer(1, length, rate), samples = sound.getChannelData(0);
  const data = kept.getChannelData(0);
  data.set(samples.subarray(0, length));
  for (let i = 0; i < tail; i++) {
    const mix = i / (tail - 1);
    data[i] = samples[length + i] * (1 - mix) + samples[i] * mix;
  }
  return kept;
}
