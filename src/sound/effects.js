import { note, song } from './synth.js';

const effect = (seconds, draw, rate = 32000) => ({ seconds, rate, draw });
// Sustained low tones and chimes need less bandwidth than the blade and grit.
const low = (seconds, draw) => effect(seconds, draw, 12000);
const chime = (notes, gap, length = .46) => effect((notes.length - 1) * gap + length + .02,
  function* (_, s) { yield* s.chime(notes, 0, gap, .09, length); }, 16000);
const swing = (k, length) => effect(length + .02, function* (_, s) { s.hush(700 * k, 3400 * k, 1.1, 0, .30, length, .022); });
const gust = effect(.3, function* (_, s) { s.hush(1200, 4200, 1.4, 0, .25, .28, .012); });
const beat = (hz, gain, length) => effect(length + .02, function* (_, s) { s.thud(0, hz, gain, length); });

function* raiderHit(s, gain = 1) {
  s.hush(2600, 900, 1.6, 0, .24 * gain, .07, .002);
  yield;
  s.tone('triangle', 520, 190, 0, .16 * gain, .09);
}
function stoneHit(hz) {
  return effect(.32, function* (_, s) {
    yield* s.ring(hz, 0, .12, .30);
    s.hush(1800, 500, .8, 0, .22, .09, .002);
  });
}
function* shade(s, length) {
  s.hush(620, 200, .9, 0, .24, length * .72, .009);
  yield;
  s.breath(0, .16, length);
}
function* voice(s, at, gain, length) {
  s.hush(500, 440, 4, at, gain, length, length * .40);
  yield;
  s.hush(1500, 1320, 5, at, gain * .6, length, length * .48);
  yield;
  s.tone('sine', note(26), note(26), at, gain * .65, length, length * .32);
  yield;
  s.tone('sine', note(27), note(27), at, gain * .50, length, length * .40);
}
function thunder(seconds, near, tone) {
  return effect(seconds, function* (_, s) {
    if (near) { s.crack(0, .48); yield; }
    s.hush(tone * 2, tone * .52, .65, 0, .85, seconds - .025, near ? .037 : .18, 'lowpass');
    for (let at = .12; at < seconds - .7; at += .29 + s.random() * .33) {
      const hz = tone * (.65 + s.random());
      yield;
      s.hush(hz, hz * .47, 1.2, at, .38 + s.random() * .4, Math.min(1.15, seconds - at - .02), .23, 'lowpass');
    }
  }, 24000);
}
function stepGrass(hz) {
  return effect(.15, function* (_, s) { s.hush(hz, 1500, .8, 0, .28, .13, .009); });
}
function stepStone(hz) {
  return effect(.10, function* (_, s) {
    s.hush(900, 420, 1, 0, .13, .065, .003);
    yield;
    s.tone('sine', hz, 70, 0, .13, .07);
    yield;
    s.hush(2900, 1900, 2, .008, .11, .045, .003);
  });
}
function stepSand(hz) {
  return effect(.17, function* (_, s) { s.hush(hz, 530, .7, 0, .33, .15, .007); });
}

