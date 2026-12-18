import { note } from './synth.js';

export const TEMPO = 72;
const BEAT = 60 / TEMPO;
export const BAR = 4 * BEAT;
const part = (bars, draw) => ({ seconds: bars * BAR, rate: 24000, loop: true, draw });
const melody = [
  [[62, 1], [65, .5], [67, .5], [69, 2]],
  [[67, 1], [65, .5], [64, .5], [62, 1], [60, 1]],
  [[62, 1], [65, .5], [69, .5], [72, 1.5], [71, .5]],
  [[69, 1], [67, .5], [64, .5], [62, 2]]
];
const chords = [[50, 53, 57], [48, 52, 55], [43, 47, 50], [50, 53, 57]].map(chord => chord.map(note));

export const PARTS = {
  drone: part(1, function* (ctx, s) {
    const low = s.filter('lowpass', 380, .65, ctx.destination);
    const depth = ctx.createGain();
    depth.gain.value = 80;
    depth.connect(low.frequency);
    s.oscillator('sine', 1 / BAR, 0, BAR + .51, depth);
    yield;
    const body = s.held(0, .132, BAR + .52, .02, .01, low);
    s.oscillator('sawtooth', note(38), 0, BAR + .52, body);
    s.oscillator('sawtooth', note(45), 0, BAR + .52, body);
    yield;
    const air = s.filter('bandpass', 710, .85, ctx.destination);
    s.noiseSource(0, BAR + .52, s.held(0, .065, BAR + .52, .02, .01, air));
  }),
  drum: part(2, function* (_, s) {
    s.drum(0, .33);
    yield;
    s.drum(2 * BEAT, .30);
    for (let i = 0; i < 4; i++) {
      yield;
      s.drum((3 + i / 4) * BEAT, .065 + i * .04);
    }
    yield;
    s.drum(BAR, .35);
    yield;
    s.drum(BAR + 1.5 * BEAT, .13);
    yield;
    s.drum(BAR + 2 * BEAT, .30);
    yield;
    s.drum(2 * BAR, .33);
  }),
  pulse: part(1, function* (ctx, s) {
    const low = s.filter('lowpass', 900, .75, ctx.destination);
    const notes = [50, 50, 53, 50, 52, 50, 48, 50, 50];
    for (let i = 0; i < notes.length; i++) {
      const t = i / 2 * BEAT, freq = note(notes[i]);
      s.tone('sawtooth', freq, freq, t, i % 2 ? .12 : .17, .09, .009, low);
      if (i % 2) {
        yield;
        s.hush(6000, 6000, 2, t, .12, .015, .002);
      }
      yield;
    }
  }),
  hush: part(1, function* (_, s) { yield* s.bow(note(57), 0, .23, BAR + .7); }),
  shadow: part(2, function* (ctx, s) {
    const end = 2 * BAR + .53, root = note(26), flat = note(27);
    const low = s.filter('lowpass', 510, .9, ctx.destination);
    const bass = s.held(0, .132, end, .03, .01, low);
    s.oscillator('sine', root, 0, end, bass);
    s.oscillator('sine', flat, 0, end, bass);
    s.oscillator('sawtooth', root * 2, 0, end, bass);
    for (let i = 0; i <= 2; i++) {
      yield;
      const at = i * BAR;
      s.hush(500, 480, 3.2, at, .17, BAR, BAR * .56);
      yield;
      s.hush(1500, 1350, 4, at, .12, BAR, BAR * .62);
      yield;
      s.drum(at, .32);
      yield;
      s.drum(at + .28, .22);
    }
  }),
  theme: part(4, function* (_, s) {
    for (let bar = 0; bar < chords.length; bar++) {
      const at = bar * BAR;
      yield* s.pad(chords[bar], at, .089, BAR + .20);
      let beat = 0;
      for (const [midi, length] of melody[bar]) {
        s.pluck(note(midi), at + beat * BEAT, beat ? .18 : .23, length * BEAT + .17);
        beat += length;
        yield;
      }
    }
    yield* s.pad(chords[0], 4 * BAR, .089, BAR + .20);
    s.pluck(note(62), 4 * BAR, .23, BEAT + .17);
  })
};

