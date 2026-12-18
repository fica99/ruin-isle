import { db } from './synth.js';
import { PARTS } from './score.js';

export const PCM_LIMIT = 8 * 1024 * 1024;
export const NOISE_RATE = 24000;
export const NOISE_SECONDS = 3;
export const AMBIENCE_NOISE = 'ambienceNoise';
const VOICES = 24;
const buses = ['world', 'menu', 'music', 'ambience'];
const layers = ['wind', 'rain', 'sea'];
const empty = Object.freeze({});
const clampVolume = value => Math.min(1, Math.max(0, value)) ** 2;

function stop(source, at) {
  try { source?.stop(at); } catch { /* Already finished. */ }
}
function ended() {
  this.voice?.shots.delete(this);
  this.disconnect();
}
function set(param, value, at) {
  if (Number.isFinite(value) && Number.isFinite(at)) param.setValueAtTime(value, at);
}
function ramp(param, value, at) {
  if (Number.isFinite(value) && Number.isFinite(at)) param.linearRampToValueAtTime(value, at);
}
function target(param, value, at, ease) {
  if (Number.isFinite(value) && Number.isFinite(at) && Number.isFinite(ease)) param.setTargetAtTime(value, at, ease);
}
function fade(param, value, at, length) {
  if (!Number.isFinite(at)) return;
  if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(at);
  else {
    const held = param.value;
    param.cancelScheduledValues(at);
    set(param, held, at);
  }
  ramp(param, value, at + length);
}

