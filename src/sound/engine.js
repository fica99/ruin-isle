import { noiseBuffer, randomFrom } from './synth.js';

export const PCM_LIMIT = 8 * 1024 * 1024;
const VOICES = 24;
const buses = ['world', 'menu', 'music', 'ambience'];
const layers = ['wind', 'rain', 'sea'];
const empty = Object.freeze({});
const PARKED = 0x10000000;
const db = value => 20 * Math.log10(value);
const clampVolume = value => Math.min(1, Math.max(0, value)) ** 2;

function stop(source, at) {
  try { source?.stop(at); } catch { /* Already finished. */ }
}
function ended() { this.disconnect(); }
function target(param, value, at, ease) {
  param.setTargetAtTime(value, at, ease);
}
function fade(param, value, at, length) {
  if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(at);
  else {
    const held = param.value;
    param.cancelScheduledValues(at);
    param.setValueAtTime(held, at);
  }
  param.linearRampToValueAtTime(value, at + length);
}

export function createEngine(makeContext) {
  const buffers = new Map(), voices = [], ambience = {}, swells = {};
  let context, graph, offline, state = 'waiting', bytes = 0, analyser, samples;
  let music = .64, effects = .64, isPaused = false, isHidden = false, timer, resuming;
  const now = () => context?.currentTime ?? 0;

  function build() {
    const gain = (to, value = 1) => {
      const node = context.createGain();
      node.gain.value = value;
      if (to) node.connect(to);
      return node;
    };
    const filter = (type, hz, to, q = .707) => {
      const node = context.createBiquadFilter();
      node.type = type;
      node.frequency.value = hz;
      node.Q.value = q;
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
    const noise = noiseBuffer(context, randomFrom(0x1d592ceb));
    bytes = noise.length * 4;
    for (let i = 0; i < VOICES; i++) {
      const amp = gain(), pan = context.createStereoPanner();
      amp.connect(pan);
      const routes = {};
      const voice = { amp, gain: amp.gain, pan: pan.pan, routes, source: null, end: -Infinity,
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
        start(voice, noise, name, 'ambience', 1, 0, 1, 0, 1, true, 0);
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
  function resume() {
    if (offline || isHidden || resuming || context.state === 'running') return;
    try {
      resuming = context.resume().then(updateState, () => { state = 'interrupted'; }).finally(() => { resuming = null; });
    } catch { state = 'interrupted'; }
  }
  function unlock() {
    if (!graph) {
      try {
        context = makeContext();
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
    resume();
  }

  function start(voice, buffer, name, kind, gain, pan, rate, at, priority, loop, offset) {
    const time = now();
    if (voice.end > time) stop(voice.source, time);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;
    source.playbackRate.setValueAtTime(rate, at);
    if (voice.kind !== kind && voice.routes[kind]) {
      if (voice.kind) voice.routes[voice.kind].value = 0;
      voice.routes[kind].value = 1;
    }
    voice.gain.cancelScheduledValues(time);
    voice.gain.setValueAtTime(gain, at);
    voice.pan.cancelScheduledValues(time);
    voice.pan.setValueAtTime(pan, at);
    source.onended = ended;
    source.connect(voice.amp);
    source.start(at, offset);
    voice.source = source;
    voice.start = at;
    voice.end = loop ? Infinity : at + (buffer.duration - offset) / rate;
    voice.kind = kind;
    voice.priority = priority;
    voice.loop = loop;
    voice.name = name;
    return voice;
  }

  function play(name, { bus = 'world', gain = 1, pan = 0, rate = 1, at = now(), priority = 1, loop = false, offset = 0 } = empty) {
    const buffer = buffers.get(name);
    if (!buffer || !graph || isHidden || !offline && state !== 'running' && bus !== 'music') return;
    const time = now();
    let pick;
    for (let i = layers.length; i < voices.length; i++) {
      const voice = voices[i];
      if (voice.end <= time) { pick = voice; break; }
      if (voice.loop || voice.priority > priority) continue;
      if (!pick || voice.priority < pick.priority || voice.priority === pick.priority && voice.start < pick.start) pick = voice;
    }
    if (!pick) return;
    try { return start(pick, buffer, name, bus, gain, pan, rate, Math.max(at, time), priority, loop, offset); }
    catch { /* A closed or interrupted device can drop a cue. */ }
  }

  function musicPart(name, value, at, length, origin) {
    const time = now(), buffer = buffers.get(name);
    let voice;
    for (let i = layers.length; i < voices.length; i++) {
      const candidate = voices[i];
      if (candidate.loop && candidate.name === name && candidate.end > time) { voice = candidate; break; }
    }
    if (!voice) {
      if (!value || !buffer) return;
      const offset = Math.max(0, at - origin) % buffer.duration;
      voice = play(name, { bus: 'music', gain: 0, at, loop: true, offset });
      if (!voice) return;
      voice.rampAt = voice.rampEnd = voice.leadAt = voice.leadEnd = at;
      voice.from = voice.to = 0;
      voice.leadFrom = 0;
    } else if (voice.to === value && (voice.rampAt <= time || voice.rampAt === at) &&
      (value || voice.rampEnd <= at + length)) return;

    if (voice.start > time && (voice.start > at || !value)) {
      stop(voice.source, time);
      voice.end = time;
      if (value) musicPart(name, value, at, length, origin);
      return;
    }
    const gain = voice.gain;
    const from = rampValue(voice, time);
    const activeEnd = voice.rampAt <= time ? voice.rampEnd : voice.leadEnd;
    const leadEnd = Math.min(at, Math.max(time, activeEnd));
    const anchor = rampValue(voice, leadEnd);
    gain.cancelScheduledValues(time);
    gain.setValueAtTime(from, time);
    if (at > time) {
      if (leadEnd > time) gain.linearRampToValueAtTime(anchor, leadEnd);
      gain.setValueAtTime(anchor, at);
    }
    gain.linearRampToValueAtTime(value, at + length);
    if (!value || voice.end !== Infinity) stop(voice.source, value ? PARKED : at + length);
    voice.end = value ? Infinity : at + length;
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
    if (at >= voice.rampEnd) return voice.to;
    if (at < voice.leadEnd) return voice.leadFrom + (voice.from - voice.leadFrom) * (at - voice.leadAt) / (voice.leadEnd - voice.leadAt);
    if (at <= voice.rampAt) return voice.from;
    return voice.from + (voice.to - voice.from) * (at - voice.rampAt) / (voice.rampEnd - voice.rampAt);
  }

  function drop() {
    const time = now();
    for (let i = layers.length; i < voices.length; i++) {
      const voice = voices[i];
      if (voice.end <= time) continue;
      if (!voice.loop && voice.start > time) {
        stop(voice.source, time);
        voice.end = time;
      } else if (voice.kind === 'world' && voice.start <= time) {
        fade(voice.gain, 0, time, .06);
        voice.end = Math.min(voice.end, time + .06);
        stop(voice.source, voice.end);
      }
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
    fade(graph.master.gain, on ? 0 : 1, now(), on ? .08 : .15);
    if (!on) {
      resume();
      drop();
      return;
    }
    timer = setTimeout(async () => {
      try {
        await context.suspend();
        if (!isHidden) resume();
      } catch { /* The device may have closed while hidden. */ }
    }, 120);
  }
  function volume(v) {
    if (v.music !== undefined) music = clampVolume(v.music);
    if (v.effects !== undefined) effects = clampVolume(v.effects);
    if (!graph) return;
    graph.musicVolume.gain.setValueAtTime(music, now());
    graph.effectsVolume.gain.setValueAtTime(effects, now());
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
    if (buffers.has(name) || bytes + size > PCM_LIMIT) return false;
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
    return true;
  }

  return { unlock, play, musicPart, drop, paused, hidden, volume, air, swell, under, meter, keep, now,
    get state() { return state; }, get open() { return !!graph; },
    decode: data => context.decodeAudioData(data), memory: () => bytes, ready: name => buffers.has(name),
    buffer: name => buffers.get(name) };
}