export const RECIPES = {
  swing0: swing(1, .16), swing1: swing(1.18, .16), swing2: swing(.74, .24),
  swingCut: effect(.18, function* (_, s) { s.hush(5200, 2400, .7, 0, .24, .16, .008); }),
  hitBlob: effect(.18, function* (_, s) {
    s.tone('sine', 320, 90, 0, .26, .16);
    yield;
    s.hush(900, 260, 1.2, 0, .22, .12);
  }),
  hitRaider: effect(.11, function* (_, s) { yield* raiderHit(s); }),
  hitStone: stoneHit(690), hitWarden: stoneHit(540),
  hitSmall: beat(165, .24, .14), hitBig: beat(120, .42, .26),
  kill: effect(.44, function* (_, s) {
    s.hush(700, 180, .7, 0, .24, .42);
    yield;
    s.tone('triangle', 420, 110, 0, .12, .30);
  }),
  dash: effect(.26, function* (_, s) { s.hush(500, 1900, .7, 0, .33, .24, .025); }),
  hurt: effect(.34, function* (_, s) {
    s.thud(0, 110, .5, .32);
    yield;
    s.tone('sawtooth', 190, 90, 0, .07, .2);
  }),
  down: low(.97, function* (_, s) {
    for (const [i, n] of [5, 3, 1, 0].entries()) {
      s.tone('triangle', song[n] / 2, song[n] / 2.02, i * .19, .15, .38);
      yield;
    }
  }),
  heal: chime([2, 4, 6], .07),
  tellWarden: low(.72, function* (_, s) {
    s.tone('sine', 62, 88, 0, .30, .7, .2);
    yield* s.grind(0, .5, .10);
    s.tone('triangle', 124, 100, 0, .095, .10);
  }),
  tellTusker: low(.52, function* (_, s) {
    s.hush(220, 420, 3, 0, .22, .5, .12);
    yield;
    s.tone('sawtooth', 70, 96, 0, .18, .5, .025);
  }),
  tellRaider: effect(.26, function* (_, s) { s.tone('triangle', 620, 940, 0, .105, .24, .046); }),
  tellBlob: effect(.32, function* (_, s) { s.tone('sine', 190, 330, 0, .16, .30, .055); }),
  strikeWarden: low(.62, function* (_, s) {
    s.thud(0, 78, .62, .6);
    yield;
    s.hush(900, 160, .6, 0, .30, .5, .005);
  }),
  strikeRaider: effect(.16, function* (_, s) { s.hush(900, 2600, 1, 0, .31, .14, .011); }),
  strikeTusker: low(.62, function* (_, s) {
    s.hush(160, 260, 1, 0, .42, .6, .025);
    yield;
    s.hush(900, 420, 1, 0, .16, .15, .006);
  }),
  strikeBlob: effect(.16, function* (_, s) { s.tone('sine', 240, 90, 0, .14, .14); }),
  stone: effect(.38, function* (_, s) {
    s.thud(0, 92, .46, .36);
    yield;
    s.hush(1500, 300, .7, 0, .18, .25, .003);
  }),
  crash: low(.52, function* (_, s) {
    s.thud(0, 84, .55, .5);
    yield* s.ring(310, 0, .06, .3);
  }),
  mirror: effect(.60, function* (_, s) {
    s.hush(480, 240, 2, 0, .32, .22, .012);
    yield* s.ring(1170, .018, .085, .56, [1, 2.76, 5.4]);
  }, 16000),
  fedEye: chime([2, 4], .08),
  fed: chime([3], .08),
  solved: chime([0, 2, 3, 5, 6], .13, .78),
  gate: low(.62, function* (_, s) { s.thud(0, 70, .60, .6); }),
  grind: low(1.62, function* (_, s) {
    yield* s.grind(0, 1.6, .27);
    s.hush(630, 200, 1.4, 0, .32, .18, .005);
  }),
  chest: effect(.99, function* (_, s) {
    yield* s.chime([1, 3, 4, 6], 0, .09, .09, .70);
    s.hush(400, 900, 2, 0, .12, .3, .05);
  }, 16000),
  card: chime([2, 5], .06),
  gust,
  waveClear: chime([0, 3], .12),
  wake: low(1.52, function* (_, s) {
    yield* s.grind(0, 1.5, .34);
    s.hush(800, 280, .8, 0, .30, .19, .006);
    yield;
    s.thud(.1, 58, .50, .9);
  }),
  tired: low(.92, function* (_, s) {
    s.tone('sine', 150, 52, 0, .22, .9, .05);
    yield* s.ring(440, 0, .085, .9);
  }),
  light: chime([0, 2, 4, 5, 6], .18, 1.15),
  start: chime([2, 4], .1),
  jump: effect(.26, function* (_, s) {
    s.hush(1200, 2400, .75, 0, .34, .125, .009);
    yield;
    s.breath(.012, .12, .22);
  }),
  land: effect(.16, function* (_, s) {
    s.thud(0, 107, .20, .14);
    yield;
    s.hush(3200, 1300, 1.2, 0, .18, .07, .004);
  }),
  landHard: effect(.31, function* (_, s) {
    s.thud(0, 82, .42, .28);
    yield;
    s.hush(2900, 920, .9, 0, .32, .14, .004);
  }),
  fell: low(1.2, function* (_, s) { s.hush(2400, 160, .6, 0, .42, 1.18, .033, 'lowpass'); }),
  back: effect(.4, function* (_, s) {
    s.hush(850, 2120, 1, 0, .48, .38, .29);
    yield;
    s.hush(1600, 700, 1, 0, .18, .09, .005);
  }),
  crumble: effect(.67, function* (_, s) {
    s.crack(0, .36);
    yield;
    s.thud(.025, 131, .34, .20);
    yield;
    s.thud(.16, 87, .41, .25);
    yield;
    s.thud(.39, 76, .39, .25);
    yield;
    s.hush(1100, 320, .65, .03, .29, .61, .08);
  }),
  fireOut: low(1.4, function* (_, s) {
    s.hush(1250, 620, .8, 0, .23, .17, .009);
    yield;
    s.breath(0, .42, 1.38);
    yield;
    s.hush(2300, 880, .7, .66, .17, .72, .21);
  }),
  door: low(2.5, function* (_, s) {
    s.hush(690, 180, 1.2, 0, .34, .20, .009);
    yield* s.grind(0, 2.26, .42);
    s.thud(2.02, 71, .54, .46);
  }),
  rise: effect(3, function* (_, s) {
    s.tone('triangle', 132, 75, 0, .14, .44);
    yield;
    yield* voice(s, 0, .55, 2.98);
  }, 24000),
  slamTell: low(1.05, function* (_, s) {
    s.tone('triangle', 110, 153, 0, .14, .22);
    yield;
    yield* voice(s, 0, .38, 1.02);
  }),
  sweepTell: low(.88, function* (_, s) {
    s.hush(1500, 480, .9, 0, .36, .86, .035);
    yield;
    s.hush(280, 440, 2, .05, .23, .72, .17);
  }),
  lastTell: low(1.55, function* (_, s) {
    s.hush(930, 470, .75, 0, .25, .14, .008);
    yield;
    s.hush(420, 1650, 1, 0, .53, 1.52, 1.05);
    yield;
    s.tone('sine', 54, 79, 0, .29, 1.45, .9);
  }),
  slam: effect(.9, function* (_, s) {
    s.crack(0, .31);
    yield;
    s.thud(0, 62, .71, .87);
    yield;
    s.hush(320, 94, .6, 0, .63, .80, .016, 'lowpass');
  }, 16000),
  sweep: low(.72, function* (_, s) {
    s.hush(850, 160, .6, 0, .52, .70, .026);
    yield;
    s.hush(230, 96, 1.5, .04, .42, .61, .08);
  }),
  lastBlow: effect(1.13, function* (_, s) {
    s.thud(0, 68, .65, .77);
    yield;
    s.crack(0, .33);
    yield* s.ring(212, .025, .23, 1.08);
  }, 16000),
  broken: effect(1.82, function* (_, s) {
    s.crack(0, .51);
    yield* s.ring(693, .003, .22, 1.8, [1, 1.91, 3.31, 6.17, 9.24]);
    s.hush(3300, 410, .82, .022, .35, 1.32, .024);
  }, 16000),
  dark: low(.9, function* (_, s) {
    s.thud(0, 64, .30, .87);
    yield;
    s.hush(480, 105, .6, 0, .29, .75, .026, 'lowpass');
  }),
  sea: low(2, function* (_, s) {
    s.hush(4200, 630, .8, 0, .58, .46, .006);
    yield;
    s.hush(250, 43, .6, .04, .83, 1.93, .18, 'lowpass');
    yield;
    s.thud(.025, 69, .35, .84);
  }),
  thunder0: thunder(3.3, true, 280), thunder1: thunder(3.6, false, 160), thunder2: thunder(3.9, false, 117),
  shadeTell: low(.42, function* (_, s) {
    s.tone('triangle', 342, 490, 0, .16, .30, .032);
    yield;
    yield* shade(s, .4);
  }),
  shadeStrike: effect(.26, function* (_, s) {
    s.hush(620, 1590, 1, 0, .36, .14, .012);
    yield;
    yield* shade(s, .24);
  }),
  shadeHit: effect(.22, function* (_, s) {
    yield* raiderHit(s, .66);
    yield* shade(s, .2);
  }),
  shadeKill: low(.58, function* (_, s) {
    s.tone('triangle', 280, 75, 0, .14, .39);
    yield;
    yield* shade(s, .56);
  }),
  fireSwing: effect(.31, function* (_, s) { s.hush(440, 960, .85, 0, .41, .29, .015); }),
  fireHit: effect(.25, function* (_, s) { s.hush(7200, 2400, .8, 0, .29, .23, .004); }),
  burn: effect(.18, function* (_, s) { s.hush(5900, 1500, 1, 0, .34, .16, .006); }),
  move: effect(.06, function* (_, s) {
    s.tone('triangle', 440, 310, 0, .15, .05, .002);
    yield;
    s.hush(1100, 560, 2, 0, .13, .042, .002);
  }),
  confirm: effect(.12, function* (_, s) {
    s.tone('triangle', 415, 280, 0, .20, .075, .002);
    yield* s.ring(760, .015, .09, .095, [1, 2.7, 4.6]);
  }),
  stepGrass0: stepGrass(2860), stepGrass1: stepGrass(3530),
  stepStone0: stepStone(120), stepStone1: stepStone(104),
  stepSand0: stepSand(1240), stepSand1: stepSand(1530)
};

