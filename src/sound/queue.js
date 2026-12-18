import { RECIPES } from './effects.js';
import { AMBIENCE_NOISE, NOISE_RATE, NOISE_SECONDS } from './engine.js';
import { PARTS, SCENES } from './score.js';
import { randomFrom, render, runSteps, releaseNoise } from './synth.js';

const early = ['move', 'confirm', 'swing0', 'swing1', 'swing2', 'hitBlob', 'hitRaider', 'hitStone',
  'hitWarden', 'hitSmall', 'hitBig', 'shadeHit', 'jump', 'land', 'landHard'];
const core = new Map(early.map((name, i) => [name, i]));
const temple = /^(tell|strike|shade|thunder|slam|sweep|last|fire)|^(burn|crumble|door|rise|broken|dark|sea)$/;
const meadow = new Set(['swingCut', 'kill', 'hurt', 'down', 'heal', 'stone', 'crash', 'mirror', 'fedEye', 'fed',
  'solved', 'gate', 'grind', 'chest', 'card', 'gust', 'waveClear', 'wake', 'tired', 'light', 'start']);

function idle(callback, minimum = 4, timeout = 1000) {
  if (globalThis.requestIdleCallback) {
    const since = performance.now();
    const wait = deadline => {
      const elapsed = performance.now() - since;
      if (deadline.timeRemaining() >= minimum || deadline.didTimeout && elapsed >= timeout) callback(deadline);
      else globalThis.requestIdleCallback(wait, { timeout: Math.max(1, Math.ceil(timeout - elapsed)) });
    };
    globalThis.requestIdleCallback(wait, { timeout });
  } else globalThis.requestAnimationFrame(() => setTimeout(callback, 0));
}
const nextIdle = () => new Promise(resolve => idle(resolve, 1.5, 250));

async function noise(pace, measure) {
  const Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  const length = NOISE_RATE * NOISE_SECONDS;
  const buffer = new Offline(1, 1, NOISE_RATE).createBuffer(1, length, NOISE_RATE);
  const random = randomFrom(0x1d592ceb), data = buffer.getChannelData(0);
  function* fill() {
    for (let i = 0; i < length; i += 8192) {
      random.fill(data.subarray(i, i + 8192));
      yield;
    }
  }
  await runSteps(fill(), pace, measure);
  return buffer;
}

async function renderJob(engine, recipe, pace, measure) {
  if (typeof recipe !== 'string') return render(recipe, recipe.draw, pace, measure);
  const response = await fetch(`./sound/${recipe}`);
  if (!response.ok) throw new Error('Sound file is unavailable');
  return engine.decode(await response.arrayBuffer());
}

export function createQueue(engine, onReady) {
  const jobs = new Map([[AMBIENCE_NOISE, null], ...Object.entries(RECIPES), ...Object.entries(PARTS)]);
  let running = false, wanted, surface = 'Grass', area = 'meadow', longest = 0, waiters = [];
  function rank(name) {
    if (name === AMBIENCE_NOISE) return -1;
    if (core.has(name)) return core.get(name);
    if (name.startsWith(`step${surface}`)) return early.length;
    if (name === 'dash') return early.length + 1;
    if (SCENES[wanted]?.parts[name]) return 100;
    if (area === 'temple' ? temple.test(name) : meadow.has(name) || /^(tell|strike)/.test(name)) return 200;
    return 300;
  }
  async function work(pace) {
    let name, best = Infinity;
    for (const next of jobs.keys()) {
      const score = rank(next);
      if (score < best) { name = next; best = score; }
    }
    const recipe = jobs.get(name);
    jobs.delete(name);
    let slice = 0, buffer;
    const measure = elapsed => { slice = Math.max(slice, elapsed); };
    try {
      buffer = await (name === AMBIENCE_NOISE ? noise(pace, measure) : renderJob(engine, recipe, pace, measure));
    } finally {
      longest = Math.max(longest, slice);
    }
    engine.keep(name, buffer);
    onReady?.(name);
  }
  async function idleWork(deadline) {
    const pace = async () => { deadline = await nextIdle(); };
    pace.remaining = () => deadline?.didTimeout ? Infinity : deadline?.timeRemaining() ?? Infinity;
    try { await work(pace); }
    catch (error) { console.error(error); }
    finally {
      running = false;
      start();
    }
  }
  function start() {
    if (!running && !jobs.size) releaseNoise();
    if (!running && (!engine.open || !jobs.size)) settle();
    if (running || !engine.open || !jobs.size) return;
    running = true;
    idle(idleWork);
  }
  async function drain() {
    if (running || !engine.open) return;
    running = true;
    try {
      while (jobs.size) await work();
    } finally { running = false; if (!jobs.size) releaseNoise(); }
  }
  function prioritize(name, level) {
    wanted = name;
    if (level) area = level;
    else if (name === 'meadow' || name === 'shore') area = 'meadow';
    else if (name && name !== 'silence') area = 'temple';
  }
  function terrain(ground) {
    if (ground) surface = ground;
  }
  // Nothing left to render, or nothing will render before a press: whoever waits may go on.
  function settle() {
    for (const resolve of waiters.splice(0)) resolve();
  }
  function settled() {
    return new Promise(resolve => {
      waiters.push(resolve);
      start();
    });
  }
  return { start, drain, prioritize, terrain, settled, done: () => !jobs.size && !running, slowest: () => longest };
}