export const SCENES = {
  storm: { parts: { drone: 1, drum: .8 }, ambience: { rain: .7, wind: .6, sea: .25 } },
  fight: { parts: { drone: 1, drum: 1, pulse: .8 }, ambience: { rain: .7, wind: .6, sea: .25 } },
  hush: { parts: { hush: 1, drone: .35 }, ambience: { rain: .45, wind: .4, sea: .3 } },
  shadow: { parts: { shadow: 1, drum: .6 }, ambience: { rain: .7, wind: .8, sea: .25 } },
  silence: { parts: {}, ambience: {} },
  shore: { parts: { theme: 1 }, ambience: { sea: .7, wind: .25 } },
  meadow: { parts: {}, ambience: { wind: 1, sea: .15 } }
};

const templeScenes = { climb: 'storm', fight: 'fight', terrace: 'hush', shadow: 'shadow', fall: 'silence' };
export function sceneOf({ state, level, step, story }) {
  if (state === 'loading') return null;
  if (state === 'ready' || state === 'menu' || state === 'shore') return 'shore';
  if (state === 'water' || level === 'temple' && step === 'shadow' && story?.sword === 'broken') return 'silence';
  if (level === 'meadow') return 'meadow';
  return level === 'temple' ? templeScenes[step] ?? null : null;
}

export function firesOf(story) {
  let count = 0;
  if (story?.fires) for (const fire of story.fires) if (fire === 1) count++;
  return count;
}

const fireGain = [0, .16, .36, .62, 1];
const parts = Object.keys(PARTS);
const airNames = ['wind', 'rain', 'sea'];
const noOptions = Object.freeze({});

export function createScore(engine) {
  let wanted = null, fires = 4, origin, transition = 0, hushAt = 0, immediate = true, lastSwell = -Infinity;
  const swells = {};
  const nextBar = time => origin === undefined ? time : origin + (Math.floor((time - origin) / BAR) + 1) * BAR;
  function gainOf(part) {
    const value = SCENES[wanted]?.parts[part] ?? 0;
    return part === 'hush' ? value * (fireGain[fires] ?? 0) : value;
  }
  function setPart(part, at, length) {
    const gain = gainOf(part);
    if (part === 'hush') hushAt = at;
    const started = engine.musicPart(part, gain, at, length, origin ?? at);
    if (origin === undefined && started) origin = at;
  }
  function apply(now = false) {
    if (!engine.open) return;
    immediate = now || wanted === 'silence' || wanted === null;
    const time = engine.now();
    transition = immediate ? time : nextBar(time);
    const scene = SCENES[wanted] ?? SCENES.silence;
    for (const name of airNames) engine.air(name, scene.ambience[name] ?? 0, wanted === 'silence' ? .025 : .8);
    for (const part of parts) setPart(part, transition, immediate ? .15 : gainOf(part) ? .4 : 1.2);
  }
  function scene(name, { fires: count = 4, now = false } = noOptions) {
    const same = name === wanted;
    if (same && fires === count && !now) return;
    wanted = name;
    fires = count;
    if (same && !now) {
      if (wanted === 'hush' && engine.open) setPart('hush', Math.max(hushAt, engine.now()), .6);
      return;
    }
    if (name && name !== 'silence') engine.under(20000);
    apply(now);
  }
  function ready(part) {
    if (!gainOf(part)) return;
    const time = engine.now();
    const at = immediate ? time : transition > time ? transition : nextBar(time);
    setPart(part, at, immediate ? .15 : .4);
  }
  function air(time) {
    const scene = SCENES[wanted]?.ambience;
    const at = engine.now();
    if (!scene || engine.quiet || at - lastSwell < .1) return;
    lastSwell = at;
    const wind = .5 + .5 * Math.sin(time * .37) * Math.sin(time * .83 + 2);
    if (scene.wind > 0) swell('wind', wanted === 'meadow' ? .045 + wind * .075 : .11 + wind * .10, .4);
    if (scene.rain > 0) swell('rain', .84 + .045 * Math.sin(time * 1.73), .28);
    if (scene.sea > 0) swell('sea', .73 + .26 * Math.sin(time * 2 * Math.PI / 9), .5);
  }
  function swell(name, gain, ease) {
    if (swells[name] === gain) return;
    swells[name] = gain;
    engine.swell(name, gain, ease);
  }
  return { scene, apply, ready, air, get wanted() { return wanted; } };
}