const swings = ['swing0', 'swing1', 'swing2'].map(name => [name, [name, 'swingCut'], [name, 'fireSwing'], [name, 'swingCut', 'fireSwing']]);
const hits = Object.fromEntries(['hitBlob', 'hitRaider', 'hitStone', 'hitWarden', 'shadeHit'].map(name => [
  name, [[name, 'hitSmall'], [name, 'hitBig'], [name, 'hitSmall', 'fireHit'], [name, 'hitBig', 'fireHit']]
]));
const hitBy = { blob: 'hitBlob', raider: 'hitRaider', tusker: 'hitStone', warden: 'hitWarden', shade: 'shadeHit', shadow: 'hitStone' };
const tellBy = { warden: 'tellWarden', tusker: 'tellTusker', raider: 'tellRaider', blob: 'tellBlob', shade: 'shadeTell' };
const strikeBy = { warden: 'strikeWarden', tusker: 'strikeTusker', raider: 'strikeRaider', blob: 'strikeBlob', shade: 'shadeStrike' };
const shadowTell = { slam: 'slamTell', sweep: 'sweepTell', last: 'lastTell' };
const shadowStrike = { slam: 'slam', sweep: 'sweep', last: 'lastBlow' };
const killFire = ['kill', 'fireHit'], shadeKillFire = ['shadeKill', 'fireHit'];
const thunderNames = ['thunder0', 'thunder1', 'thunder2'];