export function createEngine(makeContext) {
  const buffers = new Map(), voices = [], ambience = {}, swells = {};
  const partVoices = new Map(Object.keys(PARTS).map(name => [name, new Array(VOICES).fill(null)]));
  let context, graph, offline, state = 'waiting', bytes = 0, analyser, samples;
  let music = .64, effects = .64, isPaused = false, isHidden = false, timer, resuming;
  const now = () => context?.currentTime ?? 0;

  function build() {
    const gain = (to, value = 1) => {
      const node = context.createGain();
      if (Number.isFinite(value)) node.gain.value = value;
      if (to) node.connect(to);
      return node;
    };
    const filter = (type, hz, to, q = .707) => {
      const node = context.createBiquadFilter();
      node.type = type;
      if (Number.isFinite(hz)) node.frequency.value = hz;
      if (Number.isFinite(q)) node.Q.value = q;
      if (to) node.connect(to);
      return node;
    };
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = .002;
    limiter.release.value = .12;
    limiter.connect(context.destination);
    const under = filter('lowpass', 20000, limiter, 0);
    const master = gain(under, isHidden ? 0 : 1);
    const effectsVolume = gain(master, effects), musicVolume = gain(master, music);
    const worldFade = gain(effectsVolume, isPaused ? 0 : 1), musicFade = gain(musicVolume, isPaused ? .35 : 1);
    const bus = { world: gain(worldFade), menu: gain(effectsVolume), music: gain(musicFade), ambience: gain(worldFade) };
    for (let i = 0; i < VOICES; i++) {
      const amp = gain(), pan = context.createStereoPanner();
      amp.connect(pan);
      const routes = {};
      const voice = { index: i, amp, gain: amp.gain, pan: pan.pan, routes, shots: new Set(), source: null, end: -Infinity,
        start: 0, priority: 0, kind: '', loop: false, name: '', from: 0, to: 0, rampAt: 0, rampEnd: 0,
        leadFrom: 0, leadAt: 0, leadEnd: 0 };
      voices.push(voice);
      if (i < layers.length) {
        const name = layers[i], level = gain(bus.ambience, 0);
        ambience[name] = level.gain;
        const swell = gain(level, name === 'wind' ? .08 : .84);
        swells[name] = swell.gain;
        if (name === 'wind') {
          pan.connect(filter('lowpass', 420, swell));
          pan.connect(filter('bandpass', 2300, gain(swell, .10), .5));
        } else if (name === 'rain') {
          pan.connect(filter('highpass', 3000, gain(swell, .12)));
          pan.connect(filter('bandpass', 7000, gain(swell, .09), .7));
        } else pan.connect(filter('lowpass', 300, gain(swell, .45)));
      } else {
        // Pre-wire every bus so a shot adds just its buffer source.
        for (const kind of buses) {
          const route = gain(bus[kind], 0);
          pan.connect(route);
          routes[kind] = route.gain;
        }
      }
    }
    return { master, under, limiter, effectsVolume, musicVolume, worldFade, musicFade };
  }

  function updateState() {
    if (offline || context.state === 'running') state = 'running';
    else state = isHidden && context.state === 'suspended' ? 'suspended' : 'interrupted';
  }
  function resume(trusted = false) {
    if (offline || isHidden || (resuming ? !trusted : context.state === 'running')) return;
    try {
      const attempt = context.resume().then(updateState, updateState).finally(() => {
        if (resuming === attempt) resuming = null;
      });
      resuming = attempt;
    } catch { state = 'interrupted'; }
  }
  function unlock(trusted = false) {
    if (!graph) {
      if (!trusted || state === 'none') return;
      const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!makeContext && !Audio) { state = 'none'; return; }
      try {
        context = makeContext ? makeContext() : new Audio({ latencyHint: 'interactive' });
        offline = typeof context.startRendering === 'function';
        graph = build();
        context.onstatechange = updateState;
        updateState();
      } catch {
        state = 'interrupted';
        try { context?.close?.()?.catch(() => {}); } catch { /* Audio is unavailable. */ }
        voices.length = 0;
        bytes = 0;
        context = undefined;
        return;
      }
    }
    resume(trusted);
  }

  function start(voice, buffer, name, kind, gain, pan, rate, at, priority, loop, offset) {
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;
    set(source.playbackRate, rate, at);
    for (const old of voice.shots) {
      if (old.end > at) {
        stop(old, at);
        old.end = at;
      }
    }
    for (const bus of buses) {
      const route = voice.routes[bus];
      if (!route) continue;
      route.cancelScheduledValues(at);
      set(route, Number(bus === kind), at);
    }
    // A loop already set to end by this cue's start can finish its fade.
    if (!voice.loop || voice.end <= now()) voice.gain.cancelScheduledValues(at);
    set(voice.gain, gain, at);
    voice.pan.cancelScheduledValues(at);
    set(voice.pan, pan, at);
    source.onended = ended;
    source.connect(voice.amp);
    source.start(at, offset);
    if (voice.loop && voice.kind === 'music' && partVoices.has(voice.name)) partVoices.get(voice.name)[voice.index] = null;
    voice.source = source;
    voice.start = at;
    voice.end = loop ? Infinity : at + (buffer.duration - offset) / rate;
    if (!loop) {
      source.voice = voice;
      source.startAt = at;
      source.end = voice.end;
      source.kind = kind;
      source.priority = priority;
      voice.shots.add(source);
    }
    voice.kind = kind;
    voice.priority = priority;
    voice.loop = loop;
    voice.name = name;
    if (loop && kind === 'music' && partVoices.has(name)) partVoices.get(name)[voice.index] = voice;
    return voice;
  }

  // How often each sound was started: agents cannot listen, so tests count instead.
  const heard = {};
  function play(name, { bus = 'world', gain = 1, pan = 0, rate = 1, at = now(), priority = 1, loop = false, offset = 0 } = empty) {
    const buffer = buffers.get(name);
    if (!buffer || !graph || isHidden || !offline && state !== 'running' && bus !== 'music') return;
    const time = now();
    at = Math.max(at, time);
    if (!Number.isFinite(at) || !Number.isFinite(rate) || rate <= 0) return;
    let pick;
    for (let i = layers.length; i < voices.length; i++) {
      const voice = voices[i];
      if (voice.end > time && (voice.loop || voice.start > time)) continue;
      if (voice.end <= (loop ? time : at)) { pick = voice; break; }
      if (voice.priority > priority) continue;
      let protectedShot = false;
      for (const shot of voice.shots) {
        if (shot.end > at && shot.priority > priority) { protectedShot = true; break; }
      }
      if (protectedShot) continue;
      if (!pick || voice.priority < pick.priority || voice.priority === pick.priority && voice.start < pick.start) pick = voice;
    }
    if (!pick) return;
    heard[name] = (heard[name] ?? 0) + 1;
    try { return start(pick, buffer, name, bus, gain, pan, rate, at, priority, loop, offset); }
    catch { /* A closed or interrupted device can drop a cue. */ }
  }

  function musicPart(name, value, at, length, origin) {
    const time = now(), buffer = buffers.get(name);
    if (!Number.isFinite(at) || !Number.isFinite(value) || !Number.isFinite(length)) return;
    at = Math.max(at, time);
    const instances = partVoices.get(name);
    if (!instances) return;
    if (!value) {
      for (const voice of instances) {
        if (voice && voice.end > time) fadePart(voice, value, at, length, time);
      }
      return;
    }
    let voice;
    for (const candidate of instances) {
      if (candidate?.end === Infinity) { voice = candidate; break; }
    }
    if (voice?.start > time && voice.start > at) {
      stop(voice.source, time);
      voice.end = time;
      voice = undefined;
    }
    if (!voice) {
      if (!buffer) return;
      const offset = Math.max(0, at - origin) % buffer.duration;
      voice = play(name, { bus: 'music', gain: 0, at, loop: true, offset });
      if (!voice) return;
      voice.rampAt = voice.rampEnd = voice.leadAt = voice.leadEnd = at;
      voice.from = voice.to = 0;
      voice.leadFrom = 0;
    }
    return fadePart(voice, value, at, length, time);
  }

  function fadePart(voice, value, at, length, time) {
    if (!value && voice.end <= at + length) return;
    if (value && voice.to === value && (voice.rampAt <= time || voice.rampAt === at)) return;
    if (!value && voice.start > time) {
      stop(voice.source, time);
      voice.end = time;
      return;
    }
    const gain = voice.gain;
    const from = rampValue(voice, time);
    const activeEnd = voice.rampAt <= time ? voice.rampEnd : voice.leadEnd;
    const leadEnd = Math.min(at, Math.max(time, activeEnd));
    const anchor = rampValue(voice, leadEnd);
    const fromAt = Math.min(voice.start > time ? voice.start : time, at);
    gain.cancelScheduledValues(fromAt);
    set(gain, from, fromAt);
    if (at > fromAt) {
      if (leadEnd > fromAt) ramp(gain, anchor, leadEnd);
      set(gain, anchor, at);
    }
    ramp(gain, value, at + length);
    if (!value) {
      voice.end = at + length;
      stop(voice.source, voice.end);
    }
    voice.from = anchor;
    voice.to = value;
    voice.leadFrom = from;
    voice.leadAt = time;
    voice.leadEnd = leadEnd;
    voice.rampAt = at;
    voice.rampEnd = at + length;
    return true;
  }

  function rampValue(voice, at) {
    if (at < voice.start) return 0;
    if (at >= voice.rampEnd) return voice.to;
    if (at <= voice.leadAt) return voice.leadFrom;
    if (at < voice.leadEnd) return voice.leadFrom + (voice.from - voice.leadFrom) * (at - voice.leadAt) / (voice.leadEnd - voice.leadAt);
    if (at <= voice.rampAt) return voice.from;
    return voice.from + (voice.to - voice.from) * (at - voice.rampAt) / (voice.rampEnd - voice.rampAt);
  }

  // all: every one-shot at once (a hidden tab); pendingOnly: only cues still waiting for their time (thunder on its way).
  function drop(all = false, pendingOnly = false) {
    const time = now();
    for (let i = layers.length; i < voices.length; i++) {
      const voice = voices[i];
      let last = time;
      for (const source of voice.shots) {
        if (source.end <= time) continue;
        const pending = source.startAt > time;
        if (all || pending || !pendingOnly && source.kind === 'world') {
          const end = all || pending ? time : Math.min(source.end, time + .06);
          if (!all && !pending) fade(voice.gain, 0, time, .06);
          stop(source, end);
          source.end = end;
        }
        last = Math.max(last, source.end);
      }
      if (!voice.loop) voice.end = last;
    }
  }
  function paused(on) {
    isPaused = on;
    if (!graph) return;
    target(graph.worldFade.gain, on ? 0 : 1, now(), .08);
    target(graph.musicFade.gain, on ? .35 : 1, now(), .08);
  }
  function hidden(on) {
    isHidden = on;
    clearTimeout(timer);
    if (!graph || offline) return;
    if (!on) {
      drop(true);
      fade(graph.master.gain, 1, now(), .15);
      resume();
      return;
    }
    fade(graph.master.gain, 0, now(), .08);
    timer = setTimeout(async () => {
      try {
        await context.suspend();
        if (!isHidden) resume();
      } catch { /* The device may have closed while hidden. */ }
    }, 120);
  }
  function volume(v) {
    if (Number.isFinite(v.music)) music = clampVolume(v.music);
    if (Number.isFinite(v.effects)) effects = clampVolume(v.effects);
    if (!graph) return;
    target(graph.musicVolume.gain, music, now(), .03);
    target(graph.effectsVolume.gain, effects, now(), .03);
  }
  function air(name, gain, ease) {
    if (graph) target(ambience[name], gain, now(), ease);
  }
  function swell(name, gain, ease) {
    if (graph) target(swells[name], gain, now(), ease);
  }
  function under(hz) {
    if (graph) fade(graph.under.frequency, hz, now(), hz === 500 ? .8 : .15);
  }
  function meter() {
    if (!graph) return -Infinity;
    try {
      if (!analyser) {
        analyser = context.createAnalyser();
        analyser.fftSize = 2048;
        samples = new Float32Array(analyser.fftSize);
        graph.limiter.connect(analyser);
      }
      analyser.getFloatTimeDomainData(samples);
      let energy = 0;
      for (const sample of samples) energy += sample * sample;
      return db(Math.sqrt(energy / samples.length));
    } catch { return -Infinity; }
  }
  function keep(name, buffer) {
    const size = buffer.length * 4;
    if (buffers.has(name)) return;
    if (bytes + size > PCM_LIMIT) throw new Error(`PCM budget exceeded by ${name}`);
    if (buffer.numberOfChannels > 1) {
      const mono = context.createBuffer(1, buffer.length, buffer.sampleRate);
      const data = mono.getChannelData(0);
      for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
        const channel = buffer.getChannelData(ch);
        for (let i = 0; i < data.length; i++) data[i] += channel[i] / buffer.numberOfChannels;
      }
      buffer = mono;
    }
    buffers.set(name, buffer);
    bytes += size;
    if (name === AMBIENCE_NOISE) {
      const at = now();
      for (let i = 0; i < layers.length; i++) start(voices[i], buffer, layers[i], 'ambience', 1, 0, 1, at, 1, true, 0);
    }
  }

  return { unlock, play, musicPart, drop, paused, hidden, volume, air, swell, under, meter, keep, now,
    get state() { return state; }, get open() { return !!graph; }, get quiet() { return isPaused || isHidden; },
    decode: data => context.decodeAudioData(data), memory: () => bytes, ready: name => buffers.has(name),
    buffer: name => buffers.get(name), heard: () => ({ ...heard }) };
}
