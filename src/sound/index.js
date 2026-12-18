import { createEngine } from './engine.js';
import { SOUNDS, place } from './effects.js';
import { createQueue } from './queue.js';
import { createScore } from './score.js';
import { randomFrom } from './synth.js';

const surfaces = {
  grass: ['stepGrass0', 'stepGrass1'],
  stone: ['stepStone0', 'stepStone1'],
  sand: ['stepSand0', 'stepSand1']
};
const surfaceName = { grass: 'Grass', stone: 'Stone', sand: 'Sand' };
const immediate = { now: true };

export function createSound({ music = .8, effects = .8 } = {}) {
  const engine = createEngine();
  const score = createScore(engine), queue = createQueue(engine, score.ready);
  const options = { bus: 'world', gain: 1, pan: 0, rate: 1, at: 0, priority: 1 };
  const placed = {}, flash = { variant: 0 }, flashes = new Set();
  const random = randomFrom(0x4d9c3117);
  let total = 0, foot = 0, stepUntil = -Infinity, lastHit = -Infinity, far = 1, surface, level;
  // The longest single call, and the longest once every buffer is ready (what play costs).
  let slowestCall = 0, slowestPlay = 0;
  function took(ms) {
    slowestCall = Math.max(slowestCall, ms);
    if (queue.done()) slowestPlay = Math.max(slowestPlay, ms);
  }
  engine.volume({ music, effects });

  function unlock(trusted = false) {
    const built = engine.open;
    engine.unlock(trusted);
    if (!built && engine.open) score.apply(true);
    queue.start();
  }
  function scene(name, opts) {
    if (opts?.level && level !== opts.level) {
      level = opts.level;
      flashes.clear();
    }
    queue.prioritize(name, opts?.level);
    // A cut (skip, reset, retry) or the silence leaves no thunder on its way to play into it.
    if (engine.open && (opts?.now || name === 'silence')) engine.drop(false, true);
    score.scene(name, opts);
  }
  function event(e, ear) {
    const since = performance.now();
    try { playEvent(e, ear); }
    finally { took(performance.now() - since); }
  }
  function playEvent(e, ear) {
    if (e.type === 'broken') scene('silence', immediate);
    if (e.type === 'sea') engine.under(500);
    if (engine.state !== 'running') return;
    const sound = SOUNDS[e.type];
    if (!sound) return;
    const time = engine.now();
    if (e.type === 'hit') {
      if (time - lastHit < .03) return;
      lastHit = time;
    }
    place(e, ear, placed);
    options.bus = sound.bus;
    options.priority = sound.priority;
    options.rate = 1;
    options.pan = placed.pan;
    options.at = time;
    options.gain = placed.gain;
    let names;
    if (e.type === 'flash') {
      if (score.wanted === 'silence') return;   // the fall and the sea keep their silence; the storm is far behind
      if (e.id != null) {
        if (flashes.has(e.id)) return;
        flashes.add(e.id);
      }
      const d = placed.distance;
      flash.variant = d < 60 ? 0 : far;
      if (d >= 60) far = far === 1 ? 2 : 1;
      options.at += Math.min(4, d / 343);
      options.gain = 1 / (1 + Math.max(0, d - 6) / 60);
      names = sound.choose(flash);
    } else names = sound.choose(e);
    if (typeof names === 'string') engine.play(names, options);
    else if (names) for (let i = 0; i < names.length; i++) engine.play(names[i], options);
  }
  function air(state) {
    const since = performance.now();
    try { playAir(state); }
    finally { took(performance.now() - since); }
  }
  function playAir({ moving, ground, surface: groundType, time }) {
    if (surface !== groundType) {
      surface = groundType;
      queue.terrain(surfaceName[surface]);
    }
    if (engine.state !== 'running') return;
    score.air(time);
    if (!ground) { total = 0; return; }
    total += moving;
    if (total < 1.9) return;
    total %= 1.9;
    options.at = engine.now();
    if (options.at < stepUntil) return;
    options.bus = 'world';
    options.gain = 1;
    options.pan = 0;
    options.rate = .96 + random() * .08;
    options.priority = 1;
    const voice = engine.play((surfaces[surface] ?? surfaces.stone)[foot], options);
    foot ^= 1;
    if (voice) stepUntil = voice.end;
  }
  function reset() {
    engine.drop();
    engine.under(20000);
    total = 0;
    stepUntil = lastHit = -Infinity;
    flashes.clear();
  }
  function hidden(on) {
    engine.hidden(on);
    if (!on) score.apply(true);
  }
  return { unlock, scene, event, air, hidden, reset,
    get state() { return engine.state; },
    slowestCall: () => slowestCall, slowestPlay: () => slowestPlay, heard: engine.heard,
    volume: engine.volume, paused: engine.paused, meter: engine.meter, memory: engine.memory, slowest: queue.slowest, settled: queue.settled };
}