const noSound = [];
const sound = (choose, priority = 1, bus = 'world') => ({ choose, priority, bus });
const fixed = (name, priority, bus) => sound(() => name, priority, bus);
export const SOUNDS = {
  back: fixed('back'), broken: fixed('broken', 3), burn: fixed('burn'), card: fixed('card', 3, 'menu'),
  checkpoint: null, // The action that earned it already speaks.
  chest: fixed('chest'), crash: fixed('crash'), crumble: fixed('crumble'), dark: fixed('dark'),
  dash: fixed('dash', 2), dashHit: fixed('gust', 2), door: fixed('door'), down: fixed('down', 3),
  fed: sound(e => e.name === 'eye' ? 'fedEye' : 'fed'), fell: fixed('fell', 2),
  flinch: null, // The sword hit already sounds.
  gate: fixed('gate'), heal: fixed('heal'),
  hit: sound(e => hits[hitBy[e.enemyType]]?.[Number(e.index === 2) + (e.fire ? 2 : 0)], 2),
  hurt: fixed('hurt', 3), jump: fixed('jump', 2),
  kill: sound(e => e.enemyType === 'shade' ? (e.fire ? shadeKillFire : 'shadeKill') : (e.fire ? killFire : 'kill'), 2),
  land: sound(e => e.hard ? 'landHard' : 'land', 2), mirror: fixed('mirror'),
  offer: null, // The chest chime covers the offer.
  out: fixed('fireOut'),
  retry: null, // A retry clears old sounds.
  rise: fixed('rise', 3), sea: fixed('sea'), solved: fixed('solved'),
  spawn: null, // Room for the first warning.
  step: null, // This marks a level change. Feet are driven by movement.
  stone: fixed('stone', 3),
  // A Warden stone's strike lands on the same tick as its `stone` event, which alone speaks for it.
  strike: sound(e => e.enemyType === 'shadow' ? shadowStrike[e.move] : e.enemyType === 'warden' && e.move === 'stones' ? noSound : strikeBy[e.enemyType], 3),
  swing: sound(e => (swings[e.index] ?? swings[0])[Number(!!e.cut) + (e.fire ? 2 : 0)], 2),
  tell: sound(e => e.enemyType === 'shadow' ? shadowTell[e.move] : tellBy[e.enemyType], 3),
  tired: fixed('tired'), wake: fixed('wake'),
  wave: null, // Each wave opens with enemy warnings.
  waveClear: fixed('waveClear'), wind: fixed('gust'), windHit: fixed('gust'),
  windup: null, // The audible blade starts with the swing.
  won: null, // The stage handles the ending cue.
  hover: fixed('move', 3, 'menu'), confirm: fixed('confirm', 3, 'menu'),
  light: fixed('light'), start: fixed('start'), grind: fixed('grind'),
  flash: sound(e => thunderNames[e.variant ?? 0])
};

export function place(e, ear, out = {}) {
  const located = ear && Number.isFinite(e.x) && Number.isFinite(e.z);
  const dx = located ? e.x - ear.x : 0, dz = located ? e.z - ear.z : 0;
  const distance = Math.hypot(dx, dz);
  out.distance = distance;
  out.pan = Math.max(-.85, Math.min(.85, located ? (dx * ear.rx + dz * ear.rz) / Math.max(4, distance) : 0));
  out.gain = 1 / (1 + Math.max(0, distance - 6) / 14);
  return out;
}
