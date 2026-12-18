import { RECIPES } from './effects.js';
import { PARTS, SCENES } from './score.js';
import { render } from './synth.js';

const early = ['move', 'confirm', 'swing0', 'swing1', 'swing2', 'hitBlob', 'hitRaider', 'hitStone',
  'hitWarden', 'hitSmall', 'hitBig', 'shadeHit', 'jump', 'land', 'landHard'];
const core = new Map(early.map((name, i) => [name, i]));
const temple = /^(tell|strike|shade|thunder|slam|sweep|last|fire)|^(burn|crumble|door|rise|broken|dark|sea)$/;
const meadow = new Set(['swingCut', 'kill', 'hurt', 'down', 'heal', 'stone', 'crash', 'mirror', 'fedEye', 'fed',
  'solved', 'gate', 'grind', 'chest', 'card', 'gust', 'waveClear', 'wake', 'tired', 'light', 'start']);

function idle(callback) {
  if (globalThis.requestIdleCallback) globalThis.requestIdleCallback(callback, { timeout: 200 });
  else setTimeout(callback, 30);
}
const nextIdle = () => new Promise(idle);

async function renderJob(engine, recipe, pace) {
  if (typeof recipe !== 'string') return render(recipe, recipe.draw, pace);
  const response = await fetch(`./sound/${recipe}`);
  if (!response.ok) throw new Error('Sound file is unavailable');
  return engine.decode(await response.arrayBuffer());
}

export function createQueue(engine, onReady) {
  const jobs = new Map([...Object.entries(RECIPES), ...Object.entries(PARTS)]);
  let running = false, wanted, surface = 'Grass', area = 'meadow';
  function rank(name) {
    if (core.has(name)) return core.get(name);
    if (name.startsWith(`step${surface}`)) return early.length;
    if (name === 'dash') return early.length + 1;
    if (SCENES[wanted]?.parts[name]) return 100;
    if (area === 'temple' ? temple.test(name) : meadow.has(name) || /^(tell|strike)/.test(name)) return 200;
    return 300;
  }
  async function work(announce) {
    let name, best = Infinity;
    for (const next of jobs.keys()) {
      const score = rank(next);
      if (score < best) { name = next; best = score; }
    }
    const recipe = jobs.get(name);
    jobs.delete(name);
    try {
      const buffer = await renderJob(engine, recipe, announce ? nextIdle : undefined);
      if (engine.keep(name, buffer)) onReady?.(name);
      else if (!announce) throw new Error(`PCM budget exceeded by ${name}`);
    } catch (error) {
      if (!announce) throw error;
    }
  }
  async function idleWork() {
    await work(true);
    running = false;
    start();
  }
  function start() {
    if (running || !engine.open || !jobs.size) return;
    running = true;
    idle(idleWork);
  }
  async function drain() {
    if (running || !engine.open) return;
    running = true;
    try {
      while (jobs.size) await work(false);
    } finally { running = false; }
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
  return { start, drain, prioritize, terrain };
}
